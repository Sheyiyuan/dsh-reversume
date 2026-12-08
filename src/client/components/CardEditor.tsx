import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import {
  EDITOR_SNIPPET_TEMPLATES,
  UI_PLACEHOLDERS,
} from "../../shared/placeholders.js";
import type { BulletRecord, ExperienceRecord } from "../../shared/schema.js";
import {
  buildCventryCode,
  buildHeadingCode,
  parseCventryBlock,
  parseTypstBlocks,
  replaceTypstBlock,
  type CventryFields,
  type TypstBlock,
} from "../../shared/typst-blocks.js";
import { FaHeadingIcon } from "./icons.js";
import { Icon, cx } from "./ui.js";
import { XpPicker } from "./XpPicker.js";

const NEW_ENTRY = EDITOR_SNIPPET_TEMPLATES.newEntry;
const NEW_SECTION = EDITOR_SNIPPET_TEMPLATES.newSection;
type PendingEdit = { current: (() => void) | undefined };
const PendingCardEdits = createContext<Set<PendingEdit> | null>(null);

function blankFields(): CventryFields {
  return { tl: "", tm: "", tr: "", bl: "", bm: "", br: "", bullets: [], extraLines: [] };
}

function visualLength(text: string): number {
  const plain = text.replace(/\\([@#$*_])/g, "$1").replace(/[*_]/g, "").replace(/#\w+\[([^\]]*)\]/g, "$1");
  let n = 0;
  for (const ch of plain) n += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.5;
  return Math.round(n);
}

export interface CardEditorProps {
  code: string;
  onChange: (next: string) => void;
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  commitImmediately?: boolean;
}

interface PickerTarget {
  blockIndex: number;
  bulletIndex?: number;
  hint: string[];
}

/** Flat card editor: Typst sections and `#cventry` blocks rendered as crisp hairline forms. */
export function CardEditor({ code, onChange, experiences, bullets, commitImmediately }: CardEditorProps) {
  const blocks = useMemo(() => parseTypstBlocks(code), [code]);
  const codeRef = useRef(code);
  codeRef.current = code;
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [pendingEdits] = useState(() => new Set<PendingEdit>());

  useLayoutEffect(() => {
    const flushPending = () => pendingEdits.forEach((edit) => edit.current?.());
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushPending();
    };
    // Commit card inputs before the workspace checks whether the draft needs backing up.
    document.addEventListener("visibilitychange", flushWhenHidden, true);
    window.addEventListener("beforeunload", flushPending, true);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden, true);
      window.removeEventListener("beforeunload", flushPending, true);
      flushPending();
    };
  }, [pendingEdits]);

  const changeCode = (next: string) => {
    if (next === codeRef.current) return;
    // A card action can flush a pending field and edit the source before the next render.
    codeRef.current = next;
    onChange(next);
  };

  const replace = (index: number, raw: string) => {
    const latest = codeRef.current;
    let next: string;
    try {
      next = replaceTypstBlock(latest, index, raw);
    } catch {
      return;
    }
    changeCode(next);
  };

  const insertAfter = (index: number, snippet: string) => {
    const latest = codeRef.current;
    const b = parseTypstBlocks(latest)[index];
    const at = b ? b.end : latest.length;
    changeCode(`${latest.slice(0, at)}\n\n${snippet}${latest.slice(at)}`);
  };

  const duplicate = (index: number) => {
    const block = parseTypstBlocks(codeRef.current)[index];
    if (block?.kind === "cventry") insertAfter(index, block.raw);
  };

  const remove = (index: number) => {
    const latest = codeRef.current;
    const b = parseTypstBlocks(latest)[index];
    if (!b) return;
    const head = latest.slice(0, b.start).replace(/\s*$/, "");
    const tail = latest.slice(b.end).replace(/^\s*/, "");
    changeCode(tail ? `${head}\n\n${tail}` : `${head}\n`);
  };

  const swap = (i: number, j: number) => {
    const latest = codeRef.current;
    const list = parseTypstBlocks(latest);
    const [a, b] = i < j ? [list[i], list[j]] : [list[j], list[i]];
    if (a?.kind !== "cventry" || b?.kind !== "cventry" || a.sectionTitle !== b.sectionTitle) return;
    changeCode(latest.slice(0, a.start) + b.raw + latest.slice(a.end, b.start) + a.raw + latest.slice(b.end));
  };

  const neighbour = (index: number, dir: -1 | 1): number | undefined => {
    const j = index + dir;
    const b = blocks[j];
    if (!b || b.kind !== "cventry") return undefined;
    return b.sectionTitle === blocks[index].sectionTitle ? j : undefined;
  };

  const lastIndexOfSection = (headingIndex: number): number => {
    let j = headingIndex;
    while (j + 1 < blocks.length && blocks[j + 1].kind !== "heading") j++;
    return j;
  };

  const applyPick = (bullet: BulletRecord) => {
    if (!picker) return;
    const latest = codeRef.current;
    const b = parseTypstBlocks(latest)[picker.blockIndex];
    const fields = b ? parseCventryBlock(b.raw) : undefined;
    if (!b || !fields) return setPicker(null);
    const text = bullet.typstSpec.trim().replace(/^-\s+/, "");
    const list = [...fields.bullets];
    if (picker.bulletIndex !== undefined && picker.bulletIndex < list.length) list[picker.bulletIndex] = text;
    else list.push(text);
    changeCode(replaceTypstBlock(latest, picker.blockIndex, buildCventryCode({ ...fields, bullets: list })));
    setPicker(null);
  };

  if (blocks.length === 0) {
    return (
      <div className="rvs-cards">
        <div className="rvs-empty">
          <div className="rvs-empty-icon">
            <Icon name="cards" size={18} />
          </div>
          <div className="rvs-empty-title">还没有可视化卡片</div>
          <div className="rvs-empty-hint">
            文档中未识别到 <code>== 模块</code> 或 <code>#cventry</code>，可切到源码模式编辑，或点击下方新增。
          </div>
          <button
            type="button"
            className="rvs-btn"
            onClick={() => changeCode(`${codeRef.current.replace(/\s*$/, "")}\n\n${NEW_SECTION}\n\n${NEW_ENTRY}\n`)}
          >
            <Icon name="plus" /> 新建模块与经历
          </button>
        </div>
      </div>
    );
  }

  return (
    <PendingCardEdits.Provider value={pendingEdits}>
      <div className="rvs-cards rvs-scroll">
        {blocks.map((block) => {
          if (block.kind === "heading") {
            return (
              <HeadingRow
                key={`h-${block.index}`}
                block={block}
                onCommit={(raw) => replace(block.index, raw)}
                commitImmediately={commitImmediately}
                onAddEntry={() => insertAfter(lastIndexOfSection(block.index), NEW_ENTRY)}
                onRemove={() => remove(block.index)}
              />
            );
          }
          if (block.kind === "cventry") {
            const up = neighbour(block.index, -1);
            const down = neighbour(block.index, 1);
            return (
              <CventryCard
                key={`c-${block.index}`}
                block={block}
                onCommit={(raw) => replace(block.index, raw)}
                commitImmediately={commitImmediately}
                onRemove={() => remove(block.index)}
                onDuplicate={() => duplicate(block.index)}
                onMoveUp={up === undefined ? undefined : () => swap(block.index, up)}
                onMoveDown={down === undefined ? undefined : () => swap(block.index, down)}
                onPick={(bulletIndex, hint) => setPicker({ blockIndex: block.index, bulletIndex, hint })}
                libraryCount={bullets.length}
              />
            );
          }
          return (
            <RawCard
              key={`r-${block.index}`}
              block={block}
              onCommit={(raw) => replace(block.index, raw)}
              commitImmediately={commitImmediately}
              onRemove={block.kind === "header" ? undefined : () => remove(block.index)}
            />
          );
        })}
        <div className="rvs-add-row">
          <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => insertAfter(blocks.length - 1, NEW_ENTRY)}>
            <Icon name="plus" size={12} /> 经历卡片
          </button>
          <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => insertAfter(blocks.length - 1, NEW_SECTION)}>
            <Icon name="plus" size={12} /> 模块标题
          </button>
        </div>
      </div>
      {picker && (
        <XpPicker
          experiences={experiences}
          bullets={bullets}
          hint={picker.hint}
          mode={picker.bulletIndex === undefined ? "insert" : "replace"}
          onPick={applyPick}
          onClose={() => setPicker(null)}
        />
      )}
    </PendingCardEdits.Provider>
  );
}

