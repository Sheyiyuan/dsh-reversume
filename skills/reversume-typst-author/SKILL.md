---
name: reversume-typst-author
description: "Author and tune strictly 1-page Typst resumes using dsh-reversume's CSS-like style.typ macros (#cventry, #tech, #res, #note, #ghrepo, #iconlink, #redact, #fa), @reversume-config visual parameters, 5 Typst anti-mistake rules, and 85%-96% fill layout telemetry."
whenToUse: "Use before calling reversume_write_typst or editing any .typ resume version so macros, @reversume-config anchors, Typst escaping rules, and 1-page fill tuning work cleanly on the first compile."
---

# Reversume Typst Author · 一页简历排版与 `style.typ` 速查手册

编写或修改 `.reversume/versions/<id>.typ` 前必须严格遵守本手册。所有简历均通过 `reversume_write_typst` **编译器硬门禁**校验——语法错误会被直接拦截并拒绝覆盖有效文件，因此请一次写对 Typst 语法并将版面填充率控制在 **1 页 85%～96%** 的黄金区间。

---

## 一、文档骨架与 `@reversume-config` 锚点块（严禁破坏）

每份简历顶部**必须**保留 `#import "style.typ": *` 以及完整的 `@reversume-config` 锚点块，右侧 Reversume Studio 面板的字号、行距、页边距、隐私打码滑块直接解析并重写该区块：

```typst
#import "style.typ": *

// === @reversume-config ===
#let cfg = (
  font-size: 10pt,
  leading: 0.86em,
  list-spacing: 0.95em,
  section-gap: 0.2em,
  margin-x: 0.6cm,
  margin-y: 1.0cm,
  accent-color: rgb("#1e5a85"),
  redact-mode: false,
  show-page-number: false,
)
#show: style.with(..cfg)
// === @reversume-config-end ===
```

### `@reversume-config` 可调参数表（类 CSS 变量）
| 参数名 | 默认值 | 推荐安全范围 | 作用说明 |
| :--- | :--- | :--- | :--- |
| `font-size` | `10pt` | `9.2pt` – `10.5pt` | 全局正文字号（严禁小于 `9pt`，否则 HR 打印或扫读费眼） |
| `leading` | `0.86em` | `0.74em` – `0.98em` | 段落内行距（压缩多行折叠最有效） |
| `list-spacing` | `0.95em` | `0.78em` – `1.10em` | `- ` 要点列表项之间的垂直间距 |
| `section-gap` | `0.2em` | `0.12em` – `0.32em` | `== 模块标题` 分割线上下留白 |
| `margin-x` | `0.6cm` | `0.5cm` – `1.0cm` | 左右页边距（微调单行字数，消除「孤字占一行」） |
| `margin-y` | `1.0cm` | `0.65cm` – `1.25cm` | 上下页边距（办公激光打印机非满版出血，严禁低于 `0.6cm`） |
| `accent-color` | `rgb("#1e5a85")` | 低饱和深蓝/深灰黑 | `#tech[...]` 关键词点缀色（黑白打印依然清晰可读） |
| `redact-mode` | `false` | `true` / `false` | 设为 `true` 时自动把 `#redact[...]` 包裹的隐私信息打码为 `███` 或替代文本 |
| `show-page-number` | `false` | `false` | 单页简历默认 `false` 不显示页码 |

---

## 二、`style.typ` 核心组件宏参考

### 1. 顶部个人信息区与隐私保护 `#redact`
姓名用一级标题 `= ...`，联系方式居中或通栏紧凑排布，敏感字段用 `#redact` 包裹以便一键脱敏分享：

```typst
= #redact(alter: "Lin Zhiyuan")[林知远]

#align(center)[
  #fa[#phone] #redact(mark: true)[138-0000-0000] #h(1.5em)
  #fa[#envelope] #redact(alter: "candidate@example.com")[lin.zhiyuan\@example.com] #h(1.5em)
  #fa[#graduation-cap] 2027 届本科 · 可实习 4 个月+
]
```
- `#redact(alter: none, mark: false)[正文]`：
  - 默认 `redact-mode: false` 时原样渲染 `正文`；
  - 当 `redact-mode: true` 时：若传了 `alter: "替代词"` 则显示替代词，否则显示脱敏黑块 `███`。

