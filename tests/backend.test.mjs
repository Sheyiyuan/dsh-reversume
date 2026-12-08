import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { unzipSync } from "fflate";
import * as esbuild from "esbuild";
import { extractText } from "unpdf";

import {
  createReversumeServices,
  registerReversumeRoutes,
  registerReversumeTools,
  PACKAGE_ROOT,
} from "../lib/index.js";

async function loadSharedPlaceholders() {
  const res = await esbuild.build({
    entryPoints: [path.join(PACKAGE_ROOT, "src", "shared", "placeholders.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
  });
  const url = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, "utf8").toString("base64")}`;
  return import(url);
}

const TYPST_BIN = process.env.TYPST_BIN || "typst";

test("TypstEngine compiles starter-cn.typ, enforces anti-Markdown/email hard checks, detects 2-page overflow, redacts, and exports standalone zip", async () => {
  const services = createReversumeServices(PACKAGE_ROOT);
  const starterPath = path.join(PACKAGE_ROOT, "assets", "typst", "starter-cn.typ");
  const starterCode = fs.readFileSync(starterPath, "utf8");

  // 1. Valid 1-page starter compilation
  const okReport = await services.typstEngine.compile(starterCode);
  assert.equal(okReport.ok, true, `Expected starter-cn.typ to compile cleanly: ${JSON.stringify(okReport.diagnostics)}`);
  assert.equal(okReport.pageCount, 1);
  assert.ok(
    okReport.fillRatio >= 0.7 && okReport.fillRatio <= 0.99,
    `Expected realistic 1-page fillRatio in [0.7, 0.99], got ${okReport.fillRatio}`,
  );
  assert.equal(okReport.svgs.length, 1);
  assert.ok(okReport.svgs[0].includes("<svg"));
  assert.ok(okReport.svgs[0].includes("138-0000-0000"));
  assert.ok(okReport.pdfBytes && okReport.pdfBytes.byteLength > 5000);
  const pdfHeader = Buffer.from(okReport.pdfBytes.subarray(0, 5)).toString("latin1");
  assert.equal(pdfHeader, "%PDF-");

  // 2. Redact mode masks personal phone & email
  const { STARTER_PERSONA } = await loadSharedPlaceholders();
  const redactedReport = await services.typstEngine.compile(starterCode, {
    redactOverride: true,
  });
  assert.equal(redactedReport.ok, true);
  assert.ok(!redactedReport.svgs[0].includes(STARTER_PERSONA.phone), "Phone should be masked in redact mode");
  assert.ok(!redactedReport.svgs[0].includes(STARTER_PERSONA.email), "Email should be masked in redact mode");
  assert.ok(redactedReport.svgs[0].includes("███"), "Mask block should appear in redact mode");

  // 3. Rejects Markdown `**加粗**` with line number + Chinese hint
  const badMd = '#import "style.typ": *\n= 测试\n- **错误的Markdown加粗** 内容\n';
  const mdReport = await services.typstEngine.compile(badMd);
  assert.equal(mdReport.ok, false);
  assert.ok(mdReport.diagnostics.length > 0);
  assert.equal(mdReport.diagnostics[0].line, 3);
  assert.ok(mdReport.diagnostics[0].hintZh && mdReport.diagnostics[0].hintZh.includes("单星号"));

  // 4. Rejects unescaped email `test@163.com` with line number + Chinese hint
  const badEmail = '#import "style.typ": *\n= 测试\n邮箱：test@163.com\n';
  const emailReport = await services.typstEngine.compile(badEmail);
  assert.equal(emailReport.ok, false);
  assert.ok(emailReport.diagnostics.length > 0);
  assert.equal(emailReport.diagnostics[0].line, 3);
  assert.ok(emailReport.diagnostics[0].hintZh && emailReport.diagnostics[0].hintZh.includes("\\@"));

  // 5. Detects 2-page overflow accurately
  const overflowCode = `${starterCode}\n\n== #fa[#star] 补充经历\n#lorem(320)\n`;
  const overReport = await services.typstEngine.compile(overflowCode);
  assert.equal(overReport.ok, true);
  assert.equal(overReport.pageCount, 2);
  assert.ok(overReport.fillRatio > 1, `Expected fillRatio > 1 on overflow, got ${overReport.fillRatio}`);
  assert.ok(overReport.overflowPt > 10, `Expected overflowPt > 10, got ${overReport.overflowPt}`);
  assert.equal(overReport.svgs.length, 2);

  // 6. Export standalone .typ zip bundle & verify standalone compilation
  const zipBytes = await services.typstEngine.exportBundleZip("v0.2-standalone", starterCode);
  assert.ok(zipBytes.byteLength > 100_000);
  const unzipped = unzipSync(zipBytes);
  assert.ok("v0.2-standalone.typ" in unzipped);
  assert.ok("style.typ" in unzipped);
  assert.ok("fontawesome.typ" in unzipped);
  const fontKeys = Object.keys(unzipped).filter((k) => k.startsWith("fonts/"));
  assert.ok(fontKeys.length >= 4, `Expected bundled fonts in zip, got ${fontKeys}`);

  if (fs.existsSync(TYPST_BIN)) {
    const tmpZipDir = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-zip-test-"));
    try {
      for (const [relPath, bytes] of Object.entries(unzipped)) {
        const dest = path.join(tmpZipDir, relPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, bytes);
      }
      const outPdf = path.join(tmpZipDir, "out.pdf");
      execFileSync(TYPST_BIN, [
        "compile",
        "--ignore-system-fonts",
        "--font-path",
        path.join(tmpZipDir, "fonts"),
        path.join(tmpZipDir, "v0.2-standalone.typ"),
        outPdf,
      ]);
      assert.ok(fs.existsSync(outPdf) && fs.statSync(outPdf).size > 5000);
    } finally {
      fs.rmSync(tmpZipDir, { recursive: true, force: true });
    }
  }
});

