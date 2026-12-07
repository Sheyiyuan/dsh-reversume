import { createContext, useContext } from "react";
import type { WorkspaceStateResponse } from "../shared/api-types.js";
import type { DraftTemplateContext, ReversumeSpecialistRoleId } from "../shared/placeholders.js";
import type { CompileReport, JDRecord, VersionMeta, VisualConfig } from "../shared/schema.js";
import type { ReversumeApi } from "./api.js";

export type StudioTab = "editor" | "xplib" | "matrix" | "kanban";

export type ToastTone = "info" | "success" | "warn" | "error";

export type LayoutSplitMode = "split" | "work-only" | "preview-only";

export interface ActiveDocState {
  id: string;
  code: string;
  savedCode: string;
  meta: VersionMeta;
}

export interface StudioContextValue {
  api: ReversumeApi;
  /** Workspace snapshot from `GET /state`; undefined while the first load is in flight. */
  workspace: WorkspaceStateResponse | undefined;
  /** Replace (or patch) the local workspace snapshot after a mutation answered with fresh data. */
  patchWorkspace: (patch: (prev: WorkspaceStateResponse) => WorkspaceStateResponse) => void;
  reload: () => Promise<void>;
  activeVersionId: string | undefined;
  setActiveVersionId: (id: string | undefined, tabAfter?: StudioTab) => void;
  activeJd: JDRecord | undefined;
  tab: StudioTab;
  setTab: (tab: StudioTab) => void;
  toast: (message: string, tone?: ToastTone) => void;
  /** Upsert one version meta into the local snapshot. */
  upsertVersionMeta: (meta: VersionMeta) => void;
  /** Switch embedded Copilot sidebar to one of our 3 specialist roles and optionally prefill its draft. */
  openCopilotWithDraft: (roleId: ReversumeSpecialistRoleId, draftText?: string) => void;
  /** Context snapshot for building role draft prompts (including interview retro drafts). */
  draftContext: DraftTemplateContext;

  /* Shared active document & live compile state for side-by-side preview */
  doc: ActiveDocState | null;
  docLoading: boolean;
  docError: string | undefined;
  setCode: (next: string) => void;
  config: VisualConfig;
  patchConfig: (patch: Partial<VisualConfig>) => void;
  report: CompileReport | undefined;
  shownSvgs: string[];
  stale: boolean;
  compiling: boolean;
  saving: boolean;
  dirty: boolean;
  draftConflict?: boolean;
  exporting: "pdf" | "bundle" | null;
  persist: (opts: { strict: boolean; silent?: boolean }) => Promise<boolean>;
  saveAs: () => void;
  exportFile: (kind: "pdf" | "bundle") => Promise<void>;
  layoutMode: LayoutSplitMode;
  setLayoutMode: (m: LayoutSplitMode) => void;
}

export const StudioContext = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const value = useContext(StudioContext);
  if (!value) throw new Error("useStudio() must be used inside <StudioApp>");
  return value;
}
