import { DEFAULT_VISUAL_CONFIG, type VisualConfig } from "./schema.js";

export const REVERSUME_CONFIG_START = "// === @reversume-config ===";
export const REVERSUME_CONFIG_END = "// === @reversume-config-end ===";

export interface CventryFields {
  tl: string;
  tm: string;
  tr: string;
  bl: string;
  bm: string;
  br: string;
  bullets: string[];
  extraLines: string[];
}

export type TypstBlockKind = "header" | "heading" | "cventry" | "custom";

export interface TypstBlock {
  index: number;
  kind: TypstBlockKind;
  start: number;
  end: number;
  startLine: number;
  endLine: number;
  raw: string;
  sectionTitle?: string;
  headingIcon?: string;
  headingTitle?: string;
  cventry?: CventryFields;
}

function roundNum(value: number, digits = 2): string {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/0+$/, "").replace(/\.$/, "");
}

export function formatVisualConfigBlock(cfg: VisualConfig): string {
  const merged: VisualConfig = { ...DEFAULT_VISUAL_CONFIG, ...cfg };
  const hex = /^#[0-9a-fA-F]{6}$/.test(merged.accentHex)
    ? merged.accentHex.toLowerCase()
    : DEFAULT_VISUAL_CONFIG.accentHex;

  return [
    REVERSUME_CONFIG_START,
    "#let cfg = (",
    `  font-size: ${roundNum(merged.fontSizePt, 2)}pt,`,
    `  leading: ${roundNum(merged.leadingEm, 2)}em,`,
    `  list-spacing: ${roundNum(merged.listSpacingEm, 2)}em,`,
    `  section-gap: ${roundNum(merged.sectionGapEm, 2)}em,`,
    `  margin-x: ${roundNum(merged.marginXCm, 2)}cm,`,
    `  margin-y: ${roundNum(merged.marginYCm, 2)}cm,`,
    `  accent-color: rgb("${hex}"),`,
    `  redact-mode: ${merged.redactMode ? "true" : "false"},`,
    `  show-page-number: ${merged.showPageNumber ? "true" : "false"},`,
    ")",
    "#show: style.with(..cfg)",
    REVERSUME_CONFIG_END,
  ].join("\n");
}

function extractConfigRegion(typstCode: string): { start: number; end: number; content: string } | null {
  const startIdx = typstCode.indexOf(REVERSUME_CONFIG_START);
  if (startIdx === -1) return null;
  const endMarkerIdx = typstCode.indexOf(REVERSUME_CONFIG_END, startIdx);
  if (endMarkerIdx === -1) return null;
  const endIdx = endMarkerIdx + REVERSUME_CONFIG_END.length;
  return {
    start: startIdx,
    end: endIdx,
    content: typstCode.slice(startIdx, endIdx),
  };
}

function parseNumberSetting(source: string, keyPattern: string, unit: string, fallback: number): number {
  const re = new RegExp(`(?:^|[,(\\s])${keyPattern}\\s*:\\s*([0-9]+(?:\\.[0-9]+)?)\\s*${unit}`, "m");
  const m = re.exec(source);
  if (!m) return fallback;
  const val = Number.parseFloat(m[1]);
  return Number.isFinite(val) ? val : fallback;
}

function parseBooleanSetting(source: string, keyPattern: string, fallback: boolean): boolean {
  const re = new RegExp(`(?:^|[,(\\s])${keyPattern}\\s*:\\s*(true|false)\\b`, "m");
  const m = re.exec(source);
  if (!m) return fallback;
  return m[1] === "true";
}

export function parseVisualConfig(typstCode: string): VisualConfig {
  const region = extractConfigRegion(typstCode);
  const target = region ? region.content : typstCode;

  const hexMatch = /accent[-_]color\s*:\s*rgb\(\s*"(#[0-9a-fA-F]{6})"\s*\)/m.exec(target);

  return {
    fontSizePt: parseNumberSetting(target, "font[-_]size", "pt", DEFAULT_VISUAL_CONFIG.fontSizePt),
    leadingEm: parseNumberSetting(target, "leading", "em", DEFAULT_VISUAL_CONFIG.leadingEm),
    listSpacingEm: parseNumberSetting(target, "list[-_]spacing", "em", DEFAULT_VISUAL_CONFIG.listSpacingEm),
    sectionGapEm: parseNumberSetting(target, "section[-_]gap", "em", DEFAULT_VISUAL_CONFIG.sectionGapEm),
    marginXCm: parseNumberSetting(target, "margin[-_]x", "cm", DEFAULT_VISUAL_CONFIG.marginXCm),
    marginYCm: parseNumberSetting(target, "margin[-_]y", "cm", DEFAULT_VISUAL_CONFIG.marginYCm),
    accentHex: hexMatch ? hexMatch[1].toLowerCase() : DEFAULT_VISUAL_CONFIG.accentHex,
    redactMode: parseBooleanSetting(target, "redact[-_]mode", DEFAULT_VISUAL_CONFIG.redactMode),
    showPageNumber: parseBooleanSetting(target, "show[-_]page[-_]number", DEFAULT_VISUAL_CONFIG.showPageNumber),
  };
}

