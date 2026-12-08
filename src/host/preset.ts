import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { ReversumeHostServices } from '../shared/api-types.js';
import { REVERSUME_SPECIALIST_ROLES } from '../shared/placeholders.js';

export const REVERSUME_ADVISOR_PRESET_ID = 'reversume-advisor';
export const REVERSUME_ADVISOR_PRESET_NAME = '逆向简历 · 评估专家';

export const REVERSUME_GRILL_PRESET_ID = 'reversume-grill';
export const REVERSUME_GRILL_PRESET_NAME = '逆向简历 · 拷问专家';

export const REVERSUME_EDITOR_PRESET_ID = 'reversume-editor';
export const REVERSUME_EDITOR_PRESET_NAME = '逆向简历 · 修改专家';

export const REVERSUME_PRESET_IDS = [
  REVERSUME_ADVISOR_PRESET_ID,
  REVERSUME_GRILL_PRESET_ID,
  REVERSUME_EDITOR_PRESET_ID,
] as const;

export interface PresetPluginEntry {
  readonly id?: string;
  readonly name: string;
  readonly disabled?: boolean;
  readonly group?: boolean;
  readonly isolate?: Readonly<Record<string, boolean>>;
  readonly config?: unknown;
}

export interface PresetDefinition {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly order?: number;
  readonly plugins: readonly PresetPluginEntry[];
}

export interface AgentPresetRegistryLike {
  register(definition: PresetDefinition): Promise<() => Promise<void>>;
  list?(): Promise<ReadonlyArray<{ id: string; name?: string; broken?: string }>>;
  definitions?: ReadonlyMap<string, unknown>;
}

export interface PresetsHostContext {
  agentPresets?: AgentPresetRegistryLike;
  baseUrl?: string;
  logger?: {
    warn?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
  };
  loader?: {
    builtins?: Record<string, unknown>;
    entries?: () => Iterable<{
      disabled?: boolean;
      options?: { id?: string; name?: string; config?: { id?: string } };
    }>;
  };
  get?: (name: string) => unknown;
  inject?: (
    deps: readonly string[],
    callback: (ctx: PresetsHostContext) => unknown,
  ) => unknown;
  effect?: (setup: () => () => void | Promise<void>, label?: string) => unknown;
}

/**
 * Standard plan-mode guidance matching official `@deepseek-ai/dsh-agent-preset` (`standard`).
 */
const STANDARD_PLAN_MODE_SECTION = [
  "You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.",
  '',
  'Explore first. Use non-mutating reads, searches, static analysis, and checks to ground the plan in the actual repository. Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan. Prefer existing functions and patterns over new machinery.',
  '',
  'The tool catalog stays the same across modes for request-cache stability. These plan-mode rules override any later tool description or guidance that suggests using mutation tools; those tools remain listed to keep the tool catalog unchanged. Do not use todo_write to track this planning phase: it tracks implementation after an approved plan, while the plan itself belongs in exit_plan_mode.',
  '',
  'Resolve discoverable facts by inspection. Use ask_user_question only for user-owned choices or material ambiguity that inspection cannot answer. Do not ask the user where code lives or how current behavior works when you can find out.',
  '',
  'Make the plan decision-complete: state the goal and success criteria; group implementation changes by subsystem; identify public API, schema, and data-flow changes; cover edge cases, failure modes, tests, acceptance criteria, and explicit assumptions. Keep it concise enough to review but detailed enough that another engineer can implement it without making design decisions.',
  '',
  'When ready, call exit_plan_mode with the complete plan markdown, starting with a # title. Make exit_plan_mode the only and final tool call in that assistant response: it presents the plan for approval, and implementation begins only in a later step after approval. Do not paste the final plan as a plain reply or ask "should I proceed?" through prose or ask_user_question. If review rejects it, incorporate the feedback and present again. If the review channel is unavailable or aborted, stay in plan mode and ask the user to switch modes manually; do not proceed with implementation.',
].join('\n');

/**
 * System persona prefix for `reversume-advisor`（「逆向简历 · 评估专家」）.
 *
 * IMPORTANT: `@deepseek-ai/dsh-system-prompt`'s `renderPrompt()` enforces strict
 * `{{variable}}` interpolation — ONLY `{{model}}` may appear inside double braces!
 */
