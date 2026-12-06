import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  APPLICATION_STATUS_LABELS,
  ApplicationRecordSchema,
  BulletRecordSchema,
  DEFAULT_RESUME_PROFILE,
  ExperienceRecordSchema,
  JDRecordSchema,
  ResumeProfileSchema,
  VersionMetaSchema,
  XpRecordSchema,
  normalizeResumeSection,
  type ApplicationRecord,
  type ApplicationStatus,
  type BulletRecord,
  type ExperienceRecord,
  type JDRecord,
  type ResumeProfile,
  type VersionMeta,
  type XpRecord,
} from "../shared/schema.js";
import {
  STARTER_VERSION_META,
  buildStarterTypst,
} from "../shared/placeholders.js";
import type {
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
  fs.writeFileSync(tmpPath, content);
  fs.renameSync(tmpPath, targetPath);
}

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
      const existingVersions = this.listVersions();
      if (existingVersions.length === 0) {
        const profile = this.readProfile();
        const starterCode = this.loadStarterTypst(profile);
        this.saveVersion(STARTER_VERSION_META.id, starterCode, {
          name: STARTER_VERSION_META.name,
          versionTag: STARTER_VERSION_META.versionTag,
          notes: STARTER_VERSION_META.notes,
          ...(opts?.jdId ? { jdId: opts.jdId } : {}),
        });
      } else if (
        opts?.jdId &&
        existingVersions.length === 1 &&
        existingVersions[0]?.id === STARTER_VERSION_META.id &&
        !existingVersions[0]?.jdId
      ) {
        const profile = this.readProfile();
        const starterCode = this.loadStarterTypst(profile);
        this.saveVersion(STARTER_VERSION_META.id, starterCode, {
          ...existingVersions[0],
          jdId: opts.jdId,
        });
      }
    }

    return this.getState();
  }

  getState(): WorkspaceStateResponse {
    const initialized = this.isInitialized();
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
      activeVersionId: versions[0]?.id,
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
    const metas: VersionMeta[] = [];
    const entries = fs.readdirSync(this.versionsDir);
    const typFiles = entries.filter((f) => f.endsWith(".typ"));

    for (const typFile of typFiles) {
      const id = typFile.slice(0, -4);
      const typPath = path.join(this.versionsDir, typFile);
      const metaPath = path.join(this.versionsDir, `${id}.meta.json`);
      if (fs.existsSync(metaPath)) {
        try {
          const parsed = VersionMetaSchema.parse(
            JSON.parse(fs.readFileSync(metaPath, "utf8")),
          );
          metas.push(parsed);
          continue;
        } catch {
          // Fall through to synthesized metadata
        }
      }
      const stat = fs.statSync(typPath);
      const iso = new Date(stat.mtimeMs).toISOString();
      metas.push({
        id,
        name: id,
        versionTag: "v0.1",
        createdAt: iso,
        updatedAt: iso,
      });
    }

    return metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  readVersion(id: string): { meta: VersionMeta; typstCode: string } | undefined {
    const safeId = sanitizeFileId(id, "version");
    const typPath = path.join(this.versionsDir, `${safeId}.typ`);
    if (!fs.existsSync(typPath)) return undefined;

    const typstCode = fs.readFileSync(typPath, "utf8");
    const metaPath = path.join(this.versionsDir, `${safeId}.meta.json`);
    if (fs.existsSync(metaPath)) {
      try {
        const meta = VersionMetaSchema.parse(JSON.parse(fs.readFileSync(metaPath, "utf8")));
        return { meta, typstCode };
      } catch {
        // Fallback below
      }
    }

    const iso = new Date(fs.statSync(typPath).mtimeMs).toISOString();
    return {
      meta: {
        id: safeId,
        name: safeId,
        versionTag: "v0.1",
        createdAt: iso,
        updatedAt: iso,
      },
      typstCode,
    };
  }

  saveVersion(
    id: string,
    typstCode: string,
    metaPatch?: Partial<VersionMeta>,
  ): VersionMeta {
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

    const safeId = sanitizeFileId(id, "version");
    const existing = this.readVersion(safeId)?.meta;
    const now = new Date().toISOString();

    const meta = VersionMetaSchema.parse({
      ...existing,
      ...metaPatch,
      id: safeId,
      name: metaPatch?.name || existing?.name || safeId,
      versionTag: metaPatch?.versionTag || existing?.versionTag || "v0.1",
      createdAt: existing?.createdAt ?? metaPatch?.createdAt ?? now,
      updatedAt: now,
    });

    writeFileAtomicSync(path.join(this.versionsDir, `${safeId}.typ`), typstCode);
    writeFileAtomicSync(
      path.join(this.versionsDir, `${safeId}.meta.json`),
      JSON.stringify(meta, null, 2) + "\n",
    );
    return meta;
  }

  deleteVersion(id: string): boolean {
    const safeId = sanitizeFileId(id, "version");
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

    const versionTag =
      input.versionTag !== undefined ? input.versionTag : existing?.versionTag;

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
          ...(versionTag ? { note: `使用版本 ${versionTag}` } : {}),
        });
      }
    }

    const record = ApplicationRecordSchema.parse({
      ...existing,
      ...input,
      id,
      company: input.company.trim(),
      roleTitle: input.roleTitle.trim(),
      pool: input.pool ?? existing?.pool ?? "practice",
      status: nextStatus,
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
      (newlyApplied && existing.versionTag ? `使用版本 ${existing.versionTag}` : undefined);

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
      status: nextStatus,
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