export function updateVisualConfig(typstCode: string, partialCfg: Partial<VisualConfig>): string {
  const current = parseVisualConfig(typstCode);
  const next: VisualConfig = { ...current, ...partialCfg };
  const formatted = formatVisualConfigBlock(next);

  const region = extractConfigRegion(typstCode);
  if (region) {
    return typstCode.slice(0, region.start) + formatted + typstCode.slice(region.end);
  }

  // Upgrade legacy `#show: ... style(...)` or `#show: style.with(...)` if anchors were omitted
  const showStyleRe = /^#show:\s*(?:body\s*=>\s*style\([^)]*\)|style\.with\([^)]*\))\s*$/m;
  const showMatch = showStyleRe.exec(typstCode);
  if (showMatch && typeof showMatch.index === "number") {
    return (
      typstCode.slice(0, showMatch.index) +
      formatted +
      typstCode.slice(showMatch.index + showMatch[0].length)
    );
  }

  // Otherwise insert right after `#import ...style.typ...`
  const importRe = /^#import\s+"[^"]*style\.typ"\s*:\s*\*[^\n]*$/m;
  const importMatch = importRe.exec(typstCode);
  if (importMatch && typeof importMatch.index === "number") {
    const insertPos = importMatch.index + importMatch[0].length;
    return typstCode.slice(0, insertPos) + "\n\n" + formatted + typstCode.slice(insertPos);
  }

  return formatted + "\n\n" + typstCode;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, hi + 1);
}

/**
 * Scan balanced delimiter (`(...)` or `[...]`), respecting nested delimiters,
 * string literals `"..."`, line comments `//`, and escapes `\x`.
 */
function scanBalanced(text: string, openIdx: number, openChar: "(" | "[", closeChar: ")" | "]"): number {
  let depth = 0;
  let inString = false;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i + 2);
      if (nl === -1) return -1;
      i = nl;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const endComment = text.indexOf("*/", i + 2);
      if (endComment === -1) return -1;
      i = endComment + 1;
      continue;
    }
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function unwrapTypstArgValue(rawVal: string): string {
  const trimmed = rawVal.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  if (trimmed === "none" || trimmed === '""') {
    return "";
  }
  return trimmed;
}

export function parseCventryBlock(rawBlock: string): CventryFields | undefined {
  const m = /^\s*#cventry\s*\(/.exec(rawBlock);
  if (!m) return undefined;
  const openParenIdx = rawBlock.indexOf("(", m.index);
  if (openParenIdx === -1) return undefined;
  const closeParenIdx = scanBalanced(rawBlock, openParenIdx, "(", ")");
  if (closeParenIdx === -1) return undefined;

  const argsInner = rawBlock.slice(openParenIdx + 1, closeParenIdx);
  const fields: CventryFields = {
    tl: "",
    tm: "",
    tr: "",
    bl: "",
    bm: "",
    br: "",
    bullets: [],
    extraLines: [],
  };

  // Split top-level comma-separated named args and optional positional content arg
  const parts: string[] = [];
  let segStart = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let inString = false;
  for (let i = 0; i < argsInner.length; i++) {
    const ch = argsInner[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === "/" && argsInner[i + 1] === "/") {
      const nl = argsInner.indexOf("\n", i + 2);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth++;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      parts.push(argsInner.slice(segStart, i));
      segStart = i + 1;
    }
  }
  parts.push(argsInner.slice(segStart));

  let bodyInner = "";
  for (const part of parts) {
    const cleaned = part.replace(/^\s*\/\/[^\n]*$/gm, "").trim();
    if (!cleaned) continue;
    const kvMatch = /^(tl|tm|tr|bl|bm|br)\s*:\s*([\s\S]+)$/.exec(cleaned);
    if (kvMatch) {
      const key = kvMatch[1] as "tl" | "tm" | "tr" | "bl" | "bm" | "br";
      fields[key] = unwrapTypstArgValue(kvMatch[2]);
    } else if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
      bodyInner = cleaned.slice(1, -1);
    }
  }

  // Check trailing `[...]` content block after `)`
  let afterParen = closeParenIdx + 1;
  while (afterParen < rawBlock.length && /\s/.test(rawBlock[afterParen])) {
    afterParen++;
  }
  if (rawBlock[afterParen] === "[") {
    const closeBracketIdx = scanBalanced(rawBlock, afterParen, "[", "]");
    if (closeBracketIdx !== -1) {
      bodyInner = rawBlock.slice(afterParen + 1, closeBracketIdx);
    }
  }

  const lines = bodyInner.split(/\r?\n/);
  let currentBullet: string | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("//")) {
      fields.extraLines.push(trimmed);
      continue;
    }
    const bulletMatch = /^-\s+([\s\S]*)$/.exec(trimmed);
    if (bulletMatch) {
      if (currentBullet !== null) fields.bullets.push(currentBullet);
      currentBullet = bulletMatch[1].trim();
    } else if (currentBullet !== null) {
      currentBullet += " " + trimmed;
    } else {
      fields.extraLines.push(trimmed);
    }
  }
  if (currentBullet !== null) {
    fields.bullets.push(currentBullet);
  }

  return fields;
}

