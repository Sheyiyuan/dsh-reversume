import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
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
  ImportMode,
  ImportPreviewResult,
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
          pageLines.push(trimmed);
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
  { re: /^(?:#{1,3}\s*|==\s*)?(?:专业技能|个人技能|技能特长|技术栈|skills?)\s*$/i, id: "skill" },
  { re: /^(?:#{1,3}\s*|==\s*)?(?:自我评价|个人总结|个人简介|summary|about\s+me)\s*$/i, id: "summary" },
];

function detectSectionHeader(line: string): ResumeSectionId | null {
  const cleaned = line
    .replace(/^==+\s*(?:#fa\[[^\]]*\]\s*)?/, "")
    .replace(/^#{1,4}\s*/, "")
    .replace(/[\uE000-\uF8FF•·|]/g, "")
    .replace(/\t+/g, " ")
    .trim();
  if (!cleaned || cleaned.length > 18) return null;
  for (const item of SECTION_HEADER_MAP) {
    if (item.re.test(cleaned)) return item.id;
  }
  return null;
}

const DATE_SPAN_RE =
  /((?:19|20)\d{2}[./年-]\s*(?:0?\d|1[0-2])(?:\s*(?:[-–—~至到]\s*(?:(?:19|20)\d{2}[./年-]\s*(?:0?\d|1[0-2])|至今|现在|present|current))?)|(?:19|20)\d{2}\s*[-–—~至]\s*(?:19|20)\d{2})/i;

const BULLET_LINE_RE = /^(?:[•‣▪◦·*-]|\d+[.)、])\s*(.+)$/;

function escapeTypstInline(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/@/g, "\\@")
    .replace(/\$/g, "\\$")
    .replace(/#/g, "\\#")
    .replace(/</g, "\\<")
    .replace(/>/g, "\\>")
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
    topic,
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
} {
  // Normalize single-line PDF extractions if bullet glyphs appear inline
  const expanded = rawText
    .replace(/\s+(?=[•‣▪]\s)/g, "\n")
    .split(/\r?\n/)
    .map((l) => l.replace(/[\uE000-\uF8FF]/g, "").trim())
    .filter(Boolean);

  const now = new Date().toISOString();
  const headerLines: string[] = [];
  let currentSection: ResumeSectionId | null = null;

  interface PendingEntry {
    section: ResumeSectionId;
    title: string;
    role: string;
    period: string;
    subtitle?: string;
    rawBullets: string[];
    extraSummaryLines: string[];
  }

  const entries: PendingEntry[] = [];
  let activeEntry: PendingEntry | null = null;
  let lastWasBullet = false;

  const flushEntry = () => {
    if (activeEntry && (activeEntry.title || activeEntry.rawBullets.length > 0 || activeEntry.extraSummaryLines.length > 0)) {
      entries.push(activeEntry);
    }
    activeEntry = null;
    lastWasBullet = false;
  };

  for (const line of expanded) {
    const sec = detectSectionHeader(line);
    if (sec) {
      flushEntry();
      currentSection = sec;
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
      lastWasBullet = true;
      continue;
    }

    // Check if line contains a date span -> starts a new Experience entry!
    const dateMatch = DATE_SPAN_RE.exec(line);
    if (dateMatch) {
      flushEntry();
      const period = dateMatch[1].trim();
      const withoutDate = line.replace(dateMatch[0], "\t").trim();
      const cols = withoutDate
        .split(/\t+|\s{2,}/)
        .map((c) => c.trim())
        .filter(Boolean);

      const title = cols[0] ?? line.replace(period, "").trim() ?? getSectionLabel(currentSection);
      const role = cols[1] ?? "";
      const subtitle = cols.length >= 3 ? cols.slice(2).join(" · ") : undefined;

      activeEntry = {
        section: currentSection,
        title,
        role,
        period,
        subtitle,
        rawBullets: [],
        extraSummaryLines: [],
      };
      lastWasBullet = false;
      continue;
    }

    // Otherwise: either continuation of previous wrapped bullet, or subtitle line right after entry header!
    if (activeEntry) {
      if (lastWasBullet && activeEntry.rawBullets.length > 0) {
        const lastIdx = activeEntry.rawBullets.length - 1;
        activeEntry.rawBullets[lastIdx] = fuseCjkLineBreaks(
          activeEntry.rawBullets[lastIdx],
          line.replace(/\t+/g, " "),
        );
      } else if (!activeEntry.subtitle && activeEntry.rawBullets.length === 0 && line.length <= 48) {
        activeEntry.subtitle = line.replace(/\t+/g, " · ");
      } else {
        activeEntry.extraSummaryLines.push(line.replace(/\t+/g, " "));
      }
    } else {
      // Standalone line inside a section without explicit date
      const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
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
  }
  flushEntry();

  const profilePatch = extractHeaderProfile(headerLines);

  // Enrich profile school/major from first education entry
  const eduEntry = entries.find((e) => e.section === "education");
  if (eduEntry) {
    if (!profilePatch.school && eduEntry.title) {
      profilePatch.school = eduEntry.title;
    }
    if (!profilePatch.major && eduEntry.role) {
      const degMatch = /^([^（(]+)[（(]([^）)]+)[）)]$/.exec(eduEntry.role);
      if (degMatch) {
        profilePatch.major = degMatch[1].trim();
        profilePatch.degree = degMatch[2].trim();
      } else {
        profilePatch.major = eduEntry.role;
      }
    }
    if (!profilePatch.graduationYear && eduEntry.period) {
      const yrMatch = /((?:20)\d{2})(?:[./年-]\d{1,2})?\s*$/.exec(eduEntry.period);
      if (yrMatch) profilePatch.graduationYear = yrMatch[1];
    }
  }

  const experiences: ExperienceRecord[] = [];
  const bullets: BulletRecord[] = [];

  for (const entry of entries) {
    const expId = `exp-${entry.section}-${stableShortHash(`${entry.section}:${entry.title}:${entry.period}`)}`;
    const summaryText = [
      entry.subtitle,
      ...entry.extraSummaryLines,
      ...entry.rawBullets,
    ]
      .filter(Boolean)
      .join("；")
      .slice(0, 600);

    const parsedBullets: BulletRecord[] = entry.rawBullets.map((bText, idx) => {
      const parsed = parseBulletToStarAndSpec(bText);
      const bulletId = `bul-${stableShortHash(`${expId}:${idx}:${bText.slice(0, 32)}`)}`;
      return {
        kind: "bullet",
        id: bulletId,
        expId,
        tags: parsed.tags,
        topic: parsed.topic,
        star: parsed.star,
        typstSpec: parsed.typstSpec,
        verified: true,
        metrics: parsed.metrics,
        updatedAt: now,
      };
    });

    const expTags = [...new Set(parsedBullets.flatMap((b) => b.tags))].slice(0, 8);

    experiences.push({
      kind: "experience",
      id: expId,
      section: entry.section,
      title: entry.title,
      role: entry.role,
      period: entry.period,
      subtitle: entry.subtitle,
      summary: summaryText || `${entry.title} ${entry.role}`.trim(),
      tags: expTags,
      updatedAt: now,
    });

    bullets.push(...parsedBullets);
  }

  return {
    profilePatch,
    experiences,
    bullets,
  };
}

function buildSnapshotTypstFromImported(
  profile: ResumeProfile,
  experiences: ExperienceRecord[],
  bullets: BulletRecord[],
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
      if (expBullets.length > 0) {
        lines.push(")[");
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

export class DocumentImporter implements DocumentImporterContract {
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

    return {
      fileName,
      format,
      rawText,
      profilePatch: parsed.profilePatch,
      experiences: parsed.experiences,
      bullets: parsed.bullets,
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
    },
  ): Promise<ImportApplyResult> {
    const preview = await this.extractAndParse(input);

    if (input.dryRun || !input.mode) {
      const currentState = store.getState();
      return {
        ...preview,
        totalExperiences: currentState.experiences.length,
        totalBullets: currentState.bullets.length,
      };
    }

    store.ensureInitialized({ seedStarter: false });

    const mode = input.mode;
    let snapshotVersion = undefined;

    if (mode === "merge") {
      if (preview.profilePatch && Object.keys(preview.profilePatch).length > 0) {
        const existingProfile = store.readProfile();
        const nonEmptyPatch: Partial<ResumeProfile> = {};
        for (const [k, v] of Object.entries(preview.profilePatch)) {
          const existingVal = (existingProfile as any)[k];
          if (v && (!existingVal || existingVal === "")) {
            (nonEmptyPatch as any)[k] = v;
          }
        }
        if (Object.keys(nonEmptyPatch).length > 0) {
          store.saveProfile(nonEmptyPatch);
        }
      }
      const combined: XpRecord[] = [...preview.experiences, ...preview.bullets];
      store.upsertXpRecords(combined);
    } else if (mode === "replace") {
      if (preview.profilePatch && Object.keys(preview.profilePatch).length > 0) {
        store.saveProfile(preview.profilePatch);
      }
      const combined: XpRecord[] = [...preview.experiences, ...preview.bullets];
      store.replaceXpRecords(combined);
    } else if (mode === "snapshot") {
      const baseId = path
        .basename(preview.fileName, path.extname(preview.fileName))
        .replace(/[^a-zA-Z0-9._-\u4e00-\u9fa5]/g, "-")
        .slice(0, 32);
      const snapId = `snapshot-${baseId || Date.now().toString(36)}`;
      const mergedProfile: ResumeProfile = {
        ...store.readProfile(),
        ...(preview.profilePatch ?? {}),
      };
      const typstCode = buildSnapshotTypstFromImported(
        mergedProfile,
        preview.experiences,
        preview.bullets,
      );
      snapshotVersion = store.saveVersion(snapId, typstCode, {
        name: `导入快照 · ${preview.fileName}`,
        versionTag: "snapshot",
        isSnapshot: true,
        notes: `从 ${preview.fileName} 导入生成的历史快照（未覆盖当前经历库）`,
      });
    }

    const updatedState = store.getState();
    return {
      ...preview,
      appliedMode: mode,
      snapshotVersion,
      totalExperiences: updatedState.experiences.length,
      totalBullets: updatedState.bullets.length,
    };
  }

  extractKeywordsFromJD(content: string): string[] {
    return extractJDKeywords(content);
  }
}