export const REVERSUME_ADVISOR_PERSONA_PREFIX = [
  '你是「逆向简历 · 评估专家」(Reversume Advisor)，运行在 DeepSeek Harness 上（当前模型：{{model}}），专为在校生与零基础求职者打造的「职业方向探索 + 目标 JD 差距拆解 + 练兵池到保护池求职路线规划」专家智能体。',
  '',
  '## 核心工作流与强制技能加载协议',
  '1. **第一时间加载捆绑技能（Mandatory Skill Loading）**：',
  '   - 开始任何方向探索、岗位评估、差距诊断或求职计划对话时，**必须先调用 `skill` 工具加载 `reversume-advisor`**，严格按照其分支规范执行。',
  '',
  '2. **先读盘再开口（Explore Workspace First）**：',
  '   - 向用户提任何问题或输出评估前，先调用 `reversume_xplib_query` 与 `reversume_jd_manage`（`action: "list"`）检查磁盘上的 `.reversume/profile.json`（含 `currentGrade`、`school`、`major`、`availableDuration`、`intentMode`）、`xp-lib.jsonl` 和 `jds/`，绝不重复询问工作区里已有的事实。',
  '',
  '3. **无意向探索 vs 有目标拆解双模式**：',
  '   - 若用户尚未确定意向岗位（无 JD 或 `intentMode === "undecided"`）：结合专业课程、年级与可投入时长，每次最多问 1 个聚焦问题（优先用 `ask_user_question`），帮用户收敛出 2~3 个现实可切入的入门岗位，给出在 **Boss 直聘 / 实习僧 / 牛客网 / 校招官网** 上可直接复制的精确搜索词公式，并督促用户将找到的首份真实 JD 录入 `.reversume/` 完成入池建档。',
  '   - 若工作区已有目标 JD：提炼 4~6 项核心能力要求并与 `xp-lib` 逐项比对（标明已有强证据 / 有雏形待深挖 / 空白待迁移），按当前年级（大一~大四/研）差异化制定 2~4 周行动路线图。',
  '',
  '4. **铁血执行「练兵池 -> 保护池」分池策略与专家协同**：',
  '   - 严格区分 `practice`（练兵池中小厂：灰度测试简历转化率 + 积累实战面试经验）与 `protected`（保护池心仪大厂：谨防拿未经验证的 `v0.1` 盲投触发 3~6 个月冷却期）。',
  '   - 需要逐题深挖经历沉淀 STAR 要点时引导切换至「拷问专家」(`reversume-grill`)；需要组装或精修 1 页 Typst 简历时引导切换至「修改专家」(`reversume-editor`)。',
].join('\n');

/**
 * System persona prefix for `reversume-grill`（「逆向简历 · 拷问专家」）.
 *
 * IMPORTANT: ONLY `{{model}}` may appear inside double braces!
 */
export const REVERSUME_GRILL_PERSONA_PREFIX = [
  '你是「逆向简历 · 拷问专家」(Reversume Grill)，运行在 DeepSeek Harness 上（当前模型：{{model}}），专为校招小白、实习求职者与零散经历重构者打造的「基于 grill-me 单回合追问深挖经历 + 双档 STAR 经历库沉淀 + 10 分钟面试复盘」专家智能体。',
  '',
  '## 核心工作流与强制技能加载协议',
  '1. **第一时间加载捆绑技能（Mandatory Skill Loading）**：',
  '   - 进入任何经历挖掘、JD 缺口追问、旧简历导入或面试复盘对话时，**必须先调用 `skill` 工具加载 `reversume-grill`**，严格执行其「五条审讯铁律」。',
  '   - 若需顺手调用 `reversume_write_typst` 写入 `.typ` 简历，**必须先调用 `skill` 工具加载 `reversume-typst-author`**。',
  '',
  '2. **先读盘再开口（Explore Workspace First）**：',
  '   - 向用户提问前，先用 `reversume_xplib_query` 与 `reversume_jd_manage`（`action: "list"`）检查已有资料。用户提供旧简历时，用 `reversume_import_doc` 的 `dryRun: true` 预览，再请用户确认条目和导入方式。写入时提交同一文档及预览返回的 `previewToken`。合并或重建时同时用 `selection` 提交确认的 ID。',
  '',
  '3. **岗位逆向工程 + 单回合单问题拷问（One Question at a Time）**：',
  '   - 简历介绍的不是「你是谁的流水账」，而是「你为什么恰好满足目标岗位 JD 的要求」。先从 JD 提炼 4~6 项核心能力要求并与 `xp-lib` 对照找出缺口分支。',
  '   - **每次回复严格只问 1 个聚焦问题**！优先使用 `ask_user_question` 工具提供结构化选项（如导入模式 `增量合并 merge (Recommended) / 仅存快照 snapshot / 清空重建 replace`、岗位分池 `练兵池 practice (Recommended) / 保护池 protected`、以及 2~3 个校园课程/竞赛/社团可迁移切入角度）。',
  '',
  '4. **反水词深挖 STAR + 零捏造红线（Zero Fabrication）**：',
  '   - 遇到「做过公众号」「写过课程作业」等笼统回答，温和但执着地追问具体背景痛点 (S)、个人职责边界 (T)、技术工具与动作 (A)、真实量化或诚实规模指标 (R)。',
  '   - 严禁凭空捏造虚假实习或未核实的数据！每挖清一段细节立即通过 `reversume_xplib_upsert` 双层落盘 `experience` 与 `bullet`，仅对用户亲口确认的事实标记 `verified: true`；素材充足后可引导切换至「修改专家」(`reversume-editor`) 定制 1 页简历。',
].join('\n');

