import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createReversumeServices, registerReversumeRoutes, PACKAGE_ROOT } from "../lib/index.js";

const template = fs.readFileSync(path.join(PACKAGE_ROOT, "assets/typst/starter-cn.typ"), "utf8");
const pdfPath = "/dsh-reversume/api/versions/pdf";

function setup(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-pdf-test-"));
  const services = createReversumeServices(PACKAGE_ROOT);
  const store = services.resolveWorkspace(cwd);
  const routes = new Map();
  const dispose = registerReversumeRoutes({
    webServer: {
      register({ path, handler }) {
        routes.set(path, handler);
        return () => routes.delete(path);
      },
    },
  }, services);
  t.after(() => {
    dispose();
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  async function checkedPdf(meta, redact = true) {
    let status;
    let payload;
    const params = new URLSearchParams({ cwd, id: meta.id, revisionId: meta.revisionId, textCheck: "1", redact: redact ? "1" : "0" });
    await routes.get(pdfPath)({ method: "GET", url: `${pdfPath}?${params}`, headers: { host: "localhost" } }, {
      writeHead(code) { status = code; },
      end(body) { payload = JSON.parse(body); },
    });
    assert.equal(status, 200, JSON.stringify(payload));
    return payload;
  }

  return { services, store, checkedPdf };
}

test("masked PDF checking reports unmarked email text and hidden phone links", async (t) => {
  const { store, checkedPdf } = setup(t);
  const source = `${template}\n沟通邮箱：review\\@example.com\n#link("tel:+1-415-555-0136")[电话预约]\n`;
  const revision = store.saveVersion("contact-review", source);

  const masked = await checkedPdf(revision);
  assert.match(masked.fileName, /-遮盖模式\.pdf$/);
  assert.equal(masked.textCheck.redacted, true);
  assert.ok(masked.textCheck.redactionCheckVersion > 0);
  assert.match(masked.textCheck.text, /review@example\.com/);
  assert.match(masked.textCheck.text, /candidate@example\.com/);
  assert.doesNotMatch(masked.textCheck.text, /lilingxing1231@example\.com|415-555-0136/);
  assert.ok(masked.textCheck.warnings.some((warning) => warning.includes("仍含邮箱")));
  assert.ok(masked.textCheck.warnings.some((warning) => warning.includes("仍含电话号码")));
  assert.deepEqual(await checkedPdf(revision), masked);

  const original = await checkedPdf(revision, false);
  assert.equal(original.fileName, "contact-review.pdf");
  assert.match(original.textCheck.text, /lilingxing1231@example\.com/);
  assert.equal(original.textCheck.redacted, false);
  assert.equal(original.textCheck.warnings.some((warning) => warning.includes("仍含")), false);
});

test("masked PDF checking accepts a literal contact replacement while suppressing the marked original", async (t) => {
  const { store, checkedPdf } = setup(t);
  const revision = store.saveVersion("masked-example", template);
  const masked = await checkedPdf(revision);
  assert.match(masked.textCheck.text, /candidate@example\.com/);
  assert.doesNotMatch(masked.textCheck.text, /lilingxing1231@example\.com|138-0000-0000/);
  assert.deepEqual(masked.textCheck.warnings, []);
});

test("legacy masked archives are rechecked for original contacts without changing PDF bytes", async (t) => {
  const { services, store, checkedPdf } = setup(t);
  const meta = store.saveVersion("legacy-contact", template);
  const compiled = await services.typstEngine.compile(template, { includePdf: true });
  assert.equal(compiled.ok, true);
  const pdfBase64 = Buffer.from(compiled.pdfBytes).toString("base64");
  const legacy = {
    pdfBase64,
    textCheck: { text: "legacy result", warnings: [], redacted: true },
  };
  store.archiveRevisionPdf({ meta, typstCode: template }, true, legacy);

  const checked = await checkedPdf(meta);
  assert.equal(checked.pdfBase64, pdfBase64);
  assert.match(checked.textCheck.text, /lilingxing1231@example\.com/);
  assert.ok(checked.textCheck.warnings.some((warning) => warning.includes("仍含邮箱")));
  assert.ok(checked.textCheck.warnings.some((warning) => warning.includes("仍含电话号码")));
  assert.deepEqual(store.readRevisionPdf(meta.id, meta.revisionId, true), legacy);
});
