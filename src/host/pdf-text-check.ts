import { extractLinks, extractText, getDocumentProxy } from "unpdf";
import type { PdfTextCheck } from "../shared/api-types.js";
import { parseTypstBlocks } from "../shared/typst-blocks.js";

export const REDACTION_CHECK_VERSION = 1;

function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/\p{Co}/gu, "");
}

function contactFields(text: string): { emails: string[]; phones: string[] } {
  const plain = normalizeText(text).replaceAll("\\@", "@").replace(/[\u2010-\u2015\u2212]/g, "-").toLowerCase();
  const emails = plain.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  const phones =
    plain.match(/(?<![\d.])(?:\+\d{1,3}[ (\t-]*\d[\d() \t-]{6,}\d|1[3-9]\d[ \t-]?\d{4}[ \t-]?\d{4}|\(?\d{3}\)?[ \t-]\d{3}[ \t-]\d{4})(?![\d.])/g) ?? [];
  return { emails, phones: phones.map((number) => number.replace(/\D/g, "")) };
}

function residualContactWarnings(typstCode: string, text: string, links: string[]): string[] {
  const aliases: string[] = [];
  // Recognize literal replacements from the built-in macro and the documented template syntax.
  const sourceWithoutAliases = typstCode.replace(
    /(#redact\s*\([^()\n]*?\balter\s*:\s*)"([^"\\\r\n]*)"/g,
    (_match, prefix, alias) => {
      aliases.push(alias);
      return `${prefix}""`;
    },
  );
  const allowed = contactFields(aliases.join("\n"));
  const original = contactFields(sourceWithoutAliases);
  const visible = contactFields(text.replace(/\s*@\s*/g, "@"));
  for (const link of links) {
    if (/^mailto:/i.test(link)) visible.emails.push(...contactFields(link.replace(/%40/gi, "@")).emails);
    if (/^tel:/i.test(link)) visible.phones.push(link.split(/[;?]/, 1)[0].replace(/%2b/gi, "+").replace(/\D/g, ""));
  }

  const warnings: string[] = [];
  if (visible.emails.some((email) => original.emails.includes(email) || !allowed.emails.includes(email))) {
    warnings.push("PDF 文字或链接中仍含邮箱，请核对是否有未遮盖的联系方式。");
  }
  if (visible.phones.some((phone) => phone && (original.phones.includes(phone) || !allowed.phones.includes(phone)))) {
    warnings.push("PDF 文字或链接中仍含电话号码，请核对是否有未遮盖的联系方式。");
  }
  return warnings;
}

async function extractPdfContents(pdf: Uint8Array, redacted: boolean): Promise<{ text: string; links: string[] }> {
  // PDF.js may transfer this buffer. Keep the original export bytes available to send.
  const bytes = new Uint8Array(pdf);
  if (!redacted) {
    const { text } = await extractText(bytes, { mergePages: true });
    return { text: text.trim(), links: [] };
  }

  const doc = await getDocumentProxy(bytes);
  try {
    const { text } = await extractText(doc, { mergePages: true });
    const { links } = await extractLinks(doc);
    return { text: text.trim(), links: links.flat() };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/**
 * Check extraction order from the PDF itself. The rendered SVG provides visible contact
 * expectations. Masking checks compare PDF text and link targets against contact literals.
 */
export async function checkExportedPdfText(
  pdf: Uint8Array,
  typstCode: string,
  svgs: readonly string[],
  redacted: boolean,
): Promise<PdfTextCheck> {
  const { text, links } = await extractPdfContents(pdf, redacted);
  const plain = normalizeText(text);
  const warnings = redacted ? residualContactWarnings(typstCode, plain, links) : [];
  const check: PdfTextCheck = {
    text, warnings, redacted,
    ...(redacted ? { redactionCheckVersion: REDACTION_CHECK_VERSION } : {}),
  };
  if (!/[\p{L}\p{N}]/u.test(plain)) {
    warnings.push("PDF 未提取到可读文字，请检查内容是否以图片呈现。");
    return check;
  }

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

  return check;
}
