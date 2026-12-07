import { extractText } from "unpdf";
import type { PdfTextCheck } from "../shared/api-types.js";
import { parseTypstBlocks } from "../shared/typst-blocks.js";

function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/\p{Co}/gu, "");
}

function contactFields(text: string): { emails: string[]; phones: string[] } {
  const plain = normalizeText(text).replaceAll("\\@", "@").toLowerCase();
  const emails = plain.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  const phones =
    plain.match(/(?<![\d.])(?:\+\d{1,3}[ (\t-]*\d[\d() \t-]{6,}\d|1[3-9]\d[ \t-]?\d{4}[ \t-]?\d{4})(?![\d.])/g) ?? [];
  return { emails, phones: phones.map((number) => number.replace(/\D/g, "")) };
}

/**
 * Check extraction order from the PDF itself. The rendered SVG provides visible contact
 * expectations, including replacements when redact mode is active.
 */
export async function checkExportedPdfText(
  pdf: Uint8Array,
  typstCode: string,
  svgs: readonly string[],
  redacted: boolean,
): Promise<PdfTextCheck> {
  // PDF.js may transfer this buffer. Keep the original export bytes available to send.
  const text = (await extractText(new Uint8Array(pdf), { mergePages: true })).text.trim();
  const plain = normalizeText(text);
  if (!/[\p{L}\p{N}]/u.test(plain)) {
    return { text, warnings: ["PDF 未提取到可读文字，请检查内容是否以图片呈现。"], redacted };
  }

  const warnings: string[] = [];
  if (plain.includes("\uFFFD")) warnings.push("PDF 文本含无法识别的字符，请核对提取结果。");

  const blocks = parseTypstBlocks(typstCode);
  const renderedText = svgs
    .flatMap((svg) => [...svg.matchAll(/<(?:h5:)?div\b[^>]*\bclass="tsel"[^>]*>([^<]*)<\/(?:h5:)?div>/g)])
    .map((match) => match[1])
    .join("\n");
  // CLI SVGs may contain glyph outlines without selectable text. Source is a
  // conservative fallback for unredacted headers, where literal contacts are visible.
  const header = (blocks.find((block) => block.kind === "header")?.raw ?? "")
    .replace(/(?:^|[ \t])\/\/.*$/gm, "")
    .replace(/#redact\([^\n)]*\)(?=\s*\[)/g, "");
  const expected = contactFields(renderedText || (redacted ? "" : header));
  const extracted = contactFields(plain);
  if (expected.emails.some((email) => !extracted.emails.includes(email))) {
    warnings.push("部分预期可见的邮箱未能从 PDF 文本中提取。");
  }
  if (expected.phones.some((phone) => !extracted.phones.includes(phone))) {
    warnings.push("部分预期可见的电话号码未能从 PDF 文本中提取。");
  }

  const normalizeHeading = (value: string) => normalizeText(value).replace(/\s/g, "").toLowerCase();
  const headings = [...new Set(blocks
    .map((block) => block.headingTitle)
    .filter((title): title is string => !!title && /^[\p{L}\p{N}\s·&/、-]+$/u.test(title))
    .map(normalizeHeading))];
  const extractedLines = plain.split(/\r?\n/).map(normalizeHeading);
  const headingPositions = headings.map((heading) => extractedLines.indexOf(heading));
  if (headingPositions.some((index) => index < 0)) {
    warnings.push("部分章节标题在提取文本中无法定位，请核对章节和阅读顺序。");
  }
  const found = headingPositions.filter((index) => index >= 0);
  if (found.some((index, i) => i > 0 && index < found[i - 1])) {
    warnings.push("提取文本中的章节顺序与简历源码不同，请核对阅读顺序。");
  }

  return { text, warnings, redacted };
}
