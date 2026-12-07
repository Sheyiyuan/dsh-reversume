import {
  APPLICATION_STATUS_LABELS,
  DEFAULT_VISUAL_CONFIG,
  type ApplicationRecord,
  type CompileTelemetry,
  type JDRecord,
  type JDPool,
  type ResumeIntentMode,
  type ResumeProfile,
  type ReversumeRoleId,
  type VersionMeta,
  type VisualConfig,
} from "./schema.js";
import { formatVisualConfigBlock } from "./typst-blocks.js";

/**
 * ============================================================================
 * Reversume 初始简历内容与全局 UI 占位提示 —— 唯一数据源 (Single Source of Truth)
 * ============================================================================
 *
 * 使用说明（用户自定义指南）：
 * 1. 本文件集中管理 Reversume 插件中所有的默认候选人画像、v0.1 起步简历正文、
 *    可视化卡片编辑器的插入模板，以及前端各表单输入框的示例占位提示（placeholder）。
 * 2. 如需替换默认虚构人物、修改段子/案例或定制团队内部模板，只需编辑本文件，
 *    随后在项目根目录执行：
 *      `pnpm run build`
 *    构建脚本会自动同步生成 `assets/typst/starter-cn.typ`，并重新打包前后端产物
 *    （`lib/index.js` 与 `lib/client.js`），无需再去其他源码文件中逐处查找替换。
 * 3. Typst 语法小贴士：
 *    - 加粗请使用单星号 `*加粗*`（切勿使用 Markdown 的 `**加粗**`）；
 *    - 正文或列表中出现裸 `@` 会被 Typst 识别为文献引用标签，邮箱请写为 `\@`
 *      （`STARTER_PERSONA.email` 会在生成模板时由 `escapeTypstEmail` 自动转义）；
 *    - 常用语义宏：`#tech[技术词]`、`#res[量化结果]`、`#note[补充说明]`、`#redact[敏感信息]`。
 */

// ----------------------------------------------------------------------------
// 1. 默认候选人画像与教育背景（用于生成 v0.1 起步模板页眉与教育模块，支持被 profile.json 覆盖）
// ----------------------------------------------------------------------------

export const STARTER_PERSONA = {
  /** 候选人默认姓名 */
  name: "李绫星",
  /** 开启一键脱敏预览（redact-mode: true）时显示的化名 */
  redactAlias: "求职者",
  /** 联系电话（脱敏模式下默认打码为黑块） */
  phone: "138-0000-0000",
  /** 联系邮箱（此处填普通邮箱即可，写入 Typst 时会自动将 `@` 转义为 `\@`） */
  email: "lilingxing1231@example.com",
  /** 开启一键脱敏预览时替换显示的邮箱 */
  emailRedactAlias: "candidate@example.com",
  /** GitHub 仓库或主页路径（传给 `#ghrepo(...)`，不含 `https://github.com/` 前缀） */
  github: "likestar/clouddoc-kit",
  /** 求职意向岗位 */
  targetRole: "全栈开发 / AI 应用工程师",
  /** 籍贯所在地 */
  hometown: "山川江齐",
  /** 开启一键脱敏预览时替换显示的籍贯 */
  hometownRedactAlias: "某某市",
  /** 政治面貌 */
  politicalStatus: "共青团员",
  /** 本科/最高学历院校名称 */
  school: "江齐大学",
  /** 主修专业名称 */
  major: "软件工程",
  /** 学位或学历层次（将拼接为 `专业（学位）`） */
  degree: "工学学士",
  /** 在读起止时间 */
  eduPeriod: "2023.09 - 2027.06",
  /** 主修课程描述（对应教育条目左下 `bl`） */
  eduCourses: "主修课程：数据结构与算法、操作系统、计算机网络、数据库系统、软件工程、机器学习导论",
  /** 绩点排名与英语/荣誉简述（对应教育条目右下 `br`） */
  eduGpaAndHonors: "GPA 前 50% · CET-6",
} as const;

/** v0.1 自动初始化版本的默认元信息 */
export const STARTER_VERSION_META = {
  id: "v0.1-starter",
  name: "初始模板简历 v0.1",
  blankName: "通用版",
  versionTag: "v0.1",
  notes: "自动初始化的单页标准中文模板",
} as const;

// ----------------------------------------------------------------------------
// 2. 起步简历主体模块正文 & 动态组装器（自动同步至 `assets/typst/starter-cn.typ`）
// ----------------------------------------------------------------------------

/**
 * 将普通邮箱字符串安全转义为 Typst 文本可用的格式（`name@example.com` -> `name\@example.com`）。
 */
export function escapeTypstEmail(email: string): string {
  return email.trim().replace(/\\?@/g, "\\@");
}

/**
 * 规范化 GitHub 标识，剥离可能带有的 URL 前缀，便于直接传入 `#ghrepo("user/repo")`。
 */
export function normalizeGithubRepoSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/^@/, "")
    .replace(/\/+$/, "");
}

/**
 * 起步简历的核心经历与技能正文（紧接在「页眉个人信息」与「教育背景」之后）。
 * 直接在此处增删改 Typst 段落并运行 `pnpm run build`，即可更新默认单页模板。
 */
