import { forwardRef, useImperativeHandle, useMemo, useRef, type KeyboardEvent } from "react";
import type { TypstDiagnostic } from "../../shared/schema.js";
import { Icon, cx } from "./ui.js";

const LINE_PX = 19;

export interface SourceEditorHandle {
  revealLine(line: number): void;
}

export interface SourceEditorProps {
  code: string;
  onChange: (next: string) => void;
  diagnostics: TypstDiagnostic[];
  readOnly?: boolean;
}

/** Monospace `.typ` editor with line gutter, error-line markers, and clickable Chinese fix diagnostics. */
export const SourceEditor = forwardRef<SourceEditorHandle, SourceEditorProps>(function SourceEditor(
  { code, onChange, diagnostics, readOnly },
  ref,
) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const lineCount = useMemo(() => code.split("\n").length, [code]);

  const marks = useMemo(() => {
    const map = new Map<number, "err" | "warn">();
    for (const d of diagnostics) {
      if (!d.line) continue;
      if (d.severity === "error") map.set(d.line, "err");
      else if (!map.has(d.line)) map.set(d.line, "warn");
    }
    return map;
  }, [diagnostics]);

  const revealLine = (line: number) => {
    const ta = taRef.current;
    if (!ta) return;
    const lines = code.split("\n");
    const target = Math.min(Math.max(1, line), lines.length);
    let start = 0;
    for (let i = 0; i < target - 1; i++) start += lines[i].length + 1;
    const end = start + (lines[target - 1]?.length ?? 0);
    ta.focus();
    ta.setSelectionRange(start, end);
    ta.scrollTop = Math.max(0, (target - 4) * LINE_PX);
  };

  useImperativeHandle(ref, () => ({ revealLine }));

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || e.key !== "Tab" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const ta = e.currentTarget;
    const { selectionStart: s, selectionEnd: en, value } = ta;
    if (e.shiftKey) {
      const lineStart = value.lastIndexOf("\n", s - 1) + 1;
      if (value.slice(lineStart, lineStart + 2) === "  ") {
        onChange(value.slice(0, lineStart) + value.slice(lineStart + 2));
        requestAnimationFrame(() => ta.setSelectionRange(Math.max(lineStart, s - 2), Math.max(lineStart, en - 2)));
      }
      return;
    }
    onChange(value.slice(0, s) + "  " + value.slice(en));
    requestAnimationFrame(() => ta.setSelectionRange(s + 2, s + 2));
  };

  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.length - errors;

  return (
    <div className="rvs-src" data-reversume-source-editor="">
      <div className="rvs-src-wrap">
        <div ref={gutterRef} className="rvs-gutter" aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => {
            const mark = marks.get(i + 1);
            return (
              <div key={i} className={cx(mark === "err" && "is-err", mark === "warn" && "is-warn")}>
                {i + 1}
              </div>
            );
          })}
        </div>
        <textarea
          ref={taRef}
          className="rvs-code"
          value={code}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="Typst 源码"
          onChange={(e) => onChange(e.currentTarget.value)}
          onKeyDown={onKeyDown}
          onScroll={(e) => {
            if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
      {diagnostics.length > 0 && (
        <div className="rvs-diags rvs-scroll" data-reversume-diagnostics="">
          <div className="rvs-diags-head">
            <Icon name="warn" size={12} />
            <span>编译诊断</span>
            {errors > 0 && <span className="rvs-badge rvs-badge-err">{errors} 错误</span>}
            {warnings > 0 && <span className="rvs-badge rvs-badge-warn">{warnings} 警告</span>}
            <span className="rvs-muted" style={{ fontWeight: 400, marginLeft: "auto" }}>
              点击条目跳转行号
            </span>
          </div>
          {diagnostics.map((d, i) => (
            <div
              key={i}
              className={cx("rvs-diag", d.severity === "warning" && "is-warning")}
              role="button"
              tabIndex={0}
              onClick={() => d.line && revealLine(d.line)}
              onKeyDown={(e) => e.key === "Enter" && d.line && revealLine(d.line)}
            >
              <span className="rvs-diag-loc">
                {d.line ? `L${d.line}${d.column ? `:${d.column}` : ""}` : d.severity === "error" ? "ERR" : "WARN"}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="rvs-diag-msg">{d.message}</div>
                {d.hintZh && (
                  <div className="rvs-diag-hint">
                    <b>
                      <Icon name="lightbulb" size={11} /> 修复建议
                    </b>
                    <span>{d.hintZh}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
