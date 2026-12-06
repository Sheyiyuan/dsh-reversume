import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { zipSync, strToU8 } from "fflate";
import {
  parseVisualConfig,
  updateVisualConfig,
} from "../shared/typst-blocks.js";
import type {
  CompileReport,
  TypstDiagnostic,
} from "../shared/schema.js";
import type {
  TypstCompileOptions,
  TypstEngineContract,
} from "../shared/api-types.js";

const execFileAsync = promisify(execFile);

const FALLBACK_TYPST_BINARIES = [
  ...(process.env.TYPST_BIN ? [process.env.TYPST_BIN] : []),
  path.join(os.homedir(), ".local", "bin", "typst"),
  "typst",
];

function inferChineseFixHint(message: string, sourceLine?: string): string | undefined {
  const msg = message.toLowerCase();

  if (
    msg.includes("markdown") ||
    msg.includes("**")
  ) {
    return "检测到 Markdown 双星号 `**...**` 语法；Typst 加粗请改为单星号 `*文字*` 或使用 `#res[文字]` 宏。";
  }

  if (
    (msg.includes("label") && msg.includes("does not exist")) ||
    msg.includes("invalid label") ||
    (sourceLine && /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/.test(sourceLine) && !sourceLine.includes("\\@"))
  ) {
    return "检测到未转义的 `@` 符号（如邮箱 `name@163.com` 会被 Typst 当作文献引用标签）；请将邮箱中的 `@` 写成 `\\@`（例如 `name\\@163.com`）。";
  }

  if (
    msg.includes("unclosed delimiter") ||
    msg.includes("unclosed") ||
    msg.includes("expected closing") ||
    msg.includes("unexpected end of")
  ) {
    return "存在未闭合的括号 `(...)`、`[...]` 或 `{...}`；请检查 `#cventry(...)[...]` 或样式宏参数是否成对闭合。";
  }

  if (msg.includes("unknown variable")) {
    const varMatch = /unknown variable:\s*([^\s]+)/i.exec(message);
    const name = varMatch ? varMatch[1] : "";
    return `未定义的标识符 ${name ? `\`${name}\`` : ""}：若为 FontAwesome 图标请核对 \`#fa[#icon]\` 名称（如 \`#briefcase\`、\`#laptop.code\`），若为普通文本中的 \`#\` 号请转义为 \`\\#\`。`;
  }

  if (msg.includes("dollar") || msg.includes("math")) {
    return "检测到未闭合的数学模式 `$...$`；若要显示普通美元符号（如薪资或金额），请转义为 `\\$`。";
  }

  if (msg.includes("file not found")) {
    return "引用的文件未找到：请确保顶部使用 `#import \"style.typ\": *`，且图片路径在当前工作区中存在。";
  }

  if (msg.includes("expected expression") || msg.includes("expected semicolon") || msg.includes("unexpected")) {
    return "Typst 语法解析错误：请检查是否存在裸露的特殊字符（`@`、`#`、`$`、`<`、`*`）或缺少列表空格（应为 `- 内容`）。";
  }

  return "请根据报错行号检查附近的 Typst 宏参数、括号配对及特殊符号转义（`\\@`、`\\#`、`\\$`）。";
}

/**
 * Catches anti-patterns that Typst's parser silently accepts as unintended AST
 * (most notoriously Markdown `**bold**`, which Typst parses as two empty `*` strong spans!).
 */
