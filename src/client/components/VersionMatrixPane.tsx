import { useMemo, useState } from "react";
import { UI_PLACEHOLDERS } from "../../shared/placeholders.js";
import type { JDRecord, VersionMeta } from "../../shared/schema.js";
import { copyText, downloadFile, errorMessage } from "../api.js";
import { useStudio } from "../context.js";
import { formatAppTimestamp } from "./ApplicationKanbanPane.js";
import {
  EmptyState,
  Icon,
  Modal,
  PROTECTED_POOL_WARNING,
  Segmented,
  TagInput,
  bumpVersionTag,
  cx,
  formatTime,
  makeId,
  pageHealth,
  protectedPoolRisk,
  shortRevisionId,
  versionNumber,
} from "./ui.js";

type JDDraft = Partial<JDRecord> & { title: string; content: string };

/** Ready-to-paste prompt that starts the 「逆向简历 · 审讯官」 grill on one JD × version pair. */
export function buildGrillPrompt(opts: { jd?: JDRecord; version?: VersionMeta; cwd?: string }): string {
  const { jd, version, cwd } = opts;
  const lines = [
    "请使用 reversume-grill 技能，作为「逆向简历 · 审讯官」开始对我进行简历审讯：",
  ];
  if (jd) {
    lines.push(
      `- 目标 JD：${jd.company ? `${jd.company}｜` : ""}${jd.title}（jdId: ${jd.id}，${jd.pool === "protected" ? "保护池·心仪大厂" : "练兵池"}）`,
    );
    if (jd.keywords.length) lines.push(`- JD 关键词：${jd.keywords.slice(0, 12).join("、")}`);
  }
  if (version) {
    lines.push(`- 基于简历版本：${version.name} ${version.versionTag}（versionId: ${version.id}）`);
  }
  if (cwd) lines.push(`- 工作区：${cwd}`);
  lines.push(
    "",
    "要求：先用 reversume_xplib_query / reversume_jd_manage 读取我的经历库与该 JD；然后像 grill-me 一样一次只问一个问题，围绕 JD 关键词的能力缺口逐条追问 STAR 细节（情境/任务/行动/可量化结果），识别注水与无法自证的说法，绝不替我编造。",
    `审讯结束后：用 reversume_xplib_upsert 把核实过的要点写回经历库（verified: true），再用 reversume_write_typst 派生新版本 ${bumpVersionTag(version?.versionTag)}${version ? `（parentId: ${version.id}${jd ? `，jdId: ${jd.id}` : ""}）` : ""}，必须通过 Typst 编译门禁且严格保持一页。`,
  );
  return lines.join("\n");
}

function keywordHits(jd: JDRecord, corpus: string): number {
  return jd.keywords.filter((k) => corpus.includes(k.toLowerCase())).length;
}

