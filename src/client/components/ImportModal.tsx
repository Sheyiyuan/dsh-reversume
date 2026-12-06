import { useEffect, useState } from "react";
import type { ImportApplyResult, ImportMode, ImportPreviewResult } from "../../shared/api-types.js";
import { getSectionLabel } from "../../shared/schema.js";
import { errorMessage, fileToBase64 } from "../api.js";
import { useStudio } from "../context.js";
import { Icon, Modal, TypstInline, cx } from "./ui.js";

const MODES: Array<{ id: ImportMode; title: string; desc: string; danger?: boolean }> = [
  { id: "merge", title: "增量合并进经历库 (merge)", desc: "保留现有经历与要点，只追加或更新新识别的内容（推荐）。" },
  { id: "replace", title: "清空并重建经历库 (replace)", desc: "删除当前全部经历与 STAR 要点，以这份简历重建，不可撤销。", danger: true },
  { id: "snapshot", title: "仅存为历史快照简历 (snapshot)", desc: "不改动经历库，只把这份简历存为一个只读快照版本，便于对比。" },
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
  const { api, workspace } = useStudio();
  const [phase, setPhase] = useState<"parsing" | "ready" | "applying" | "error">("parsing");
  const [error, setError] = useState<string | undefined>();
  const [preview, setPreview] = useState<ImportPreviewResult | undefined>();
  const [payload, setPayload] = useState<{ contentBase64?: string; rawText?: string } | undefined>();
  const [mode, setMode] = useState<ImportMode>(workspace && workspace.experiences.length === 0 ? "replace" : "merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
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
  }, [api, file]);

  const apply = async () => {
    if (!payload) return;
    setPhase("applying");
    try {
      const res = await api.importDoc({ fileName: file.name, ...payload, mode, dryRun: false });
      onApplied(res.result);
    } catch (err) {
      setError(errorMessage(err));
      setPhase("ready");
    }
  };

  const existing = workspace?.experiences.length ?? 0;
  const replaceBlocked = mode === "replace" && existing > 0 && !confirmReplace;
  const profileEntries = Object.entries(preview?.profilePatch ?? {}).filter(
    ([k, v]) => PROFILE_LABELS[k] && typeof v === "string" && v.trim(),
  ) as Array<[string, string]>;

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
      onClose={onClose}
      footer={
        <>
          <button type="button" className="rvs-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-primary"
            style={mode === "replace" ? { background: "var(--rvs-err)", borderColor: "var(--rvs-err)" } : undefined}
            disabled={phase !== "ready" || replaceBlocked}
            onClick={() => void apply()}
          >
            {phase === "applying" ? <Icon name="refresh" className="rvs-spin" /> : <Icon name="check" />}
            {mode === "merge" ? "确认合并" : mode === "replace" ? "清空并重建" : "存为快照"}
          </button>
        </>
      }
    >
      {phase === "parsing" && (
        <div className="rvs-empty">
          <div className="rvs-empty-icon">
            <Icon name="refresh" size={18} className="rvs-spin" />
          </div>
          <div className="rvs-empty-title">正在解析简历…</div>
          <div className="rvs-empty-hint">提取文本并拆分为「经历 + STAR 要点」两级结构，预检阶段不会修改任何数据。</div>
        </div>
      )}
      {phase === "error" && (
        <div className="rvs-banner rvs-banner-err" style={{ borderRadius: 6 }}>
          <Icon name="warn" size={14} />
          <span>解析失败：{error}</span>
        </div>
      )}
      {preview && phase !== "parsing" && (
        <>
          {error && (
            <div className="rvs-banner rvs-banner-err" style={{ borderRadius: 6 }}>
              <Icon name="warn" size={14} />
              <span>{error}</span>
            </div>
          )}
          <div className="rvs-row-wrap">
            <span className="rvs-badge rvs-badge-brand">{preview.experiences.length} 段经历</span>
            <span className="rvs-badge rvs-badge-brand">{preview.bullets.length} 条要点</span>
            <span className="rvs-badge">{preview.rawText.length} 字原文</span>
            {preview.warnings.map((w, i) => (
              <span key={i} className="rvs-badge rvs-badge-warn" title={w}>
                <Icon name="warn" size={11} />
                {w.length > 28 ? `${w.slice(0, 28)}…` : w}
              </span>
            ))}
          </div>

          <div className="rvs-section-title" style={{ marginTop: 4 }}>
            导入方式
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {MODES.map((m) => (
              <div
                key={m.id}
                role="radio"
                aria-checked={mode === m.id}
                tabIndex={0}
                className={cx("rvs-mode", mode === m.id && "is-active", m.danger && "is-danger")}
                onClick={() => setMode(m.id)}
                onKeyDown={(e) => e.key === "Enter" && setMode(m.id)}
              >
                <span className="rvs-radio" />
                <div>
                  <div className="rvs-mode-title">{m.title}</div>
                  <div className="rvs-mode-desc">{m.desc}</div>
                </div>
              </div>
            ))}
          </div>
          {mode === "replace" && existing > 0 && (
            <label className="rvs-check" style={{ fontSize: 12, color: "var(--rvs-err)" }}>
              <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.currentTarget.checked)} />
              我确认清空现有 {existing} 段经历及其全部要点
            </label>
          )}

          <div className="rvs-section-title" style={{ marginTop: 4 }}>
            识别结果预览
          </div>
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
            <div className="rvs-extract rvs-muted">未识别到结构化经历。可选择「仅存为快照」，再在对话中让审讯官帮你拆解。</div>
          )}
          {preview.experiences.map((exp) => {
            const items = preview.bullets.filter((b) => b.expId === exp.id);
            const open = expanded.has(exp.id);
            return (
              <div key={exp.id} className="rvs-extract">
                <div
                  className="rvs-row"
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    const next = new Set(expanded);
                    if (open) next.delete(exp.id);
                    else next.add(exp.id);
                    setExpanded(next);
                  }}
                >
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
                  <span className="rvs-badge">{items.length} 条</span>
                  <Icon name="chevron" size={12} className={open ? undefined : "rvs-rot"} />
                </div>
                {open && items.length > 0 && (
                  <ul>
                    {items.map((b) => (
                      <li key={b.id}>
                        <TypstInline text={b.typstSpec} />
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