export const STARTER_TYPST_BODY = `== #fa[#briefcase] 实习经历

#cventry(
  tl: [星海互联科技有限公司],
  tm: [全栈开发实习生],
  tr: [2026.03 - 2026.06],
  bl: [效率工程研发部 · 智能知识库组],
)[
  - *混合检索架构升级*：针对企业内部技术文档跨库检索召回率偏低痛点，基于 #tech[TypeScript] 与 #tech[PostgreSQL pgvector] 重构关键词与语义双路召回链路，使高频研发问答首条命中率提升 #res[38%]，接口 P95 延迟稳定在 #res[180ms 以内]。
  - *流式工作台体验优化*：使用 #tech[React 18] 与 #tech[Server-Sent Events] 重写多轮引用溯源侧栏与增量渲染管线，消除长篇技术方案生成时的界面掉帧，内部周活跃研发用户规模增长 #res[55%] #note[（覆盖 600+ 工程师日常排障）]。
]

#cventry(
  tl: [云帆数智网络有限公司],
  tm: [后端研发实习生],
  tr: [2025.07 - 2025.09],
  bl: [基础平台部 · 研发效能工具组],
)[
  - *自动化巡检与归档*：梳理跨团队微服务变更台账，利用 #tech[Python]、#tech[FastAPI] 与 #tech[SQL] 搭建每日配置漂移巡检与发布回滚校验服务，替代人工双周核对流程并将异常定位耗时缩短 #res[52%]。
  - *大促压测看板建设*：暑期版本迭代期间构建核心网关吞吐率与慢查询聚合监控视图，推动修复 #res[14 处慢查询瓶颈]，支撑线上灰度发布全程零故障运行。
]

== #fa[#project-diagram] 项目经历

#cventry(
  tl: [云端协作文档组件库（CloudDoc Kit）],
  tm: [核心开发者],
  tr: [2025.10 - 2026.05],
  bl: [开源富文本多人协同编辑套件 · 独立负责状态同步与插件系统],
  br: [#ghrepo("${STARTER_PERSONA.github}")],
)[
  - *无冲突协同引擎*：基于 #tech[Yjs (CRDT)] 与 #tech[WebSocket] 设计断网离线缓存、增量补丁合并与光标感知协议，封装 #res[20+ 种结构化文档块插件]，在弱网并发编辑压测下实现 #res[100% 最终一致性]。
  - *AI 写作辅助集成*：设计上下文感知的 #tech[LLM Tool Calling] 插件接口，支持选中段落结构化润色、表格提取与大纲生成，累计获校内外开发者社区 #res[400+ Star] 与 3 个团队集成复用。
]

#cventry(
  tl: [校园课程排课规划与选课助手小程序],
  tm: [项目负责人（4 人团队）],
  tr: [2024.10 - 2025.05],
)[
  - *全链路流程数字化*：针对选课季课表时间冲突手工比对繁琐痛点，使用 #tech[TypeScript] 与 #tech[Node.js] 实现学分培养方案校验、冲突自动排雷与候补空位订阅闭环，累计服务校内同学 #res[3,800+ 人次]。
]

== #fa[#user] 学生工作与竞赛获奖

#cventry(
  tl: [全国大学生软件创新程序设计大赛],
  tm: [省级一等奖（核心研发）],
  tr: [2025.08],
)[
  - 负责低延迟日志流解析引擎与可视化诊断面板研发，基于 #tech[Rust] 与 #tech[WebAssembly] 将浏览器端日志索引吞吐性能提升 #res[3.2 倍]，独立完成答辩演示与技术报告。
]

#cventry(
  tl: [校学生会技术部],
  tm: [部门负责人],
  tr: [2024.09 - 2025.06],
)[
  - 统筹校级大型活动在线报名系统维护、技术排班与新人培训工作坊，建立标准化代码评审与值班 SOP，保障全年 #res[18 场校级活动]零宕机顺畅举办。
]

== #fa[#laptop.code] 专业技能

#grid(
  columns: (auto, 1fr),
  align: (right, left),
  row-gutter: 6.5pt,
  column-gutter: 10pt,
  [*前端与交互工程*], [熟练运用 #tech[TypeScript]、#tech[React]、HTML5 / CSS3 与现代前端构建工具链，具备复杂富文本与实时协同界面开发经验],
  [*后端与数据系统*], [掌握 #tech[Node.js]、#tech[Python]（FastAPI）服务端开发，熟悉 #tech[PostgreSQL]、#tech[Redis]、#tech[SQL] 调优及 Docker / Linux 工作流],
  [*AI 应用与外语*], [熟悉 #tech[RAG 检索增强]、#tech[Agent Function Calling] 工程落地；英语六级（CET-6），擅长使用 #tech[Typst] / Markdown 撰写清晰架构文档],
)`;

/**
 * 组装完整的起步 `.typ` 源码：
 * - 若未传入 `profile`（或字段为空），默认使用 `STARTER_PERSONA` 生成标准示例简历（与 `assets/typst/starter-cn.typ` 完全一致）；
 * - 若工作区已填写个人档案 `profile`，自动将姓名、手机、转义后的邮箱、院校专业等覆盖进页眉与教育模块，无需脆弱的正则替换。
 */
