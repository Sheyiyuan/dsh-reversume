import { useEffect, useMemo, useState } from "react";
import {
  UI_PLACEHOLDERS,
  buildInterviewRetroDraft,
} from "../../shared/placeholders.js";
import {
  APPLICATION_CHANNEL_PRESETS,
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABELS,
  hasSubmittedApplication,
  INTERVIEW_STAGE_PRESETS,
  type ApplicationRecord,
  type ApplicationStatus,
  type JDPool,
  type VersionMeta,
} from "../../shared/schema.js";
import { errorMessage } from "../api.js";
import { useStudio } from "../context.js";
import {
  Icon,
  Modal,
  PROTECTED_POOL_WARNING,
  Segmented,
  cx,
  isEarlyVersion,
  shortRevisionId,
  versionNumber,
} from "./ui.js";

/** Format an ISO timestamp as crisp `MM-DD HH:mm` in local time. */
export function formatAppTimestamp(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const STATUS_TONE: Record<ApplicationStatus, string> = {
  planned: "idle",
  applied: "brand",
  viewed: "brand",
  interviewing: "warn",
  offer: "ok",
  rejected: "err",
};

const NEXT_STATUS_SUGGESTION: Record<ApplicationStatus, ApplicationStatus> = {
  planned: "applied",
  applied: "viewed",
  viewed: "interviewing",
  interviewing: "offer",
  offer: "offer",
  rejected: "rejected",
};

interface AddAppDraft {
  id?: string;
  jdId: string;
  company: string;
  roleTitle: string;
  pool: JDPool;
  versionId: string;
  revisionId: string;
  versionTag: string;
  channel: string;
  status: ApplicationStatus;
  interviewStage: string;
  nextInterviewAt: string;
  notes: string;
}

type ApplicationVersion = Pick<ApplicationRecord, "versionId" | "revisionId" | "versionTag">;

type SelectableRevision = VersionMeta & { revisionId: string };

function isSelectableRevision(version: VersionMeta): version is SelectableRevision {
  return !!version.revisionId && !version.readOnly && !version.isSnapshot && !version.draftOnly;
}

export function applicationRevisionOptions(
  current: VersionMeta | undefined,
  history: VersionMeta[] = [],
): SelectableRevision[] {
  if (!current || !isSelectableRevision(current)) return [];
  const choices = new Map([[current.revisionId, current]]);
  for (const revision of history) {
    if (revision.id === current.id && isSelectableRevision(revision) && !choices.has(revision.revisionId)) {
      choices.set(revision.revisionId, revision);
    }
  }
  return [...choices.values()];
}

function versionKey({ versionId, revisionId, versionTag }: ApplicationVersion): string {
  if (versionId) return JSON.stringify([versionId, revisionId || ""]);
  return versionTag ? `tag:${versionTag}` : "unlinked";
}

function versionLabel(link: ApplicationVersion, version?: VersionMeta): string {
  const tag = link.versionTag || version?.versionTag;
  const name = [tag, version?.name].filter(Boolean).join(" · ") || "简历版本";
  if (link.revisionId) return `${name} · ${shortRevisionId(link.revisionId)}`;
  if (link.versionId || tag) return `${name} · 未固定修订`;
  return "未关联版本";
}

/**
 * Tab 4 — Application Status Tracking & Interview Progress Kanban Board (投递追踪与面试进度看板).
 * Tracks every application from planned -> applied (exact click timestamp) -> viewed -> interviewing -> offer / rejected,
 * with funnel & per-version A/B conversion stats and 1-click interview retro handoff to 拷问专家.
 */
export function ApplicationKanbanPane({ onDownloadPdf }: {
  onDownloadPdf?: (id: string, revisionId?: string) => Promise<void>;
}) {
  const {
    api,
    workspace,
    patchWorkspace,
    toast,
    activeVersionId,
    openCopilotWithDraft,
  } = useStudio();

  const applications = workspace?.applications ?? [];
  const jds = workspace?.jds ?? [];
  const versions = workspace?.versions ?? [];
  const selectableVersions = useMemo(() => versions.filter(isSelectableRevision), [versions]);
  const versionsById = useMemo(() => new Map(versions.map((version) => [version.id, version])), [versions]);

  const [poolFilter, setPoolFilter] = useState<"all" | JDPool>("all");
  const [versionFilter, setVersionFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedTimelines, setExpandedTimelines] = useState<Record<string, boolean>>({});
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [advStatus, setAdvStatus] = useState<ApplicationStatus>("interviewing");
  const [advStage, setAdvStage] = useState("");
  const [advNextTime, setAdvNextTime] = useState("");
  const [advNote, setAdvNote] = useState("");
  const [modalDraft, setModalDraft] = useState<AddAppDraft | null>(null);
  const [revisionHistory, setRevisionHistory] = useState<{
    versionId: string;
    headRevisionId: string;
    revisions?: VersionMeta[];
    error?: string;
  }>();
  const [historyRetry, setHistoryRetry] = useState(0);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const editedApp = modalDraft?.id ? applications.find((app) => app.id === modalDraft.id) : undefined;
  const lockedVersion = !!editedApp?.revisionId && hasSubmittedApplication(editedApp.status, editedApp);
  const selectedVersion = selectableVersions.find((version) => version.id === modalDraft?.versionId);
  const historyVersionId = !lockedVersion ? selectedVersion?.id : undefined;
  const headRevisionId = selectedVersion?.revisionId;
  const history = revisionHistory?.versionId === historyVersionId && revisionHistory?.headRevisionId === headRevisionId
    ? revisionHistory
    : undefined;
  const revisionOptions = applicationRevisionOptions(selectedVersion, history?.revisions);
  const hasSelectedRevision = revisionOptions.some((revision) => revision.revisionId === modalDraft?.revisionId);
  const getSubmissionRevision = (link: ApplicationVersion) => link.versionId
    ? link.revisionId || selectableVersions.find((version) => version.id === link.versionId)?.revisionId
    : undefined;
  const modalSubmissionRevision = modalDraft ? getSubmissionRevision(modalDraft) : undefined;

  useEffect(() => {
    if (!historyVersionId || !headRevisionId) return;
    const controller = new AbortController();
    void api.listVersionRevisions(historyVersionId, controller.signal)
      .then(({ revisions }) => {
        if (!controller.signal.aborted) setRevisionHistory({ versionId: historyVersionId, headRevisionId, revisions });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setRevisionHistory({ versionId: historyVersionId, headRevisionId, error: errorMessage(err) });
      });
    return () => controller.abort();
  }, [api, historyVersionId, headRevisionId, historyRetry]);

  const versionOptions = useMemo(() => {
    const labels = new Map<string, string>();
    for (const app of applications) {
      labels.set(versionKey(app), versionLabel(app, versionsById.get(app.versionId ?? "")));
    }
    return labels;
  }, [applications, versionsById]);
  const activeVersionFilter = versionOptions.has(versionFilter) ? versionFilter : "all";

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications
      .filter((a) => poolFilter === "all" || a.pool === poolFilter)
      .filter((a) => activeVersionFilter === "all" || versionKey(a) === activeVersionFilter)
      .filter((a) => {
        if (!q) return true;
        return [
          a.company,
          a.roleTitle,
          a.channel ?? "",
          a.versionTag ?? "",
          a.revisionId ?? "",
          a.interviewStage ?? "",
          a.notes ?? "",
          ...(a.timeline ?? []).map((t) => `${t.stage} ${t.note ?? ""}`),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }, [applications, poolFilter, activeVersionFilter, searchQuery]);

  // Funnel metrics (computed across pool-filtered / all applications)
  const funnel = useMemo(() => {
    const submitted = filteredApps.filter((a) => hasSubmittedApplication(a.status, a));
    const total = submitted.length;
    const isViewed = (status: ApplicationStatus | undefined) => status === "viewed" || status === "interviewing" || status === "offer";
    const viewedOrBeyond = submitted.filter((a) => isViewed(a.status) || a.timeline?.some((t) => isViewed(t.status))).length;
    const interviewed = submitted.filter(
      (a) =>
        a.status === "interviewing" ||
        a.status === "offer" ||
        (a.timeline ?? []).some((t) => t.status === "interviewing"),
    ).length;
    const offers = submitted.filter((a) => a.status === "offer").length;
    const pct = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");

    // Per-version A/B conversion breakdown
    const byVer = new Map<string, { tag: string; total: number; interviewed: number; offers: number }>();
    for (const a of submitted) {
      const key = versionKey(a);
      const cur = byVer.get(key) ?? { tag: a.versionTag ?? "", total: 0, interviewed: 0, offers: 0 };
      cur.total += 1;
      const reachedInterview =
        a.status === "interviewing" ||
        a.status === "offer" ||
        (a.timeline ?? []).some((t) => t.status === "interviewing");
      if (reachedInterview) cur.interviewed += 1;
      if (a.status === "offer") cur.offers += 1;
      byVer.set(key, cur);
    }
    const versionStats = [...byVer.entries()]
      .map(([key, stats]) => ({ key, label: versionOptions.get(key) ?? "未关联版本", ...stats }))
      .sort((a, b) => versionNumber(a.tag) - versionNumber(b.tag) || a.label.localeCompare(b.label));

    return {
      total,
      planned: filteredApps.filter((a) => a.status === "planned" && !hasSubmittedApplication(a.status, a)).length,
      viewedCount: viewedOrBeyond,
      viewedRate: pct(viewedOrBeyond),
      interviewCount: interviewed,
      interviewRate: pct(interviewed),
      offers,
      versionStats,
    };
  }, [filteredApps, versionOptions]);

  const byColumn = useMemo(() => {
    const map: Record<ApplicationStatus, ApplicationRecord[]> = {
      planned: [],
      applied: [],
      viewed: [],
      interviewing: [],
      offer: [],
      rejected: [],
    };
    for (const a of filteredApps) {
      map[a.status]?.push(a);
    }
    return map;
  }, [filteredApps]);

  const handleMarkAppliedNow = async (app: ApplicationRecord) => {
    const clickIso = new Date().toISOString();
    setBusyId(app.id);
    try {
      const res = await api.advanceApplication({
        id: app.id,
        status: "applied",
        at: clickIso,
        revisionId: getSubmissionRevision(app),
      });
      patchWorkspace((prev) => ({ ...prev, applications: res.applications }));
      const ts = formatAppTimestamp(res.application.appliedAt ?? clickIso);
      const isProtectedEarly = app.pool === "protected" && isEarlyVersion(app.versionTag);
      toast(
        isProtectedEarly
          ? `已记录投递 · ${ts}（注意：该岗位属保护池，建议下轮尽快升级至 v0.3+）`
          : `已记录投递 · ${ts}`,
        isProtectedEarly ? "warn" : "success",
      );
    } catch (err) {
      toast(`记录投递失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const openAdvanceDrawer = (app: ApplicationRecord) => {
    if (advancingId === app.id) {
      setAdvancingId(null);
      return;
    }
    setAdvancingId(app.id);
    setAdvStatus(NEXT_STATUS_SUGGESTION[app.status]);
    setAdvStage(app.interviewStage ?? (app.status === "viewed" ? "一面" : ""));
    setAdvNextTime(app.nextInterviewAt ?? "");
    setAdvNote("");
  };

  const handleConfirmAdvance = async (app: ApplicationRecord) => {
    const clickIso = new Date().toISOString();
    setBusyId(app.id);
    try {
      const res = await api.advanceApplication({
        id: app.id,
        status: advStatus,
        interviewStage: advStage.trim() || undefined,
        nextInterviewAt: advNextTime.trim() || undefined,
        note: advNote.trim() || undefined,
        at: clickIso,
        ...(!hasSubmittedApplication(app.status, app) && hasSubmittedApplication(advStatus) && {
          revisionId: getSubmissionRevision(app),
        }),
      });
      patchWorkspace((prev) => ({ ...prev, applications: res.applications }));
      setAdvancingId(null);
      setExpandedTimelines((prev) => ({ ...prev, [app.id]: true }));
      toast(
        `已更新进度：${APPLICATION_STATUS_LABELS[res.application.status]}${res.application.interviewStage ? ` · ${res.application.interviewStage}` : ""}`,
        "success",
      );
    } catch (err) {
      toast(`推进失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteApp = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.deleteApplication(id);
      patchWorkspace((prev) => ({ ...prev, applications: res.applications }));
      setArmedDeleteId(null);
      toast("已删除投递记录", "success");
    } catch (err) {
      toast(`删除失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleSendToGrill = (app: ApplicationRecord) => {
    const draft = buildInterviewRetroDraft(app);
    openCopilotWithDraft("reversume-grill", draft);
    toast("已切换到「拷问专家」并预填 10 分钟面试复盘草稿", "success");
  };

  const handleDownloadRevision = async (app: ApplicationRecord) => {
    if (!onDownloadPdf || !app.versionId || !app.revisionId) return;
    setBusyId(app.id);
    try {
      await onDownloadPdf(app.versionId, app.revisionId);
    } catch (err) {
      toast(`导出失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const openAddModal = () => {
    const activeVer = selectableVersions.find((v) => v.id === activeVersionId) ?? selectableVersions[0];
    setModalDraft({
      jdId: "",
      company: "",
      roleTitle: "",
      pool: "practice",
      versionId: activeVer?.id ?? "",
      revisionId: activeVer?.revisionId ?? "",
      versionTag: activeVer?.versionTag ?? "",
      channel: APPLICATION_CHANNEL_PRESETS[0],
      status: "planned",
      interviewStage: "",
      nextInterviewAt: "",
      notes: "",
    });
  };

  const openEditModal = (app: ApplicationRecord) => {
    setModalDraft({
      id: app.id,
      jdId: app.jdId ?? "",
      company: app.company,
      roleTitle: app.roleTitle,
      pool: app.pool,
      versionId: app.versionId ?? "",
      revisionId: app.revisionId ?? "",
      versionTag: app.versionTag ?? "",
      channel: app.channel ?? "",
      status: app.status,
      interviewStage: app.interviewStage ?? "",
      nextInterviewAt: app.nextInterviewAt ?? "",
      notes: app.notes ?? "",
    });
  };

  const handleSaveModal = async (markAppliedNow: boolean) => {
    if (!modalDraft) return;
    if (!modalDraft.company.trim() || !modalDraft.roleTitle.trim()) {
      toast("请填写公司名称与投递岗位", "warn");
      return;
    }
    if (markAppliedNow && !modalSubmissionRevision) {
      toast("请先选择用于投递的简历修订", "warn");
      return;
    }
    const clickIso = new Date().toISOString();
    const bindingChanged = !editedApp || versionKey(editedApp) !== versionKey(modalDraft);
    const revisionId = markAppliedNow ? modalSubmissionRevision : modalDraft.revisionId || undefined;
    setBusyId("modal");
    try {
      const res = await api.saveApplication({
        application: {
          id: modalDraft.id,
          jdId: modalDraft.jdId || undefined,
          company: modalDraft.company.trim(),
          roleTitle: modalDraft.roleTitle.trim(),
          pool: modalDraft.pool,
          ...((bindingChanged || markAppliedNow) && modalDraft.versionId && {
            versionId: modalDraft.versionId,
            versionTag: modalDraft.versionTag || undefined,
            revisionId,
          }),
          channel: modalDraft.channel.trim() || undefined,
          status: markAppliedNow ? "applied" : modalDraft.status,
          appliedAt: markAppliedNow ? clickIso : undefined,
          interviewStage: modalDraft.interviewStage.trim() || undefined,
          nextInterviewAt: modalDraft.nextInterviewAt.trim() || undefined,
          notes: modalDraft.notes.trim() || undefined,
        },
        markAppliedNow,
      });
      patchWorkspace((prev) => ({ ...prev, applications: res.applications }));
      setModalDraft(null);
      toast(
        markAppliedNow
          ? `已记录投递 · ${formatAppTimestamp(res.application.appliedAt ?? clickIso)}`
          : modalDraft.id
            ? "投递记录已更新"
            : "已加入投递看板",
        "success",
      );
    } catch (err) {
      toast(`保存失败：${errorMessage(err)}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const toggleTimeline = (id: string) => {
    setExpandedTimelines((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="rvs-pane" data-reversume-kanban="">
      {/* Top responsive sub-toolbar */}
      <div className="rvs-subbar">
        <div className="rvs-bar-group">
          <Icon name="kanban" size={14} />
          <b style={{ fontSize: 12.5 }}>投递追踪与面试看板</b>
          <span className="rvs-badge">{applications.length} 条记录</span>
          {funnel.interviewCount > 0 && (
            <span className="rvs-badge rvs-badge-warn">{funnel.interviewCount} 约面</span>
          )}
          {funnel.offers > 0 && (
            <span className="rvs-badge rvs-badge-ok">{funnel.offers} Offer</span>
          )}
        </div>

        <div className="rvs-bar-group rvs-bar-end">
          <button
            type="button"
            className="rvs-btn rvs-btn-sm rvs-btn-primary"
            onClick={openAddModal}
            data-reversume-add-app=""
          >
            <Icon name="plus" size={12} /> 新增投递记录
          </button>
        </div>
      </div>

      {/* Funnel KPI + Per-Version A/B Conversion Strip + Filters */}
      <div className="rvs-kb-top">
        <div className="rvs-kb-funnel" data-kanban-funnel="">
          <div className="rvs-kb-kpi">
            <span className="rvs-kb-kpi-label">总投递</span>
            <b className="rvs-kb-kpi-val rvs-mono" data-kpi-total="">{funnel.total}</b>
            {funnel.planned > 0 && (
              <span className="rvs-kb-kpi-sub">待投 {funnel.planned}</span>
            )}
          </div>
          <div className="rvs-kb-kpi">
            <span className="rvs-kb-kpi-label">已读率</span>
            <b className="rvs-kb-kpi-val rvs-mono" data-kpi-viewed="">{funnel.viewedRate}</b>
            <span className="rvs-kb-kpi-sub">{funnel.viewedCount}/{funnel.total}</span>
          </div>
          <div className="rvs-kb-kpi">
            <span className="rvs-kb-kpi-label">约面率</span>
            <b className="rvs-kb-kpi-val rvs-mono" data-kpi-interview="">{funnel.interviewRate}</b>
            <span className="rvs-kb-kpi-sub">{funnel.interviewCount}/{funnel.total}</span>
          </div>
          <div className="rvs-kb-kpi is-ok">
            <span className="rvs-kb-kpi-label">Offer</span>
            <b className="rvs-kb-kpi-val rvs-mono" data-kpi-offer="">{funnel.offers}</b>
            <span className="rvs-kb-kpi-sub">已拿录用</span>
          </div>

          {funnel.versionStats.length > 0 && (
            <div className="rvs-kb-ab" data-kanban-version-ab="">
              <span className="rvs-kb-ab-title">按简历修订统计</span>
              <div className="rvs-row-wrap">
                {funnel.versionStats.map((vs) => (
                  <span
                    key={vs.key}
                    className={cx(
                      "rvs-badge rvs-mono",
                      vs.interviewed > 0 ? "rvs-badge-ok" : "rvs-badge-brand",
                    )}
                    title={`${vs.label}：共投递 ${vs.total} 份，约面 ${vs.interviewed} 次，Offer ${vs.offers} 个`}
                  >
                    {vs.label} · {vs.interviewed}/{vs.total} 约面
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rvs-kb-filters">
          <Segmented<"all" | JDPool>
            size="sm"
            value={poolFilter}
            onChange={setPoolFilter}
            options={[
              { value: "all", label: "全部" },
              { value: "practice", label: "练兵池" },
              { value: "protected", label: "保护池" },
            ]}
          />

          <select
            className="rvs-select"
            style={{ width: "auto", minWidth: 112, maxWidth: 160, height: 26, fontSize: 11.5 }}
            value={activeVersionFilter}
            aria-label="按简历修订筛选"
            onChange={(e) => setVersionFilter(e.currentTarget.value)}
          >
            <option value="all">全部简历修订</option>
            {[...versionOptions].map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <div className="rvs-search" style={{ maxWidth: 260 }}>
            <Icon name="search" size={13} />
            <input
              className="rvs-input"
              style={{ height: 26 }}
              placeholder={UI_PLACEHOLDERS.applications.search}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.currentTarget.value)}
            />
          </div>
        </div>
      </div>

      {/* 6-Column Horizontally Scrollable Flat Kanban Board */}
      <div className="rvs-kb-board">
        {APPLICATION_STATUSES.map((status) => {
          const items = byColumn[status];
          const tone = STATUS_TONE[status];
          return (
            <section
              key={status}
              className="rvs-kb-col"
              data-kanban-col={status}
              aria-label={APPLICATION_STATUS_LABELS[status]}
            >
              <header className="rvs-kb-col-head">
                <span className={cx("rvs-kb-dot", `is-${tone}`)} />
                <span className="rvs-kb-col-title">{APPLICATION_STATUS_LABELS[status]}</span>
                <span className="rvs-kb-col-count rvs-mono">{items.length}</span>
              </header>

              <div className="rvs-kb-col-body rvs-scroll">
                {items.length === 0 ? (
                  <div className="rvs-kb-empty">
                    {status === "planned"
                      ? "点击右上角「新增投递记录」或从岗位库一键投递"
                      : "暂无记录"}
                  </div>
                ) : (
                  items.map((app) => {
                    const timelineOpen = !!expandedTimelines[app.id];
                    const isAdvancing = advancingId === app.id;
                    const isBusy = busyId === app.id;
                    const canMarkApplied = Boolean(getSubmissionRevision(app));
                    const protectedEarly =
                      app.pool === "protected" &&
                      app.status === "planned" &&
                      isEarlyVersion(app.versionTag);

                    return (
                      <article
                        key={app.id}
                        className="rvs-kb-card"
                        data-app-id={app.id}
                        data-app-status={app.status}
                      >
                        {/* Title + Pool & Version Badges */}
                        <div className="rvs-kb-card-top">
                          <div className="rvs-kb-card-title-wrap">
                            <div className="rvs-kb-company rvs-ellipsis" title={app.company}>
                              {app.company}
                            </div>
                            <div className="rvs-kb-role rvs-ellipsis" title={app.roleTitle}>
                              {app.roleTitle}
                            </div>
                          </div>
                          <div className="rvs-row" style={{ gap: 2, flex: "none" }}>
                            <button
                              type="button"
                              className="rvs-icon-btn rvs-icon-btn-sm"
                              title="编辑投递记录"
                              aria-label="编辑投递记录"
                              onClick={() => openEditModal(app)}
                            >
                              <Icon name="edit" size={12} />
                            </button>
                            <button
                              type="button"
                              className={cx("rvs-icon-btn rvs-icon-btn-sm is-danger")}
                              style={armedDeleteId === app.id ? { color: "var(--rvs-err)", background: "var(--rvs-err-soft)" } : undefined}
                              title={armedDeleteId === app.id ? "再次点击确认删除" : "删除投递记录"}
                              aria-label="删除投递记录"
                              onClick={() =>
                                armedDeleteId === app.id
                                  ? void handleDeleteApp(app.id)
                                  : setArmedDeleteId(app.id)
                              }
                              onMouseLeave={() => armedDeleteId === app.id && setArmedDeleteId(null)}
                            >
                              <Icon name="trash" size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="rvs-row-wrap" style={{ gap: 4 }}>
                          <span
                            className={cx(
                              "rvs-badge",
                              app.pool === "protected" ? "rvs-badge-err" : "rvs-badge-brand",
                            )}
                          >
                            <Icon name={app.pool === "protected" ? "shieldAlert" : "shieldCheck"} size={10} />
                            {app.pool === "protected" ? "保护池" : "练兵池"}
                          </span>
                          {(app.versionTag || app.versionId) && (
                            <span className="rvs-ver-tag" title={app.revisionId}>{versionOptions.get(versionKey(app))}</span>
                          )}
                          {app.channel && (
                            <span className="rvs-badge">{app.channel}</span>
                          )}
                          {app.interviewStage && (
                            <span className="rvs-badge rvs-badge-warn">{app.interviewStage}</span>
                          )}
                        </div>

                        {/* Exact appliedAt timestamp & next interview */}
                        {(app.appliedAt || app.nextInterviewAt) && (
                          <div className="rvs-kb-meta">
                            {app.appliedAt && (
                              <span className="rvs-kb-meta-item" data-app-applied-at={app.appliedAt}>
                                <Icon name="clock" size={11} />
                                <span>投递 {formatAppTimestamp(app.appliedAt)}</span>
                              </span>
                            )}
                            {app.nextInterviewAt && (
                              <span className="rvs-kb-meta-item is-highlight">
                                <Icon name="calendar" size={11} />
                                <span>下轮 {app.nextInterviewAt}</span>
                              </span>
                            )}
                          </div>
                        )}

                        {protectedEarly && (
                          <div className="rvs-kb-warn">
                            <Icon name="shieldAlert" size={12} />
                            <span>保护池预警：当前为 {app.versionTag ?? "v0.1"}，建议练兵池打磨至 v0.3 后再投</span>
                          </div>
                        )}

                        {app.notes && (
                          <div className="rvs-kb-note">{app.notes}</div>
                        )}

                        {/* Card Actions */}
                        <div className="rvs-kb-actions">
                          {app.status === "planned" && (
                            <button
                              type="button"
                              className="rvs-btn rvs-btn-sm rvs-btn-primary"
                              disabled={isBusy || !canMarkApplied}
                              title={!canMarkApplied ? "请先在投递记录中选择简历修订" : undefined}
                              onClick={() => void handleMarkAppliedNow(app)}
                              data-mark-applied-btn=""
                            >
                              <Icon name="send" size={11} /> 已投递
                            </button>
                          )}

                          <button
                            type="button"
                            className={cx("rvs-btn rvs-btn-sm", isAdvancing && "rvs-btn-active")}
                            disabled={isBusy}
                            onClick={() => openAdvanceDrawer(app)}
                            data-advance-app-btn=""
                          >
                            <Icon name="arrowRight" size={11} /> 推进进度
                          </button>

                          <button
                            type="button"
                            className="rvs-btn rvs-btn-sm"
                            title="打开右侧「拷问专家」并预填 10 分钟面试复盘草稿"
                            onClick={() => handleSendToGrill(app)}
                            data-retro-grill-btn=""
                          >
                            <Icon name="flame" size={11} /> 发给拷问专家复盘
                          </button>

                          {onDownloadPdf && app.versionId && app.revisionId && (
                            <button
                              type="button"
                              className="rvs-btn rvs-btn-sm"
                              title="导出此投递关联的 PDF 修订"
                              disabled={isBusy}
                              onClick={() => void handleDownloadRevision(app)}
                            >
                              <Icon name="pdf" size={11} /> 修订 PDF
                            </button>
                          )}

                          {(app.timeline?.length ?? 0) > 0 && (
                            <button
                              type="button"
                              className="rvs-btn rvs-btn-sm rvs-btn-ghost"
                              style={{ marginLeft: "auto" }}
                              onClick={() => toggleTimeline(app.id)}
                              data-timeline-toggle=""
                            >
                              <Icon
                                name="chevron"
                                size={11}
                                className={timelineOpen ? undefined : "rvs-rot"}
                              />
                              时间线 ({app.timeline.length})
                            </button>
                          )}
                        </div>

                        {/* Inline Advance / Interview Progress Drawer */}
                        {isAdvancing && (
                          <div className="rvs-kb-drawer" data-advance-drawer="">
                            <div className="rvs-field">
                              <label className="rvs-label">流转状态</label>
                              <select
                                className="rvs-select"
                                style={{ height: 26, fontSize: 11.5 }}
                                value={advStatus}
                                onChange={(e) => setAdvStatus(e.currentTarget.value as ApplicationStatus)}
                                data-advance-status=""
                              >
                                {APPLICATION_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {APPLICATION_STATUS_LABELS[s]}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="rvs-field">
                              <label className="rvs-label">面试阶段（选填）</label>
                              <div className="rvs-row-wrap" style={{ gap: 4, marginBottom: 4 }}>
                                {INTERVIEW_STAGE_PRESETS.map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    className={cx("rvs-chip", advStage === st && "is-active")}
                                    style={{ height: 20, padding: "0 6px", fontSize: 10.5 }}
                                    onClick={() => {
                                      setAdvStage(st);
                                      if (advStatus === "planned" || advStatus === "applied" || advStatus === "viewed") {
                                        setAdvStatus("interviewing");
                                      }
                                    }}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                              <input
                                className="rvs-input"
                                style={{ height: 26, fontSize: 11.5 }}
                                placeholder={UI_PLACEHOLDERS.applications.interviewStage}
                                value={advStage}
                                onChange={(e) => setAdvStage(e.currentTarget.value)}
                                data-advance-stage=""
                              />
                            </div>

                            <div className="rvs-field">
                              <label className="rvs-label">下次面试时间（选填）</label>
                              <input
                                className="rvs-input"
                                style={{ height: 26, fontSize: 11.5 }}
                                placeholder={UI_PLACEHOLDERS.applications.nextInterviewAt}
                                value={advNextTime}
                                onChange={(e) => setAdvNextTime(e.currentTarget.value)}
                              />
                            </div>

                            <div className="rvs-field">
                              <label className="rvs-label">进度与面试笔记</label>
                              <textarea
                                className="rvs-textarea"
                                style={{ minHeight: 48, fontSize: 11.5 }}
                                placeholder={UI_PLACEHOLDERS.applications.advanceNote}
                                value={advNote}
                                onChange={(e) => setAdvNote(e.currentTarget.value)}
                                data-advance-note=""
                              />
                            </div>

                            <div className="rvs-row" style={{ justifyContent: "flex-end" }}>
                              <button
                                type="button"
                                className="rvs-btn rvs-btn-sm rvs-btn-ghost"
                                onClick={() => setAdvancingId(null)}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                className="rvs-btn rvs-btn-sm rvs-btn-primary"
                                disabled={isBusy || (app.status === "planned" && advStatus !== "planned" && advStatus !== "rejected" && !canMarkApplied)}
                                onClick={() => void handleConfirmAdvance(app)}
                                data-advance-submit=""
                              >
                                <Icon name="check" size={11} /> 保存进度
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Expandable Chronological Timeline */}
                        {timelineOpen && (app.timeline?.length ?? 0) > 0 && (
                          <ol className="rvs-kb-timeline" data-app-timeline="">
                            {app.timeline.map((entry) => (
                              <li key={entry.id} className="rvs-kb-tl-item">
                                <span className="rvs-kb-tl-dot" />
                                <div className="rvs-kb-tl-body">
                                  <div className="rvs-row" style={{ gap: 6 }}>
                                    <b style={{ fontSize: 11 }}>{entry.stage}</b>
                                    <span className="rvs-muted rvs-mono" style={{ fontSize: 10 }}>
                                      {formatAppTimestamp(entry.at)}
                                    </span>
                                  </div>
                                  {entry.note && (
                                    <div className="rvs-kb-tl-note">{entry.note}</div>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Add / Edit Application Modal */}
      {modalDraft && (
        <Modal
          title={modalDraft.id ? "编辑投递记录" : "新增投递记录"}
          subtitle="关联目标 JD 与简历版本，点击「立即标记已投递」将自动记录当前点击时刻。"
          onClose={() => setModalDraft(null)}
          footer={
            <>
              <button
                type="button"
                className="rvs-btn"
                onClick={() => setModalDraft(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="rvs-btn"
                disabled={busyId === "modal"}
                onClick={() => void handleSaveModal(false)}
                data-app-modal-save=""
              >
                {modalDraft.id ? "保存修改" : "加入待投递"}
              </button>
              {(!modalDraft.id || modalDraft.status === "planned") && (
                <button
                  type="button"
                  className="rvs-btn rvs-btn-primary"
                  disabled={busyId === "modal" || !modalSubmissionRevision}
                  onClick={() => void handleSaveModal(true)}
                  data-app-modal-apply=""
                >
                  <Icon name="send" size={12} /> 立即标记已投递
                </button>
              )}
            </>
          }
        >
          {jds.length > 0 && (
            <div className="rvs-field">
              <label className="rvs-label">从岗位库快速选择 JD（选填）</label>
              <select
                className="rvs-select"
                value={modalDraft.jdId}
                onChange={(e) => {
                  const id = e.currentTarget.value;
                  const picked = jds.find((j) => j.id === id);
                  setModalDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          jdId: id,
                          company: picked?.company || prev.company,
                          roleTitle: picked?.title || prev.roleTitle,
                          pool: picked?.pool ?? prev.pool,
                        }
                      : prev,
                  );
                }}
              >
                <option value="">自定义输入公司与岗位</option>
                {jds.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.pool === "protected" ? "[保护池] " : "[练兵池] "}
                    {j.company ? `${j.company} · ` : ""}
                    {j.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rvs-grid2">
            <div className="rvs-field">
              <label className="rvs-label">
                公司名称 <span className="rvs-req">*</span>
              </label>
              <input
                className="rvs-input"
                placeholder={UI_PLACEHOLDERS.applications.company}
                value={modalDraft.company}
                onChange={(e) => setModalDraft({ ...modalDraft, company: e.currentTarget.value })}
                data-app-input-company=""
              />
            </div>
            <div className="rvs-field">
              <label className="rvs-label">
                投递岗位 <span className="rvs-req">*</span>
              </label>
              <input
                className="rvs-input"
                placeholder={UI_PLACEHOLDERS.applications.roleTitle}
                value={modalDraft.roleTitle}
                onChange={(e) => setModalDraft({ ...modalDraft, roleTitle: e.currentTarget.value })}
                data-app-input-role=""
              />
            </div>
          </div>

          <div className="rvs-grid2">
            <div className="rvs-field">
              <label className="rvs-label">岗位分池</label>
              <Segmented<JDPool>
                value={modalDraft.pool}
                onChange={(pool) => setModalDraft({ ...modalDraft, pool })}
                options={[
                  { value: "practice", label: "练兵池" },
                  { value: "protected", label: "保护池" },
                ]}
              />
            </div>
            <label className="rvs-field">
              <span className="rvs-label">简历版本</span>
              <select
                className="rvs-select"
                value={modalDraft.versionId}
                disabled={lockedVersion}
                title={lockedVersion ? "已投递记录固定到原简历修订" : undefined}
                onChange={(e) => {
                  const id = e.currentTarget.value;
                  const picked = selectableVersions.find((version) => version.id === id);
                  if (id && !picked) return;
                  setModalDraft({
                    ...modalDraft,
                    versionId: picked?.id ?? "",
                    revisionId: picked?.revisionId ?? "",
                    versionTag: picked?.versionTag ?? "",
                  });
                }}
              >
                {(!modalDraft.id || !modalDraft.versionId) && (
                  <option value="">{!modalDraft.versionId && modalDraft.versionTag ? versionLabel(modalDraft) : "不绑定简历"}</option>
                )}
                {modalDraft.versionId && !selectedVersion && (
                  <option value={modalDraft.versionId}>{versionsById.get(modalDraft.versionId)?.name ?? modalDraft.versionId}</option>
                )}
                {selectableVersions.map((version) => (
                  <option key={version.id} value={version.id}>
                    {versionLabel({ versionId: version.id, revisionId: version.revisionId, versionTag: version.versionTag }, version)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {modalDraft.versionId && (
            <div className="rvs-field">
              <label className="rvs-field">
                <span className="rvs-label">使用简历修订</span>
                <select
                  className="rvs-select"
                  value={modalDraft.revisionId}
                  disabled={lockedVersion || !revisionOptions.length}
                  title={lockedVersion ? "已投递记录固定到原简历修订" : undefined}
                  onChange={(e) => {
                    const revision = revisionOptions.find((item) => item.revisionId === e.currentTarget.value);
                    if (revision) setModalDraft({ ...modalDraft, revisionId: revision.revisionId, versionTag: revision.versionTag });
                  }}
                >
                  {!hasSelectedRevision && (
                    <option value={modalDraft.revisionId}>
                      {versionLabel(modalDraft, versionsById.get(modalDraft.versionId))}
                    </option>
                  )}
                  {revisionOptions.map((revision) => (
                    <option key={revision.revisionId} value={revision.revisionId}>
                      {revision.versionTag} · {shortRevisionId(revision.revisionId)}
                      {revision.revisionId === headRevisionId ? "（当前）" : ` · ${formatAppTimestamp(revision.updatedAt)}`}
                    </option>
                  ))}
                </select>
              </label>
              {historyVersionId && !history && <span className="rvs-muted" role="status">正在读取历史修订…</span>}
              {history?.error && (
                <div className="rvs-row-wrap" role="status">
                  <span className="rvs-muted">无法读取历史修订。{history.error}</span>
                  <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => {
                    setRevisionHistory(undefined);
                    setHistoryRetry((count) => count + 1);
                  }}>重试</button>
                </div>
              )}
            </div>
          )}
          {!modalSubmissionRevision && modalDraft.status === "planned" && (
            <span className="rvs-muted">标记已投递前，请先选择简历修订。</span>
          )}

          {modalDraft.pool === "protected" && isEarlyVersion(modalDraft.versionTag) && (
            <div className="rvs-guard" role="alert">
              <Icon name="shieldAlert" size={14} />
              <div>
                <b>{PROTECTED_POOL_WARNING}</b>
              </div>
            </div>
          )}

          <div className="rvs-field">
            <label className="rvs-label">投递渠道</label>
            <div className="rvs-row-wrap" style={{ gap: 4, marginBottom: 4 }}>
              {APPLICATION_CHANNEL_PRESETS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className={cx("rvs-chip", modalDraft.channel === ch && "is-active")}
                  style={{ height: 22, padding: "0 7px", fontSize: 11 }}
                  onClick={() => setModalDraft({ ...modalDraft, channel: ch })}
                >
                  {ch}
                </button>
              ))}
            </div>
            <input
              className="rvs-input"
              placeholder={UI_PLACEHOLDERS.applications.channel}
              value={modalDraft.channel}
              onChange={(e) => setModalDraft({ ...modalDraft, channel: e.currentTarget.value })}
            />
          </div>

          <div className="rvs-field">
            <label className="rvs-label">备注（选填）</label>
            <textarea
              className="rvs-textarea"
              placeholder={UI_PLACEHOLDERS.applications.notes}
              value={modalDraft.notes}
              onChange={(e) => setModalDraft({ ...modalDraft, notes: e.currentTarget.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
