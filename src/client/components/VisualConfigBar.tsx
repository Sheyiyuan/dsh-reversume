import { useEffect, useRef, type CSSProperties } from "react";
import { VISUAL_DENSITY_PRESETS, type VisualConfig } from "../../shared/schema.js";
import { Icon, cx } from "./ui.js";

const SWATCHES = ["#1e5a85", "#0f766e", "#4176e6", "#b91c1c", "#c2410c", "#334155", "#0f1115"];

interface SliderSpec {
  key: keyof Pick<VisualConfig, "fontSizePt" | "leadingEm" | "listSpacingEm" | "sectionGapEm" | "marginXCm" | "marginYCm">;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const SLIDERS: SliderSpec[] = [
  { key: "fontSizePt", label: "正文字号", min: 9, max: 11.5, step: 0.1, unit: "pt" },
  { key: "leadingEm", label: "正文行距", min: 0.72, max: 1.1, step: 0.01, unit: "em" },
  { key: "listSpacingEm", label: "要点间距", min: 0.7, max: 1.2, step: 0.01, unit: "em" },
  { key: "sectionGapEm", label: "模块间距", min: 0, max: 0.6, step: 0.01, unit: "em" },
  { key: "marginXCm", label: "左右边距", min: 0.4, max: 1.5, step: 0.05, unit: "cm" },
  { key: "marginYCm", label: "上下边距", min: 0.4, max: 1.5, step: 0.05, unit: "cm" },
];

function near(a: number | undefined, b: number | undefined) {
  return a !== undefined && b !== undefined && Math.abs(a - b) < 0.011;
}

function fmt(v: number, step: number) {
  return step >= 0.1 ? v.toFixed(1) : v.toFixed(2);
}

export interface VisualConfigBarProps {
  config: VisualConfig;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onPatch: (patch: Partial<VisualConfig>) => void;
}

/**
 * Compact toolbar button + floating flat popover for `@reversume-config` typography controls.
 * Never steals permanent vertical space from the editor!
 */
export function VisualConfigBar({ config, open, onToggle, onClose, onPatch }: VisualConfigBarProps) {
  const anchorRef = useRef<HTMLDivElement>(null);

  const activePreset = VISUAL_DENSITY_PRESETS.find((p) =>
    Object.entries(p.patch).every(([k, v]) => near(config[k as keyof VisualConfig] as number, v as number)),
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  return (
    <div ref={anchorRef} className="rvs-pop-anchor">
      <button
        type="button"
        className={cx("rvs-btn rvs-btn-sm", open && "rvs-btn-active")}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="版式密度、字号行距、主题色与隐私脱敏（@reversume-config）"
        onClick={onToggle}
        data-reversume-config-btn=""
      >
        <Icon name="sliders" size={13} />
        <span>版式调节</span>
        <span className="rvs-muted rvs-mono rvs-hide-narrow" style={{ fontSize: 10.5 }}>
          {activePreset ? activePreset.label : `${fmt(config.fontSizePt, 0.1)}pt`}
        </span>
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: 2,
            background: config.accentHex,
            border: "1px solid rgba(0,0,0,.15)",
            flex: "none",
          }}
        />
      </button>

      {open && (
        <div className="rvs-popover" role="dialog" aria-label="版式调节" data-reversume-config-popover="">
          <div className="rvs-popover-head">
            <div className="rvs-row">
              <Icon name="sliders" size={13} />
              <b style={{ fontSize: 12.5 }}>版式与密度调节</b>
              <span className="rvs-muted rvs-mono" style={{ fontSize: 10.5 }}>
                @reversume-config
              </span>
            </div>
            <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" aria-label="关闭版式调节" onClick={onClose}>
              <Icon name="close" size={13} />
            </button>
          </div>

          <div className="rvs-presets">
            {VISUAL_DENSITY_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={cx("rvs-preset", activePreset?.id === p.id && "is-active")}
                title={p.description}
                onClick={() => onPatch(p.patch)}
              >
                <b>{p.label}</b>
                <small>
                  {p.patch.fontSizePt}pt · 行距 {p.patch.leadingEm}
                </small>
              </button>
            ))}
          </div>

          <div className="rvs-sliders">
            {SLIDERS.map((s) => {
              const value = config[s.key];
              const pct = ((Math.min(Math.max(value, s.min), s.max) - s.min) / (s.max - s.min)) * 100;
              return (
                <label key={s.key} className="rvs-slider">
                  <span className="rvs-slider-head">
                    {s.label}
                    <b>
                      {fmt(value, s.step)}
                      {s.unit}
                    </b>
                  </span>
                  <input
                    type="range"
                    className="rvs-range"
                    min={s.min}
                    max={s.max}
                    step={s.step}
                    value={value}
                    style={{ "--p": `${pct}%` } as CSSProperties}
                    onChange={(e) => onPatch({ [s.key]: Number(e.currentTarget.value) } as Partial<VisualConfig>)}
                  />
                </label>
              );
            })}
          </div>

          <div className="rvs-divider" style={{ margin: "2px 0" }} />

          <div className="rvs-row" style={{ justifyContent: "space-between", flexWrap: "wrap", rowGap: 8 }}>
            <div className="rvs-row">
              <span className="rvs-muted" style={{ fontSize: 11 }}>主题色</span>
              <div className="rvs-swatches">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={cx("rvs-swatch", config.accentHex.toLowerCase() === c && "is-active")}
                    style={{ background: c }}
                    aria-label={`主题色 ${c}`}
                    onClick={() => onPatch({ accentHex: c })}
                  />
                ))}
                <span
                  className={cx("rvs-swatch rvs-swatch-custom", !SWATCHES.includes(config.accentHex.toLowerCase()) && "is-active")}
                  title="自定义颜色"
                >
                  <input type="color" value={config.accentHex} onChange={(e) => onPatch({ accentHex: e.currentTarget.value })} />
                </span>
              </div>
            </div>
          </div>

          <div className="rvs-row" style={{ justifyContent: "space-between" }}>
            <label className={cx("rvs-toggle", config.redactMode && "is-on")} title="将姓名、电话、邮箱等个人信息打码，方便公开分享复盘">
              <input type="checkbox" hidden checked={config.redactMode} onChange={(e) => onPatch({ redactMode: e.currentTarget.checked })} />
              <span className="rvs-toggle-track" />
              <Icon name="shield" size={12} /> 一键脱敏预览
            </label>
            <label className={cx("rvs-toggle", config.showPageNumber && "is-on")}>
              <input type="checkbox" hidden checked={config.showPageNumber} onChange={(e) => onPatch({ showPageNumber: e.currentTarget.checked })} />
              <span className="rvs-toggle-track" />
              显示页码
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