export function buildStarterTypst(
  profile?: Partial<ResumeProfile>,
  visualConfig?: Partial<VisualConfig>,
): string {
  const cfgBlock = formatVisualConfigBlock({
    ...DEFAULT_VISUAL_CONFIG,
    ...visualConfig,
  });

  const customName = profile?.name?.trim();
  const customNameAlt = profile?.nameAlt?.trim();
  const name = customName || STARTER_PERSONA.name;
  const redactAlias = customName
    ? customNameAlt || "Candidate"
    : customNameAlt && customNameAlt !== "Candidate"
      ? customNameAlt
      : STARTER_PERSONA.redactAlias;

  const phone = profile?.phone?.trim() || STARTER_PERSONA.phone;
  const email = escapeTypstEmail(profile?.email?.trim() || STARTER_PERSONA.email);
  const githubSlug = normalizeGithubRepoSlug(profile?.github?.trim() || STARTER_PERSONA.github);
  const websiteRaw = profile?.website?.trim() || "";
  const websiteUri =
    websiteRaw && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(websiteRaw) ? `https://${websiteRaw}` : websiteRaw;
  const websiteLabel = websiteRaw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

  const customRoles = (profile?.targetRoles ?? []).map((r) => r.trim()).filter(Boolean);
  const targetRole = customRoles.length > 0 ? customRoles.join(" / ") : STARTER_PERSONA.targetRole;
  const hometown = profile?.hometown?.trim() || STARTER_PERSONA.hometown;
  const politicalStatus = profile?.politicalStatus?.trim() || STARTER_PERSONA.politicalStatus;

  const school = profile?.school?.trim() || STARTER_PERSONA.school;
  const customMajor = profile?.major?.trim();
  const customDegree = profile?.degree?.trim();
  const major = customMajor || STARTER_PERSONA.major;
  const degree = customMajor ? customDegree ?? "" : customDegree || STARTER_PERSONA.degree;
  const majorWithDegree = degree ? `${major}（${degree}）` : major;

  const gradYear = profile?.graduationYear?.trim() || "";
  const eduPeriod = /^\d{4}$/.test(gradYear)
    ? `${Number(gradYear) - 4}.09 - ${gradYear}.06`
    : gradYear || STARTER_PERSONA.eduPeriod;

  const contactItems = [
    `  #fa[#phone] #redact(mark: true)[${phone}] #h(1.4em)`,
    `  #fa[#envelope] #redact(alter: "${STARTER_PERSONA.emailRedactAlias}")[${email}] #h(1.4em)`,
    `  #ghrepo("${githubSlug}")${websiteUri ? " #h(1.4em)" : ""}`,
  ];
  if (websiteUri) {
    contactItems.push(`  #iconlink("${websiteUri}", label: [${websiteLabel}])`);
  }

  const educationBlock = [
    "== #fa[#graduation-cap] 教育背景",
    "",
    "#cventry(",
    `  tl: [${school}],`,
    `  tm: [${majorWithDegree}],`,
    `  tr: [${eduPeriod}],`,
    `  bl: [${STARTER_PERSONA.eduCourses}],`,
    `  br: [${STARTER_PERSONA.eduGpaAndHonors}],`,
    ")[]",
  ].join("\n");

  return [
    '#import "style.typ": *',
    "",
    cfgBlock,
    "",
    `= #redact(alter: "${redactAlias}")[${name}]`,
    "",
    "#align(center)[",
    ...contactItems,
    "  #linebreak()",
    `  #text(size: 9.6pt, fill: rgb(70, 70, 70))[求职意向：${targetRole} #h(1.2em) 籍贯：#redact(alter: "${STARTER_PERSONA.hometownRedactAlias}")[${hometown}] #h(1.2em) 政治面貌：${politicalStatus}]`,
    "]",
    "",
    educationBlock,
    "",
    STARTER_TYPST_BODY,
    "",
  ].join("\n");
}

// ----------------------------------------------------------------------------
// 3. 卡片快编器（CardEditor）新增片段模板
// ----------------------------------------------------------------------------

export const EDITOR_SNIPPET_TEMPLATES = {
  /** 点击「+ 经历卡片」时插入的默认 `#cventry` 块 */
  newEntry: `#cventry(
  tl: [星海互联科技有限公司],
  tm: [研发实习生],
  tr: [2025.07 - 2025.09],
)[
  - *核心优化*：围绕业务瓶颈重构关键链路，将接口响应耗时降低 40%。
]`,
  /** 点击「+ 模块标题」时插入的默认二级标题 */
  newSection: "== #fa[#star] 新增模块",
  /** 点击卡片内「+ 要点」时追加的初始要点文本（默认为空串以展示占位提示） */
  newBullet: "",
} as const;

// ----------------------------------------------------------------------------
// 4. 全局前端表单占位提示（UI Placeholders）
// ----------------------------------------------------------------------------