/** Tab 3 — Target JD pool (practice / protected) & resume version lineage matrix. */
export function VersionMatrixPane({
  onCreateVersion,
  onDownloadPdf,
  twoColumn = false,
}: {
  onCreateVersion: () => void;
  onDownloadPdf: (id: string, revisionId?: string) => Promise<void>;
  twoColumn?: boolean;
}) {
  const {
    api,
    workspace,
    patchWorkspace,
    reload,
    toast,
    setActiveVersionId,
    activeVersionId,
    dirty,
    upsertVersionMeta,
    openCopilotWithDraft,
  } = useStudio();
  const [selectedJd, setSelectedJd] = useState<string | undefined>();
  const [jdQuery, setJdQuery] = useState("");
  const [poolFilter, setPoolFilter] = useState<"all" | "practice" | "protected">("all");
  const [verQuery, setVerQuery] = useState("");
  const [onlyJd, setOnlyJd] = useState(true);
  const [editingJd, setEditingJd] = useState<JDDraft | null>(null);
  const [deriveFrom, setDeriveFrom] = useState<VersionMeta | null>(null);
  const [busy, setBusy] = useState<string | undefined>();

  const jds = workspace?.jds ?? [];
  const versions = workspace?.versions ?? [];
  const realVersions = versions.filter((v) => !v.readOnly && !v.isSnapshot && !v.draftOnly);
  const jd = jds.find((j) => j.id === selectedJd);
  const byId = useMemo(() => new Map(versions.map((v) => [v.id, v])), [versions]);

  const corpus = useMemo(
    () =>
      [
        ...(workspace?.bullets ?? []).map((b) => `${b.typstSpec} ${(b.tags ?? []).join(" ")}`),
        ...(workspace?.experiences ?? []).map((e) => `${e.title} ${e.role} ${e.summary} ${(e.tags ?? []).join(" ")}`),
      ]
        .join("\n")
        .toLowerCase(),
    [workspace?.bullets, workspace?.experiences],
  );

  const filteredJds = useMemo(() => {
    const q = jdQuery.trim().toLowerCase();
    return jds
      .filter((j) => poolFilter === "all" || j.pool === poolFilter)
      .filter((j) => !q || `${j.company} ${j.title} ${j.keywords.join(" ")} ${j.content}`.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }, [jds, jdQuery, poolFilter]);

  const filteredVersions = useMemo(() => {
    const q = verQuery.trim().toLowerCase();
    return [...versions]
      .filter((v) => !(onlyJd && jd) || v.jdId === jd.id)
      .filter((v) => {
        if (!q) return true;
        const vj = v.jdId ? jds.find((j) => j.id === v.jdId) : undefined;
        return `${v.name} ${v.versionTag} ${v.notes ?? ""} ${vj?.company ?? ""} ${vj?.title ?? ""} ${(vj?.keywords ?? []).join(" ")}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => versionNumber(b.versionTag) - versionNumber(a.versionTag) || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }, [versions, verQuery, onlyJd, jd, jds]);

  const lineage = (v: VersionMeta): VersionMeta[] => {
    const chain: VersionMeta[] = [v];
    const seen = new Set([v.id]);
    let cur = v;
    while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.parentId)) {
      cur = byId.get(cur.parentId)!;
      seen.add(cur.id);
      chain.unshift(cur);
    }
    return chain;
  };

  const sortedVersions = [...realVersions].sort((a, b) => versionNumber(b.versionTag) - versionNumber(a.versionTag));
  const newestForJd = jd ? sortedVersions.find((v) => v.jdId === jd.id) : undefined;
  const showGuard = !!jd && protectedPoolRisk(jd, newestForJd, realVersions.length);

  const saveJd = async (draft: JDDraft) => {
    try {
      const res = await api.saveJD(draft);
      patchWorkspace((prev) => ({
        ...prev,
        jds: res.jds,
        profile: prev.profile.onboardingCompleted
          ? prev.profile
          : { ...prev.profile, onboardingCompleted: true, onboardingDeferredForChat: false },
      }));
      setSelectedJd(res.jd.id);
      setEditingJd(null);
      toast(`JD 已保存${res.jd.keywords.length ? ` · 提取 ${res.jd.keywords.length} 个关键词` : ""}`, "success");
    } catch (err) {
      toast(`保存失败：${errorMessage(err)}`, "error");
    }
  };

  const deleteJd = async (id: string) => {
    try {
      const res = await api.deleteJD(id);
      patchWorkspace((prev) => ({ ...prev, jds: res.jds }));
      if (selectedJd === id) setSelectedJd(undefined);
      setEditingJd(null);
      toast("JD 已删除", "success");
    } catch (err) {
      toast(`删除失败：${errorMessage(err)}`, "error");
    }
  };

  const bindJd = async (v: VersionMeta, jdId: string | undefined) => {
    try {
      const res = await api.saveVersion({ id: v.id, ...(jdId ? { meta: { jdId } } : { clearJdId: true }) });
      upsertVersionMeta(res.meta);
      if (v.id === activeVersionId) void reload();
      toast(jdId ? "已绑定目标 JD" : "已解除 JD 绑定", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  const derive = async (parent: VersionMeta, meta: { name: string; versionTag: string; jdId?: string; notes?: string }) => {
    setBusy(`derive:${parent.id}`);
    try {
      const id = makeId("ver");
      const res = await api.saveVersion({
        id,
        cloneFromId: parent.id,
        cloneFromRevisionId: parent.revisionId,
        meta: { ...meta, parentId: parent.id },
      });
      upsertVersionMeta(res.meta);
      setDeriveFrom(null);
      setActiveVersionId(res.meta.id);
      toast(`已派生 ${res.meta.versionTag}「${res.meta.name}」`, "success");
    } catch (err) {
      toast(`派生失败：${errorMessage(err)}`, "error");
    } finally {
      setBusy(undefined);
    }
  };

  const removeVersion = async (v: VersionMeta) => {
    if ((v.readOnly && !v.isSnapshot) || (v.id === activeVersionId && dirty)) return;
    try {
      const res = await api.deleteVersion(v.id);
      patchWorkspace((prev) => ({ ...prev, versions: res.versions }));
      toast(`已删除 ${v.versionTag}「${v.name}」`, "success");
    } catch (err) {
      toast(`删除失败：${errorMessage(err)}`, "error");
    }
  };

  const exportVersion = async (v: VersionMeta, kind: "pdf" | "bundle") => {
    if (!v.revisionId || v.draftOnly) return;
    setBusy(`${kind}:${v.id}`);
    try {
      const base = `${v.name}-${v.versionTag}`.replace(/[\\/:*?"<>|\s]+/g, "_");
      if (kind === "pdf") {
        await onDownloadPdf(v.id, v.revisionId);
      } else {
        await downloadFile(api.bundleUrl(v.id, v.revisionId), `${base}-typst.zip`);
        toast(".typ 工程包已导出", "success");
      }
    } catch (err) {
      toast(`导出失败：${errorMessage(err)}`, "error");
    } finally {
      setBusy(undefined);
    }
  };

  const copyGrill = async (v: VersionMeta | undefined) => {
    const target = v?.jdId ? jds.find((j) => j.id === v.jdId) : jd;
    const prompt = buildGrillPrompt({ jd: target, version: v, cwd: workspace?.cwd });
    openCopilotWithDraft("reversume-grill", prompt);
    await copyText(prompt);
    toast("已填入右侧「拷问专家」输入框草稿（同时已复制备份）", "success");
  };

  const applications = workspace?.applications ?? [];

  const markAppliedNow = async (opts: { targetJd?: JDRecord; version?: VersionMeta; busyKey: string }) => {
    const clickIso = new Date().toISOString();
    const { targetJd, version, busyKey } = opts;
    const ver = version ?? sortedVersions.find((v) => v.jdId === targetJd?.id);

    if (!ver?.revisionId || ver.readOnly || ver.isSnapshot || ver.draftOnly) {
      toast("请先为该岗位关联一份已保存的简历版本", "warn");
      return;
    }

    const company = targetJd?.company?.trim() || targetJd?.title?.trim() || ver.name || "未命名公司";
    const roleTitle = targetJd?.title?.trim() || ver.name || "目标岗位";
    const pool = targetJd?.pool ?? "practice";
    const isProtectedEarly = !!targetJd && protectedPoolRisk(targetJd, ver, realVersions.length);

    setBusy(busyKey);
    try {
      const res = await api.saveApplication({
        application: {
          jdId: targetJd?.id,
          company,
          roleTitle,
          pool,
          versionId: ver.id,
          versionTag: ver.versionTag,
          revisionId: ver.revisionId,
          status: "applied",
          appliedAt: clickIso,
        },
        markAppliedNow: true,
      });
      patchWorkspace((prev) => ({ ...prev, applications: res.applications }));
      const ts = formatAppTimestamp(res.application.appliedAt ?? clickIso);
      toast(
        isProtectedEarly
          ? `已记录投递 · ${ts}（${PROTECTED_POOL_WARNING}）`
          : `已记录投递 · ${ts}`,
        isProtectedEarly ? "warn" : "success",
      );
    } catch (err) {
      toast(`记录投递失败：${errorMessage(err)}`, "error");
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div className="rvs-pane" data-reversume-matrix="">
      {/* Aligned 40px top subbar */}
      <div className="rvs-subbar">
        <Icon name="matrix" size={14} />
        <b style={{ fontSize: 12.5 }}>岗位与版本矩阵</b>
        <span className="rvs-badge">{jds.length} JD</span>
        <span className="rvs-badge rvs-badge-brand">{versions.length} 版本</span>
        <div className="rvs-spacer" />
        <button
          type="button"
          className="rvs-btn rvs-btn-sm"
          title="复制一段可直接粘贴给审讯官的启动指令"
          onClick={() => void copyGrill(versions.find((v) => v.id === activeVersionId))}
        >
          <Icon name="spark" size={12} /> 复制 Grill 指令
        </button>
        <button
          type="button"
          className="rvs-btn rvs-btn-sm"
          onClick={() => setEditingJd({ title: "", content: "", company: "", pool: "practice", keywords: [] })}
          data-reversume-add-jd=""
        >
          <Icon name="plus" size={12} /> 新增 JD
        </button>
        <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-primary" onClick={onCreateVersion}>
          <Icon name="plus" size={12} /> 新建空白简历
        </button>
      </div>

      <div className="rvs-mx rvs-scroll">
        <div className={cx("rvs-mx-grid", twoColumn && "is-2col")}>
          {/* Section 1: Target JD Pool */}
          <section style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <div className="rvs-row">
              <span className="rvs-section-title" style={{ margin: 0 }}>
                <Icon name="target" size={11} /> 目标 JD 池（练兵池 / 保护池）
              </span>
              <div className="rvs-spacer" />
              <Segmented
                size="sm"
                value={poolFilter}
                onChange={setPoolFilter}
                options={[
                  { value: "all", label: "全部" },
                  { value: "practice", label: "练兵池", title: "中小公司：用来打磨简历和面试" },
                  { value: "protected", label: "保护池", title: "心仪大厂：简历成熟（>= V0.3）后再投" },
                ]}
              />
            </div>

            <div className="rvs-search">
              <Icon name="search" size={13} />
              <input
                className="rvs-input"
                placeholder={UI_PLACEHOLDERS.jd.search}
                value={jdQuery}
                onChange={(e) => setJdQuery(e.currentTarget.value)}
              />
            </div>

            {filteredJds.length === 0 && (
              <EmptyState
                icon="matrix"
                title={jds.length ? "没有匹配的 JD" : "还没有收录目标 JD"}
                hint="粘贴招聘描述后自动提取关键词。练兵池投中小公司打磨，保护池留给心仪大厂。"
              />
            )}

            {filteredJds.map((j) => {
              const paired = sortedVersions.find((v) => v.jdId === j.id);
              const hits = keywordHits(j, corpus);
              const count = versions.filter((v) => v.jdId === j.id).length;
              const latestApp = applications.find((a) => a.jdId === j.id && a.status !== "planned");
              return (
                <div
                  key={j.id}
                  className={cx("rvs-jd", selectedJd === j.id && "is-active")}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedJd(selectedJd === j.id ? undefined : j.id)}
                  onKeyDown={(e) => e.key === "Enter" && setSelectedJd(selectedJd === j.id ? undefined : j.id)}
                >
                  <div className="rvs-row">
                    <span className={cx("rvs-badge", j.pool === "protected" ? "rvs-badge-err" : "rvs-badge-brand")}>
                      <Icon name={j.pool === "protected" ? "shieldAlert" : "shieldCheck"} size={11} />
                      {j.pool === "protected" ? "保护池" : "练兵池"}
                    </span>
                    <span className="rvs-jd-title rvs-ellipsis">
                      {j.company ? `${j.company} · ` : ""}
                      {j.title}
                    </span>
                    <div className="rvs-spacer" />
                    <button
                      type="button"
                      className={cx("rvs-btn rvs-btn-sm", latestApp ? "rvs-btn-active" : "rvs-btn-ghost")}
                      disabled={!paired?.revisionId || busy === `apply-jd:${j.id}`}
                      title={
                        paired?.revisionId
                          ? `记录「${paired.name}」${paired.versionTag} · ${shortRevisionId(paired.revisionId)} 的投递${latestApp?.appliedAt ? `（上次：${formatAppTimestamp(latestApp.appliedAt)}）` : ""}`
                          : "请先为该岗位关联一份已保存的简历版本"
                      }
                      data-jd-mark-applied={j.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void markAppliedNow({ targetJd: j, version: paired, busyKey: `apply-jd:${j.id}` });
                      }}
                    >
                      <Icon name={latestApp ? "checkCircle" : "send"} size={11} />
                      {latestApp ? "已投递" : "已投递"}
                    </button>
                    <button
                      type="button"
                      className="rvs-icon-btn rvs-icon-btn-sm"
                      title="编辑 JD"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingJd({ ...j });
                      }}
                    >
                      <Icon name="edit" size={12} />
                    </button>
                  </div>
                  {j.keywords.length > 0 && (
                    <div className="rvs-row-wrap">
                      {j.keywords.slice(0, 10).map((k) => (
                        <span
                          key={k}
                          className={cx("rvs-kw", corpus.includes(k.toLowerCase()) && "is-hit")}
                          title={corpus.includes(k.toLowerCase()) ? "经历库已覆盖" : "经历库尚未覆盖：可作为审讯重点"}
                        >
                          {k}
                        </span>
                      ))}
                      {j.keywords.length > 10 && (
                        <span className="rvs-muted" style={{ fontSize: 10.5 }}>
                          +{j.keywords.length - 10}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="rvs-row rvs-muted" style={{ fontSize: 10.5 }}>
                    {j.keywords.length > 0 && (
                      <span>
                        经历库覆盖 {hits}/{j.keywords.length}
                      </span>
                    )}
                    <span>· {count} 个定制版本</span>
                    <span>· {formatTime(j.updatedAt)}</span>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Section 2: Resume Version Lineage Matrix */}
          <section style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <div className="rvs-row">
              <span className="rvs-section-title" style={{ margin: 0 }}>
                <Icon name="branch" size={11} /> 简历版本演进矩阵
              </span>
              <span className="rvs-badge">{filteredVersions.length}</span>
              <div className="rvs-spacer" />
              {jd && (
                <label className="rvs-check" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
                  <input type="checkbox" checked={onlyJd} onChange={(e) => setOnlyJd(e.currentTarget.checked)} />
                  仅看当前选中 JD
                </label>
              )}
            </div>

            {showGuard && (
              <div className="rvs-guard" role="alert">
                <Icon name="shieldAlert" size={15} />
                <div>
                  <b>{PROTECTED_POOL_WARNING}</b>
                  <div className="rvs-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    当前「{jd!.company || jd!.title}」属于保护池；
                    {newestForJd ? `配对最新版本为 ${newestForJd.versionTag}` : "尚无配对版本"}，工作区共 {realVersions.length} 个正式版本。
                  </div>
                </div>
              </div>
            )}

            <div className="rvs-search">
              <Icon name="search" size={13} />
              <input
                className="rvs-input"
                placeholder={UI_PLACEHOLDERS.version.search}
                value={verQuery}
                onChange={(e) => setVerQuery(e.currentTarget.value)}
              />
            </div>

            {filteredVersions.length === 0 && (
              <EmptyState
                icon="branch"
                title={jd && onlyJd ? "该 JD 还没有配对版本" : "暂无简历版本"}
                hint={jd && onlyJd ? "从已有版本点击「派生新版本」并绑定该 JD，或先复制 Grill 指令去对话深挖。" : undefined}
                action={
                  jd && onlyJd && versions.length > 0 ? (
                    <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => setOnlyJd(false)}>
                      查看全部版本
                    </button>
                  ) : undefined
                }
              />
            )}

            {filteredVersions.map((v) => {
              const vj = v.jdId ? jds.find((j) => j.id === v.jdId) : undefined;
              const health = pageHealth(v.lastCompile);
              const chain = lineage(v);
              const active = v.id === activeVersionId;
              const hasCurrentDraft = active && dirty;
              const readOnly = Boolean(v.readOnly || v.isSnapshot);
              return (
                <div
                  key={v.id}
                  className={cx("rvs-ver", active && "is-current")}
                  onClick={() => setActiveVersionId(v.id)}
                  style={{ cursor: "pointer" }}
                >
                  <div className="rvs-row">
                    <span className="rvs-ver-tag">{v.versionTag}</span>
                    <b className="rvs-ellipsis" style={{ fontSize: 12.5 }}>
                      {v.name}
                    </b>
                    {v.isSnapshot && <span className="rvs-badge">快照</span>}
                    {readOnly && !v.isSnapshot && <span className="rvs-badge">只读</span>}
                    {v.draftOnly && <span className="rvs-badge">草稿</span>}
                    {!v.draftOnly && v.revisionId && <span className="rvs-muted rvs-mono" title={v.revisionId}>{shortRevisionId(v.revisionId)}</span>}
                    {active && <span className="rvs-badge rvs-badge-brand">右侧预览中</span>}
                    {hasCurrentDraft && <span className="rvs-badge rvs-badge-warn">有草稿</span>}
                    <div className="rvs-spacer" />
                    {v.lastCompile && (
                      <span className={cx("rvs-health", `rvs-health-${health.tone}`)} style={{ height: 20, fontSize: 10.5 }} title={health.detail}>
                        <span className="rvs-health-dot" />
                        {health.label}
                      </span>
                    )}
                  </div>

                  <div className="rvs-row-wrap" onClick={(e) => e.stopPropagation()}>
                    {chain.length > 1 && (
                      <span className="rvs-lineage" title="版本演进血缘">
                        {chain.map((c, i) => (
                          <span key={c.id} style={{ display: "contents" }}>
                            {i > 0 && <Icon name="chevronRight" size={11} />}
                            <span className={cx(c.id === v.id && "is-self")}>{c.versionTag}</span>
                          </span>
                        ))}
                      </span>
                    )}
                    <select
                      className="rvs-select"
                      style={{ width: "auto", maxWidth: 210, height: 24, fontSize: 11 }}
                      value={v.jdId ?? ""}
                      aria-label="绑定目标 JD"
                      disabled={readOnly}
                      onChange={(e) => void bindJd(v, e.currentTarget.value || undefined)}
                    >
                      <option value="">未绑定 JD（通用基线版）</option>
                      {jds.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.pool === "protected" ? "[保护池] " : "[练兵池] "}
                          {j.company ? `${j.company} · ` : ""}
                          {j.title}
                        </option>
                      ))}
                    </select>
                    <span className="rvs-muted" style={{ fontSize: 10.5 }}>
                      {formatTime(v.updatedAt)}
                    </span>
                  </div>

                  {vj?.pool === "protected" && protectedPoolRisk(vj, v, realVersions.length) && (
                    <div
                      className="rvs-badge rvs-badge-warn"
                      style={{ height: "auto", padding: "4px 8px", whiteSpace: "normal", lineHeight: 1.4, borderRadius: 6 }}
                    >
                      <Icon name="shieldAlert" size={12} />
                      <span>保护池 × 早期版本：建议先在练兵池打磨至 V0.3 后再投递</span>
                    </div>
                  )}

                  {v.notes && <div className="rvs-muted" style={{ fontSize: 11.5 }}>{v.notes}</div>}

                  <div className="rvs-ver-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="rvs-btn rvs-btn-sm"
                      onClick={() => setActiveVersionId(v.id, "editor")}
                    >
                      <Icon name={readOnly ? "eye" : "edit"} size={12} /> {readOnly ? "查看源码" : "打开编辑"}
                    </button>
                    <button type="button" className="rvs-btn rvs-btn-sm" disabled={v.draftOnly} onClick={() => setDeriveFrom(v)}>
                      <Icon name="branch" size={12} /> 派生新版本
                    </button>
                    <button
                      type="button"
                      className="rvs-btn rvs-btn-sm"
                      disabled={readOnly || v.draftOnly || !v.revisionId || busy === `apply-ver:${v.id}`}
                      title="记录使用此已保存修订的投递"
                      data-ver-mark-applied={v.id}
                      onClick={() => void markAppliedNow({ targetJd: vj ?? jd, version: v, busyKey: `apply-ver:${v.id}` })}
                    >
                      <Icon name="send" size={11} /> 已投递
                    </button>
                    <button
                      type="button"
                      className="rvs-btn rvs-btn-sm"
                      title="复制审讯官启动指令"
                      onClick={() => void copyGrill(v)}
                    >
                      <Icon name="copy" size={12} /> Grill 指令
                    </button>
                    <button
                      type="button"
                      className="rvs-btn rvs-btn-sm rvs-btn-ghost"
                      disabled={v.draftOnly || !v.revisionId || busy === `pdf:${v.id}`}
                      title="导出此已保存修订的 PDF"
                      onClick={() => void exportVersion(v, "pdf")}
                    >
                      <Icon name={busy === `pdf:${v.id}` ? "refresh" : "pdf"} size={12} className={busy === `pdf:${v.id}` ? "rvs-spin" : undefined} />
                      {hasCurrentDraft ? "已保存 PDF" : "PDF"}
                    </button>
                    <button
                      type="button"
                      className="rvs-btn rvs-btn-sm rvs-btn-ghost"
                      disabled={v.draftOnly || !v.revisionId || busy === `bundle:${v.id}`}
                      title="导出此已保存修订的源码包"
                      onClick={() => void exportVersion(v, "bundle")}
                    >
                      <Icon name={busy === `bundle:${v.id}` ? "refresh" : "package"} size={12} className={busy === `bundle:${v.id}` ? "rvs-spin" : undefined} />
                      {hasCurrentDraft ? "已保存 .typ" : ".typ"}
                    </button>
                    {(!readOnly || v.isSnapshot) && <DeleteButton blocked={hasCurrentDraft} onConfirm={() => void removeVersion(v)} />}
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      </div>

      {editingJd && (
        <JDEditor
          draft={editingJd}
          onCancel={() => setEditingJd(null)}
          onSave={saveJd}
          onDelete={editingJd.id ? () => void deleteJd(editingJd.id!) : undefined}
        />
      )}
      {deriveFrom && (
        <DeriveModal
          parent={deriveFrom}
          jds={jds}
          defaultJdId={deriveFrom.jdId ?? selectedJd}
          totalVersions={realVersions.length}
          busy={busy === `derive:${deriveFrom.id}`}
          onCancel={() => setDeriveFrom(null)}
          onSubmit={(meta) => void derive(deriveFrom, meta)}
        />
      )}
    </div>
  );
}

function DeleteButton({ blocked, onConfirm }: { blocked: boolean; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className={cx("rvs-btn rvs-btn-sm rvs-btn-ghost rvs-btn-danger")}
      disabled={blocked}
      style={armed ? { background: "var(--rvs-err-soft)" } : undefined}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
      onMouseLeave={() => setArmed(false)}
      title={blocked ? "请先处理当前草稿再删除版本" : "删除版本"}
    >
      <Icon name="trash" size={12} /> {armed ? "确认删除" : ""}
    </button>
  );
}

function JDEditor({
  draft,
  onSave,
  onCancel,
  onDelete,
}: {
  draft: JDDraft;
  onSave: (d: JDDraft) => void | Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [form, setForm] = useState<JDDraft>(draft);
  const [saving, setSaving] = useState(false);
  const [armed, setArmed] = useState(false);
  return (
    <Modal
      title={draft.id ? "编辑目标 JD" : "新增目标 JD"}
      subtitle="关键词留空时将自动从 JD 原文中提取核心技术与能力词"
      onClose={onCancel}
      footer={
        <>
          {onDelete && (
            <button
              type="button"
              className="rvs-btn rvs-btn-danger"
              style={{ marginRight: "auto" }}
              onClick={() => (armed ? onDelete() : setArmed(true))}
            >
              <Icon name="trash" size={12} /> {armed ? "确认删除" : "删除"}
            </button>
          )}
          <button type="button" className="rvs-btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-primary"
            disabled={!form.title.trim() || !form.content.trim() || saving}
            onClick={async () => {
              setSaving(true);
              await onSave({ ...form, title: form.title.trim(), content: form.content.trim() });
              setSaving(false);
            }}
          >
            <Icon name={saving ? "refresh" : "check"} size={12} className={saving ? "rvs-spin" : undefined} /> 保存 JD
          </button>
        </>
      }
    >
      <div className="rvs-grid2">
        <label className="rvs-field">
          <span className="rvs-label">目标公司</span>
          <input
            className="rvs-input"
            autoFocus
            value={form.company ?? ""}
            placeholder={UI_PLACEHOLDERS.jd.company}
            onChange={(e) => setForm({ ...form, company: e.currentTarget.value })}
          />
        </label>
        <label className="rvs-field">
          <span className="rvs-label">岗位名称 *</span>
          <input
            className="rvs-input"
            value={form.title}
            placeholder={UI_PLACEHOLDERS.jd.role}
            onChange={(e) => setForm({ ...form, title: e.currentTarget.value })}
          />
        </label>
      </div>
      <div className="rvs-field">
        <span className="rvs-label">投递策略分池</span>
        <div className="rvs-grid2">
          {(
            [
              { id: "practice", title: "练兵池 practice", desc: "中小公司：先投递、先面试复盘，用来打磨简历" },
              { id: "protected", title: "保护池 protected", desc: "心仪大厂：机会宝贵，简历迭代到 V0.3 再投递" },
            ] as const
          ).map((p) => (
            <div
              key={p.id}
              role="radio"
              aria-checked={form.pool === p.id}
              tabIndex={0}
              className={cx("rvs-mode", form.pool === p.id && "is-active", p.id === "protected" && "is-danger")}
              onClick={() => setForm({ ...form, pool: p.id })}
              onKeyDown={(e) => e.key === "Enter" && setForm({ ...form, pool: p.id })}
            >
              <span className="rvs-radio" />
              <div>
                <div className="rvs-mode-title">{p.title}</div>
                <div className="rvs-mode-desc">{p.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <label className="rvs-field">
        <span className="rvs-label">JD 原文 *</span>
        <textarea
          className="rvs-textarea"
          rows={7}
          value={form.content}
          placeholder={UI_PLACEHOLDERS.jd.content}
          onChange={(e) => setForm({ ...form, content: e.currentTarget.value })}
        />
      </label>
      <label className="rvs-field">
        <span className="rvs-label">核心关键词</span>
        <TagInput
          value={form.keywords ?? []}
          onChange={(keywords) => setForm({ ...form, keywords })}
          placeholder={UI_PLACEHOLDERS.jd.keywords}
        />
      </label>
      <label className="rvs-field">
        <span className="rvs-label">投递备注</span>
        <input
          className="rvs-input"
          value={form.notes ?? ""}
          placeholder={UI_PLACEHOLDERS.jd.notes}
          onChange={(e) => setForm({ ...form, notes: e.currentTarget.value })}
        />
      </label>
    </Modal>
  );
}

function DeriveModal({
  parent,
  jds,
  defaultJdId,
  totalVersions,
  busy,
  onSubmit,
  onCancel,
}: {
  parent: VersionMeta;
  jds: JDRecord[];
  defaultJdId?: string;
  totalVersions: number;
  busy: boolean;
  onSubmit: (meta: { name: string; versionTag: string; jdId?: string; notes?: string }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(parent.name);
  const [tag, setTag] = useState(parent.readOnly || parent.isSnapshot ? "v0.1" : bumpVersionTag(parent.versionTag));
  const [jdId, setJdId] = useState<string | undefined>(defaultJdId);
  const [notes, setNotes] = useState("");
  const target = jds.find((j) => j.id === jdId);
  const risk = protectedPoolRisk(target, { ...parent, versionTag: tag }, totalVersions + 1);
  return (
    <Modal
      title={
        <span className="rvs-row">
          <Icon name="branch" /> 基于 {parent.versionTag} 派生新版本
        </span>
      }
      subtitle={`复制「${parent.name}」${parent.revisionId ? ` · ${shortRevisionId(parent.revisionId)}` : ""}的已保存源码，并保留来源`}
      onClose={() => { if (!busy) onCancel(); }}
      footer={
        <>
          <button type="button" className="rvs-btn" disabled={busy} onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-primary"
            disabled={busy || !name.trim() || !tag.trim()}
            onClick={() => onSubmit({ name: name.trim(), versionTag: tag.trim(), jdId, notes: notes.trim() || undefined })}
          >
            <Icon name="branch" size={12} /> 派生并打开
          </button>
        </>
      }
    >
      <div className="rvs-grid2">
        <label className="rvs-field">
          <span className="rvs-label">版本名称</span>
          <input className="rvs-input" autoFocus value={name} placeholder={UI_PLACEHOLDERS.version.name} onChange={(e) => setName(e.currentTarget.value)} />
        </label>
        <label className="rvs-field">
          <span className="rvs-label">版本号</span>
          <input className="rvs-input rvs-mono" value={tag} placeholder={UI_PLACEHOLDERS.version.tag} onChange={(e) => setTag(e.currentTarget.value)} />
        </label>
      </div>
      <label className="rvs-field">
        <span className="rvs-label">绑定目标 JD</span>
        <select className="rvs-select" value={jdId ?? ""} onChange={(e) => setJdId(e.currentTarget.value || undefined)}>
          <option value="">通用版（不绑定 JD）</option>
          {jds.map((j) => (
            <option key={j.id} value={j.id}>
              {j.pool === "protected" ? "[保护池] " : "[练兵池] "}
              {j.company ? `${j.company} · ` : ""}
              {j.title}
            </option>
          ))}
        </select>
      </label>
      <label className="rvs-field">
        <span className="rvs-label">迭代说明</span>
        <input
          className="rvs-input"
          value={notes}
          placeholder={UI_PLACEHOLDERS.version.notes}
          onChange={(e) => setNotes(e.currentTarget.value)}
        />
      </label>
      {risk && (
        <div className="rvs-guard">
          <Icon name="shieldAlert" size={15} />
          <span>{PROTECTED_POOL_WARNING}</span>
        </div>
      )}
      <div className="rvs-lineage">
        <span>{parent.versionTag}</span>
        <Icon name="chevronRight" size={12} />
        <span className="is-self">{tag || "?"}</span>
      </div>
    </Modal>
  );
}
