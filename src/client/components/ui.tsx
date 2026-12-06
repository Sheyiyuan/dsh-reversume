import { useEffect, useRef, type ReactNode } from "react";
import { UI_PLACEHOLDERS } from "../../shared/placeholders.js";
import type { CompileTelemetry, JDRecord, VersionMeta } from "../../shared/schema.js";
import { Icon, ReversumeArtwork, type IconName } from "./icons.js";

export { Icon, ReversumeArtwork, type IconName };

/* ---------------------------------------------------------------- helpers */

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function makeId(prefix: string): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `${prefix}-${stamp}-${Math.random().toString(36).slice(2, 7)}`;
}

/** `v0.2` -> `v0.3`; anything unparseable gets a `-b` suffix. */
export function bumpVersionTag(tag: string | undefined): string {
  const m = /^v?(\d+)\.(\d+)$/i.exec((tag ?? "").trim());
  if (!m) return tag ? `${tag}-b` : "v0.1";
  return `v${m[1]}.${Number(m[2]) + 1}`;
}

export function versionNumber(tag: string | undefined): number {
  const m = /^v?(\d+)\.(\d+)/i.exec((tag ?? "").trim());
  return m ? Number(m[1]) + Number(m[2]) / 100 : 0;
}

export function formatTime(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = Date.now();
  const diff = (now - d.getTime()) / 1000;
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export type HealthTone = "ok" | "warn" | "err" | "idle";

export interface PageHealth {
  tone: HealthTone;
  label: string;
  detail: string;
  pulse: boolean;
}

/**
 * The one-page iron rule as a flat status badge (strictly zero emoji characters):
 * green when one full page (>= 70%), amber when sparse, red on overflow or compile failure.
 */
export function pageHealth(t: Pick<CompileTelemetry, "ok" | "pageCount" | "fillRatio" | "overflowPt"> | undefined): PageHealth {
  if (!t) return { tone: "idle", label: "未编译", detail: "等待首次编译…", pulse: false };
  if (!t.ok) {
    return { tone: "err", label: "编译错误", detail: "Typst 编译失败：按行号与中文修复提示修正后会自动重编译。", pulse: true };
  }
  const pct = Math.round(Math.min(t.fillRatio, 1) * 100);
  if (t.pageCount > 1) {
    const over = Math.max(1, Math.round(t.overflowPt));
    return {
      tone: "err",
      label: `溢出 ${t.pageCount} 页 (+${over}pt)`,
      detail: `违反一页铁律：多出约 ${over}pt。请删减次要要点，或打开「版式调节」使用「紧凑一页」预设收拢回 1 页。`,
      pulse: true,
    };
  }
  if (t.fillRatio >= 0.7) {
    return { tone: "ok", label: `1 页 · 填充 ${pct}%`, detail: "单页饱满度处于黄金区间，可放心导出。", pulse: false };
  }
  return {
    tone: "warn",
    label: `1 页 · 偏空 ${pct}%`,
    detail: "页面下方留白偏多：建议补充量化 STAR 要点，或切换「舒展」排版预设。",
    pulse: false,
  };
}

/** Blog guardrail: protected-pool (dream company) JD paired with an early resume. */
export function protectedPoolRisk(jd: JDRecord | undefined, version: VersionMeta | undefined, totalVersions: number): boolean {
  if (!jd || jd.pool !== "protected") return false;
  const early = !version || /^v?0\.[01](\b|$)/i.test(version.versionTag ?? "") || versionNumber(version.versionTag) < 0.03;
  return early || totalVersions < 3;
}

export const PROTECTED_POOL_WARNING =
  "保护池预警：当前简历尚处早期版本，建议先在练兵池中小公司打磨至 V0.3 再投递心仪大厂";

/** Render Typst inline markup (`*bold*`, `#tech[...]`, `\@`) as clean React nodes for previews. */
export function TypstInline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const clean = text.replace(/\\([@#$*_])/g, "$1");
  const re = /\*([^*\n]+)\*|#(?:tech|res|note)\[([^\]]*)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(clean))) {
    if (m.index > last) out.push(clean.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={key++}>{m[1]}</strong>);
    else out.push(<em key={key++}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < clean.length) out.push(clean.slice(last));
  return <>{out}</>;
}

/** Run `effect` after `deps` have been stable for `delay` ms. */
export function useDebouncedEffect(effect: () => void | (() => void), deps: unknown[], delay: number) {
  const saved = useRef(effect);
  saved.current = effect;
  useEffect(() => {
    let cleanup: void | (() => void);
    const timer = setTimeout(() => {
      cleanup = saved.current();
    }, delay);
    return () => {
      clearTimeout(timer);
      if (typeof cleanup === "function") cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, delay]);
}

/* ------------------------------------------------------------- primitives */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <div className={cx("rvs-seg", size === "sm" && "rvs-seg-sm")} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          title={o.title}
          className={cx("rvs-seg-btn", o.value === value && "is-active")}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="rvs-modal-backdrop rvs-portal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx("rvs-modal", wide && "rvs-modal-wide")} role="dialog" aria-modal="true">
        <div className="rvs-modal-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rvs-modal-title">{title}</div>
            {subtitle && <div className="rvs-modal-sub">{subtitle}</div>}
          </div>
          <button type="button" className="rvs-icon-btn" aria-label="关闭" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="rvs-modal-body">{children}</div>
        {footer && <div className="rvs-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon: IconName; title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rvs-empty">
      <div className="rvs-empty-icon">
        <Icon name={icon} size={18} />
      </div>
      <div className="rvs-empty-title">{title}</div>
      {hint && <div className="rvs-empty-hint">{hint}</div>}
      {action}
    </div>
  );
}

export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  return (
    <input
      className="rvs-input"
      defaultValue={value.join("，")}
      key={value.join("|")}
      placeholder={placeholder ?? UI_PLACEHOLDERS.common.tagInput}
      onBlur={(e) => {
        const next = e.currentTarget.value
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (next.join("|") !== value.join("|")) onChange(next);
      }}
    />
  );
}
