import fs from "node:fs";
import path from "node:path";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import {
  RESUME_SECTIONS,
  getSectionLabel,
  normalizeResumeSection,
  type BulletRecord,
  type ExperienceRecord,
  type ResumeProfile,
  type ResumeSectionId,
  type StarBreakdown,
  type XpRecord,
} from "../shared/schema.js";
import { formatVisualConfigBlock } from "../shared/typst-blocks.js";
import { DEFAULT_VISUAL_CONFIG } from "../shared/schema.js";
import type {
  DocumentImporterContract,
  ImportApplyResult,
  ImportIssue,
  ImportMode,
  ImportPreviewResult,
  ImportSelection,
  WorkspaceStoreContract,
} from "../shared/api-types.js";

function stableShortHash(seed: string): string {
  return createHash("sha1").update(seed).digest("hex").slice(0, 8);
}

function cleanPuaAndWhitespace(str: string): string {
  return str
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function fuseCjkLineBreaks(a: string, b: string): string {
  const left = a.trimEnd();
  const right = b.trimStart();
  if (!left) return right;
  if (!right) return left;
  const lastChar = left[left.length - 1];
  const firstChar = right[0];
  const isCjkOrPunct = (c: string) => /[\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]/.test(c);
  if (isCjkOrPunct(lastChar) || isCjkOrPunct(firstChar)) {
    return `${left}${right}`;
  }
  return `${left} ${right}`;
}

async function extractStructuredPdfText(data: Uint8Array): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const pageTexts: string[] = [];

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const tc = await page.getTextContent();

      interface PositionedItem {
        str: string;
        x: number;
        y: number;
        w: number;
      }

      const items: PositionedItem[] = [];
      for (const rawItem of tc.items as any[]) {
        if (!rawItem || typeof rawItem.str !== "string") continue;
        const cleaned = rawItem.str.replace(/[\uE000-\uF8FF]/g, "");
        if (!cleaned.trim()) continue;
        const x = Number(rawItem.transform?.[4] ?? 0);
        const y = Number(rawItem.transform?.[5] ?? 0);
        const w = Number(rawItem.width ?? cleaned.length * 6);
        items.push({ str: cleaned, x, y, w });
      }

      // Group items into horizontal lines (within 3.5pt Y tolerance), sorted top-to-bottom
      const rows: Array<{ y: number; cells: PositionedItem[] }> = [];
      for (const item of items) {
        const existingRow = rows.find((r) => Math.abs(r.y - item.y) <= 3.5);
        if (existingRow) {
          existingRow.cells.push(item);
        } else {
          rows.push({ y: item.y, cells: [item] });
        }
      }

      rows.sort((a, b) => b.y - a.y);
      const leftEdge = items.reduce((left, item) => Math.min(left, item.x), Infinity);

      const pageLines: string[] = [];
      for (const row of rows) {
        row.cells.sort((a, b) => a.x - b.x);
        let line = "";
        let prevEnd = -1;
        for (const cell of row.cells) {
          const text = cell.str.trim();
          if (!text) continue;
          if (prevEnd < 0) {
            line = text;
          } else {
            const gap = cell.x - prevEnd;
            if (gap > 22) {
              // Wide horizontal separation (e.g. `h(1fr)` between tl / tm / tr in cventry)
              line += `\t${text}`;
            } else if (gap > 3.5) {
              line = fuseCjkLineBreaks(line + " ", text);
            } else {
              line = fuseCjkLineBreaks(line, text);
            }
          }
          prevEnd = cell.x + Math.max(cell.w, text.length * 4);
        }
        const trimmed = line.replace(/\s+\t\s+/g, "\t").trim();
        if (trimmed) {
          // Keep relative indentation so wrapped bullets can be distinguished from new paragraphs.
          const indent = Math.max(0, Math.min(40, Math.round((row.cells[0].x - leftEdge) / 2)));
          pageLines.push(`${" ".repeat(indent)}${trimmed}`);
        }
      }

      pageTexts.push(pageLines.join("\n"));
    }

    const joined = pageTexts.filter(Boolean).join("\n\n").trim();
    if (joined.length > 0) {
      return joined;
    }
  } catch {
    // Fallback to plain extractText below
  }

  const fallback = await extractText(new Uint8Array(data), { mergePages: true });
  return cleanPuaAndWhitespace(fallback.text);
}

