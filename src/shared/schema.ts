import { z } from "zod";

export const RESUME_SECTION_IDS = [
  "education",
  "internship",
  "project",
  "campus",
  "award",
  "volunteer",
  "skill",
  "summary",
  "other",
] as const;

export type ResumeSectionId = (typeof RESUME_SECTION_IDS)[number];
export type ResumeSection = ResumeSectionId | (string & {});

export interface ResumeSectionMeta {
  id: ResumeSectionId;
  label: string;
  faIcon: string;
  aliases: string[];
}

export const RESUME_SECTIONS: readonly ResumeSectionMeta[] = [
  {
    id: "education",
    label: "教育背景",
    faIcon: "graduation-cap",
    aliases: ["教育", "教育背景", "教育经历", "学历", "education", "edu"],
  },
  {
    id: "internship",
    label: "实习经历",
    faIcon: "briefcase",
    aliases: ["实习", "实习经历", "工作经历", "工作经验", "职业经历", "internship", "work", "experience"],
  },
  {
    id: "project",
    label: "项目经历",
    faIcon: "project-diagram",
    aliases: ["项目", "项目经历", "科研经历", "科研与项目", "研究经历", "课题经历", "project", "projects", "research"],
  },
  {
    id: "campus",
    label: "学生工作",
    faIcon: "user",
    aliases: ["学生工作", "校园经历", "社团经历", "组织经历", "校内经历", "campus", "leadership", "club"],
  },
  {
    id: "award",
    label: "获奖情况",
    faIcon: "trophy",
    aliases: ["获奖", "获奖情况", "荣誉奖项", "竞赛获奖", "荣誉", "奖项", "award", "awards", "honors"],
  },
  {
    id: "volunteer",
    label: "志愿活动",
    faIcon: "heart",
    aliases: ["志愿", "志愿活动", "社会实践", "志愿服务", "公益活动", "volunteer", "practice"],
  },
  {
    id: "skill",
    label: "专业技能",
    faIcon: "laptop.code",
    aliases: ["专业技能", "技能", "技能特长", "技术栈", "个人技能", "skill", "skills"],
  },
  {
    id: "summary",
    label: "自我评价",
    faIcon: "star",
    aliases: ["自我评价", "个人总结", "个人简介", "总结", "summary", "about"],
  },
  {
    id: "other",
    label: "其他经历",
    faIcon: "folder.open",
    aliases: ["其他", "其他经历", "附加信息", "other"],
  },
] as const;

export function normalizeResumeSection(input?: string | null): ResumeSectionId {
  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) return "other";
  for (const meta of RESUME_SECTIONS) {
    if (meta.id === raw) return meta.id;
    for (const alias of meta.aliases) {
      if (raw === alias.toLowerCase() || raw.includes(alias.toLowerCase())) {
        return meta.id;
      }
    }
  }
  return "other";
}

export function getSectionLabel(section?: string | null): string {
  const norm = normalizeResumeSection(section);
  return RESUME_SECTIONS.find((s) => s.id === norm)?.label ?? (section || "其他经历");
}

export const RESUME_GRADE_OPTIONS = [
  "大一",
  "大二",
  "大三",
  "大四",
  "研一",
  "研二",
  "应届毕业",
] as const;

export type ResumeGradeOption = (typeof RESUME_GRADE_OPTIONS)[number];

export const ResumeIntentModeSchema = z.enum(["explore", "targeted", "undecided"]);
export type ResumeIntentMode = z.infer<typeof ResumeIntentModeSchema>;

export const ReversumeRoleIdSchema = z.enum([
  "reversume-advisor",
  "reversume-grill",
  "reversume-editor",
]);
export type ReversumeRoleId = z.infer<typeof ReversumeRoleIdSchema>;

