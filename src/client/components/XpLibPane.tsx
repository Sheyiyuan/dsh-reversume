import { useMemo, useRef, useState, type DragEvent } from "react";
import type { ImportApplyResult } from "../../shared/api-types.js";
import { UI_PLACEHOLDERS } from "../../shared/placeholders.js";
import {
  RESUME_SECTIONS,
  getSectionLabel,
  normalizeResumeSection,
  type BulletRecord,
  type ExperienceRecord,
  type ResumeProfile,
} from "../../shared/schema.js";
import { errorMessage } from "../api.js";
import { useStudio } from "../context.js";
import { ImportModal, isImportableFile } from "./ImportModal.js";
import { SectionVectorIcon } from "./icons.js";
import { EmptyState, Icon, TagInput, TypstInline, cx } from "./ui.js";

const FILTER_SECTIONS = ["internship", "project", "campus", "award", "volunteer"] as const;

const SECTION_TINT: Record<string, string> = {
  education: "#0284c7",
  internship: "#4176e6",
  project: "#d97706",
  campus: "#059669",
  award: "#dc2626",
  volunteer: "#db2777",
  skill: "#475569",
  summary: "#7c3aed",
  other: "#64748b",
};

const PROFILE_FIELDS: Array<{ key: keyof ResumeProfile; label: string; placeholder?: string }> = [
  { key: "name", label: "姓名", placeholder: UI_PLACEHOLDERS.profile.name },
  { key: "nameAlt", label: "脱敏化名", placeholder: UI_PLACEHOLDERS.profile.redactAlias },
  { key: "school", label: "学校", placeholder: UI_PLACEHOLDERS.profile.school },
  { key: "major", label: "专业", placeholder: UI_PLACEHOLDERS.profile.major },
  { key: "degree", label: "学历", placeholder: UI_PLACEHOLDERS.profile.degree },
  { key: "graduationYear", label: "毕业年份", placeholder: UI_PLACEHOLDERS.profile.gradYear },
  { key: "phone", label: "电话", placeholder: UI_PLACEHOLDERS.profile.phone },
  { key: "email", label: "邮箱", placeholder: UI_PLACEHOLDERS.profile.email },
  { key: "github", label: "GitHub", placeholder: UI_PLACEHOLDERS.profile.github },
  { key: "website", label: "个人网站", placeholder: UI_PLACEHOLDERS.profile.website },
  { key: "politicalStatus", label: "政治面貌", placeholder: UI_PLACEHOLDERS.profile.politicalStatus },
  { key: "hometown", label: "籍贯", placeholder: UI_PLACEHOLDERS.profile.hometown },
];

type BulletDraft = Partial<BulletRecord> & { expId: string };

