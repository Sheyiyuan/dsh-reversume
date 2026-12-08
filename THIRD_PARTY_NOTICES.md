# 第三方组件与开源字体声明 (Third-Party Notices)

`dsh-reversume`（逆向简历）整体遵循 **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** 开源发布（完整协议文本见根目录 [`LICENSE`](./LICENSE)，项目版权归属于 `Copyright (C) 2026 dsh-reversume contributors`）。

本项目在研发与打包分发过程中使用了上游开源 Typst 简历模板、独立开源字体资产及第三方开源软件库。根据各组件所适用的开源许可证条款，特此完整披露其来源、版权归属、许可证及二次开发修改记录。

> **关于用户生成的简历文档**：根据 `AGPL-3.0` 第 2 条（Basic Permissions）以及 `SIL Open Font License 1.1` / `GUST Font License 1.0` 条款，用户使用本工作台编写的个人简历源码（`.typ` 正文）、经历库数据（`.reversume/`）以及编译导出的 `.pdf` / `.svg` 文档均属于用户个人独立内容，不受本项目或内置字体开源协议的传染或分发限制。

---

## 一、内置 Typst 简历模板上游 (`assets/typst/*`)

### 1. `ice1000/resume`

- **上游仓库**：<https://github.com/ice1000/resume>
- **上游作者与版权**：`Copyright (c) Tesla Zhang (ice1000)`
- **上游开源协议**：`GNU Affero General Public License v3.0 (AGPL-3.0)`
- **涉及本仓库文件**：
  - [`assets/typst/style.typ`](./assets/typst/style.typ)（简历排版主样式表与语义宏）
  - [`assets/typst/fontawesome.typ`](./assets/typst/fontawesome.typ)（Font Awesome 6 Free Unicode 图标符号映射与 `#fa` 宏）
- **修改与二次开发说明（2026-12，遵循 AGPL-3.0 第 5 条声明）**：
  1. **CSS 化视觉配置参数化（`@reversume-config` 双向同步）**：重构 `#let style(...)` 入口，扩展支持 `font-size`、`leading`、`list-spacing`、`section-gap`、`margin-x`、`margin-y`、`accent-color`、`redact-mode`、`show-page-number` 等参数，与简历顶部的 `// === @reversume-config ===` 配置锚点块及前端视觉滑块双向实时联动。
  2. **全套开源字体栈替换**：移除上游对操作系统私有/本地字体（如 `Palatino Linotype`、`Times New Roman`、系统 `Noto Serif CJK SC`）的依赖，统一适配随包内置的跨平台开源字体栈（`Source Han Serif SC`、`TeX Gyre Pagella`、`Noto Serif`、`Font Awesome 6 Free Solid`），确保零系统字体环境下确定性编译且零字体告警。
  3. **响应式状态与隐私脱敏 / 语义高亮宏增强**：引入 Typst `state("reversume-cfg", ...)` 状态管理，升级 `#redact(alter: ..., mark: ...)` 实现一键全局隐私脱敏（替换文本或黑块掩码），使 `#tech[...]`、二级标题与 `#chiline` 分割线自动跟随主题强调色，增强 `#res[...]`、`#note[...]`、`#resume-photo(...)` 圆角裁剪以及 `#cventry(...)` / `#ghrepo(...)` 的健壮排版表现。
  4. **彻底去个人化（Zero-PII）**：示例模板 [`assets/typst/starter-cn.typ`](./assets/typst/starter-cn.typ) 采用完全虚构的求职者档案重新编写，不包含任何上游作者或开发者的个人信息。

> 另注：本项目内置技能 [`skills/reversume-grill/SKILL.md`](./skills/reversume-grill/SKILL.md) 的「单问题决策树追问法」设计灵感参考了开源 Agent 技能范式 `grill-me`，特此致谢。

---

## 二、内置打包开源字体 (`assets/fonts/*`)

`assets/fonts/` 目录下的全部 9 个字体文件均系未修改的原始开源字体发行文件，作为**独立的艺术字体资产（Aggregate Font Assets）**随包分发，供 Typst 编译器在离线或无系统字体环境下渲染 PDF/SVG，并在导出独立 `.typ` 工程压缩包（`exportBundleZip`）时连同许可证文件 [`assets/fonts/LICENSE-FONTS.txt`](./assets/fonts/LICENSE-FONTS.txt) 一并打包至 `fonts/` 目录，严格满足 `SIL Open Font License 1.1` 与 `GUST Font License 1.0` 的随包再分发要求。

