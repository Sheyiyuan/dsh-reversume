import type {
  ApplicationRecord,
  ApplicationStatus,
  BulletRecord,
  CompileReport,
  ExperienceRecord,
  JDRecord,
  JDPool,
  LayoutVerdict,
  ResumeProfile,
  VersionDraft,
  VersionMeta,
  VisualConfig,
  XpRecord,
} from "./schema.js";
import type { TypstBlock } from "./typst-blocks.js";

export type { VersionDraft } from "./schema.js";

export const REVERSUME_API_BASE = "/dsh-reversume/api";

export interface PdfTextCheck {
  text: string;
  warnings: string[];
  /** Whether masking was requested for this PDF. */
  redacted: boolean;
  redactionCheckVersion?: number;
}

export interface ArchivedRevisionPdf {
  pdfBase64: string;
  textCheck: PdfTextCheck;
}

export interface CheckedPdfExportResponse extends ArchivedRevisionPdf {
  ok: true;
  fileName: string;
}

export type ImportMode = "merge" | "replace" | "snapshot";

export interface ImportSelection {
  experienceIds: string[];
  bulletIds: string[];
}

export interface ImportIssue {
  message: string;
  line: number;
  experienceId?: string;
}

export interface ImportPreviewResult {
  fileName: string;
  format: "pdf" | "docx" | "markdown" | "text";
  rawText: string;
  profilePatch?: Partial<ResumeProfile>;
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  warnings: string[];
  issues?: ImportIssue[];
}

export interface ImportApplyResult extends ImportPreviewResult {
  /** Required for a write. Only a preview issues a token. */
  previewToken?: string;
  appliedMode?: ImportMode;
  snapshotVersion?: VersionMeta;
  totalExperiences: number;
  totalBullets: number;
}

// --- HTTP API Request & Response Payloads (`/dsh-reversume/api/*`) ---

export interface WorkspaceStateResponse {
  ok: true;
  cwd: string;
  reversumeDir: string;
  initialized: boolean;
  profile: ResumeProfile;
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  jds: JDRecord[];
  versions: VersionMeta[];
  applications: ApplicationRecord[];
  activeVersionId?: string;
}

export type OnboardingInitMode = "complete" | "defer_jd";

export interface InitialJDInput {
  id?: string;
  title: string;
  company: string;
  content: string;
  pool?: JDPool;
  keywords?: string[];
  notes?: string;
}

export interface InitWorkspaceRequest {
  cwd?: string;
  seedStarter?: boolean;
  profile?: Partial<ResumeProfile>;
  initialJd?: InitialJDInput;
  mode?: OnboardingInitMode;
}

export interface UpdateProfileRequest {
  cwd?: string;
  profile: Partial<ResumeProfile>;
}

export interface UpdateProfileResponse {
  ok: true;
  profile: ResumeProfile;
}

export interface UpsertXpLibRequest {
  cwd?: string;
  records?: XpRecord[];
  experiences?: Array<Partial<ExperienceRecord> & { title: string }>;
  bullets?: Array<Partial<BulletRecord> & { expId: string; typstSpec: string }>;
  profile?: Partial<ResumeProfile>;
}

export interface UpsertXpLibResponse {
  ok: true;
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  profile: ResumeProfile;
}

export interface DeleteXpLibRequest {
  cwd?: string;
  ids: string[];
  cascadeBullets?: boolean;
}

export interface DeleteXpLibResponse {
  ok: true;
  deletedIds: string[];
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
}

export interface ImportDocumentRequest {
  cwd?: string;
  /** Local workspace or absolute file path (used by model tool or server-side import) */
  filePath?: string;
  /** Original file name, e.g. "resume.pdf" (used by drag-and-drop base64 upload) */
  fileName?: string;
  /** Base64-encoded binary payload (with or without `data:...;base64,` prefix) */
  contentBase64?: string;
  /** Raw text payload when importing plain text / markdown directly */
  rawText?: string;
  /** If omitted or `dryRun: true`, extracts & parses without mutating store */
  mode?: ImportMode;
  dryRun?: boolean;
  /** Token returned by the preview of this document in this workspace. */
  previewToken?: string;
  /** Records confirmed from the preview for merge or replace. */
  selection?: ImportSelection;
}

