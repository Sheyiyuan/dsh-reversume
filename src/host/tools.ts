import { isAbsolute, resolve } from 'node:path';
import {
  APPLICATION_STATUSES,
  CompileTelemetrySchema,
  TypstDiagnosticSchema,
  evaluateLayoutVerdict,
  hasSubmittedApplication,
  normalizeResumeSection,
  type ApplicationStatus,
  type BulletRecord,
  type ExperienceRecord,
  type JDPool,
  type ResumeProfile,
  type TypstDiagnostic,
  type XpRecord,
} from '../shared/schema.js';
import type {
  ImportMode,
  ImportSelection,
  ReversumeHostServices,
  WorkspaceStoreContract,
} from '../shared/api-types.js';
import { ReadOnlyVersionError, VersionConflictError } from './store.js';
import { compileSubmissionRevision, startsSubmission } from './version-output.js';

export interface ContentTextBlock {
  readonly type: 'text';
  readonly text: string;
}

export interface JsonSchemaNode {
  readonly type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
  readonly oneOf?: JsonSchemaNode[];
  readonly properties?: Record<string, JsonSchemaNode>;
  readonly required?: string[];
  readonly additionalProperties?: boolean;
  readonly items?: JsonSchemaNode;
  readonly enum?: Array<string | number | boolean | null>;
  readonly const?: string | number | boolean | null;
  readonly description?: string;
}

export interface ToolRunContextLike {
  readonly callId?: string;
  readonly signal?: AbortSignal;
  readonly agent?: {
    readonly cwd?: string;
    readonly session?: {
      readonly id?: string;
      readonly meta?: {
        readonly cwd?: string;
      };
    };
  };
}

export interface DshToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchemaNode & {
    readonly type: 'object';
    readonly properties: Record<string, JsonSchemaNode>;
  };
  readonly output: {
    readonly schema: JsonSchemaNode;
    render(args: unknown, value: unknown): ContentTextBlock[];
  };
  isConcurrencySafe?(args: unknown): boolean;
  execute(args: unknown, exec?: ToolRunContextLike): Promise<unknown>;
}

export interface ToolsServiceLike {
  register(definition: DshToolDefinition): () => void;
}

export interface WorkingDirectoryServiceLike {
  get?(session: unknown): string | undefined;
}

export interface ToolsHostContext {
  tools?: ToolsServiceLike;
  workingDirectory?: WorkingDirectoryServiceLike;
  get?: (name: string) => unknown;
}

export const REVERSUME_TOOL_NAMES = [
  'reversume_import_doc',
  'reversume_xplib_query',
  'reversume_xplib_upsert',
  'reversume_jd_manage',
  'reversume_write_typst',
  'reversume_application_manage',
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function makeSlugId(prefix: string, seed: string, index: number): string {
  const ascii = seed
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 24);
  const stamp = Date.now().toString(36).slice(-5);
  return `${prefix}-${ascii || 'item'}-${stamp}-${index + 1}`;
}

function resolveSessionCwd(
  ctx: ToolsHostContext,
  explicitCwd: string | undefined,
  exec?: ToolRunContextLike,
): string | undefined {
  if (explicitCwd) {
    return explicitCwd;
  }
  const session = exec?.agent?.session;
  const wdService =
    typeof ctx?.get === 'function'
      ? (ctx.get('workingDirectory') as WorkingDirectoryServiceLike | undefined)
      : ctx?.workingDirectory;
  if (session && typeof wdService?.get === 'function') {
    try {
      const resolved = wdService.get(session);
      if (typeof resolved === 'string' && resolved.trim().length > 0) {
        return resolved.trim();
      }
    } catch {
      // Fall back gracefully when session is a lightweight mock
    }
  }
  if (typeof session?.meta?.cwd === 'string' && session.meta.cwd.trim().length > 0) {
    return session.meta.cwd.trim();
  }
  if (typeof exec?.agent?.cwd === 'string' && exec.agent.cwd.trim().length > 0) {
    return exec.agent.cwd.trim();
  }
  return undefined;
}

function resolveStore(
  ctx: ToolsHostContext,
  services: ReversumeHostServices,
  rawArgs: Record<string, unknown>,
  exec?: ToolRunContextLike,
): WorkspaceStoreContract {
  const cwd = resolveSessionCwd(ctx, asTrimmedString(rawArgs.cwd), exec);
  return services.resolveWorkspace(cwd);
}

/**
 * Strip `//` line comments and `"..."` string interiors on one line while keeping
 * exact character column positions intact (replaced with spaces) so column numbers
 * reported to the LLM match the original `.typ` source line 1-for-1.
 */
function maskCommentsAndStringsOnLine(line: string): string {
  const chars = [...line];
  let inString = false;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (inString) {
      if (ch === '\\') {
        chars[i] = ' ';
        if (i + 1 < chars.length) {
          chars[i + 1] = ' ';
          i += 1;
        }
        continue;
      }
      if (ch === '"') {
        inString = false;
        chars[i] = '"';
        continue;
      }
      chars[i] = ' ';
      continue;
    }
    if (ch === '/' && chars[i + 1] === '/') {
      for (let j = i; j < chars.length; j += 1) {
        chars[j] = ' ';
      }
      break;
    }
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
    }
  }
  return chars.join('');
}

/**
 * Static Typst anti-mistake pre-checks catching subtle Markdown habits that either
 * silently misrender in Typst (like `**加粗**`, which Typst only warns on as empty stars!)
 * or produce cryptic label errors (like bare `user@163.com`).
 */
export function detectTypstAntiMistakes(typstCode: string): TypstDiagnostic[] {
  const issues: TypstDiagnostic[] = [];
  const lines = typstCode.split(/\r?\n/u);

  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = lines[idx] ?? '';
    const lineNo = idx + 1;
    const masked = maskCommentsAndStringsOnLine(rawLine);

    // 1. Markdown `**bold**` syntax (`**` not escaped as `\*\*`)
    const doubleStarRe = /(?<!\\)\*\*/gu;
    const starMatch = doubleStarRe.exec(masked);
    if (starMatch) {
      issues.push({
        severity: 'error',
        line: lineNo,
        column: starMatch.index + 1,
        message: 'Markdown double-asterisk `**bold**` is invalid in Typst.',
        hintZh:
          '检测到 Markdown 双星号 `**加粗**` 语法！Typst 中加粗必须使用单星号 `*加粗*`，双星号会被解析为空强调导致加粗失效或报错。',
        raw: rawLine.trim(),
      });
    }

    // 2. Unescaped email `name@domain.tld` (bare `@` not preceded by `\`)
    const bareEmailRe = /[A-Za-z0-9._%+-]+(?<!\\)@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu;
    const emailMatch = bareEmailRe.exec(masked);
    if (emailMatch) {
      const atOffset = emailMatch[0].indexOf('@');
      issues.push({
        severity: 'error',
        line: lineNo,
        column: emailMatch.index + Math.max(0, atOffset) + 1,
        message: `Unescaped '@' in email "${emailMatch[0]}" is parsed as a Typst label reference.`,
        hintZh: `检测到未转义的邮箱符号 \`@\`（${emailMatch[0]}）！Typst 会把裸 \`@\` 当作标签引用报错，请改为 \`\\@\`（例如 \`${emailMatch[0].replace('@', '\\@')}\`）。`,
        raw: rawLine.trim(),
      });
    }
  }

  return issues;
}

