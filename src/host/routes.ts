import type { IncomingMessage, ServerResponse } from "node:http";
import {
  BulletRecordSchema,
  ExperienceRecordSchema,
  evaluateLayoutVerdict,
  normalizeResumeSection,
  type BulletRecord,
  type CompileReport,
  type CompileTelemetry,
  type ExperienceRecord,
  type JDPool,
  type XpRecord,
} from "../shared/schema.js";
import {
  parseTypstBlocks,
  parseVisualConfig,
  updateVisualConfig,
} from "../shared/typst-blocks.js";
import {
  REVERSUME_API_BASE,
  type AdvanceApplicationRequest,
  type CheckedPdfExportResponse,
  type DraftRequest,
  type DraftResponse,
  type DeleteApplicationRequest,
  type DeleteJDRequest,
  type DeleteVersionRequest,
  type DeleteXpLibRequest,
  type ImportDocumentRequest,
  type InitWorkspaceRequest,
  type ReversumeHostServices,
  type SaveApplicationRequest,
  type SaveJDRequest,
  type SaveVersionRequest,
  type UpdateProfileRequest,
  type UpsertXpLibRequest,
  type VersionRevisionsResponse,
} from "../shared/api-types.js";
import { ReadOnlyVersionError, VersionConflictError } from "./store.js";
import { ImportPreviewConflictError } from "./importer.js";
import { compileSubmissionRevision, renderRevisionPdf, startsSubmission, SubmissionRevisionError } from "./version-output.js";

export interface WebRouteLike {
  kind: "exact" | "prefix";
  path: string;
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
}

export interface WebServerLike {
  register(route: WebRouteLike): () => void;
}

export interface RoutesHostContext {
  webServer?: WebServerLike;
  get?: (name: string) => unknown;
}

const JSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(payload));
}

function sendError(res: ServerResponse, status: number, err: unknown): void {
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : "Unknown server error";
  sendJson(res, status, { ok: false, error: message });
}

async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage,
  maxBytes = 25 * 1024 * 1024,
): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error(`Request payload exceeds limit (${maxBytes} bytes)`);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

function parseQuery(req: IncomingMessage): URLSearchParams {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  return url.searchParams;
}

function stripPdfBytes(report: CompileReport): CompileReport {
  const { pdfBytes: _ignored, ...rest } = report;
  return rest;
}

function toTelemetry(report: CompileReport): CompileTelemetry {
  return {
    ok: report.ok,
    pageCount: report.pageCount,
    fillRatio: report.fillRatio,
    pageHeightsPt: report.pageHeightsPt,
    overflowPt: report.overflowPt,
    compiledAt: report.compiledAt,
    diagnosticsCount: report.diagnostics.length,
  };
}

function decodeBase64Upload(b64: string): Buffer {
  const commaIdx = b64.indexOf(",");
  const clean = b64.startsWith("data:") && commaIdx !== -1 ? b64.slice(commaIdx + 1) : b64;
  return Buffer.from(clean, "base64");
}