export function buildCventryCode(fields: CventryFields): string {
  const argLines: string[] = [];
  const keys: Array<"tl" | "tm" | "tr" | "bl" | "bm" | "br"> = ["tl", "tm", "tr", "bl", "bm", "br"];
  for (const key of keys) {
    const val = (fields[key] ?? "").trim();
    if (val || key === "tl" || key === "tm" || key === "tr") {
      argLines.push(`  ${key}: [${val}],`);
    }
  }

  const contentLines: string[] = [];
  for (const b of fields.bullets) {
    const clean = b.trim().replace(/^-\s+/, "");
    if (clean) contentLines.push(`  - ${clean}`);
  }
  for (const extra of fields.extraLines ?? []) {
    const clean = extra.trim();
    if (clean) contentLines.push(`  ${clean}`);
  }

  const bodyBlock = contentLines.length > 0 ? `[\n${contentLines.join("\n")}\n]` : "[]";
  return `#cventry(\n${argLines.join("\n")}\n)${bodyBlock}`;
}

export function buildHeadingCode(title: string, faIcon?: string): string {
  const cleanTitle = title.trim();
  if (faIcon && faIcon.trim()) {
    return `== #fa[#${faIcon.trim().replace(/^#/, "")}] ${cleanTitle}`;
  }
  return `== ${cleanTitle}`;
}

function parseHeadingLine(rawLine: string): { icon?: string; title: string } {
  const stripped = rawLine.replace(/^==\s*/, "").trim();
  const iconMatch = /^#fa\[\s*#?([a-zA-Z0-9._-]+)\s*\]\s*([\s\S]*)$/.exec(stripped);
  if (iconMatch) {
    return {
      icon: iconMatch[1],
      title: iconMatch[2].trim(),
    };
  }
  return { title: stripped };
}

/**
 * Slices a `.typ` document into exact character-span blocks (`header`, `== Heading`,
 * `#cventry(...)[...]`, and `custom` blocks) for visual card editing while keeping
 * `typstCode.slice(block.start, block.end) === block.raw` invariant 100% intact.
 */
