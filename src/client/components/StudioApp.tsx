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
import type { CompileReport, JDRecord, ResumeProfile, VersionMeta, VisualConfig } from "../../shared/schema.js";
import { parseVisualConfig, updateVisualConfig } from "../../shared/typst-blocks.js";
import { createApi, downloadBlob, downloadFile, errorMessage } from "../api.js";
import {
  StudioContext,
  type ActiveDocState,
  type LayoutSplitMode,
  type StudioContextValue,
  type StudioTab,
  type ToastTone,
} from "../context.js";
import type { DshSessionRefLike } from "../dsh-bridge.js";
import { ensureStudioStyles } from "../studio-css.js";
import { ApplicationKanbanPane } from "./ApplicationKanbanPane.js";
import { CopilotSidebar, type PendingDraftRequest } from "./CopilotSidebar.js";
import { EditorPane } from "./EditorPane.js";
import { OnboardingWizard, type OnboardingCompletePayload } from "./OnboardingWizard.js";
import { PreviewCanvas } from "./PreviewCanvas.js";
import { VersionMatrixPane } from "./VersionMatrixPane.js";
import { XpLibPane } from "./XpLibPane.js";
import { Icon, Modal, ReversumeArtwork, Segmented, cx, makeId, useDebouncedEffect } from "./ui.js";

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

const COMPILE_DEBOUNCE_MS = 240;
const AUTOSAVE_DEBOUNCE_MS = 1400;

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
  return [...list].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}

/**
 * Full-height 3-column Reversume Studio Workspace:
 * Left 48px Icon Rail + Workspace Pane (`Editor / XP Lib / JD Matrix`) + Full-Height A4 Preview + Right Copilot Sidebar.
 */
