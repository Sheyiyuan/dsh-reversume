// ============================================================================
// dsh-reversume Typst Resume Stylesheet (style.typ)
// Copyright (C) 2026 dsh-reversume contributors
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Upstream Attribution & Modification Notice (AGPL-3.0 Section 5):
//   Modified and secondarily developed from `ice1000/resume`
//   Upstream Repository: https://github.com/ice1000/resume
//   Upstream Copyright : Copyright (c) Tesla Zhang (ice1000)
//   Upstream License   : GNU Affero General Public License v3.0 (AGPL-3.0)
//
// Summary of Secondary Development Changes (2026-12):
//   1. Parameterized `#let style(...)` with CSS-like visual configuration
//      (`font-size`, `leading`, `list-spacing`, `section-gap`, `margin-x`,
//      `margin-y`, `accent-color`, `redact-mode`, `show-page-number`) for
//      bidirectional sync with the `// === @reversume-config ===` block.
//   2. Replaced proprietary/OS-specific fonts (`Palatino Linotype`,
//      `Times New Roman`, system CJK fonts) with a bundled open-source font
//      stack (`Source Han Serif SC`, `TeX Gyre Pagella`, `Noto Serif`).
//   3. Added reactive `state("reversume-cfg", ...)` and state-driven semantic
//      & privacy macros (`#redact` with `alter`/`mark` masking, `#tech`
//      following theme accent color, `#res`, `#note`, `#resume-photo` rounded
//      clipping, theme-tinted `#chiline` section rules, and hardened `#cventry`
//      / `#ghrepo` layout).
// ============================================================================

#import "fontawesome.typ": *

#let _reversume-cfg = state("reversume-cfg", (
  accent: rgb("#1e5a85"),
  redact: false,
))

#let chiline(color: gray) = {
  v(-8pt)
  line(length: 100%, stroke: 0.6pt + color)
  v(-8pt)
}

#let iconlink(
  uri,
  label: "",
  icon: link-icon,
) = {
  if label != "" {
    link(uri)[#text[#fa[#icon]] #label]
  } else {
    link(uri)[#text[#fa[#icon]]]
  }
}

#let ghrepo(
  user_repo,
  add_link: true,
  icon: true,
) = {
  let parts = user_repo.split("/")
  let label = if parts.len() >= 2 {
    let user = parts.at(0)
    let repo = parts.slice(1).join("/")
    [#text(fill: rgb(70, 70, 70))[#user]/#text(weight: "semibold")[#repo]]
  } else {
    [#text(weight: "semibold")[#user_repo]]
  }

  if add_link {
    if icon {
      iconlink("https://github.com/" + user_repo, label: label, icon: github)
    } else {
      link("https://github.com/" + user_repo)[#label]
    }
  } else {
    if icon {
      [#fa[#github] #label]
    } else {
      label
    }
  }
}

#let cventry(
  tl: "",
  tr: "",
  tm: "",
  bl: "",
  br: "",
  bm: "",
  content,
) = {
  let top_left = if tl != "" { text(weight: "bold", size: 1.08em)[#tl] } else { "" }

  let top_row = if tm != "" {
    if tl == "" and tr == "" {
      h(1fr) + tm + h(1fr)
    } else {
      top_left + h(1fr) + tm + h(1fr) + tr
    }
  } else {
    top_left + h(1fr) + tr
  }

  let bottom_row = if bm != "" {
    if bl == "" and br == "" {
      h(1fr) + bm + h(1fr)
    } else {
      text(fill: rgb(75, 75, 75), size: 0.94em)[#bl] + h(1fr) + bm + h(1fr) + text(fill: rgb(75, 75, 75), size: 0.94em)[#br]
    }
  } else {
    if bl != "" or br != "" {
      text(fill: rgb(75, 75, 75), size: 0.94em)[#bl] + h(1fr) + text(fill: rgb(75, 75, 75), size: 0.94em)[#br]
    } else {
      ""
    }
  }

  block(
    inset: (bottom: 0.2em),
    breakable: true,
    top_row
      + if content != [] or bottom_row != "" { linebreak() } else { "" }
      + if bottom_row != "" {
        bottom_row + if content != [] { linebreak() } else { "" }
      }
      + content,
  )
}

// --- 语义化样式辅助宏 ---
// 1. 技术栈高亮：开放字体栈（TeX Gyre Pagella / P052 / Noto Serif + 思源宋体），跟随主题色加粗
#let tech(body) = context {
  let cfg = _reversume-cfg.get()
  text(
    font: ("TeX Gyre Pagella", "Noto Serif", "Source Han Serif SC"),
    fill: cfg.accent,
    weight: "bold",
  )[#body]
}

// 2. 成果数据高亮：加粗强调核心量化指标
#let res(body) = text(weight: "extrabold")[#body]

// 3. 灰色辅助注释：降低次要说明的视觉干扰
#let note(body) = text(fill: rgb(110, 110, 110), size: 0.9em)[#body]

// 4. 简历照片定位辅助函数
#let resume-photo(
  photo-path,
  width: 72pt,
  height: 90pt,
  position: top + right,
  dx: 0pt,
  dy: 0pt,
  radius: 4pt,
  border: none,
) = {
  let img = image(photo-path, width: width, height: height)
  let styled-img = if border != none {
    box(stroke: border, radius: radius, clip: true, img)
  } else if radius > 0pt {
    box(radius: radius, clip: true, img)
  } else {
    img
  }
  place(position, dx: dx, dy: dy)[#styled-img]
}

// 5. 一键隐私脱敏：当 style(redact-mode: true) 开启时自动替换为 alter 或黑块掩码
#let redact(alter: none, mark: false, color: rgb(60, 60, 60), body) = context {
  let cfg = _reversume-cfg.get()
  if cfg.redact {
    if alter != none {
      text(fill: color)[#alter]
    } else if mark {
      text(fill: color)[███████████]
    } else {
      text(fill: color)[███]
    }
  } else {
    body
  }
}

#let style(
  font-size: 10pt,
  leading: 0.86em,
  list-spacing: 0.95em,
  section-gap: 0.2em,
  margin-x: 0.6cm,
  margin-y: 1.0cm,
  accent-color: rgb("#1e5a85"),
  redact-mode: false,
  show-page-number: false,
  show_page_number: none,
  body,
) = {
  let effective_page_num = if show_page_number != none { show_page_number } else { show-page-number }
  let fonts = (
    "Source Han Serif SC",
    "TeX Gyre Pagella",
    "Noto Serif",
  )

  _reversume-cfg.update((
    accent: accent-color,
    redact: redact-mode,
  ))

  show heading.where(level: 1): it => align(
    center,
    text(
      size: font-size * 1.7,
      font: fonts,
      weight: "bold",
      it,
    ),
  )

  show heading.where(level: 2): it => text(
    size: font-size * 1.1,
    font: fonts,
    weight: "bold",
    fill: accent-color.darken(15%),
    block(
      breakable: false,
      above: 0.65em,
      below: 0.45em,
      v(section-gap) + chiline(color: accent-color.transparentize(45%)) + v(0.14em) + it + v(section-gap),
    ),
  )

  set list(marker: ([•], [‣]), spacing: list-spacing)
  show link: it => underline(offset: 1.8pt, stroke: 0.5pt + accent-color.transparentize(35%), it)

  set page(
    paper: "a4",
    margin: (x: margin-x, y: margin-y),
    numbering: if effective_page_num { "1 / 1" } else { none },
  )
  set par(justify: true, leading: leading)
  set text(font: fonts, size: font-size, lang: "zh", region: "cn")

  body
}
