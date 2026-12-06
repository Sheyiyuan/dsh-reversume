import { useMemo, useState } from "react";
import { UI_PLACEHOLDERS } from "../../shared/placeholders.js";
import { getSectionLabel, type BulletRecord, type ExperienceRecord } from "../../shared/schema.js";
import { Icon, TypstInline, cx } from "./ui.js";

export interface XpPickerProps {
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  /** Text hints from the target card (institution / role) used to float the matching experience to the top. */
  hint?: string[];
  mode: "insert" | "replace";
  onPick: (bullet: BulletRecord) => void;
  onClose: () => void;
}

/** Slide-in drawer listing STAR bullets from the experience library for one-click insert/replace. */
export function XpPicker({ experiences, bullets, hint, mode, onPick, onClose }: XpPickerProps) {
  const [query, setQuery] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [tag, setTag] = useState<string | undefined>();

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bullets) for (const t of b.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [bullets]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hints = (hint ?? []).map((h) => h.trim().toLowerCase()).filter((h) => h.length >= 2);
    const score = (e: ExperienceRecord) => {
      const hay = `${e.title} ${e.role} ${e.subtitle ?? ""}`.toLowerCase();
      return hints.reduce((s, h) => s + (hay.includes(h) || h.includes(e.title.toLowerCase()) ? 1 : 0), 0);
    };
    const byExp = new Map<string, BulletRecord[]>();
    for (const b of bullets) {
      if (verifiedOnly && !b.verified) continue;
      if (tag && !(b.tags ?? []).includes(tag)) continue;
      if (q) {
        const hay = `${b.typstSpec} ${b.topic ?? ""} ${(b.tags ?? []).join(" ")} ${b.star?.a ?? ""} ${b.star?.r ?? ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const arr = byExp.get(b.expId) ?? [];
      arr.push(b);
      byExp.set(b.expId, arr);
    }
    const expById = new Map(experiences.map((e) => [e.id, e]));
    const list = [...byExp.entries()].map(([expId, items]) => ({
      exp: expById.get(expId),
      expId,
      items: items.sort((a, b) => Number(b.verified) - Number(a.verified)),
    }));
    return list.sort((a, b) => (b.exp ? score(b.exp) : -1) - (a.exp ? score(a.exp) : -1));
  }, [bullets, experiences, query, verifiedOnly, tag, hint]);

  const total = groups.reduce((s, g) => s + g.items.length, 0);

  return (
    <>
      <div className="rvs-drawer-backdrop" onClick={onClose} />
      <aside className="rvs-drawer" aria-label="从经历库选择要点">
        <div className="rvs-drawer-head">
          <div className="rvs-row">
            <Icon name="library" />
            <b style={{ fontSize: 13 }}>{mode === "replace" ? "从经历库替换要点" : "从经历库插入要点"}</b>
            <span className="rvs-badge">{total}</span>
            <div className="rvs-spacer" />
            <button type="button" className="rvs-icon-btn" aria-label="关闭" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <div className="rvs-row">
            <div className="rvs-search">
              <Icon name="search" size={12} />
              <input
                className="rvs-input"
                autoFocus
                placeholder={UI_PLACEHOLDERS.xpPicker.search}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
            </div>
            <label className="rvs-check" style={{ fontSize: 11.5, whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.currentTarget.checked)} />
              仅已核实
            </label>
          </div>
          {tags.length > 0 && (
            <div className="rvs-row-wrap">
              {tags.map(([t, n]) => (
                <button
                  key={t}
                  type="button"
                  className={cx("rvs-chip", tag === t && "is-active")}
                  style={{ height: 20, fontSize: 10.5, padding: "0 7px" }}
                  onClick={() => setTag(tag === t ? undefined : t)}
                >
                  #{t} <span className="rvs-chip-count">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="rvs-scroll" style={{ flex: 1, paddingBottom: 16 }}>
          {groups.length === 0 && (
            <div className="rvs-empty">
              <div className="rvs-empty-icon">
                <Icon name="library" size={20} />
              </div>
              <div className="rvs-empty-title">没有匹配的要点</div>
              <div className="rvs-empty-hint">去「双档经历库」导入旧简历或新增 STAR 要点，或在对话中让审讯官帮你深挖。</div>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.expId}>
              <div className="rvs-pick-group">
                <span className="rvs-ellipsis">{g.exp?.title ?? "（未归属经历）"}</span>
                {g.exp?.role && <span className="rvs-muted" style={{ fontWeight: 400 }}>· {g.exp.role}</span>}
                {g.exp && <span className="rvs-badge" style={{ marginLeft: "auto" }}>{getSectionLabel(g.exp.section)}</span>}
              </div>
              {g.items.map((b) => (
                <div
                  key={b.id}
                  className="rvs-pick"
                  role="button"
                  tabIndex={0}
                  onClick={() => onPick(b)}
                  onKeyDown={(e) => e.key === "Enter" && onPick(b)}
                >
                  <div className="rvs-pick-text">
                    <TypstInline text={b.typstSpec} />
                  </div>
                  <div className="rvs-pick-meta">
                    {b.verified ? (
                      <span className="rvs-badge rvs-badge-ok">
                        <Icon name="check" size={10} /> 已核实
                      </span>
                    ) : (
                      <span className="rvs-badge rvs-badge-warn">待审讯</span>
                    )}
                    {b.topic && <span className="rvs-badge rvs-badge-brand">{b.topic}</span>}
                    {(b.tags ?? []).slice(0, 4).map((t) => (
                      <span key={t} className="rvs-badge">#{t}</span>
                    ))}
                    <span className="rvs-muted rvs-mono" style={{ fontSize: 10, marginLeft: "auto" }}>
                      {b.typstSpec.length} 字
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
