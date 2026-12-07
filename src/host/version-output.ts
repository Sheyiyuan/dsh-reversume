import type { ArchivedRevisionPdf, TypstEngineContract, WorkspaceStoreContract } from "../shared/api-types.js";
import { hasSubmittedApplication, type ApplicationRecord, type ApplicationStatus, type CompileReport, type VersionMeta } from "../shared/schema.js";
import { parseVisualConfig } from "../shared/typst-blocks.js";
import { checkExportedPdfText } from "./pdf-text-check.js";

function isExportableRevision(report: CompileReport): boolean {
  return report.ok && report.pageCount === 1 && !report.diagnostics.some((item) => item.severity === "error");
}

export class SubmissionRevisionError extends Error {}

export function startsSubmission(
  existing: ApplicationRecord | undefined,
  status?: ApplicationStatus,
  markAppliedNow?: boolean,
  history?: Partial<Pick<ApplicationRecord, "appliedAt" | "timeline">>,
): boolean {
  return !hasSubmittedApplication(existing?.status, existing)
    && (markAppliedNow === true || hasSubmittedApplication(status, history));
}

export async function renderRevisionPdf(
  typstEngine: TypstEngineContract,
  store: WorkspaceStoreContract,
  version: { meta: VersionMeta; typstCode: string },
  redactOverride?: boolean,
): Promise<{ pdf: ArchivedRevisionPdf } | { report: CompileReport }> {
  const { meta, typstCode } = version;
  if (!meta.revisionId || meta.draftOnly) throw new SubmissionRevisionError("请先保存草稿为修订。");
  const sourceRedacted = parseVisualConfig(typstCode).redactMode;
  const redacted = redactOverride ?? sourceRedacted;
  const archived = store.readRevisionPdf(meta.id, meta.revisionId, redacted);
  if (archived) return { pdf: archived };

  const report = await typstEngine.compile(typstCode, {
    workspaceDir: store.workspaceDir,
    includePdf: true,
    redactOverride: redacted === sourceRedacted ? undefined : redacted,
  });
  const bytes = report.pdfBytes;
  if (!isExportableRevision(report) || !bytes?.byteLength) return { report };

  const textCheck = await checkExportedPdfText(bytes, typstCode, report.svgs, redacted)
    .catch(() => ({ text: "", warnings: ["无法自检 PDF 文本，请用 PDF 阅读器复制文字核对。"], redacted }));
  const pdf = store.archiveRevisionPdf(version, redacted, {
    pdfBase64: Buffer.from(bytes).toString("base64"),
    textCheck,
  });
  return { pdf };
}

export async function compileSubmissionRevision(
  typstEngine: TypstEngineContract,
  store: WorkspaceStoreContract,
  versionId: string | undefined,
  revisionId: string | undefined,
): Promise<{ versionId: string; revisionId: string; versionTag: string }> {
  const version = versionId ? store.readVersion(versionId, revisionId) : undefined;
  if (!version?.meta.revisionId || version.meta.readOnly || version.meta.draftOnly) {
    throw new SubmissionRevisionError("请先选择用于投递的简历版本及修订。");
  }
  const result = await renderRevisionPdf(typstEngine, store, version);
  if (!("pdf" in result)) {
    throw new SubmissionRevisionError("用于投递的修订须编译通过并恰好一页。请保存符合要求的修订后重试。");
  }
  return { versionId: version.meta.id, revisionId: version.meta.revisionId, versionTag: version.meta.versionTag };
}