export function lintTypstAntiPatterns(typstCode: string): TypstDiagnostic[] {
  const diagnostics: TypstDiagnostic[] = [];
  const lines = typstCode.split(/\r?\n/);
  let inBlockComment = false;
  let inRawFence = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx];
    const lineNum = idx + 1;

    if (/^\s*```/.test(rawLine)) {
      inRawFence = !inRawFence;
      continue;
    }
    if (inRawFence) continue;

    // Strip block comments and line comments while preserving column positions with spaces
    let clean = "";
    let inInlineRaw = false;
    let inString = false;
    for (let i = 0; i < rawLine.length; i++) {
      const ch = rawLine[i];
      const next = rawLine[i + 1];

      if (inBlockComment) {
        if (ch === "*" && next === "/") {
          inBlockComment = false;
          clean += "  ";
          i++;
        } else {
          clean += " ";
        }
        continue;
      }

      if (!inString && !inInlineRaw && ch === "/" && next === "*") {
        inBlockComment = true;
        clean += "  ";
        i++;
        continue;
      }

      if (!inString && !inInlineRaw && ch === "/" && next === "/") {
        clean += " ".repeat(rawLine.length - i);
        break;
      }

      if (!inString && ch === "`") {
        inInlineRaw = !inInlineRaw;
        clean += " ";
        continue;
      }

      if (!inInlineRaw && ch === "\\") {
        clean += "  ";
        i++;
        continue;
      }

      if (!inInlineRaw && ch === '"') {
        inString = !inString;
        clean += " ";
        continue;
      }

      if (inInlineRaw || inString) {
        clean += " ";
      } else {
        clean += ch;
      }
    }

    // 1. Markdown `**bold**` check
    const mdBoldMatch = /\*\*([^*\s][^*]*?)\*\*/.exec(clean);
    if (mdBoldMatch) {
      diagnostics.push({
        severity: "error",
        line: lineNum,
        column: mdBoldMatch.index + 1,
        message: `禁止使用 Markdown 双星号加粗语法 \`**${mdBoldMatch[1]}**\``,
        hintZh: `Typst 中双星号 \`**\` 会被解析为空加粗块导致加粗失效！请改为单星号 \`*${mdBoldMatch[1]}*\` 或语义宏 \`#res[${mdBoldMatch[1]}]\`。`,
      });
    }

    // 2. Markdown `### Heading` check (`#` followed by `##` in markup mode)
    const mdHeadingMatch = /^\s*(#{2,6})\s+\S/.exec(clean);
    if (mdHeadingMatch) {
      const level = mdHeadingMatch[1].length;
      const eqs = "=".repeat(Math.min(level, 4));
      diagnostics.push({
        severity: "error",
        line: lineNum,
        column: (mdHeadingMatch.index ?? 0) + 1,
        message: `禁止使用 Markdown 井号标题 \`${mdHeadingMatch[1]} \``,
        hintZh: `Typst 中 \`#\` 用于调用函数或代码表达式；标题请使用等号语法 \`${eqs} 标题名称\`。`,
      });
    }
  }

  return diagnostics;
}

function sanitizeSvgStyle(svg: string): string {
  // Prevent Typst's `.tsel { position: fixed; width: 100%; height: 100%; }` from leaking out of preview cards
  return svg
    .replace(/position:\s*fixed\s*;/g, "position: static; pointer-events: none;")
    .replace(/<svg\s+style="overflow:\s*visible;?"/, '<svg style="overflow: hidden; display: block; width: 100%; height: auto; background: #ffffff;"');
}

interface PageSvgMetrics {
  svgs: string[];
  pageHeightsPt: number[];
  maxContentYPtPerPage: number[];
}

/**
 * Splits a multi-page SVG emitted by `NodeCompiler.svg(doc)` into per-page standalone SVGs
 * AND computes exact content bounding max-Y per page from nested `<g transform="translate(x, y)">` elements.
 */