export const UI_PLACEHOLDERS = {
  /** 双档经历库顶部「个人基础档案」折叠面板 (`XpLibPane.tsx`) */
  profile: {
    emptyTitle: "个人基础档案",
    eduFallbackLine: `${STARTER_PERSONA.school} · ${STARTER_PERSONA.major} · 本科`,
    name: STARTER_PERSONA.name,
    redactAlias: STARTER_PERSONA.redactAlias,
    school: STARTER_PERSONA.school,
    major: STARTER_PERSONA.major,
    degree: "本科 / 硕士",
    gradYear: "2027",
    phone: STARTER_PERSONA.phone,
    email: STARTER_PERSONA.email,
    github: `github.com/${STARTER_PERSONA.github.split("/")[0]}`,
    website: "https://blog.example.com",
    politicalStatus: `${STARTER_PERSONA.politicalStatus} / 中共党员`,
    hometown: STARTER_PERSONA.hometown,
  },

  /** 双档经历库搜索与筛选 (`XpLibPane.tsx`) */
  xpLib: {
    search: "搜索经历名称、STAR 要点、量化指标…",
  },

  /** 新增/编辑「经历」表单 (`XpLibPane.tsx`) */
  experience: {
    title: "星海互联科技有限公司 / 云端文档组件库",
    role: "前端研发实习生 / 核心开发者",
    period: "2025.07 - 2025.09",
    subtitle: "效能平台部 · 上海",
    summary: "简述业务背景、团队规模、你负责的核心模块与关键技术选型（越具体，审讯官越能帮你挖出高含金量量化指标）…",
    tags: "前端研发，性能优化，TypeScript",
  },

  /** 新增/编辑「STAR 要点」表单 (`XpLibPane.tsx`) */
  bullet: {
    star: {
      s: "业务背景与痛点（如：内部知识库跨库检索召回率偏低）",
      t: "你承担的具体目标与约束条件",
      a: "核心技术决策与落地动作（架构改造、关键算法或工程手段）",
      r: "可验证的量化结果（如：首条命中率提升 38%，P95 延迟降至 180ms 内）",
    },
    typstSpec: "*性能优化*：基于虚拟滚动重构长列表渲染管线，将万行文档首屏耗时从 480ms 降至 95ms。",
    topic: "性能优化",
    tags: "前端研发，React，性能优化",
  },

  /** 可视化卡片编辑器 (`CardEditor.tsx`) */
  cardEditor: {
    sectionHeading: "模块标题（如：实习经历）",
    entryTl: "星海互联科技有限公司",
    entryTm: "前端研发实习生",
    entryTr: "2025.07 - 2025.09",
    entryBl: "部门 / 副标题（左下）",
    entryBm: "补充说明（中下）",
    entryBr: "地点（右下）",
    bullet: "*关键词*：情境/任务 -> 行动 -> 量化结果",
  },

  /** 经历库要点挑选抽屉 (`XpPicker.tsx`) */
  xpPicker: {
    search: "搜索要点、指标、关键词…",
  },

  /** 目标岗位 JD 池表单 (`VersionMatrixPane.tsx`) */
  jd: {
    search: "搜索公司、岗位、技术关键词…",
    company: "星海互联科技 / 云原生实验室",
    role: "前端研发工程师（校招）",
    content: "粘贴岗位职责与任职要求…",
    keywords: "TypeScript，React，性能优化，工程化（留空自动提取）",
    notes: "内推码、网申链接、截止时间…",
  },

  /** 简历版本演进矩阵与派生弹窗 (`VersionMatrixPane.tsx`) */
  version: {
    search: "按版本名、版本号、关联 JD 筛选…",
    name: "如：前端研发定制版",
    tag: "v0.2",
    notes: "如：针对前端研发岗强化性能优化与工程化量化指标",
  },

  /** 通用基础组件默认占位提示 (`ui.tsx`) */
  common: {
    tagInput: "标签，用逗号分隔",
  },

  /** 首次进入工作台的引导建档向导 (`OnboardingWizard.tsx`) */
  onboarding: {
    name: STARTER_PERSONA.name,
    school: STARTER_PERSONA.school,
    major: STARTER_PERSONA.major,
    degree: "本科 / 硕士",
    availableDuration: "每周 4 天 · 可实习 3 个月以上",
    phone: STARTER_PERSONA.phone,
    email: STARTER_PERSONA.email,
    targetRoles: "前端研发，全栈开发，数据分析（选填，逗号分隔）",
    jdCompany: "星海互联科技 / 某垂直领域科技公司",
    jdTitle: "前端研发实习生 / 数据分析实习生",
    jdContent:
      "请从 Boss 直聘、实习僧、牛客网或企业校招官网复制完整的【岗位职责】与【任职要求】粘贴到此处（建议不少于 30 字）…",
    mandatoryJdHint: "亲手去招聘平台查岗位、看懂市场要求是求职的第一步",
    deferredBannerText:
      "尚未录入目标岗位 JD · 与评估专家聊定方向后，点击右侧【补填首份目标 JD】完成入池建档",
  },

  /** 投递状态追踪与面试进度看板 */
  applications: {
    search: "搜索公司、岗位、投递渠道、版本或备注…",
    company: "星海互联科技有限公司",
    roleTitle: "前端研发实习生",
    channel: "Boss 直聘 / 实习僧 / 牛客网 / 官网网申",
    interviewStage: "如：笔试 / 一面 / 二面 / HR 面",
    nextInterviewAt: "如：2026-04-15 15:00 或 下周二下午 3 点",
    notes: "记录投递渠道、内推信息、面试官关注点或待补短板…",
    advanceNote: "记录本轮面试核心追问、卡壳点或反馈（可选）…",
  },
} as const;

// ----------------------------------------------------------------------------
// 5. 内置三大求职专家角色定义（评估专家 / 拷问专家 / 修改专家）
// ----------------------------------------------------------------------------

export type ReversumeSpecialistRoleId = ReversumeRoleId;

export interface ReversumeSpecialistRole {
  readonly id: ReversumeSpecialistRoleId;
  readonly presetName: string;
  readonly label: string;
  readonly badge: string;
  readonly description: string;
}

export const REVERSUME_SPECIALIST_ROLES: readonly ReversumeSpecialistRole[] = [
  {
    id: "reversume-advisor",
    presetName: "逆向简历 · 评估专家",
    label: "评估专家",
    badge: "路线规划",
    description: "分析意向岗位、拆解 JD 差距并规划练兵池→保护池求职路线",
  },
  {
    id: "reversume-grill",
    presetName: "逆向简历 · 拷问专家",
    label: "拷问专家",
    badge: "深挖经历",
    description: "基于 grill-me 逐题深挖课程/社团/项目细节，沉淀 STAR 要点",
  },
  {
    id: "reversume-editor",
    presetName: "逆向简历 · 修改专家",
    label: "修改专家",
    badge: "定制改版",
    description: "按目标 JD 组装/精修 Typst 简历，严控单页饱满度与复盘升版",
  },
] as const;