/**
 * Attach actionable Chinese fix hints to raw compiler diagnostics when missing.
 */
export function enrichDiagnosticHintZh(diag: TypstDiagnostic): TypstDiagnostic {
  if (diag.hintZh && diag.hintZh.trim().length > 0) {
    return diag;
  }
  const msg = diag.message.toLowerCase();
  let hintZh =
    '请对照该行附近的括号 `()` / `[]` 闭合、特殊字符转义（`\\@`、`\\$`、`\\#`、`\\<`）与 `style.typ` 宏参数修正语法。';

  if (msg.includes('label') && (msg.includes('does not exist') || msg.includes('not exist'))) {
    hintZh =
      '疑似正文或邮箱中出现了未转义的 `@`（被 Typst 解析为标签引用），请将邮箱中的 `@` 改为 `\\@`（如 `user\\@163.com`）。';
  } else if (msg.includes('unclosed delimiter') || msg.includes('unclosed')) {
    hintZh =
      '存在未闭合的分隔符：请检查是否有未转义的裸 `$`（误开启数学公式模式，应写 `\\$`）、未闭合的单星号 `*...*`、或未配对的 `[...]` / `(...)`。';
  } else if (msg.includes('unknown variable')) {
    hintZh =
      '引用了未定义的变量或图标：请检查正文中是否有未转义的裸 `#`（如 `C#` 应写 `C\\#`），或 `#fa[#icon]` 使用了 `fontawesome.typ` 中不存在的图标名，并确认保留了 `#import "style.typ": *`。';
  } else if (msg.includes('file not found') || msg.includes('access denied')) {
    hintZh =
      '引用了不存在的外部文件：请勿加载不存在的图片或 JSON 路径，顶部样式统一使用 `#import "style.typ": *`。';
  } else if (msg.includes('stars')) {
    hintZh =
      'Typst 加粗请使用单星号 `*加粗*`，切勿使用 Markdown 的双星号 `**加粗**`。';
  }

  return {
    ...diag,
    hintZh,
  };
}

function mergeDiagnostics(
  preChecks: TypstDiagnostic[],
  compilerDiags: TypstDiagnostic[],
): TypstDiagnostic[] {
  const merged: TypstDiagnostic[] = [];
  const seen = new Set<string>();
  for (const raw of [...preChecks, ...compilerDiags]) {
    const enriched = enrichDiagnosticHintZh(raw);
    const key = `${enriched.severity}:${enriched.line ?? 0}:${enriched.column ?? 0}:${enriched.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(enriched);
  }
  return merged;
}

function inferVersionTag(id: string, explicitTag?: string): string {
  if (explicitTag && explicitTag.trim().length > 0) {
    return explicitTag.trim();
  }
  const m = /(v\d+\.\d+(?:\.\d+)?)/iu.exec(id);
  return m?.[1]?.toLowerCase() ?? 'v0.1';
}

function formatDiagnosticsMarkdown(diagnostics: TypstDiagnostic[]): string {
  return diagnostics
    .map((d, idx) => {
      const loc =
        d.line !== undefined
          ? `第 ${d.line} 行${d.column !== undefined ? `:${d.column} 列` : ''}`
          : '全局位置';
      const prefix = d.severity === 'error' ? '[错误]' : '[警告]';
      const rawLine = d.raw ? `\n   源码片段: \`${d.raw}\`` : '';
      const hint = d.hintZh ? `\n   中文修复提示: ${d.hintZh}` : '';
      return `${idx + 1}. [${prefix} @ ${loc}] ${d.message}${rawLine}${hint}`;
    })
    .join('\n');
}

const OPEN_JSON_OBJECT_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ok: { type: 'boolean' },
  },
  required: ['ok'],
};

type ToolJsonValue = null | boolean | number | string | ToolJsonValue[] | { [key: string]: ToolJsonValue };

/** Omit absent optional fields. Reject any other value a JSON round trip would change. */
function toToolJsonValue(value: unknown, ancestors = new Set<object>()): ToolJsonValue {
  const invalid = () => new TypeError('Reversume tool result contains a value that cannot be represented as lossless JSON.');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)) return value;
  if (typeof value !== 'object' || ancestors.has(value)) throw invalid();

  ancestors.add(value);
  try {
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) throw invalid();
      return Array.from(value, (item, index) => {
        if (!Object.hasOwn(value, index)) throw invalid();
        return toToolJsonValue(item, ancestors);
      });
    }
    if (prototype !== null && prototype !== Object.prototype) throw invalid();
    const entries = Object.entries(value);
    if (entries.length !== Reflect.ownKeys(value).length) throw invalid();
    return Object.fromEntries(
      entries.filter(([, item]) => item !== undefined).map(([key, item]) => [key, toToolJsonValue(item, ancestors)]),
    );
  } finally {
    ancestors.delete(value);
  }
}

function renderTextAndJson(headline: string, payload: unknown): ContentTextBlock[] {
  return [
    {
      type: 'text',
      text: `${headline}\n\n${JSON.stringify(payload, null, 2)}`,
    },
  ];
}

/**
 * Build the model-facing Reversume tool definitions.
 */