| 字体家族 | 随包精确文件名 (`assets/fonts/`) | 版本 | 版权归属与保留字体名 (Reserved Font Name) | 上游地址 | 许可证 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Source Han Serif SC / Source Han Serif（思源宋体）** | `SourceHanSerifSC-Regular.otf`<br>`SourceHanSerif-Bold.ttc` | `2.003`<br>`1.001` | `© 2017-2024 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'.`<br>`Copyright © 2017 Adobe Systems Incorporated (http://www.adobe.com/), with Reserved Font Name 'Source'.` | <https://github.com/adobe-fonts/source-han-serif> | `SIL Open Font License 1.1` (`OFL-1.1`) |
| **Noto Serif** | `NotoSerif-Regular.ttf`<br>`NotoSerif-Bold.ttf` | `2.004`<br>`2.004` | `Copyright 2015 Google LLC. All Rights Reserved.` | <https://github.com/notofonts/latin-greek-cyrillic><br><https://fonts.google.com/noto/specimen/Noto+Serif> | `SIL Open Font License 1.1` (`OFL-1.1`) |
| **TeX Gyre Pagella** | `texgyrepagella-regular.otf`<br>`texgyrepagella-bold.otf`<br>`texgyrepagella-italic.otf`<br>`texgyrepagella-bolditalic.otf` | `2.501`<br>`2.501`<br>`2.501`<br>`2.501` | `Copyright 2006-2018 for TeX Gyre extensions by B. Jackowski, J.M. Nowacki, et al. (on behalf of TeX USERS GROUPS). Vietnamese characters were added by Han The Thanh.` | <https://www.gust.org.pl/projects/e-foundry/tex-gyre/pagella><br><https://ctan.org/pkg/tex-gyre-pagella> | `GUST Font License 1.0`（基于 `LPPL-1.3c+`） |
| **Font Awesome 6 Free Solid** | `FontAwesome6.otf` | `6.4.0` | `Copyright (c) Fonticons, Inc. / Font Awesome (https://fontawesome.com)` | <https://github.com/FortAwesome/Font-Awesome><br><https://fontawesome.com/license/free> | `SIL Open Font License 1.1` (`OFL-1.1`) |

完整字体许可证正文（含 `SIL Open Font License 1.1`、`GUST Font License 1.0` 及 `LaTeX Project Public License 1.3c`）请查阅 [`assets/fonts/LICENSE-FONTS.txt`](./assets/fonts/LICENSE-FONTS.txt)。

---

## 三、第三方运行时、宿主 SDK 与构建依赖 (`Dependencies & Bundled Libraries`)

### 3.1 直接运行时与前端打包依赖 (`package.json` → `dependencies`)

以下为本项目直接声明的运行时与前端图标依赖（其中 `lucide-react` 按需 Tree-shaking 编译打包进 `lib/client.js`，其余 Node 侧依赖在 `lib/index.js` 中保持 `external` 外部引用）：

