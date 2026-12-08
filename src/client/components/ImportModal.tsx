import { useEffect, useId, useState } from "react";
import type { ImportApplyResult, ImportMode, ImportSelection } from "../../shared/api-types.js";
import { getSectionLabel } from "../../shared/schema.js";
import { ApiError, errorMessage, fileToBase64 } from "../api.js";
import { useStudio } from "../context.js";
import { Icon, Modal, TypstInline, cx } from "./ui.js";

const MODES: Array<{ id: ImportMode; title: string; desc: string; danger?: boolean }> = [
  { id: "merge", title: "增量合并进经历库 (merge)", desc: "追加或更新勾选的经历与要点。" },
  { id: "replace", title: "清空并重建经历库 (replace)", desc: "删除当前全部经历与 STAR 要点，用勾选内容重建。", danger: true },
  { id: "snapshot", title: "仅存为历史快照简历 (snapshot)", desc: "将全部识别结果保存为一个只读简历版本，保留现有经历库。" },
];

const PROFILE_LABELS: Record<string, string> = {
  name: "姓名",
  school: "学校",
  major: "专业",
  degree: "学历",
  graduationYear: "毕业年份",
  phone: "电话",
  email: "邮箱",
  politicalStatus: "政治面貌",
  hometown: "籍贯",
  github: "GitHub",
  website: "网站",
};

function formatSize(bytes: number) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function isImportableFile(file: File): boolean {
  return /\.(pdf|docx|md|markdown|txt)$/i.test(file.name);
}