/* --------------------------------------------------------------- pieces */

function useDraft<T>(source: T, serialize: (v: T) => string, onCommit: (raw: string) => void, delay = 240) {
  const pendingEdits = useContext(PendingCardEdits);
  const [draft, setDraft] = useState(source);
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<T | null>(null);
  const pendingEdit = useRef<() => void>();
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const sourceKey = serialize(source);

  useEffect(() => {
    if (!editing.current) setDraft(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    pendingEdits?.delete(pendingEdit);
  }, [pendingEdits]);

  const flush = () => {
    clearTimeout(timer.current);
    pendingEdits?.delete(pendingEdit);
    if (pending.current !== null) {
      const raw = serialize(pending.current);
      pending.current = null;
      commitRef.current(raw);
    }
  };
  pendingEdit.current = flush;

  const update = (next: T) => {
    editing.current = true;
    setDraft(next);
    pending.current = next;
    if (delay === 0) {
      flush();
      return;
    }
    clearTimeout(timer.current);
    pendingEdits?.add(pendingEdit);
    timer.current = setTimeout(flush, delay);
  };

  const finish = () => {
    flush();
    editing.current = false;
  };

  const onBlurCapture = (e: FocusEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    finish();
    setDraft(source);
  };

  const onFocusCapture = () => {
    editing.current = true;
  };

  const onKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") flush();
  };

  return { draft, update, flush, finish, onBlurCapture, onFocusCapture, onKeyDownCapture };
}

