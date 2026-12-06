import { useState } from "react";
import {
  ONBOARDING_INTENT_OPTIONS,
  ONBOARDING_JD_CHANNELS_GUIDE,
  UI_PLACEHOLDERS,
} from "../../shared/placeholders.js";
import {
  RESUME_GRADE_OPTIONS,
  type JDPool,
  type ResumeIntentMode,
  type ResumeProfile,
} from "../../shared/schema.js";
import { Icon, ReversumeArtwork, cx } from "./ui.js";

export interface OnboardingCompletePayload {
  profile: Partial<ResumeProfile>;
  initialJd: {
    company: string;
    title: string;
    content: string;
    pool: JDPool;
  };
}

export interface OnboardingWizardProps {
  profile: ResumeProfile | undefined;
  reversumeDir?: string;
  cwdLabel?: string;
  /** True when re-opened from the deferred-JD top banner so the user can fill their first JD. */
  isDeferredCompletion?: boolean;
  busy?: boolean;
  onComplete: (payload: OnboardingCompletePayload) => Promise<void>;
  onDeferForChat: (profile: Partial<ResumeProfile>) => Promise<void>;
  onCancelDeferredModal?: () => void;
}

const DURATION_PRESETS = [
  "每周 4 天 · 可实习 3 个月以上",
  "每周 5 天 · 可实习 6 个月",
  "暑期全职 · 2~3 个月",
  "应届全职 · 随时到岗",
] as const;

const DEGREE_PRESETS = ["本科", "硕士", "博士", "专科"] as const;

const MIN_JD_CHARS = 30;