// ----------------------------------------------------------------------------
// 6. 零基础找 JD 渠道实操指南与求职意向分池选项（Onboarding Step 2）
// ----------------------------------------------------------------------------

export interface OnboardingJdChannelItem {
  readonly id: string;
  readonly name: string;
  readonly tag: string;
  readonly recommendedFor: string;
  readonly searchTip: string;
}

export interface OnboardingJdChannelsGuide {
  readonly title: string;
  readonly subtitle: string;
  readonly searchFormula: string;
  readonly mandatoryHint: string;
  readonly channels: readonly OnboardingJdChannelItem[];
  readonly searchTips: readonly string[];
}

export const ONBOARDING_JD_CHANNELS_GUIDE: OnboardingJdChannelsGuide = {
  title: "去哪找第一份岗位 JD？零基础实操指引",
  subtitle: "推荐打开以下任一主流招聘平台，花 3 分钟搜一个你最想尝试或好奇的岗位：",
  searchFormula: "搜索【岗位名 + 日常实习 / 暑期实习 / 校招】，复制完整的【岗位职责 + 任职要求】",
  mandatoryHint: "亲手去招聘平台查岗位、看懂市场要求是求职的第一步",
  channels: [
    {
      id: "boss",
      name: "Boss 直聘",
      tag: "日常实习首选",
      recommendedFor: "中小型科技公司、创业团队、大厂部门直招日常实习",
      searchTip: "筛选「在校/应届」或「实习」，直接与业务主管沟通，回复最快、最适合填充「练兵池」。",
    },
    {
      id: "shixiseng",
      name: "实习僧",
      tag: "在校生友好",
      recommendedFor: "大一至大三/研一寻找第一份日常实习或远程/短期实习",
      searchTip: "支持按「每周出勤天数」「可实习月数」筛选，适合课业较满的低年级同学试水。",
    },
    {
      id: "nowcoder",
      name: "牛客网",
      tag: "校招与面经",
      recommendedFor: "技术/产品/数分方向的暑期实习、秋招春招集中投递与真题复盘",
      searchTip: "在「求职 -> 实习/校招」查看岗位 JD，同时可顺手检索同岗位真实面经了解高频考点。",
    },
    {
      id: "official",
      name: "目标企业校招官网",
      tag: "保护池核心岗",
      recommendedFor: "心仪头部大厂、独角兽或垂直龙头企业的正式暑期实习与校招网申",
      searchTip: "搜索「企业名 + 校园招聘」，复制最标准的官方能力模型放入「保护池」作为逆向拆解靶心。",
    },
  ],
  searchTips: [
    "搜索【岗位名 + 日常实习 / 暑期实习 / 校招】，复制完整的【岗位职责 + 任职要求】。",
    "不必担心现在「还没完全达到要求」——JD 是用来帮你倒推能力缺口和挖掘课程/项目素材的靶子。",
    "优先避开只写一句笼统套话的岗位，尽量挑选列出了具体技术栈、工具或业务场景（30 字以上）的真实 JD。",
  ],
} as const;

export interface OnboardingIntentOption {
  readonly mode: Exclude<ResumeIntentMode, "undecided">;
  readonly pool: JDPool;
  readonly poolLabel: string;
  readonly title: string;
  readonly description: string;
}

export const ONBOARDING_INTENT_OPTIONS: readonly OnboardingIntentOption[] = [
  {
    mode: "explore",
    pool: "practice",
    poolLabel: "自动归入练兵池 (practice)",
    title: "想先试试水 / 积累第一段经历",
    description: "优先用中小公司验证简历转化率、练胆量并积累真实面试反馈，把试错成本降到最低。",
  },
  {
    mode: "targeted",
    pool: "protected",
    poolLabel: "自动归入保护池 (protected)",
    title: "有明确心仪目标公司 / 核心大厂",
    description: "先锁入保护池作为逆向拆解靶心，在练兵池将简历打磨至 v0.3 前避免盲投触发挂历冷却期。",
  },
] as const;

// ----------------------------------------------------------------------------
// 7. 上下文感知的提问草稿构建器与三大专家快捷提问模板（写入输入框草稿，由用户确认发送）
// ----------------------------------------------------------------------------

export interface DraftTemplateContext {
  profile?: Partial<ResumeProfile> | null;
  activeJd?: Pick<JDRecord, "id" | "title" | "company" | "pool" | "content" | "keywords"> | null;
  activeVersion?: Pick<VersionMeta, "id" | "name" | "versionTag" | "jdId" | "notes"> | null;
  compileTelemetry?: Pick<CompileTelemetry, "ok" | "pageCount" | "fillRatio" | "overflowPt"> | null;
  xpCount?: number;
  bulletCount?: number;
}

function formatCandidateSnapshot(profile?: Partial<ResumeProfile> | null): string {
  const grade = profile?.currentGrade?.trim() || "在校生";
  const school = profile?.school?.trim() || "未填院校";
  const major = profile?.major?.trim() || "未填专业";
  const degree = profile?.degree?.trim();
  const majorLabel = degree ? `${major}（${degree}）` : major;
  const duration = profile?.availableDuration?.trim() || "待确认到岗与实习时长";
  const roles = (profile?.targetRoles ?? []).map((r) => r.trim()).filter(Boolean);
  const rolePart = roles.length > 0 ? `，初步关注方向：${roles.join(" / ")}` : "";
  return `${school} · ${majorLabel} · ${grade}（可投入时长：${duration}${rolePart}）`;
}