function HeadingRow({
  block,
  onCommit,
  commitImmediately,
  onAddEntry,
  onRemove,
}: {
  block: TypstBlock;
  onCommit: (raw: string) => void;
  commitImmediately?: boolean;
  onAddEntry: () => void;
  onRemove: () => void;
}) {
  const title = block.headingTitle ?? "";
  const icon = block.headingIcon;
  const { draft, update, onBlurCapture, onFocusCapture, onKeyDownCapture } = useDraft(
    title,
    (t) => t,
    (t) => onCommit(buildHeadingCode(t || "模块", icon)),
    commitImmediately ? 0 : 500,
  );
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="rvs-sec" onBlurCapture={onBlurCapture} onFocusCapture={onFocusCapture} onKeyDownCapture={onKeyDownCapture}>
      <span className="rvs-sec-icon" title={icon ? `#fa[#${icon}]` : "模块标题"}>
        <FaHeadingIcon icon={icon} size={13} />
      </span>
      <input
        className="rvs-sec-input"
        value={draft}
        aria-label="模块标题"
        placeholder={UI_PLACEHOLDERS.cardEditor.sectionHeading}
        onChange={(e) => update(e.currentTarget.value)}
      />
      <span className="rvs-card-lines">L{block.startLine}</span>
      <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-ghost" onClick={onAddEntry} title="在此模块末尾新增经历卡片">
        <Icon name="plus" size={12} /> 经历
      </button>
      <button
        type="button"
        className={cx("rvs-icon-btn rvs-icon-btn-sm is-danger")}
        title={confirm ? "再次点击确认删除模块标题" : "删除模块标题（不删除其下卡片）"}
        style={confirm ? { color: "var(--rvs-err)" } : undefined}
        onClick={() => (confirm ? onRemove() : setConfirm(true))}
        onMouseLeave={() => setConfirm(false)}
      >
        <Icon name="trash" size={12} />
      </button>
    </div>
  );
}

