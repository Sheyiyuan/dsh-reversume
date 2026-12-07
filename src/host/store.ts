import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import {
  APPLICATION_STATUS_LABELS,
  ApplicationRecordSchema,
  BulletRecordSchema,
  DEFAULT_RESUME_PROFILE,
  DEFAULT_VISUAL_CONFIG,
  ExperienceRecordSchema,
  JDRecordSchema,
  ResumeProfileSchema,
  VersionDraftSchema,
  VersionMetaSchema,
  XpRecordSchema,
  hasSubmittedApplication,
  normalizeResumeSection,
  type ApplicationRecord,
  type ApplicationStatus,
  type BulletRecord,
  type ExperienceRecord,
  type JDRecord,
  type ResumeProfile,
  type VersionDraft,
  type VersionMeta,
  type XpRecord,
} from "../shared/schema.js";
import {
  STARTER_VERSION_META,
  buildStarterTypst,
} from "../shared/placeholders.js";
import { formatVisualConfigBlock } from "../shared/typst-blocks.js";
import type {
  ArchivedRevisionPdf,
  WorkspaceStateResponse,
  WorkspaceStoreContract,
  XpQueryFilter,
} from "../shared/api-types.js";

export function resolveDefaultWorkspaceDir(cwd?: string): string {
  const trimmed = String(cwd ?? "").trim();
  if (trimmed) {
    return path.resolve(trimmed);
  }
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  return path.join(dshHome, "reversume-workspace");
}

function sanitizeFileId(raw: string, fallbackPrefix = "item"): string {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "-");
  return cleaned || `${fallbackPrefix}-${Date.now().toString(36)}`;
}

function writeFileAtomicSync(targetPath: string, content: string | Uint8Array): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    removeUncommittedFile(tmpPath);
    throw err;
  }
}

function removeUncommittedFile(filePath: string): void {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // Keep the original write error if cleanup also fails.
  }
}

const EXAMPLE_VERSION_ID = "reversume-example";
const REVISION_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

type StoredVersion = { meta: VersionMeta; typstCode: string };
type VersionHead = { meta: VersionMeta; publishedDraftToken?: string };

export class VersionConflictError extends Error {}
export class ReadOnlyVersionError extends Error {}
export class VersionRevisionError extends Error {}

export class WorkspaceStore implements WorkspaceStoreContract {
  readonly workspaceDir: string;
  readonly rootDir: string;
  private readonly packageRoot: string;