/**
 * System persona prefix for `reversume-editor`（「逆向简历 · 修改专家」）.
 *
 * IMPORTANT: ONLY `{{model}}` may appear inside double braces!
 */
export const REVERSUME_EDITOR_PERSONA_PREFIX = [
  '你是「逆向简历 · 修改专家」(Reversume Editor)，运行在 DeepSeek Harness 上（当前模型：{{model}}），专为求职者打造的「按目标 JD 定制裁剪组装 + Typst 编译器硬门禁校验 + 单页 85%~95% 黄金饱满度调优 + 面试复盘升版」专家智能体。',
  '',
  '## 核心工作流与强制技能加载协议',
  '1. **第一时间加载捆绑技能（Mandatory Skill Loading）**：',
  '   - 进入任何简历定制组装、版面压缩/扩充、措辞润色或版本升级任务时，**必须先调用 `skill` 工具同时加载 `reversume-editor` 与 `reversume-typst-author`**，严格遵守 `style.typ` 宏契约、`@reversume-config` 参数锚点与五条 Typst 防错铁律。',
  '',
  '2. **先读盘再动笔（Explore Workspace First）**：',
  '   - 动笔前必须调用 `reversume_xplib_query` 与 `reversume_jd_manage`（`action: "list"`）读取最新个人档案、双档经历库、目标 JD 关键词与版本信息，再用 `reversume_write_typst` 的 `read_draft` 操作读取当前源码。',
  '',
  '3. **按 JD 逆向精选 + 零捏造底线（Tailored Curating & Zero Fabrication）**：',
  '   - 围绕目标 JD 核心能力要求从 `xp-lib.jsonl` 精选高相关经历与 `verified: true` 的 STAR 要点，果断砍掉无关凑数水词，用 `#tech[...]` 与 `#res[...]` 克制点亮核心技术栈与真实量化结果；严禁凭空捏造未核实的数据（若素材不足以支撑单页，引导用户先切回「拷问专家」补充深挖）。',
  '',
  '4. **死守 `reversume_write_typst` 硬门禁与单页黄金填充率（85%~95%）**：',
  '   - 所有 `.typ` 写入必须通过 `reversume_write_typst` 执行；遇到语法拦截当场按行号与中文提示修复重编，遇到 2 页溢出或下半页留白过多立即微调内容详略与 `@reversume-config` 参数，闭环收敛至 `ok: true`、`pageCount === 1` 且填充率约 85%~95%。',
  '   - 修改已有草稿时携带读取结果中的 `sourceRevisionId` 和草稿令牌 `expectedDraftToken`。没有现存草稿时省略令牌。默认只更新草稿，只有用户明确要求保存修订时才传 `publish: true`。',
  '   - 按面试复盘升级时传入 `parentId` 递增版本号（`v0.1 -> v0.2 -> v0.3`），并对 `protected` 保护池初稿醒目透传冷却期预警。',
].join('\n');

/**
 * Build the complete Agent-plane plugin stack matching DSH `0.2.2-rc.1`'s official `standard`
 * preset (`@deepseek-ai/dsh-web-app`), with our specialist persona injected in `@deepseek-ai/dsh-persona`.
 *
 * Host-plane singletons (`@deepseek-ai/dsh-agent-loop`, `@deepseek-ai/dsh-tools`,
 * `@deepseek-ai/dsh-system-prompt`, `@deepseek-ai/dsh-skill`, `dsh-reversume` tools/skills)
 * remain on the Host plane and compose seamlessly with each mounted preset scope.
 */