export const ResumeProfileSchema = z.object({
  name: z.string().default(""),
  nameAlt: z.string().optional(),
  school: z.string().default(""),
  major: z.string().default(""),
  degree: z.string().optional(),
  graduationYear: z.string().optional(),
  currentGrade: z.string().optional(),
  availableDuration: z.string().optional(),
  intentMode: ResumeIntentModeSchema.optional(),
  onboardingCompleted: z.boolean().optional(),
  onboardingDeferredForChat: z.boolean().optional(),
  roleSessions: z.record(z.string(), z.string()).optional(),
  phone: z.string().default(""),
  email: z.string().default(""),
  politicalStatus: z.string().optional(),
  hometown: z.string().optional(),
  github: z.string().optional(),
  website: z.string().optional(),
  avatarPath: z.string().optional(),
  targetRoles: z.array(z.string()).optional(),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type ResumeProfile = z.infer<typeof ResumeProfileSchema>;

export const DEFAULT_RESUME_PROFILE: ResumeProfile = {
  name: "",
  nameAlt: "Candidate",
  school: "",
  major: "",
  degree: "",
  graduationYear: "",
  currentGrade: "",
  availableDuration: "",
  onboardingCompleted: false,
  onboardingDeferredForChat: false,
  roleSessions: {},
  phone: "",
  email: "",
  politicalStatus: "",
  hometown: "",
  github: "",
  website: "",
  targetRoles: [],
  updatedAt: new Date(0).toISOString(),
};

export const StarBreakdownSchema = z.object({
  s: z.string().default(""),
  t: z.string().default(""),
  a: z.string().default(""),
  r: z.string().default(""),
});

export type StarBreakdown = z.infer<typeof StarBreakdownSchema>;

export const ExperienceRecordSchema = z.object({
  kind: z.literal("experience"),
  id: z.string().min(1),
  section: z.string().default("internship"),
  title: z.string().min(1),
  role: z.string().default(""),
  period: z.string().default(""),
  subtitle: z.string().optional(),
  summary: z.string().default(""),
  tags: z.array(z.string()).optional(),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type ExperienceRecord = z.infer<typeof ExperienceRecordSchema>;

export const BulletRecordSchema = z.object({
  kind: z.literal("bullet"),
  id: z.string().min(1),
  expId: z.string().min(1),
  tags: z.array(z.string()).default([]),
  topic: z.string().optional(),
  star: StarBreakdownSchema.default({ s: "", t: "", a: "", r: "" }),
  typstSpec: z.string().min(1),
  verified: z.boolean().default(false),
  metrics: z.array(z.string()).optional(),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type BulletRecord = z.infer<typeof BulletRecordSchema>;

export const XpRecordSchema = z.discriminatedUnion("kind", [
  ExperienceRecordSchema,
  BulletRecordSchema,
]);

export type XpRecord = z.infer<typeof XpRecordSchema>;

export const JDPoolSchema = z.enum(["practice", "protected"]);
export type JDPool = z.infer<typeof JDPoolSchema>;

export const JDRecordSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  company: z.string().default(""),
  pool: JDPoolSchema.default("practice"),
  content: z.string().default(""),
  keywords: z.array(z.string()).default([]),
  notes: z.string().optional(),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type JDRecord = z.infer<typeof JDRecordSchema>;

export const APPLICATION_STATUSES = [
  "planned",
  "applied",
  "viewed",
  "interviewing",
  "offer",
  "rejected",
] as const;

export const ApplicationStatusSchema = z.enum(APPLICATION_STATUSES);
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  planned: "待投递",
  applied: "已投递",
  viewed: "已读筛选",
  interviewing: "面试中",
  offer: "已拿 Offer",
  rejected: "已终止",
};

export const INTERVIEW_STAGE_PRESETS = [
  "笔试",
  "一面",
  "二面",
  "三面",
  "HR 面",
  "终面",
] as const;

export const APPLICATION_CHANNEL_PRESETS = [
  "Boss 直聘",
  "实习僧",
  "牛客网",
  "官网网申",
  "内推",
  "邮件直投",
] as const;

export const ApplicationTimelineEntrySchema = z.object({
  id: z.string().min(1),
  at: z.string().default(() => new Date().toISOString()),
  status: ApplicationStatusSchema.optional(),
  stage: z.string().min(1),
  note: z.string().optional(),
});

export type ApplicationTimelineEntry = z.infer<typeof ApplicationTimelineEntrySchema>;

export const ApplicationRecordSchema = z.object({
  id: z.string().min(1),
  jdId: z.string().optional(),
  company: z.string().min(1),
  roleTitle: z.string().min(1),
  pool: JDPoolSchema.default("practice"),
  versionId: z.string().optional(),
  versionTag: z.string().optional(),
  revisionId: z.string().min(1).optional(),
  channel: z.string().optional(),
  status: ApplicationStatusSchema.default("planned"),
  submitted: z.literal(true).optional(),
  appliedAt: z.string().optional(),
  interviewStage: z.string().optional(),
  nextInterviewAt: z.string().optional(),
  timeline: z.array(ApplicationTimelineEntrySchema).default([]),
  notes: z.string().optional(),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type ApplicationRecord = z.infer<typeof ApplicationRecordSchema>;

function isSubmissionStatus(status: ApplicationStatus | undefined): boolean {
  return status === "applied" || status === "viewed" || status === "interviewing" || status === "offer";
}

export function hasSubmittedApplication(
  status?: ApplicationStatus,
  history?: Partial<Pick<ApplicationRecord, "submitted" | "appliedAt" | "timeline">>,
): boolean {
  return history?.submitted === true || isSubmissionStatus(status) || !!history?.appliedAt
    || (history?.timeline?.some((event) => isSubmissionStatus(event.status)) ?? false);
}

export const TypstDiagnosticSchema = z.object({
  severity: z.enum(["error", "warning"]),
  line: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
  message: z.string(),
  hintZh: z.string().optional(),
  raw: z.string().optional(),
});

export type TypstDiagnostic = z.infer<typeof TypstDiagnosticSchema>;

const CompileNumberSchema = z.number().finite().refine((value) => !Object.is(value, -0));

export const CompileTelemetrySchema = z.object({
  ok: z.boolean(),
  pageCount: z.number().int().nonnegative().and(CompileNumberSchema),
  fillRatio: z.number().nonnegative().and(CompileNumberSchema),
  pageHeightsPt: z.array(CompileNumberSchema),
  overflowPt: z.number().nonnegative().and(CompileNumberSchema),
  compiledAt: z.string(),
  diagnosticsCount: z.number().int().nonnegative().optional(),
});

export type CompileTelemetry = z.infer<typeof CompileTelemetrySchema>;

export interface CompileReport extends CompileTelemetry {
  svgs: string[];
  pdfBytes?: Uint8Array;
  diagnostics: TypstDiagnostic[];
}

export const VersionMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  versionTag: z.string().default("v0.1"),
  jdId: z.string().optional(),
  parentId: z.string().optional(),
  parentRevisionId: z.string().min(1).optional(),
  lastCompile: CompileTelemetrySchema.optional(),
  notes: z.string().optional(),
  isSnapshot: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  draftOnly: z.boolean().optional(),
  revisionId: z.string().min(1).optional(),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type VersionMeta = z.infer<typeof VersionMetaSchema>;

export const VersionDraftSchema = z.object({
  versionId: z.string().min(1),
  sourceRevisionId: z.string().min(1),
  typstCode: z.string(),
  token: z.string().min(1),
  previousToken: z.string().min(1).optional(),
  updatedAt: z.string(),
});

export type VersionDraft = z.infer<typeof VersionDraftSchema>;

export const VisualConfigSchema = z.object({
  fontSizePt: z.number().min(7.5).max(14).default(10),
  leadingEm: z.number().min(0.5).max(1.6).default(0.86),
  listSpacingEm: z.number().min(0.4).max(1.8).default(0.95),
  sectionGapEm: z.number().min(0).max(1.2).default(0.2),
  marginXCm: z.number().min(0.3).max(2.5).default(0.6),
  marginYCm: z.number().min(0.3).max(2.5).default(1.0),
  accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1e5a85"),
  redactMode: z.boolean().default(false),
  showPageNumber: z.boolean().default(false),
});

export type VisualConfig = z.infer<typeof VisualConfigSchema>;

export const DEFAULT_VISUAL_CONFIG: VisualConfig = {
  fontSizePt: 10,
  leadingEm: 0.86,
  listSpacingEm: 0.95,
  sectionGapEm: 0.2,
  marginXCm: 0.6,
  marginYCm: 1.0,
  accentHex: "#1e5a85",
  redactMode: false,
  showPageNumber: false,
};

export interface VisualDensityPreset {
  id: "compact" | "standard" | "relaxed";
  label: string;
  description: string;
  patch: Partial<VisualConfig>;
}

export const VISUAL_DENSITY_PRESETS: readonly VisualDensityPreset[] = [
  {
    id: "compact",
    label: "紧凑一页",
    description: "适合内容较多时压进单页（9.5pt / 窄边距）",
    patch: {
      fontSizePt: 9.5,
      leadingEm: 0.78,
      listSpacingEm: 0.8,
      sectionGapEm: 0.14,
      marginXCm: 0.55,
      marginYCm: 0.75,
    },
  },
  {
    id: "standard",
    label: "标准",
    description: "黄金阅读密度（10pt / 均衡留白）",
    patch: {
      fontSizePt: 10,
      leadingEm: 0.86,
      listSpacingEm: 0.95,
      sectionGapEm: 0.2,
      marginXCm: 0.6,
      marginYCm: 1.0,
    },
  },
  {
    id: "relaxed",
    label: "舒展",
    description: "适合经历精简的新生简历（10.5pt / 宽松行距）",
    patch: {
      fontSizePt: 10.5,
      leadingEm: 0.96,
      listSpacingEm: 1.08,
      sectionGapEm: 0.28,
      marginXCm: 0.8,
      marginYCm: 1.15,
    },
  },
] as const;

export type LayoutVerdictKind = "ideal" | "sparse" | "dense" | "overflow" | "error";

export interface LayoutVerdict {
  kind: LayoutVerdictKind;
  badgeText: string;
  summaryZh: string;
  protectedPoolWarning?: string;
}

const MIN_TARGET_FILL_RATIO = 0.85;
const MAX_TARGET_FILL_RATIO = 0.95;

export function evaluateLayoutVerdict(
  telemetry: Pick<CompileTelemetry, "ok" | "pageCount" | "fillRatio" | "overflowPt">,
  opts?: { jdPool?: JDPool; versionTag?: string; totalVersions?: number },
): LayoutVerdict {
  const pct = Math.round(telemetry.fillRatio * 100);
  const isEarlyVersion =
    opts?.versionTag === "v0.1" ||
    /^v0\.1(\b|$)/i.test(opts?.versionTag ?? "") ||
    (typeof opts?.totalVersions === "number" && opts.totalVersions < 2);
  const poolWarning =
    opts?.jdPool === "protected" && isEarlyVersion
      ? { protectedPoolWarning: "保护池预警：当前目标属于「保护池」高优岗位，但简历仍处于 v0.1 初稿阶段。强烈建议先在「练兵池」中小公司投递并通过面试复盘迭代至 v0.3 后再投递心仪大厂！" }
      : {};

  if (!telemetry.ok) {
    return {
      kind: "error",
      badgeText: "编译错误",
      summaryZh: "[错误] Typst 编译失败，请根据行号与中文修复提示修正语法后重试。",
      ...poolWarning,
    };
  }
  if (telemetry.pageCount > 1) {
    const over = Math.max(1, Math.round(telemetry.overflowPt));
    return {
      kind: "overflow",
      badgeText: `溢出 ${telemetry.pageCount} 页 (+${over}pt)`,
      summaryZh: `[溢出] OVERFLOWED TO ${telemetry.pageCount} PAGES (+${over}pt)：违反一页铁律！请删减次要要点，或微调 @reversume-config 字号/行距/页边距收拢回 1 页。`,
      ...poolWarning,
    };
  }
  if (telemetry.fillRatio < MIN_TARGET_FILL_RATIO) {
    return {
      kind: "sparse",
      badgeText: `1 页 · 偏松 ${pct}%`,
      summaryZh: `[偏松] TOO SPARSE (${pct}%)：单页饱满度低于 85%–95% 建议区间，可补充 STAR 细节或调整行距。`,
      ...poolWarning,
    };
  }
  if (telemetry.fillRatio > MAX_TARGET_FILL_RATIO) {
    return {
      kind: "dense",
      badgeText: `1 页 · 极满 ${pct}%`,
      summaryZh: `[偏满] NEAR OVERFLOW (${pct}%)：单页饱满度高于 85%–95% 建议区间，可精简文字或调整间距。`,
      ...poolWarning,
    };
  }
  return {
    kind: "ideal",
    badgeText: `1 页 · 填充 ${pct}%`,
    summaryZh: `[理想] IDEAL 1-PAGE FIT (${pct}%)：单页版面饱满度处于黄金区间。`,
    ...poolWarning,
  };
}