### 2. 模块分节标题 `== #fa[#icon] 模块名`
二级标题会自动渲染顶部分割横线（`chiline()`）与加粗标题：

```typst
== #fa[#graduation-cap] 教育背景
== #fa[#briefcase] 实习经历
== #fa[#project-diagram] 项目经历
== #fa[#laptop.code] 专业技能
```

### 3. 经历卡片宏 `#cventry`
支持上下两行左/中/右三栏自适应对齐（`tl`/`tm`/`tr` 为首行左/中/右，`bl`/`bm`/`br` 为副标题行左/中/右，均可选）：

```typst
#cventry(
  tl: [云端协作文档组件库（CloudDoc Kit）],
  tm: [核心开发者],
  tr: [2025.10 - 2026.05],
  bl: [开源富文本协同编辑套件 · 独立负责状态同步与插件系统],
  br: [#ghrepo("lin-zhiyuan/clouddoc-kit")],
)[
  - *无冲突协同引擎*：基于 #tech[TypeScript] 与 #tech[Yjs (CRDT)] 设计增量补丁合并与断网离线同步协议，封装 #res[20+ 种结构化文档块插件]，弱网并发压测下实现 #res[100% 最终一致性]。
  - *性能优化与落地*：重构长文档虚拟滚动与增量渲染流水线，首屏交互响应性能提升 #res[40%]，累计获得社区 #res[400+ Star] #note[（已被 3 个校内外团队集成复用）]。
]
```
> 若某段经历无需要点列表（如精简教育背景），代码块留空 `[]` 或写单行主修课程即可。

### 4. 行内语义高亮宏（喂到 HR 眼皮底下的视觉锚点）
- `#tech[Python / SQL / React]`：深蓝色衬线加粗，专用于**命中 JD 的核心技术栈、算法与工具名**（每条要点点缀 1～3 个即可，切勿满屏涂蓝）。
- `#res[提升 50% / 覆盖 60+ 接口]`：特粗黑体，专用于**真实量化成果、样本规模或闭环指标**。
- `#note[（补充说明）]`：`0.9em` 浅灰字，用于低调补充背景口径而不抢主线视线。
- `#ghrepo("owner/repo", add_link: true, icon: true)`：带 GitHub 图标的仓库超链接，必须传 `"owner/repo"` 斜杠格式字符串。
- `#iconlink("https://example.com", label: [在线演示], icon: globe)`：带 FontAwesome 图标的通用超链接。

### 5. 专业技能网格 `#grid`
使用双列对齐网格排版技能栈，紧凑清晰、绝不错位：

```typst
== #fa[#laptop.code] 专业技能

#grid(
  columns: (auto, 1fr),
  align: (right, left),
  row-gutter: 7pt,
  column-gutter: 10pt,
  [*数据分析*], [熟练运用回归分析、假设检验、时间序列与聚类方法，精通 #tech[Python]（Pandas / NumPy / SciPy）、#tech[R]、#tech[SQL]],
  [*工程开发*], [掌握 #tech[TypeScript]、#tech[React] 与 #tech[FastAPI] 轻量服务开发，熟悉 Git 协作与 Linux 命令行环境],
  [*语言与文档*], [CET-6（具备英文技术文档与论文阅读能力），擅长量化评估报告与技术文档撰写],
)
```

### 6. 已内置验证的 `#fa[...]` 图标速查表
仅使用 `fontawesome.typ` 中已定义的符号变量名，**切勿臆造不存在的图标变量**：
- 联系与链接：`#phone`、`#envelope`、`#github`、`#globe`、`#link-icon`
- 模块标题常用：`#graduation-cap`（教育）、`#briefcase`（实习/工作）、`#project-diagram`（项目）、`#laptop.code` 或 `#code` 或 `#wrench`（技能）、`#user`（校园/学生工作）、`#trophy` 或 `#award`（竞赛获奖）、`#certificate`（证书）、`#heart`（志愿实践）、`#star`（总结/评价）、`#book`（论文/课程）、`#database`（数据）、`#building`（单位）、`#calendar`（时间）