| 包名 | 声明版本 / 锁定解析版本 | 集成方式 | 代码仓库 | 许可证 | 版权声明（摘自 `node_modules/<pkg>/LICENSE`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@myriaddreamin/typst-ts-node-compiler`（含平台二进制 `@myriaddreamin/typst-ts-node-compiler-linux-x64-gnu`） | `^0.7.0-rc2` (`0.7.0`) | Host 外部运行时依赖 | <https://github.com/Myriad-Dreamin/typst.ts> | `Apache-2.0` | `Copyright 2023-2025 Myriad-Dreamin` |
| `lucide-react` | `^0.564.0` (`0.564.0`) | Web 前端按需打包进 `lib/client.js` | <https://github.com/lucide-icons/lucide> | `ISC`（Feather 衍生部分为 `MIT`） | `Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.` |
| `zod` | `^3.24.2` (`3.25.76`) | Host 外部运行时依赖 | <https://github.com/colinhacks/zod> | `MIT` | `Copyright (c) 2025 Colin McDonnell` |
| `unpdf` | `^2.2.3` (`2.2.3`) | Host 外部运行时依赖（内置 Mozilla `pdf.js`，`Apache-2.0`） | <https://github.com/unjs/unpdf> | `MIT` | `Copyright (c) 2023-PRESENT Johann Schopplich` |
| `mammoth` | `^1.8.0` (`1.13.0`) | Host 外部运行时依赖 | <https://github.com/mwilliamson/mammoth.js> | `BSD-2-Clause` | `Copyright (c) 2013, Michael Williamson` |
| `fflate` | `^0.8.2` (`0.8.2`) | Host 外部运行时依赖 | <https://github.com/101arrowz/fflate> | `MIT` | `Copyright (c) 2023 Arjun Barrett` |

### 3.2 宿主环境与前端对等 SDK (`Host & Peer SDKs`)

以下模块由 DeepSeek Harness (`dsh`) 宿主进程及 Web 前端运行时注入提供，在 `build.mjs` 中全部标记为 `external`，不直接打包进本仓库构建产物中：

| 包名 / 模块族 | 宿主解析版本 | 角色说明 | 代码仓库 | 许可证 | 版权声明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@deepseek-ai/dsh` 及 `@deepseek-ai/dsh-*`（含客户端注入服务 `@deepseek-ai/dsh-client-ui-sidebar-right`、`@deepseek-ai/dsh-client-ui-session`、`@deepseek-ai/dsh-client-ui-theme`、`@deepseek-ai/dsh-client-ui-layout`，以及智能体预设引用的 `@deepseek-ai/dsh-persona`、`@deepseek-ai/dsh-agent-instructions`、`@deepseek-ai/dsh-time-context`、`@deepseek-ai/dsh-tool-*`、`@deepseek-ai/dsh-skill*`、`@deepseek-ai/dsh-compaction-*`、`@deepseek-ai/dsh-command-compact`） | `0.2.2-rc.1` | DSH 宿主插件服务与 Web 工作台 UI 容器 | <https://github.com/deepseek-ai/deepseek-harness> | `MIT` | `Copyright (c) 2026 DeepSeek` |
| `@deepseek-ai/cordis` | `4.1.0` | DSH 插件上下文与依赖注入框架（上游 `cordiverse/cordis`） | <https://github.com/deepseek-ai/deepseek-harness> / <https://github.com/cordiverse/cordis> | `MIT` | `Copyright (c) 2021-present Shigma` |
| `react` | `^18.3.1` (`18.3.1`) | 前端 UI 框架（构建期类型/JSX 转换，运行期由 DSH Web 宿主提供） | <https://github.com/facebook/react> | `MIT` | `Copyright (c) Facebook, Inc. and its affiliates.` |
| `react-dom` | `^18.3.1` (`18.3.1`) | 前端 DOM 渲染器（运行期由 DSH Web 宿主提供） | <https://github.com/facebook/react> | `MIT` | `Copyright (c) Facebook, Inc. and its affiliates.` |

### 3.3 构建、类型检查与测试工具 (`package.json` → `devDependencies`)

以下工具用于 TypeScript 类型检查、打包构建和组件测试。`react` 与 `react-dom` 的声明见 3.2 节。

| 包名 | 声明版本 / 锁定解析版本 | 用途 | 代码仓库 | 许可证 | 版权声明（摘自 `node_modules/<pkg>/LICENSE*`） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@mixmark-io/domino` | `2.2.0` | React 组件回归测试的 DOM 环境 | <https://github.com/mixmark-io/domino> | `BSD-2-Clause` | `Copyright (c) 2011 The Mozilla Foundation.` |
| `esbuild`（含 `@esbuild/linux-x64`） | `^0.25.0` (`0.25.12`) | 前后端 Bundle 打包器 | <https://github.com/evanw/esbuild> | `MIT` | `Copyright (c) 2020 Evan Wallace` |
| `typescript` | `^5.7.3` (`5.9.3`) | 静态类型检查 (`tsc --noEmit`) | <https://github.com/microsoft/TypeScript> | `Apache-2.0` | `Copyright (c) Microsoft Corporation. All rights reserved.` |
| `@types/node` | `^22.13.0` (`22.20.2`) | Node.js 类型定义 | <https://github.com/DefinitelyTyped/DefinitelyTyped> | `MIT` | `Copyright (c) Microsoft Corporation.` |
| `@types/react` | `^18.3.18` (`18.3.31`) | React 类型定义 | <https://github.com/DefinitelyTyped/DefinitelyTyped> | `MIT` | `Copyright (c) Microsoft Corporation.` |
| `@types/react-dom` | `^18.3.5` (`18.3.7`) | React DOM 类型定义 | <https://github.com/DefinitelyTyped/DefinitelyTyped> | `MIT` | `Copyright (c) Microsoft Corporation.` |

---

## 四、随前端构建产物打包组件的完整许可声明 (`lucide-react`)

由于 `lib/client.js` 打包了 `lucide-react` 的 SVG 图标定义，以下根据其许可证要求附上完整版权与许可声明原文：

```text
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The MIT License (MIT) (for portions derived from Feather)

Copyright (c) 2013-2026 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```
