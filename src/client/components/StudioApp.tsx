import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { PdfTextCheck, WorkspaceStateResponse } from "../../shared/api-types.js";
import {
  STARTER_VERSION_META,
  UI_PLACEHOLDERS,
  buildPostOnboardingAdvisorDraft,
  buildUndecidedCareerExploreDraft,
  type DraftTemplateContext,
  type ReversumeSpecialistRoleId,
} from "../../shared/placeholders.js";
import type { JDRecord, ResumeProfile, VersionMeta, VisualConfig } from "../../shared/schema.js";
import { parseVisualConfig, updateVisualConfig } from "../../shared/typst-blocks.js";
import { createApi, downloadBlob, downloadFile, errorMessage } from "../api.js";
import {
  StudioContext,
  type LayoutSplitMode,
  type StudioContextValue,
  type StudioTab,
  type ToastTone,
} from "../context.js";
import type { DshSessionRefLike } from "../dsh-bridge.js";
import { ensureStudioStyles } from "../studio-css.js";
import { useVersionDraft } from "../use-version-draft.js";
import { ApplicationKanbanPane } from "./ApplicationKanbanPane.js";
import { CopilotSidebar, type PendingDraftRequest } from "./CopilotSidebar.js";
import { EditorPane } from "./EditorPane.js";
import { OnboardingWizard, type OnboardingCompletePayload } from "./OnboardingWizard.js";
import { PreviewCanvas } from "./PreviewCanvas.js";
import { VersionMatrixPane } from "./VersionMatrixPane.js";
import { XpLibPane } from "./XpLibPane.js";
import { Icon, Modal, ReversumeArtwork, Segmented, cx, makeId } from "./ui.js";

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

export interface StudioAppProps {
  /** Active Session working directory; undefined falls back to the Host's default reversume workspace. */
  cwd: string | undefined;
  /** Optional active DSH workspace ID for scoping created specialist sessions. */
  workspaceId?: string;
  /** Whether a Session is bound at all (informational for the workspace chip). */
  hasSession: boolean;
  /** Optional requested tab when navigating internally. */
  requestedTab?: StudioTab;
  onConsumedTab?: () => void;
  /** Live DSH `"conversation.content"` slot renderer when running inside DSH Client. */
  renderNativeConversation?: (reference: DshSessionRefLike) => ReactNode;
}

const RAIL_ITEMS: Array<{ id: StudioTab; shortLabel: string; title: string; icon: "cards" | "library" | "matrix" | "kanban" }> = [
  { id: "editor", shortLabel: "编辑器", title: "卡片快编与 Typst 源码", icon: "cards" },
  { id: "xplib", shortLabel: "经历库", title: "双档经历库（经历 + STAR 要点）", icon: "library" },
  { id: "matrix", shortLabel: "岗位库", title: "目标 JD 池与简历版本矩阵", icon: "matrix" },
  { id: "kanban", shortLabel: "投递", title: "投递追踪与面试进度看板", icon: "kanban" },
];

type VersionDestination =
  | { kind: "select"; id: string | undefined; tabAfter?: StudioTab }
  | { kind: "new"; name: string };

type VersionDialog = { kind: "new" | "copy"; name: string };

type PdfExportReview = {
  textCheck: PdfTextCheck;
  pendingDownload?: { blob: Blob; fileName: string };
};

function storageKey(cwd: string | undefined) {
  return `dsh-reversume:active-version:${cwd ?? "~default"}`;
}

function readStored(cwd: string | undefined): string | undefined {
  try {
    return window.localStorage.getItem(storageKey(cwd)) ?? undefined;
  } catch {
    return undefined;
  }
}