function formatActiveJdSnapshot(
  jd?: Pick<JDRecord, "id" | "title" | "company" | "pool" | "content" | "keywords"> | null,
): string {
  if (!jd) {
    return "当前尚未绑定具体目标 JD（请先在工作区读取已存 JD 或引导我补充）";
  }
  const poolText = jd.pool === "protected" ? "保护池（核心目标）" : "练兵池（实战试水）";
  const companyPrefix = jd.company?.trim() ? `${jd.company.trim()} · ` : "";
  return `「${companyPrefix}${jd.title.trim()}」[${poolText}]`;
}

function buildJdEvidenceRequest(version: DraftTemplateContext["activeVersion"]): string {
  const coverage = version
    ? `读取当前已保存的简历版本 ${version.name}（versionId: ${version.id}）的 .typ 源码核对覆盖情况`
    : "当前没有指定简历版本，覆盖情况标为无法确认";
  return `逐项列出 JD 原句与业务目标、对应的已核实经历要点 ID 与事实（或缺口）、简历覆盖情况及下一步；${coverage}。缺口给出可验收的行动或需要补齐的证据。`;
}

/**
 * 完成引导建档（填写基本信息 + 首份目标 JD）后，自动为「评估专家」生成的首轮路线规划草稿。
 */
export function buildPostOnboardingAdvisorDraft(ctx: DraftTemplateContext): string {
  const profile = ctx.profile ?? {};
  const snapshot = formatCandidateSnapshot(profile);
  const jd = ctx.activeJd;
  const isTargeted =
    profile.intentMode === "targeted" || (profile.intentMode === undefined && jd?.pool === "protected");
  const intentSummary = isTargeted
    ? "我目前有明确心仪的目标公司/岗位（已将该 JD 锁入「保护池」，希望以此为靶心逆向准备，避免拿粗糙初稿盲投踩进冷却期）"
    : "我目前希望先试试水、积累第一段实战经历（已将该 JD 放入「练兵池」，希望快速跑通简历初稿与实战面试闭环）";

  const jdLine = jd
    ? `${jd.company?.trim() ? `${jd.company.trim()} - ` : ""}${jd.title.trim()}（${jd.pool === "protected" ? "保护池" : "练兵池"}，jdId: ${jd.id}）`
    : "刚录入的首份目标岗位 JD";

  return [
    `你好！我刚完成逆向简历建档，个人情况：${snapshot}。`,
    `求职阶段诉求：${intentSummary}；首份目标岗位为【${jdLine}】。`,
    "",
    "请先读取我工作区里的个人档案、经历库与这份目标 JD，帮我完成首次求职评估与路线规划：",
    `1. 拆解这份 JD 最核心的 4~6 项能力要求与隐含筛选标准。${buildJdEvidenceRequest(ctx.activeVersion)}`,
    "2. 结合我的年级与可投入时长，制定一份可落地的 2~4 周行动路线图（明确「练兵池灰度试错 -> 面试复盘升版 -> 解锁保护池」的节奏）；",
    "3. 告诉我下一步最该先梳理哪类课程/校园/项目素材，方便我随后切到「拷问专家」逐条深挖 STAR 要点。",
  ].join("\n");
}

/**
 * 点击「我还没有意向岗位，和 AI 聊聊」跳过首份 JD 时，自动为「评估专家」生成的职业方向探索草稿。
 */
export function buildUndecidedCareerExploreDraft(ctx: DraftTemplateContext): string {
  const snapshot = formatCandidateSnapshot(ctx.profile);
  return [
    `你好！我是 ${snapshot}，目前还没有确定具体的求职意向岗位，暂时跳过了首份 JD 录入。`,
    "",
    "请结合我的专业背景、当前年级与可实习时长，用单回合提问的方式带我梳理方向：",
    "1. 先问我 1 个最关键的问题（例如我学过最顺手的课程、做过的作业/折腾或排斥的工作类型），帮我收敛出 2~3 个最适合零基础切入的细分岗位方向；",
    "2. 针对每个推荐方向，给出我在 Boss 直聘 / 实习僧 / 牛客网 / 校招官网上可以直接复制搜索的【精确关键词组合】（如「岗位名 + 日常实习/暑期实习」）；",
    "3. 教我怎么挑出第一份合格的真实 JD 补填回工作台完成入池建档。",
  ].join("\n");
}

/**
 * 基于单条投递记录与最近面试时间线笔记，为「拷问专家」预填 10 分钟面试复盘提问草稿。
 */