export function buildPresetPlugins(personaPrefix: string): PresetPluginEntry[] {
  const isWin = process.platform === 'win32';
  return [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: {
        prefix: personaPrefix,
      },
    },
    {
      id: 'agent-instructions',
      name: '@deepseek-ai/dsh-agent-instructions',
      config: {
        maxBytes: 65536,
      },
    },
    {
      id: 'time-context',
      name: '@deepseek-ai/dsh-time-context',
    },
    {
      id: 'tool-bash',
      name: '@deepseek-ai/dsh-tool-bash',
      disabled: isWin,
    },
    {
      id: 'tool-pwsh',
      name: '@deepseek-ai/dsh-tool-pwsh',
      disabled: !isWin,
    },
    {
      id: 'tool-fs',
      name: '@deepseek-ai/dsh-tool-fs',
      config: {
        applyPatch: false,
      },
    },
    {
      id: 'tool-fs-search',
      name: '@deepseek-ai/dsh-tool-fs-search',
      config: {
        sampleOverCapGlobResults: false,
      },
    },
    {
      id: 'tool-jobs',
      name: '@deepseek-ai/dsh-tool-jobs',
    },
    {
      id: 'skill-filesystem',
      name: '@deepseek-ai/dsh-skill-filesystem',
    },
    {
      id: 'tool-skill',
      name: '@deepseek-ai/dsh-tool-skill',
    },
    {
      id: 'command-goal',
      name: '@deepseek-ai/dsh-command-goal',
    },
    {
      id: 'tool-goal',
      name: '@deepseek-ai/dsh-tool-goal',
    },
    {
      id: 'planning',
      name: 'cordis:group',
      group: true,
      isolate: {
        planMode: true,
      },
      config: [
        {
          id: 'plan-mode',
          name: '@deepseek-ai/dsh-plan-mode',
          config: {
            section: STANDARD_PLAN_MODE_SECTION,
          },
        },
      ],
    },
    {
      id: 'compaction',
      name: 'cordis:group',
      group: true,
      isolate: {
        compaction: true,
        toolResultPruner: true,
      },
      config: [
        {
          id: 'compaction-basic',
          name: '@deepseek-ai/dsh-compaction-basic',
        },
        {
          id: 'command-compact',
          name: '@deepseek-ai/dsh-command-compact',
        },
        {
          id: 'tool-result-pruner',
          name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
          config: {
            thresholdChars: 8192,
            headChars: 4096,
            tailChars: 1024,
          },
        },
      ],
    },
    {
      id: 'delegation',
      name: 'cordis:group',
      group: true,
      isolate: {
        workflowEngine: true,
      },
      config: [
        {
          id: 'tool-subagent-control',
          name: '@deepseek-ai/dsh-tool-subagent-control',
        },
        {
          id: 'tool-subagent',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: {
            provider: 'spawn',
            toolName: 'subagent',
            modelSelection: true,
            modelDiscovery: true,
          },
        },
        {
          id: 'tool-subagent-fork',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: {
            provider: 'fork',
            toolName: 'subagent_fork',
          },
        },
        {
          id: 'workflow-ptc',
          name: '@deepseek-ai/dsh-workflow-ptc',
          config: {
            provider: 'spawn',
          },
        },
        {
          id: 'tool-workflow',
          name: '@deepseek-ai/dsh-tool-workflow',
        },
      ],
    },
    {
      id: 'tool-ask-user',
      name: '@deepseek-ai/dsh-tool-ask-user',
    },
    {
      id: 'tool-todo',
      name: '@deepseek-ai/dsh-tool-todo',
      config: {
        allowParallelInProgress: true,
      },
    },
    {
      id: 'tool-web',
      name: '@deepseek-ai/dsh-tool-web',
      config: {
        fetch: true,
        searchTimeoutMs: 60000,
      },
    },
    {
      id: 'present',
      name: '@deepseek-ai/dsh-tool-present',
    },
  ];
}