function CventryCard({
  block,
  onCommit,
  commitImmediately,
  onRemove,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onPick,
  libraryCount,
}: {
  block: TypstBlock;
  onCommit: (raw: string) => void;
  commitImmediately?: boolean;
  onRemove: () => void;
  onDuplicate: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onPick: (bulletIndex: number | undefined, hint: string[]) => void;
  libraryCount: number;
}) {
  const source = block.cventry ?? blankFields();
  const { draft, update, flush, finish, onBlurCapture, onFocusCapture, onKeyDownCapture } = useDraft<CventryFields>(
    source,
    (f) => buildCventryCode(f),
    onCommit,
    commitImmediately ? 0 : undefined,
  );
  const [raw, setRaw] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const set = (patch: Partial<CventryFields>) => update({ ...draft, ...patch });
  const setBullet = (i: number, text: string) => {
    const list = [...draft.bullets];
    list[i] = text.replace(/\n+/g, " ");
    set({ bullets: list });
  };
  const moveBullet = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= draft.bullets.length) return;
    const list = [...draft.bullets];
    [list[i], list[j]] = [list[j], list[i]];
    set({ bullets: list });
  };
  const hint = [draft.tl, draft.tm, draft.bl].filter(Boolean);

  if (raw) {
    return (
      <RawCard
        block={block}
        label="经历卡片 · 源码"
        onCommit={onCommit}
        commitImmediately={commitImmediately}
        onRemove={onRemove}
        onEditForm={() => setRaw(false)}
      />
    );
  }

  return (
    <div className="rvs-card" onBlurCapture={onBlurCapture} onFocusCapture={onFocusCapture} onKeyDownCapture={onKeyDownCapture}>
      <div className="rvs-card-head">
        <span className="rvs-card-kind">经历条目</span>
        <span className="rvs-card-lines">
          L{block.startLine}–{block.endLine}
        </span>
        <div className="rvs-card-actions">
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="上移" disabled={!onMoveUp} onClick={() => { finish(); onMoveUp?.(); }}>
            <Icon name="up" size={12} />
          </button>
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="下移" disabled={!onMoveDown} onClick={() => { finish(); onMoveDown?.(); }}>
            <Icon name="down" size={12} />
          </button>
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="复制一份" onClick={() => { flush(); onDuplicate(); }}>
            <Icon name="copy" size={12} />
          </button>
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="以源码编辑此卡片" onClick={() => { finish(); setRaw(true); }}>
            <Icon name="code" size={12} />
          </button>
          <button
            type="button"
            className="rvs-icon-btn rvs-icon-btn-sm is-danger"
            title={confirm ? "再次点击确认删除" : "删除此经历"}
            style={confirm ? { color: "var(--rvs-err)", background: "var(--rvs-err-soft)" } : undefined}
            onClick={() => (confirm ? onRemove() : setConfirm(true))}
            onMouseLeave={() => setConfirm(false)}
          >
            <Icon name="trash" size={12} />
          </button>
        </div>
      </div>
      <div className="rvs-card-body">
        <div className="rvs-entry-top">
          <input
            className="rvs-ghost-input is-title"
            value={draft.tl}
            placeholder={UI_PLACEHOLDERS.cardEditor.entryTl}
            aria-label="左上：机构或项目"
            onChange={(e) => set({ tl: e.currentTarget.value })}
          />
          <input
            className="rvs-ghost-input"
            value={draft.tm}
            placeholder={UI_PLACEHOLDERS.cardEditor.entryTm}
            aria-label="中上：角色"
            onChange={(e) => set({ tm: e.currentTarget.value })}
          />
          <input
            className="rvs-ghost-input is-right"
            value={draft.tr}
            placeholder={UI_PLACEHOLDERS.cardEditor.entryTr}
            aria-label="右上：时间地点"
            onChange={(e) => set({ tr: e.currentTarget.value })}
          />
        </div>
        {draft.bl || draft.bm || draft.br ? (
          <div className="rvs-entry-bottom">
            <input className="rvs-ghost-input" value={draft.bl} placeholder={UI_PLACEHOLDERS.cardEditor.entryBl} onChange={(e) => set({ bl: e.currentTarget.value })} />
            <input className="rvs-ghost-input" value={draft.bm} placeholder={UI_PLACEHOLDERS.cardEditor.entryBm} onChange={(e) => set({ bm: e.currentTarget.value })} />
            <input className="rvs-ghost-input is-right" value={draft.br} placeholder={UI_PLACEHOLDERS.cardEditor.entryBr} onChange={(e) => set({ br: e.currentTarget.value })} />
          </div>
        ) : null}
        <div className="rvs-bullets">
          {draft.bullets.map((b, i) => {
            const len = visualLength(b);
            return (
              <div key={i} className="rvs-bullet">
                <span className="rvs-bullet-dot" aria-hidden="true" />
                <textarea
                  className="rvs-bullet-text"
                  rows={1}
                  value={b}
                  placeholder={UI_PLACEHOLDERS.cardEditor.bullet}
                  aria-label={`要点 ${i + 1}`}
                  onChange={(e) => setBullet(i, e.currentTarget.value)}
                  ref={(el) => {
                    if (el && !CSS.supports?.("field-sizing", "content")) {
                      el.style.height = "auto";
                      el.style.height = `${el.scrollHeight}px`;
                    }
                  }}
                />
                <span className={cx("rvs-bullet-meta", len > 110 && "is-long")} title="约等于中文字数；超过 ~110 字通常会占 3 行">
                  {len}
                </span>
                <div className="rvs-bullet-ops">
                  <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="从经历库替换" disabled={libraryCount === 0} onClick={() => { flush(); onPick(i, hint); }}>
                    <Icon name="library" size={12} />
                  </button>
                  <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="上移" disabled={i === 0} onClick={() => moveBullet(i, -1)}>
                    <Icon name="up" size={12} />
                  </button>
                  <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="下移" disabled={i === draft.bullets.length - 1} onClick={() => moveBullet(i, 1)}>
                    <Icon name="down" size={12} />
                  </button>
                  <button
                    type="button"
                    className="rvs-icon-btn rvs-icon-btn-sm is-danger"
                    title="删除要点"
                    onClick={() => set({ bullets: draft.bullets.filter((_, k) => k !== i) })}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="rvs-entry-foot">
          <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-ghost" onClick={() => set({ bullets: [...draft.bullets, EDITOR_SNIPPET_TEMPLATES.newBullet] })}>
            <Icon name="plus" size={12} /> 要点
          </button>
          <button
            type="button"
            className="rvs-btn rvs-btn-sm rvs-btn-ghost"
            disabled={libraryCount === 0}
            title={libraryCount === 0 ? "经历库为空" : "从双档经历库挑选 STAR 要点插入"}
            onClick={() => { flush(); onPick(undefined, hint); }}
          >
            <Icon name="library" size={12} /> 从经历库插入
          </button>
          {!(draft.bl || draft.bm || draft.br) && (
            <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-ghost" onClick={() => set({ bl: " " })}>
              <Icon name="plus" size={12} /> 副标题行
            </button>
          )}
          {draft.extraLines.length > 0 && (
            <span className="rvs-muted" style={{ fontSize: 10.5, alignSelf: "center" }} title={draft.extraLines.join("\n")}>
              + {draft.extraLines.length} 行附加内容
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function RawCard({
  block,
  label,
  onCommit,
  commitImmediately,
  onRemove,
  onEditForm,
}: {
  block: TypstBlock;
  label?: string;
  onCommit: (raw: string) => void;
  commitImmediately?: boolean;
  onRemove?: () => void;
  onEditForm?: () => void;
}) {
  const { draft, update, finish, onBlurCapture, onFocusCapture, onKeyDownCapture } = useDraft(
    block.raw, (s) => s, onCommit, commitImmediately ? 0 : 400,
  );
  const [open, setOpen] = useState(block.kind !== "header");
  const [confirm, setConfirm] = useState(false);
  const kindLabel = label ?? (block.kind === "header" ? "页眉 · 个人信息与排版前导" : "自定义 Typst 块");
  const rows = Math.min(12, Math.max(3, draft.split("\n").length));
  return (
    <div className={cx("rvs-card", block.kind === "header" && "rvs-card-header")} onBlurCapture={onBlurCapture} onFocusCapture={onFocusCapture} onKeyDownCapture={onKeyDownCapture}>
      <div className={cx("rvs-card-head", !open && "is-collapsed")}>
        <span className="rvs-card-kind">{kindLabel}</span>
        <span className="rvs-card-lines">
          L{block.startLine}–{block.endLine}
        </span>
        <div className="rvs-card-actions">
          {onEditForm && (
            <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-ghost" onClick={() => { finish(); onEditForm(); }}>
              <Icon name="cards" size={12} /> 表单
            </button>
          )}
          <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title={open ? "收起" : "展开"} onClick={() => setOpen(!open)}>
            <Icon name="chevron" size={12} className={open ? undefined : "rvs-rot"} />
          </button>
          {onRemove && (
            <button
              type="button"
              className="rvs-icon-btn rvs-icon-btn-sm is-danger"
              title={confirm ? "再次点击确认删除" : "删除此块"}
              style={confirm ? { color: "var(--rvs-err)" } : undefined}
              onClick={() => (confirm ? onRemove() : setConfirm(true))}
              onMouseLeave={() => setConfirm(false)}
            >
              <Icon name="trash" size={12} />
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="rvs-card-body">
          <textarea
            className="rvs-raw"
            rows={rows}
            value={draft}
            spellCheck={false}
            aria-label={kindLabel}
            onChange={(e) => update(e.currentTarget.value)}
          />
        </div>
      )}
    </div>
  );
}