function sortVersions(list: VersionMeta[]): VersionMeta[] {
  return [...list].sort((a, b) => Number(!!a.readOnly) - Number(!!b.readOnly) || b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Full-height 3-column Reversume Studio Workspace:
 * Left 48px Icon Rail + Workspace Pane (`Editor / XP Lib / JD Matrix`) + Full-Height A4 Preview + Right Copilot Sidebar.
 */
export function StudioApp(props: StudioAppProps) {
  return <WorkspaceStudio key={props.cwd ?? ""} {...props} />;
}

function WorkspaceStudio({
  cwd,
  workspaceId,
  hasSession,
  requestedTab,
  onConsumedTab,
  renderNativeConversation,
}: StudioAppProps) {
  ensureStudioStyles();
  const api = useMemo(() => createApi(cwd), [cwd]);
  const [workspace, setWorkspace] = useState<WorkspaceStateResponse | undefined>();
  const [loadError, setLoadError] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<StudioTab>(requestedTab ?? "editor");
  const [layoutMode, setLayoutMode] = useState<LayoutSplitMode>("split");
  const [activeVersionId, setActiveVersionIdRaw] = useState<string | undefined>(() => readStored(cwd));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [width, setWidth] = useState(1440);
  const [initBusy, setInitBusy] = useState(false);
  const [deferredWizardOpen, setDeferredWizardOpen] = useState(false);

  /* Embedded Copilot Sidebar state */
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [activeRole, setActiveRole] = useState<ReversumeSpecialistRoleId>("reversume-advisor");
  const [pendingDraftRequest, setPendingDraftRequest] = useState<PendingDraftRequest | null>(null);

  const [exporting, setExporting] = useState<"pdf" | "bundle" | null>(null);
  const [pdfExport, setPdfExport] = useState<PdfExportReview | null>(null);
  const [versionDialog, setVersionDialog] = useState<VersionDialog | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<VersionDestination | null>(null);
  const [versionBusy, setVersionBusy] = useState(false);
  const [copying, setCopying] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const toastSeq = useRef(0);
  const draftSeq = useRef(0);
  const roleSessionsRef = useRef<Record<string, string>>({});
  const stateSequence = useRef(0);
  const loadingSequence = useRef(0);
  const versionAction = useRef(false);

  if (workspace?.profile.roleSessions) {
    for (const [k, v] of Object.entries(workspace.profile.roleSessions)) {
      if (v) roleSessionsRef.current[k] = v;
    }
  }

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab);
      onConsumedTab?.();
    }
  }, [requestedTab, onConsumedTab]);

  const toast = useCallback((message: string, tone: ToastTone = "info") => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), tone === "error" ? 5200 : 2800);
  }, []);

  const openCopilotWithDraft = useCallback((roleId: ReversumeSpecialistRoleId, draftText?: string) => {
    setCopilotOpen(true);
    setActiveRole(roleId);
    if (draftText !== undefined) {
      const seq = ++draftSeq.current;
      setPendingDraftRequest({ seq, roleId, text: draftText });
    }
  }, []);

  const handleConsumedDraftRequest = useCallback((seq: number) => {
    setPendingDraftRequest((curr) => (curr?.seq === seq ? null : curr));
  }, []);

  const activateVersion = useCallback(
    (id: string | undefined) => {
      setActiveVersionIdRaw(id);
      try {
        if (id) window.localStorage.setItem(storageKey(cwd), id);
        else window.localStorage.removeItem(storageKey(cwd));
      } catch {
        /* ignore */
      }
    },
    [cwd],
  );

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width || 1440);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      setWidth(entries[0]?.contentRect.width ?? 1440);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const patchWorkspace = useCallback((patch: (prev: WorkspaceStateResponse) => WorkspaceStateResponse) => {
    stateSequence.current += 1;
    setWorkspace((prev) => (prev ? patch(prev) : prev));
  }, []);

  const upsertVersionMeta = useCallback((meta: VersionMeta) => {
    patchWorkspace((prev) => {
      const exists = prev.versions.some((v) => v.id === meta.id);
      return {
        ...prev,
        versions: exists ? prev.versions.map((v) => (v.id === meta.id ? meta : v)) : [...prev.versions, meta],
      };
    });
  }, [patchWorkspace]);

  const {
    doc, getDocument, docLoading, docError, setCode, report, shownSvgs, stale, compiling,
    saving, dirty, draftConflict, persist, discardChanges, refreshDocument, settleCleanDraft, prepareCopySwitch,
  } = useVersionDraft(api, workspace?.initialized ? activeVersionId : undefined, toast, upsertVersionMeta);

  const reload = useCallback(async (quiet = false) => {
    const sequence = ++stateSequence.current;
    if (!quiet) {
      loadingSequence.current = sequence;
      setLoading(true);
    }
    try {
      const next = await api.state();
      if (sequence !== stateSequence.current) return;
      setWorkspace(next);
      setLoadError(undefined);
      const active = getDocument();
      if (active) {
        const head = next.versions.find((version) => version.id === active.id);
        if (head) await refreshDocument(head).catch(() => undefined);
      }
    } catch (err) {
      if (sequence === stateSequence.current && !quiet) setLoadError(errorMessage(err));
    } finally {
      if (!quiet && loadingSequence.current === sequence) setLoading(false);
    }
  }, [api, getDocument, refreshDocument]);

  const refreshFromCopilot = useCallback(() => void reload(true), [reload]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!workspace) return;
    const ids = new Set(workspace.versions.map((version) => version.id));
    if (activeVersionId && (ids.has(activeVersionId) || dirty)) return;
    const fallback = workspace.activeVersionId ?? workspace.versions[0]?.id;
    if (fallback !== activeVersionId) activateVersion(fallback);
  }, [activateVersion, activeVersionId, dirty, workspace]);

  const config: VisualConfig = useMemo(() => parseVisualConfig(doc?.code ?? ""), [doc?.code]);

  const patchConfig = useCallback((patch: Partial<VisualConfig>) => {
    const current = getDocument();
    if (current) setCode(updateVisualConfig(current.code, patch));
  }, [getDocument, setCode]);

  const openNewVersion = useCallback(() => {
    setVersionDialog({ kind: "new", name: STARTER_VERSION_META.blankName });
  }, []);

  const saveAs = useCallback(() => {
    const current = getDocument();
    if (current) setVersionDialog({ kind: "copy", name: `${current.meta.name}（副本）` });
  }, [getDocument]);

  const goToVersion = useCallback(async (destination: VersionDestination): Promise<VersionDestination | null> => {
    await settleCleanDraft();
    const current = getDocument();
    if (current && current.code !== current.savedCode) return destination;

    if (destination.kind === "select") {
      activateVersion(destination.id);
      if (destination.tabAfter) setTab(destination.tabAfter);
      return null;
    }
    const result = await api.saveVersion({
      id: makeId("ver"),
      meta: { name: destination.name, versionTag: STARTER_VERSION_META.versionTag },
    });
    upsertVersionMeta(result.meta);
    toast("已新建空白简历", "success");
    const latest = getDocument();
    if (latest && latest.code !== latest.savedCode) {
      return { kind: "select", id: result.meta.id, tabAfter: "editor" };
    }
    activateVersion(result.meta.id);
    setTab("editor");
    return null;
  }, [activateVersion, api, getDocument, settleCleanDraft, toast, upsertVersionMeta]);

  const requestDestination = useCallback((destination: VersionDestination) => {
    if (versionAction.current || saving) return;
    const current = getDocument();
    if (destination.kind === "select" && destination.id === activeVersionId) {
      if (destination.tabAfter) setTab(destination.tabAfter);
      return;
    }
    if (current && current.code !== current.savedCode) {
      setPendingSwitch(destination);
      return;
    }
    versionAction.current = true;
    setVersionBusy(true);
    void goToVersion(destination)
      .then(setPendingSwitch)
      .catch((err) => toast(`打开版本失败：${errorMessage(err)}`, "error"))
      .finally(() => {
        versionAction.current = false;
        setVersionBusy(false);
      });
  }, [activeVersionId, getDocument, goToVersion, saving, toast]);

  const setActiveVersionId = useCallback((id: string | undefined, tabAfter?: StudioTab) => {
    requestDestination({ kind: "select", id, tabAfter });
  }, [requestDestination]);

  const finishSwitch = async (save: boolean) => {
    if (!pendingSwitch || versionAction.current) return;
    const current = getDocument();
    versionAction.current = true;
    setVersionBusy(true);
    try {
      if (current && current.code !== current.savedCode) {
        const ready = save ? await persist({ strict: false }) : await discardChanges(current.id);
        if (!ready) return;
      }
      setPendingSwitch(await goToVersion(pendingSwitch));
    } catch (err) {
      toast(`打开版本失败：${errorMessage(err)}`, "error");
    } finally {
      versionAction.current = false;
      setVersionBusy(false);
    }
  };

  const submitVersionDialog = async () => {
    const dialog = versionDialog;
    const name = dialog?.name.trim();
    if (!dialog || !name || versionAction.current || saving) return;
    if (dialog.kind === "new") {
      setVersionDialog(null);
      requestDestination({ kind: "new", name });
      return;
    }
    const current = getDocument();
    if (!current) return;
    versionAction.current = true;
    setVersionBusy(true);
    setCopying(true);
    setVersionDialog(null);
    try {
      const { meta } = await api.saveVersion({
        id: makeId("ver"),
        typstCode: current.code,
        cloneFromId: current.id,
        cloneFromRevisionId: current.meta.revisionId,
        meta: {
          name,
          versionTag: STARTER_VERSION_META.versionTag,
          ...(current.meta.jdId && !current.meta.readOnly ? { jdId: current.meta.jdId } : {}),
        },
      });
      upsertVersionMeta(meta);
      const ready = await prepareCopySwitch(current).catch(() => false);
      if (!ready || getDocument() !== current) {
        toast("已另存为新版本，编辑器仍打开原稿。", "info");
        return;
      }
      activateVersion(meta.id);
      setTab("editor");
      toast("已另存为新版本", "success");
    } catch (err) {
      toast(`另存为失败：${errorMessage(err)}`, "error");
    } finally {
      versionAction.current = false;
      setVersionBusy(false);
      setCopying(false);
    }
  };

  const downloadPdf = useCallback(async (id: string, revisionId?: string) => {
    if (!revisionId) throw new Error("该版本没有可导出的修订。");
    const { pdfBase64, fileName, textCheck } = await api.checkedPdf(id, undefined, revisionId);
    const bytes = Uint8Array.from(atob(pdfBase64), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: "application/pdf" });
    if (textCheck.redacted) {
      setPdfExport({ textCheck, pendingDownload: { blob, fileName } });
      return;
    }
    downloadBlob(blob, fileName);
    setPdfExport({ textCheck });
  }, [api]);

  const exportFile = useCallback(async (kind: "pdf" | "bundle") => {
    const current = getDocument();
    if (!current || current.meta.draftOnly || current.code !== current.savedCode) {
      toast("请先保存当前草稿，再导出这份修订。", "warn");
      return;
    }
    const { id, meta } = current;
    if (!meta.revisionId) {
      toast("该版本没有可导出的修订。", "warn");
      return;
    }
    setExporting(kind);
    try {
      if (kind === "pdf") {
        await downloadPdf(id, meta.revisionId);
      } else {
        await downloadFile(api.bundleUrl(id, meta.revisionId), `${id}-typst.zip`);
        toast("已导出该修订的 Typst 源码包", "success");
      }
    } catch (err) {
      toast(`导出失败：${errorMessage(err)}`, "error");
    } finally {
      setExporting(null);
    }
  }, [api, downloadPdf, getDocument, toast]);

  const versions = useMemo(() => sortVersions(workspace?.versions ?? []), [workspace?.versions]);

  const activeJd: JDRecord | undefined = useMemo(() => {
    if (!workspace?.jds?.length) return undefined;
    const boundId = doc?.meta.jdId;
    if (boundId) {
      const found = workspace.jds.find((j) => j.id === boundId);
      if (found) return found;
    }
    return workspace.jds[0];
  }, [workspace?.jds, doc?.meta.jdId]);

  const draftContext: DraftTemplateContext = useMemo(
    () => ({
      profile: workspace?.profile,
      activeJd: activeJd ?? null,
      activeVersion: versions.find((version) => version.id === activeVersionId) ?? null,
      compileTelemetry: report ?? doc?.meta.lastCompile ?? null,
      xpCount: workspace?.experiences.length ?? 0,
      bulletCount: workspace?.bullets.length ?? 0,
    }),
    [
      workspace?.profile,
      workspace?.experiences.length,
      workspace?.bullets.length,
      activeJd,
      activeVersionId,
      versions,
      report,
    ],
  );

  const ctx: StudioContextValue = useMemo(
    () => ({
      api,
      workspace,
      patchWorkspace,
      reload,
      activeVersionId,
      setActiveVersionId,
      activeJd,
      tab,
      setTab,
      toast,
      upsertVersionMeta,
      openCopilotWithDraft,
      draftContext,
      doc,
      docLoading,
      docError,
      setCode,
      config,
      patchConfig,
      report,
      shownSvgs,
      stale,
      compiling,
      saving,
      dirty,
      draftConflict,
      exporting,
      persist,
      saveAs,
      exportFile,
      layoutMode,
      setLayoutMode,
    }),
    [
      api,
      workspace,
      patchWorkspace,
      reload,
      activeVersionId,
      setActiveVersionId,
      activeJd,
      tab,
      toast,
      upsertVersionMeta,
      openCopilotWithDraft,
      draftContext,
      doc,
      docLoading,
      docError,
      setCode,
      config,
      patchConfig,
      report,
      shownSvgs,
      stale,
      compiling,
      saving,
      dirty,
      draftConflict,
      exporting,
      persist,
      saveAs,
      exportFile,
      layoutMode,
    ],
  );

  const wsLabel = workspace?.cwd ?? cwd;
  const wsBase = wsLabel ? wsLabel.split(/[\\/]/).filter(Boolean).pop() ?? wsLabel : "默认工作区";
  const isFallback = !cwd;

  const handleOnboardingComplete = useCallback(
    async ({ profile, initialJd }: OnboardingCompletePayload) => {
      setInitBusy(true);
      try {
        const mergedRoleSessions = {
          ...roleSessionsRef.current,
          ...(workspace?.profile.roleSessions ?? {}),
          ...(profile.roleSessions ?? {}),
        };
        const next = await api.init({
          mode: "complete",
          seedStarter: true,
          profile: {
            ...profile,
            ...(Object.keys(mergedRoleSessions).length > 0 ? { roleSessions: mergedRoleSessions } : {}),
          },
          initialJd,
        });
        stateSequence.current += 1;
        setWorkspace(next);
        setDeferredWizardOpen(false);
        const targetVerId =
          next.activeVersionId ??
          sortVersions(next.versions.filter((v) => !v.isSnapshot))[0]?.id ??
          next.versions[0]?.id;
        const current = getDocument();
        if (current) {
          const head = next.versions.find((version) => version.id === current.id);
          if (head) void refreshDocument(head).catch(() => undefined);
        } else if (targetVerId) {
          activateVersion(targetVerId);
        }

        const createdJd =
          next.jds.find((j) => j.title === initialJd.title && j.company === initialJd.company) ??
          next.jds[0];
        const advisorDraft = buildPostOnboardingAdvisorDraft({
          profile: next.profile,
          activeJd: createdJd ?? null,
          activeVersion: next.versions.find((version) => version.id === targetVerId) ?? null,
          xpCount: next.experiences.length,
          bulletCount: next.bullets.length,
        });
        openCopilotWithDraft("reversume-advisor", advisorDraft);
        toast(
          `已完成建档并将首份 JD 归入${createdJd?.pool === "protected" ? "保护池" : "练兵池"}，右侧评估专家路线规划草稿已就绪`,
          "success",
        );
      } catch (err) {
        toast(errorMessage(err), "error");
      } finally {
        setInitBusy(false);
      }
    },
    [activateVersion, api, getDocument, openCopilotWithDraft, refreshDocument, toast, workspace?.profile.roleSessions],
  );

  const handleOnboardingDefer = useCallback(
    async (profilePatch: Partial<ResumeProfile>) => {
      setInitBusy(true);
      try {
        const mergedRoleSessions = {
          ...roleSessionsRef.current,
          ...(workspace?.profile.roleSessions ?? {}),
          ...(profilePatch.roleSessions ?? {}),
        };
        const next = await api.init({
          mode: "defer_jd",
          seedStarter: true,
          profile: {
            ...profilePatch,
            ...(Object.keys(mergedRoleSessions).length > 0 ? { roleSessions: mergedRoleSessions } : {}),
          },
        });
        stateSequence.current += 1;
        setWorkspace(next);
        setDeferredWizardOpen(false);
        const targetVerId =
          next.activeVersionId ??
          sortVersions(next.versions.filter((v) => !v.isSnapshot))[0]?.id ??
          next.versions[0]?.id;
        if (targetVerId) {
          activateVersion(targetVerId);
        }
        const exploreDraft = buildUndecidedCareerExploreDraft({
          profile: next.profile,
          xpCount: next.experiences.length,
          bulletCount: next.bullets.length,
        });
        openCopilotWithDraft("reversume-advisor", exploreDraft);
        toast("已进入工作台：右侧「评估专家」方向探索草稿已生成，可确认后发送", "info");
      } catch (err) {
        toast(errorMessage(err), "error");
      } finally {
        setInitBusy(false);
      }
    },
    [activateVersion, api, openCopilotWithDraft, toast, workspace?.profile.roleSessions],
  );

  const handlePersistRoleSession = useCallback(
    (roleId: ReversumeSpecialistRoleId, sessionId: string) => {
      roleSessionsRef.current = { ...roleSessionsRef.current, [roleId]: sessionId };
      setWorkspace((prev) => {
        if (!prev) return prev;
        const nextSessions = { ...(prev.profile.roleSessions ?? {}), [roleId]: sessionId };
        return {
          ...prev,
          profile: { ...prev.profile, roleSessions: nextSessions },
        };
      });
      if (!workspace?.initialized) return;
      void api.saveProfile({ roleSessions: { [roleId]: sessionId } }).catch(() => undefined);
    },
    [api, workspace?.initialized],
  );

  const onRootKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopPropagation();
      if (pendingSwitch || versionDialog || versionAction.current) return;
      if (e.shiftKey) saveAs();
      else void persist({ strict: false });
    }
  };

  const requiresInitialOnboarding =
    !!workspace &&
    (!workspace.initialized ||
      (!workspace.profile.onboardingCompleted && !workspace.profile.onboardingDeferredForChat));

  const showOnboarding = requiresInitialOnboarding || deferredWizardOpen;
  const showDeferredBanner =
    !!workspace?.initialized &&
    !workspace.profile.onboardingCompleted &&
    Boolean(workspace.profile.onboardingDeferredForChat) &&
    !showOnboarding;

  const showWork = layoutMode !== "preview-only";
  const showPreview = layoutMode !== "work-only";
  const copilotTrackWidth = copilotOpen ? 388 : 0;
  const centerAvailWidth = Math.max(360, width - 48 - copilotTrackWidth);
  const workPaneWidth = showWork && showPreview ? centerAvailWidth * 0.45 : centerAvailWidth;

  let centerContent: ReactNode;
  if (!workspace && loading) {
    centerContent = (
      <div className="rvs-pane" style={{ padding: 20, gap: 12 }}>
        <div className="rvs-skel" style={{ height: 36 }} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, flex: 1 }}>
          <div className="rvs-skel" />
          <div className="rvs-skel" />
        </div>
      </div>
    );
  } else if (!workspace) {
    centerContent = (
      <div className="rvs-pane">
        <div className="rvs-hero">
          <div className="rvs-hero-mark" style={{ color: "var(--rvs-err)", background: "var(--rvs-err-soft)" }}>
            <Icon name="warn" size={22} />
          </div>
          <h3>无法连接逆向简历服务</h3>
          <p>{loadError ?? "未知错误"}</p>
          <button type="button" className="rvs-btn rvs-btn-primary" onClick={() => void reload()}>
            <Icon name="refresh" /> 重试连接
          </button>
        </div>
      </div>
    );
  } else if (showOnboarding) {
    centerContent = (
      <OnboardingWizard
        profile={workspace.profile}
        reversumeDir={workspace.reversumeDir}
        cwdLabel={wsLabel}
        isDeferredCompletion={deferredWizardOpen && !requiresInitialOnboarding}
        busy={initBusy}
        onComplete={handleOnboardingComplete}
        onDeferForChat={handleOnboardingDefer}
        onCancelDeferredModal={
          deferredWizardOpen && !requiresInitialOnboarding
            ? () => setDeferredWizardOpen(false)
            : undefined
        }
      />
    );
  } else {
    centerContent = (
      <div className="rvs-studio-body">
        {/* Column 1: Crisp 48px flat vector icon navigation rail */}
        <nav className="rvs-rail" role="tablist" aria-label="逆向简历模块导航">
          {RAIL_ITEMS.map((item) => {
            const count =
              item.id === "xplib"
                ? workspace.experiences.length
                : item.id === "matrix"
                  ? workspace.jds.length
                  : item.id === "kanban"
                    ? (workspace.applications ?? []).filter((a) => a.status !== "rejected").length
                    : undefined;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={item.title}
                data-rail-tab={item.id}
                className={cx("rvs-rail-btn", active && "is-active")}
                onClick={() => {
                  const prevTab = tab;
                  setTab(item.id);
                  if (item.id === "kanban") {
                    setLayoutMode("work-only");
                  } else if (prevTab === "kanban" && layoutMode === "work-only") {
                    setLayoutMode("split");
                  } else if (layoutMode === "preview-only") {
                    setLayoutMode("split");
                  }
                }}
              >
                <Icon name={item.icon} size={16} />
                <span>{item.shortLabel}</span>
                {count !== undefined && count > 0 && <span className="rvs-rail-badge">{count}</span>}
              </button>
            );
          })}
          <div className="rvs-spacer" />
          {doc && !doc.meta.readOnly && !doc.meta.isSnapshot && (
            <button
              type="button"
              className={cx("rvs-rail-btn", config.redactMode && "is-active")}
              title={config.redactMode ? "已开启脱敏打码预览（点击关闭）" : "一键开启个人信息脱敏预览"}
              onClick={() => patchConfig({ redactMode: !config.redactMode })}
            >
              <Icon name={config.redactMode ? "eyeOff" : "shield"} size={15} />
              <span>脱敏</span>
            </button>
          )}
        </nav>

        {/* Column 2: Workspace Pane (Editor / XP Lib / JD Matrix) */}
        {showWork && (
          <div className={cx("rvs-work-col", !showPreview && "is-solo")} data-reversume-work-pane="">
            <div style={{ display: tab === "editor" ? "contents" : "none" }}>
              <EditorPane onCreateVersion={openNewVersion} copying={copying} />
            </div>
            {tab === "xplib" && <XpLibPane />}
            {tab === "matrix" && (
              <VersionMatrixPane
                onCreateVersion={openNewVersion}
                onDownloadPdf={downloadPdf}
                twoColumn={workPaneWidth >= 760}
              />
            )}
            {tab === "kanban" && <ApplicationKanbanPane onDownloadPdf={downloadPdf} />}
          </div>
        )}

        {/* Column 3: Full-Height Live A4 Paper Preview Pane */}
        {showPreview && (
          <div className={cx("rvs-preview-col", !showWork && "is-solo")} data-reversume-preview-pane="">
            <PreviewCanvas
              svgs={shownSvgs}
              stale={stale}
              compiling={compiling || docLoading}
              report={report}
              versionMeta={doc?.meta}
              emptyHint={
                !activeVersionId
                  ? "新建或打开一份简历后，此处会显示 A4 预览。"
                  : report && !report.ok
                    ? "当前源码未通过编译，修复诊断中的错误后即可恢复实时预览。"
                    : undefined
              }
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <StudioContext.Provider value={ctx}>
      <div
        ref={rootRef}
        className="rvs-root"
        data-reversume-studio=""
        onKeyDown={onRootKeyDown}
      >
        {/* Simplified Single-Row 44px Flat DSH Header Bar */}
        <header className="rvs-header" data-reversume-header="">
          <div className="rvs-brand">
            <div className="rvs-brand-mark">
              <ReversumeArtwork size={15} />
            </div>
            <span className="rvs-brand-title">逆向简历</span>
            <span className="rvs-brand-tag">Studio</span>
          </div>

          <div
            className={cx("rvs-ws-chip", isFallback && "is-fallback")}
            title={
              isFallback
                ? `${hasSession ? "当前会话未设置工作目录" : "未选择会话"}，已回退到默认工作区${wsLabel ? `：${wsLabel}` : ""}`
                : `工作区：${wsLabel}`
            }
          >
            <Icon name="folder" size={12} />
            <span>{isFallback ? `默认 · ${wsBase}` : wsBase}</span>
          </div>

          {!showOnboarding && workspace?.initialized && versions.length > 0 && (
            <select
              disabled={versionBusy || saving}
              className="rvs-select rvs-header-ver-select"
              value={activeVersionId ?? ""}
              aria-label="当前简历版本"
              onChange={(e) => setActiveVersionId(e.currentTarget.value || undefined)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionTag} · {v.name}
                  {v.isSnapshot ? "（快照）" : v.readOnly ? "（只读）" : v.draftOnly ? "（草稿）" : ""}
                </option>
              ))}
            </select>
          )}

          {!showOnboarding && workspace?.initialized && (
            <button type="button" className="rvs-btn rvs-btn-sm" onClick={openNewVersion} disabled={versionBusy || saving}>
              <Icon name="plus" size={12} /> 新建
            </button>
          )}

          <button
            type="button"
            className="rvs-icon-btn rvs-icon-btn-sm"
            title="刷新工作区状态"
            aria-label="刷新工作区状态"
            onClick={() => void reload()}
          >
            <Icon name="refresh" size={13} className={loading ? "rvs-spin" : undefined} />
          </button>

          <div className="rvs-spacer" />

          {!showOnboarding && workspace?.initialized && (
            <Segmented<LayoutSplitMode>
              size="sm"
              value={layoutMode}
              onChange={setLayoutMode}
              options={[
                { value: "split", label: <><Icon name="split" size={12} /><span className="rvs-hdr-label"> 双栏对照</span></>, title: "左编辑区 + 中间全高 A4 纸张预览" },
                { value: "work-only", label: <><Icon name="cards" size={12} /><span className="rvs-hdr-label"> 仅工作区</span></>, title: "隐藏 A4 预览，加宽编辑/矩阵/看板面板" },
                { value: "preview-only", label: <><Icon name="eye" size={12} /><span className="rvs-hdr-label"> 专注预览</span></>, title: "全宽审阅 A4 简历版面" },
              ]}
            />
          )}

          <div className="rvs-vdiv" />

          <button
            type="button"
            className={cx("rvs-btn rvs-btn-sm", copilotOpen && "rvs-btn-active")}
            title={copilotOpen ? "收起右侧 AI 助手侧栏" : "展开右侧 AI 助手侧栏（评估 / 拷问 / 修改专家）"}
            onClick={() => setCopilotOpen((v) => !v)}
            data-copilot-toggle=""
          >
            <Icon name={copilotOpen ? "panelClose" : "panelOpen"} size={13} />
            <span className="rvs-hdr-copilot-label">AI 助手</span>
          </button>
        </header>

        {/* Deferred First-JD Guidance Banner */}
        {showDeferredBanner && (
          <div className="rvs-deferred-banner" data-reversume-deferred-banner="">
            <Icon name="compass" size={14} />
            <span className="rvs-deferred-banner-text">
              {UI_PLACEHOLDERS.onboarding.deferredBannerText}
            </span>
            <button
              type="button"
              className="rvs-btn rvs-btn-primary rvs-btn-sm"
              onClick={() => setDeferredWizardOpen(true)}
              data-reopen-onboarding-jd=""
            >
              <Icon name="plus" size={12} />
              <span>补填首份目标 JD</span>
            </button>
          </div>
        )}

        {/* Main Row: Left/Center Onboarding or Studio + Right Docked Copilot Sidebar */}
        <div className="rvs-main-row">
          <div className="rvs-center-host">{centerContent}</div>

          {copilotOpen && workspace && (
            <CopilotSidebar
              cwd={cwd}
              workspaceId={workspaceId}
              workspace={workspace}
              activeRole={activeRole}
              onSelectRole={setActiveRole}
              pendingDraftRequest={pendingDraftRequest}
              onConsumedDraftRequest={handleConsumedDraftRequest}
              draftContext={draftContext}
              onCollapse={() => setCopilotOpen(false)}
              onPersistRoleSession={handlePersistRoleSession}
              onAssistantTurnSettled={refreshFromCopilot}
              renderNativeConversation={renderNativeConversation}
            />
          )}
        </div>

        {pendingSwitch && (
          <Modal
            title="保存当前草稿？"
            subtitle={doc?.meta.name}
            onClose={() => { if (!versionAction.current) setPendingSwitch(null); }}
            footer={
              <>
                <button type="button" className="rvs-btn" disabled={versionBusy} onClick={() => setPendingSwitch(null)}>取消</button>
                <button type="button" className="rvs-btn" disabled={versionBusy} onClick={() => void finishSwitch(false)}>丢弃并切换</button>
                <button type="button" className="rvs-btn rvs-btn-primary" disabled={versionBusy || draftConflict} onClick={() => void finishSwitch(true)}>保存并切换</button>
              </>
            }
          >
            <p>{draftConflict ? "当前版本或草稿已被其他会话修改。取消后可将当前内容另存为新版本。" : "切换前，请选择是否将修改保存到当前版本。"}</p>
          </Modal>
        )}

        {versionDialog && (
          <Modal
            title={versionDialog.kind === "new" ? "新建空白简历" : "另存为新版本"}
            onClose={() => { if (!versionAction.current) setVersionDialog(null); }}
            footer={
              <>
                <button type="button" className="rvs-btn" disabled={versionBusy} onClick={() => setVersionDialog(null)}>取消</button>
                <button type="submit" form="rvs-version-name-form" className="rvs-btn rvs-btn-primary" disabled={versionBusy || !versionDialog.name.trim()}>
                  {versionDialog.kind === "new" ? "新建" : "另存为"}
                </button>
              </>
            }
          >
            <form id="rvs-version-name-form" onSubmit={(event) => { event.preventDefault(); void submitVersionDialog(); }}>
              <label className="rvs-field">
                <span className="rvs-label">版本名称</span>
                <input
                  autoFocus
                  className="rvs-input"
                  value={versionDialog.name}
                  onChange={(event) => setVersionDialog({ ...versionDialog, name: event.currentTarget.value })}
                  maxLength={120}
                  required
                />
              </label>
            </form>
          </Modal>
        )}

        {pdfExport && (
          <Modal
            title={pdfExport.pendingDownload ? "下载前核对遮盖结果" : "PDF 文本自检"}
            subtitle={pdfExport.pendingDownload
              ? "遮盖模式只处理 #redact 标记的内容。分享前还请核对 PDF 页面、图片和链接。"
              : "已导出 PDF。以下是本地提取结果。"}
            onClose={() => setPdfExport(null)}
            wide
            footer={
              <>
                <button type="button" className="rvs-btn" onClick={() => setPdfExport(null)}>
                  {pdfExport.pendingDownload ? "取消" : "关闭"}
                </button>
                {pdfExport.pendingDownload && (
                  <button
                    type="button"
                    className="rvs-btn rvs-btn-primary"
                    onClick={() => {
                      const download = pdfExport.pendingDownload;
                      if (!download) return;
                      downloadBlob(download.blob, download.fileName);
                      setPdfExport(null);
                    }}
                  >
                    确认下载
                  </button>
                )}
              </>
            }
          >
            {pdfExport.textCheck.warnings.length > 0 ? (
              <div className="rvs-banner rvs-banner-warn" role="status">
                <Icon name="warn" size={14} />
                <ul style={{ margin: 0, paddingInlineStart: 16 }}>
                  {pdfExport.textCheck.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </div>
            ) : (
              <span>{pdfExport.pendingDownload ? "本地检查已完成，请核对下方提取的文字。" : "本地检查未发现文本提取异常。"}</span>
            )}
            {pdfExport.textCheck.text && (
              <textarea className="rvs-textarea" rows={12} readOnly aria-label="提取的 PDF 文本" value={pdfExport.textCheck.text} />
            )}
          </Modal>
        )}

        <div className="rvs-toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={cx("rvs-toast", `is-${t.tone}`)}>
              {t.tone === "success" && <Icon name="checkCircle" size={14} />}
              {t.tone === "warn" && <Icon name="warn" size={14} />}
              {t.tone === "error" && <Icon name="error" size={14} />}
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </div>
    </StudioContext.Provider>
  );
}