---

## 三、五条强制 Typst 防错铁律（违反必触发编译器门禁拦截）

Typst **不是** Markdown，也**不是** LaTeX。调用 `reversume_write_typst` 前逐条自检：

1. **加粗只能用单星号 `*加粗*`，严禁写 Markdown 双星号 `**加粗**`！**
   - `**文字**` 在 Typst 中会被解析成两个相邻空强调或未闭合标记，直接报错或格式崩坏。斜体请用 `_斜体_`。
2. **邮箱与正文中的 `@` 必须转义为 `\@`！**
   - 裸写 `test@163.com` 会被 Typst 当作文献/标签引用 `@163.com`，触发 `label <163.com> does not exist` 编译致命错误！正确写法：`test\@163.com`。
3. **正文中的裸 `$`、`#`、`<`、`>` 必须反斜杠转义（`\$`、`\#`、`\<`、` \>`）！**
   - 裸 `$100` 会开启数学公式模式导致 `unclosed delimiter`；裸 `C#` 会触发代码模式标识符报错；裸 `<10ms` 会被解析为标签 `<10ms>`！正确写法：`\$100`、`C\#`、`\<10ms`。
4. **列表符号 `- ` 后必须紧跟至少一个空格，且函数参数内方括号 `[...]` 配对闭合！**
   - 写 `- *标题*：内容`，绝不能写 `-*标题*`；`#cventry(...)[ ... ]` 内若出现未配对的 `]` 或 `)` 会直接阻断编译。
5. **严禁删除顶部 `#import "style.typ": *` 与 `@reversume-config` 起止注释锚点，也严禁引用磁盘上不存在的外部图片/JSON 路径！**
   - 不要写 `#let private = json(...)` 或不存在的 `#image("head.png")`（校招技术/业务岗默认无需贴证件照，朴素无照单页排版最稳妥）。

---

## 四、单页黄金填充率（85%～96%）调优剧本

每次调用 `reversume_write_typst` 后，工具会返回真实编译遥测：`pageCount`（总页数）、`fillRatio`（第 1 页内容高度占版心比例）与 `overflowPt`（溢出点数）。请按以下剧本闭环收敛：

### 情况 A：`pageCount > 1`（`[溢出] OVERFLOWED TO 2 PAGES` — 绝对红线！）
校招简历正文拖出几行尾巴到第 2 页是大忌，必须立刻压回 `pageCount === 1`：
1. **先砍噪音模块**：优先删掉与目标 JD 无关的「自我评价套话」「低相关志愿活动/社团干事流水账」，把版面寸土寸金留给最匹配 JD 的实习与项目经历。
2. **消灭「孤行尾巴」**：检查每条 `- *标题*：...` 是否刚好最后多出 2～4 个字折到第三行，精简冗余副词即可白赚一整行高度。
3. **温和收紧 `@reversume-config`**：依次微调 `margin-y: 0.8cm`、`leading: 0.78em`、`list-spacing: 0.82em`、`section-gap: 0.15em`，必要时将 `font-size` 微调至 `9.5pt`（切勿低于 `9pt`）。

### 情况 B：`pageCount === 1` 但 `fillRatio < 0.75`（`[偏空] TOO SPARSE` — 下半页空荡荡）
1. **优先补充高价值细节而非硬拉大字号**：回到 `xp-lib.jsonl` 挑选次优相关项目、补充主修核心课程（对口 JD 的硬课）、细化项目的技术实现细节与量化验证过程，或切回 `reversume-grill` 再追问一段课程大作业/竞赛细节。
2. **适度舒展版式**：将 `@reversume-config` 调至 `font-size: 10.2pt`、`leading: 0.92em`、`list-spacing: 1.02em`、`margin-y: 1.1cm`，让版面呼吸均匀、稳稳落在 **85%～96%**。
