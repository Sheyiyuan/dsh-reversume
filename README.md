<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-reversume（逆向简历）项目横幅，展示回转折角 CV 图标和通过 Typst 编译检查的单页 A4 简历预览">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-reversume"><img src="https://img.shields.io/npm/v/dsh-reversume?style=flat-square&amp;color=1E5A85" alt="npm 发布版本"></a>
  <a href="#通过-npm-安装"><img src="https://img.shields.io/badge/DSH-Web%20%2B%20Desktop-1E5A85?style=flat-square" alt="支持 DeepSeek Harness Web 和桌面版"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-596171?style=flat-square" alt="许可证 AGPL-3.0-or-later"></a>
</p>

**dsh-reversume（逆向简历）** 是面向 **DeepSeek Harness (DSH) Web 和桌面版**的求职简历工作台插件。它以真实目标 JD 为起点，通过**分池求职策略**、**双档经历库（XP Lib）**、**内嵌三大求职专家 Copilot 侧栏**与 **Typst 编译器硬门禁**，把「查 JD → 挖真实经历 → 严控单页 A4 排版」做成一体化闭环，杜绝 AI 幻觉捏造与排版失控。

> **配套方法论与食用指南**：首次使用建议先阅读配套博客 [《简历的「逆向工程」：没实习没项目，如何用 AI 倒逼自己拿到第一份 Offer》](https://blog.sheyiyuan.com/posts/how-to-get-better-resume-by-ai/)，了解「JD 逆向拆解 → 练兵池 / 保护池分流 → 审讯式深挖 → 10 分钟面试复盘飞轮」的完整思路，再在本工作台中一键落地。

## 目录

- [逆向闭环工作流](#逆向闭环工作流)
- [核心能力](#核心能力)
- [三大内置求职专家](#三大内置求职专家)
- [快速开始](#快速开始)
- [隐私与数据安全](#隐私与数据安全)
- [致谢与开源协议](#致谢与开源协议)

---

## 逆向闭环工作流

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="dsh-reversume 四阶段逆向简历工作流：分池建档、三专家 Copilot 协同、Typst 编译硬门禁、多端交付与本地 .reversume 底座">
</p>

1. **先分池、再投递**：避免拿未验证的初稿盲投心仪大厂，用「练兵池」试水验证转化率、用「保护池」冷却熔断保护核心机会。
2. **先深挖、再组装**：通过审讯式单题追问把课程大作业、社团与项目沉淀为无捏造的 STAR 要点，再按目标 JD 从经历库精选组装。
3. **先编译、再落盘**：所有 AI 生成的简历源码必须通过 `reversume_write_typst` 编译器硬门禁校验，语法报错或超页溢出直接打回重写，稳定收敛在 **严格 1 页、85%–95% 黄金饱满度**。

---

## 核心能力

### 1. 零基础分池建档（Guided Onboarding）

- **两步完成档案采集**：首次进入工作台采集年级、院校专业与可实习时长，提供 **Boss 直聘 / 实习僧 / 牛客网 / 企业校招官网** 零基础查 JD 实操指引。
- **双池策略分流**：按求职诉求将目标岗位划入 **练兵池（`practice`）**（试水验证转化率与刷实战面经）或 **保护池（`protected`）**（心仪核心大厂，初稿阶段触发冷却期熔断预警）。
- **无意向探索分支**：尚无明确岗位方向时，可直接进入「先和 AI 聊聊」职业探索路径。

### 2. 三栏全高工作台与实时 A4 预览（Reversume Studio）

- **双模式编辑 + CSS 化排版调节**：支持零基础卡片快编（自动切分 `== 模块` 与 `#cventry` 卡片）与 `.typ` 源码模式；通过顶部排版浮层直接调节字号、行距、页边距、主题色与一键 `#redact` 隐私脱敏，毫秒级刷新 SVG 预览并实时提示单页饱满度。
- **双档经历库（XP Lib）与版本矩阵**：拖拽 `.pdf` / `.docx` / `.md` 后先预览，核对并勾选经历和 STAR 要点，再选择合并、重建或另存快照。自动提取的要点在经历库中仍需核实。
- **草稿与成稿修订**。编辑时自动备份独立草稿。「保存」生成固定修订，「另存为」用当前编辑内容创建新版本，并保留原草稿。切换时可以保存、丢弃或取消。新建从空白简历开始，内置示例是独立的只读版本，可复制后编辑。
- **按修订导出与投递**。保存后，按所选修订导出单页 PDF 或打包 Typst 源码和内置字体。源码包包含原始文字。下载遮盖模式 PDF 前，工作台会展示提取文字和可识别的残留联系方式，供分享前核对。首次导出或登记投递时，PDF 会归档在工作区，同一修订和遮盖设置可重复下载这份文件。补登记投递时也可以选择旧修订。

---

## 三大内置求职专家

工作台内置三个 DSH Agent 预设与专属技能，在右侧 Copilot 侧栏按阶段无缝接力：

| 专家预设 | Preset ID | 搭载技能 | 核心职责与硬约束 |
| --- | --- | --- | --- |
| **逆向简历 · 评估专家** | `reversume-advisor` | `reversume-advisor` | 无意向职业方向探索、平台精确搜索词推荐、目标 JD 核心能力差距拆解、结合年级定制「练兵池 → 保护池」2–4 周求职路线图 |
| **逆向简历 · 拷问专家** | `reversume-grill` | `reversume-grill` | 改编自 `grill-me` 单回合单问题追问法，针对 JD 能力缺口逐题深挖课程/社团/项目细节，严守**零捏造红线**沉淀 STAR 要点，并支持 10 分钟面试复盘 |
| **逆向简历 · 修改专家** | `reversume-editor` | `reversume-editor`<br>`reversume-typst-author` | 从经历库精选对口素材组装定制简历，经 `reversume_write_typst` **Typst 编译硬门禁**拦截 Markdown 混写（`**bold**`）与裸邮箱 `@` 报错，闭环收敛至严格 1 页（85%–95%） |

---

## 快速开始

### 通过 npm 安装

使用 `dsh web` 启动的 Web 版时，安装到 `web` profile。

```bash
dsh plugin --profile web add dsh-reversume
```

桌面版首次启动会初始化 `desktop` profile。完全退出桌面应用后，用桌面版提供的 `dsh` 安装，再重开应用。[DSH 桌面版命令说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md#bundled-command-runtime)

```bash
dsh plugin --profile desktop add dsh-reversume
```

升级或卸载时选择实际使用的 profile。下面以 Web 为例。

```bash
dsh plugin --profile web up dsh-reversume
dsh plugin --profile web remove dsh-reversume
```

#### 恢复旧版桌面安装

如果插件页已经列出 `dsh-reversume` 但开关处于关闭状态，可以直接启用。若旧版安装因 `ERR_PNPM_IGNORED_BUILDS` 中断且页面找不到插件，检查 `$DSH_HOME/profiles/desktop/pnpm-workspace.yaml`。对于报告中的 `canvas@2.11.2`，可把该包在 `allowBuilds` 中的未决值改为 `false`。然后完全退出桌面应用，用其自带的 `dsh` 先移除残留的 `dsh-reversume` 依赖，再重新安装。[pnpm 构建设置](https://pnpm.io/settings/build#allowbuilds)

```bash
dsh plugin --profile desktop remove dsh-reversume
dsh plugin --profile desktop add dsh-reversume
```

### 从本地源码构建与挂载

```bash
pnpm install
pnpm run typecheck
pnpm run build
pnpm test

dsh plugin --profile web add link:/path/to/dsh-reversume
```

挂载到桌面版时改用 `--profile desktop` 和桌面版提供的命令。

### 现有工作区

原有 `.reversume/versions/*.typ` 可以直接打开。插件在保存、导出或关联旧稿时保留可识别的修订，草稿单独存入 `.reversume/drafts/`，成稿修订留在 `.reversume/revisions/`。旧投递记录会保留，过去未记录的具体修订显示为未关联修订。

### 导入自定义排版简历

PDF 导入适用于常规单栏排版，带自定义章节、续行或多栏的文件请先核对预览。也可以上传 Markdown，或通过 `reversume_import_doc` 的 `rawText` 传入 Markdown。使用「教育背景」「项目经历」「工作经历」「技能与证书」等章节标题，把职位与完整日期放在同一条经历标题行。通过工具写入时，先用 `dryRun: true` 预览，用户确认后提交同一文档和返回的 `previewToken`。合并或重建时同时提交 `selection`。文档或经历库发生变化后，需要重新预览并确认。

<details>
<summary>查看内置 Agent 工具与仓库结构</summary>

**已注册的 6 个工作区工具**：
- `reversume_import_doc`：导入 `.pdf` / `.docx` / `.md` 历史简历并解析入库
- `reversume_xplib_query` / `reversume_xplib_upsert`：查询与维护双档经历库（`experience` + `bullet`）
- `reversume_jd_manage`：管理目标 JD 与练兵池 / 保护池分流状态
- `reversume_write_typst`：带 Typst 编译和单页校验的草稿读取与写入工具
- `reversume_application_manage`：管理投递进度与看板状态

**目录概览**：
- `src/client/`：Reversume Studio 三栏前端工作台、卡片/源码编辑器、实时预览与 Copilot 侧栏
- `src/host/`：DSH 插件后端路由、Typst 编译引擎、文档导入器、预设与工具注册
- `skills/`：三大专家对应的捆绑技能（`reversume-advisor`、`reversume-grill`、`reversume-editor`、`reversume-typst-author`）
- `assets/typst/` 与 `assets/fonts/`：Typst 简历样式宏（`style.typ`、`fontawesome.typ`、`starter-cn.typ`）及随包分发的开源中英文字体栈

</details>

---

## 隐私与数据安全

- **本地优先、零遥测**：个人档案、经历库、目标 JD、`.typ` 源码与导出 PDF/SVG 全部保存在本地 `.reversume/` 目录，插件不包含任何埋点或第三方数据回传；Typst 编译全程离线在本地完成。
- **一键 `#redact` 脱敏**：顶部排版浮层支持一键遮盖姓名、手机号、邮箱等敏感字段，便于安全分享与求助修改。
- **AI 调用透明**：仅在您主动与 Copilot 对话时，通过您在 DSH 中自行配置的模型服务商发送必要上下文。完整声明请参阅 [PRIVACY.md](./PRIVACY.md)。

---

## 致谢与开源协议

- **开源协议**：本项目整体基于 **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** 开源，完整许可证正文见 [LICENSE](./LICENSE)。（注：您使用本工具编写的个人简历内容及编译导出的 PDF/SVG 文档属于您的个人数据，不受 AGPL-3.0 协议传染约束。）
- **上游简历模板致谢**：内置 Typst 简历排版样式与图标宏（`assets/typst/style.typ`、`assets/typst/fontawesome.typ`）基于 **[ice1000/resume](https://github.com/ice1000/resume)**（作者：Tesla Zhang / `ice1000`，协议：`AGPL-3.0`）修改与二次开发，在此基础上扩展了 `// === @reversume-config ===` CSS 化视觉参数同步、全套内置开源字体栈适配，以及基于 Typst `state` 的 `#redact` 隐私脱敏、`#tech` 主题色高亮与 `#res` 量化成果宏。
- **内置字体与第三方依赖声明**：本项目随包分发的独立开源字体资产（`Source Han Serif SC`、`Noto Serif`、`TeX Gyre Pagella`、`Font Awesome 6 Free`，详见 [LICENSE-FONTS.txt](./assets/fonts/LICENSE-FONTS.txt)）及全部第三方运行时与构建依赖的版权归属与许可证声明，请参阅 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
