import { useEffect, useMemo, useRef, useState } from "react";
import type { CompileReport, VersionMeta } from "../../shared/schema.js";
import { Icon, cx, pageHealth } from "./ui.js";

/** A4 dimensions in CSS px at 96dpi (595.28pt × 841.89pt). */
const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.5;
const ZOOM_STEPS = [0.65, 0.75, 0.85, 1, 1.15, 1.25, 1.5];

export type ZoomMode = "fit-width" | "fit-page" | number;

function toBlobUrl(svg: string): string {
  let text = svg.trim();
  if (!/xmlns=/.test(text.slice(0, 400))) text = text.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/xmlns:xlink=/.test(text.slice(0, 600)) && text.includes("xlink:")) {
    text = text.replace(/<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }
  return URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
}

export interface PreviewCanvasProps {
  svgs: string[];
  /** Showing the last successful render because the current source does not compile. */
  stale: boolean;
  compiling: boolean;
  report: CompileReport | undefined;
  versionMeta?: VersionMeta;
  emptyHint?: string;
}

/**
 * Full-height live A4 paper canvas with Fit-Width / Fit-Page / 75%–150% zoom controls,
 * page-count & fill-ratio status pill in header, and crisp vector overflow indicator.
 */
export function PreviewCanvas({ svgs, stale, compiling, report, versionMeta, emptyHint }: PreviewCanvasProps) {
  const [zoom, setZoom] = useState<ZoomMode>("fit-width");
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 720, h: 800 });
  const canvasRef = useRef<HTMLDivElement>(null);

  const urls = useMemo(() => svgs.map(toBlobUrl), [svgs]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setBox({ w: rect.width, h: rect.height });
    }
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setBox({ w: r.width, h: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const availW = Math.max(240, box.w - 24);
  const availH = Math.max(240, box.h - 28);

  const paperWidth = useMemo(() => {
    if (zoom === "fit-width") {
      return Math.min(availW, A4_WIDTH_PX * 1.15);
    }
    if (zoom === "fit-page") {
      const byH = (availH / A4_HEIGHT_PX) * A4_WIDTH_PX;
      return Math.min(availW, byH);
    }
    return A4_WIDTH_PX * zoom;
  }, [zoom, availW, availH]);

  const effective = paperWidth / A4_WIDTH_PX;

  const step = (dir: 1 | -1) => {
    const cur = effective;
    const next = dir > 0 ? ZOOM_STEPS.find((z) => z > cur + 0.02) : [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.02);
    if (next) setZoom(next);
  };

  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: globalThis.WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      stepRef.current(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const pageCount = report?.pageCount ?? 0;
  const fillRatio = report?.fillRatio ?? 0;
  const overflowPt = report?.overflowPt ?? 0;
  const over = Math.max(1, Math.round(overflowPt));
  const health = pageHealth(report);
  const fillPct = Math.round(Math.min(fillRatio, 1) * 100);

  return (
    <>
      <div className="rvs-pv-bar" data-reversume-preview-bar="">
        <div className="rvs-bar-group">
          <Icon name="eye" size={14} />
          <span className="rvs-pv-title" style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>A4 实时预览</span>
          {versionMeta && (
            <span className="rvs-muted rvs-mono" style={{ fontSize: 11 }}>
              {versionMeta.versionTag}
            </span>
          )}

          {/* Page-count & fill-ratio status pill right in preview header */}
          {report && (
            <span className={cx("rvs-health", `rvs-health-${health.tone}`)} title={health.detail}>
              <span className="rvs-health-dot" />
              {health.label}
              {report.ok && report.pageCount === 1 && (
                <span className="rvs-fillbar" aria-hidden="true">
                  <i style={{ width: `${fillPct}%` }} />
                </span>
              )}
            </span>
          )}
        </div>

        <div className="rvs-bar-group rvs-bar-end">
          <button
            type="button"
            className={cx("rvs-btn rvs-btn-sm", zoom === "fit-page" ? "rvs-btn-active" : "rvs-btn-ghost")}
            title="适应整页高度（完整展示整张 A4）"
            onClick={() => setZoom("fit-page")}
          >
            整页
          </button>
          <button
            type="button"
            className={cx("rvs-btn rvs-btn-sm", zoom === "fit-width" ? "rvs-btn-active" : "rvs-btn-ghost")}
            title="适应预览栏宽度（放大阅读文字细节）"
            onClick={() => setZoom("fit-width")}
          >
            适宽
          </button>

          <div className="rvs-vdiv" />

          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="缩小" aria-label="缩小" onClick={() => step(-1)}>
            <Icon name="zoomOut" size={13} />
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-sm rvs-btn-ghost rvs-pv-zoom"
            title="点击恢复 100% 实际尺寸"
            onClick={() => setZoom(1)}
          >
            {Math.round(effective * 100)}%
          </button>
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="放大" aria-label="放大" onClick={() => step(1)}>
            <Icon name="zoomIn" size={13} />
          </button>
        </div>
      </div>

      <div
        ref={canvasRef}
        className="rvs-pv-canvas rvs-scroll"
        style={{ alignItems: paperWidth > availW + 2 ? "flex-start" : "center" }}
        data-reversume-canvas=""
      >
        {stale && (
          <div className="rvs-pv-pill is-stale">
            <Icon name="warn" size={13} /> 编译未通过 · 当前展示上次成功成稿
          </div>
        )}
        {compiling && !stale && (
          <div className="rvs-pv-pill is-busy">
            <Icon name="refresh" size={12} className="rvs-spin" /> Typst 正在编译…
          </div>
        )}

        {urls.length === 0 ? (
          <div className="rvs-empty" style={{ margin: "auto" }}>
            <div className="rvs-empty-icon">
              <Icon name="pdf" size={18} />
            </div>
            <div className="rvs-empty-title">{compiling ? "正在编译简历页面…" : "暂无预览页面"}</div>
            <div className="rvs-empty-hint">{emptyHint ?? "在左侧编辑内容后，Typst 将自动编译并在此处渲染整张 A4 简历"}</div>
          </div>
        ) : (
          urls.map((url, i) => (
            <div key={i} style={{ display: "contents" }}>
              {i === 1 && (
                <div className="rvs-break" style={{ width: paperWidth }}>
                  <Icon name="scissors" size={12} />
                  <span>一页铁律分界线 · 第 2 页起溢出 +{over}pt</span>
                </div>
              )}
              <div className={cx("rvs-paper", i > 0 && "is-overflow")} style={{ width: paperWidth }} data-reversume-paper={i + 1}>
                <img src={url} alt={`简历第 ${i + 1} 页`} draggable={false} />
                {i === 0 && pageCount === 1 && !stale && fillRatio > 0.05 && fillRatio < 0.995 && (
                  <div
                    title={`内容底线：版面填充 ${fillPct}%`}
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: `${fillRatio * 100}%`,
                      borderTop: "1px dashed rgba(65, 118, 230, 0.45)",
                      pointerEvents: "none",
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        right: 6,
                        top: 3,
                        fontSize: 9.5,
                        fontFamily: "var(--rvs-mono)",
                        color: "#4176e6",
                        background: "rgba(255,255,255,0.92)",
                        padding: "0 4px",
                        borderRadius: 3,
                        border: "1px solid rgba(65, 118, 230, 0.22)",
                      }}
                    >
                      填充线 {fillPct}%
                    </span>
                  </div>
                )}
                <span className="rvs-pagenum">
                  {i + 1} / {urls.length}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