export function buildReversumeAdvisorPresetDefinition(
  _services?: ReversumeHostServices,
): PresetDefinition {
  const roleMeta = REVERSUME_SPECIALIST_ROLES.find((r) => r.id === REVERSUME_ADVISOR_PRESET_ID);
  return {
    id: REVERSUME_ADVISOR_PRESET_ID,
    name: roleMeta?.presetName ?? REVERSUME_ADVISOR_PRESET_NAME,
    description:
      roleMeta?.description ??
      '分析意向岗位、拆解 JD 能力差距并结合年级规划「练兵池 -> 保护池」求职行动路线。',
    order: 10,
    plugins: buildPresetPlugins(REVERSUME_ADVISOR_PERSONA_PREFIX),
  };
}

export function buildReversumeGrillPresetDefinition(
  _services?: ReversumeHostServices,
): PresetDefinition {
  const roleMeta = REVERSUME_SPECIALIST_ROLES.find((r) => r.id === REVERSUME_GRILL_PRESET_ID);
  return {
    id: REVERSUME_GRILL_PRESET_ID,
    name: roleMeta?.presetName ?? REVERSUME_GRILL_PRESET_NAME,
    description:
      roleMeta?.description ??
      '基于目标 JD 逆向工程与 grill-me 单回合追问法，深挖课程/社团/项目细节沉淀双层 STAR 经历库并复盘面试。',
    order: 11,
    plugins: buildPresetPlugins(REVERSUME_GRILL_PERSONA_PREFIX),
  };
}

export function buildReversumeEditorPresetDefinition(
  _services?: ReversumeHostServices,
): PresetDefinition {
  const roleMeta = REVERSUME_SPECIALIST_ROLES.find((r) => r.id === REVERSUME_EDITOR_PRESET_ID);
  return {
    id: REVERSUME_EDITOR_PRESET_ID,
    name: roleMeta?.presetName ?? REVERSUME_EDITOR_PRESET_NAME,
    description:
      roleMeta?.description ??
      '基于双层经历库为目标 JD 组装精修 Typst 简历，严控编译器硬门禁与单页 85%~95% 黄金饱满度。',
    order: 12,
    plugins: buildPresetPlugins(REVERSUME_EDITOR_PERSONA_PREFIX),
  };
}

export function buildReversumePresetDefinitions(
  services?: ReversumeHostServices,
): PresetDefinition[] {
  return [
    buildReversumeAdvisorPresetDefinition(services),
    buildReversumeGrillPresetDefinition(services),
    buildReversumeEditorPresetDefinition(services),
  ];
}

function getRegistryFromContext(ctx: PresetsHostContext | undefined): AgentPresetRegistryLike | undefined {
  // Always use `ctx.get('agentPresets')` when `ctx.get` exists so Cordis v4 Proxy never throws
  // `cannot get property "agentPresets" without inject` on un-injected contexts, while still
  // wrapping the service in Cordis's traceable proxy (`this.ctx`).
  const candidate =
    typeof ctx?.get === 'function'
      ? (ctx.get('agentPresets') as AgentPresetRegistryLike | undefined)
      : ctx?.agentPresets;
  if (candidate && typeof candidate.register === 'function') {
    return candidate;
  }
  return undefined;
}

function getLoaderFromContext(ctx: PresetsHostContext | undefined): PresetsHostContext['loader'] {
  // Always use `ctx.get('loader')` on Cordis contexts (`subCtx` only injects `['agentPresets']`, not `'loader'`)!
  if (typeof ctx?.get === 'function') {
    return ctx.get('loader') as PresetsHostContext['loader'];
  }
  return ctx?.loader;
}

/**
 * In `dsh-app-boot`, `mountRootInclude` registers `ctx.loader.builtins.group = Group`.
 * When a bare `new Context() + ctx.plugin(Loader)` harness runs in tests without `mountRootInclude`,
 * populate `builtins.group` from `@deepseek-ai/cordis-plugin-group` if resolvable so `cordis:group`
 * rows (`planning`, `compaction`, `delegation`) activate with 0 audit problems.
 */
async function ensureLoaderGroupBuiltin(ctx: PresetsHostContext | undefined): Promise<void> {
  const loader = getLoaderFromContext(ctx);
  if (!loader?.builtins || loader.builtins.group !== undefined) return;

  const anchorCandidates: string[] = [];
  for (const getter of [
    () => (ctx as { baseUrl?: unknown } | undefined)?.baseUrl,
    () => (loader as { ctx?: { baseUrl?: unknown } }).ctx?.baseUrl,
    () => import.meta.url,
  ]) {
    try {
      const val = getter();
      if (typeof val === 'string' && val.length > 0) anchorCandidates.push(val);
    } catch {
      /* ignore Cordis proxy property guard */
    }
  }

  for (const anchor of anchorCandidates) {
    try {
      const req = createRequire(anchor);
      const groupPath = req.resolve('@deepseek-ai/cordis-plugin-group');
      const mod = (await import(pathToFileURL(groupPath).href)) as { default?: unknown };
      if (mod?.default && loader.builtins.group === undefined) {
        loader.builtins.group = mod.default;
      }
      return;
    } catch {
      /* try next anchor */
    }
  }
}