export function buildInterviewRetroDraft(app: ApplicationRecord): string {
  const poolLabel = app.pool === "protected" ? "保护池（核心目标）" : "练兵池（实战试水）";
  const versionDetails = [
    app.versionTag?.trim(),
    app.versionId ? `versionId: ${app.versionId}` : undefined,
    app.revisionId ? `revisionId: ${app.revisionId}` : undefined,
  ].filter(Boolean);
  if (!app.revisionId) versionDetails.push("尚未固定修订");
  const versionLabel = versionDetails.join(" · ");
  const revisionRequest = app.versionId && app.revisionId
    ? `核对简历原文时，请调用 reversume_write_typst(${JSON.stringify({ action: "read_revision", id: app.versionId, revisionId: app.revisionId })}) 读取投递时的修订。若找不到，请让我补充实际投递的成稿。`
    : "需要核对当时的简历表述时，请先让我补充实际投递的成稿。";
  const stageLabel =
    app.interviewStage?.trim() || APPLICATION_STATUS_LABELS[app.status] || "面试环节";
  const channelPart = app.channel?.trim() ? ` · 投递渠道：${app.channel.trim()}` : "";

  const recentEntries = (app.timeline ?? []).slice(-3);
  const timelineLines = recentEntries.map((entry) => {
    const timePart = entry.at ? entry.at.slice(0, 16).replace("T", " ") : "";
    const notePart = entry.note?.trim() ? `：${entry.note.trim()}` : "";
    return `- [${timePart || "近期"}] ${entry.stage}${notePart}`;
  });
  const notesBlock =
    timelineLines.length > 0
      ? ["最近进度与记录：", ...timelineLines].join("\n")
      : app.notes?.trim()
        ? `当前备注：${app.notes.trim()}`
        : "最近记录：暂无详细面试笔记（请结合我下面补充的卡壳问题一起复盘）。";

  return [
    `我刚完成一场【${app.company} · ${app.roleTitle}】（${poolLabel}${channelPart}）的「${stageLabel}」，投递使用的简历版本为 ${versionLabel}，想做一次 10 分钟高效面试复盘。`,
    notesBlock,
    "",
    "我在本轮面试中被追问 / 卡壳的地方是：【请补充面试官追问的核心问题或你觉得没答好的点】",
    "",
    "请先读取我的经历库、关联 JD 与投递记录，每次聚焦一个切入点帮我完成复盘：",
    revisionRequest,
    "1. 拆解面试官追问背后的真实考察意图，定位是「经历细节挖得不够深」还是「简历表述给自己挖了坑」；",
    "2. 结合我真实做过的细节，整理出一套结构清晰、好消化的高分回答框架；",
    "3. 把这次补全的真实细节沉淀进经历库，并标注哪些简历表述需要在下一版中修订升级。",
  ].join("\n");
}

export interface QuickPromptTemplate {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly buildDraft: (ctx: DraftTemplateContext) => string;
}

export const ROLE_QUICK_PROMPT_TEMPLATES: Record<
  ReversumeSpecialistRoleId,
  readonly QuickPromptTemplate[]