export function OnboardingWizard({
  profile,
  reversumeDir,
  cwdLabel,
  isDeferredCompletion = false,
  busy = false,
  onComplete,
  onDeferForChat,
  onCancelDeferredModal,
}: OnboardingWizardProps) {
  const ph = UI_PLACEHOLDERS.onboarding;

  const [step, setStep] = useState<1 | 2>(() => (isDeferredCompletion ? 2 : 1));
  const [name, setName] = useState(profile?.name ?? "");
  const [currentGrade, setCurrentGrade] = useState(profile?.currentGrade ?? "");
  const [school, setSchool] = useState(profile?.school ?? "");
  const [major, setMajor] = useState(profile?.major ?? "");
  const [degree, setDegree] = useState(profile?.degree || "本科");
  const [availableDuration, setAvailableDuration] = useState(
    profile?.availableDuration ?? "",
  );
  const [email, setEmail] = useState(profile?.email ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [targetRolesRaw, setTargetRolesRaw] = useState(
    (profile?.targetRoles ?? []).join("，"),
  );

  const [intentMode, setIntentMode] = useState<Exclude<ResumeIntentMode, "undecided">>(() =>
    profile?.intentMode === "targeted" ? "targeted" : "explore",
  );
  const [jdCompany, setJdCompany] = useState("");
  const [jdTitle, setJdTitle] = useState("");
  const [jdContent, setJdContent] = useState("");
  const [step1Attempted, setStep1Attempted] = useState(false);

  const canProceedStep1 =
    name.trim().length > 0 &&
    currentGrade.trim().length > 0 &&
    school.trim().length > 0 &&
    major.trim().length > 0;

  const jdContentLen = jdContent.trim().length;
  const canCompleteJd =
    canProceedStep1 &&
    jdCompany.trim().length > 0 &&
    jdTitle.trim().length > 0 &&
    jdContentLen >= MIN_JD_CHARS;

  const selectedPool: JDPool = intentMode === "targeted" ? "protected" : "practice";

  const buildProfilePayload = (modeOverride?: ResumeIntentMode): Partial<ResumeProfile> => {
    const targetRoles = targetRolesRaw
      .split(/[,，、/]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      name: name.trim(),
      currentGrade: currentGrade.trim(),
      school: school.trim(),
      major: major.trim(),
      degree: degree.trim() || undefined,
      availableDuration: availableDuration.trim() || undefined,
      email: email.trim(),
      phone: phone.trim(),
      targetRoles,
      intentMode: modeOverride ?? intentMode,
    };
  };

  const handleGoStep2 = () => {
    setStep1Attempted(true);
    if (!canProceedStep1) return;
    setStep(2);
  };

  const handleSubmitComplete = async () => {
    if (!canCompleteJd || busy) return;
    await onComplete({
      profile: buildProfilePayload(intentMode),
      initialJd: {
        company: jdCompany.trim(),
        title: jdTitle.trim(),
        content: jdContent.trim(),
        pool: selectedPool,
      },
    });
  };

  const handleDefer = async () => {
    if (busy) return;
    await onDeferForChat(buildProfilePayload("undecided"));
  };

  const dirDisplay = (reversumeDir || `${cwdLabel ?? "~"}/.reversume`).replace(
    /^.*?([^/\\]+[/\\]\.reversume)$/,
    "…/$1",
  );

  return (
    <div className="rvs-pane rvs-scroll rvs-onboarding-host" data-reversume-onboarding="" data-onboarding-step={step}>
      <div className="rvs-ob-wrap">
        {/* Top Masthead & Stepper */}
        <div className="rvs-ob-head">
          <div className="rvs-ob-title-row">
            <div className="rvs-ob-mark">
              <ReversumeArtwork size={20} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 className="rvs-ob-title">
                {isDeferredCompletion ? "补填首份目标岗位 JD · 完成分池建档" : "开启「逆向简历」求职建档"}
              </h2>
              <p className="rvs-ob-sub">
                以真实市场 JD 为靶心，先在「练兵池」验证转化率，打磨至 v0.3 后再精准出击「保护池」心仪企业
              </p>
            </div>
            {isDeferredCompletion && onCancelDeferredModal && (
              <button
                type="button"
                className="rvs-btn rvs-btn-sm"
                onClick={onCancelDeferredModal}
                data-onboarding-close-deferred=""
              >
                <Icon name="close" size={12} /> 暂回工作台
              </button>
            )}
          </div>

          <div className="rvs-ob-steps" role="tablist" aria-label="引导建档步骤">
            <button
              type="button"
              role="tab"
              aria-selected={step === 1}
              className={cx("rvs-ob-step", step === 1 && "is-active", canProceedStep1 && step === 2 && "is-done")}
              onClick={() => setStep(1)}
              data-onboarding-step-tab="1"
            >
              <span className="rvs-ob-step-num">
                {canProceedStep1 && step === 2 ? <Icon name="check" size={11} /> : "1"}
              </span>
              <span className="rvs-ob-step-text">
                <b>基本信息与当前阶段</b>
                <small>年级 · 院校专业 · 可实习时长</small>
              </span>
            </button>
            <div className="rvs-ob-step-line" />
            <button
              type="button"
              role="tab"
              aria-selected={step === 2}
              className={cx("rvs-ob-step", step === 2 && "is-active")}
              onClick={() => setStep(2)}
              data-onboarding-step-tab="2"
            >
              <span className="rvs-ob-step-num">2</span>
              <span className="rvs-ob-step-text">
                <b>求职意向分流与首份 JD（必修课）</b>
                <small>选择练兵池/保护池 · 录入首份真实岗位要求</small>
              </span>
            </button>
          </div>
        </div>

        {step === 1 ? (
          /* ======================== STEP 1: BASIC PROFILE ======================== */
          <div className="rvs-ob-card" data-onboarding-panel="step-1">
            <div className="rvs-ob-sec-head">
              <Icon name="graduation" size={15} />
              <span>第 1 步：填写个人基本情况与当前学业阶段</span>
              <span className="rvs-badge">将自动同步至 v0.1 起步简历页眉</span>
            </div>

            <div className="rvs-field">
              <label className="rvs-label">
                当前年级 / 求职阶段 <span className="rvs-req">*</span>
              </label>
              <div className="rvs-ob-grade-pills" role="radiogroup" aria-label="当前年级">
                {RESUME_GRADE_OPTIONS.map((grade) => {
                  const active = currentGrade === grade;
                  return (
                    <button
                      key={grade}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={cx("rvs-chip", active && "is-active")}
                      onClick={() => setCurrentGrade(grade)}
                      data-grade-option={grade}
                    >
                      {grade}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rvs-grid2">
              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-name">
                  姓名 <span className="rvs-req">*</span>
                </label>
                <input
                  id="rvs-ob-name"
                  className="rvs-input"
                  value={name}
                  onChange={(e) => setName(e.currentTarget.value)}
                  placeholder={ph.name}
                  data-onboarding-name=""
                />
              </div>

              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-school">
                  学校 <span className="rvs-req">*</span>
                </label>
                <input
                  id="rvs-ob-school"
                  className="rvs-input"
                  value={school}
                  onChange={(e) => setSchool(e.currentTarget.value)}
                  placeholder={ph.school}
                  data-onboarding-school=""
                />
              </div>
            </div>

            <div className="rvs-grid2">
              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-major">
                  专业 <span className="rvs-req">*</span>
                </label>
                <input
                  id="rvs-ob-major"
                  className="rvs-input"
                  value={major}
                  onChange={(e) => setMajor(e.currentTarget.value)}
                  placeholder={ph.major}
                  data-onboarding-major=""
                />
              </div>

              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-degree">
                  学历层次
                </label>
                <div className="rvs-row">
                  <input
                    id="rvs-ob-degree"
                    className="rvs-input"
                    style={{ flex: 1 }}
                    value={degree}
                    onChange={(e) => setDegree(e.currentTarget.value)}
                    placeholder={ph.degree}
                  />
                  <div className="rvs-row" style={{ gap: 4, flex: "none" }}>
                    {DEGREE_PRESETS.slice(0, 2).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={cx("rvs-chip", degree === d && "is-active")}
                        style={{ height: 28, padding: "0 8px" }}
                        onClick={() => setDegree(d)}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="rvs-field">
              <label className="rvs-label" htmlFor="rvs-ob-duration">
                <Icon name="calendar" size={12} /> 可实习时长 / 到岗时间
              </label>
              <input
                id="rvs-ob-duration"
                className="rvs-input"
                value={availableDuration}
                onChange={(e) => setAvailableDuration(e.currentTarget.value)}
                placeholder={ph.availableDuration}
                data-onboarding-duration=""
              />
              <div className="rvs-row-wrap" style={{ marginTop: 6 }}>
                {DURATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={cx("rvs-chip", availableDuration === preset && "is-active")}
                    style={{ height: 22, fontSize: 11, padding: "0 7px" }}
                    onClick={() => setAvailableDuration(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="rvs-grid2">
              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-email">
                  联系邮箱（选填）
                </label>
                <input
                  id="rvs-ob-email"
                  className="rvs-input"
                  value={email}
                  onChange={(e) => setEmail(e.currentTarget.value)}
                  placeholder={ph.email}
                />
              </div>

              <div className="rvs-field">
                <label className="rvs-label" htmlFor="rvs-ob-phone">
                  联系电话（选填）
                </label>
                <input
                  id="rvs-ob-phone"
                  className="rvs-input"
                  value={phone}
                  onChange={(e) => setPhone(e.currentTarget.value)}
                  placeholder={ph.phone}
                />
              </div>
            </div>

            <div className="rvs-field">
              <label className="rvs-label" htmlFor="rvs-ob-roles">
                意向方向关键词（选填）
              </label>
              <input
                id="rvs-ob-roles"
                className="rvs-input"
                value={targetRolesRaw}
                onChange={(e) => setTargetRolesRaw(e.currentTarget.value)}
                placeholder={ph.targetRoles}
              />
            </div>

            <div className="rvs-ob-foot">
              <div className="rvs-muted" style={{ fontSize: 11.5 }}>
                {step1Attempted && !canProceedStep1 ? (
                  <span style={{ color: "var(--rvs-err)", fontWeight: 500 }}>
                    请先填写必填项：当前年级、姓名、学校与专业
                  </span>
                ) : (
                  <>
                    本地数据目录 <span className="rvs-mono">{dirDisplay}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                className="rvs-btn rvs-btn-primary rvs-ob-cta"
                disabled={!canProceedStep1}
                onClick={handleGoStep2}
                data-onboarding-next=""
              >
                <span>下一步：选择求职分池并录入首份 JD</span>
                <Icon name="arrowRight" size={13} />
              </button>
            </div>
          </div>
        ) : (
          /* ======================== STEP 2: INTENT & MANDATORY FIRST JD ======================== */
          <div className="rvs-ob-stack" data-onboarding-panel="step-2">
            {/* 1. Intent Pool Cards */}
            <div className="rvs-ob-card">
              <div className="rvs-ob-sec-head">
                <Icon name="matrix" size={15} />
                <span>1. 选择当前求职意向类型（决定首份 JD 自动归入哪个池）</span>
              </div>

              <div className="rvs-ob-intents" role="radiogroup" aria-label="求职意向分池">
                {ONBOARDING_INTENT_OPTIONS.map((opt) => {
                  const active = intentMode === opt.mode;
                  const isProtected = opt.pool === "protected";
                  return (
                    <div
                      key={opt.mode}
                      role="radio"
                      tabIndex={0}
                      aria-checked={active}
                      className={cx("rvs-ob-intent", active && "is-active", isProtected && "is-protected")}
                      onClick={() => setIntentMode(opt.mode)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setIntentMode(opt.mode);
                        }
                      }}
                      data-intent-option={opt.mode}
                    >
                      <div className="rvs-ob-intent-top">
                        <span className="rvs-radio" />
                        <span className="rvs-ob-intent-title">{opt.title}</span>
                        <span
                          className={cx(
                            "rvs-badge",
                            isProtected ? "rvs-badge-warn" : "rvs-badge-ok",
                          )}
                          style={{ marginLeft: "auto" }}
                        >
                          <Icon name={isProtected ? "shieldAlert" : "spark"} size={11} />
                          {isProtected ? "保护池" : "练兵池"}
                        </span>
                      </div>
                      <div className="rvs-ob-intent-desc">{opt.description}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Zero-base JD Search Guide Card */}
            <div className="rvs-ob-card rvs-ob-guide-card" data-onboarding-jd-guide="">
              <div className="rvs-ob-sec-head">
                <Icon name="search" size={14} />
                <span>2. {ONBOARDING_JD_CHANNELS_GUIDE.title}</span>
                <span className="rvs-badge rvs-badge-brand" style={{ marginLeft: "auto" }}>
                  {ONBOARDING_JD_CHANNELS_GUIDE.searchFormula}
                </span>
              </div>
              <div className="rvs-ob-channels">
                {ONBOARDING_JD_CHANNELS_GUIDE.channels.map((ch) => (
                  <div key={ch.id} className="rvs-ob-channel">
                    <div className="rvs-row" style={{ justifyContent: "space-between" }}>
                      <b className="rvs-ob-channel-name">{ch.name}</b>
                      <span className="rvs-badge">{ch.tag}</span>
                    </div>
                    <div className="rvs-ob-channel-tip">{ch.searchTip}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Mandatory First JD Form */}
            <div className="rvs-ob-card">
              <div className="rvs-ob-sec-head">
                <Icon name="building" size={15} />
                <span>3. 亲手录入你的第一份目标岗位 JD（必修课）</span>
                <span
                  className={cx(
                    "rvs-badge",
                    selectedPool === "protected" ? "rvs-badge-warn" : "rvs-badge-ok",
                  )}
                  style={{ marginLeft: "auto" }}
                >
                  将存入：{selectedPool === "protected" ? "保护池 (protected)" : "练兵池 (practice)"}
                </span>
              </div>

              <div className="rvs-grid2">
                <div className="rvs-field">
                  <label className="rvs-label" htmlFor="rvs-ob-jd-company">
                    公司名称 <span className="rvs-req">*</span>
                  </label>
                  <input
                    id="rvs-ob-jd-company"
                    className="rvs-input"
                    value={jdCompany}
                    onChange={(e) => setJdCompany(e.currentTarget.value)}
                    placeholder={ph.jdCompany}
                    data-onboarding-jd-company=""
                  />
                </div>

                <div className="rvs-field">
                  <label className="rvs-label" htmlFor="rvs-ob-jd-title">
                    岗位名称 <span className="rvs-req">*</span>
                  </label>
                  <input
                    id="rvs-ob-jd-title"
                    className="rvs-input"
                    value={jdTitle}
                    onChange={(e) => setJdTitle(e.currentTarget.value)}
                    placeholder={ph.jdTitle}
                    data-onboarding-jd-title=""
                  />
                </div>
              </div>

              <div className="rvs-field">
                <div className="rvs-row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
                  <label className="rvs-label" htmlFor="rvs-ob-jd-content" style={{ marginBottom: 0 }}>
                    JD 岗位职责与任职要求正文 <span className="rvs-req">*</span>
                  </label>
                  <span
                    className={cx(
                      "rvs-badge",
                      jdContentLen >= MIN_JD_CHARS ? "rvs-badge-ok" : undefined,
                    )}
                    data-onboarding-jd-count=""
                  >
                    已输入 {jdContentLen} 字 / 至少 {MIN_JD_CHARS} 字
                  </span>
                </div>
                <textarea
                  id="rvs-ob-jd-content"
                  className="rvs-textarea"
                  style={{ minHeight: 68 }}
                  value={jdContent}
                  onChange={(e) => setJdContent(e.currentTarget.value)}
                  placeholder={ph.jdContent}
                  data-onboarding-jd-content=""
                />
              </div>

              <div className="rvs-ob-foot">
                <button
                  type="button"
                  className="rvs-btn"
                  disabled={busy}
                  onClick={() => setStep(1)}
                  data-onboarding-prev=""
                >
                  <Icon name="back" size={12} /> 上一步
                </button>

                <div className="rvs-ob-hint">
                  <Icon name="lightbulb" size={13} />
                  <span>{ph.mandatoryJdHint}</span>
                </div>

                <button
                  type="button"
                  className="rvs-btn rvs-btn-primary rvs-ob-cta"
                  disabled={!canCompleteJd || busy}
                  onClick={() => void handleSubmitComplete()}
                  data-onboarding-submit=""
                >
                  {busy ? (
                    <Icon name="loader" size={13} className="rvs-spin" />
                  ) : (
                    <Icon name="checkCircle" size={13} />
                  )}
                  <span>完成建档并生成路线规划 →</span>
                </button>
              </div>
            </div>

            {/* 4. Single Undecided Career Exploration Branch */}
            {!isDeferredCompletion && (
              <div className="rvs-ob-undecided" data-onboarding-undecided-bar="">
                <div className="rvs-ob-undecided-info">
                  <Icon name="compass" size={15} />
                  <div>
                    <b>还没有确定具体想投什么岗位？</b>
                    <span>
                      先保存第 1 步学业信息，右侧「评估专家」将结合你的专业与年级推荐 2~3 个切入方向及招聘平台搜索词
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="rvs-btn"
                  disabled={busy}
                  onClick={() => void handleDefer()}
                  data-onboarding-undecided=""
                >
                  <span>我还没有意向岗位，和 AI 聊聊 →</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
