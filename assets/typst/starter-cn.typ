#import "style.typ": *

// === @reversume-config ===
#let cfg = (
  font-size: 10pt,
  leading: 0.86em,
  list-spacing: 0.95em,
  section-gap: 0.2em,
  margin-x: 0.6cm,
  margin-y: 1cm,
  accent-color: rgb("#1e5a85"),
  redact-mode: false,
  show-page-number: false,
)
#show: style.with(..cfg)
// === @reversume-config-end ===

= #redact(alter: "求职者")[李绫星]

#align(center)[
  #fa[#phone] #redact(mark: true)[138-0000-0000] #h(1.4em)
  #fa[#envelope] #redact(alter: "candidate@example.com")[lilingxing1231\@example.com] #h(1.4em)
  #ghrepo("likestar/clouddoc-kit")
  #linebreak()
  #text(size: 9.6pt, fill: rgb(70, 70, 70))[求职意向：全栈开发 / AI 应用工程师 #h(1.2em) 籍贯：#redact(alter: "某某市")[山川江齐] #h(1.2em) 政治面貌：共青团员]
]

== #fa[#graduation-cap] 教育背景

#cventry(
  tl: [江齐大学],
  tm: [软件工程（工学学士）],
  tr: [2023.09 - 2027.06],
  bl: [主修课程：数据结构与算法、操作系统、计算机网络、数据库系统、软件工程、机器学习导论],
  br: [GPA 前 50% · CET-6],
)[]

== #fa[#briefcase] 实习经历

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
  br: [#ghrepo("likestar/clouddoc-kit")],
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
)
