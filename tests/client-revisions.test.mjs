import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import * as esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const build = await esbuild.build({
  stdin: {
    contents: `
      export { applicationRevisionOptions } from "./src/client/components/ApplicationKanbanPane.tsx";
      export { canOpenSavedCopy } from "./src/client/use-version-draft.ts";
    `,
    resolveDir: root,
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const bundleUrl = `data:text/javascript;base64,${Buffer.from(build.outputFiles[0].text).toString("base64")}`;
const { applicationRevisionOptions, canOpenSavedCopy } = await import(bundleUrl);

const head = {
  id: "resume",
  name: "Target role",
  versionTag: "v0.2",
  revisionId: "rev-current",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
};

test("an earlier submitted revision remains a separate choice after the version advances", () => {
  const sent = { ...head, revisionId: "rev-sent", versionTag: "v0.1", updatedAt: head.createdAt };
  const privateBase = { ...head, revisionId: "rev-private", draftOnly: true };
  const choices = applicationRevisionOptions(head, [
    { ...head, name: "Archived metadata" },
    privateBase,
    sent,
    { ...sent, id: "another-version" },
  ]);
  assert.deepEqual(choices, [head, sent]);
  assert.deepEqual(applicationRevisionOptions(privateBase, [sent]), []);
});

test("Save As can open the copy after preserving the unchanged original draft", async () => {
  const original = { id: head.id, meta: head, savedCode: "= Saved", code: "= Original draft" };
  const draft = {
    versionId: original.id,
    sourceRevisionId: head.revisionId,
    typstCode: original.code,
    token: "draft-token",
    updatedAt: head.updatedAt,
  };
  const savedDrafts = new Map();
  const ready = await canOpenSavedCopy(original, () => original, async (doc) => {
    savedDrafts.set(doc.id, draft);
    return draft;
  });
  assert.equal(ready, true);
  assert.equal(savedDrafts.get(original.id).typstCode, "= Original draft");
  assert.equal(original.savedCode, "= Saved");
});

test("Save As keeps the original editor open if typing continues while the backup is pending", async () => {
  const original = { id: head.id, meta: head, savedCode: "= Saved", code: "= Original draft" };
  let active = original;
  let finishBackup;
  const backupPending = new Promise((resolve) => {
    finishBackup = resolve;
  });
  const ready = canOpenSavedCopy(original, () => active, (doc) => {
    assert.equal(doc.code, "= Original draft");
    return backupPending;
  });
  active = { ...active, code: "= Original draft plus new typing" };
  finishBackup({ typstCode: original.code });
  assert.equal(await ready, false);
  assert.equal(active.code, "= Original draft plus new typing");
  assert.equal(await canOpenSavedCopy(original, () => active, () => assert.fail("stale copy must not write a backup")), false);
});