export function parseTypstBlocks(typstCode: string): TypstBlock[] {
  const lineStarts = buildLineStarts(typstCode);
  const configRegion = extractConfigRegion(typstCode);

  let cursor = 0;
  if (configRegion) {
    cursor = configRegion.end;
  } else {
    const showRe = /^#show:[^\n]*$/m;
    const m = showRe.exec(typstCode);
    if (m && typeof m.index === "number") {
      cursor = m.index + m[0].length;
    }
  }

  // Skip blank lines right after config
  while (cursor < typstCode.length && (typstCode[cursor] === "\n" || typstCode[cursor] === "\r")) {
    cursor++;
  }

  const rawBlocks: Array<Omit<TypstBlock, "index">> = [];
  let currentSectionTitle: string | undefined;

  const pushTrimmedSpan = (
    kind: TypstBlockKind,
    spanStart: number,
    spanEnd: number,
    extra?: Partial<TypstBlock>,
  ) => {
    let s = spanStart;
    let e = spanEnd;
    while (s < e && /\s/.test(typstCode[s])) s++;
    while (e > s && /\s/.test(typstCode[e - 1])) e--;
    if (s >= e) return;
    const raw = typstCode.slice(s, e);
    // Ignore pure comment-only gaps unless it's a cventry/heading
    if (kind === "custom" && raw.split(/\r?\n/).every((l) => !l.trim() || l.trim().startsWith("//"))) {
      return;
    }
    rawBlocks.push({
      kind,
      start: s,
      end: e,
      startLine: offsetToLine(lineStarts, s),
      endLine: offsetToLine(lineStarts, Math.max(s, e - 1)),
      raw,
      sectionTitle: currentSectionTitle,
      ...extra,
    });
  };

  // Find first `== ` level-2 heading after cursor
  const headingOrEntryRe = /(?:^==(?!=)\s*[^\n]*)|(?:^#cventry\s*\()/gm;
  headingOrEntryRe.lastIndex = cursor;

  let firstMatch = headingOrEntryRe.exec(typstCode);
  if (!firstMatch) {
    pushTrimmedSpan("header", cursor, typstCode.length);
    return rawBlocks.map((b, index) => ({ ...b, index }));
  }

  if (firstMatch.index > cursor) {
    pushTrimmedSpan("header", cursor, firstMatch.index);
  }

  let pos = firstMatch.index;
  while (pos < typstCode.length) {
    headingOrEntryRe.lastIndex = pos;
    const match = headingOrEntryRe.exec(typstCode);
    if (!match) {
      pushTrimmedSpan("custom", pos, typstCode.length);
      break;
    }

    if (match.index > pos) {
      pushTrimmedSpan("custom", pos, match.index);
    }

    const matchText = match[0];
    if (matchText.startsWith("==")) {
      const lineEnd = typstCode.indexOf("\n", match.index);
      const endPos = lineEnd === -1 ? typstCode.length : lineEnd;
      const rawLine = typstCode.slice(match.index, endPos).replace(/\r$/, "");
      const parsed = parseHeadingLine(rawLine);
      currentSectionTitle = parsed.title;
      pushTrimmedSpan("heading", match.index, match.index + rawLine.length, {
        sectionTitle: parsed.title,
        headingTitle: parsed.title,
        headingIcon: parsed.icon,
      });
      pos = lineEnd === -1 ? typstCode.length : lineEnd + 1;
    } else {
      // `#cventry(`
      const openParen = typstCode.indexOf("(", match.index);
      const closeParen = openParen !== -1 ? scanBalanced(typstCode, openParen, "(", ")") : -1;
      if (closeParen === -1) {
        pushTrimmedSpan("custom", match.index, typstCode.length);
        break;
      }
      let blockEnd = closeParen + 1;
      let lookahead = blockEnd;
      while (lookahead < typstCode.length && (typstCode[lookahead] === " " || typstCode[lookahead] === "\t" || typstCode[lookahead] === "\r" || typstCode[lookahead] === "\n")) {
        // Only consume newline if immediately followed by `[`
        if (typstCode[lookahead] === "\n") {
          let nextNonWs = lookahead + 1;
          while (nextNonWs < typstCode.length && (typstCode[nextNonWs] === " " || typstCode[nextNonWs] === "\t")) {
            nextNonWs++;
          }
          if (typstCode[nextNonWs] === "[") {
            lookahead = nextNonWs;
          }
          break;
        }
        lookahead++;
      }
      if (typstCode[lookahead] === "[") {
        const closeBracket = scanBalanced(typstCode, lookahead, "[", "]");
        if (closeBracket !== -1) {
          blockEnd = closeBracket + 1;
        }
      }
      const cventryRaw = typstCode.slice(match.index, blockEnd);
      const cventry = parseCventryBlock(cventryRaw);
      pushTrimmedSpan("cventry", match.index, blockEnd, {
        cventry,
      });
      pos = blockEnd;
    }
  }

  return rawBlocks.map((b, index) => ({ ...b, index }));
}

export function replaceTypstBlock(typstCode: string, blockIndex: number, newContent: string): string {
  const blocks = parseTypstBlocks(typstCode);
  const target = blocks[blockIndex];
  if (!target) {
    throw new RangeError(`Block index ${blockIndex} is out of range (0..${blocks.length - 1})`);
  }
  return typstCode.slice(0, target.start) + newContent + typstCode.slice(target.end);
}
