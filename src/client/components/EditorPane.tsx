import { useRef, useState } from "react";
import { useStudio } from "../context.js";
import { CardEditor } from "./CardEditor.js";
import { SourceEditor, type SourceEditorHandle } from "./SourceEditor.js";
import { VisualConfigBar } from "./VisualConfigBar.js";
import {
  EmptyState,
  Icon,
  PROTECTED_POOL_WARNING,
  Segmented,
  cx,
  formatTime,
  protectedPoolRisk,
} from "./ui.js";

type EditMode = "cards" | "source";

function prefs<T extends string>(key: string, fallback: T): T {
  try {
    return (window.localStorage.getItem(`dsh-reversume:${key}`) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function savePref(key: string, value: string) {
  try {
    window.localStorage.setItem(`dsh-reversume:${key}`, value);
  } catch {
    /* ignore */
  }
}

/**
 * Center Workspace Pane (Tab 1: Editor):
 * Card quick-editor / `.typ` source editor with compact toolbar & floating typography popover.
 * Live A4 SVG preview is rendered side-by-side in StudioApp's dedicated full-height right pane.
 */
export function EditorPane({ onCreateVersion, copying }: { onCreateVersion: () => void; copying: boolean }) {
  const {
    workspace,
    activeVersionId,
    setTab,
    doc,
    docLoading,
    docError,
    setCode,
    config,
    patchConfig,
    report,
    compiling,
    saving,
    dirty,
    draftConflict,
    exporting,
    persist,
    saveAs,
    exportFile,
  } = useStudio();

  const [editMode, setEditModeRaw] = useState<EditMode>(() => prefs("edit-mode", "cards"));
  const [configOpen, setConfigOpen] = useState(false);
  const sourceRef = useRef<SourceEditorHandle>(null);

  const setEditMode = (m: EditMode) => {
    setEditModeRaw(m);
    savePref("edit-mode", m);
  };

  if (!activeVersionId) {
    return (
      <div className="rvs-pane">
        <EmptyState
          icon="logo"
          title="还没有简历版本"
          hint="新建一份空白简历，或先去「经历库」导入旧简历。"
          action={
            <div className="rvs-row">
              <button type="button" className="rvs-btn rvs-btn-primary" onClick={onCreateVersion}>
                <Icon name="plus" /> 新建空白简历
              </button>
              <button type="button" className="rvs-btn" onClick={() => setTab("xplib")}>
                <Icon name="upload" /> 导入旧简历
              </button>
            </div>
          }
        />
      </div>
    );
  }

  if (docError && !docLoading && doc?.id !== activeVersionId) {
    return (
      <div className="rvs-pane">
        <EmptyState icon="warn" title="读取版本失败" hint={docError} />
      </div>
    );
  }

  if (!doc || docLoading || doc.id !== activeVersionId) {
    return (
      <div className="rvs-pane" style={{ padding: 14, gap: 10 }}>
        <div className="rvs-skel" style={{ height: 32 }} />
        <div className="rvs-skel" style={{ flex: 1 }} />
      </div>
    );
  }

  const meta = doc.meta;
  const readOnly = Boolean(meta.readOnly || meta.isSnapshot);
  const showCards = !readOnly && editMode === "cards";
  const jd = meta.jdId ? workspace?.jds.find((j) => j.id === meta.jdId) : undefined;
  const guard = protectedPoolRisk(jd, meta, workspace?.versions.filter((v) => !v.readOnly && !v.isSnapshot).length ?? 0);
  const errorCount = report?.diagnostics.filter((d) => d.severity === "error").length ?? 0;

  return (
    <div className="rvs-pane">
      {/* Responsive flat editor toolbar (single 40px row when wide; wraps cleanly into 2 balanced rows when narrow) */}
      <div className={cx("rvs-subbar rvs-editor-bar", configOpen && "has-popover")} data-reversume-editor-bar="">
        <div className="rvs-bar-group">
          {!readOnly && <Segmented<EditMode>
            size="sm"
            value={editMode}
            onChange={setEditMode}
            options={[
              {
                value: "cards",
                label: (
                  <>
                    <Icon name="cards" size={12} /> 卡片快编
                  </>
                ),
                title: "按模块和经历卡片编辑，零 Typst 基础可用",
              },
              {
                value: "source",
                label: (
                  <>
                    <Icon name="code" size={12} /> .typ 源码
                    {errorCount > 0 && (
                      <span className="rvs-badge rvs-badge-err" style={{ height: 15, padding: "0 4px" }}>
                        {errorCount}
                      </span>
                    )}
                  </>
                ),
                title: "直接编辑 Typst 源码，查看行号与中文编译诊断",
              },
            ]}
          />}

          {!readOnly && <VisualConfigBar
            config={config}
            open={configOpen}
            onToggle={() => setConfigOpen((v) => !v)}
            onClose={() => setConfigOpen(false)}
            onPatch={patchConfig}
          />}
        </div>

        <div className="rvs-bar-group rvs-bar-end">
          <span
            className={cx("rvs-status", saving || compiling ? "is-busy" : dirty || doc.meta.draftOnly ? "is-dirty" : "is-saved")}
            title={doc.meta.updatedAt ? `上次保存：${formatTime(doc.meta.updatedAt)}` : undefined}
          >
            <span className="rvs-status-dot" />
            <span className="rvs-hide-narrow">{readOnly ? "只读" : saving ? "保存中" : compiling ? "编译中" : dirty || doc.meta.draftOnly ? "草稿" : "已保存"}</span>
          </span>

          {!readOnly && <button
            type="button"
            className="rvs-btn rvs-btn-sm"
            disabled={saving || copying || (!dirty && !doc.meta.draftOnly) || draftConflict}
            title="将当前源码保存为新修订（Ctrl/Cmd+S）"
            onClick={() => void persist({ strict: false })}
          >
            <Icon name="save" size={12} /> 保存
          </button>}

          <button type="button" className="rvs-btn rvs-btn-sm" disabled={saving || copying} onClick={saveAs}>
            <Icon name="branch" size={12} /> {copying ? "另存中…" : readOnly ? "复制到新版本" : "另存为"}
          </button>

          <button
            type="button"
            className="rvs-btn rvs-btn-sm rvs-btn-primary"
            disabled={Boolean(doc.meta.draftOnly) || exporting !== null}
            title="使用 Typst 编译并导出高清 PDF"
            onClick={() => void exportFile("pdf")}
          >
            <Icon name={exporting === "pdf" ? "refresh" : "pdf"} size={12} className={exporting === "pdf" ? "rvs-spin" : undefined} />
            导出 PDF
          </button>

          <button
            type="button"
            className="rvs-btn rvs-btn-sm"
            disabled={Boolean(doc.meta.draftOnly) || exporting !== null}
            title="导出完整 .typ 工程包（源码 + style.typ + 开源字体）"
            onClick={() => void exportFile("bundle")}
          >
            <Icon name={exporting === "bundle" ? "refresh" : "package"} size={12} className={exporting === "bundle" ? "rvs-spin" : undefined} />
            .typ 包
          </button>
        </div>
      </div>

      {draftConflict && (
        <div className="rvs-banner rvs-banner-warn" role="alert">
          <Icon name="warn" size={14} />
          <span>正式修订已更新。可用「另存为」保留当前草稿。</span>
        </div>
      )}

      {guard && (
        <div className="rvs-banner rvs-banner-warn">
          <Icon name="shieldAlert" size={14} />
          <span>{PROTECTED_POOL_WARNING}</span>
        </div>
      )}

      {report && !report.ok && showCards && report.diagnostics.length > 0 && (
        <div className="rvs-banner rvs-banner-err" role="alert">
          <Icon name="warn" size={14} />
          <span style={{ flex: 1, minWidth: 0 }}>
            {report.diagnostics[0].line ? `第 ${report.diagnostics[0].line} 行：` : ""}
            {report.diagnostics[0].hintZh ?? report.diagnostics[0].message}
          </span>
          <button
            type="button"
            className="rvs-btn rvs-btn-sm"
            onClick={() => {
              setEditMode("source");
              const line = report.diagnostics[0].line;
              if (line) setTimeout(() => sourceRef.current?.revealLine(line), 60);
            }}
          >
            定位源码
          </button>
        </div>
      )}

      {/* Full-height independent scrollable editor column */}
      {showCards ? (
        <CardEditor
          code={doc.code}
          onChange={setCode}
          experiences={workspace?.experiences ?? []}
          bullets={workspace?.bullets ?? []}
          commitImmediately={copying}
        />
      ) : (
        <SourceEditor ref={sourceRef} code={doc.code} onChange={setCode} diagnostics={report?.diagnostics ?? []} readOnly={readOnly} />
      )}
    </div>
  );
}