> = {
  "reversume-advisor": [
    {
      id: "advisor-gap-roadmap",
      label: "岗位差距与路线评估",
      summary: "对照当前目标 JD 拆解核心能力缺口，规划 2~4 周求职行动路线",
      buildDraft: (ctx) =>
        [
          `请读取我的个人档案（${formatCandidateSnapshot(ctx.profile)}）、经历库（当前 ${ctx.xpCount ?? 0} 段经历 / ${ctx.bulletCount ?? 0} 条要点）以及目标岗位 ${formatActiveJdSnapshot(ctx.activeJd)}${ctx.activeJd ? `（jdId: ${ctx.activeJd.id}）` : ""}。`,
          "请帮我做一次完整的岗位差距与路线评估：",
          `1. 提炼最重要的 4~6 项要求，标出「已有强证据 / 有雏形待深挖 / 能力空白待补齐」。${buildJdEvidenceRequest(ctx.activeVersion)}`,
          "2. 结合我当前年级与可实习时长，给出接下来 2~4 周优先级最高的能力补齐与经历挖掘顺序。",
        ].join("\n"),
    },
    {
      id: "advisor-explore-directions",
      label: "探索适合我的岗位方向",
      summary: "结合专业课程与年级推荐 2~3 个高性价比切入方向及搜 JD 关键词",
      buildDraft: (ctx) => buildUndecidedCareerExploreDraft(ctx),
    },
    {
      id: "advisor-two-week-pool-plan",
      label: "制定两周海投分池计划",
      summary: "规划练兵池试水配额、转化率复盘指标与保护池解锁条件",
      buildDraft: (ctx) =>
        [
          `围绕我的背景（${formatCandidateSnapshot(ctx.profile)}）和当前关注的 ${formatActiveJdSnapshot(ctx.activeJd)}，请读取工作区全部已存 JD 与简历版本（当前活跃版本：${ctx.activeVersion?.versionTag ?? "v0.1"}），帮我制定一份「两周练兵池海投分池计划」：`,
          "1. 检查目前「练兵池 (practice)」与「保护池 (protected)」的岗位配比是否合理，若练兵池样本不足，给出扩充搜索词；",
          "2. 规划未来两周每日/每周投递节奏、已读与约面漏斗观察指标，以及达到什么标准后再解锁投递「保护池」心仪公司。",
        ].join("\n"),
    },
  ],

  "reversume-grill": [
    {
      id: "grill-jd-gap-interrogate",
      label: "按当前 JD 缺口逐题拷问我",
      summary: "对准目标 JD 能力缺口，每次只问 1 个具体问题帮我挖出可迁移经历",
      buildDraft: (ctx) =>
        [
          `请先读取我的经历库与当前目标岗位 ${formatActiveJdSnapshot(ctx.activeJd)}。`,
          "请启动 grill-me 逆向审讯模式：找出我距离这份 JD 最急需补齐的能力缺口，每次严格只问我 1 个具体聚焦的问题（可给出课程大作业、竞赛、社团或个人项目等 2~3 个切入提示），帮我把零散经历挖成真实可验证的 STAR 要点并实时写入经历库。",
        ].join("\n"),
    },
    {
      id: "grill-deepen-existing-star",
      label: "深挖并扩充现有经历为 STAR 要点",
      summary: "挑出经历库里最单薄的条目，追问业务痛点、个人边界与真实量化结果",
      buildDraft: (ctx) =>
        [
          `我目前的经历库共有 ${ctx.xpCount ?? 0} 段经历、${ctx.bulletCount ?? 0} 条要点（目标岗位：${formatActiveJdSnapshot(ctx.activeJd)}）。`,
          "请先调用工具检查我现有的经历记录，挑出最有潜力但目前表述太笼统、缺少 STAR 细节或量化指标的 1 段经历，每次只问 1 个追问，帮我把场景痛点 (S)、个人职责边界 (T)、关键技术动作 (A) 与真实产出结果 (R) 彻底敲实落盘。",
        ].join("\n"),
    },
    {
      id: "grill-10min-interview-retro",
      label: "10 分钟小公司面试复盘",
      summary: "复盘刚结束的面试被追问卡壳点，提炼高分话术并填平简历挖坑句",
      buildDraft: (ctx) =>
        [
          `我刚参加完一场针对 ${formatActiveJdSnapshot(ctx.activeJd)} 方向的面试（当时投递版本：${ctx.activeVersion?.name ?? "v0.1"}），想做一次 10 分钟快速复盘。`,
          "我在面试中被追问/卡壳的地方是：【请在这里补充面试官追问的问题或你觉得没答好的点】",
          "请帮我：1) 拆解面试官背后的真实考察意图；2) 给出一套贴合我真实经历的好消化回答框架；3) 把补充细节更新进经历库，准备升级下一版简历。",
        ].join("\n"),
    },
  ],

  "reversume-editor": [
    {
      id: "editor-tailor-one-page",
      label: "基于经历库为当前 JD 定制 1 页简历",
      summary: "从经历库精选最匹配目标 JD 的模块与要点，编译输出黄金饱满度单页简历",
      buildDraft: (ctx) =>
        [
          `请读取我的个人档案与经历库，围绕目标岗位 ${formatActiveJdSnapshot(ctx.activeJd)} 为我定制组装一份严格 1 页的 Typst 简历（基于当前版本 ${ctx.activeVersion?.id ?? "v0.1-starter"} 或新建定制版本）。`,
          "要求：1) 优先挑选命中该 JD 关键词的经历与已核实 STAR 要点，果断精简无关噪音；2) 善用 #tech[...] 与 #res[...] 突出核心技术栈与量化成果；3) 必须通过 reversume_write_typst 编译硬门禁校验，确保 0 语法错误、严格 1 页且填充率落在 85%~95% 区间。",
        ].join("\n"),
    },
    {
      id: "editor-compare-bullet",
      label: "比较单条经历的两种写法",
      summary: "基于同一组已核实事实，分别突出具体动作和成果",
      buildDraft: (ctx) =>
        [
          `请参考目标岗位 ${formatActiveJdSnapshot(ctx.activeJd)}，帮我比较这条经历的两种写法：【粘贴原句或填写要点 ID】。`,
          "请先核对经历库，基于同一组已确认事实给两版，一版突出具体动作，一版突出成果。缺少数字时使用可自证的规模、频次或定性结果。先在对话里给出备选。",
        ].join("\n"),
    },
    {
      id: "editor-tune-fill-ratio",
      label: "优化版面填充率（压回 1 页 / 消除留白）",
      summary: "结合当前编译遥测微调条目详略与 @reversume-config 参数，锁定单页黄金密度",
      buildDraft: (ctx) => {
        const tel = ctx.compileTelemetry;
        const telDesc = tel
          ? `当前共 ${tel.pageCount} 页、填充率 ${Math.round(tel.fillRatio * 100)}%${tel.overflowPt > 0 ? `（溢出 ${Math.round(tel.overflowPt)}pt）` : ""}`
          : "请先读取并编译检查当前版本的页数与填充率";
        return [
          `请检查我当前正在编辑的简历版本「${ctx.activeVersion?.name ?? ctx.activeVersion?.id ?? "v0.1-starter"}」（${telDesc}）。`,
          "请结合 reversume-typst-author 排版规范帮我优化单页饱满度：若溢出 2 页请优先精简次要尾行并温和微调 @reversume-config 间距压回 1 页；若版面偏空请从经历库补充对口细节或适度舒展版式，最终通过 reversume_write_typst 将单页填充率精准调优至 85%~95%。",
        ].join("\n");
      },
    },
    {
      id: "editor-upgrade-after-retro",
      label: "按面试复盘结论升级新版本",
      summary: "基于最新经历库与面试反馈派生升级版本号（如 v0.1 -> v0.2），修复简历挖坑表述",
      buildDraft: (ctx) =>
        [
          `请以当前简历版本「${ctx.activeVersion?.id ?? "v0.1-starter"}」（${ctx.activeVersion?.versionTag ?? "v0.1"}）为父版本，结合经历库最新沉淀的 STAR 要点与目标岗位 ${formatActiveJdSnapshot(ctx.activeJd)}，帮我派生升级一个新版本（例如升至 v0.2 / v0.3）。`,
          "重点消除含糊虚浮或容易在面试中给自己挖坑的表述，强化可验证的技术动作与量化指标，并通过 reversume_write_typst 校验后更新草稿。",
        ].join("\n"),
    },
  ],
};