const SECTION_HEADER_MAP: Array<{ re: RegExp; id: ResumeSectionId }> = [
  { re: /^(?:#{1,3}\s*|==\s*)?(?:教育背景|教育经历|学历背景|education)\s*$/i, id: "education" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:实习经历|工作经历|工作经验|职业经历|internship|work\s+experience|experience)\s*$/i, id: "internship" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:项目经历|科研经历|科研与项目|课题经历|研究经历|projects?|research)\s*$/i, id: "project" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:学生工作|校园经历|社团经历|组织经历|校内经历|学生工作与竞赛获奖|campus|leadership)\s*$/i, id: "campus" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:获奖情况|荣誉奖项|竞赛获奖|荣誉与奖项|awards?|honors?)\s*$/i, id: "award" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:志愿活动|志愿服务|社会实践|公益活动|volunteer)\s*$/i, id: "volunteer" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:专业技能|个人技能|技能特长|技术栈|技能与证书|skills?)\s*$/i, id: "skill" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:自我评价|个人总结|个人简介|summary|about\s+me)\s*$/i, id: "summary" },
  { re: /^(?:内容与运营|其他经历|附加信息|other)$/i, id: "other" },
];

const HEADING_MARKER_RE = /^(?:==+\s*(?:#fa\[[^\]]*\]\s*)?|#{1,6}\s+)/;

function detectSectionHeader(line: string): ResumeSectionId | null {
  const cleaned = line
    .replace(HEADING_MARKER_RE, "")
    .replace(/^#{1,4}\s*/, "")  // Markdown headings seen without a space in extracted text.
    .replace(/[\uE000-\uF8FF•·|]/g, "")
    .replace(/\t+/g, " ")
    .trim();
  if (!cleaned || cleaned.length > 18) return null;
  for (const item of SECTION_HEADER_MAP) {
    if (item.re.test(cleaned)) return item.id;
  }
  return null;
}

const YEAR = String.raw`(?:19|20)\d{2}`;
const YEAR_MONTH = String.raw`${YEAR}[./年-][ \t]*(?:1[0-2]|0?[1-9])(?!\d)月?`;
const DATE_ENDPOINT = String.raw`(?:${YEAR_MONTH}|${YEAR}(?![\d./年]))`;
const RANGE_SEPARATOR = "[-–—~～至到]";
const OPEN_END = String.raw`(?:至今|现在|present\b|current\b)`;
const DATE_SPAN_RE = new RegExp(
  String.raw`(?<!\d)(?:${DATE_ENDPOINT}[ \t]*(?:${RANGE_SEPARATOR}[ \t]*(?:${DATE_ENDPOINT}|${OPEN_END})|${OPEN_END})|${YEAR_MONTH})`,
  "i",
);
const RANGE_TAIL_RE = new RegExp(String.raw`^${RANGE_SEPARATOR}?[ \t]*(?:${DATE_ENDPOINT}|${OPEN_END})$`, "i");
const RANGE_SEPARATOR_AT_END_RE = new RegExp(String.raw`${RANGE_SEPARATOR}$`);
const RANGE_SEPARATOR_AT_START_RE = new RegExp(String.raw`^${RANGE_SEPARATOR}`);
const MONTH_FRAGMENT_RE = new RegExp(String.raw`(?<!\d)${YEAR}[./年]\s*\d+`);
const COLUMN_SEPARATOR_RE = /\t+| {2,}/;

const BULLET_LINE_RE = /^(?:[•‣▪◦·*-]|\d{1,3}[.)、])\s*(.+)$/;

function findExperienceDate(line: string): { date: string; index: number } | null {
  const columns = line.split(/(\t+| {2,})/);
  let index = 0;
  for (const column of columns) {
    const match = DATE_SPAN_RE.exec(column);
    if (columns.length > 1 && match?.index === 0) {
      const remainder = column.slice(match[0].length).trim();
      if (!remainder || RANGE_SEPARATOR_AT_START_RE.test(remainder)) {
        const span = DATE_SPAN_RE.exec(line.slice(index));
        if (span?.index === 0) return { date: span[0], index };
      }
    }
    index += column.length;
  }
  const match = DATE_SPAN_RE.exec(line);
  return match ? { date: match[0], index: match.index } : null;
}

function escapeTypstInline(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/@/g, "\\@")
    .replace(/\$/g, "\\$")
    .replace(/#/g, "\\#")
    .replace(/</g, "\\<")
    .replace(/>/g, "\\>")
    .replace(/[[\]]/g, "\\$&")
    .replace(/\*\*([^*]+)\*\*/g, "*$1*");
}

function parseBulletToStarAndSpec(rawBullet: string): {
  topic?: string;
  star: StarBreakdown;
  typstSpec: string;
  tags: string[];
  metrics: string[];
} {
  const normalized = rawBullet
    .replace(/\s*：\s*/g, "：")
    .replace(/\s*，\s*/g, "，")
    .replace(/\s*。\s*/g, "。")
    .trim();

  let topic: string | undefined;
  let body = normalized;
  const topicMatch = /^\*?([^：:。，]{2,12})\*?[：:]\s*([\s\S]+)$/.exec(normalized);
  if (topicMatch) {
    topic = topicMatch[1].replace(/\*/g, "").trim();
    body = topicMatch[2].trim();
  }

  const sentences = body
    .split(/(?<=[。；;！!])/)
    .map((s) => s.trim())
    .filter(Boolean);

  const star: StarBreakdown = {
    s: sentences[0] ?? body,
    t: topic ?? "",
    a: sentences.length >= 2 ? sentences.slice(1, Math.max(2, sentences.length - 1)).join("") : body,
    r: sentences.length >= 2 ? sentences[sentences.length - 1] : "",
  };

  // Extract quantifiable metrics (`50%`, `30+`, `100`, etc.)
  const metrics = [
    ...new Set(
      (normalized.match(/\d+(?:\.\d+)?\s*(?:%|倍|万|千|人|份|家|项|种|分|ms|s|\+)/gi) ?? []).map((m) =>
        m.trim(),
      ),
    ),
  ];

  // Extract technical/domain tags
  const knownTechRe =
    /\b(Python|R|SQL|SPSS|Excel|VBA|Pandas|NumPy|SciPy|Statsmodels|Scikit-learn|PyTorch|FastAPI|TypeScript|JavaScript|React|Vue|Node\.js|PostgreSQL|Redis|Git|Linux|Docker|LLM|RAG|Agent|XGBoost|SHAP)\b|(回归分析|多元统计|时间序列|聚类分析|假设检验|需求调研|数据可视化|小程序|SEO|公众号|特征工程|数据分析)/gi;
  const tags = [
    ...new Set(
      [...(normalized.match(knownTechRe) ?? [])].map((t) => t.trim()),
    ),
  ].slice(0, 8);

  const escapedBody = escapeTypstInline(body);
  const typstSpec = topic ? `*${escapeTypstInline(topic)}*：${escapedBody}` : escapedBody;

  return {
    ...(topic !== undefined ? { topic } : {}),
    star,
    typstSpec,
    tags,
    metrics,
  };
}

function extractHeaderProfile(headerLines: string[]): Partial<ResumeProfile> {
  const patch: Partial<ResumeProfile> = {};
  const joined = headerLines.join("\n");

  const emailMatch = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/.exec(joined);
  if (emailMatch) patch.email = emailMatch[1];

  const phoneMatch = /(?:\+?86[-\s]?)?(1[3-9]\d[-\s]?\d{4}[-\s]?\d{4})/.exec(joined);
  if (phoneMatch) patch.phone = phoneMatch[1];

  const githubMatch = /github\.com\/([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)/i.exec(joined);
  if (githubMatch) patch.github = githubMatch[1];

  const polMatch = /政治面貌[：:]\s*([^\s\t|·]+)/.exec(joined);
  if (polMatch) patch.politicalStatus = polMatch[1].trim();

  const homeMatch = /籍贯[：:]\s*([^\s\t|·]+?)(?=政治面貌|求职意向|$)/.exec(joined);
  if (homeMatch) patch.hometown = homeMatch[1].trim();

  for (const line of headerLines) {
    const clean = line
      .replace(/^=\s*/, "")
      .replace(/#redact\([^)]*\)\[([^\]]+)\]/g, "$1")
      .replace(/\t+/g, " ")
      .trim();
    if (
      clean &&
      clean.length >= 2 &&
      clean.length <= 12 &&
      !clean.includes("@") &&
      !/\d{4}/.test(clean) &&
      !clean.includes("：") &&
      !clean.includes(":")
    ) {
      patch.name = clean;
      break;
    }
  }

  return patch;
}

export function parseResumeStructuredText(rawText: string): {
  profilePatch: Partial<ResumeProfile>;
  experiences: ExperienceRecord[];
  bullets: BulletRecord[];
  issues: ImportIssue[];
} {
  // PDF fallback extraction can return several bullets on a single source line.
  const expanded = rawText.split(/\r?\n/).flatMap((source, index) => {
    const cleaned = source.replace(/[\uE000-\uF8FF]/g, "");
    const indent = cleaned.length - cleaned.trimStart().length;
    const parts = cleaned.trim().split(/[ \t]+(?=[•‣▪]\s)/g).filter(Boolean);
    return parts.map((text) => ({ text, indent, lineNo: index + 1 }));
  });

  const now = new Date().toISOString();
  const headerLines: string[] = [];
  const issues: ImportIssue[] = [];
  let currentSection: ResumeSectionId | null = null;

  interface PendingEntry {
    section: ResumeSectionId;
    title: string;
    role: string;
    period: string;
    subtitle?: string;
    rawBullets: string[];
    extraSummaryLines: string[];
    issues?: ImportIssue[];
  }

  const entries: PendingEntry[] = [];
  let activeEntry: PendingEntry | null = null;
  let bulletIndent: number | null = null;

  const flushEntry = () => {
    if (activeEntry && (activeEntry.title || activeEntry.rawBullets.length > 0 || activeEntry.extraSummaryLines.length > 0)) {
      entries.push(activeEntry);
    }
    activeEntry = null;
    bulletIndent = null;
  };

  for (let index = 0; index < expanded.length; index++) {
    const { text, indent, lineNo } = expanded[index];
    let line = text;
    const sec = detectSectionHeader(line);
    if (sec) {
      flushEntry();
      currentSection = sec;
      continue;
    }

    if (currentSection && !DATE_SPAN_RE.test(line) && HEADING_MARKER_RE.test(line)) {
      flushEntry();
      currentSection = "other";
      issues.push({ line: lineNo, message: `未识别的章节标题「${line.replace(HEADING_MARKER_RE, "")}」，后续内容归入其他经历。` });
      continue;
    }

    if (!currentSection) {
      headerLines.push(line);
      continue;
    }

    if (currentSection === "skill" || currentSection === "summary") {
      if (!activeEntry) {
        activeEntry = {
          section: currentSection,
          title: getSectionLabel(currentSection),
          role: "",
          period: "",
          rawBullets: [],
          extraSummaryLines: [],
        };
      }
      const bMatch = BULLET_LINE_RE.exec(line);
      const text = (bMatch ? bMatch[1] : line).replace(/\t+/g, "：").trim();
      if (currentSection === "skill") {
        activeEntry.rawBullets.push(text);
      } else {
        activeEntry.extraSummaryLines.push(text);
      }
      continue;
    }

    // Check if line starts a bullet
    const bulletMatch = BULLET_LINE_RE.exec(line);
    if (bulletMatch) {
      if (!activeEntry) {
        activeEntry = {
          section: currentSection,
          title: getSectionLabel(currentSection),
          role: "",
          period: "",
          rawBullets: [],
          extraSummaryLines: [],
        };
      }
      activeEntry.rawBullets.push(bulletMatch[1].trim());
      bulletIndent = indent;
      continue;
    }

    const next = expanded[index + 1];
    if (
      next?.lineNo === lineNo + 1 && RANGE_TAIL_RE.test(next.text) &&
      (RANGE_SEPARATOR_AT_END_RE.test(line) || RANGE_SEPARATOR_AT_START_RE.test(next.text))
    ) {
      const joined = `${line} ${next.text}`;
      const joinedDate = findExperienceDate(joined);
      if (joinedDate && joinedDate.index < line.length && joinedDate.index + joinedDate.date.length === joined.length) {
        line = joined;
        index++;
      }
    }

    // A date column or a trailing date can start an experience. Dates in prose stay in the description.
    const dateMatch = findExperienceDate(line);
    if (dateMatch) {
      let before = line.slice(0, dateMatch.index).replace(/^#{1,6}\s+/, "");
      let after = line.slice(dateMatch.index + dateMatch.date.length);
      const columnSeparated = COLUMN_SEPARATOR_RE.test(line);
      if (/[（(]\s*$/.test(before) && /^\s*[）)]/.test(after)) {
        before = before.replace(/[（(]\s*$/, "");
        after = after.replace(/^\s*[）)]/, "");
      }
      // Keep an incomplete date range in its original column for review.
      const incompleteRange = columnSeparated && RANGE_SEPARATOR_AT_START_RE.test(after.trimStart()) && !COLUMN_SEPARATOR_RE.test(after.trim());
      const period = incompleteRange ? (dateMatch.date + after).trim() : dateMatch.date;
      if (incompleteRange) after = "";
      const cols = `${before}\t${after}`
        .split(COLUMN_SEPARATOR_RE)
        .map((c) => c.trim())
        .filter(Boolean);
      if (cols[0] && (columnSeparated || (!after.trim() && before.trim()))) {
        flushEntry();
        activeEntry = {
          section: currentSection,
          title: cols[0],
          role: cols[1] ?? "",
          period,
          ...(cols.length >= 3 ? { subtitle: cols.slice(2).join(" · ") } : {}),
          rawBullets: [],
          extraSummaryLines: [],
          ...(incompleteRange ? { issues: [{ line: lineNo, message: "日期区间未能完整识别，请核对原文。" }] } : {}),
        };
        continue;
      }
    }

    // Only an indented continuation belongs to the preceding bullet. Unindented text remains a description.
    if (activeEntry) {
      if (bulletIndent !== null && indent > bulletIndent) {
        const lastIdx = activeEntry.rawBullets.length - 1;
        activeEntry.rawBullets[lastIdx] = fuseCjkLineBreaks(
          activeEntry.rawBullets[lastIdx],
          line.replace(/\t+/g, " "),
        );
        continue;
      } else if (!activeEntry.subtitle && activeEntry.rawBullets.length === 0 && line.length <= 48) {
        activeEntry.subtitle = line.replace(/\t+/g, " · ");
      } else {
        activeEntry.extraSummaryLines.push(line.replace(/\t+/g, " "));
      }
    } else {
      // Standalone line inside a section without explicit date
      const cols = line.split(COLUMN_SEPARATOR_RE).map((c) => c.trim()).filter(Boolean);
      activeEntry = {
        section: currentSection,
        title: cols[0] ?? line.slice(0, 30),
        role: cols[1] ?? "",
        period: "",
        subtitle: cols.length >= 3 ? cols.slice(2).join(" · ") : undefined,
        rawBullets: [],
        extraSummaryLines: [],
      };
    }
    const message = !dateMatch && MONTH_FRAGMENT_RE.test(line)
      ? "未能识别此行的日期，请核对原文。"
      : bulletIndent !== null
        ? "要点后的独立说明已保留在经历摘要中，请核对归属。"
        : undefined;
    if (message) (activeEntry.issues ??= []).push({ line: lineNo, message });
    bulletIndent = null;
  }
  flushEntry();

  const profilePatch = extractHeaderProfile(headerLines);

  const experiences: ExperienceRecord[] = [];
  const bullets: BulletRecord[] = [];
  const experienceOccurrences = new Map<string, number>();

  for (const entry of entries) {
    const baseId = `exp-${entry.section}-${stableShortHash(`${entry.section}:${entry.title}:${entry.period}`)}`;
    const occurrence = (experienceOccurrences.get(baseId) ?? 0) + 1;
    experienceOccurrences.set(baseId, occurrence);
    const expId = occurrence === 1 ? baseId : `${baseId}-${occurrence}`;
    const summaryText = entry.extraSummaryLines.join("；") || entry.subtitle || `${entry.title} ${entry.role}`.trim();
    for (const issue of entry.issues ?? []) issues.push({ ...issue, experienceId: expId });

    const parsedBullets: BulletRecord[] = entry.rawBullets.map((bText, idx) => {
      const parsed = parseBulletToStarAndSpec(bText);
      const bulletId = `bul-${stableShortHash(`${expId}:${idx}:${bText.slice(0, 32)}`)}`;
      return {
        kind: "bullet",
        id: bulletId,
        expId,
        tags: parsed.tags,
        ...(parsed.topic !== undefined ? { topic: parsed.topic } : {}),
        star: parsed.star,
        typstSpec: parsed.typstSpec,
        verified: false,
        metrics: parsed.metrics,
        updatedAt: now,
      };
    });

    experiences.push({
      kind: "experience",
      id: expId,
      section: entry.section,
      title: entry.title,
      role: entry.role,
      period: entry.period,
      ...(entry.subtitle !== undefined ? { subtitle: entry.subtitle } : {}),
      summary: summaryText,
      tags: getBulletTags(parsedBullets),
      updatedAt: now,
    });

    bullets.push(...parsedBullets);
  }

  return {
    profilePatch: { ...profilePatch, ...educationProfile(experiences) },
    experiences,
    bullets,
    issues: issues.sort((a, b) => a.line - b.line),
  };
}

function educationProfile(experiences: ExperienceRecord[]): Partial<ResumeProfile> {
  const entry = experiences.find((item) => item.section === "education");
  if (!entry) return {};
  const profile: Partial<ResumeProfile> = { school: entry.title };
  if (entry.role) {
    const degree = /^([^（(]+)[（(]([^）)]+)[）)]$/.exec(entry.role);
    profile.major = degree ? degree[1].trim() : entry.role;
    if (degree) profile.degree = degree[2].trim();
  }
  const endYear = /((?:20)\d{2})(?:[./年-]\s*\d{1,2}月?)?\s*$/.exec(entry.period);
  if (endYear) profile.graduationYear = endYear[1];
  return profile;
}

function getBulletTags(bullets: BulletRecord[]): string[] {
  return [...new Set(bullets.flatMap((bullet) => bullet.tags))].slice(0, 8);
}

function buildSnapshotTypstFromImported(
  profile: ResumeProfile,
  experiences: ExperienceRecord[],
  bullets: BulletRecord[],
  rawText: string,
): string {
  const bulletsByExp = new Map<string, BulletRecord[]>();
  for (const b of bullets) {
    const arr = bulletsByExp.get(b.expId) ?? [];
    arr.push(b);
    bulletsByExp.set(b.expId, arr);
  }

  const lines: string[] = [
    '#import "style.typ": *',
    "",
    formatVisualConfigBlock(DEFAULT_VISUAL_CONFIG),
    "",
    `= #redact(alter: "${escapeTypstInline(profile.nameAlt || "Candidate")}")[${escapeTypstInline(profile.name || "个人简历")}]`,
    "",
  ];

  const contactParts: string[] = [];
  if (profile.phone) {
    contactParts.push(`#fa[#phone] #redact(mark: true)[${escapeTypstInline(profile.phone)}]`);
  }
  if (profile.email) {
    contactParts.push(`#fa[#envelope] #redact(alter: "candidate@example.com")[${escapeTypstInline(profile.email)}]`);
  }
  if (contactParts.length > 0) {
    lines.push(`#align(center)[${contactParts.join(" #h(1.5em) ")}]`, "");
  }

  if (experiences.length === 0 && rawText.trim()) {
    const quoted = rawText.replace(/["\\\u0000-\u001F]/g, (char) =>
      char <= "\u001F" ? `\\u{${char.charCodeAt(0).toString(16)}}` : `\\${char}`,
    );
    lines.push("== 提取原文（未识别到结构化经历）", "", `#raw("${quoted}", block: true)`, "");
  }

  const sectionOrder: ResumeSectionId[] = [
    "education",
    "internship",
    "project",
    "campus",
    "award",
    "volunteer",
    "skill",
    "summary",
    "other",
  ];

  for (const secId of sectionOrder) {
    const secExps = experiences.filter((e) => normalizeResumeSection(e.section) === secId);
    if (secExps.length === 0) continue;
    const secMeta = RESUME_SECTIONS.find((s) => s.id === secId);
    const heading = secMeta
      ? `== #fa[#${secMeta.faIcon}] ${secMeta.label}`
      : `== ${getSectionLabel(secId)}`;
    lines.push(heading, "");

    for (const exp of secExps) {
      const expBullets = bulletsByExp.get(exp.id) ?? [];
      if (secId === "summary" && expBullets.length === 0) {
        lines.push(escapeTypstInline(exp.summary), "");
        continue;
      }
      lines.push("#cventry(");
      lines.push(`  tl: [${escapeTypstInline(exp.title)}],`);
      lines.push(`  tm: [${escapeTypstInline(exp.role)}],`);
      lines.push(`  tr: [${escapeTypstInline(exp.period)}],`);
      if (exp.subtitle) {
        lines.push(`  bl: [${escapeTypstInline(exp.subtitle)}],`);
      }
      const description = exp.summary && exp.summary !== exp.subtitle && exp.summary !== `${exp.title} ${exp.role}`.trim()
        ? exp.summary
        : "";
      if (description || expBullets.length > 0) {
        lines.push(")[");
        if (description) lines.push(`  ${escapeTypstInline(description)}`, "");
        for (const b of expBullets) {
          lines.push(`  - ${b.typstSpec}`);
        }
        lines.push("]", "");
      } else {
        lines.push(")[]", "");
      }
    }
  }

  return lines.join("\n");
}

function selectImportRecords(preview: ImportPreviewResult, selection: ImportSelection): ImportPreviewResult {
  if (!selection || !Array.isArray(selection.experienceIds) || !Array.isArray(selection.bulletIds)) {
    throw new Error("导入选择必须包含经历和要点 ID 列表。");
  }
  const experienceIds = new Set(selection.experienceIds);
  const bulletIds = new Set(selection.bulletIds);
  const experiences = preview.experiences.filter((exp) => experienceIds.has(exp.id));
  const bullets = preview.bullets.filter((bullet) => experienceIds.has(bullet.expId) && bulletIds.has(bullet.id));
  if (new Set(experiences.map((exp) => exp.id)).size !== experienceIds.size ||
      new Set(bullets.map((bullet) => bullet.id)).size !== bulletIds.size) {
    throw new Error("部分经历或要点已变化，或要点所属的经历未选中。请重新预览后再导入。");
  }

  const { school, major, degree, graduationYear, ...headerProfile } = preview.profilePatch ?? {};
  return {
    ...preview,
    experiences: experiences.map((exp) => ({
      ...exp,
      tags: getBulletTags(bullets.filter((bullet) => bullet.expId === exp.id)),
    })),
    bullets,
    profilePatch: { ...headerProfile, ...educationProfile(experiences) },
  };
}

export function extractJDKeywords(content: string): string[] {
  const text = String(content ?? "");
  if (!text.trim()) return [];

  const techMatches =
    text.match(
      /\b(Python|R|SQL|Hive|Spark|Flink|Hadoop|Tableau|PowerBI|Excel|Pandas|NumPy|SciPy|Scikit-learn|PyTorch|TensorFlow|LLM|RAG|Agent|Prompt|Fine-tuning|FastAPI|Django|Flask|Go|Golang|Java|C\+\+|Rust|TypeScript|JavaScript|React|Vue|Next\.js|Node\.js|Docker|Kubernetes|Linux|Git|A\/B\s*Test(?:ing)?|XGBoost|LightGBM)\b/gi,
    ) ?? [];

  const zhSkillPatterns = [
    "数据分析",
    "数据挖掘",
    "商业分析",
    "特征工程",
    "回归分析",
    "假设检验",
    "时间序列",
    "A/B实验",
    "实验设计",
    "因果推断",
    "指标体系",
    "漏斗分析",
    "用户增长",
    "留存分析",
    "数据可视化",
    "机器学习",
    "深度学习",
    "自然语言处理",
    "大模型",
    "智能体",
    "需求分析",
    "产品思维",
    "跨部门沟通",
    "用户调研",
    "算法工程",
    "前端开发",
    "后端开发",
  ];

  const foundZh = zhSkillPatterns.filter((kw) => text.includes(kw));
  const combined = [...techMatches.map((t) => t.trim()), ...foundZh];

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const item of combined) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  return deduped.slice(0, 16);
}

function bulletFacts(bullet: BulletRecord): string {
  const { s, t, a, r } = bullet.star;
  return JSON.stringify([bullet.expId, bullet.typstSpec, s, t, a, r, bullet.metrics ?? []]);
}

function reviewableBullets(bullets: BulletRecord[], existing: XpRecord[]): BulletRecord[] {
  const verified = new Map(existing.flatMap((record) =>
    record.kind === "bullet" && record.verified ? [[record.id, record] as const] : [],
  ));
  return bullets.map((bullet) => {
    const facts = bulletFacts(bullet);
    let id = bullet.id;
    // Keep any previously confirmed wording intact when the parsed facts differ.
    for (let variant = 0; ; variant++) {
      const prior = verified.get(id);
      if (!prior) return { ...bullet, id };
      if (bulletFacts(prior) === facts) return prior;
      id = `${bullet.id}-${stableShortHash(facts)}-${variant + 1}`;
    }
  });
}

export class ImportPreviewConflictError extends Error {}

export class DocumentImporter implements DocumentImporterContract {
  private readonly previewKey = randomBytes(32);

  private signPreview(workspaceDir: string, preview: ImportPreviewResult, existing: XpRecord[]): string {
    // Timestamps in parsed records are assigned on each parse. The reviewed facts and
    // the destination library must match, including the preimage of a replacement.
    const withoutTimestamp = ({ updatedAt: _ignored, ...record }: XpRecord) => record;
    return createHmac("sha256", this.previewKey).update(JSON.stringify([
      workspaceDir,
      { ...preview, experiences: preview.experiences.map(withoutTimestamp), bullets: preview.bullets.map(withoutTimestamp) },
      existing.map(withoutTimestamp),
    ])).digest("hex");
  }

  async extractAndParse(input: {
    filePath?: string;
    fileName?: string;
    buffer?: Buffer | Uint8Array;
    rawText?: string;
  }): Promise<ImportPreviewResult> {
    const warnings: string[] = [];
    let fileName = input.fileName?.trim() || "";
    let rawBuffer: Uint8Array | undefined = input.buffer
      ? new Uint8Array(input.buffer)
      : undefined;

    if (!rawBuffer && input.filePath) {
      const resolved = path.resolve(input.filePath);
      if (!fs.existsSync(resolved)) {
        throw new Error(`找不到要导入的文件: ${resolved}`);
      }
      fileName = fileName || path.basename(resolved);
      rawBuffer = new Uint8Array(fs.readFileSync(resolved));
    }

    if (!fileName) {
      fileName = "imported-resume.txt";
    }

    const ext = path.extname(fileName).toLowerCase();
    let format: "pdf" | "docx" | "markdown" | "text" = "text";
    let rawText = input.rawText ?? "";

    if (!rawText && rawBuffer) {
      if (ext === ".pdf") {
        format = "pdf";
        rawText = await extractStructuredPdfText(rawBuffer);
      } else if (ext === ".docx") {
        format = "docx";
        const res = await mammoth.extractRawText({ buffer: Buffer.from(rawBuffer) });
        rawText = res.value || "";
        for (const msg of res.messages ?? []) {
          if (msg.type === "warning") warnings.push(msg.message);
        }
      } else if (ext === ".md" || ext === ".markdown") {
        format = "markdown";
        rawText = Buffer.from(rawBuffer).toString("utf8");
      } else {
        format = "text";
        rawText = Buffer.from(rawBuffer).toString("utf8");
      }
    } else if (ext === ".md" || ext === ".markdown") {
      format = "markdown";
    }

    if (!rawText.trim()) {
      warnings.push("未能从文档中提取出有效文本（可能是纯扫描图片 PDF）。");
      return {
        fileName,
        format,
        rawText: "",
        experiences: [],
        bullets: [],
        warnings,
      };
    }

    const parsed = parseResumeStructuredText(rawText);
    if (parsed.experiences.length === 0) {
      warnings.push("未识别到结构化经历。请检查提取原文，或使用带有明确章节标题的 Markdown 再导入。");
    }

    return {
      fileName,
      format,
      rawText,
      ...parsed,
      warnings,
    };
  }

  async importIntoStore(
    store: WorkspaceStoreContract,
    input: {
      filePath?: string;
      fileName?: string;
      buffer?: Buffer | Uint8Array;
      rawText?: string;
      mode?: ImportMode;
      dryRun?: boolean;
      previewToken?: string;
      selection?: ImportSelection;
    },
  ): Promise<ImportApplyResult> {
    const mode = input.dryRun ? undefined : input.mode;
    if (mode && !input.previewToken) {
      throw new ImportPreviewConflictError("请先预览并确认导入内容。");
    }
    const parsed = await this.extractAndParse(input);
    const existing = store.readXpRecords();
    const preview = { ...parsed, bullets: reviewableBullets(parsed.bullets, existing) };
    const previewToken = this.signPreview(store.workspaceDir, preview, existing);

    if (!mode) {
      return {
        ...preview,
        previewToken,
        totalExperiences: existing.filter((record) => record.kind === "experience").length,
        totalBullets: existing.filter((record) => record.kind === "bullet").length,
      };
    }

    if (input.previewToken !== previewToken) {
      throw new ImportPreviewConflictError("导入文件或经历库已变化，或预览已失效。请刷新预览后重新确认。");
    }
    if (mode !== "snapshot" && !input.selection) {
      throw new ImportPreviewConflictError("请提供从预览确认的经历和要点选择。");
    }
    const selected = mode !== "snapshot" && input.selection ? selectImportRecords(preview, input.selection) : preview;
    if (mode === "replace" && selected.experiences.length === 0) {
      throw new Error("没有可替换的经历。请先核对提取结果并选中至少一条经历。");
    }
    store.ensureInitialized({ seedStarter: false });

    let snapshotVersion: ImportApplyResult["snapshotVersion"];
    const profilePatch = selected.profilePatch;
    if (mode === "merge") {
      if (profilePatch && Object.keys(profilePatch).length > 0) {
        const existingProfile = store.readProfile();
        const nonEmptyPatch: Partial<ResumeProfile> = {};
        for (const [k, v] of Object.entries(profilePatch)) {
          const existingVal = (existingProfile as any)[k];
          if (v && (!existingVal || existingVal === "")) {
            (nonEmptyPatch as any)[k] = v;
          }
        }
        if (Object.keys(nonEmptyPatch).length > 0) {
          store.saveProfile(nonEmptyPatch);
        }
      }
      const combined: XpRecord[] = [...selected.experiences, ...selected.bullets];
      store.upsertXpRecords(combined);
    } else if (mode === "replace") {
      if (profilePatch && Object.keys(profilePatch).length > 0) {
        store.saveProfile(profilePatch);
      }
      const combined: XpRecord[] = [...selected.experiences, ...selected.bullets];
      store.replaceXpRecords(combined);
    } else if (mode === "snapshot") {
      const baseId = path
        .basename(preview.fileName, path.extname(preview.fileName))
        .replace(/[^a-zA-Z0-9._-\u4e00-\u9fa5]/g, "-")
        .slice(0, 32);
      const snapId = `snapshot-${baseId || "import"}-${randomUUID()}`;
      const mergedProfile: ResumeProfile = {
        ...store.readProfile(),
        ...(preview.profilePatch ?? {}),
      };
      const typstCode = buildSnapshotTypstFromImported(
        mergedProfile,
        preview.experiences,
        preview.bullets,
        preview.rawText,
      );
      snapshotVersion = store.saveVersion(snapId, typstCode, {
        name: `导入快照 · ${preview.fileName}`,
        versionTag: "snapshot",
        isSnapshot: true,
        readOnly: true,
        notes: `从 ${preview.fileName} 导入生成的历史快照（未覆盖当前经历库）`,
      });
    }

    const updatedState = store.getState();
    return {
      ...selected,
      appliedMode: mode,
      ...(snapshotVersion !== undefined ? { snapshotVersion } : {}),
      totalExperiences: updatedState.experiences.length,
      totalBullets: updatedState.bullets.length,
    };
  }

  extractKeywordsFromJD(content: string): string[] {
    return extractJDKeywords(content);
  }
}