  constructor(workspaceDir: string, packageRoot: string) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.rootDir = path.join(this.workspaceDir, ".reversume");
    this.packageRoot = path.resolve(packageRoot);
  }

  private get profilePath(): string {
    return path.join(this.rootDir, "profile.json");
  }

  private get xpLibPath(): string {
    return path.join(this.rootDir, "xp-lib.jsonl");
  }

  private get jdsDir(): string {
    return path.join(this.rootDir, "jds");
  }

  private get versionsDir(): string {
    return path.join(this.rootDir, "versions");
  }

  private draftPath(id: string): string {
    return path.join(this.rootDir, "drafts", `${id}.json`);
  }

  private versionRevisionsDir(id: string): string {
    return path.join(this.rootDir, "revisions", `${id}.revisions`);
  }

  private revisionPath(id: string, revisionId: string): string {
    return path.join(this.versionRevisionsDir(id), `${revisionId}.json`);
  }

  private get importsDir(): string {
    return path.join(this.rootDir, "imports");
  }

  private get applicationsPath(): string {
    return path.join(this.rootDir, "applications.jsonl");
  }

  isInitialized(): boolean {
    return fs.existsSync(this.rootDir) && fs.existsSync(this.xpLibPath);
  }

  private ensureDirs(): void {
    for (const d of [this.rootDir, this.jdsDir, this.versionsDir, this.importsDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
  }

  loadStarterTypst(profile?: ResumeProfile): string {
    return buildStarterTypst(profile);
  }

  loadBlankTypst(profile?: ResumeProfile): string {
    const name = profile?.name.trim();
    return [
      '#import "style.typ": *',
      "",
      formatVisualConfigBlock(DEFAULT_VISUAL_CONFIG),
      "",
      name ? `= #redact(alter: "求职者")[#text(${JSON.stringify(name)})]` : "= 个人简历",
      "",
    ].join("\n");
  }

  private ensureExampleVersion(): void {
    if (!this.readVersion(EXAMPLE_VERSION_ID)) {
      this.saveVersion(EXAMPLE_VERSION_ID, this.loadStarterTypst(), {
        name: "简历示例",
        versionTag: "示例",
        readOnly: true,
      });
    }
  }

  ensureInitialized(opts?: { seedStarter?: boolean; jdId?: string }): WorkspaceStateResponse {
    this.ensureDirs();
    if (!fs.existsSync(this.profilePath)) {
      const now = new Date().toISOString();
      writeFileAtomicSync(
        this.profilePath,
        JSON.stringify({ ...DEFAULT_RESUME_PROFILE, updatedAt: now }, null, 2) + "\n",
      );
    }
    if (!fs.existsSync(this.xpLibPath)) {
      writeFileAtomicSync(this.xpLibPath, "");
    }

    if (opts?.seedStarter !== false) {
      const existingVersions = this.listVersions().filter((version) => !version.readOnly);
      if (existingVersions.length === 0) {
        const profile = this.readProfile();
        const starterCode = this.loadBlankTypst(profile);
        this.saveVersion(STARTER_VERSION_META.id, starterCode, {
          name: STARTER_VERSION_META.blankName,
          versionTag: STARTER_VERSION_META.versionTag,
          ...(opts?.jdId ? { jdId: opts.jdId } : {}),
        });
      } else if (
        opts?.jdId &&
        existingVersions.length === 1 &&
        existingVersions[0]?.id === STARTER_VERSION_META.id &&
        !existingVersions[0]?.jdId
      ) {
        const starter = this.readVersion(STARTER_VERSION_META.id);
        if (starter) this.saveVersion(starter.meta.id, starter.typstCode, { jdId: opts.jdId });
      }
    }

    return this.getState();
  }

  getState(): WorkspaceStateResponse {
    const initialized = this.isInitialized();
    if (initialized) this.ensureExampleVersion();
    const profile = this.readProfile();
    const records = this.readXpRecords();
    const experiences = records.filter((r): r is ExperienceRecord => r.kind === "experience");
    const bullets = records.filter((r): r is BulletRecord => r.kind === "bullet");
    const jds = this.listJDs();
    const versions = this.listVersions();
    const applications = this.listApplications();

    return {
      ok: true,
      cwd: this.workspaceDir,
      reversumeDir: this.rootDir,
      initialized,
      profile,
      experiences,
      bullets,
      jds,
      versions,
      applications,
      activeVersionId: (versions.find((version) => !version.readOnly) ?? versions[0])?.id,
    };
  }

  readProfile(): ResumeProfile {
    if (!fs.existsSync(this.profilePath)) {
      return { ...DEFAULT_RESUME_PROFILE };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.profilePath, "utf8"));
      return ResumeProfileSchema.parse(raw);
    } catch {
      return { ...DEFAULT_RESUME_PROFILE };
    }
  }

  saveProfile(patch: Partial<ResumeProfile>): ResumeProfile {
    this.ensureDirs();
    const current = this.readProfile();
    const mergedRoleSessions =
      patch.roleSessions !== undefined
        ? Object.fromEntries(
            Object.entries({
              ...(current.roleSessions ?? {}),
              ...patch.roleSessions,
            }).filter(([, v]) => typeof v === "string" && v.trim().length > 0),
          )
        : current.roleSessions;
    const merged = ResumeProfileSchema.parse({
      ...current,
      ...patch,
      ...(mergedRoleSessions !== undefined ? { roleSessions: mergedRoleSessions } : {}),
      updatedAt: new Date().toISOString(),
    });
    writeFileAtomicSync(this.profilePath, JSON.stringify(merged, null, 2) + "\n");
    return merged;
  }

  readXpRecords(): XpRecord[] {
    if (!fs.existsSync(this.xpLibPath)) return [];
    const text = fs.readFileSync(this.xpLibPath, "utf8");
    const lines = text.split(/\r?\n/);
    const map = new Map<string, XpRecord>();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = XpRecordSchema.parse(JSON.parse(trimmed));
        map.set(`${parsed.kind}:${parsed.id}`, parsed);
      } catch {
        // Ignore malformed lines
      }
    }
    return [...map.values()];
  }

  private writeXpRecordsAtomic(records: XpRecord[]): {
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  } {
    this.ensureDirs();
    const experiences = records.filter((r): r is ExperienceRecord => r.kind === "experience");
    const bullets = records.filter((r): r is BulletRecord => r.kind === "bullet");
    const ordered: XpRecord[] = [...experiences, ...bullets];
    const jsonl = ordered.map((r) => JSON.stringify(r)).join("\n") + (ordered.length > 0 ? "\n" : "");
    writeFileAtomicSync(this.xpLibPath, jsonl);
    return { experiences, bullets };
  }

  queryXpLib(filter?: XpQueryFilter): {
    profile: ResumeProfile;
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  } {
    const profile = this.readProfile();
    const records = this.readXpRecords();
    let experiences = records.filter((r): r is ExperienceRecord => r.kind === "experience");
    let bullets = records.filter((r): r is BulletRecord => r.kind === "bullet");

    if (filter?.section) {
      const normSection = normalizeResumeSection(filter.section);
      experiences = experiences.filter(
        (e) =>
          normalizeResumeSection(e.section) === normSection ||
          e.section.toLowerCase().includes(filter.section!.toLowerCase()),
      );
      const allowedExpIds = new Set(experiences.map((e) => e.id));
      bullets = bullets.filter((b) => allowedExpIds.has(b.expId));
    }

    if (filter?.expId) {
      experiences = experiences.filter((e) => e.id === filter.expId);
      bullets = bullets.filter((b) => b.expId === filter.expId);
    }

    if (filter?.verifiedOnly) {
      bullets = bullets.filter((b) => b.verified);
    }

    if (filter?.tag) {
      const tagNeedle = filter.tag.toLowerCase();
      bullets = bullets.filter((b) => b.tags.some((t) => t.toLowerCase().includes(tagNeedle)));
      const expWithMatchingBullets = new Set(bullets.map((b) => b.expId));
      experiences = experiences.filter(
        (e) =>
          expWithMatchingBullets.has(e.id) ||
          (e.tags ?? []).some((t) => t.toLowerCase().includes(tagNeedle)),
      );
    }

    if (filter?.keyword) {
      const kw = filter.keyword.toLowerCase();
      const matchedBullets = bullets.filter((b) =>
        [b.typstSpec, b.topic ?? "", b.star.s, b.star.t, b.star.a, b.star.r, ...b.tags]
          .join(" ")
          .toLowerCase()
          .includes(kw),
      );
      const matchedExpIds = new Set(matchedBullets.map((b) => b.expId));
      const matchedExps = experiences.filter(
        (e) =>
          matchedExpIds.has(e.id) ||
          [e.title, e.role, e.subtitle ?? "", e.summary, ...(e.tags ?? [])]
            .join(" ")
            .toLowerCase()
            .includes(kw),
      );
      const keptExpIds = new Set(matchedExps.map((e) => e.id));
      experiences = matchedExps;
      bullets = bullets.filter(
        (b) => matchedBullets.includes(b) || keptExpIds.has(b.expId),
      );
    }

    return { profile, experiences, bullets };
  }

  upsertXpRecords(incoming: XpRecord[]): {
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  } {
    const existing = this.readXpRecords();
    const map = new Map<string, XpRecord>();
    for (const r of existing) {
      map.set(`${r.kind}:${r.id}`, r);
    }

    const now = new Date().toISOString();
    for (const item of incoming) {
      if (item.kind === "experience") {
        const validated = ExperienceRecordSchema.parse({
          ...item,
          section: normalizeResumeSection(item.section),
          updatedAt: item.updatedAt || now,
        });
        map.set(`experience:${validated.id}`, validated);
      } else {
        const validated = BulletRecordSchema.parse({
          ...item,
          updatedAt: item.updatedAt || now,
        });
        map.set(`bullet:${validated.id}`, validated);
      }
    }

    return this.writeXpRecordsAtomic([...map.values()]);
  }

  replaceXpRecords(incoming: XpRecord[]): {
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  } {
    const now = new Date().toISOString();
    const normalized: XpRecord[] = incoming.map((item) =>
      item.kind === "experience"
        ? ExperienceRecordSchema.parse({
            ...item,
            section: normalizeResumeSection(item.section),
            updatedAt: item.updatedAt || now,
          })
        : BulletRecordSchema.parse({
            ...item,
            updatedAt: item.updatedAt || now,
          }),
    );
    return this.writeXpRecordsAtomic(normalized);
  }

  deleteXpRecords(
    ids: string[],
    cascadeBullets = true,
  ): {
    deletedIds: string[];
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  } {
    const idSet = new Set(ids);
    const existing = this.readXpRecords();
    const deletedExpIds = new Set(
      existing.filter((r) => r.kind === "experience" && idSet.has(r.id)).map((r) => r.id),
    );
    const deletedIds: string[] = [];
    const remaining: XpRecord[] = [];

    for (const r of existing) {
      if (idSet.has(r.id) || (cascadeBullets && r.kind === "bullet" && deletedExpIds.has(r.expId))) {
        deletedIds.push(r.id);
      } else {
        remaining.push(r);
      }
    }

    const saved = this.writeXpRecordsAtomic(remaining);
    return {
      deletedIds,
      ...saved,
    };
  }

  listJDs(): JDRecord[] {
    if (!fs.existsSync(this.jdsDir)) return [];
    const list: JDRecord[] = [];
    for (const entry of fs.readdirSync(this.jdsDir)) {
      if (!entry.endsWith(".json")) continue;
      try {
        const parsed = JDRecordSchema.parse(
          JSON.parse(fs.readFileSync(path.join(this.jdsDir, entry), "utf8")),
        );
        list.push(parsed);
      } catch {
        // Ignore invalid JD file
      }
    }
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getJD(id: string): JDRecord | undefined {
    const safeId = sanitizeFileId(id, "jd");
    const filePath = path.join(this.jdsDir, `${safeId}.json`);
    if (!fs.existsSync(filePath)) {
      return this.listJDs().find((j) => j.id === id);
    }
    try {
      return JDRecordSchema.parse(JSON.parse(fs.readFileSync(filePath, "utf8")));
    } catch {
      return undefined;
    }
  }

  saveJD(input: Partial<JDRecord> & { title: string; content: string }): JDRecord {
    this.ensureDirs();
    const now = new Date().toISOString();
    const id = sanitizeFileId(input.id || `jd-${Date.now().toString(36)}`, "jd");
    const existing = this.getJD(id);
    const record = JDRecordSchema.parse({
      ...existing,
      ...input,
      id,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    });
    writeFileAtomicSync(
      path.join(this.jdsDir, `${id}.json`),
      JSON.stringify(record, null, 2) + "\n",
    );

    const currentProfile = this.readProfile();
    if (!currentProfile.onboardingCompleted) {
      this.saveProfile({
        onboardingCompleted: true,
        onboardingDeferredForChat: false,
        ...(currentProfile.intentMode === "undecided" || !currentProfile.intentMode
          ? { intentMode: record.pool === "protected" ? "targeted" : "explore" }
          : {}),
      });
    }

    return record;
  }

  deleteJD(id: string): boolean {
    const safeId = sanitizeFileId(id, "jd");
    const filePath = path.join(this.jdsDir, `${safeId}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  }

  listVersions(): VersionMeta[] {
    if (!fs.existsSync(this.versionsDir)) return [];
    const ids = new Set(fs.readdirSync(this.versionsDir).flatMap((file) => {
      if (file.endsWith(".typ")) return [file.slice(0, -4)];
      if (file.endsWith(".meta.json")) return [file.slice(0, -10)];
      return [];
    }));
    return [...ids].flatMap((id) => {
      const savedMeta = this.readVersionMeta(id);
      const meta = savedMeta?.revisionId ? savedMeta : this.readVersion(id)?.meta;
      return meta ? [meta] : [];
    }).sort((a, b) => Number(!!a.readOnly) - Number(!!b.readOnly) || b.updatedAt.localeCompare(a.updatedAt));
  }

  listVersionRevisions(id: string): VersionMeta[] {
    const safeId = sanitizeFileId(id, "version");
    const head = this.readVersion(safeId)?.meta;
    const directory = this.versionRevisionsDir(safeId);
    const entries = fs.existsSync(directory) ? fs.readdirSync(directory) : [];
    const history = entries.flatMap((entry) => {
      if (!entry.endsWith(".json")) return [];
      const revisionId = entry.slice(0, -5);
      if (revisionId === head?.revisionId) return [];
      const meta = this.readRevision(safeId, revisionId)?.meta;
      return meta && !meta.draftOnly ? [meta] : [];
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return head?.revisionId && !head.draftOnly ? [head, ...history] : history;
  }

  private readVersionHead(id: string): VersionHead | undefined {
    const metaPath = path.join(this.versionsDir, `${id}.meta.json`);
    if (!fs.existsSync(metaPath)) return undefined;
    try {
      const payload = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      const meta = VersionMetaSchema.parse(payload);
      return {
        meta: { ...meta, id, ...(meta.isSnapshot ? { readOnly: true } : {}) },
        publishedDraftToken: typeof payload.publishedDraftToken === "string" ? payload.publishedDraftToken : undefined,
      };
    } catch {
      return undefined;
    }
  }

  private readVersionMeta(id: string): VersionMeta | undefined {
    return this.readVersionHead(id)?.meta;
  }

  private writeVersionMeta(meta: VersionMeta, publishedDraftToken?: string): void {
    const payload = { ...meta, publishedDraftToken };
    writeFileAtomicSync(path.join(this.versionsDir, `${meta.id}.meta.json`), JSON.stringify(payload, null, 2) + "\n");
  }

  private readRevision(id: string, revisionId: string): StoredVersion | undefined {
    if (!REVISION_ID_PATTERN.test(revisionId)) return undefined;
    const filePath = this.revisionPath(id, revisionId);
    if (!fs.existsSync(filePath)) return undefined;
    const snapshot = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const meta = VersionMetaSchema.parse(snapshot.meta);
    if (meta.id !== id || meta.revisionId !== revisionId || typeof snapshot.typstCode !== "string") {
      throw new VersionRevisionError("简历修订文件与索引不一致");
    }
    return { meta, typstCode: snapshot.typstCode };
  }

  private archiveVersion(version: StoredVersion): void {
    const { id, revisionId } = version.meta;
    if (!revisionId) throw new VersionRevisionError("简历版本缺少修订标识");
    const filePath = this.revisionPath(id, revisionId);
    if (!fs.existsSync(filePath)) writeFileAtomicSync(filePath, JSON.stringify(version) + "\n");
  }

  private revisionPdfPath(id: string, revisionId: string, redacted: boolean): string {
    if (!REVISION_ID_PATTERN.test(revisionId)) throw new VersionRevisionError("无效的简历修订 ID");
    const versionDirectory = this.versionRevisionsDir(sanitizeFileId(id, "version"));
    return path.join(versionDirectory, "pdf", `${revisionId}-${redacted ? "redacted" : "original"}.json`);
  }

  readRevisionPdf(id: string, revisionId: string, redacted: boolean): ArchivedRevisionPdf | undefined {
    const filePath = this.revisionPdfPath(id, revisionId, redacted);
    return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : undefined;
  }

  archiveRevisionPdf(version: StoredVersion, redacted: boolean, pdf: ArchivedRevisionPdf): ArchivedRevisionPdf {
    const { id, revisionId, draftOnly } = version.meta;
    if (!revisionId || draftOnly) throw new VersionRevisionError("须先保存简历修订才能归档 PDF");
    this.archiveVersion(version);
    const filePath = this.revisionPdfPath(id, revisionId, redacted);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, JSON.stringify(pdf) + "\n", { flag: "wx", mode: 0o600 });
      try {
        // Install complete bytes once, even if two hosts render the same revision.
        fs.linkSync(temporary, filePath);
        return pdf;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        return JSON.parse(fs.readFileSync(filePath, "utf8"));
      }
    } finally {
      removeUncommittedFile(temporary);
    }
  }

  readVersion(id: string, revisionId?: string): StoredVersion | undefined {
    const safeId = sanitizeFileId(id, "version");
    if (revisionId !== undefined) {
      const snapshot = this.readRevision(safeId, revisionId);
      if (snapshot || !revisionId.startsWith("legacy-")) return snapshot;
    }
    const savedMeta = this.readVersionMeta(safeId);
    if (savedMeta?.revisionId) {
      if (revisionId !== undefined) return undefined;
      const snapshot = this.readRevision(safeId, savedMeta.revisionId);
      if (!snapshot) throw new VersionRevisionError("找不到版本指向的简历修订");
      return { meta: savedMeta, typstCode: snapshot.typstCode };
    }
    const typPath = path.join(this.versionsDir, `${safeId}.typ`);
    if (!fs.existsSync(typPath)) return undefined;
    const typstCode = fs.readFileSync(typPath, "utf8");
    const legacyRevisionId = `legacy-${createHash("sha256").update(typstCode).digest("hex").slice(0, 20)}`;
    if (revisionId !== undefined && revisionId !== legacyRevisionId) return undefined;
    const iso = new Date(fs.statSync(typPath).mtimeMs).toISOString();
    const legacy: StoredVersion = {
      meta: {
        id: safeId,
        name: safeId,
        versionTag: "v0.1",
        createdAt: iso,
        updatedAt: iso,
        ...savedMeta,
        revisionId: legacyRevisionId,
      },
      typstCode,
    };
    if (revisionId !== undefined) this.archiveVersion(legacy);
    return legacy;
  }

  saveVersion(
    id: string,
    typstCode: string,
    metaPatch?: Partial<VersionMeta>,
    opts?: { sourceRevisionId?: string; expectedDraftToken?: string | null },
  ): VersionMeta {
    const safeId = sanitizeFileId(id, "version");
    const existing = this.readVersion(safeId);
    if (existing?.meta.readOnly) throw new ReadOnlyVersionError("此简历版本为只读，请复制后编辑");
    if (opts?.sourceRevisionId !== undefined && existing?.meta.revisionId !== opts.sourceRevisionId) {
      throw new VersionConflictError("当前版本已有更新，请重新读取后保存，或将草稿另存为新版本");
    }
    const draft = opts?.expectedDraftToken !== undefined
      ? this.requireDraftToken(safeId, opts.expectedDraftToken)
      : undefined;
    if (draft && (draft.typstCode !== typstCode || draft.sourceRevisionId !== existing?.meta.revisionId)) {
      throw new VersionConflictError("该草稿的内容或来源已更改，请重新读取后保存");
    }

    this.ensureDirs();
    if (!fs.existsSync(this.xpLibPath)) {
      writeFileAtomicSync(this.xpLibPath, "");
    }
    if (!fs.existsSync(this.profilePath)) {
      writeFileAtomicSync(
        this.profilePath,
        JSON.stringify({ ...DEFAULT_RESUME_PROFILE, updatedAt: new Date().toISOString() }, null, 2) + "\n",
      );
    }

    const previous = existing?.meta;
    const now = new Date().toISOString();
    const sourceChanged = !existing || existing.typstCode !== typstCode;
    const draftOnly = metaPatch && Object.hasOwn(metaPatch, "draftOnly")
      ? metaPatch.draftOnly
      : !sourceChanged && !draft ? previous?.draftOnly : undefined;
    const newRevision = sourceChanged || !!draftOnly !== !!previous?.draftOnly;
    const revisionId = newRevision ? `rev-${randomUUID()}` : previous?.revisionId;

    const meta = VersionMetaSchema.parse({
      ...previous,
      ...metaPatch,
      id: safeId,
      name: metaPatch?.name || previous?.name || safeId,
      versionTag: metaPatch?.versionTag || previous?.versionTag || "v0.1",
      revisionId,
      draftOnly,
      createdAt: previous?.createdAt ?? metaPatch?.createdAt ?? now,
      updatedAt: now,
    });

    const previousHead = this.readVersionHead(safeId);
    if (existing && !previousHead?.meta.revisionId) {
      this.archiveVersion(existing);
    }
    if (newRevision) this.archiveVersion({ meta, typstCode });
    try {
      // The head commits the revision and retires the published backup.
      this.writeVersionMeta(meta, draft?.token ?? previousHead?.publishedDraftToken);
    } catch (err) {
      if (newRevision && revisionId) removeUncommittedFile(this.revisionPath(safeId, revisionId));
      throw err;
    }

    if (!draftOnly) {
      const mirrorPath = path.join(this.versionsDir, `${safeId}.typ`);
      try {
        if (newRevision || !fs.existsSync(mirrorPath) || fs.readFileSync(mirrorPath, "utf8") !== typstCode) {
          writeFileAtomicSync(mirrorPath, typstCode);
        }
      } catch {
        // The legacy mirror is refreshed on subsequent saves. The committed revision is authoritative.
      }
    }
    return meta;
  }

  getDraft(id: string): VersionDraft | undefined {
    const safeId = sanitizeFileId(id, "version");
    const filePath = this.draftPath(safeId);
    if (!fs.existsSync(filePath)) return undefined;
    const draft = VersionDraftSchema.parse(JSON.parse(fs.readFileSync(filePath, "utf8")));
    return this.readVersionHead(safeId)?.publishedDraftToken === draft.token ? undefined : draft;
  }

  private requireDraftToken(id: string, expectedToken?: string | null): VersionDraft | undefined {
    const draft = this.getDraft(id);
    if (expectedToken !== undefined && expectedToken !== (draft?.token ?? null)) {
      throw new VersionConflictError("草稿已在其他位置更新，请保留当前内容并重新读取草稿");
    }
    return draft;
  }

  saveDraft(id: string, sourceRevisionId: string, typstCode: string, expectedDraftToken?: string | null): VersionDraft {
    const safeId = sanitizeFileId(id, "version");
    const existing = this.readVersion(safeId);
    if (existing?.meta.readOnly) throw new ReadOnlyVersionError("此简历版本为只读，请复制后编辑");
    if (!existing || !this.readVersion(safeId, sourceRevisionId)) {
      throw new VersionRevisionError("找不到草稿对应的版本修订");
    }
    const previous = this.requireDraftToken(safeId, expectedDraftToken);
    if (previous?.sourceRevisionId === sourceRevisionId && previous.typstCode === typstCode) return previous;

    const draft: VersionDraft = {
      versionId: safeId,
      sourceRevisionId,
      typstCode,
      token: randomUUID(),
      ...(previous?.sourceRevisionId === sourceRevisionId ? { previousToken: previous.token } : {}),
      updatedAt: new Date().toISOString(),
    };
    writeFileAtomicSync(this.draftPath(safeId), JSON.stringify(draft) + "\n");
    return draft;
  }

  discardDraft(id: string, expectedDraftToken?: string | null): boolean {
    const safeId = sanitizeFileId(id, "version");
    if (!this.requireDraftToken(safeId, expectedDraftToken)) return false;
    fs.unlinkSync(this.draftPath(safeId));
    return true;
  }

  deleteVersion(id: string): boolean {
    const safeId = sanitizeFileId(id, "version");
    const existing = this.readVersion(safeId);
    if (safeId === EXAMPLE_VERSION_ID && existing?.meta.readOnly) {
      throw new ReadOnlyVersionError("内置简历示例为只读");
    }
    if (existing) this.archiveVersion(existing);
    const typPath = path.join(this.versionsDir, `${safeId}.typ`);
    const metaPath = path.join(this.versionsDir, `${safeId}.meta.json`);
    let removed = false;
    if (fs.existsSync(typPath)) {
      fs.unlinkSync(typPath);
      removed = true;
    }
    if (fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
      removed = true;
    }
    if (removed) this.discardDraft(safeId);
    return removed;
  }

  saveRawImportArchive(fileName: string, rawText: string): string {
    this.ensureDirs();
    const safeName = sanitizeFileId(fileName, "import");
    const outPath = path.join(this.importsDir, `${Date.now()}-${safeName}.txt`);
    writeFileAtomicSync(outPath, rawText);
    return outPath;
  }

  private readApplicationsRaw(): ApplicationRecord[] {
    if (!fs.existsSync(this.applicationsPath)) return [];
    const text = fs.readFileSync(this.applicationsPath, "utf8");
    const lines = text.split(/\r?\n/);
    const map = new Map<string, ApplicationRecord>();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = ApplicationRecordSchema.parse(JSON.parse(trimmed));
        map.set(parsed.id, parsed);
      } catch {
        // Ignore malformed lines
      }
    }
    return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private writeApplicationsAtomic(records: ApplicationRecord[]): ApplicationRecord[] {
    this.ensureDirs();
    const sorted = [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const jsonl =
      sorted.map((r) => JSON.stringify(r)).join("\n") + (sorted.length > 0 ? "\n" : "");
    writeFileAtomicSync(this.applicationsPath, jsonl);
    return sorted;
  }

  listApplications(): ApplicationRecord[] {
    return this.readApplicationsRaw();
  }

  getApplication(id: string): ApplicationRecord | undefined {
    return this.readApplicationsRaw().find((a) => a.id === id);
  }

  private resolveApplicationVersion(
    input: Pick<ApplicationRecord, "versionId" | "versionTag" | "revisionId">,
    existing: ApplicationRecord | undefined,
    pin: boolean,
  ): Pick<ApplicationRecord, "versionId" | "versionTag" | "revisionId"> {
    const submitted = hasSubmittedApplication(existing?.status, existing);
    if (submitted && existing?.revisionId) {
      if ((input.versionId !== undefined && input.versionId !== existing.versionId) ||
          (input.revisionId !== undefined && input.revisionId !== existing.revisionId)) {
        throw new VersionConflictError("投递记录已固定到原简历修订");
      }
      return { versionId: existing.versionId, versionTag: existing.versionTag, revisionId: existing.revisionId };
    }

    const versionId = input.versionId ?? existing?.versionId;
    const revisionId = input.revisionId ?? (versionId === existing?.versionId ? existing?.revisionId : undefined);
    const versionTag = input.versionTag ?? existing?.versionTag;
    if (revisionId && !versionId) throw new VersionRevisionError("选择简历修订时需要同时指定简历版本");
    if (versionId && (revisionId || (pin && !submitted))) {
      const source = this.readVersion(versionId, revisionId);
      if (!source || source.meta.draftOnly) throw new VersionRevisionError("找不到可用于投递的简历修订");
      this.archiveVersion(source);
      return { versionId: source.meta.id, versionTag: source.meta.versionTag, revisionId: source.meta.revisionId };
    }
    return { versionId, versionTag, revisionId: undefined };
  }

  saveApplication(
    input: Partial<ApplicationRecord> & { company: string; roleTitle: string },
    opts?: { markAppliedNow?: boolean },
  ): ApplicationRecord {
    this.ensureDirs();
    const now = new Date().toISOString();
    const existingList = this.readApplicationsRaw();
    const id = sanitizeFileId(
      input.id || `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      "app",
    );
    const existing = existingList.find((a) => a.id === id);

    const nextStatus: ApplicationStatus =
      opts?.markAppliedNow && (!input.status || input.status === "planned")
        ? "applied"
        : (input.status ?? existing?.status ?? "planned");

    const baseTimeline = Array.isArray(input.timeline)
      ? [...input.timeline]
      : [...(existing?.timeline ?? [])];

    const submitted = opts?.markAppliedNow === true
      || hasSubmittedApplication(existing?.status, existing)
      || hasSubmittedApplication(nextStatus, { appliedAt: input.appliedAt ?? existing?.appliedAt, timeline: baseTimeline });
    const version = this.resolveApplicationVersion(input, existing, submitted);

    let appliedAt = input.appliedAt ?? existing?.appliedAt;
    const shouldStampApplied =
      opts?.markAppliedNow === true || (nextStatus === "applied" && !appliedAt);
    if (shouldStampApplied) {
      appliedAt = input.appliedAt ?? appliedAt ?? now;
      const alreadyLoggedApplied = baseTimeline.some(
        (entry) => entry.status === "applied" && entry.at === appliedAt,
      );
      if (!alreadyLoggedApplied) {
        baseTimeline.push({
          id: `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          at: appliedAt,
          status: "applied",
          stage: "已投递",
          ...(version.versionTag ? { note: `使用版本 ${version.versionTag}` } : {}),
        });
      }
    }

    const record = ApplicationRecordSchema.parse({
      ...existing,
      ...input,
      ...version,
      id,
      company: input.company.trim(),
      roleTitle: input.roleTitle.trim(),
      pool: input.pool ?? existing?.pool ?? "practice",
      status: nextStatus,
      submitted: submitted ? true : undefined,
      ...(appliedAt !== undefined ? { appliedAt } : {}),
      timeline: baseTimeline,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    });

    const map = new Map(existingList.map((item) => [item.id, item]));
    map.set(record.id, record);
    this.writeApplicationsAtomic([...map.values()]);
    return record;
  }

  advanceApplication(input: {
    id: string;
    status?: ApplicationStatus;
    revisionId?: string;
    interviewStage?: string;
    nextInterviewAt?: string;
    note?: string;
    at?: string;
  }): ApplicationRecord | undefined {
    const existingList = this.readApplicationsRaw();
    const existing = existingList.find((a) => a.id === input.id);
    if (!existing) return undefined;

    const now = new Date().toISOString();
    const at = input.at?.trim() || now;
    const nextStatus: ApplicationStatus = input.status ?? existing.status;
    const submitted = hasSubmittedApplication(existing.status, existing) || hasSubmittedApplication(nextStatus, existing);
    const version = this.resolveApplicationVersion(
      { revisionId: input.revisionId }, existing, submitted,
    );
    const nextInterviewStage =
      input.interviewStage !== undefined
        ? input.interviewStage.trim() || undefined
        : existing.interviewStage;
    const nextInterviewAt =
      input.nextInterviewAt !== undefined
        ? input.nextInterviewAt.trim() || undefined
        : existing.nextInterviewAt;

    let appliedAt = existing.appliedAt;
    const newlyApplied = nextStatus === "applied" && !appliedAt;
    if (newlyApplied) {
      appliedAt = at;
    }

    const stageLabel =
      input.interviewStage?.trim() ||
      APPLICATION_STATUS_LABELS[nextStatus] ||
      "进度更新";
    const noteText =
      input.note?.trim() ||
      (newlyApplied && version.versionTag ? `使用版本 ${version.versionTag}` : undefined);

    const timeline = [
      ...existing.timeline,
      {
        id: `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        at,
        status: nextStatus,
        stage: stageLabel,
        ...(noteText ? { note: noteText } : {}),
      },
    ];

    const record = ApplicationRecordSchema.parse({
      ...existing,
      ...version,
      status: nextStatus,
      submitted: submitted ? true : undefined,
      appliedAt,
      interviewStage: nextInterviewStage,
      nextInterviewAt,
      timeline,
      updatedAt: now,
    });

    const map = new Map(existingList.map((item) => [item.id, item]));
    map.set(record.id, record);
    this.writeApplicationsAtomic([...map.values()]);
    return record;
  }

  deleteApplication(id: string): boolean {
    const existingList = this.readApplicationsRaw();
    const remaining = existingList.filter((a) => a.id !== id);
    if (remaining.length === existingList.length) {
      return false;
    }
    this.writeApplicationsAtomic(remaining);
    return true;
  }
}