test("Typst CLI fallback measures one-page content and overflow from the SVGs", async (t) => {
  try {
    execFileSync(TYPST_BIN, ["--version"], { stdio: "ignore" });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("Typst CLI is unavailable");
    return;
  }

  const { typstEngine } = createReversumeServices(PACKAGE_ROOT);
  typstEngine.getCompiler = () => { throw new Error("Force CLI fallback"); };
  const compile = (code) => typstEngine.compile(code, { includePdf: false });

  const sparse = await compile("#set page(height: 300pt, margin: 1cm)\nShort resume");
  assert.equal(sparse.ok, true, JSON.stringify(sparse.diagnostics));
  assert.equal(sparse.pageCount, 1);
  assert.equal(sparse.pageHeightsPt[0], 300);
  assert.ok(sparse.fillRatio < 0.2);

  const fuller = await compile("#set page(height: 300pt, margin: 1cm)\nShort resume\n#v(100pt)\nMore content");
  assert.equal(fuller.ok, true, JSON.stringify(fuller.diagnostics));
  assert.equal(fuller.pageCount, 1);
  assert.ok(fuller.fillRatio > sparse.fillRatio + 0.3);

  const over = await compile("First page\n#pagebreak()\nSecond page");
  assert.equal(over.ok, true, JSON.stringify(over.diagnostics));
  assert.equal(over.pageCount, 2);
  assert.equal(over.svgs.length, 2);
  assert.ok(over.overflowPt > 0);
});