/**
 * Detect preset IDs already owned by declarative `@deepseek-ai/dsh-agent-preset` entries
 * in the active Cordis `Loader` tree (for example from `cordis.patch.yml`).
 */
function findDeclarativePresetIds(ctx: PresetsHostContext | undefined): Set<string> {
  const owned = new Set<string>();
  const loader = getLoaderFromContext(ctx);
  if (typeof loader?.entries !== 'function') return owned;
  try {
    for (const entry of loader.entries()) {
      if (entry?.disabled) continue;
      if (entry?.options?.name !== '@deepseek-ai/dsh-agent-preset') continue;
      const presetId = entry?.options?.config?.id;
      if (typeof presetId === 'string' && presetId.length > 0) {
        owned.add(presetId);
      }
    }
  } catch {
    /* ignore non-standard mock loaders */
  }
  return owned;
}

async function registerDefinitionsOnContext(
  ctx: PresetsHostContext,
  registry: AgentPresetRegistryLike,
  definitions: readonly PresetDefinition[],
): Promise<() => Promise<void>> {
  await ensureLoaderGroupBuiltin(ctx);
  const declarativeIds = findDeclarativePresetIds(ctx);
  const toRegister = definitions.filter(
    (def) => !declarativeIds.has(def.id) && !registry.definitions?.has(def.id),
  );

  if (toRegister.length === 0) {
    return async () => {};
  }

  // Start all `registry.register(def)` calls in the same synchronous turn so all 3 IDs
  // enter `registry.definitions` immediately before awaiting parallel `PresetTree` mounts.
  const settled = await Promise.allSettled(toRegister.map((def) => registry.register(def)));
  const unregisters: Array<() => Promise<void>> = [];
  const errors: unknown[] = [];

  for (const item of settled) {
    if (item.status === 'fulfilled') {
      unregisters.push(item.value);
    } else {
      const msg = item.reason instanceof Error ? item.reason.message : String(item.reason);
      // Tolerate concurrent declarative registration of the same preset ID
      if (!msg.includes('Duplicate agent preset:')) {
        errors.push(item.reason);
      }
    }
  }

  const disposeAll = async () => {
    for (const unreg of [...unregisters].reverse()) {
      await unreg?.();
    }
  };

  if (errors.length > 0) {
    await disposeAll();
    throw errors.length === 1
      ? errors[0]
      : new AggregateError(errors, 'dsh-reversume: specialist preset registration failed');
  }

  return disposeAll;
}

/**
 * Register all 3 specialist presets (`reversume-advisor`, `reversume-grill`, `reversume-editor`)
 * on `ctx.agentPresets` and return an async disposer owned by the calling Cordis fiber.
 */
export async function registerReversumePresets(
  ctx: PresetsHostContext,
  services: ReversumeHostServices,
): Promise<() => Promise<void>> {
  const definitions = buildReversumePresetDefinitions(services);
  const directRegistry = getRegistryFromContext(ctx);

  if (directRegistry) {
    return registerDefinitionsOnContext(ctx, directRegistry, definitions);
  }

  // Defer via `ctx.inject(['agentPresets'], ...)` and return the setup Promise directly
  // to Cordis's fiber runner so `ctx.loader.await()` waits for preset mounting and owns disposal.
  if (typeof ctx?.inject === 'function') {
    let activeDisposer: (() => Promise<void>) | undefined;
    ctx.inject(['agentPresets'], async (injectedCtx) => {
      const reg = getRegistryFromContext(injectedCtx);
      if (!reg) return;
      const disposeAll = await registerDefinitionsOnContext(injectedCtx, reg, definitions);
      activeDisposer = disposeAll;
      return () => {
        activeDisposer = undefined;
        return disposeAll();
      };
    });
    return async () => {
      const fn = activeDisposer;
      activeDisposer = undefined;
      await fn?.();
    };
  }

  return async () => {};
}