export interface ImportDocumentResponse {
  ok: true;
  result: ImportApplyResult;
}

export interface SaveJDRequest {
  cwd?: string;
  jd: Partial<JDRecord> & { title: string; content: string };
}

export interface SaveJDResponse {
  ok: true;
  jd: JDRecord;
  jds: JDRecord[];
  profile?: ResumeProfile;
}

export interface DeleteJDRequest {
  cwd?: string;
  id: string;
}

export interface DeleteJDResponse {
  ok: true;
  jds: JDRecord[];
}

export interface SaveApplicationRequest {
  cwd?: string;
  application: Partial<ApplicationRecord> & { company: string; roleTitle: string };
  markAppliedNow?: boolean;
}

export interface SaveApplicationResponse {
  ok: true;
  application: ApplicationRecord;
  applications: ApplicationRecord[];
}

export interface AdvanceApplicationRequest {
  cwd?: string;
  id: string;
  status?: ApplicationStatus;
  revisionId?: string;
  interviewStage?: string;
  nextInterviewAt?: string;
  note?: string;
  at?: string;
}

export interface AdvanceApplicationResponse {
  ok: true;
  application: ApplicationRecord;
  applications: ApplicationRecord[];
}

export interface DeleteApplicationRequest {
  cwd?: string;
  id: string;
}

export interface DeleteApplicationResponse {
  ok: true;
  applications: ApplicationRecord[];
}

export interface VersionReadResponse {
  ok: true;
  meta: VersionMeta;
  typstCode: string;
  visualConfig: VisualConfig;
  blocks: TypstBlock[];
  compileReport: CompileReport;
  verdict: LayoutVerdict;
}

export interface VersionRevisionsResponse {
  ok: true;
  revisions: VersionMeta[];
}

export interface DraftRequest {
  cwd?: string;
  id: string;
  action: "save" | "discard";
  sourceRevisionId?: string;
  typstCode?: string;
  expectedDraftToken?: string | null;
}

export interface DraftResponse {
  ok: true;
  draft: VersionDraft | null;
}

export interface SaveVersionRequest {
  cwd?: string;
  id: string;
  typstCode?: string;
  meta?: Partial<VersionMeta>;
  cloneFromId?: string;
  cloneFromRevisionId?: string;
  clearJdId?: boolean;
  sourceRevisionId?: string;
  expectedDraftToken?: string | null;
  visualConfigPatch?: Partial<VisualConfig>;
  /** When true, refuses to save a revision if compilation fails. */
  strictGate?: boolean;
  /** When true, compiles without persisting to disk (for live preview if desired) */
  dryRun?: boolean;
}

export interface SaveVersionResponse {
  ok: boolean;
  saved: boolean;
  meta: VersionMeta;
  typstCode: string;
  visualConfig: VisualConfig;
  blocks: TypstBlock[];
  compileReport: CompileReport;
  verdict: LayoutVerdict;
}

export interface DeleteVersionRequest {
  cwd?: string;
  id: string;
}

export interface DeleteVersionResponse {
  ok: true;
  versions: VersionMeta[];
}

export interface ApiErrorResponse {
  ok: false;
  error: string;
}

// --- Host Services Contract (shared between `src/host/index.ts`, `tools.ts`, `preset.ts`) ---

export interface XpQueryFilter {
  section?: string;
  expId?: string;
  tag?: string;
  keyword?: string;
  verifiedOnly?: boolean;
}