function toggleId(ids: Set<string>, id: string): Set<string> {
  const next = new Set(ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Resume import modal: dry-run extraction preview, then merge / replace / snapshot. */
export function ImportModal({
  file,
  onClose,
  onApplied,
}: {
  file: File;
  onClose: () => void;
  onApplied: (r: ImportApplyResult) => void;
}) {
  const { api } = useStudio();
  const modeGroupName = useId();
  const [phase, setPhase] = useState<"parsing" | "ready" | "applying" | "stale" | "error">("parsing");
  const [error, setError] = useState<string | undefined>();
  const [preview, setPreview] = useState<ImportApplyResult | undefined>();
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [payload, setPayload] = useState<{ contentBase64?: string; rawText?: string } | undefined>();
  const [mode, setMode] = useState<ImportMode>("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedExperiences, setSelectedExperiences] = useState<Set<string>>(new Set());
  const [selectedBullets, setSelectedBullets] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    setPhase("parsing");
    setError(undefined);
    setPreview(undefined);
    setMode("merge");
    setConfirmReplace(false);
    setShowRaw(false);
    (async () => {
      try {
        const isText = /\.(md|markdown|txt)$/i.test(file.name);
        const body = isText ? { rawText: await file.text() } : { contentBase64: await fileToBase64(file) };
        if (cancelled) return;
        setPayload(body);
        const res = await api.importDoc({ fileName: file.name, ...body, dryRun: true });
        if (cancelled) return;
        setPreview(res.result);
        setExpanded(new Set(res.result.experiences.slice(0, 2).map((e) => e.id)));
        setSelectedExperiences(new Set());
        setSelectedBullets(new Set());
        setPhase("ready");
      } catch (err) {
        if (cancelled) return;
        setError(errorMessage(err));
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, file, previewAttempt]);

  const selectable = mode !== "snapshot";
  const selection: ImportSelection = {
    experienceIds: preview?.experiences.filter((e) => selectedExperiences.has(e.id)).map((e) => e.id) ?? [],
    bulletIds: preview?.bullets
      .filter((b) => selectedExperiences.has(b.expId) && selectedBullets.has(b.id))
      .map((b) => b.id) ?? [],
  };
  const profileEntries = Object.entries(preview?.profilePatch ?? {}).filter(
    ([k, v]) => PROFILE_LABELS[k] && typeof v === "string" && v.trim(),
  ) as Array<[string, string]>;
  const existingExperiences = preview?.totalExperiences ?? 0;
  const existingBullets = preview?.totalBullets ?? 0;
  const needsReplaceConfirmation = mode === "replace" && (existingExperiences > 0 || existingBullets > 0);
  const importsProfileOnly = mode === "merge" && preview?.experiences.length === 0 && profileEntries.length > 0;
  const emptySelection = selectable && selection.experienceIds.length === 0 && !importsProfileOnly;
  const applyBlocked = phase !== "ready" || !preview?.previewToken || emptySelection || (needsReplaceConfirmation && !confirmReplace);
  const issues = preview?.issues ?? [];

  const apply = async () => {
    if (!payload || !preview?.previewToken || applyBlocked) return;
    setPhase("applying");
    setError(undefined);
    try {
      const res = await api.importDoc({
        fileName: file.name,
        ...payload,
        mode,
        dryRun: false,
        previewToken: preview.previewToken,
        ...(selectable && { selection }),
      });
      onApplied(res.result);
    } catch (err) {
      setError(errorMessage(err));
      setPhase(err instanceof ApiError && err.status === 409 ? "stale" : "ready");
    }
  };

  return (
    <Modal
      wide
      title={
        <span className="rvs-row">
          <Icon name="upload" /> 导入旧简历拆解预检
        </span>
      }
      subtitle={
        <span>
          {file.name} · {formatSize(file.size)}
          {preview ? ` · 识别为 ${preview.format.toUpperCase()}` : ""}
        </span>
      }
      onClose={() => {
        if (phase !== "applying") onClose();
      }}
      footer={
        <>
          <button type="button" className="rvs-btn" disabled={phase === "applying"} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-primary"
            style={mode === "replace" ? { background: "var(--rvs-err)", borderColor: "var(--rvs-err)" } : undefined}
            disabled={applyBlocked}
            onClick={() => void apply()}
          >
            {phase === "applying" ? <Icon name="refresh" className="rvs-spin" /> : <Icon name="check" />}
            {importsProfileOnly ? "仅合并个人信息" : mode === "merge" ? "确认合并" : mode === "replace" ? "清空并重建" : "存为快照"}
          </button>
        </>
      }
    >
      {phase === "parsing" && (
        <div className="rvs-empty" role="status">
          <div className="rvs-empty-icon">
            <Icon name="refresh" size={18} className="rvs-spin" />
          </div>
          <div className="rvs-empty-title">正在解析简历…</div>
          <div className="rvs-empty-hint">提取文本并拆分为「经历 + STAR 要点」两级结构，预检阶段不会修改任何数据。</div>
        </div>
      )}
      {phase === "error" && (
        <div className="rvs-banner rvs-banner-err" role="alert" style={{ borderRadius: 6 }}>
          <Icon name="warn" size={14} />
          <span>解析失败：{error}</span>
        </div>
      )}
      {preview && phase !== "parsing" && (
        <>
          {error && (
            <div className="rvs-banner rvs-banner-err" role="alert" style={{ borderRadius: 6 }}>
              <Icon name="warn" size={14} />
              <span>{error}</span>
              {phase === "stale" && (
                <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => setPreviewAttempt((attempt) => attempt + 1)}>
                  刷新预览
                </button>
              )}
            </div>
          )}
          <div className="rvs-row-wrap">
            <span className="rvs-badge rvs-badge-brand">{preview.experiences.length} 段经历</span>
            <span className="rvs-badge rvs-badge-brand">{preview.bullets.length} 条要点</span>
            <span className="rvs-badge">{preview.rawText.length} 字原文</span>
          </div>
          {preview.warnings.map((warning) => (
            <div key={warning} className="rvs-banner rvs-banner-warn">
              <Icon name="warn" size={14} />
              <span>{warning}</span>
            </div>
          ))}
          {issues.filter((issue) => !issue.experienceId).map((issue) => (
            <div key={`${issue.line}:${issue.message}`} className="rvs-banner rvs-banner-warn">
              <Icon name="warn" size={14} />
              <span>提取文本第 {issue.line} 行 · {issue.message}</span>
            </div>
          ))}

          <div className="rvs-section-title" style={{ marginTop: 4 }}>
            导入方式
          </div>
          <div role="radiogroup" aria-label="导入方式" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {MODES.map((m) => (
              <label
                key={m.id}
                className={cx("rvs-mode", mode === m.id && "is-active", m.danger && "is-danger")}
              >
                <input
                  type="radio"
                  name={modeGroupName}
                  checked={mode === m.id}
                  disabled={phase === "applying" || (m.id === "replace" && preview.experiences.length === 0)}
                  onChange={() => {
                    setMode(m.id);
                    setConfirmReplace(false);
                  }}
                  style={{ accentColor: "var(--rvs-brand)", margin: "2px 0 0" }}
                />
                <span>
                  <span className="rvs-mode-title" style={{ display: "block" }}>{m.title}</span>
                  <span className="rvs-mode-desc" style={{ display: "block" }}>{m.desc}</span>
                </span>
              </label>
            ))}
          </div>
          {needsReplaceConfirmation && (
            <label className="rvs-check" style={{ fontSize: 12, color: "var(--rvs-err)" }}>
              <input
                type="checkbox"
                checked={confirmReplace}
                disabled={phase === "applying"}
                onChange={(e) => setConfirmReplace(e.currentTarget.checked)}
              />
              我确认清空现有 {existingExperiences} 段经历和 {existingBullets} 条要点
            </label>
          )}

          <div className="rvs-section-title" style={{ marginTop: 4 }}>
            识别结果预览
          </div>
          {selectable && preview.experiences.length > 0 && (
            <div className="rvs-row-wrap">
              <span className="rvs-muted" aria-live="polite">
                {emptySelection
                  ? "勾选要导入的经历与要点"
                  : `已选 ${selection.experienceIds.length} 段经历和 ${selection.bulletIds.length} 条要点`}
              </span>
              <button
                type="button"
                className="rvs-btn rvs-btn-sm"
                disabled={phase === "applying"}
                onClick={() => {
                  setSelectedExperiences(new Set(preview.experiences.map((exp) => exp.id)));
                  setSelectedBullets(new Set(preview.bullets.map((bullet) => bullet.id)));
                }}
              >
                全选
              </button>
              <button
                type="button"
                className="rvs-btn rvs-btn-sm"
                disabled={phase === "applying" || selection.experienceIds.length === 0}
                onClick={() => {
                  setSelectedExperiences(new Set());
                  setSelectedBullets(new Set());
                }}
              >
                取消全选
              </button>
            </div>
          )}
          {profileEntries.length > 0 && (
            <div className="rvs-extract">
              <div className="rvs-row" style={{ fontWeight: 600, fontSize: 12 }}>
                <Icon name="user" size={12} /> 个人信息
              </div>
              <div className="rvs-row-wrap" style={{ marginTop: 6 }}>
                {profileEntries.map(([k, v]) => (
                  <span key={k} className="rvs-badge" style={{ height: 20 }}>
                    <span className="rvs-muted">{PROFILE_LABELS[k]}</span> {v}
                  </span>
                ))}
              </div>
            </div>
          )}
          {preview.experiences.length === 0 && (
            <div className="rvs-extract rvs-muted">
              未识别到结构化经历，无法重建经历库。请核对提取原文，或改用带「项目经历」「工作经历」等标准标题的 Markdown。
            </div>
          )}
          {preview.experiences.map((exp) => {
            const items = preview.bullets.filter((b) => b.expId === exp.id);
            const entryIssues = issues.filter((issue) => issue.experienceId === exp.id);
            const open = expanded.has(exp.id);
            const selected = selectedExperiences.has(exp.id);
            return (
              <div key={exp.id} className="rvs-extract">
                <div className="rvs-row">
                  {selectable && (
                    <label className="rvs-check">
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={phase === "applying"}
                        aria-label={`导入经历 ${exp.title}`}
                        onChange={() => setSelectedExperiences((ids) => toggleId(ids, exp.id))}
                      />
                    </label>
                  )}
                  <span className="rvs-badge">{getSectionLabel(exp.section)}</span>
                  <b className="rvs-ellipsis" style={{ fontSize: 12 }}>
                    {exp.title}
                  </b>
                  {exp.role && (
                    <span className="rvs-muted rvs-ellipsis" style={{ fontSize: 11.5 }}>
                      · {exp.role}
                    </span>
                  )}
                  <div className="rvs-spacer" />
                  {exp.period && (
                    <span className="rvs-mono rvs-muted" style={{ fontSize: 10.5, whiteSpace: "nowrap" }}>
                      {exp.period}
                    </span>
                  )}
                  <button
                    type="button"
                    className="rvs-btn rvs-btn-sm rvs-btn-ghost"
                    aria-expanded={open}
                    aria-label={`${open ? "收起" : "查看"} ${exp.title} 的识别详情`}
                    onClick={() => setExpanded((ids) => toggleId(ids, exp.id))}
                  >
                    {items.length} 条 <Icon name="chevron" size={12} className={open ? undefined : "rvs-rot"} />
                  </button>
                </div>
                {entryIssues.map((issue) => (
                  <div key={`${issue.line}:${issue.message}`} className="rvs-banner rvs-banner-warn">
                    <Icon name="warn" size={14} />
                    <span>提取文本第 {issue.line} 行 · {issue.message}</span>
                  </div>
                ))}
                {open && exp.summary && <p style={{ whiteSpace: "pre-wrap" }}>{exp.summary}</p>}
                {open && items.length > 0 && (
                  <ul>
                    {items.map((b) => (
                      <li key={b.id}>
                        {selectable ? (
                          <label className="rvs-check">
                            <input
                              type="checkbox"
                              checked={selected && selectedBullets.has(b.id)}
                              disabled={!selected || phase === "applying"}
                              onChange={() => setSelectedBullets((ids) => toggleId(ids, b.id))}
                            />
                            <span><TypstInline text={b.typstSpec} /></span>
                          </label>
                        ) : <TypstInline text={b.typstSpec} />}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          <button
            type="button"
            className="rvs-btn rvs-btn-sm rvs-btn-ghost"
            style={{ alignSelf: "flex-start" }}
            aria-expanded={showRaw}
            onClick={() => setShowRaw(!showRaw)}
          >
            <Icon name="code" size={12} /> {showRaw ? "收起原文" : "查看提取原文"}
          </button>
          {showRaw && (
            <pre className="rvs-raw" style={{ maxHeight: 220, whiteSpace: "pre-wrap", margin: 0 }}>
              {preview.rawText}
            </pre>
          )}
        </>
      )}
    </Modal>
  );
}
