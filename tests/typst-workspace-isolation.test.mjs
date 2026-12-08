import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractText } from "unpdf";
import { createReversumeServices } from "../lib/index.js";

const source = [
  '#import "../assets/style.typ": *',
  '#include "images/caption.typ"',
  '#include "image/legacy-caption.typ"',
  '#include "assets/details/caption.typ"',
  '#include "assets/footer.typ"',
].join("\n");

function workspaceFixtures(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-typst-workspaces-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const empty = path.join(base, "empty");
  fs.mkdirSync(empty);
  const workspaces = { empty };
  for (const label of ["Alpha", "Beta"]) {
    const root = path.join(base, label);
    workspaces[label] = root;
    for (const [assetPath, text] of [
      ["images/caption.typ", `${label} Main`],
      ["image/legacy-caption.typ", `${label} Legacy`],
      ["assets/details/caption.typ", `${label} Details`],
      ["assets/footer.typ", `${label} Footer`],
    ]) {
      const destination = path.join(root, assetPath);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, text);
    }
  }
  return workspaces;
}

async function assertWorkspaceText(engine, workspaceDir, label) {
  const report = await engine.compile(source, { workspaceDir });
  assert.equal(report.ok, true, JSON.stringify(report.diagnostics));
  const { text } = await extractText(report.pdfBytes, { mergePages: true });
  for (const part of ["Main", "Legacy", "Details", "Footer"]) {
    assert.match(text, new RegExp(`${label} ${part}`));
  }
  assert.doesNotMatch(text, label === "Alpha" ? /Beta/ : /Alpha/);
}

test("native Typst preview and export resolve attachments from the current workspace", async (t) => {
  const { Alpha, Beta, empty } = workspaceFixtures(t);
  const { typstEngine } = createReversumeServices();
  await assertWorkspaceText(typstEngine, Alpha, "Alpha");
  await assertWorkspaceText(typstEngine, Beta, "Beta");

  for (const workspaceDir of [empty, undefined]) {
    const report = await typstEngine.compile('#include "images/caption.typ"', { workspaceDir });
    assert.equal(report.ok, false);
    assert.match(report.diagnostics[0].message, /not found/i);
  }

  fs.writeFileSync(path.join(Alpha, "images", "caption.typ"), "Alpha Changed");
  const preview = await typstEngine.compile(source, { workspaceDir: Alpha, includePdf: false });
  assert.equal(preview.ok, true, JSON.stringify(preview.diagnostics));
  assert.match(preview.svgs.join(""), /Alpha Changed/);
  assert.doesNotMatch(preview.svgs.join(""), /Alpha Main|Beta/);
});

test("Typst CLI fallback keeps concurrent workspace attachments separate", async (t) => {
  const localTypst = path.join(os.homedir(), ".local", "bin", "typst");
  const typst = process.env.TYPST_BIN || (fs.existsSync(localTypst) ? localTypst : "typst");
  try {
    execFileSync(typst, ["--version"], { stdio: "ignore" });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    t.skip("Typst CLI is unavailable");
    return;
  }

  const { Alpha, Beta, empty } = workspaceFixtures(t);
  const { typstEngine } = createReversumeServices();
  t.mock.method(typstEngine, "getCompiler", () => { throw new Error("Force CLI fallback"); });

  await Promise.all([
    assertWorkspaceText(typstEngine, Alpha, "Alpha"),
    assertWorkspaceText(typstEngine, Beta, "Beta"),
  ]);
  const report = await typstEngine.compile('#include "images/caption.typ"', { workspaceDir: empty });
  assert.equal(report.ok, false);
  assert.match(report.diagnostics[0].message, /not found/i);
});