export interface WorkspaceStoreContract {
  readonly workspaceDir: string;
  readonly rootDir: string;
  isInitialized(): boolean;
  ensureInitialized(opts?: { seedStarter?: boolean; jdId?: string }): WorkspaceStateResponse;
  getState(): WorkspaceStateResponse;
  loadBlankTypst(profile?: ResumeProfile): string;
  readProfile(): ResumeProfile;
  saveProfile(patch: Partial<ResumeProfile>): ResumeProfile;
  readXpRecords(): XpRecord[];
  queryXpLib(filter?: XpQueryFilter): {
    profile: ResumeProfile;
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  };
  upsertXpRecords(records: XpRecord[]): {
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  };
  replaceXpRecords(records: XpRecord[]): {
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  };
  deleteXpRecords(ids: string[], cascadeBullets?: boolean): {
    deletedIds: string[];
    experiences: ExperienceRecord[];
    bullets: BulletRecord[];
  };
  listJDs(): JDRecord[];
  getJD(id: string): JDRecord | undefined;
  saveJD(input: Partial<JDRecord> & { title: string; content: string }): JDRecord;
  deleteJD(id: string): boolean;
  listVersions(): VersionMeta[];
  listVersionRevisions(id: string): VersionMeta[];
  readVersion(id: string, revisionId?: string): { meta: VersionMeta; typstCode: string } | undefined;
  readRevisionPdf(id: string, revisionId: string, redacted: boolean): ArchivedRevisionPdf | undefined;
  archiveRevisionPdf(
    version: { meta: VersionMeta; typstCode: string },
    redacted: boolean,
    pdf: ArchivedRevisionPdf,
  ): ArchivedRevisionPdf;
  saveVersion(
    id: string,
    typstCode: string,
    metaPatch?: Partial<VersionMeta>,
    opts?: { sourceRevisionId?: string; expectedDraftToken?: string | null },
  ): VersionMeta;
  getDraft(id: string): VersionDraft | undefined;
  saveDraft(id: string, sourceRevisionId: string, typstCode: string, expectedDraftToken?: string | null): VersionDraft;
  discardDraft(id: string, expectedDraftToken?: string | null): boolean;
  deleteVersion(id: string): boolean;
  listApplications(): ApplicationRecord[];
  getApplication(id: string): ApplicationRecord | undefined;
  saveApplication(
    input: Partial<ApplicationRecord> & { company: string; roleTitle: string },
    opts?: { markAppliedNow?: boolean },
  ): ApplicationRecord;
  advanceApplication(input: {
    id: string;
    status?: ApplicationStatus;
    revisionId?: string;
    interviewStage?: string;
    nextInterviewAt?: string;
    note?: string;
    at?: string;
  }): ApplicationRecord | undefined;
  deleteApplication(id: string): boolean;
}

export interface TypstCompileOptions {
  workspaceDir?: string;
  extraAssetsDir?: string;
  includePdf?: boolean;
  redactOverride?: boolean;
}

export interface TypstEngineContract {
  readonly packageRoot: string;
  readonly fontsDir: string;
  readonly typstAssetsDir: string;
  compile(typstCode: string, opts?: TypstCompileOptions): Promise<CompileReport>;
  exportBundleZip(versionId: string, typstCode: string): Promise<Uint8Array>;
}

export interface DocumentImporterContract {
  extractAndParse(input: {
    filePath?: string;
    fileName?: string;
    buffer?: Buffer | Uint8Array;
    rawText?: string;
  }): Promise<ImportPreviewResult>;
  importIntoStore(
    store: WorkspaceStoreContract,
    input: {
      filePath?: string;
      fileName?: string;
      buffer?: Buffer | Uint8Array;
      rawText?: string;
      mode?: ImportMode;
      dryRun?: boolean;
      previewToken?: string;
      selection?: ImportSelection;
    },
  ): Promise<ImportApplyResult>;
  extractKeywordsFromJD(content: string): string[];
}

export interface ReversumeHostServices {
  readonly packageRoot: string;
  resolveWorkspace(cwd?: string): WorkspaceStoreContract;
  readonly typstEngine: TypstEngineContract;
  readonly importer: DocumentImporterContract;
  extractJDKeywords(content: string): string[];
}