export function StudioApp({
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

  /* Shared active document & compile state (drives the always-visible middle A4 preview) */
  const [doc, setDoc] = useState<ActiveDocState | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | undefined>();
  const [report, setReport] = useState<CompileReport | undefined>();
  const [lastGood, setLastGood] = useState<string[]>([]);
  const [compiling, setCompiling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "bundle" | null>(null);
  const [pdfExport, setPdfExport] = useState<(PdfTextCheck & { cwd: string | undefined }) | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const toastSeq = useRef(0);
  const draftSeq = useRef(0);
  const compiledCode = useRef<string | undefined>();
  const compileAbort = useRef<AbortController | null>(null);
  const roleSessionsRef = useRef<Record<string, string>>({});
  const docRef = useRef(doc);
  docRef.current = doc;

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

  const setActiveVersionId = useCallback(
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

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.state();
      setWorkspace(next);
      setLoadError(undefined);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    roleSessionsRef.current = {};
    setWorkspace(undefined);
    setDeferredWizardOpen(false);
    setActiveVersionIdRaw(readStored(cwd));
    void reload();
  }, [cwd, reload]);

  useEffect(() => {
    if (!workspace) return;
    const ids = new Set(workspace.versions.map((v) => v.id));
    if (activeVersionId && ids.has(activeVersionId)) return;
    const fallback =
      (workspace.activeVersionId && ids.has(workspace.activeVersionId) ? workspace.activeVersionId : undefined) ??
      sortVersions(workspace.versions.filter((v) => !v.isSnapshot))[0]?.id ??
      sortVersions(workspace.versions)[0]?.id;
    if (fallback !== activeVersionId) setActiveVersionId(fallback);
  }, [workspace, activeVersionId, setActiveVersionId]);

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
    setWorkspace((prev) => (prev ? patch(prev) : prev));
  }, []);

  const upsertVersionMeta = useCallback((meta: VersionMeta) => {
    setWorkspace((prev) => {
      if (!prev) return prev;
      const exists = prev.versions.some((v) => v.id === meta.id);
      return {
        ...prev,
        versions: exists ? prev.versions.map((v) => (v.id === meta.id ? meta : v)) : [...prev.versions, meta],
      };
    });
  }, []);

  const applyReport = useCallback((r: CompileReport | undefined) => {
    setReport(r);
    if (r?.ok && r.svgs?.length) setLastGood(r.svgs);
  }, []);

  const persist = useCallback(
    async (opts: { strict: boolean; silent?: boolean }) => {
      const d = docRef.current;
      if (!d) return false;
      const code = d.code;
      setSaving(true);
      try {
        const res = await api.saveVersion({ id: d.id, typstCode: code, strictGate: opts.strict });
        if (res.saved) {
          setDoc((prev) => (prev && prev.id === d.id ? { ...prev, savedCode: code, meta: res.meta } : prev));
          upsertVersionMeta(res.meta);
          if (!opts.silent) {
            toast(res.compileReport.ok ? "已保存" : "已保存（当前仍有编译错误）", res.compileReport.ok ? "success" : "warn");
          }
          return true;
        }
        if (!opts.silent) toast("编译门禁未通过，未写入 .typ。请先修复编译错误。", "warn");
        return false;
      } catch (err) {
        if (!opts.silent) toast(`保存失败：${errorMessage(err)}`, "error");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [api, toast, upsertVersionMeta],
  );

  /* Load active version source & compiled SVG */
  useEffect(() => {
    if (!workspace?.initialized || !activeVersionId) {
      setDoc(null);
      setReport(undefined);
      setLastGood([]);
      return;
    }
    const ctrl = new AbortController();
    setDocLoading(true);
    setDocError(undefined);
    api
      .readVersion(activeVersionId, ctrl.signal)
      .then((res) => {
        compiledCode.current = res.typstCode;
        setDoc({ id: res.meta.id, code: res.typstCode, savedCode: res.typstCode, meta: res.meta });
        setLastGood([]);
        applyReport(res.compileReport);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setDocError(errorMessage(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setDocLoading(false);
      });
    return () => {
      ctrl.abort();
      const d = docRef.current;
      if (d && d.id === activeVersionId && d.code !== d.savedCode) {
        void api.saveVersion({ id: d.id, typstCode: d.code, strictGate: false }).then(
          (res) => res.saved && upsertVersionMeta(res.meta),
          () => undefined,
        );
      }
    };
  }, [workspace?.initialized, activeVersionId, api, applyReport, upsertVersionMeta]);

  /* Auto-refresh `/state` and `/versions/read` whenever an assistant turn or tool call settles */
  const handleAssistantTurnSettled = useCallback(async () => {
    try {
      const next = await api.state();
      setWorkspace(next);
      const currentDoc = docRef.current;
      const targetId =
        currentDoc?.id ??
        next.activeVersionId ??
        sortVersions(next.versions.filter((v) => !v.isSnapshot))[0]?.id;
      if (next.initialized && targetId && (!currentDoc || currentDoc.code === currentDoc.savedCode)) {
        const res = await api.readVersion(targetId);
        compiledCode.current = res.typstCode;
        setDoc({ id: res.meta.id, code: res.typstCode, savedCode: res.typstCode, meta: res.meta });
        applyReport(res.compileReport);
      }
    } catch {
      /* ignore transient refresh failure */
    }
  }, [api, applyReport]);

  /* Debounced live Typst compile */
  useDebouncedEffect(
    () => {
      const d = docRef.current;
      if (!d || d.code === compiledCode.current) return;
      compileAbort.current?.abort();
      const ctrl = new AbortController();
      compileAbort.current = ctrl;
      const code = d.code;
      setCompiling(true);
      api
        .saveVersion({ id: d.id, typstCode: code, dryRun: true }, ctrl.signal)
        .then((res) => {
          if (ctrl.signal.aborted) return;
          compiledCode.current = code;
          applyReport(res.compileReport);
        })
        .catch((err) => {
          if (!ctrl.signal.aborted) toast(`预览编译请求失败：${errorMessage(err)}`, "error");
        })
        .finally(() => {
          if (compileAbort.current === ctrl) {
            setCompiling(false);
            compileAbort.current = null;
          }
        });
    },
    [doc?.code],
    COMPILE_DEBOUNCE_MS,
  );

  /* Debounced strict-gated autosave */
  useDebouncedEffect(
    () => {
      const d = docRef.current;
      if (!d || d.code === d.savedCode || saving) return;
      if (compiledCode.current !== d.code || !report?.ok) return;
      void persist({ strict: true, silent: true });
    },
    [doc?.code, report],
    AUTOSAVE_DEBOUNCE_MS,
  );

  const setCode = useCallback((next: string) => {
    setDoc((prev) => (prev ? { ...prev, code: next } : prev));
  }, []);

  const config: VisualConfig = useMemo(() => parseVisualConfig(doc?.code ?? ""), [doc?.code]);

  const patchConfig = useCallback(
    (patch: Partial<VisualConfig>) => {
      const d = docRef.current;
      if (d) setCode(updateVisualConfig(d.code, patch));
    },
    [setCode],
  );

  const downloadPdf = useCallback(async (id: string) => {
    const { pdfBase64, fileName, textCheck } = await api.checkedPdf(id);
    const bytes = Uint8Array.from(atob(pdfBase64), (char) => char.charCodeAt(0));
    downloadBlob(new Blob([bytes], { type: "application/pdf" }), fileName);
    setPdfExport({ ...textCheck, cwd });
  }, [api, cwd]);

  const exportFile = useCallback(
    async (kind: "pdf" | "bundle") => {
      const d = docRef.current;
      if (!d) return;
      setExporting(kind);
      try {
        if (d.code !== d.savedCode) {
          const ok = await persist({ strict: true, silent: true });
          if (!ok) toast("当前修改未通过编译，导出的是上次保存的版本", "warn");
        }
        const base = `${d.meta.name}-${d.meta.versionTag}`.replace(/[\\/:*?"<>|\s]+/g, "_");
        if (kind === "pdf") {
          await downloadPdf(d.id);
        } else {
          await downloadFile(api.bundleUrl(d.id), `${base}-typst.zip`);
          toast(".typ 工程包已导出（含 style.typ / 字体）", "success");
        }
      } catch (err) {
        toast(`导出失败：${errorMessage(err)}`, "error");
      } finally {
        setExporting(null);
      }
    },
    [api, downloadPdf, persist, toast],
  );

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

  const stale = !!report && !report.ok && lastGood.length > 0;
  const shownSvgs = useMemo(() => (report?.ok ? report.svgs ?? [] : lastGood), [report, lastGood]);
  const dirty = !!doc && doc.code !== doc.savedCode;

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
      exporting,
      persist,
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
      exporting,
      persist,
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
        setWorkspace(next);
        setDeferredWizardOpen(false);
        const targetVerId =
          next.activeVersionId ??
          sortVersions(next.versions.filter((v) => !v.isSnapshot))[0]?.id ??
          next.versions[0]?.id;
        if (targetVerId) {
          setActiveVersionId(targetVerId);
          // Force reload version source if starter `.typ` was re-seeded with candidate profile
          const verRes = await api.readVersion(targetVerId);
          compiledCode.current = verRes.typstCode;
          setDoc({
            id: verRes.meta.id,
            code: verRes.typstCode,
            savedCode: verRes.typstCode,
            meta: verRes.meta,
          });
          applyReport(verRes.compileReport);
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
    [api, applyReport, openCopilotWithDraft, setActiveVersionId, toast, workspace?.profile.roleSessions],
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
        setWorkspace(next);
        setDeferredWizardOpen(false);
        const targetVerId =
          next.activeVersionId ??
          sortVersions(next.versions.filter((v) => !v.isSnapshot))[0]?.id ??
          next.versions[0]?.id;
        if (targetVerId) {
          setActiveVersionId(targetVerId);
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
    [api, openCopilotWithDraft, setActiveVersionId, toast, workspace?.profile.roleSessions],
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

  const createBlankVersion = async () => {
    const id = makeId("ver");
    try {
      const res = await api.saveVersion({
        id,
        meta: { name: STARTER_VERSION_META.blankName, versionTag: STARTER_VERSION_META.versionTag },
      });
      upsertVersionMeta(res.meta);
      setActiveVersionId(res.meta.id);
      setTab("editor");
      toast("已创建 v0.1 起步版本", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const onRootKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopPropagation();
      void persist({ strict: false });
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
          {doc && (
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
              <EditorPane onCreateVersion={createBlankVersion} />
            </div>
            {tab === "xplib" && <XpLibPane />}
            {tab === "matrix" && (
              <VersionMatrixPane
                onCreateVersion={createBlankVersion}
                onDownloadPdf={downloadPdf}
                twoColumn={workPaneWidth >= 760}
              />
            )}
            {tab === "kanban" && <ApplicationKanbanPane />}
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
                  ? "左侧新建一份 v0.1 简历后，此处将全高实时展示 A4 纸张成稿。"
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
              className="rvs-select rvs-header-ver-select"
              value={activeVersionId ?? ""}
              aria-label="当前简历版本"
              onChange={(e) => setActiveVersionId(e.currentTarget.value || undefined)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.versionTag} · {v.name}
                  {v.isSnapshot ? "（快照）" : ""}
                </option>
              ))}
            </select>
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
              onAssistantTurnSettled={() => void handleAssistantTurnSettled()}
              renderNativeConversation={renderNativeConversation}
            />
          )}
        </div>

        {pdfExport && pdfExport.cwd === cwd && (
          <Modal
            title="PDF 文本自检"
            subtitle={pdfExport.redacted ? "已导出脱敏 PDF。以下是本地提取结果。" : "已导出 PDF。以下是本地提取结果。"}
            onClose={() => setPdfExport(null)}
            wide
            footer={<button type="button" className="rvs-btn" onClick={() => setPdfExport(null)}>关闭</button>}
          >
            {pdfExport.warnings.length > 0 ? (
              <div className="rvs-banner rvs-banner-warn" role="status">
                <Icon name="warn" size={14} />
                <ul style={{ margin: 0, paddingInlineStart: 16 }}>
                  {pdfExport.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </div>
            ) : (
              <span>本地检查未发现文本提取异常。</span>
            )}
            {pdfExport.text && (
              <textarea className="rvs-textarea" rows={12} readOnly aria-label="提取的 PDF 文本" value={pdfExport.text} />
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
