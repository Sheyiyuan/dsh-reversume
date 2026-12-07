import {
  REVERSUME_API_BASE,
  type AdvanceApplicationRequest,
  type AdvanceApplicationResponse,
  type CheckedPdfExportResponse,
  type DeleteApplicationResponse,
  type DeleteJDResponse,
  type DeleteVersionResponse,
  type DeleteXpLibResponse,
  type DraftResponse,
  type ImportDocumentRequest,
  type ImportDocumentResponse,
  type InitWorkspaceRequest,
  type SaveApplicationRequest,
  type SaveApplicationResponse,
  type SaveJDRequest,
  type SaveJDResponse,
  type SaveVersionRequest,
  type SaveVersionResponse,
  type UpdateProfileResponse,
  type UpsertXpLibRequest,
  type UpsertXpLibResponse,
  type VersionReadResponse,
  type VersionRevisionsResponse,
  type WorkspaceStateResponse,
} from "../shared/api-types.js";
import type { ResumeProfile } from "../shared/schema.js";

/** Thrown for any non-2xx or `{ ok: false }` API answer, carrying the Host's message. */
export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, v);
  }
  const q = qs.toString();
  return `${REVERSUME_API_BASE}${path}${q ? `?${q}` : ""}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError(`服务端返回了非 JSON 响应（HTTP ${res.status}）`, res.status);
  }
  const obj = (body ?? {}) as { ok?: boolean; error?: string; compileReport?: unknown };
  // A compile-gated save answers `ok: false` WITH a compile report: that is data, not a failure.
  if (obj.compileReport !== undefined) return body as T;
  if (!res.ok || obj.ok === false) {
    throw new ApiError(obj.error || `请求失败（HTTP ${res.status}）`, res.status);
  }
  return body as T;
}

async function getJson<T>(path: string, params: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const res = await fetch(withQuery(path, params), { cache: "no-store", signal });
  return parseJson<T>(res);
}

async function sendJson<T>(method: "POST" | "PUT", path: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${REVERSUME_API_BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal,
  });
  return parseJson<T>(res);
}

/** Thin, cwd-bound wrapper around every `/dsh-reversume/api/*` route. */
export function createApi(cwd: string | undefined) {
  const c = cwd || undefined;
  return {
    cwd: c,
    state: (signal?: AbortSignal) => getJson<WorkspaceStateResponse>("/state", { cwd: c }, signal),
    init: (opts?: boolean | Omit<InitWorkspaceRequest, "cwd">) =>
      sendJson<WorkspaceStateResponse>(
        "POST",
        "/init",
        typeof opts === "boolean" || opts === undefined
          ? { cwd: c, seedStarter: opts ?? true }
          : { seedStarter: true, ...opts, cwd: c },
      ),
    saveProfile: (profile: Partial<ResumeProfile>) =>
      sendJson<UpdateProfileResponse>("PUT", "/profile", { cwd: c, profile }),
    upsertXp: (req: Omit<UpsertXpLibRequest, "cwd">) =>
      sendJson<UpsertXpLibResponse>("POST", "/xplib/upsert", { ...req, cwd: c }),
    deleteXp: (ids: string[], cascadeBullets = true) =>
      sendJson<DeleteXpLibResponse>("POST", "/xplib/delete", { cwd: c, ids, cascadeBullets }),
    importDoc: (req: Omit<ImportDocumentRequest, "cwd">) =>
      sendJson<ImportDocumentResponse>("POST", "/import", { ...req, cwd: c }),
    saveJD: (jd: SaveJDRequest["jd"]) => sendJson<SaveJDResponse>("POST", "/jds/save", { cwd: c, jd }),
    deleteJD: (id: string) => sendJson<DeleteJDResponse>("POST", "/jds/delete", { cwd: c, id }),
    saveApplication: (req: Omit<SaveApplicationRequest, "cwd">) =>
      sendJson<SaveApplicationResponse>("POST", "/applications/save", { ...req, cwd: c }),
    advanceApplication: (req: Omit<AdvanceApplicationRequest, "cwd">) =>
      sendJson<AdvanceApplicationResponse>("POST", "/applications/advance", { ...req, cwd: c }),
    deleteApplication: (id: string) =>
      sendJson<DeleteApplicationResponse>("POST", "/applications/delete", { cwd: c, id }),
    getDraft: (id: string, signal?: AbortSignal) =>
      getJson<DraftResponse>("/draft", { cwd: c, id }, signal),
    saveDraft: (draft: {
      id: string;
      sourceRevisionId: string;
      typstCode: string;
      expectedDraftToken?: string | null;
    }, signal?: AbortSignal) =>
      sendJson<DraftResponse>("POST", "/draft", { ...draft, cwd: c, action: "save" }, signal),
    discardDraft: (id: string, signal?: AbortSignal, expectedDraftToken?: string | null) =>
      sendJson<DraftResponse>("POST", "/draft", { cwd: c, id, expectedDraftToken, action: "discard" }, signal),
    readVersion: (id: string, signal?: AbortSignal, revisionId?: string) =>
      getJson<VersionReadResponse>("/versions/read", { cwd: c, id, revisionId }, signal),
    listVersionRevisions: (id: string, signal?: AbortSignal) =>
      getJson<VersionRevisionsResponse>("/versions/revisions", { cwd: c, id }, signal),
    saveVersion: (req: Omit<SaveVersionRequest, "cwd">, signal?: AbortSignal) =>
      sendJson<SaveVersionResponse>("POST", "/versions/save", { ...req, cwd: c }, signal),
    deleteVersion: (id: string) => sendJson<DeleteVersionResponse>("POST", "/versions/delete", { cwd: c, id }),
    pdfUrl: (id: string, redact?: boolean, revisionId?: string) =>
      withQuery("/versions/pdf", { cwd: c, id, revisionId, redact: redact === undefined ? undefined : redact ? "1" : "0" }),
    checkedPdf: (id: string, redact?: boolean, revisionId?: string) =>
      getJson<CheckedPdfExportResponse>("/versions/pdf", {
        cwd: c, id, revisionId, textCheck: "1", redact: redact === undefined ? undefined : redact ? "1" : "0",
      }),
    bundleUrl: (id: string, revisionId?: string) => withQuery("/versions/bundle", { cwd: c, id, revisionId }),
  };
}

export type ReversumeApi = ReturnType<typeof createApi>;

/** Download a binary route as a file, surfacing Host errors (JSON bodies) as ApiError. */
export async function downloadFile(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("application/json")) {
    let msg = `下载失败（HTTP ${res.status}）`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j?.error) msg = j.error;
    } catch {
      /* keep generic message */
    }
    throw new ApiError(msg, res.status);
  }
  const blob = await res.blob();
  let name = fallbackName;
  const disposition = res.headers.get("content-disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  const plain = /filename="?([^";]+)"?/i.exec(disposition);
  if (star) name = decodeURIComponent(star[1]);
  else if (plain) name = plain[1];
  downloadBlob(blob, name);
}

export function downloadBlob(blob: Blob, name: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 4000);
}

/** Read a dropped/picked File into a bare base64 string. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/** Copy text with a graceful fallback for non-secure contexts. */
export async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    /* fall through to legacy path */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } finally {
    ta.remove();
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