function contentDispositionAttachment(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function registerReversumeRoutes(
  ctx: RoutesHostContext,
  services: ReversumeHostServices,
): () => void {
  const webServer =
    typeof ctx?.get === "function"
      ? (ctx.get("webServer") as WebServerLike | undefined)
      : ctx?.webServer;
  if (!webServer || typeof webServer.register !== "function") {
    return () => {};
  }

  const disposers: Array<() => void> = [];

  const mount = (
    subpath: string,
    allowedMethods: string[],
    handler: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void,
  ) => {
    const dispose = webServer.register({
      kind: "exact",
      path: `${REVERSUME_API_BASE}${subpath}`,
      handler: async (req, res) => {
        const method = (req.method || "GET").toUpperCase();
        if (method === "OPTIONS") {
          res.writeHead(204, JSON_HEADERS);
          res.end();
          return;
        }
        if (!allowedMethods.includes(method)) {
          sendError(res, 405, `Method ${method} not allowed (expected ${allowedMethods.join(", ")})`);
          return;
        }
        try {
          await handler(req, res);
        } catch (err) {
          const status = err instanceof VersionConflictError || err instanceof ReadOnlyVersionError || err instanceof ImportPreviewConflictError
            ? 409
            : err instanceof SubmissionRevisionError
              ? 422
              : 400;
          sendError(res, status, err);
        }
      },
    });
    disposers.push(dispose);
  };

  const resolveVersionRequest = (q: URLSearchParams, res: ServerResponse) => {
    const id = q.get("id")?.trim();
    const revisionId = q.get("revisionId")?.trim();
    if (!id || revisionId === "") {
      sendError(res, 400, "请提供版本 ID 及有效的修订 ID。");
      return undefined;
    }
    const store = services.resolveWorkspace(q.get("cwd") ?? undefined);
    const found = store.readVersion(id, revisionId);
    if (!found) {
      const target = revisionId ? `版本 "${id}" 的修订 "${revisionId}"` : `版本 "${id}"`;
      sendError(res, 404, `找不到${target}。`);
      return undefined;
    }
    return { store, found };
  };

  // 1. GET /dsh-reversume/api/state
  mount("/state", ["GET"], (req, res) => {
    const q = parseQuery(req);
    const store = services.resolveWorkspace(q.get("cwd") ?? undefined);
    sendJson(res, 200, store.getState());
  });

  // 2. POST /dsh-reversume/api/init
  mount("/init", ["POST"], async (req, res) => {
    const body = await readJsonBody<InitWorkspaceRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);

    if (body.mode === "defer_jd") {
      store.saveProfile({
        ...(body.profile ?? {}),
        intentMode: "undecided",
        onboardingCompleted: false,
        onboardingDeferredForChat: true,
      });
      const state = store.ensureInitialized({ seedStarter: body.seedStarter ?? true });
      sendJson(res, 200, state);
      return;
    }

    if (body.mode === "complete" || body.initialJd !== undefined) {
      const jdTitle = String(body.initialJd?.title ?? "").trim();
      const jdContent = String(body.initialJd?.content ?? "").trim();
      const jdCompany = String(body.initialJd?.company ?? "").trim();
      if (!jdTitle || !jdContent) {
        sendError(res, 400, "请填写完整的目标岗位名称及岗位职责与任职要求（JD 正文不能为空）");
        return;
      }

      const resolvedIntent =
        body.profile?.intentMode === "targeted"
          ? "targeted"
          : body.profile?.intentMode === "explore"
            ? "explore"
            : body.initialJd?.pool === "protected"
              ? "targeted"
              : "explore";

      const resolvedPool: JDPool =
        body.initialJd?.pool === "protected" || body.initialJd?.pool === "practice"
          ? body.initialJd.pool
          : resolvedIntent === "targeted"
            ? "protected"
            : "practice";

      const explicitRoles = (body.profile?.targetRoles ?? [])
        .map((r) => String(r).trim())
        .filter(Boolean);

      store.saveProfile({
        ...(body.profile ?? {}),
        targetRoles: explicitRoles.length > 0 ? explicitRoles : [jdTitle],
        intentMode: resolvedIntent,
        onboardingCompleted: true,
        onboardingDeferredForChat: false,
      });

      const keywords =
        Array.isArray(body.initialJd?.keywords) && body.initialJd.keywords.length > 0
          ? body.initialJd.keywords
          : services.extractJDKeywords(jdContent);

      const savedJd = store.saveJD({
        ...(body.initialJd?.id ? { id: body.initialJd.id } : {}),
        title: jdTitle,
        company: jdCompany,
        pool: resolvedPool,
        content: jdContent,
        keywords,
        ...(body.initialJd?.notes ? { notes: body.initialJd.notes } : {}),
      });

      const state = store.ensureInitialized({
        seedStarter: body.seedStarter ?? true,
        jdId: savedJd.id,
      });
      sendJson(res, 200, state);
      return;
    }

    if (body.profile && Object.keys(body.profile).length > 0) {
      store.saveProfile(body.profile);
    }
    const state = store.ensureInitialized({ seedStarter: body.seedStarter ?? true });
    sendJson(res, 200, state);
  });

  // 3. PUT /dsh-reversume/api/profile (also allow POST for convenience)
  mount("/profile", ["PUT", "POST"], async (req, res) => {
    const body = await readJsonBody<UpdateProfileRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    const profilePatch = body.profile ?? (body as any);
    const saved = store.saveProfile(profilePatch);
    if (profilePatch && typeof profilePatch === "object" && (profilePatch as any).roleSessions) {
      const roles = Object.keys((profilePatch as any).roleSessions).join(",");
      const raw = (ctx as any)?.logger;
      const logger = typeof raw === "function" ? raw("dsh-reversume") : raw;
      const line = `dsh-reversume: roleSessions persisted (roles=${roles})`;
      if (typeof logger?.info === "function") logger.info(line);
      console.info(line);
    }
    sendJson(res, 200, { ok: true, profile: saved });
  });

  // 4. POST /dsh-reversume/api/xplib/upsert
  mount("/xplib/upsert", ["POST"], async (req, res) => {
    const body = await readJsonBody<UpsertXpLibRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    store.ensureInitialized({ seedStarter: false });

    if (body.profile) {
      store.saveProfile(body.profile);
    }

    const now = new Date().toISOString();
    const records: XpRecord[] = [];
    for (const r of body.records ?? []) {
      records.push(r);
    }
    for (const exp of body.experiences ?? []) {
      const normalized: ExperienceRecord = ExperienceRecordSchema.parse({
        ...exp,
        kind: "experience",
        id: exp.id || `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        section: normalizeResumeSection(exp.section),
        updatedAt: now,
      });
      records.push(normalized);
    }
    for (const bul of body.bullets ?? []) {
      const normalized: BulletRecord = BulletRecordSchema.parse({
        ...bul,
        kind: "bullet",
        id: bul.id || `bul-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: now,
      });
      records.push(normalized);
    }

    const updated =
      records.length > 0
        ? store.upsertXpRecords(records)
        : {
            experiences: store.getState().experiences,
            bullets: store.getState().bullets,
          };

    sendJson(res, 200, {
      ok: true,
      experiences: updated.experiences,
      bullets: updated.bullets,
      profile: store.readProfile(),
    });
  });

  // 5. POST /dsh-reversume/api/xplib/delete
  mount("/xplib/delete", ["POST"], async (req, res) => {
    const body = await readJsonBody<DeleteXpLibRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const result = store.deleteXpRecords(ids, body.cascadeBullets ?? true);
    sendJson(res, 200, {
      ok: true,
      ...result,
    });
  });

  // 6. POST /dsh-reversume/api/import
  mount("/import", ["POST"], async (req, res) => {
    const body = await readJsonBody<ImportDocumentRequest>(req);
    const { mode, selection } = body;
    if (mode !== undefined && mode !== "merge" && mode !== "replace" && mode !== "snapshot") {
      sendError(res, 400, "导入方式无效。");
      return;
    }
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);

    const buffer = body.contentBase64 ? decodeBase64Upload(body.contentBase64) : undefined;
    const result = await services.importer.importIntoStore(store, {
      filePath: body.filePath,
      fileName: body.fileName,
      buffer,
      rawText: body.rawText,
      mode,
      dryRun: body.dryRun,
      previewToken: body.previewToken,
      selection,
    });

    sendJson(res, 200, {
      ok: true,
      result,
    });
  });

  // 7. POST /dsh-reversume/api/jds/save
  mount("/jds/save", ["POST"], async (req, res) => {
    const body = await readJsonBody<SaveJDRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    const jdInput = body.jd ?? (body as any);
    if (!jdInput?.title) {
      sendError(res, 400, "JD title is required");
      return;
    }
    const keywords =
      Array.isArray(jdInput.keywords) && jdInput.keywords.length > 0
        ? jdInput.keywords
        : services.extractJDKeywords(jdInput.content ?? "");

    const saved = store.saveJD({
      ...jdInput,
      content: jdInput.content ?? "",
      keywords,
    });

    sendJson(res, 200, {
      ok: true,
      jd: saved,
      jds: store.listJDs(),
      profile: store.readProfile(),
    });
  });

  // 8. POST /dsh-reversume/api/jds/delete
  mount("/jds/delete", ["POST"], async (req, res) => {
    const body = await readJsonBody<DeleteJDRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    if (body.id) {
      store.deleteJD(body.id);
    }
    sendJson(res, 200, {
      ok: true,
      jds: store.listJDs(),
    });
  });

  // 9. GET /dsh-reversume/api/versions/read
  mount("/versions/read", ["GET"], async (req, res) => {
    const resolved = resolveVersionRequest(parseQuery(req), res);
    if (!resolved) return;
    const { store, found } = resolved;

    const report = await services.typstEngine.compile(found.typstCode, {
      workspaceDir: store.workspaceDir,
      includePdf: false,
    });

    const linkedJd = found.meta.jdId ? store.getJD(found.meta.jdId) : undefined;
    const editableVersions = store.listVersions().filter((version) => !version.readOnly && !version.isSnapshot);
    const verdict = evaluateLayoutVerdict(report, {
      jdPool: linkedJd?.pool,
      versionTag: found.meta.versionTag,
      totalVersions: editableVersions.length,
    });

    sendJson(res, 200, {
      ok: true,
      meta: found.meta,
      typstCode: found.typstCode,
      visualConfig: parseVisualConfig(found.typstCode),
      blocks: parseTypstBlocks(found.typstCode),
      compileReport: stripPdfBytes(report),
      verdict,
    });
  });

  mount("/versions/revisions", ["GET"], (req, res) => {
    const q = parseQuery(req);
    const id = q.get("id")?.trim();
    if (!id) {
      sendError(res, 400, "请提供版本 ID。");
      return;
    }
    const store = services.resolveWorkspace(q.get("cwd") ?? undefined);
    const result: VersionRevisionsResponse = { ok: true, revisions: store.listVersionRevisions(id) };
    sendJson(res, 200, result);
  });

  mount("/draft", ["GET", "POST"], async (req, res) => {
    const q = parseQuery(req);
    const body = req.method?.toUpperCase() === "POST" ? await readJsonBody<DraftRequest>(req) : undefined;
    const id = body?.id?.trim() || q.get("id")?.trim();
    if (!id) {
      sendError(res, 400, "请提供草稿所属的版本 ID。");
      return;
    }
    const store = services.resolveWorkspace(body?.cwd ?? q.get("cwd") ?? undefined);
    let draft: DraftResponse["draft"];
    if (!body) {
      if (!store.readVersion(id)) {
        sendError(res, 404, `找不到版本 "${id}"。`);
        return;
      }
      draft = store.getDraft(id) ?? null;
    } else if (body.action === "discard") {
      store.discardDraft(id, body.expectedDraftToken);
      draft = null;
    } else if (body.action === "save" && body.sourceRevisionId?.trim() && typeof body.typstCode === "string") {
      draft = store.saveDraft(id, body.sourceRevisionId, body.typstCode, body.expectedDraftToken);
    } else {
      sendError(res, 400, "请指定草稿操作。暂存草稿时需提供基于的修订 ID 和源码。");
      return;
    }
    const result: DraftResponse = { ok: true, draft };
    sendJson(res, 200, result);
  });

  // 10. POST /dsh-reversume/api/versions/save
  mount("/versions/save", ["POST"], async (req, res) => {
    const body = await readJsonBody<SaveVersionRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    const id = body.id?.trim();
    if (!id) {
      sendError(res, 400, "请提供版本 ID。");
      return;
    }

    const existing = store.readVersion(id);
    if (existing?.meta.readOnly && !body.dryRun) {
      sendError(res, 409, "这是只读版本。可另存为新版本后继续编辑。");
      return;
    }
    if (body.cloneFromRevisionId && !body.cloneFromId) {
      sendError(res, 400, "请指定源修订所属的版本。");
      return;
    }
    if (body.cloneFromId && existing && !body.dryRun) {
      sendError(res, 409, "另存为需要一个新的版本 ID。");
      return;
    }

    const cloneSource = body.cloneFromId
      ? store.readVersion(body.cloneFromId, body.cloneFromRevisionId)
      : undefined;
    if (body.cloneFromId && !cloneSource) {
      sendError(res, 404, "找不到要另存为的源版本或修订。");
      return;
    }
    if (cloneSource?.meta.draftOnly && body.typstCode === undefined) {
      sendError(res, 422, "此版本只有草稿，请在编辑器中使用「另存为」。");
      return;
    }
    const existingMeta = existing?.meta;
    const { name, versionTag, notes, jdId, parentId, parentRevisionId } = body.meta ?? {};
    const effectiveParentId = cloneSource?.meta.id ?? parentId ?? existingMeta?.parentId;
    const effectiveParentRevisionId = cloneSource?.meta.revisionId ?? parentRevisionId;
    if (!cloneSource && parentRevisionId !== undefined && (
      !effectiveParentId || !store.readVersion(effectiveParentId, parentRevisionId)
    )) {
      sendError(res, 404, "找不到新版本所基于的简历修订。");
      return;
    }

    let typstCode = body.typstCode ?? cloneSource?.typstCode ?? existing?.typstCode
      ?? store.loadBlankTypst();
    if (body.visualConfigPatch && Object.keys(body.visualConfigPatch).length > 0) {
      typstCode = updateVisualConfig(typstCode, body.visualConfigPatch);
    }

    const report = await services.typstEngine.compile(typstCode, {
      workspaceDir: store.workspaceDir,
      includePdf: false,
    });
    const telemetry = toTelemetry(report);

    const effectiveJdId = body.clearJdId ? undefined : jdId ?? existingMeta?.jdId;
    const effectiveTag = versionTag ?? existingMeta?.versionTag ?? "v0.1";
    const linkedJd = effectiveJdId ? store.getJD(effectiveJdId) : undefined;

    let saved = false;
    let finalMeta = existingMeta ?? {
      id,
      name: name || id,
      versionTag: effectiveTag,
      jdId: effectiveJdId,
      parentId: effectiveParentId,
      parentRevisionId: effectiveParentRevisionId,
      lastCompile: telemetry,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!body.dryRun && (!body.strictGate || report.ok)) {
      if (!existing && store.readVersion(id)) {
        sendError(res, 409, "同名版本已建立，请重新选择版本 ID。");
        return;
      }
      finalMeta = store.saveVersion(id, typstCode, {
        ...(name !== undefined ? { name } : {}),
        ...(versionTag !== undefined ? { versionTag } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(jdId !== undefined || body.clearJdId ? { jdId: effectiveJdId } : {}),
        ...(cloneSource || parentId !== undefined ? { parentId: effectiveParentId } : {}),
        ...(effectiveParentRevisionId !== undefined || (parentId !== undefined && parentId !== existingMeta?.parentId)
          ? { parentRevisionId: effectiveParentRevisionId }
          : {}),
        ...(existingMeta?.draftOnly && body.typstCode !== undefined ? { draftOnly: undefined } : {}),
        lastCompile: telemetry,
      }, {
        sourceRevisionId: body.sourceRevisionId ?? existingMeta?.revisionId,
        expectedDraftToken: body.expectedDraftToken,
      });
      saved = true;
    }

    const verdict = evaluateLayoutVerdict(report, {
      jdPool: linkedJd?.pool,
      versionTag: finalMeta.versionTag,
      totalVersions: store.listVersions().filter((version) => !version.readOnly && !version.isSnapshot).length,
    });

    sendJson(res, 200, {
      ok: report.ok,
      saved,
      meta: finalMeta,
      typstCode,
      visualConfig: parseVisualConfig(typstCode),
      blocks: parseTypstBlocks(typstCode),
      compileReport: stripPdfBytes(report),
      verdict,
    });
  });

  // 11. POST /dsh-reversume/api/versions/delete
  mount("/versions/delete", ["POST"], async (req, res) => {
    const body = await readJsonBody<DeleteVersionRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    if (body.id) {
      store.deleteVersion(body.id);
    }
    sendJson(res, 200, {
      ok: true,
      versions: store.listVersions(),
    });
  });

  // 12. GET /dsh-reversume/api/versions/pdf
  mount("/versions/pdf", ["GET"], async (req, res) => {
    const q = parseQuery(req);
    const resolved = resolveVersionRequest(q, res);
    if (!resolved) return;
    const { store, found } = resolved;

    const redactParam = q.get("redact");
    const redactOverride =
      redactParam === "1" || redactParam === "true"
        ? true
        : redactParam === "0" || redactParam === "false"
          ? false
          : undefined;

    const result = await renderRevisionPdf(services.typstEngine, store, found, redactOverride);
    if ("report" in result) {
      const { report } = result;
      sendJson(res, 422, {
        ok: false,
        error: report.ok && report.pageCount > 1
          ? "当前修订超过一页。请在编辑器中调整并保存新修订，再导出 PDF。"
          : "Typst 编译失败，无法导出 PDF。",
        diagnostics: report.diagnostics,
      });
      return;
    }

    const { pdf } = result;
    const redacted = pdf.textCheck.redacted;
    const fileName = `${found.meta.name || found.meta.id}${redacted ? "-遮盖模式" : ""}.pdf`;
    if (q.get("textCheck") === "1") {
      const payload: CheckedPdfExportResponse = {
        ok: true,
        fileName,
        ...pdf,
      };
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(payload));
      return;
    }
    const bytes = Buffer.from(pdf.pdfBase64, "base64");
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDispositionAttachment(fileName),
      "Cache-Control": "no-store",
    });
    res.end(bytes);
  });

  // 13. GET /dsh-reversume/api/versions/bundle
  mount("/versions/bundle", ["GET"], async (req, res) => {
    const resolved = resolveVersionRequest(parseQuery(req), res);
    if (!resolved) return;
    const { found } = resolved;
    if (found.meta.draftOnly) throw new SubmissionRevisionError("请先保存草稿为修订。");
    const id = found.meta.id;

    const zipBytes = await services.typstEngine.exportBundleZip(id, found.typstCode);
    const fileName = `${id}-typst-bundle.zip`;
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": String(zipBytes.byteLength),
      "Content-Disposition": contentDispositionAttachment(fileName),
      "Cache-Control": "no-store",
    });
    res.end(Buffer.from(zipBytes));
  });

  // 14. POST /dsh-reversume/api/applications/save
  mount("/applications/save", ["POST"], async (req, res) => {
    const body = await readJsonBody<Partial<SaveApplicationRequest> & Partial<SaveApplicationRequest["application"]>>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    const appInput = body.application ?? body;
    const company = appInput.company?.trim();
    const roleTitle = appInput.roleTitle?.trim();
    if (!company || !roleTitle) {
      sendError(res, 400, "Application company and roleTitle are required");
      return;
    }
    const current = appInput.id ? store.getApplication(appInput.id) : undefined;
    const binding = startsSubmission(current, appInput.status, body.markAppliedNow, appInput)
      ? await compileSubmissionRevision(
          services.typstEngine,
          store,
          appInput.versionId ?? current?.versionId,
          appInput.revisionId ?? (appInput.versionId === undefined || appInput.versionId === current?.versionId
            ? current?.revisionId
            : undefined),
        )
      : undefined;
    const saved = store.saveApplication({ ...appInput, company, roleTitle, ...binding }, {
      markAppliedNow: body.markAppliedNow,
    });
    sendJson(res, 200, {
      ok: true,
      application: saved,
      applications: store.listApplications(),
    });
  });

  // 15. POST /dsh-reversume/api/applications/advance
  mount("/applications/advance", ["POST"], async (req, res) => {
    const body = await readJsonBody<AdvanceApplicationRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    if (!body.id?.trim()) {
      sendError(res, 400, "Application id is required");
      return;
    }
    const id = body.id.trim();
    const current = store.getApplication(id);
    if (!current) {
      sendError(res, 404, `Application "${id}" not found`);
      return;
    }
    const binding = startsSubmission(current, body.status)
      ? await compileSubmissionRevision(services.typstEngine, store, current.versionId, body.revisionId ?? current.revisionId)
      : undefined;
    const updated = store.advanceApplication({
      id,
      status: body.status,
      revisionId: binding?.revisionId ?? body.revisionId,
      interviewStage: body.interviewStage,
      nextInterviewAt: body.nextInterviewAt,
      note: body.note,
      at: body.at,
    });
    if (!updated) {
      sendError(res, 404, `Application "${body.id}" not found`);
      return;
    }
    sendJson(res, 200, {
      ok: true,
      application: updated,
      applications: store.listApplications(),
    });
  });

  // 16. POST /dsh-reversume/api/applications/delete
  mount("/applications/delete", ["POST"], async (req, res) => {
    const body = await readJsonBody<DeleteApplicationRequest>(req);
    const q = parseQuery(req);
    const cwd = body.cwd ?? q.get("cwd") ?? undefined;
    const store = services.resolveWorkspace(cwd);
    if (body.id) {
      store.deleteApplication(body.id);
    }
    sendJson(res, 200, {
      ok: true,
      applications: store.listApplications(),
    });
  });

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // Ignore
      }
    }
  };
}