function splitAndMeasureTypstSvg(fullSvg: string, expectedPages: number): PageSvgMetrics {
  const sanitized = sanitizeSvgStyle(fullSvg);

  const styleMatch = /<style[\s\S]*?<\/style>/.exec(sanitized);
  const styleBlock = styleMatch ? styleMatch[0] : "";

  const defsMatch = /<defs[\s\S]*?<\/defs>/.exec(sanitized);
  const defsBlock = defsMatch ? defsMatch[0] : "";

  // Find each `<g class="typst-page" ...>` start tag and balance `<g>` tags to slice each page cleanly
  const pageHeaderRe = /<g\s+class="typst-page"[^>]*>/g;
  const pageSlices: Array<{ width: number; height: number; innerGroup: string }> = [];

  let headerMatch: RegExpExecArray | null;
  while ((headerMatch = pageHeaderRe.exec(sanitized)) !== null) {
    const startIdx = headerMatch.index;
    const openTag = headerMatch[0];
    const widthMatch = /data-page-width="([0-9.]+)"/.exec(openTag);
    const heightMatch = /data-page-height="([0-9.]+)"/.exec(openTag);
    const pageW = widthMatch ? Number.parseFloat(widthMatch[1]) : 595.28;
    const pageH = heightMatch ? Number.parseFloat(heightMatch[1]) : 841.89;

    // Balance `<g ...>` and `</g>` starting at `startIdx`
    const tagRe = /<\/?g\b[^>]*>/g;
    tagRe.lastIndex = startIdx;
    let depth = 0;
    let endIdx = sanitized.length;
    let tok: RegExpExecArray | null;
    while ((tok = tagRe.exec(sanitized)) !== null) {
      const t = tok[0];
      if (t.startsWith("</g")) {
        depth--;
        if (depth === 0) {
          endIdx = tok.index + t.length;
          break;
        }
      } else if (!t.endsWith("/>")) {
        depth++;
      }
    }

    const rawPageGroup = sanitized.slice(startIdx, endIdx);
    const normalizedGroup = rawPageGroup.replace(
      /^<g\s+class="typst-page"([^>]*?)transform="translate\([^)]*\)"/,
      '<g class="typst-page"$1transform="translate(0, 0)"',
    );
    pageSlices.push({
      width: pageW,
      height: pageH,
      innerGroup: normalizedGroup,
    });
  }

  if (pageSlices.length === 0) {
    const vbMatch = /viewBox="0\s+0\s+([0-9.]+)\s+([0-9.]+)"/.exec(sanitized);
    const pageH = vbMatch ? Number.parseFloat(vbMatch[2]) / Math.max(1, expectedPages) : 841.89;
    return {
      svgs: sanitized ? [sanitized] : [],
      pageHeightsPt: Array.from({ length: Math.max(1, expectedPages) }, () => pageH),
      maxContentYPtPerPage: Array.from({ length: Math.max(1, expectedPages) }, () => pageH * 0.8),
    };
  }

  const svgs: string[] = [];
  const pageHeightsPt: number[] = [];
  const maxContentYPtPerPage: number[] = [];

  for (const page of pageSlices) {
    pageHeightsPt.push(page.height);

    // Walk nested `<g ...>` stack to accumulate `translate(tx, ty)` and measure max Y of visible elements
    const tokenRe = /<\/?g\b[^>]*>|<(?:use|path|line|rect|image|polygon)\b[^>]*>/g;
    const yStack: number[] = [];
    let currentY = 0;
    let maxY = 0;
    let tok: RegExpExecArray | null;

    while ((tok = tokenRe.exec(page.innerGroup)) !== null) {
      const tag = tok[0];
      if (tag.startsWith("</g")) {
        const popped = yStack.pop() ?? 0;
        currentY -= popped;
      } else if (tag.startsWith("<g")) {
        let dy = 0;
        const trMatch = /transform="translate\(\s*[-0-9.]+\s*(?:,\s*|\s+)([-0-9.]+)\s*\)"/.exec(tag);
        if (trMatch) {
          dy = Number.parseFloat(trMatch[1]) || 0;
        } else {
          const matMatch = /transform="matrix\(\s*[-0-9.]+\s+[-0-9.]+\s+[-0-9.]+\s+[-0-9.]+\s+[-0-9.]+\s+([-0-9.]+)\s*\)"/.exec(tag);
          if (matMatch) dy = Number.parseFloat(matMatch[1]) || 0;
        }
        if (!tag.endsWith("/>")) {
          yStack.push(dy);
          currentY += dy;
        }
      } else {
        // Leaf rendered element (`<use>`, `<path>`, `<line>`, `<image>`, etc.)
        // Ignore full-page background rect at y=0 with height=page.height
        if (tag.startsWith("<path") && currentY === 0 && tag.includes("#ffffff")) {
          continue;
        }
        // Account for approx glyph descent (~3pt) on text baselines
        const effectiveBottom = Math.min(page.height, currentY + 3);
        if (effectiveBottom > maxY) {
          maxY = effectiveBottom;
        }
      }
    }

    maxContentYPtPerPage.push(maxY);

    const pageSvg = [
      `<svg class="typst-doc" viewBox="0 0 ${page.width} ${page.height}" width="100%" style="overflow: hidden; display: block; width: 100%; height: auto; background: #ffffff;" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:h5="http://www.w3.org/1999/xhtml">`,
      styleBlock,
      `<rect x="0" y="0" width="${page.width}" height="${page.height}" fill="#ffffff" />`,
      page.innerGroup,
      defsBlock,
      `</svg>`,
    ].join("\n");

    svgs.push(pageSvg);
  }

  return {
    svgs,
    pageHeightsPt,
    maxContentYPtPerPage,
  };
}