export function createReversumeToolDefinitions(
  ctx: ToolsHostContext,
  services: ReversumeHostServices,
): DshToolDefinition[] {
  // 1. reversume_import_doc
  const importDocTool: DshToolDefinition = {
    name: 'reversume_import_doc',
    description:
      'Parse an existing resume document (.pdf, .docx, .md, or raw text) and optionally import extracted profile, experiences, and STAR bullets into .reversume/xp-lib.jsonl using mode "merge", "replace", or "snapshot". Omit mode or set dryRun=true to preview before asking the user which mode to apply.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description:
            'Path to a .pdf, .docx, .md, or .txt resume file (absolute or relative to the active workspace).',
        },
        rawText: {
          type: 'string',
          description: 'Raw resume Markdown or plain text when importing text directly.',
        },
        fileName: {
          type: 'string',
          description: 'Optional display file name when passing rawText (e.g. "legacy-resume.md").',
        },
        mode: {
          type: 'string',
          enum: ['merge', 'replace', 'snapshot'],
          description:
            'Import persistence strategy: "merge" (incremental merge into XP Lib), "replace" (clear & rebuild XP Lib), or "snapshot" (store raw snapshot only without altering XP Lib). Omit to run preview only.',
        },
        dryRun: {
          type: 'boolean',
          description: 'When true, extracts and parses candidate items without mutating .reversume/.',
        },
        previewToken: {
          type: 'string',
          description: 'Required for every write. Use the previewToken returned by the preview of this same document and workspace.',
        },
        selection: {
          type: 'object',
          additionalProperties: false,
          required: ['experienceIds', 'bulletIds'],
          properties: {
            experienceIds: { type: 'array', items: { type: 'string' } },
            bulletIds: { type: 'array', items: { type: 'string' } },
          },
          description: 'For merge or replace, IDs of experiences and STAR bullets the user confirmed in the preview. Include the parent experience for each selected bullet.',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        const modeLabel = v.dryRun ? '预览模式 (dryRun)' : `已执行导入 (${String(v.appliedMode ?? 'preview')})`;
        return renderTextAndJson(`[简历导入] 简历文档解析完成 — ${modeLabel}`, value);
      },
    },
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);
      const rawFilePath = asTrimmedString(args.filePath);
      const rawText = typeof args.rawText === 'string' && args.rawText.trim().length > 0 ? args.rawText : undefined;
      const fileName = asTrimmedString(args.fileName);

      if (!rawFilePath && !rawText) {
        throw new Error('reversume_import_doc requires either "filePath" or "rawText".');
      }

      const resolvedFilePath =
        rawFilePath !== undefined
          ? isAbsolute(rawFilePath)
            ? rawFilePath
            : resolve(store.workspaceDir, rawFilePath)
          : undefined;

      const mode = asTrimmedString(args.mode);
      if (mode !== undefined && mode !== 'merge' && mode !== 'replace' && mode !== 'snapshot') {
        throw new Error(`Unsupported reversume_import_doc mode: "${mode}"`);
      }
      const modeArg: ImportMode | undefined = mode;
      const dryRun = args.dryRun === true || modeArg === undefined;
      const result = await services.importer.importIntoStore(store, {
        ...(resolvedFilePath !== undefined ? { filePath: resolvedFilePath } : {}),
        ...(fileName !== undefined ? { fileName } : {}),
        ...(rawText !== undefined ? { rawText } : {}),
        mode: modeArg,
        dryRun,
        previewToken: asTrimmedString(args.previewToken),
        selection: args.selection as ImportSelection | undefined,
      });

      if (dryRun) {
        const preview = result;
        return {
          ok: true,
          dryRun: true,
          previewToken: preview.previewToken,
          fileName: preview.fileName,
          format: preview.format,
          profilePatch: preview.profilePatch ?? {},
          extractedExperiencesCount: preview.experiences.length,
          extractedBulletsCount: preview.bullets.length,
          experiences: preview.experiences,
          bullets: preview.bullets,
          rawTextPreview: preview.rawText.slice(0, 2000),
          warnings: preview.warnings,
          issues: preview.issues,
          nextStepHint:
            '请先让用户核对解析问题和各条经历及要点，再确认导入方式。保存时提交原文或文件及此 previewToken。合并与重建还需用 selection 提交已确认的条目 ID。仅保存整份快照时，使用 mode: "snapshot"。',
        };
      }

      const applied = result;
      return {
        ok: true,
        dryRun: false,
        appliedMode: applied.appliedMode ?? modeArg,
        fileName: applied.fileName,
        format: applied.format,
        profilePatch: applied.profilePatch ?? {},
        importedExperiencesCount: applied.experiences.length,
        importedBulletsCount: applied.bullets.length,
        totalExperiences: applied.totalExperiences,
        totalBullets: applied.totalBullets,
        ...(applied.snapshotVersion !== undefined ? { snapshotVersion: applied.snapshotVersion } : {}),
        warnings: applied.warnings,
        issues: applied.issues,
      };
    },
  };

  // 2. reversume_xplib_query
  const xplibQueryTool: DshToolDefinition = {
    name: 'reversume_xplib_query',
    description:
      'Read and filter the workspace profile (.reversume/profile.json), two-tier experience library (.reversume/xp-lib.jsonl: experiences + STAR bullets), and version list. Always call this before asking the user questions.',
    parameters: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          description:
            'Optional section filter (education, internship, project, campus, award, volunteer, skill, summary, other).',
        },
        expId: {
          type: 'string',
          description: 'Optional experience ID to inspect one experience and its linked bullets.',
        },
        tag: {
          type: 'string',
          description: 'Optional competency/skill tag filter on bullets.',
        },
        keyword: {
          type: 'string',
          description: 'Optional keyword substring filter across titles, roles, summaries, STAR fields, and typstSpec.',
        },
        verifiedOnly: {
          type: 'boolean',
          description: 'When true, return only user-verified bullets (verified === true).',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        const counts = asRecord(v.counts);
        return renderTextAndJson(
          `[经历库] XP Lib 查询结果：${String(counts.experiences ?? 0)} 段经历 / ${String(counts.bullets ?? 0)} 条 STAR 要点 / ${String(counts.versions ?? 0)} 个简历版本`,
          value,
        );
      },
    },
    isConcurrencySafe: () => true,
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);
      const sectionRaw = asTrimmedString(args.section);
      const expId = asTrimmedString(args.expId);
      const tag = asTrimmedString(args.tag);
      const keyword = asTrimmedString(args.keyword);
      const verifiedOnly = args.verifiedOnly === true;

      const queried = store.queryXpLib({
        ...(sectionRaw !== undefined ? { section: normalizeResumeSection(sectionRaw) } : {}),
        ...(expId !== undefined ? { expId } : {}),
        ...(tag !== undefined ? { tag } : {}),
        ...(keyword !== undefined ? { keyword } : {}),
        ...(verifiedOnly ? { verifiedOnly: true } : {}),
      });
      const versions = store.listVersions();
      const jds = store.listJDs();

      return {
        ok: true,
        initialized: store.isInitialized(),
        workspaceDir: store.workspaceDir,
        profile: queried.profile,
        counts: {
          experiences: queried.experiences.length,
          bullets: queried.bullets.length,
          verifiedBullets: queried.bullets.filter((b) => b.verified).length,
          jds: jds.length,
          versions: versions.length,
        },
        experiences: queried.experiences,
        bullets: queried.bullets,
        versions,
      };
    },
  };

  // 3. reversume_xplib_upsert
  const xplibUpsertTool: DshToolDefinition = {
    name: 'reversume_xplib_upsert',
    description:
      'Batch create or update candidate profile fields, raw experience records (kind="experience"), and JD-tailored STAR bullet records (kind="bullet") in .reversume/xp-lib.jsonl. Mark verified=true ONLY for facts and metrics explicitly confirmed by the user.',
    parameters: {
      type: 'object',
      properties: {
        profile: {
          type: 'object',
          additionalProperties: true,
          description: 'Optional partial candidate profile fields to merge into .reversume/profile.json.',
          properties: {
            name: { type: 'string' },
            nameAlt: { type: 'string' },
            school: { type: 'string' },
            major: { type: 'string' },
            degree: { type: 'string' },
            graduationYear: { type: 'string' },
            currentGrade: { type: 'string' },
            availableDuration: { type: 'string' },
            intentMode: { type: 'string', enum: ['explore', 'targeted', 'undecided'] },
            phone: { type: 'string' },
            email: { type: 'string' },
            politicalStatus: { type: 'string' },
            hometown: { type: 'string' },
            github: { type: 'string' },
            website: { type: 'string' },
            targetRoles: { type: 'array', items: { type: 'string' } },
          },
        },
        experiences: {
          type: 'array',
          description: 'Raw experience entries (Tier 1 long-term context) to create or update.',
          items: {
            type: 'object',
            additionalProperties: true,
            required: ['title'],
            properties: {
              id: { type: 'string', description: 'Stable experience ID (e.g. "exp-xinghai-intern"); auto-generated if omitted.' },
              section: {
                type: 'string',
                description: 'Section ID: education, internship, project, campus, award, volunteer, skill, summary, other.',
              },
              title: { type: 'string', description: 'Organization, school, or project name.' },
              role: { type: 'string', description: 'Role or degree title.' },
              period: { type: 'string', description: 'Time period, e.g. "2026.03 - 2026.06".' },
              subtitle: { type: 'string', description: 'Optional subtitle or department.' },
              summary: { type: 'string', description: 'Raw factual context excavated during Grill interrogation.' },
              tags: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        bullets: {
          type: 'array',
          description: 'Tailored STAR bullet entries (Tier 2 JD-aligned snippets) to create or update.',
          items: {
            type: 'object',
            additionalProperties: true,
            required: ['expId', 'typstSpec'],
            properties: {
              id: { type: 'string', description: 'Stable bullet ID; auto-generated if omitted.' },
              expId: { type: 'string', description: 'Parent experience ID in xp-lib.jsonl.' },
              topic: { type: 'string', description: 'Short bullet lead label, e.g. "需求调研" or "性能优化".' },
              tags: { type: 'array', items: { type: 'string' }, description: 'Matched JD skill/competency tags.' },
              star: {
                type: 'object',
                additionalProperties: true,
                properties: {
                  s: { type: 'string' },
                  t: { type: 'string' },
                  a: { type: 'string' },
                  r: { type: 'string' },
                },
              },
              typstSpec: {
                type: 'string',
                description: 'Typst-formatted bullet body (single *bold*, #tech[...], #res[...], escaped \\@).',
              },
              verified: {
                type: 'boolean',
                description: 'True ONLY if the user explicitly confirmed the underlying facts and numbers.',
              },
              metrics: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        deleteIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional IDs of obsolete experiences or bullets to delete.',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        return renderTextAndJson(
          `[已保存] XP Lib 已同步落盘：本次写入 ${String(v.upsertedExperiencesCount ?? 0)} 段经历、${String(v.upsertedBulletsCount ?? 0)} 条 STAR 要点（库内共 ${String(v.totalExperiences ?? 0)} 段经历 / ${String(v.totalBullets ?? 0)} 条要点）`,
          value,
        );
      },
    },
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);
      store.ensureInitialized({ seedStarter: false });

      const now = new Date().toISOString();
      let profile: ResumeProfile = store.readProfile();
      if (typeof args.profile === 'object' && args.profile !== null && !Array.isArray(args.profile)) {
        const rawProfile = asRecord(args.profile);
        const patch: Partial<ResumeProfile> = {};
        for (const strKey of [
          'name',
          'nameAlt',
          'school',
          'major',
          'degree',
          'graduationYear',
          'currentGrade',
          'availableDuration',
          'phone',
          'email',
          'politicalStatus',
          'hometown',
          'github',
          'website',
        ] as const) {
          if (typeof rawProfile[strKey] === 'string') {
            patch[strKey] = rawProfile[strKey] as string;
          }
        }
        if (
          rawProfile.intentMode === 'explore' ||
          rawProfile.intentMode === 'targeted' ||
          rawProfile.intentMode === 'undecided'
        ) {
          patch.intentMode = rawProfile.intentMode;
        }
        const targetRoles = asStringArray(rawProfile.targetRoles);
        if (targetRoles !== undefined) {
          patch.targetRoles = targetRoles;
        }
        profile = store.saveProfile(patch);
      }

      const recordsToUpsert: XpRecord[] = [];
      const upsertedExperienceIds: string[] = [];
      const upsertedBulletIds: string[] = [];

      if (Array.isArray(args.experiences)) {
        args.experiences.forEach((rawExp, index) => {
          const item = asRecord(rawExp);
          const title = asTrimmedString(item.title);
          if (!title) {
            throw new Error(`reversume_xplib_upsert: experiences[${index}].title must be a non-empty string`);
          }
          const id = asTrimmedString(item.id) ?? makeSlugId('exp', title, index);
          const section = normalizeResumeSection(asTrimmedString(item.section) ?? 'internship');
          const tags = asStringArray(item.tags);
          const subtitle = asTrimmedString(item.subtitle);
          const expRecord: ExperienceRecord = {
            kind: 'experience',
            id,
            section,
            title,
            role: asTrimmedString(item.role) ?? '',
            period: asTrimmedString(item.period) ?? '',
            ...(subtitle !== undefined ? { subtitle } : {}),
            summary: typeof item.summary === 'string' ? item.summary.trim() : '',
            ...(tags !== undefined ? { tags } : {}),
            updatedAt: now,
          };
          recordsToUpsert.push(expRecord);
          upsertedExperienceIds.push(id);
        });
      }

      if (Array.isArray(args.bullets)) {
        args.bullets.forEach((rawBul, index) => {
          const item = asRecord(rawBul);
          const expId = asTrimmedString(item.expId);
          const typstSpec = asTrimmedString(item.typstSpec);
          if (!expId || !typstSpec) {
            throw new Error(
              `reversume_xplib_upsert: bullets[${index}] requires non-empty "expId" and "typstSpec"`,
            );
          }
          const topic = asTrimmedString(item.topic);
          const id = asTrimmedString(item.id) ?? makeSlugId('bul', topic ?? expId, index);
          const starRaw = asRecord(item.star);
          const metrics = asStringArray(item.metrics);
          const bulRecord: BulletRecord = {
            kind: 'bullet',
            id,
            expId,
            tags: asStringArray(item.tags) ?? [],
            ...(topic !== undefined ? { topic } : {}),
            star: {
              s: typeof starRaw.s === 'string' ? starRaw.s.trim() : '',
              t: typeof starRaw.t === 'string' ? starRaw.t.trim() : '',
              a: typeof starRaw.a === 'string' ? starRaw.a.trim() : '',
              r: typeof starRaw.r === 'string' ? starRaw.r.trim() : '',
            },
            typstSpec,
            verified: item.verified === true,
            ...(metrics !== undefined ? { metrics } : {}),
            updatedAt: now,
          };
          recordsToUpsert.push(bulRecord);
          upsertedBulletIds.push(id);
        });
      }

      let stateAfter =
        recordsToUpsert.length > 0
          ? store.upsertXpRecords(recordsToUpsert)
          : store.queryXpLib();

      const deleteIds = asStringArray(args.deleteIds) ?? [];
      let deletedIds: string[] = [];
      if (deleteIds.length > 0) {
        const deleted = store.deleteXpRecords(deleteIds, true);
        deletedIds = deleted.deletedIds;
        stateAfter = {
          experiences: deleted.experiences,
          bullets: deleted.bullets,
        };
      }

      return {
        ok: true,
        upsertedExperienceIds,
        upsertedBulletIds,
        upsertedExperiencesCount: upsertedExperienceIds.length,
        upsertedBulletsCount: upsertedBulletIds.length,
        deletedIds,
        totalExperiences: stateAfter.experiences.length,
        totalBullets: stateAfter.bullets.length,
        profile,
      };
    },
  };

  // 4. reversume_jd_manage
  const jdManageTool: DshToolDefinition = {
    name: 'reversume_jd_manage',
    description:
      'List, inspect, save, or delete target Job Descriptions (JDs) in .reversume/jds/ with pool classification ("practice" 练兵池 vs "protected" 保护池大厂) and extracted core competency keywords.',
    parameters: {
      type: 'object',
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'save', 'delete'],
          description: 'Operation to run on .reversume/jds/.',
        },
        id: {
          type: 'string',
          description: 'JD identifier (required for get/delete; optional on save to update an existing JD).',
        },
        title: {
          type: 'string',
          description: 'Target role title when action="save" (e.g. "数据分析实习生").',
        },
        company: {
          type: 'string',
          description: 'Company or pool label when action="save" (e.g. "字节跳动" or "练兵池中小厂集合").',
        },
        pool: {
          type: 'string',
          enum: ['practice', 'protected'],
          description:
            '"practice" (练兵池：中小厂灰度测试与刷面经, default) or "protected" (保护池：心仪大厂/独角兽，需 v0.3+ 再投递).',
        },
        content: {
          type: 'string',
          description: 'Full JD text when action="save".',
        },
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional competency keywords; auto-extracted and merged from content when omitted.',
        },
        notes: {
          type: 'string',
          description: 'Optional strategy or interview notes for this JD.',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        const action = String(v.action ?? 'list');
        const count = Array.isArray(v.jds) ? v.jds.length : 0;
        return renderTextAndJson(`[岗位库] JD 管理 (${action}) — 当前共 ${count} 份目标岗位 JD`, value);
      },
    },
    isConcurrencySafe: (rawArgs) => {
      const action = asTrimmedString(asRecord(rawArgs).action);
      return action === 'list' || action === 'get';
    },
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);
      const action = asTrimmedString(args.action) ?? 'list';

      if (action === 'list') {
        const jds = store.listJDs();
        return {
          ok: true,
          action: 'list',
          count: jds.length,
          practiceCount: jds.filter((j) => j.pool === 'practice').length,
          protectedCount: jds.filter((j) => j.pool === 'protected').length,
          jds,
        };
      }

      if (action === 'get') {
        const id = asTrimmedString(args.id);
        if (!id) {
          throw new Error('reversume_jd_manage(action="get") requires "id".');
        }
        const jd = store.getJD(id);
        if (!jd) {
          return {
            ok: false,
            action: 'get',
            error: `JD "${id}" not found.`,
            jds: store.listJDs(),
          };
        }
        return {
          ok: true,
          action: 'get',
          jd,
          jds: store.listJDs(),
        };
      }

      if (action === 'delete') {
        const id = asTrimmedString(args.id);
        if (!id) {
          throw new Error('reversume_jd_manage(action="delete") requires "id".');
        }
        const deleted = store.deleteJD(id);
        const jds = store.listJDs();
        return {
          ok: true,
          action: 'delete',
          deleted,
          id,
          jds,
        };
      }

      if (action === 'save') {
        store.ensureInitialized({ seedStarter: false });
        const id = asTrimmedString(args.id);
        const existing = id ? store.getJD(id) : undefined;
        const title = asTrimmedString(args.title) ?? existing?.title;
        const content =
          typeof args.content === 'string' && args.content.trim().length > 0
            ? args.content.trim()
            : existing?.content;
        if (!title || !content) {
          throw new Error('reversume_jd_manage(action="save") requires non-empty "title" and "content".');
        }
        const poolRaw = asTrimmedString(args.pool);
        const pool: JDPool =
          poolRaw === 'protected' || poolRaw === 'practice'
            ? poolRaw
            : (existing?.pool ?? 'practice');
        const explicitKeywords = asStringArray(args.keywords) ?? [];
        const autoKeywords = services.extractJDKeywords(content);
        const mergedKeywords = [...new Set([...explicitKeywords, ...autoKeywords])].slice(0, 24);
        const company = asTrimmedString(args.company) ?? existing?.company ?? '';
        const notes = asTrimmedString(args.notes) ?? existing?.notes;

        const saved = store.saveJD({
          ...(id !== undefined ? { id } : {}),
          title,
          company,
          pool,
          content,
          keywords: mergedKeywords,
          ...(notes !== undefined ? { notes } : {}),
        });
        const jds = store.listJDs();

        return {
          ok: true,
          action: 'save',
          jd: saved,
          jds,
          ...(saved.pool === 'protected'
            ? {
                poolReminder:
                  '[保护池提醒] 该岗位已存入「保护池 (protected)」保险箱：大厂通常有 3~6 个月挂历冷却期，强烈建议先在「练兵池 (practice)」用 v0.1~v0.2 刷够 5 场面试并迭代至 v0.3 后再投递！',
              }
            : {}),
        };
      }

      throw new Error(`Unsupported reversume_jd_manage action: "${action}"`);
    },
  };

  // 5. reversume_write_typst (Compiler Hard-Check Gate)
  const writeTypstTool: DshToolDefinition = {
    name: 'reversume_write_typst',
    description:
      'Compile a one-page Typst resume and stage it as an editable draft. Use action="read_draft" before editing, and action="read_revision" with id and revisionId to read the exact saved source for a submitted application. Compilation and layout failures preserve the draft and committed revisions. Use publish=true only when the user explicitly asks you to save a revision, or dryRun=true to measure layout without writing.',
    parameters: {
      type: 'object',
      required: ['id'],
      properties: {
        action: {
          type: 'string',
          enum: ['write', 'read_draft', 'read_revision'],
          description: 'Defaults to write. Use read_draft for the current editor source, or read_revision for one exact saved revision.',
        },
        id: {
          type: 'string',
          description: 'Version identifier / filename stem (e.g. "v0.1-data-analyst" or "v0.2-retro").',
        },
        revisionId: {
          type: 'string',
          description: 'Required for read_revision. The specific saved revision ID, such as the revisionId recorded on an application.',
        },
        typstCode: {
          type: 'string',
          description:
            'Complete Typst resume source starting with `#import "style.typ": *` and the `// === @reversume-config ===` block.',
        },
        name: {
          type: 'string',
          description: 'Human-readable version label shown in Reversume Studio (e.g. "数据分析实习 V0.1").',
        },
        versionTag: {
          type: 'string',
          description: 'Iteration tag such as "v0.1", "v0.2", or "v0.3" (defaults to tag inferred from id or "v0.1").',
        },
        jdId: {
          type: 'string',
          description: 'Optional target JD ID from .reversume/jds/ that this resume version is tailored for.',
        },
        parentId: {
          type: 'string',
          description: 'Optional previous version ID when evolving e.g. v0.1 -> v0.2 after interview retro.',
        },
        parentRevisionId: {
          type: 'string',
          description: 'Optional saved revision of parentId that this version derives from.',
        },
        notes: {
          type: 'string',
          description: 'Optional tailoring summary or 10-minute interview retro notes.',
        },
        sourceRevisionId: {
          type: 'string',
          description: 'Revision ID returned by read_draft, to detect concurrent changes to the saved resume.',
        },
        expectedDraftToken: {
          type: 'string',
          description: 'Token returned by read_draft. Include it when replacing or publishing an existing draft. Omit this field when no draft exists.',
        },
        publish: {
          type: 'boolean',
          description: 'Save the compiled source as a new revision only when the user explicitly requests that action.',
        },
        dryRun: {
          type: 'boolean',
          description: 'When true, compiles without writing. A compiled multi-page draft returns its overflow verdict and measurements.',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        if (v.action === 'read_revision') {
          return renderTextAndJson(v.ok === true ? '已读取指定的简历修订。' : String(v.message ?? '无法读取该修订。'), value);
        }
        if (v.action === 'read_draft') {
          return renderTextAndJson(
            v.ok !== true ? String(v.message ?? '无法读取草稿。') : v.draft ? '已读取当前草稿。' : '已读取当前修订，尚无草稿。',
            value,
          );
        }
        if (v.ok !== true) {
          const message = typeof v.message === 'string' ? v.message : 'Typst 简历未写入。';
          const formatted = typeof v.formattedDiagnostics === 'string' ? `\n${v.formattedDiagnostics}` : '';
          return renderTextAndJson(
            `[编译门禁拦截] ${message}${formatted}`,
            value,
          );
        }
        const verdictText = typeof v.verdictBanner === 'string' ? v.verdictBanner : String(v.fillPercent ?? '');
        const poolWarn =
          typeof v.protectedPoolWarning === 'string' && v.protectedPoolWarning.length > 0
            ? `\n${v.protectedPoolWarning}`
            : '';
        const status = v.saved === true
          ? 'Typst 编译通过并保存为修订'
          : v.staged === true
            ? 'Typst 编译通过并暂存为草稿，等待保存为修订'
            : 'Typst 编译通过，预览未写入文件';
        return renderTextAndJson(`[编译通过] ${status}：${verdictText}${poolWarn}`, value);
      },
    },
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);

      const rawId = asTrimmedString(args.id);
      if (!rawId) {
        throw new Error('reversume_write_typst requires a non-empty version "id".');
      }
      if (args.action === 'read_revision') {
        const revisionId = asTrimmedString(args.revisionId);
        if (!revisionId) {
          throw new Error('reversume_write_typst action "read_revision" requires "revisionId".');
        }
        const revision = store.readVersion(rawId, revisionId);
        return revision && !revision.meta.draftOnly
          ? { ok: true, action: 'read_revision', revisionId, ...revision }
          : { ok: false, action: 'read_revision', revisionId, message: '找不到该版本的指定修订。' };
      }

      const normalizedId = rawId.replace(/\.typ$/iu, '').replace(/[^a-zA-Z0-9._-\u4e00-\u9fa5]/gu, '-');
      const existingVersion = store.readVersion(rawId) ?? (normalizedId !== rawId ? store.readVersion(normalizedId) : undefined);
      const cleanId = existingVersion?.meta.id ?? normalizedId;
      if (args.action === 'read_draft') {
        if (!existingVersion) {
          return { ok: false, action: 'read_draft', message: '找不到该简历版本。' };
        }
        const draft = store.getDraft(cleanId) ?? null;
        return {
          ok: true,
          action: 'read_draft',
          meta: existingVersion.meta,
          sourceRevisionId: draft?.sourceRevisionId ?? existingVersion.meta.revisionId,
          draft,
          typstCode: draft?.typstCode ?? existingVersion.typstCode,
        };
      }
      if (args.action !== undefined && args.action !== 'write') {
        throw new Error('reversume_write_typst action must be "write", "read_draft", or "read_revision".');
      }
      const typstCode = typeof args.typstCode === 'string' ? args.typstCode : '';
      if (!typstCode.trim()) {
        throw new Error('reversume_write_typst requires non-empty "typstCode".');
      }

      const versionTag = inferVersionTag(
        cleanId,
        asTrimmedString(args.versionTag) ?? existingVersion?.meta.versionTag,
      );
      const versionIdentity = { id: cleanId, versionTag };
      const rejected = {
        ...versionIdentity,
        ok: false,
        saved: false,
        preservedExistingFile: existingVersion !== undefined,
      };
      const dryRun = args.dryRun === true;
      if (!dryRun && existingVersion?.meta.readOnly) {
        return {
          ...rejected,
          errorCode: 'TYPST_READ_ONLY_VERSION',
          message: '这是只读版本。请选用可编辑版本，或先另存为新版本。',
        };
      }
      const sourceRevisionId = asTrimmedString(args.sourceRevisionId) ?? existingVersion?.meta.revisionId;
      const expectedDraftToken = asTrimmedString(args.expectedDraftToken) ?? null;
      const jdId = asTrimmedString(args.jdId) ?? existingVersion?.meta.jdId;
      const linkedJd =
        jdId !== undefined
          ? store.getJD(jdId)
          : (() => {
              const allJds = store.listJDs();
              return allJds.length === 1 ? allJds[0] : undefined;
            })();

      // Step 1: Static anti-mistake lint + Real TypstEngine compilation BEFORE touching disk!
      const preCheckErrors = detectTypstAntiMistakes(typstCode);
      const report = await services.typstEngine.compile(typstCode, {
        workspaceDir: store.workspaceDir,
        includePdf: true,
      });
      exec?.signal?.throwIfAborted();
      const diagnostics = mergeDiagnostics(preCheckErrors, report.diagnostics ?? [])
        .map((diagnostic) => TypstDiagnosticSchema.parse(diagnostic));
      if (!report.ok || diagnostics.some((d) => d.severity === 'error')) {
        return {
          ...rejected,
          errorCode: 'TYPST_HARD_GATE_REJECTED',
          message:
            'Typst 编译失败，未写入文件。请根据行列号及中文提示修复后重试。',
          diagnostics,
          formattedDiagnostics: formatDiagnosticsMarkdown(diagnostics),
        };
      }

      const measured = CompileTelemetrySchema.safeParse({
        ok: true,
        pageCount: report.pageCount,
        fillRatio: report.fillRatio,
        pageHeightsPt: report.pageHeightsPt,
        overflowPt: report.overflowPt,
        compiledAt: report.compiledAt || new Date().toISOString(),
        diagnosticsCount: diagnostics.length,
      });
      if (!measured.success || measured.data.pageCount === 0) {
        return {
          ...rejected,
          errorCode: 'TYPST_INVALID_TELEMETRY',
          message: 'Typst 返回了无效的版面测量数据，未写入文件。',
          diagnostics,
        };
      }
      const telemetry = measured.data;

      const existingVersions = store.listVersions().filter((version) => !version.readOnly && !version.isSnapshot);
      const totalVersionsAfter = existingVersions.some((v) => v.id === cleanId)
        ? existingVersions.length
        : existingVersions.length + 1;

      const verdict = evaluateLayoutVerdict(telemetry, {
        ...(linkedJd !== undefined ? { jdPool: linkedJd.pool } : {}),
        versionTag,
        totalVersions: totalVersionsAfter,
      });

      const protectedPoolWarning = verdict.protectedPoolWarning
        ? `PROTECTED POOL WARNING | ${verdict.protectedPoolWarning}`
        : undefined;
      const layout = {
        pageCount: telemetry.pageCount,
        fillRatio: Number(telemetry.fillRatio.toFixed(4)),
        fillPercent: `${Math.round(telemetry.fillRatio * 100)}%`,
        overflowPt: Number(telemetry.overflowPt.toFixed(2)),
        pageHeightsPt: telemetry.pageHeightsPt,
        pdfByteLength: report.pdfBytes?.byteLength ?? 0,
        verdict: {
          ...verdict,
          ...(protectedPoolWarning !== undefined ? { protectedPoolWarning } : {}),
        },
        verdictBanner: verdict.summaryZh,
        ...(protectedPoolWarning !== undefined ? { protectedPoolWarning } : {}),
        diagnostics,
      };

      if (!dryRun && verdict.kind === 'overflow') {
        return {
          ...rejected,
          ...layout,
          errorCode: 'TYPST_LAYOUT_GATE_REJECTED',
          message: `简历超出一页，未更新草稿或修订。${verdict.summaryZh}`,
        };
      }

      const accepted = { ...versionIdentity, ...layout, ok: true };
      if (dryRun) {
        return { ...accepted, saved: false, meta: existingVersion?.meta };
      }

      const suppliedParentId = asTrimmedString(args.parentId);
      const parentId = suppliedParentId ?? existingVersion?.meta.parentId;
      const parentRevisionId = asTrimmedString(args.parentRevisionId);
      if (parentRevisionId !== undefined && (!parentId || !store.readVersion(parentId, parentRevisionId))) {
        throw new Error('找不到新版本所基于的简历修订。');
      }
      const notes = asTrimmedString(args.notes) ?? existingVersion?.meta.notes;
      const name =
        asTrimmedString(args.name) ??
        existingVersion?.meta.name ??
        (linkedJd ? `${linkedJd.title} (${versionTag.toUpperCase()})` : cleanId);
      const metaPatch = {
        name,
        versionTag,
        ...(linkedJd?.id !== undefined ? { jdId: linkedJd.id } : jdId !== undefined ? { jdId } : {}),
        ...(parentId !== undefined ? { parentId } : {}),
        ...(parentRevisionId !== undefined || (suppliedParentId && suppliedParentId !== existingVersion?.meta.parentId)
          ? { parentRevisionId }
          : {}),
        ...(notes !== undefined ? { notes } : {}),
      };
      try {
        if (!existingVersion && (sourceRevisionId || store.readVersion(cleanId))) {
          throw new VersionConflictError('版本在编译期间发生变化，请重新读取再试。');
        }
        if (existingVersion && sourceRevisionId !== store.readVersion(cleanId)?.meta.revisionId) {
          throw new VersionConflictError('当前版本已有新修订，请重新读取后编辑。');
        }
        if (args.publish === true) {
          const meta = store.saveVersion(cleanId, typstCode, {
            ...metaPatch,
            ...(existingVersion?.meta.draftOnly ? { draftOnly: undefined } : {}),
            lastCompile: telemetry,
          }, {
            sourceRevisionId,
            expectedDraftToken,
          });
          return { ...accepted, saved: true, meta };
        }

        const base = existingVersion?.meta ?? store.saveVersion(cleanId, store.loadBlankTypst(), {
          ...metaPatch,
          draftOnly: true,
        }, {
          expectedDraftToken,
        });
        const revisionId = sourceRevisionId ?? base.revisionId;
        if (!revisionId) {
          throw new Error('缺少草稿基于的修订 ID，无法暂存。');
        }
        const draft = store.saveDraft(cleanId, revisionId, typstCode, expectedDraftToken);
        return {
          ...accepted,
          saved: false,
          staged: true,
          meta: base,
          sourceRevisionId: draft.sourceRevisionId,
          draftToken: draft.token,
        };
      } catch (err) {
        if (err instanceof VersionConflictError || err instanceof ReadOnlyVersionError) {
          return {
            ...rejected,
            errorCode: 'TYPST_DRAFT_CONFLICT',
            message: `${err.message} 请先用 read_draft 读取最新源码，再继续修改。`,
          };
        }
        throw err;
      }
    },
  };

  // 6. reversume_application_manage
  const applicationManageTool: DshToolDefinition = {
    name: 'reversume_application_manage',
    description:
      'List application funnel metrics & records, create/update job applications (with optional 1-click markAppliedNow timestamping), advance interview stages with timestamped timeline entries, or delete records in .reversume/applications.jsonl.',
    parameters: {
      type: 'object',
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'save', 'advance', 'delete'],
          description: 'Operation to run on .reversume/applications.jsonl.',
        },
        id: {
          type: 'string',
          description:
            'Application record ID (required for advance/delete; optional on save to update an existing record).',
        },
        jdId: {
          type: 'string',
          description: 'Optional linked JD ID from .reversume/jds/.',
        },
        company: {
          type: 'string',
          description: 'Company name (required when creating a new record via action="save").',
        },
        roleTitle: {
          type: 'string',
          description: 'Target role title (required when creating a new record via action="save").',
        },
        pool: {
          type: 'string',
          enum: ['practice', 'protected'],
          description: '"practice" (练兵池) or "protected" (保护池). Defaults to "practice".',
        },
        versionId: {
          type: 'string',
          description: 'Resume version ID used for this application. Required when starting a submission unless already linked.',
        },
        revisionId: {
          type: 'string',
          description: 'Specific committed revision used to submit. If omitted on first submission, pins the currently bound or latest saved revision.',
        },
        versionTag: {
          type: 'string',
          description: 'Optional resume version tag (e.g. "v0.1", "v0.2", "v0.3").',
        },
        channel: {
          type: 'string',
          description: 'Application channel (e.g. "Boss 直聘", "实习僧", "牛客网", "官网网申", "内推").',
        },
        status: {
          type: 'string',
          enum: [...APPLICATION_STATUSES],
          description:
            'Application status: planned | applied | viewed | interviewing | offer | rejected.',
        },
        appliedAt: {
          type: 'string',
          description: 'Optional ISO timestamp for when the resume was submitted.',
        },
        markAppliedNow: {
          type: 'boolean',
          description:
            'When true on action="save", marks status as "applied", stamps appliedAt, and appends an "已投递" timeline entry.',
        },
        interviewStage: {
          type: 'string',
          description: 'Current interview stage label (e.g. "笔试", "一面", "二面", "HR 面").',
        },
        nextInterviewAt: {
          type: 'string',
          description: 'Optional scheduled time string for the next interview.',
        },
        note: {
          type: 'string',
          description: 'Milestone note appended to timeline when action="advance".',
        },
        notes: {
          type: 'string',
          description: 'General application notes when action="save".',
        },
        at: {
          type: 'string',
          description: 'Optional ISO timestamp for the timeline entry when action="advance".',
        },
        cwd: {
          type: 'string',
          description: 'Optional workspace directory override.',
        },
      },
    },
    output: {
      schema: OPEN_JSON_OBJECT_SCHEMA,
      render: (_args, value) => {
        const v = asRecord(value);
        const action = String(v.action ?? 'list');
        const funnel = asRecord(v.funnel);
        const total = String(funnel.total ?? (Array.isArray(v.applications) ? v.applications.length : 0));
        const applied = String(funnel.appliedCount ?? 0);
        const interviewing = String(funnel.interviewCount ?? 0);
        const offers = String(funnel.offerCount ?? 0);
        return renderTextAndJson(
          `[投递看板] 投递进度管理 (${action}) — 共 ${total} 条（已投 ${applied} / 进面 ${interviewing} / Offer ${offers}）`,
          value,
        );
      },
    },
    isConcurrencySafe: (rawArgs) => {
      const action = asTrimmedString(asRecord(rawArgs).action);
      return action === 'list';
    },
    async execute(rawArgs, exec) {
      exec?.signal?.throwIfAborted();
      const args = asRecord(rawArgs);
      const store = resolveStore(ctx, services, args, exec);
      const action = asTrimmedString(args.action) ?? 'list';

      const buildFunnel = (apps: ReturnType<WorkspaceStoreContract['listApplications']>) => {
        const byStatus: Record<ApplicationStatus, number> = {
          planned: 0,
          applied: 0,
          viewed: 0,
          interviewing: 0,
          offer: 0,
          rejected: 0,
        };
        const byPool: Record<JDPool, number> = {
          practice: 0,
          protected: 0,
        };
        for (const app of apps) {
          byStatus[app.status] = (byStatus[app.status] ?? 0) + 1;
          byPool[app.pool] = (byPool[app.pool] ?? 0) + 1;
        }
        const appliedCount = apps.filter((app) => hasSubmittedApplication(app.status, app)).length;
        const interviewCount = byStatus.interviewing + byStatus.offer;
        const offerCount = byStatus.offer;
        return {
          total: apps.length,
          byStatus,
          byPool,
          appliedCount,
          interviewCount,
          offerCount,
          interviewRate:
            appliedCount > 0 ? Number((interviewCount / appliedCount).toFixed(3)) : 0,
        };
      };

      const parseStatus = (raw: unknown): ApplicationStatus | undefined => {
        const s = asTrimmedString(raw);
        if (!s) return undefined;
        return (APPLICATION_STATUSES as readonly string[]).includes(s)
          ? (s as ApplicationStatus)
          : undefined;
      };

      if (action === 'list') {
        const applications = store.listApplications();
        return {
          ok: true,
          action: 'list',
          funnel: buildFunnel(applications),
          applications,
        };
      }

      if (action === 'save') {
        store.ensureInitialized({ seedStarter: false });
        const id = asTrimmedString(args.id);
        const existing = id ? store.getApplication(id) : undefined;
        const company = asTrimmedString(args.company) ?? existing?.company;
        const roleTitle = asTrimmedString(args.roleTitle) ?? existing?.roleTitle;
        if (!company || !roleTitle) {
          throw new Error(
            'reversume_application_manage(action="save") requires non-empty "company" and "roleTitle".',
          );
        }
        const poolRaw = asTrimmedString(args.pool);
        const pool: JDPool =
          poolRaw === 'protected' || poolRaw === 'practice'
            ? poolRaw
            : (existing?.pool ?? 'practice');
        const status = parseStatus(args.status);
        const jdId = asTrimmedString(args.jdId);
        const versionId = asTrimmedString(args.versionId);
        const revisionId = asTrimmedString(args.revisionId);
        const versionTag = asTrimmedString(args.versionTag);
        const channel = asTrimmedString(args.channel);
        const appliedAt = asTrimmedString(args.appliedAt);
        const interviewStage = asTrimmedString(args.interviewStage);
        const nextInterviewAt = asTrimmedString(args.nextInterviewAt);
        const notes = asTrimmedString(args.notes);

        const markAppliedNow = args.markAppliedNow === true;
        const binding = startsSubmission(existing, status, markAppliedNow, { appliedAt })
          ? await compileSubmissionRevision(
              services.typstEngine,
              store,
              versionId ?? existing?.versionId,
              revisionId ?? (versionId === undefined || versionId === existing?.versionId ? existing?.revisionId : undefined),
            )
          : undefined;
        exec?.signal?.throwIfAborted();
        const saved = store.saveApplication(
          {
            ...(id !== undefined ? { id } : {}),
            ...(jdId !== undefined ? { jdId } : {}),
            company,
            roleTitle,
            pool,
            ...(versionId !== undefined ? { versionId } : {}),
            ...(revisionId !== undefined ? { revisionId } : {}),
            ...(versionTag !== undefined ? { versionTag } : {}),
            ...(channel !== undefined ? { channel } : {}),
            ...(status !== undefined ? { status } : {}),
            ...(appliedAt !== undefined ? { appliedAt } : {}),
            ...(interviewStage !== undefined ? { interviewStage } : {}),
            ...(nextInterviewAt !== undefined ? { nextInterviewAt } : {}),
            ...(notes !== undefined ? { notes } : {}),
            ...binding,
          },
          { markAppliedNow },
        );
        const applications = store.listApplications();
        return {
          ok: true,
          action: 'save',
          application: saved,
          funnel: buildFunnel(applications),
          applications,
        };
      }

      if (action === 'advance') {
        const id = asTrimmedString(args.id);
        if (!id) {
          throw new Error('reversume_application_manage(action="advance") requires "id".');
        }
        const status = parseStatus(args.status);
        const revisionId = asTrimmedString(args.revisionId);
        const interviewStage = asTrimmedString(args.interviewStage);
        const nextInterviewAt = asTrimmedString(args.nextInterviewAt);
        const note = asTrimmedString(args.note);
        const at = asTrimmedString(args.at);

        const existing = store.getApplication(id);
        const binding = existing && startsSubmission(existing, status)
          ? await compileSubmissionRevision(services.typstEngine, store, existing.versionId, revisionId ?? existing.revisionId)
          : undefined;
        exec?.signal?.throwIfAborted();
        const updated = store.advanceApplication({
          id,
          ...(status !== undefined ? { status } : {}),
          ...(binding?.revisionId !== undefined ? { revisionId: binding.revisionId } : revisionId !== undefined ? { revisionId } : {}),
          ...(interviewStage !== undefined ? { interviewStage } : {}),
          ...(nextInterviewAt !== undefined ? { nextInterviewAt } : {}),
          ...(note !== undefined ? { note } : {}),
          ...(at !== undefined ? { at } : {}),
        });
        const applications = store.listApplications();
        if (!updated) {
          return {
            ok: false,
            action: 'advance',
            error: `Application "${id}" not found.`,
            funnel: buildFunnel(applications),
            applications,
          };
        }
        return {
          ok: true,
          action: 'advance',
          application: updated,
          funnel: buildFunnel(applications),
          applications,
        };
      }

      if (action === 'delete') {
        const id = asTrimmedString(args.id);
        if (!id) {
          throw new Error('reversume_application_manage(action="delete") requires "id".');
        }
        const deleted = store.deleteApplication(id);
        const applications = store.listApplications();
        return {
          ok: true,
          action: 'delete',
          deleted,
          id,
          funnel: buildFunnel(applications),
          applications,
        };
      }

      throw new Error(`Unsupported reversume_application_manage action: "${action}"`);
    },
  };

  const definitions = [
    importDocTool,
    xplibQueryTool,
    xplibUpsertTool,
    jdManageTool,
    writeTypstTool,
    applicationManageTool,
  ];
  return definitions.map<DshToolDefinition>((definition) => ({
    ...definition,
    async execute(args, exec) {
      return toToolJsonValue(await definition.execute(args, exec));
    },
  }));
}

/**
 * Register all model-facing Reversume tools on `ctx.tools`.
 */
export function registerReversumeTools(
  ctx: ToolsHostContext,
  services: ReversumeHostServices,
): () => void {
  const toolsService =
    typeof ctx?.get === 'function'
      ? (ctx.get('tools') as ToolsServiceLike | undefined)
      : ctx?.tools;
  if (!toolsService || typeof toolsService.register !== 'function') {
    return () => {};
  }

  const definitions = createReversumeToolDefinitions(ctx, services);
  const disposers = definitions.map((def) => toolsService.register(def));

  return () => {
    for (const dispose of disposers) {
      dispose?.();
    }
  };
}