test("DocumentImporter extracts dynamically compiled PDF fixture into two-tier XP Lib (merge & snapshot modes) and compiles snapshot", async () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-import-test-"));
  try {
    const services = createReversumeServices(PACKAGE_ROOT);
    const store = services.resolveWorkspace(tmpWs);

    // Dynamically generate a realistic fictional PDF fixture in /tmp via TypstEngine.compile()
    const starterPath = path.join(PACKAGE_ROOT, "assets", "typst", "starter-cn.typ");
    const starterCode = fs.readFileSync(starterPath, "utf8");
    const compiledFixture = await services.typstEngine.compile(starterCode);
    assert.equal(compiledFixture.ok, true);
    assert.ok(compiledFixture.pdfBytes && compiledFixture.pdfBytes.byteLength > 5000);
    const { STARTER_PERSONA } = await loadSharedPlaceholders();
    const samplePdfPath = path.join(tmpWs, "starter-sample.pdf");
    fs.writeFileSync(samplePdfPath, compiledFixture.pdfBytes);

    // 1. Merge the reviewed PDF content.
    const preview = await services.importer.importIntoStore(store, { filePath: samplePdfPath });
    const mergeRes = await services.importer.importIntoStore(store, {
      filePath: samplePdfPath,
      mode: "merge",
      previewToken: preview.previewToken,
      selection: {
        experienceIds: preview.experiences.map((entry) => entry.id),
        bulletIds: preview.bullets.map((bullet) => bullet.id),
      },
    });

    assert.equal(mergeRes.format, "pdf");
    assert.ok(mergeRes.rawText.includes(STARTER_PERSONA.school));
    assert.ok(mergeRes.experiences.length >= 6, `Expected >= 6 experiences, got ${mergeRes.experiences.length}`);
    assert.ok(mergeRes.bullets.length >= 6, `Expected >= 6 STAR bullets, got ${mergeRes.bullets.length}`);
    assert.ok(mergeRes.experiences.some((entry) => /^2025\.10\s*-\s*2026\.05$/.test(entry.period)));
    assert.ok(mergeRes.bullets.every((bullet) => !bullet.verified));

    const profile = store.readProfile();
    assert.equal(profile.name, STARTER_PERSONA.name);
    assert.equal(profile.school, STARTER_PERSONA.school);
    assert.equal(profile.email, STARTER_PERSONA.email);

    // Verify JSONL file on disk contains both kind:"experience" and kind:"bullet"
    const jsonlPath = path.join(tmpWs, ".reversume", "xp-lib.jsonl");
    const jsonlLines = fs.readFileSync(jsonlPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(jsonlLines.some((r) => r.kind === "experience"));
    assert.ok(jsonlLines.some((r) => r.kind === "bullet"));

    // 2. Snapshot mode creates a compilable .typ snapshot without duplicating XP Lib
    const countBefore = store.readXpRecords().length;
    const snapshotPreview = await services.importer.importIntoStore(store, { filePath: samplePdfPath });
    const snapRes = await services.importer.importIntoStore(store, {
      filePath: samplePdfPath,
      mode: "snapshot",
      previewToken: snapshotPreview.previewToken,
    });
    assert.ok(snapRes.snapshotVersion?.id);
    assert.equal(store.readXpRecords().length, countBefore);

    const savedSnap = store.readVersion(snapRes.snapshotVersion.id);
    assert.ok(savedSnap);
    const snapCompile = await services.typstEngine.compile(savedSnap.typstCode);
    assert.equal(snapCompile.ok, true, `Snapshot .typ should compile cleanly: ${JSON.stringify(snapCompile.diagnostics)}`);

    // Custom layouts can use plain section headings and separate unnumbered notes.
    const custom = await services.typstEngine.compile([
      '#import "style.typ": *',
      "#show: style",
      "= 示例用户",
      "#text[项目经历]",
      "",
      "#cventry(tl: [数据项目], tr: [2026.11])[",
      "- 收集数据并生成报表。",
      "]",
      "#text[内容与运营]",
      "",
      "#cventry(tl: [视频项目], tm: [运营], tr: [2026.11 – 2028.12])[",
      "- 撰写运营分析。",
      "]",
      "#text[独立说明保留在经历中。]",
      "",
      "#text[技能与证书]",
      "",
      "- 计算机二级",
    ].join("\n"));
    assert.ok(custom.ok && custom.pdfBytes);
    const customPreview = await services.importer.extractAndParse({ fileName: "custom.pdf", buffer: custom.pdfBytes });
    assert.equal(customPreview.experiences.find((entry) => entry.title === "数据项目")?.period, "2026.11");
    const video = customPreview.experiences.find((entry) => entry.title === "视频项目");
    assert.ok(video);
    assert.equal(video.period, "2026.11 – 2028.12");
    assert.equal(video.role, "运营");
    assert.equal(video.summary, "独立说明保留在经历中。");
    assert.ok(customPreview.bullets.some((bullet) => bullet.expId === video.id && bullet.typstSpec.includes("撰写运营分析")));
    assert.ok(customPreview.experiences.some((entry) => entry.section === "skill"));
    assert.ok(customPreview.bullets.every((bullet) => !/内容与运营|技能与证书|独立说明/.test(bullet.typstSpec)));
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test("import preserves full dates, independent notes and reviewed record selections", async () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-import-selection-"));
  try {
    const { importer, resolveWorkspace, typstEngine } = createReversumeServices(PACKAGE_ROOT);
    const store = resolveWorkspace(tmpWs);
    const rawText = [
      "# 示例用户",
      "教育背景",
      "示例大学\t电气工程（本科）\t2024.09 – 2028.12",
      "项目经历",
      "2026.2 数据项目\t2026.11",
      "- 收集数据并生成报表。",
      "内容与运营",
      "视频项目  运营  2026.11 –",
      "2028.12",
      "- 整理数据并撰写运营分析。",
      "- 待删的第二条要点。使用 Python。",
      "独立说明保留在经历中。",
      "技能与证书",
      "- 计算机二级",
      "## 自定义栏目",
      "其他条目",
      "2028.12\t日期在左的项目\t撰稿",
    ].join("\n");
    const source = { fileName: "resume.md", rawText };
    const preview = await importer.importIntoStore(store, { ...source, dryRun: true });
    assert.equal(store.isInitialized(), false);
    assert.deepEqual(preview, JSON.parse(JSON.stringify(preview)));
    const dataProject = preview.experiences.find((entry) => entry.title === "2026.2 数据项目");
    assert.ok(dataProject);
    assert.equal(dataProject.period, "2026.11");
    assert.equal(dataProject.role, "");
    const video = preview.experiences.find((entry) => entry.title === "视频项目");
    assert.ok(video);
    assert.equal(video.section, "other");
    assert.equal(video.role, "运营");
    assert.equal(video.period, "2026.11 – 2028.12");
    assert.equal(video.summary, "独立说明保留在经历中。");
    const [keep, discard] = preview.bullets.filter((bullet) => bullet.expId === video.id);
    assert.ok(keep && discard);
    assert.doesNotMatch(discard.typstSpec, /独立说明|技能与证书/);
    assert.ok(preview.issues.some((issue) => issue.experienceId === video.id && issue.line === 12));
    assert.ok(preview.issues.some((issue) => issue.message.includes("自定义栏目")));
    assert.ok(preview.experiences.some((entry) => entry.section === "skill"));
    assert.equal(preview.experiences.find((entry) => entry.title === "日期在左的项目")?.role, "撰稿");
    assert.ok(preview.bullets.every((bullet) => !bullet.verified));

    const selection = { experienceIds: [video.id], bulletIds: [keep.id] };
    const merged = await importer.importIntoStore(store, { ...source, mode: "merge", selection, previewToken: preview.previewToken });
    assert.deepEqual(merged.experiences.map((entry) => entry.id), [video.id]);
    assert.deepEqual(merged.bullets.map((bullet) => bullet.id), [keep.id]);
    assert.ok(video.tags.includes("Python"));
    assert.deepEqual(merged.experiences[0].tags, []);
    assert.ok(!store.readProfile().school, "Excluded education should not fill personal profile fields");
    assert.deepEqual(store.queryXpLib({ verifiedOnly: true }).bullets, []);
    assert.doesNotMatch(store.queryXpLib().experiences[0].summary, /待删的第二条要点/);

    store.upsertXpRecords([{ ...keep, verified: true }]);
    const verifiedPreview = await importer.importIntoStore(store, source);
    assert.equal(verifiedPreview.bullets.find((bullet) => bullet.id === keep.id).verified, true);
    const reapplied = await importer.importIntoStore(store, { ...source, mode: "merge", selection, previewToken: verifiedPreview.previewToken });
    assert.equal(reapplied.bullets[0].verified, true);
    assert.equal(store.queryXpLib({ verifiedOnly: true }).bullets[0].id, keep.id);

    const before = store.getState();
    const { previewToken } = await importer.importIntoStore(store, source);
    await assert.rejects(
      importer.importIntoStore(store, { ...source, mode: "replace", previewToken, selection: { experienceIds: [dataProject.id], bulletIds: [keep.id] } }),
      /要点所属的经历未选中/,
    );
    await assert.rejects(
      importer.importIntoStore(store, { ...source, mode: "replace", rawText: "# 另一位用户\n无结构化经历" }),
      /请先预览/,
    );
    await assert.rejects(
      importer.importIntoStore(store, { ...source, mode: "replace", previewToken, selection: { experienceIds: [], bulletIds: [] } }),
      /没有可替换的经历/,
    );
    assert.deepEqual(store.getState(), before);

    const snapshot = await importer.importIntoStore(store, { ...source, mode: "snapshot", previewToken });
    assert.ok(snapshot.snapshotVersion);
    const saved = store.readVersion(snapshot.snapshotVersion.id);
    assert.ok(saved);
    assert.match(saved.typstCode, /独立说明保留在经历中。/);
    assert.match(saved.typstCode, /待删的第二条要点。/);
    assert.equal(saved.typstCode.match(/整理数据并撰写运营分析/g)?.length, 1);

    const originalSource = {
      fileName: "original.md",
      rawText: '# 另一位用户\n无法归类的内容 [**保留原样**] "$"',
    };
    const originalPreview = await importer.importIntoStore(store, originalSource);
    const original = await importer.importIntoStore(store, { ...originalSource, mode: "snapshot", previewToken: originalPreview.previewToken });
    const rawSnapshot = store.readVersion(original.snapshotVersion.id);
    assert.match(rawSnapshot.typstCode, /提取原文/);
    assert.match(rawSnapshot.typstCode, /无法归类的内容 \[\*\*保留原样\*\*\]/);
    assert.equal((await typstEngine.compile(rawSnapshot.typstCode)).ok, true);
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test("import rejects a missing or stale preview before writing over the library", async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-import-review-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const { importer, resolveWorkspace } = createReversumeServices(PACKAGE_ROOT);
  const store = resolveWorkspace(cwd);
  const source = { filePath: path.join(cwd, "review.md") };
  const original = [
    "# 示例候选人",
    "## 项目经历",
    "### 数据项目\t数据开发\t2025.01 – 2025.07",
    "- 在多端数据采集完成后对历史统计报表做分类校验和归档并逐条复核数据来源，累计检查 20 份。",
    "### 数据项目\t运营分析\t2025.01 – 2025.07",
    "- 撰写运营周报。",
  ].join("\n");
  fs.writeFileSync(source.filePath, original);
  const preview = await importer.importIntoStore(store, source);
  assert.equal(store.isInitialized(), false);
  assert.equal(preview.experiences.length, 2);
  assert.notEqual(preview.experiences[0].id, preview.experiences[1].id);
  const [entry] = preview.experiences;
  const bullet = preview.bullets.find((item) => item.expId === entry.id);
  assert.ok(bullet);
  const selection = { experienceIds: [entry.id], bulletIds: [bullet.id] };
  const request = { ...source, mode: "replace", previewToken: preview.previewToken, selection };

  await assert.rejects(importer.importIntoStore(store, { ...request, previewToken: undefined }), /请先预览/);
  await assert.rejects(importer.importIntoStore(store, { ...request, selection: undefined }), /预览确认的经历和要点选择/);
  await assert.rejects(importer.importIntoStore(resolveWorkspace(path.join(cwd, "other")), request), /预览后重新确认/);
  assert.equal(store.isInitialized(), false);

  fs.writeFileSync(source.filePath, original.replace("20 份", "21 份"));
  const revisedPreview = await importer.importIntoStore(store, source);
  assert.ok(revisedPreview.bullets.some((item) => item.id === bullet.id), "The change keeps the earlier IDs");
  await assert.rejects(importer.importIntoStore(store, request), /预览后重新确认/);
  assert.equal(store.isInitialized(), false);
  assert.deepEqual(store.readXpRecords(), []);

  const changed = await importer.importIntoStore(store, { ...request, previewToken: revisedPreview.previewToken });
  assert.deepEqual(store.readXpRecords().filter((record) => record.kind === "experience").map((record) => record.id), [entry.id]);
  assert.match(changed.bullets[0].typstSpec, /21\D*份/);
  await assert.rejects(importer.importIntoStore(store, { ...request, previewToken: revisedPreview.previewToken }), /预览后重新确认/);
  assert.equal(store.readXpRecords().length, 2);

  store.upsertXpRecords([{ ...changed.bullets[0], verified: true }]);
  fs.writeFileSync(source.filePath, original.replace("20 份", "22 份"));
  const newerPreview = await importer.importIntoStore(store, source);
  const newerBullet = newerPreview.bullets.find((item) => item.expId === entry.id);
  assert.ok(newerBullet);
  assert.notEqual(newerBullet.id, bullet.id);
  const merged = await importer.importIntoStore(store, {
    ...source,
    mode: "merge",
    previewToken: newerPreview.previewToken,
    selection: { experienceIds: [entry.id], bulletIds: [newerBullet.id] },
  });
  assert.equal(merged.bullets[0].typstSpec, newerBullet.typstSpec);
  assert.equal(merged.bullets[0].verified, false);
  assert.match(store.queryXpLib({ verifiedOnly: true }).bullets[0].typstSpec, /21\D*份/);
});

test("HTTP API routes (/dsh-reversume/api/*) end-to-end lifecycle", async () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-http-test-"));
  const routes = new Map();
  const mockWebServer = {
    register(route) {
      routes.set(route.path, route.handler);
      return () => routes.delete(route.path);
    },
  };

  const services = createReversumeServices(PACKAGE_ROOT);
  const dispose = registerReversumeRoutes({ webServer: mockWebServer }, services);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const handler = routes.get(url.pathname);
    if (!handler) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    void handler(req, res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/dsh-reversume/api`;

  try {
    // 1. POST /init
    const initRes = await fetch(`${base}/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: tmpWs, seedStarter: true }),
    });
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.ok, true);
    assert.equal(initJson.versions.length, 2);
    const starterId = initJson.activeVersionId;
    const example = initJson.versions.find((version) => version.readOnly);
    assert.ok(starterId && example?.revisionId);
    assert.notEqual(starterId, example.id);

    // 2. GET /state
    const stateRes = await fetch(`${base}/state?cwd=${encodeURIComponent(tmpWs)}`);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.ok, true);
    assert.equal(stateJson.activeVersionId, starterId);

    const sendImport = (input) => fetch(`${base}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: path.join(tmpWs, "import"), ...input }),
    });
    const imported = { fileName: "review.md", rawText: "## 项目经历\n### 示例项目\n- 测试数据。" };
    const importPreviewResponse = await sendImport({ ...imported, dryRun: true });
    assert.equal(importPreviewResponse.status, 200);
    const { result: importPreview } = await importPreviewResponse.json();
    const importRequest = {
      ...imported,
      mode: "replace",
      previewToken: importPreview.previewToken,
      selection: { experienceIds: [importPreview.experiences[0].id], bulletIds: [importPreview.bullets[0].id] },
    };
    assert.equal((await sendImport({ ...importRequest, rawText: imported.rawText + " 修改。" })).status, 409);
    const confirmedImport = await sendImport(importRequest);
    assert.equal(confirmedImport.status, 200);
    assert.equal((await confirmedImport.json()).result.bullets[0].typstSpec, importPreview.bullets[0].typstSpec);

    // 3. POST /jds/save (protected pool)
    const jdRes = await fetch(`${base}/jds/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cwd: tmpWs,
        jd: {
          id: "jd-bytedance",
          company: "字节跳动",
          title: "数据分析实习生",
          pool: "protected",
          content: "熟练使用 Python、SQL 进行数据分析、A/B实验评估与指标体系建设。",
        },
      }),
    });
    const jdJson = await jdRes.json();
    assert.equal(jdJson.ok, true);
    assert.ok(jdJson.jd.keywords.includes("Python"));

    // 4. POST /versions/save linking protected JD at v0.1 -> triggers protectedPoolWarning
    const saveRes = await fetch(`${base}/versions/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cwd: tmpWs,
        id: starterId,
        meta: { jdId: "jd-bytedance", versionTag: "v0.1" },
        visualConfigPatch: { accentHex: "#0f766e" },
      }),
    });
    const saveJson = await saveRes.json();
    assert.equal(saveJson.ok, true);
    assert.equal(saveJson.saved, true);
    assert.equal(saveJson.visualConfig.accentHex, "#0f766e");
    assert.ok(saveJson.verdict.protectedPoolWarning?.includes("保护池预警"));

    // 5. GET /versions/read
    const readRes = await fetch(
      `${base}/versions/read?id=${encodeURIComponent(starterId)}&cwd=${encodeURIComponent(tmpWs)}`,
    );
    const readJson = await readRes.json();
    assert.equal(readJson.ok, true);
    assert.equal(readJson.blocks.some((b) => b.kind === "cventry"), false);
    assert.equal(readJson.compileReport.pageCount, 1);

    // 6. GET /versions/pdf & GET /versions/bundle
    const pdfUrl = `${base}/versions/pdf?id=${encodeURIComponent(starterId)}&cwd=${encodeURIComponent(tmpWs)}`;
    const pdfRes = await fetch(pdfUrl);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString("latin1"), "%PDF-");

    const { STARTER_PERSONA } = await loadSharedPlaceholders();
    const examplePdfUrl = `${base}/versions/pdf?${new URLSearchParams({
      cwd: tmpWs, id: example.id, revisionId: example.revisionId,
    })}`;
    for (const redact of [false, true]) {
      const checkRes = await fetch(`${examplePdfUrl}&textCheck=1&redact=${redact ? "1" : "0"}`);
      assert.equal(checkRes.status, 200);
      assert.equal(checkRes.headers.get("cache-control"), "no-store");
      assert.equal(checkRes.headers.get("access-control-allow-origin"), null);
      const checked = await checkRes.json();
      const checkedBytes = Buffer.from(checked.pdfBase64, "base64");
      assert.equal(checkedBytes.subarray(0, 5).toString("latin1"), "%PDF-");
      assert.equal(checked.textCheck.redacted, redact);
      assert.deepEqual(checked.textCheck.warnings, []);
      assert.ok(checked.textCheck.text.includes("教育背景"));
      assert.equal(checked.textCheck.text.includes(STARTER_PERSONA.email), !redact);
      assert.equal(checked.textCheck.text.includes(STARTER_PERSONA.phone), !redact);
      const actual = await extractText(new Uint8Array(checkedBytes), { mergePages: true });
      assert.equal(checked.textCheck.text, actual.text.trim());
    }

    const bundleRes = await fetch(
      `${base}/versions/bundle?id=${encodeURIComponent(starterId)}&cwd=${encodeURIComponent(tmpWs)}`,
    );
    assert.equal(bundleRes.status, 200);
    assert.equal(bundleRes.headers.get("content-type"), "application/zip");
    const zipBuf = new Uint8Array(await bundleRes.arrayBuffer());
    const unzipped = unzipSync(zipBuf);
    assert.ok(`${starterId}.typ` in unzipped);

    // Revisions used for exports and applications remain independent of the draft and later saves.
    const post = (route, body) => fetch(`${base}${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cwd: tmpWs, ...body }),
    });
    const versionUrl = (route, id, revisionId) => {
      const query = new URLSearchParams({ cwd: tmpWs, id });
      if (revisionId !== undefined) query.set("revisionId", revisionId);
      return `${base}${route}?${query}`;
    };
    const revisionVersionId = "revision-test";
    const committedSource = "Original saved resume";
    const firstRevision = (await (await post("/versions/save", {
      id: revisionVersionId, typstCode: committedSource,
    })).json()).meta.revisionId;
    assert.ok(firstRevision);
    const draftSource = "New draft\n#pagebreak()\nMore draft content";
    const draftArgs = { action: "save", id: revisionVersionId, sourceRevisionId: firstRevision, typstCode: draftSource };
    const draftSave = await post("/draft", { ...draftArgs, expectedDraftToken: null });
    assert.equal(draftSave.status, 200);
    const { draft } = await draftSave.json();
    const recovered = await (await fetch(versionUrl("/draft", revisionVersionId))).json();
    assert.equal(recovered.draft.typstCode, draftSource);
    assert.equal(recovered.draft.token, draft.token);
    assert.equal((await post("/draft", { ...draftArgs, expectedDraftToken: null })).status, 409);
    assert.equal((await (await fetch(versionUrl("/versions/read", revisionVersionId))).json()).typstCode, committedSource);
    assert.equal((await fetch(versionUrl("/versions/pdf", revisionVersionId, firstRevision))).status, 200);
    assert.equal((await post("/versions/save", { id: example.id, typstCode: draftSource })).status, 409);

    const copied = await (await post("/versions/save", {
      id: "copied-draft", cloneFromId: revisionVersionId, cloneFromRevisionId: firstRevision, typstCode: draftSource,
    })).json();
    assert.equal(copied.saved, true);
    assert.equal(copied.typstCode, draftSource);
    assert.equal(copied.meta.parentId, revisionVersionId);
    assert.equal(copied.meta.parentRevisionId, firstRevision);
    assert.equal((await (await fetch(versionUrl("/draft", revisionVersionId))).json()).draft.token, draft.token);
    const broken = await (await post("/versions/save", {
      id: copied.meta.id, sourceRevisionId: copied.meta.revisionId, typstCode: "#undefined-resume-variable",
    })).json();
    assert.equal(broken.saved, true);
    assert.equal(broken.compileReport.ok, false);
    assert.equal((await fetch(versionUrl("/versions/pdf", copied.meta.id, broken.meta.revisionId))).status, 422);

    const publishedResponse = await post("/versions/save", {
      id: revisionVersionId, sourceRevisionId: firstRevision, typstCode: draftSource, expectedDraftToken: draft.token,
    });
    assert.equal(publishedResponse.status, 200);
    const published = await publishedResponse.json();
    assert.equal(published.saved, true);
    assert.equal(published.verdict.kind, "overflow");
    assert.notEqual(published.meta.revisionId, firstRevision);
    assert.equal((await (await fetch(versionUrl("/draft", revisionVersionId))).json()).draft, null);
    assert.equal((await post("/versions/save", {
      id: revisionVersionId, sourceRevisionId: firstRevision, typstCode: "Stale edit",
    })).status, 409);
    assert.equal((await fetch(versionUrl("/versions/pdf", revisionVersionId, published.meta.revisionId))).status, 422);
    const historicalPdf = await fetch(`${versionUrl("/versions/pdf", revisionVersionId, firstRevision)}&textCheck=1`);
    assert.equal(historicalPdf.status, 200);
    assert.equal((await historicalPdf.json()).textCheck.text, committedSource);
    const historicalZip = await fetch(versionUrl("/versions/bundle", revisionVersionId, firstRevision));
    assert.equal(historicalZip.status, 200);
    assert.equal(
      Buffer.from(unzipSync(new Uint8Array(await historicalZip.arrayBuffer()))[`${revisionVersionId}.typ`]).toString("utf8"),
      committedSource,
    );
    assert.equal((await fetch(versionUrl("/versions/read", revisionVersionId, "missing-revision"))).status, 404);

    const appliedInput = {
      id: "historical-app", company: "测试公司", roleTitle: "测试职位", versionId: revisionVersionId,
    };
    const closedOpportunity = await post("/applications/save", {
      application: { company: "测试公司", roleTitle: "未投递职位", status: "rejected" },
    });
    assert.equal(closedOpportunity.status, 200);
    const closed = (await closedOpportunity.json()).application;
    assert.equal(closed.revisionId, undefined);
    assert.equal((await post("/applications/advance", { id: closed.id, status: "applied" })).status, 422);
    assert.equal((await post("/applications/save", {
      application: { ...appliedInput, revisionId: published.meta.revisionId }, markAppliedNow: true,
    })).status, 422);
    const submitted = await post("/applications/save", {
      application: { ...appliedInput, revisionId: firstRevision }, markAppliedNow: true,
    });
    assert.equal(submitted.status, 200);
    assert.equal((await submitted.json()).application.revisionId, firstRevision);
    const advancedSubmission = await (await post("/applications/advance", { id: appliedInput.id, status: "interviewing" })).json();
    assert.equal(advancedSubmission.application.revisionId, firstRevision);

    const removed = await post("/versions/delete", { id: revisionVersionId });
    assert.equal(removed.status, 200);
    assert.equal((await fetch(versionUrl("/versions/read", revisionVersionId))).status, 404);
    const historicalCopy = await (await post("/versions/save", {
      id: "historical-copy",
      cloneFromId: revisionVersionId,
      cloneFromRevisionId: firstRevision,
      meta: { notes: "复盘使用投递时的简历" },
    })).json();
    assert.equal(historicalCopy.typstCode, committedSource);
    assert.equal(historicalCopy.meta.parentRevisionId, firstRevision);
    const annotated = await (await post("/versions/save", {
      id: historicalCopy.meta.id,
      meta: { notes: "面试后更新备注", parentRevisionId: firstRevision },
    })).json();
    assert.equal(annotated.meta.revisionId, historicalCopy.meta.revisionId);
    assert.equal(annotated.meta.parentRevisionId, firstRevision);

    const tools = new Map();
    const disposeTools = registerReversumeTools({ tools: {
      register(tool) {
        tools.set(tool.name, tool);
        return () => tools.delete(tool.name);
      },
    } }, services);
    try {
      const writeTypst = tools.get("reversume_write_typst");
      const readRevision = (revisionId) => writeTypst.execute({
        cwd: tmpWs, id: revisionVersionId, action: "read_revision", revisionId,
      });
      assert.equal((await readRevision(firstRevision)).typstCode, committedSource);
      assert.equal((await readRevision(published.meta.revisionId)).typstCode, draftSource);
      assert.equal((await readRevision("missing-revision")).ok, false);
      await assert.rejects(readRevision(undefined), /requires "revisionId"/);

      const aiId = "ai-unpublished";
      const aiSource = "= Edited by AI\n\nExperience summary.\n";
      const staged = await writeTypst.execute({ cwd: tmpWs, id: aiId, typstCode: aiSource });
      assert.equal(staged.staged, true);
      assert.equal(staged.meta.draftOnly, true);
      const baseline = staged.sourceRevisionId;
      assert.equal((await fetch(versionUrl("/versions/pdf", aiId))).status, 422);
      assert.equal((await fetch(versionUrl("/versions/bundle", aiId, baseline))).status, 422);
      assert.deepEqual((await (await fetch(versionUrl("/versions/revisions", aiId))).json()).revisions, []);
      const cannotCopyBaseline = await post("/versions/save", {
        id: "ai-baseline-copy", cloneFromId: aiId, cloneFromRevisionId: baseline,
      });
      assert.equal(cannotCopyBaseline.status, 422);

      const publication = await post("/versions/save", {
        id: aiId, typstCode: aiSource, sourceRevisionId: baseline, expectedDraftToken: staged.draftToken,
      });
      assert.equal(publication.status, 200);
      const released = (await publication.json()).meta;
      assert.notEqual(released.revisionId, baseline);
      assert.equal((await fetch(versionUrl("/versions/pdf", aiId, released.revisionId))).status, 200);
      assert.equal((await fetch(versionUrl("/versions/pdf", aiId, baseline))).status, 422);
      const savedHistory = await (await fetch(versionUrl("/versions/revisions", aiId))).json();
      assert.deepEqual(savedHistory.revisions.map((revision) => revision.revisionId), [released.revisionId]);
    } finally {
      disposeTools();
    }

    // 7. Guided Onboarding modes on POST /init & roleSessions merge on PUT /profile
    const wsDefer = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-onboard-defer-"));
    const wsExplore = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-onboard-explore-"));
    const wsTargeted = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-onboard-targeted-"));
    try {
      // 7a. mode === "complete" rejects missing/empty initialJd
      const badInitRes = await fetch(`${base}/init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          mode: "complete",
          profile: { name: "测试同学", school: "星海大学", currentGrade: "大三" },
          initialJd: { title: "", company: "某公司", content: "" },
        }),
      });
      assert.equal(badInitRes.status, 400);
      const badInitJson = await badInitRes.json();
      assert.equal(badInitJson.ok, false);

      // 7b. mode === "defer_jd" ("我还没有意向岗位，和 AI 聊聊") keeps onboardingCompleted=false until first JD saved
      const deferRes = await fetch(`${base}/init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsDefer,
          mode: "defer_jd",
          profile: {
            name: "陈思远",
            school: "星海大学",
            major: "软件工程",
            currentGrade: "大二",
            availableDuration: "每周 4 天 · 可实习 3 个月以上",
          },
        }),
      });
      assert.equal(deferRes.status, 200);
      const deferJson = await deferRes.json();
      assert.equal(deferJson.profile.intentMode, "undecided");
      assert.equal(deferJson.profile.onboardingCompleted, false);
      assert.equal(deferJson.profile.onboardingDeferredForChat, true);
      assert.equal(deferJson.versions.length, 2);

      // Saving first JD later via POST /jds/save automatically completes onboarding
      const firstJdAfterDefer = await fetch(`${base}/jds/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsDefer,
          jd: {
            company: "云帆数智",
            title: "前端开发实习生",
            pool: "practice",
            content: "负责 React 与 TypeScript 组件开发及日常前端工程化维护。",
          },
        }),
      });
      const firstJdAfterDeferJson = await firstJdAfterDefer.json();
      assert.equal(firstJdAfterDeferJson.ok, true);
      assert.equal(firstJdAfterDeferJson.profile.onboardingCompleted, true);
      assert.equal(firstJdAfterDeferJson.profile.onboardingDeferredForChat, false);

      // 7c. mode === "complete" + intentMode: "explore" -> pool: "practice"
      const exploreRes = await fetch(`${base}/init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          mode: "complete",
          profile: {
            name: "周明澈",
            school: "星海大学",
            major: "计算机科学与技术",
            currentGrade: "大三",
            availableDuration: "随时到岗 · 可实习 4 个月",
            intentMode: "explore",
          },
          initialJd: {
            company: "青禾科技",
            title: "全栈研发实习生",
            content: "参与 Node.js 与 React 内部效率平台研发，熟悉 SQL 与 TypeScript。",
          },
        }),
      });
      assert.equal(exploreRes.status, 200);
      const exploreJson = await exploreRes.json();
      assert.equal(exploreJson.profile.onboardingCompleted, true);
      assert.equal(exploreJson.profile.onboardingDeferredForChat, false);
      assert.equal(exploreJson.jds.length, 1);
      assert.equal(exploreJson.jds[0].pool, "practice");
      assert.equal(exploreJson.versions.find((item) => item.id === exploreJson.activeVersionId).jdId, exploreJson.jds[0].id);

      // 7d. mode === "complete" + intentMode: "targeted" -> pool: "protected"
      const targetedRes = await fetch(`${base}/init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsTargeted,
          mode: "complete",
          profile: {
            name: "周明澈",
            school: "星海大学",
            major: "计算机科学与技术",
            currentGrade: "研一",
            intentMode: "targeted",
          },
          initialJd: {
            company: "头部云厂商核心部门",
            title: "后端研发暑期实习生",
            content: "负责高并发微服务架构研发、PostgreSQL 与 Redis 性能调优。",
          },
        }),
      });
      assert.equal(targetedRes.status, 200);
      const targetedJson = await targetedRes.json();
      assert.equal(targetedJson.profile.onboardingCompleted, true);
      assert.equal(targetedJson.jds.length, 1);
      assert.equal(targetedJson.jds[0].pool, "protected");

      // 7e. PUT /profile merges roleSessions incrementally
      await fetch(`${base}/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          profile: { roleSessions: { "reversume-advisor": "sess-adv-1" } },
        }),
      });
      const profRes2 = await fetch(`${base}/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          profile: { roleSessions: { "reversume-grill": "sess-grill-1" } },
        }),
      });
      const profJson2 = await profRes2.json();
      assert.deepEqual(profJson2.profile.roleSessions, {
        "reversume-advisor": "sess-adv-1",
        "reversume-grill": "sess-grill-1",
      });

      // 8. Application & Interview Progress Tracker APIs + JSONL persistence
      const appSavePlanned = await fetch(`${base}/applications/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          application: {
            id: "app-qinghe",
            company: "青禾科技",
            roleTitle: "全栈研发实习生",
            pool: "practice",
            versionId: "v0.1-starter",
            versionTag: "v0.1",
            channel: "Boss 直聘",
            status: "planned",
          },
        }),
      });
      assert.equal(appSavePlanned.status, 200);
      const appPlannedJson = await appSavePlanned.json();
      assert.equal(appPlannedJson.ok, true);
      assert.equal(appPlannedJson.application.status, "planned");
      assert.equal(appPlannedJson.application.appliedAt, undefined);
      assert.equal(appPlannedJson.application.timeline.length, 0);

      // 8b. 1-click markAppliedNow stamps appliedAt + appends 「已投递」 timeline entry with versionTag
      const appMarkApplied = await fetch(`${base}/applications/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          markAppliedNow: true,
          application: {
            id: "app-qinghe",
            company: "青禾科技",
            roleTitle: "全栈研发实习生",
            versionTag: "v0.1",
          },
        }),
      });
      assert.equal(appMarkApplied.status, 200);
      const appAppliedJson = await appMarkApplied.json();
      assert.equal(appAppliedJson.ok, true);
      assert.equal(appAppliedJson.application.status, "applied");
      assert.equal(appAppliedJson.application.revisionId, exploreJson.versions.find((item) => item.id === exploreJson.activeVersionId).revisionId);
      assert.ok(appAppliedJson.application.appliedAt, "markAppliedNow must stamp appliedAt");
      assert.equal(appAppliedJson.application.timeline.length, 1);
      assert.equal(appAppliedJson.application.timeline[0].stage, "已投递");
      assert.equal(appAppliedJson.application.timeline[0].status, "applied");
      assert.equal(appAppliedJson.application.timeline[0].note, "使用版本 v0.1");

      // 8c. Advance to interviewing stage appends timestamped milestone
      const appAdvance = await fetch(`${base}/applications/advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cwd: wsExplore,
          id: "app-qinghe",
          status: "interviewing",
          interviewStage: "一面",
          nextInterviewAt: "2026-04-18 15:00",
          note: "面试官重点追问了 SSE 流式渲染与 SQL 索引优化",
        }),
      });
      assert.equal(appAdvance.status, 200);
      const appAdvanceJson = await appAdvance.json();
      assert.equal(appAdvanceJson.ok, true);
      assert.equal(appAdvanceJson.application.status, "interviewing");
      assert.equal(appAdvanceJson.application.interviewStage, "一面");
      assert.equal(appAdvanceJson.application.nextInterviewAt, "2026-04-18 15:00");
      assert.equal(appAdvanceJson.application.timeline.length, 2);
      assert.equal(appAdvanceJson.application.timeline[1].stage, "一面");
      assert.match(appAdvanceJson.application.timeline[1].note, /SQL 索引优化/);

      // 8d. Verify .reversume/applications.jsonl persistence & GET /state includes applications
      const appsJsonlPath = path.join(wsExplore, ".reversume", "applications.jsonl");
      assert.ok(fs.existsSync(appsJsonlPath), "applications.jsonl should exist on disk");
      const appsLines = fs.readFileSync(appsJsonlPath, "utf8").trim().split("\n");
      assert.equal(appsLines.length, 1);
      assert.equal(JSON.parse(appsLines[0]).id, "app-qinghe");

      const stateWithAppsRes = await fetch(`${base}/state?cwd=${encodeURIComponent(wsExplore)}`);
      const stateWithApps = await stateWithAppsRes.json();
      assert.equal(stateWithApps.applications.length, 1);
      assert.equal(stateWithApps.applications[0].id, "app-qinghe");

      // 8e. Delete application
      const appDel = await fetch(`${base}/applications/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: wsExplore, id: "app-qinghe" }),
      });
      assert.equal(appDel.status, 200);
      const appDelJson = await appDel.json();
      assert.equal(appDelJson.ok, true);
      assert.equal(appDelJson.applications.length, 0);
    } finally {
      fs.rmSync(wsDefer, { recursive: true, force: true });
      fs.rmSync(wsExplore, { recursive: true, force: true });
      fs.rmSync(wsTargeted, { recursive: true, force: true });
    }
  } finally {
    dispose();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test("HTTP history lists saved revisions and returns the original archived PDFs after workspace assets change", async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-archived-pdf-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));

  function mount(services) {
    const routes = new Map();
    const base = "/dsh-reversume/api";
    registerReversumeRoutes({ webServer: { register(route) {
      routes.set(route.path, route.handler);
      return () => routes.delete(route.path);
    } } }, services);
    return async (route, query = {}, input) => {
      const chunks = input ? [Buffer.from(JSON.stringify({ cwd, ...input }))] : [];
      const req = Object.assign(Readable.from(chunks), {
        method: input ? "POST" : "GET",
        url: `${base}${route}?${new URLSearchParams({ cwd, ...query })}`,
      });
      let status;
      let response;
      await routes.get(`${base}${route}`)(req, {
        writeHead(value) { status = value; },
        end(value) { response = value; },
      });
      return { status, response, json: () => JSON.parse(response) };
    };
  }

  const services = createReversumeServices(PACKAGE_ROOT);
  const request = mount(services);
  const store = services.resolveWorkspace(cwd);
  const id = "archived-resume";
  const images = path.join(cwd, "images");
  fs.mkdirSync(images);
  const caption = path.join(images, "caption.typ");
  fs.writeFileSync(caption, "Original caption\n");
  const source = store.loadBlankTypst() +
    '#redact(alter: "Contact hidden")[person\\@example.com]\n#include "images/caption.typ"\n';
  const first = store.saveVersion(id, source);
  const firstQuery = { id, revisionId: first.revisionId, textCheck: "1" };
  const firstExport = await request("/versions/pdf", firstQuery);
  assert.equal(firstExport.status, 200);
  const plain = firstExport.json();
  assert.match(plain.textCheck.text, /Original caption/);
  assert.match(plain.textCheck.text, /person@example\.com/);
  const redactedExport = await request("/versions/pdf", { ...firstQuery, redact: "1" });
  assert.equal(redactedExport.status, 200);
  const redacted = redactedExport.json();
  assert.equal(redacted.textCheck.redacted, true);
  assert.doesNotMatch(redacted.textCheck.text, /person@example\.com/);
  assert.notEqual(redacted.pdfBase64, plain.pdfBase64);

  fs.writeFileSync(caption, "Updated caption\n");
  const second = store.saveVersion(id, source + "\nUpdated resume.\n");
  const history = await request("/versions/revisions", { id });
  assert.equal(history.status, 200);
  assert.deepEqual(history.json().revisions.map((entry) => entry.revisionId), [second.revisionId, first.revisionId]);
  const submitted = await request("/applications/save", {}, {
    application: { company: "Example", roleTitle: "Engineer", versionId: id, revisionId: second.revisionId },
    markAppliedNow: true,
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.json().application.revisionId, second.revisionId);

  fs.unlinkSync(caption);
  store.deleteVersion(id);
  const reopened = mount(createReversumeServices(PACKAGE_ROOT));
  const retrieved = await reopened("/versions/pdf", firstQuery);
  assert.equal(retrieved.status, 200);
  assert.deepEqual(retrieved.json(), plain);
  const retrievedRedacted = await reopened("/versions/pdf", { ...firstQuery, redact: "1" });
  assert.equal(retrievedRedacted.status, 200);
  assert.deepEqual(retrievedRedacted.json(), redacted);
  const fromSubmission = await reopened("/versions/pdf", { id, revisionId: second.revisionId, textCheck: "1" });
  assert.equal(fromSubmission.status, 200);
  assert.match(fromSubmission.json().textCheck.text, /Updated caption/);
  assert.doesNotMatch(fromSubmission.json().textCheck.text, /Original caption/);
});

test("Real @deepseek-ai/cordis v4 Context mounts lib/index.js cleanly without Proxy get-without-inject errors", async (t) => {
  const cordisPath = process.env.DSH_CORDIS_PATH;
  if (!cordisPath || !fs.existsSync(cordisPath)) {
    t.skip("DSH_CORDIS_PATH not set; skipping local Cordis v4 host integration test");
    return;
  }
  const { Context } = await import(pathToFileURL(cordisPath).href);
  const pluginModule = await import("../lib/index.js");

  const root = new Context();
  const registeredRoutes = [];
  const registeredTools = [];
  const registeredSkills = [];
  const registeredPresets = [];

  root.provide("webServer");
  root.webServer = {
    register(route) {
      registeredRoutes.push(route.path);
      return () => {};
    },
  };
  const registeredToolDefs = [];
  root.provide("tools");
  root.tools = {
    register(def) {
      registeredTools.push(def.name);
      registeredToolDefs.push(def);
      return () => {};
    },
  };
  root.provide("skills");
  root.skills = {
    registerProvider(factory) {
      registeredSkills.push(factory());
      return () => {};
    },
  };
  root.provide("agentPresets");
  root.agentPresets = {
    async register(def) {
      registeredPresets.push(def.id);
      return async () => {};
    },
  };

  const fiber = root.plugin(pluginModule.default);
  await new Promise((r) => setTimeout(r, 80));

  assert.equal(registeredRoutes.length, 16, "Should register all 16 HTTP routes on Cordis webServer");
  assert.equal(registeredTools.length, 6, "Should register all 6 tools on Cordis tools");
  assert.equal(registeredSkills.length, 1, "Should register bundled skill provider on Cordis skills");
  assert.deepEqual(
    registeredPresets,
    ["reversume-advisor", "reversume-grill", "reversume-editor"],
    "Should register all 3 specialist presets on Cordis agentPresets",
  );

  // Also verify invoking a tool WITHOUT explicit cwd inside the Cordis fiber doesn't throw on un-injected workingDirectory
  const tmpDshHome = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-cordis-dshhome-"));
  const prevDshHome = process.env.DSH_HOME;
  process.env.DSH_HOME = tmpDshHome;
  try {
    const queryTool = registeredToolDefs.find((d) => d.name === "reversume_xplib_query");
    assert.ok(queryTool);
    const out = await queryTool.execute({}, {});
    assert.equal(out.ok, true);
  } finally {
    if (prevDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevDshHome;
    fs.rmSync(tmpDshHome, { recursive: true, force: true });
    fiber.dispose();
  }
});