function normalizeStyleImports(typstCode: string): string {
  return typstCode
    .replace(
      /^(\s*#import\s+)"(?:\.\.\/assets\/|assets\/|\.\/)?style\.typ"(\s*:\s*\*)/gm,
      '$1"style.typ"$2',
    )
    .replace(
      /^(\s*#import\s+)"(?:\.\.\/assets\/|assets\/|\.\/)?fontawesome\.typ"(\s*:\s*\*)/gm,
      '$1"fontawesome.typ"$2',
    );
}

export class TypstEngine implements TypstEngineContract {
  readonly packageRoot: string;
  readonly fontsDir: string;
  readonly typstAssetsDir: string;
  private readonly stagingRoot: string;
  private readonly stagingEntryDir: string;
  private compiler: NodeCompiler | null = null;

  constructor(packageRoot: string) {
    this.packageRoot = path.resolve(packageRoot);
    this.fontsDir = path.join(this.packageRoot, "assets", "fonts");
    this.typstAssetsDir = path.join(this.packageRoot, "assets", "typst");
    this.stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-reversume-typst-"));
    this.stagingEntryDir = path.join(this.stagingRoot, "versions");
    this.prepareStagingLayout();
  }

  private prepareStagingLayout(): void {
    const dirs = [
      this.stagingRoot,
      this.stagingEntryDir,
      path.join(this.stagingRoot, "assets"),
      path.join(this.stagingEntryDir, "assets"),
    ];
    for (const d of dirs) {
      fs.mkdirSync(d, { recursive: true });
    }

    for (const fileName of ["style.typ", "fontawesome.typ"]) {
      const src = path.join(this.typstAssetsDir, fileName);
      if (!fs.existsSync(src)) continue;
      const content = fs.readFileSync(src);
      // Stage in `versions/`, `assets/`, `versions/assets/`, and root so any relative `#import` resolves cleanly!
      fs.writeFileSync(path.join(this.stagingEntryDir, fileName), content);
      fs.writeFileSync(path.join(this.stagingRoot, fileName), content);
      fs.writeFileSync(path.join(this.stagingRoot, "assets", fileName), content);
      fs.writeFileSync(path.join(this.stagingEntryDir, "assets", fileName), content);
    }
  }

  private getCompiler(): NodeCompiler {
    if (!this.compiler) {
      this.compiler = NodeCompiler.create({
        workspace: this.stagingRoot,
        fontArgs: fs.existsSync(this.fontsDir) ? [{ fontPaths: [this.fontsDir] }] : [],
      });
    }
    return this.compiler;
  }

  async compile(typstCode: string, opts?: TypstCompileOptions): Promise<CompileReport> {
    const compiledAt = new Date().toISOString();
    let effectiveCode = typstCode;
    if (typeof opts?.redactOverride === "boolean") {
      effectiveCode = updateVisualConfig(effectiveCode, { redactMode: opts.redactOverride });
    }

    // Step 1: Hard-check anti-patterns (Markdown `**bold**`, `### heading`, etc.)
    const lintErrors = lintTypstAntiPatterns(effectiveCode);
    if (lintErrors.length > 0) {
      return {
        ok: false,
        pageCount: 0,
        fillRatio: 0,
        pageHeightsPt: [],
        overflowPt: 0,
        compiledAt,
        diagnosticsCount: lintErrors.length,
        svgs: [],
        diagnostics: lintErrors,
      };
    }

    // Ensure latest `style.typ` & `fontawesome.typ` are present in staging
    this.prepareStagingLayout();

    const sourceLines = effectiveCode.split(/\r?\n/);
    const visualCfg = parseVisualConfig(effectiveCode);
    const marginYPt = visualCfg.marginYCm * 28.3464567;

    try {
      const compiler = this.getCompiler();
      compiler.evictCache(10);

      // If workspaceDir has user assets (e.g., avatar image), stage symlinks safely
      if (opts?.workspaceDir && fs.existsSync(opts.workspaceDir)) {
        this.stageWorkspaceAssets(opts.workspaceDir);
      }

      const mainFilePath = path.join(
        this.stagingEntryDir,
        `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.typ`,
      );
      compiler.mapShadow(mainFilePath, Buffer.from(effectiveCode, "utf8"));

      try {
        const compileRes = compiler.compile({ mainFilePath });
        const hasError = compileRes.hasError();
        const diagHandle = compileRes.takeDiagnostics();
        const rawDiags = diagHandle ? compiler.fetchDiagnostics(diagHandle) : [];

        const diagnostics: TypstDiagnostic[] = rawDiags.map((d: any) => {
          const line =
            typeof d?.range?.start?.line === "number" ? d.range.start.line + 1 : undefined;
          const column =
            typeof d?.range?.start?.character === "number"
              ? d.range.start.character + 1
              : undefined;
          const msg = String(d?.message ?? "Typst compilation diagnostic");
          const severity: "error" | "warning" =
            d?.severity === "warning" || d?.severity === 2 ? "warning" : "error";
          const srcLine = line ? sourceLines[line - 1] : undefined;
          return {
            severity,
            line,
            column,
            message: msg,
            hintZh: inferChineseFixHint(msg, srcLine),
          };
        });

        const doc = compileRes.result;
        if (hasError || !doc) {
          if (diagnostics.length === 0) {
            diagnostics.push({
              severity: "error",
              message: "Typst 编译未生成文档，请检查语法完整性。",
              hintZh: "请确认 `#import \"style.typ\": *` 与括号闭合无误。",
            });
          }
          return {
            ok: false,
            pageCount: 0,
            fillRatio: 0,
            pageHeightsPt: [],
            overflowPt: 0,
            compiledAt,
            diagnosticsCount: diagnostics.length,
            svgs: [],
            diagnostics,
          };
        }

        // Also query exact Typst end-of-document flow cursor using a lightweight shadow probe
        let flowEndPos: { page: number; yPt: number } | null = null;
        try {
          const probePath = `${mainFilePath}.probe.typ`;
          const probeCode = `${effectiveCode}\n#context [#metadata(here().position()) <__reversume_end__>]\n`;
          compiler.mapShadow(probePath, Buffer.from(probeCode, "utf8"));
          try {
            const probeRes = compiler.compile({ mainFilePath: probePath });
            if (!probeRes.hasError() && probeRes.result) {
              const queried = compiler.query(probeRes.result, {
                selector: "<__reversume_end__>",
                field: "value",
              });
              if (Array.isArray(queried) && queried.length > 0 && queried[0]) {
                const pos = queried[0];
                const yNum = Number.parseFloat(String(pos.y ?? "0").replace(/pt$/, ""));
                if (Number.isFinite(yNum) && typeof pos.page === "number") {
                  flowEndPos = { page: pos.page, yPt: yNum };
                }
              }
            }
          } finally {
            compiler.unmapShadow(probePath);
          }
        } catch {
          // Non-fatal; SVG coordinate measurement still runs below
        }

        const pageCount = Math.max(1, doc.numOfPages || 1);
        const rawSvg = compiler.svg(doc);
        const { svgs, pageHeightsPt, maxContentYPtPerPage } = splitAndMeasureTypstSvg(
          rawSvg,
          pageCount,
        );

        const pdfBuffer =
          opts?.includePdf === false ? undefined : new Uint8Array(compiler.pdf(doc));

        const p1Height = pageHeightsPt[0] ?? 841.89;
        const usableP1 = Math.max(120, p1Height - 2 * marginYPt);

        let fillRatio = 0;
        let overflowPt = 0;

        if (pageCount === 1) {
          const svgMaxY = maxContentYPtPerPage[0] ?? 0;
          const bestMaxY =
            flowEndPos && flowEndPos.page === 1
              ? Math.max(svgMaxY, flowEndPos.yPt)
              : svgMaxY;
          const usedPt = Math.max(0, bestMaxY - marginYPt);
          fillRatio = Math.round(Math.min(0.995, Math.max(0.02, usedPt / usableP1)) * 1000) / 1000;
          overflowPt = 0;
        } else {
          let extraPt = 0;
          for (let p = 1; p < pageCount; p++) {
            const svgMaxY = maxContentYPtPerPage[p] ?? marginYPt + 24;
            const flowY =
              flowEndPos && flowEndPos.page === p + 1 ? flowEndPos.yPt : 0;
            const maxY = Math.max(svgMaxY, flowY);
            extraPt += Math.max(12, maxY - marginYPt);
          }
          overflowPt = Math.round(extraPt * 10) / 10;
          fillRatio = Math.round((1 + overflowPt / usableP1) * 1000) / 1000;
        }

        return {
          ok: true,
          pageCount,
          fillRatio,
          pageHeightsPt,
          overflowPt,
          compiledAt,
          diagnosticsCount: diagnostics.length,
          svgs,
          pdfBytes: pdfBuffer,
          diagnostics,
        };
      } finally {
        try {
          compiler.unmapShadow(mainFilePath);
        } catch {
          // ignore
        }
      }
    } catch (nativeErr) {
      return this.compileViaCliFallback(effectiveCode, marginYPt, compiledAt, opts, nativeErr);
    }
  }

  private stageWorkspaceAssets(workspaceDir: string): void {
    try {
      for (const sub of ["image", "images", "assets"]) {
        const candidate = path.join(workspaceDir, sub);
        if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) continue;
        const dest = path.join(this.stagingEntryDir, sub);
        if (!fs.existsSync(dest)) {
          fs.symlinkSync(candidate, dest, "dir");
        }
      }
    } catch {
      // Ignore symlink errors
    }
  }

  private async compileViaCliFallback(
    typstCode: string,
    marginYPt: number,
    compiledAt: string,
    opts?: TypstCompileOptions,
    priorErr?: unknown,
  ): Promise<CompileReport> {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-cli-"));
    try {
      for (const fileName of ["style.typ", "fontawesome.typ"]) {
        const src = path.join(this.typstAssetsDir, fileName);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(tmpDir, fileName));
        }
      }
      const normalized = normalizeStyleImports(typstCode);
      const entryPath = path.join(tmpDir, "main.typ");
      fs.writeFileSync(entryPath, normalized, "utf8");

      let bin = FALLBACK_TYPST_BINARIES.find((b) => b.startsWith("/") && fs.existsSync(b)) ?? "typst";
      const svgPattern = path.join(tmpDir, "page-{p}.svg");
      const pdfPath = path.join(tmpDir, "out.pdf");

      const fontArgs = fs.existsSync(this.fontsDir) ? ["--font-path", this.fontsDir] : [];
      await execFileAsync(bin, ["compile", ...fontArgs, entryPath, svgPattern]);
      if (opts?.includePdf !== false) {
        await execFileAsync(bin, ["compile", ...fontArgs, entryPath, pdfPath]);
      }

      const svgFiles = fs
        .readdirSync(tmpDir)
        .filter((f) => /^page-\d+\.svg$/.test(f))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const svgs = svgFiles.map((f) =>
        sanitizeSvgStyle(fs.readFileSync(path.join(tmpDir, f), "utf8")),
      );
      const pageCount = Math.max(1, svgs.length);
      const pageHeightsPt = svgs.map(() => 841.89);
      const usable = Math.max(120, 841.89 - 2 * marginYPt);
      const overflowPt = pageCount > 1 ? Math.round((pageCount - 1) * 120) : 0;
      const fillRatio = pageCount > 1 ? Math.round((1 + overflowPt / usable) * 100) / 100 : 0.85;
      const pdfBytes =
        opts?.includePdf !== false && fs.existsSync(pdfPath)
          ? new Uint8Array(fs.readFileSync(pdfPath))
          : undefined;

      return {
        ok: true,
        pageCount,
        fillRatio,
        pageHeightsPt,
        overflowPt,
        compiledAt,
        diagnosticsCount: 0,
        svgs,
        pdfBytes,
        diagnostics: [],
      };
    } catch (cliErr: any) {
      const stderr = String(cliErr?.stderr || cliErr?.message || priorErr || "Typst compile error");
      const lineMatch = /main\.typ:(\d+):(\d+)/.exec(stderr);
      const line = lineMatch ? Number.parseInt(lineMatch[1], 10) : undefined;
      const column = lineMatch ? Number.parseInt(lineMatch[2], 10) : undefined;
      return {
        ok: false,
        pageCount: 0,
        fillRatio: 0,
        pageHeightsPt: [],
        overflowPt: 0,
        compiledAt,
        diagnosticsCount: 1,
        svgs: [],
        diagnostics: [
          {
            severity: "error",
            line,
            column,
            message: stderr.trim().slice(0, 500),
            hintZh: inferChineseFixHint(stderr),
          },
        ],
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  async exportBundleZip(versionId: string, typstCode: string): Promise<Uint8Array> {
    const safeId = versionId.replace(/[^a-zA-Z0-9._-\u4e00-\u9fa5]/g, "_") || "resume";
    const rewrittenTyp = normalizeStyleImports(typstCode);

    const files: Record<string, Uint8Array> = {
      [`${safeId}.typ`]: strToU8(rewrittenTyp),
    };

    for (const assetName of ["style.typ", "fontawesome.typ"]) {
      const assetPath = path.join(this.typstAssetsDir, assetName);
      if (fs.existsSync(assetPath)) {
        files[assetName] = new Uint8Array(fs.readFileSync(assetPath));
      }
    }

    if (fs.existsSync(this.fontsDir)) {
      for (const entry of fs.readdirSync(this.fontsDir)) {
        const full = path.join(this.fontsDir, entry);
        if (fs.statSync(full).isFile()) {
          files[`fonts/${entry}`] = new Uint8Array(fs.readFileSync(full));
        }
      }
    }

    const buildReadme = [
      "# Reversume Typst 独立工程包",
      "",
      "本压缩包包含简历源码、CSS 化样式宏（`style.typ` / `fontawesome.typ`）以及全套开源中英文字体与许可证文件（`fonts/`，含 `fonts/LICENSE-FONTS.txt`）。",
      "",
      "## 本地编译命令",
      "```bash",
      `typst compile --font-path fonts ${safeId}.typ ${safeId}.pdf`,
      "```",
      "",
      "## 版权与开源协议声明",
      "- `style.typ` / `fontawesome.typ`：基于 [ice1000/resume](https://github.com/ice1000/resume)（AGPL-3.0）修改与二次开发，遵循 `AGPL-3.0-or-later` 协议发布（您的个人简历正文内容与编译生成的 PDF 归您个人所有，不受软件协议传染约束）。",
      "- `fonts/*`：内置打包的独立开源字体资产（`Source Han Serif SC`、`Noto Serif`、`Font Awesome 6 Free` 遵循 `SIL Open Font License 1.1`；`TeX Gyre Pagella` 遵循 `GUST Font License 1.0`），完整授权文本见 `fonts/LICENSE-FONTS.txt`。",
      "",
    ].join("\n");
    files["README.md"] = strToU8(buildReadme);

    return zipSync(files, { level: 6 });
  }
}