/** Tab 2 — Two-tier Experience Library (`Experience` -> `STAR Bullets`) with drag-drop import. */
export function XpLibPane() {
  const { api, workspace, patchWorkspace, toast, reload } = useStudio();
  const [section, setSection] = useState<string | undefined>();
  const [tag, setTag] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => {
    const first = workspace?.experiences?.[0]?.id;
    return first ? new Set([first]) : new Set();
  });
  const [importFile, setImportFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [creatingExp, setCreatingExp] = useState(false);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const experiences = workspace?.experiences ?? [];
  const bullets = workspace?.bullets ?? [];

  const bulletsByExp = useMemo(() => {
    const map = new Map<string, BulletRecord[]>();
    for (const b of bullets) {
      const arr = map.get(b.expId) ?? [];
      arr.push(b);
      map.set(b.expId, arr);
    }
    return map;
  }, [bullets]);

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of experiences) for (const t of e.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const b of bullets) for (const t of b.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [experiences, bullets]);

  const sectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of experiences) {
      const s = normalizeResumeSection(e.section);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return counts;
  }, [experiences]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return experiences
      .filter((e) => {
        const s = normalizeResumeSection(e.section);
        if (section === "__rest") {
          if ((FILTER_SECTIONS as readonly string[]).includes(s)) return false;
        } else if (section && s !== section) return false;
        const own = bulletsByExp.get(e.id) ?? [];
        if (tag && !(e.tags ?? []).includes(tag) && !own.some((b) => (b.tags ?? []).includes(tag))) return false;
        if (q) {
          const hay = `${e.title} ${e.role} ${e.period} ${e.summary} ${own.map((b) => b.typstSpec).join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ia = RESUME_SECTIONS.findIndex((m) => m.id === normalizeResumeSection(a.section));
        const ib = RESUME_SECTIONS.findIndex((m) => m.id === normalizeResumeSection(b.section));
        return ia - ib || (b.period ?? "").localeCompare(a.period ?? "");
      });
  }, [experiences, bulletsByExp, section, tag, query]);

  const restCount = [...sectionCounts.entries()]
    .filter(([s]) => !(FILTER_SECTIONS as readonly string[]).includes(s))
    .reduce((n, [, c]) => n + c, 0);

  const pickFile = (file: File | undefined | null) => {
    if (!file) return;
    if (!isImportableFile(file)) {
      toast("仅支持 .pdf / .docx / .md / .txt 简历文件", "warn");
      return;
    }
    setImportFile(file);
  };

  const onDragEnter = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepth.current = 0;
    setDragging(false);
    pickFile(e.dataTransfer.files?.[0]);
  };

  const onImported = async (r: ImportApplyResult) => {
    setImportFile(null);
    if (r.appliedMode === "snapshot") {
      toast(`已存为快照版本${r.snapshotVersion ? `「${r.snapshotVersion.name}」` : ""}`, "success");
    } else {
      toast(`导入完成：经历库共 ${r.totalExperiences} 段经历 / ${r.totalBullets} 条要点`, "success");
    }
    await reload();
  };

  const applyLists = (res: { experiences: ExperienceRecord[]; bullets: BulletRecord[] }) =>
    patchWorkspace((prev) => ({ ...prev, experiences: res.experiences, bullets: res.bullets }));

  const saveExperience = async (exp: Partial<ExperienceRecord> & { title: string }) => {
    try {
      const res = await api.upsertXp({ experiences: [exp] });
      applyLists(res);
      toast("经历已保存", "success");
      return true;
    } catch (err) {
      toast(`保存失败：${errorMessage(err)}`, "error");
      return false;
    }
  };

  const saveBullet = async (b: BulletDraft) => {
    if (!b.typstSpec?.trim()) {
      toast("要点正文（typstSpec）不能为空", "warn");
      return false;
    }
    try {
      const res = await api.upsertXp({ bullets: [{ ...b, typstSpec: b.typstSpec.trim() }] });
      applyLists(res);
      toast("要点已保存", "success");
      return true;
    } catch (err) {
      toast(`保存失败：${errorMessage(err)}`, "error");
      return false;
    }
  };

  const removeRecords = async (ids: string[], label: string) => {
    try {
      const res = await api.deleteXp(ids, true);
      applyLists(res);
      toast(`已删除${label}`, "success");
    } catch (err) {
      toast(`删除失败：${errorMessage(err)}`, "error");
    }
  };

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  const verifiedTotal = bullets.filter((b) => b.verified).length;

  return (
    <div
      className="rvs-pane"
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      data-reversume-xplib=""
    >
      {/* Aligned 40px top subbar */}
      <div className="rvs-subbar">
        <Icon name="library" size={14} />
        <b style={{ fontSize: 12.5 }}>双档经历库</b>
        <span className="rvs-badge">{experiences.length} 段经历</span>
        <span className="rvs-badge rvs-badge-brand">{bullets.length} 要点</span>
        <span className="rvs-badge rvs-badge-ok">已核实 {verifiedTotal}</span>
        <div className="rvs-spacer" />
        <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => fileInput.current?.click()} data-reversume-import-btn="">
          <Icon name="upload" size={12} /> 导入旧简历
        </button>
        <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-primary" onClick={() => setCreatingExp(true)}>
          <Icon name="plus" size={12} /> 新增经历
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          accept=".pdf,.docx,.md,.markdown,.txt"
          onChange={(e) => {
            pickFile(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
      </div>

      <div className="rvs-xp-body rvs-scroll">
        <div
          className="rvs-dropzone"
          role="button"
          tabIndex={0}
          onClick={() => fileInput.current?.click()}
          onKeyDown={(e) => e.key === "Enter" && fileInput.current?.click()}
        >
          <div className="rvs-dropzone-icon">
            <Icon name="upload" size={15} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 12 }}>拖入旧简历文件，自动拆解进双档经历库</div>
            <div className="rvs-muted" style={{ fontSize: 11 }}>
              支持 PDF / DOCX / Markdown · 预检后可选增量合并、重建或仅存历史快照
            </div>
          </div>
          <span className="rvs-btn rvs-btn-sm">选择文件</span>
        </div>

        {workspace && <ProfileCard profile={workspace.profile} />}

        <div className="rvs-filters">
          <div className="rvs-row">
            <div className="rvs-search">
              <Icon name="search" size={13} />
              <input
                className="rvs-input"
                placeholder={UI_PLACEHOLDERS.xpLib.search}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
            </div>
          </div>
          <div className="rvs-row-wrap">
            <button type="button" className={cx("rvs-chip", !section && "is-active")} onClick={() => setSection(undefined)}>
              全部 <span className="rvs-chip-count">{experiences.length}</span>
            </button>
            {FILTER_SECTIONS.map((s) => (
              <button
                key={s}
                type="button"
                className={cx("rvs-chip", section === s && "is-active")}
                onClick={() => setSection(section === s ? undefined : s)}
              >
                {getSectionLabel(s).replace(/经历|情况|活动/, "")}
                <span className="rvs-chip-count">{sectionCounts.get(s) ?? 0}</span>
              </button>
            ))}
            {restCount > 0 && (
              <button
                type="button"
                className={cx("rvs-chip", section === "__rest" && "is-active")}
                onClick={() => setSection(section === "__rest" ? undefined : "__rest")}
              >
                教育/技能/其他 <span className="rvs-chip-count">{restCount}</span>
              </button>
            )}
          </div>
          {tagCounts.length > 0 && (
            <div className="rvs-row-wrap">
              <span className="rvs-muted" style={{ fontSize: 11 }}>
                岗位标签
              </span>
              {tagCounts.map(([t, n]) => (
                <button
                  key={t}
                  type="button"
                  className={cx("rvs-chip", tag === t && "is-active")}
                  style={{ height: 21, fontSize: 10.5, padding: "0 7px" }}
                  onClick={() => setTag(tag === t ? undefined : t)}
                >
                  #{t} <span className="rvs-chip-count">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {creatingExp && (
          <ExperienceEditor
            initial={{ section: section && section !== "__rest" ? section : "internship", title: "", role: "", period: "", summary: "" }}
            onCancel={() => setCreatingExp(false)}
            onSave={async (exp) => {
              if (await saveExperience(exp)) setCreatingExp(false);
            }}
          />
        )}

        {experiences.length === 0 && !creatingExp ? (
          <EmptyState
            icon="library"
            title="经历库还是空的"
            hint="拖入一份旧简历自动拆解，或手动新增经历。每段「经历」下挂多条「STAR 要点」，供不同岗位逆向挑选。"
          />
        ) : filtered.length === 0 && !creatingExp ? (
          <EmptyState icon="search" title="没有匹配的经历" hint="换个筛选条件或关键词试试。" />
        ) : null}

        {filtered.map((exp) => (
          <ExperienceCard
            key={exp.id}
            exp={exp}
            bullets={bulletsByExp.get(exp.id) ?? []}
            open={open.has(exp.id)}
            highlightTag={tag}
            onToggle={() => toggle(exp.id)}
            onSaveExp={saveExperience}
            onDeleteExp={() => removeRecords([exp.id], `经历「${exp.title}」及其要点`)}
            onSaveBullet={saveBullet}
            onDeleteBullet={(b) => removeRecords([b.id], "要点")}
          />
        ))}
      </div>

      {dragging && (
        <div className="rvs-drop-overlay">
          <Icon name="upload" size={26} />
          松开以导入简历
          <small>PDF / DOCX / Markdown</small>
        </div>
      )}
      {importFile && <ImportModal file={importFile} onClose={() => setImportFile(null)} onApplied={(r) => void onImported(r)} />}
    </div>
  );
}

/* ------------------------------------------------------------ profile */

function ProfileCard({ profile }: { profile: ResumeProfile }) {
  const { api, patchWorkspace, toast } = useStudio();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ResumeProfile>(profile);
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState(profile);
  if (profile !== baseline) {
    setBaseline(profile);
    setForm(profile);
  }
  const dirty = PROFILE_FIELDS.some((f) => (form[f.key] ?? "") !== (profile[f.key] ?? ""));
  const filled = PROFILE_FIELDS.filter((f) => String(profile[f.key] ?? "").trim()).length;

  const save = async () => {
    setSaving(true);
    try {
      const patch: Partial<ResumeProfile> = {};
      for (const f of PROFILE_FIELDS) (patch as Record<string, unknown>)[f.key] = form[f.key] ?? "";
      const res = await api.saveProfile(patch);
      patchWorkspace((prev) => ({ ...prev, profile: res.profile }));
      toast("个人信息已保存", "success");
    } catch (err) {
      toast(`保存失败：${errorMessage(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rvs-panel">
      <button type="button" className="rvs-panel-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="rvs-avatar">
          {profile.name ? profile.name.slice(0, 1) : <Icon name="user" size={13} />}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 12.5 }}>{profile.name || UI_PLACEHOLDERS.profile.emptyTitle}</div>
          <div className="rvs-muted rvs-ellipsis" style={{ fontSize: 11.5 }}>
            {[profile.school, profile.major, profile.degree].filter(Boolean).join(" · ") || UI_PLACEHOLDERS.profile.eduFallbackLine}
          </div>
        </div>
        <span className={cx("rvs-badge", filled >= 7 ? "rvs-badge-ok" : "rvs-badge-warn")}>
          资料 {filled}/{PROFILE_FIELDS.length}
        </span>
        <Icon name="chevron" size={12} className={open ? undefined : "rvs-rot"} />
      </button>
      {open && (
        <div className="rvs-panel-body">
          <div className="rvs-grid2">
            {PROFILE_FIELDS.map((f) => (
              <label key={f.key} className="rvs-field">
                <span className="rvs-label">{f.label}</span>
                <input
                  className="rvs-input"
                  value={String(form[f.key] ?? "")}
                  placeholder={f.placeholder}
                  onChange={(e) => setForm({ ...form, [f.key]: e.currentTarget.value })}
                />
              </label>
            ))}
          </div>
          <div className="rvs-row" style={{ marginTop: 8, justifyContent: "flex-end" }}>
            <span className="rvs-muted" style={{ fontSize: 11, marginRight: "auto" }}>
              邮箱中的 @ 会在 Typst 中自动转义；开启「脱敏预览」可一键打码。
            </span>
            <button type="button" className="rvs-btn rvs-btn-sm" disabled={!dirty} onClick={() => setForm(profile)}>
              还原
            </button>
            <button type="button" className="rvs-btn rvs-btn-sm rvs-btn-primary" disabled={!dirty || saving} onClick={() => void save()}>
              <Icon name="save" size={12} /> 保存资料
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------- experience */

function ExperienceEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: Partial<ExperienceRecord>;
  onSave: (exp: Partial<ExperienceRecord> & { title: string }) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Partial<ExperienceRecord>>(initial);
  return (
    <div className="rvs-star" style={{ borderColor: "var(--rvs-brand)" }}>
      <div className="rvs-grid2">
        <label className="rvs-field">
          <span className="rvs-label">经历名称 *</span>
          <input
            className="rvs-input"
            autoFocus
            value={form.title ?? ""}
            placeholder={UI_PLACEHOLDERS.experience.title}
            onChange={(e) => setForm({ ...form, title: e.currentTarget.value })}
          />
        </label>
        <label className="rvs-field">
          <span className="rvs-label">所属模块</span>
          <select className="rvs-select" value={normalizeResumeSection(form.section)} onChange={(e) => setForm({ ...form, section: e.currentTarget.value })}>
            {RESUME_SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="rvs-field">
          <span className="rvs-label">角色 / 职务</span>
          <input className="rvs-input" value={form.role ?? ""} placeholder={UI_PLACEHOLDERS.experience.role} onChange={(e) => setForm({ ...form, role: e.currentTarget.value })} />
        </label>
        <label className="rvs-field">
          <span className="rvs-label">起止时间</span>
          <input className="rvs-input" value={form.period ?? ""} placeholder={UI_PLACEHOLDERS.experience.period} onChange={(e) => setForm({ ...form, period: e.currentTarget.value })} />
        </label>
      </div>
      <label className="rvs-field">
        <span className="rvs-label">副标题 / 部门地点</span>
        <input className="rvs-input" value={form.subtitle ?? ""} placeholder={UI_PLACEHOLDERS.experience.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.currentTarget.value })} />
      </label>
      <label className="rvs-field">
        <span className="rvs-label">原始事件概述（越完整，审讯官越能深挖量化成果）</span>
        <textarea
          className="rvs-textarea"
          rows={3}
          value={form.summary ?? ""}
          placeholder={UI_PLACEHOLDERS.experience.summary}
          onChange={(e) => setForm({ ...form, summary: e.currentTarget.value })}
        />
      </label>
      <label className="rvs-field">
        <span className="rvs-label">岗位标签</span>
        <TagInput value={form.tags ?? []} onChange={(tags) => setForm({ ...form, tags })} placeholder={UI_PLACEHOLDERS.experience.tags} />
      </label>
      <div className="rvs-row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="rvs-btn rvs-btn-sm" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className="rvs-btn rvs-btn-sm rvs-btn-primary"
          disabled={!form.title?.trim()}
          onClick={() => void onSave({ ...form, kind: "experience", title: form.title!.trim() } as Partial<ExperienceRecord> & { title: string })}
        >
          <Icon name="check" size={12} /> 保存经历
        </button>
      </div>
    </div>
  );
}

function ExperienceCard({
  exp,
  bullets,
  open,
  highlightTag,
  onToggle,
  onSaveExp,
  onDeleteExp,
  onSaveBullet,
  onDeleteBullet,
}: {
  exp: ExperienceRecord;
  bullets: BulletRecord[];
  open: boolean;
  highlightTag?: string;
  onToggle: () => void;
  onSaveExp: (exp: Partial<ExperienceRecord> & { title: string }) => Promise<boolean>;
  onDeleteExp: () => void;
  onSaveBullet: (b: BulletDraft) => Promise<boolean>;
  onDeleteBullet: (b: BulletRecord) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const s = normalizeResumeSection(exp.section);
  const tint = SECTION_TINT[s] ?? SECTION_TINT.other;
  const verified = bullets.filter((b) => b.verified).length;

  return (
    <div className={cx("rvs-exp", open && "is-open")}>
      <div
        className="rvs-exp-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => e.key === "Enter" && onToggle()}
      >
        <span className="rvs-exp-icon" style={{ background: `color-mix(in srgb, ${tint} 12%, transparent)`, color: tint }}>
          <SectionVectorIcon section={s} size={14} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="rvs-exp-title rvs-ellipsis">{exp.title}</div>
          <div className="rvs-exp-sub rvs-ellipsis">
            {[exp.role, exp.period, exp.subtitle].filter(Boolean).join(" · ") || getSectionLabel(exp.section)}
          </div>
        </div>
        <div className="rvs-exp-stats">
          <span className="rvs-badge" title="STAR 要点数">
            {bullets.length} 要点
          </span>
          {bullets.length > 0 && (
            <span className={cx("rvs-badge", verified === bullets.length ? "rvs-badge-ok" : "rvs-badge-warn")} title="已核实 / 总数">
              <Icon name="check" size={10} />
              {verified}/{bullets.length}
            </span>
          )}
          <Icon name="chevron" size={12} className={open ? undefined : "rvs-rot"} />
        </div>
      </div>
      {open && (
        <div className="rvs-exp-body">
          {editing ? (
            <div style={{ paddingTop: 8 }}>
              <ExperienceEditor
                initial={exp}
                onCancel={() => setEditing(false)}
                onSave={async (next) => {
                  if (await onSaveExp({ ...next, id: exp.id })) setEditing(false);
                }}
              />
            </div>
          ) : (
            <div style={{ paddingTop: 8 }}>
              <div className="rvs-row" style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: "var(--rvs-fg2)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                  {exp.summary || <span className="rvs-muted">暂无原始事件概述。补充业务背景、规模与你的职责，审讯官能问得更准。</span>}
                </div>
                <button type="button" className="rvs-icon-btn rvs-icon-btn-sm" title="编辑经历" onClick={() => setEditing(true)}>
                  <Icon name="edit" size={12} />
                </button>
                <button
                  type="button"
                  className="rvs-icon-btn rvs-icon-btn-sm is-danger"
                  title={confirm ? "再次点击：删除经历及其全部要点" : "删除经历"}
                  style={confirm ? { color: "var(--rvs-err)", background: "var(--rvs-err-soft)" } : undefined}
                  onClick={() => (confirm ? onDeleteExp() : setConfirm(true))}
                  onMouseLeave={() => setConfirm(false)}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
              {(exp.tags?.length ?? 0) > 0 && (
                <div className="rvs-row-wrap" style={{ marginTop: 6 }}>
                  {exp.tags!.map((t) => (
                    <span key={t} className={cx("rvs-badge", t === highlightTag && "rvs-badge-brand")}>
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="rvs-row">
            <span className="rvs-section-title" style={{ margin: 0 }}>
              <Icon name="star" size={11} /> STAR 要点列表
            </span>
            <div className="rvs-spacer" />
            <button type="button" className="rvs-btn rvs-btn-sm" onClick={() => setAdding(true)}>
              <Icon name="plus" size={12} /> 新增要点
            </button>
          </div>
          {adding && (
            <BulletEditor
              initial={{ expId: exp.id, star: { s: "", t: "", a: "", r: "" }, tags: [], verified: false, typstSpec: "" }}
              onCancel={() => setAdding(false)}
              onSave={async (b) => {
                if (await onSaveBullet(b)) setAdding(false);
              }}
            />
          )}
          {bullets.length === 0 && !adding && (
            <div className="rvs-muted" style={{ fontSize: 11.5, padding: "2px 0 4px" }}>
              还没有要点。可手动添加，或在对话里让「审讯官」按 STAR 帮你深挖可量化成果。
            </div>
          )}
          {bullets.map((b) => (
            <BulletCard key={b.id} bullet={b} highlightTag={highlightTag} onSave={onSaveBullet} onDelete={() => onDeleteBullet(b)} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- bullets */

function BulletCard({
  bullet,
  highlightTag,
  onSave,
  onDelete,
}: {
  bullet: BulletRecord;
  highlightTag?: string;
  onSave: (b: BulletDraft) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (editing) {
    return (
      <BulletEditor
        initial={bullet}
        onCancel={() => setEditing(false)}
        onSave={async (b) => {
          if (await onSave({ ...b, id: bullet.id })) setEditing(false);
        }}
      />
    );
  }
  const star = bullet.star ?? { s: "", t: "", a: "", r: "" };
  const hasStar = !!(star.s || star.t || star.a || star.r);
  return (
    <div className={cx("rvs-star", bullet.verified && "is-verified")}>
      <div className="rvs-star-summary" onClick={() => setEditing(true)} title="点击编辑 STAR 要点">
        <div className="rvs-star-preview" style={{ flex: 1, minWidth: 0 }}>
          <TypstInline text={bullet.typstSpec} />
        </div>
        <button
          type="button"
          className="rvs-icon-btn rvs-icon-btn-sm"
          title={bullet.verified ? "取消核实标记" : "标记为已核实（经审讯确认真实可答）"}
          style={bullet.verified ? { color: "var(--rvs-ok)" } : undefined}
          onClick={(e) => {
            e.stopPropagation();
            void onSave({ ...bullet, verified: !bullet.verified });
          }}
        >
          <Icon name="checkCircle" size={13} />
        </button>
        <button
          type="button"
          className="rvs-icon-btn rvs-icon-btn-sm is-danger"
          title={confirm ? "再次点击确认删除" : "删除要点"}
          style={confirm ? { color: "var(--rvs-err)" } : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (confirm) onDelete();
            else setConfirm(true);
          }}
          onMouseLeave={() => setConfirm(false)}
        >
          <Icon name="trash" size={12} />
        </button>
      </div>
      {hasStar && (
        <div className="rvs-star-grid" style={{ fontSize: 11, color: "var(--rvs-fg3)" }}>
          {(["s", "t", "a", "r"] as const).map((k) =>
            star[k] ? (
              <div key={k} className="rvs-ellipsis" title={star[k]}>
                <span className={cx("rvs-star-k", k)}>{k.toUpperCase()}</span>
                {star[k]}
              </div>
            ) : null,
          )}
        </div>
      )}
      <div className="rvs-row-wrap">
        {bullet.verified ? (
          <span className="rvs-badge rvs-badge-ok">
            <Icon name="check" size={10} /> 已核实
          </span>
        ) : (
          <span className="rvs-badge rvs-badge-warn">待审讯</span>
        )}
        {bullet.topic && <span className="rvs-badge rvs-badge-brand">{bullet.topic}</span>}
        {(bullet.tags ?? []).map((t) => (
          <span key={t} className={cx("rvs-badge", t === highlightTag && "rvs-badge-brand")}>
            #{t}
          </span>
        ))}
        {(bullet.metrics ?? []).map((m) => (
          <span key={m} className="rvs-badge rvs-badge-ok" style={{ background: "transparent" }}>
            {m}
          </span>
        ))}
      </div>
    </div>
  );
}

function BulletEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: BulletDraft;
  onSave: (b: BulletDraft) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<BulletDraft>(initial);
  const star = form.star ?? { s: "", t: "", a: "", r: "" };
  const setStar = (k: "s" | "t" | "a" | "r", v: string) => setForm({ ...form, star: { ...star, [k]: v } });
  const labels = { s: "情境 Situation", t: "任务 Task", a: "行动 Action", r: "结果 Result（量化）" };
  return (
    <div className="rvs-star" style={{ borderColor: "var(--rvs-brand)" }}>
      <div className="rvs-star-grid">
        {(["s", "t", "a", "r"] as const).map((k) => (
          <label key={k} className="rvs-field">
            <span className="rvs-label">
              <span className={cx("rvs-star-k", k)}>{k.toUpperCase()}</span>
              {labels[k]}
            </span>
            <textarea
              className="rvs-textarea"
              rows={2}
              style={{ minHeight: 44 }}
              value={star[k]}
              placeholder={UI_PLACEHOLDERS.bullet.star[k]}
              onChange={(e) => setStar(k, e.currentTarget.value)}
            />
          </label>
        ))}
      </div>
      <label className="rvs-field">
        <span className="rvs-label">简历成稿（typstSpec，Typst 语法：*加粗*，邮箱 @ 需写成 \@）</span>
        <textarea
          className="rvs-textarea rvs-mono"
          rows={3}
          style={{ fontSize: 11.5 }}
          value={form.typstSpec ?? ""}
          placeholder={UI_PLACEHOLDERS.bullet.typstSpec}
          onChange={(e) => setForm({ ...form, typstSpec: e.currentTarget.value })}
        />
      </label>
      <div className="rvs-grid2">
        <label className="rvs-field">
          <span className="rvs-label">主题词</span>
          <input className="rvs-input" value={form.topic ?? ""} placeholder={UI_PLACEHOLDERS.bullet.topic} onChange={(e) => setForm({ ...form, topic: e.currentTarget.value })} />
        </label>
        <label className="rvs-field">
          <span className="rvs-label">岗位标签</span>
          <TagInput value={form.tags ?? []} onChange={(tags) => setForm({ ...form, tags })} placeholder={UI_PLACEHOLDERS.bullet.tags} />
        </label>
      </div>
      <div className="rvs-row">
        <label className={cx("rvs-toggle", form.verified && "is-on")}>
          <input type="checkbox" hidden checked={!!form.verified} onChange={(e) => setForm({ ...form, verified: e.currentTarget.checked })} />
          <span className="rvs-toggle-track" />
          已核实（面试被追问也答得上）
        </label>
        <div className="rvs-spacer" />
        <button type="button" className="rvs-btn rvs-btn-sm" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className="rvs-btn rvs-btn-sm rvs-btn-primary"
          disabled={!form.typstSpec?.trim()}
          onClick={() => void onSave({ ...form, kind: "bullet" } as BulletDraft)}
        >
          <Icon name="check" size={12} /> 保存要点
        </button>
      </div>
    </div>
  );
}
