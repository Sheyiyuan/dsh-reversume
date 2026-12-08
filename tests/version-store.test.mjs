import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createReversumeServices } from "../lib/index.js";

function createWorkspace(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "reversume-versions-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

test("a legacy version stays recoverable after draft writes, publish, and deletion", (t) => {
  const cwd = createWorkspace(t);
  const versions = path.join(cwd, ".reversume", "versions");
  const legacyPath = path.join(versions, "v0.1-starter.typ");
  fs.mkdirSync(versions, { recursive: true });
  fs.writeFileSync(legacyPath, "= Legacy source\n");
  let store = createReversumeServices().resolveWorkspace(cwd);
  const original = store.readVersion("v0.1-starter");
  assert.match(original.meta.revisionId, /^legacy-/);

  const firstBackup = store.saveDraft(original.meta.id, original.meta.revisionId, "= Draft A\n", null);
  assert.equal(fs.readFileSync(legacyPath, "utf8"), original.typstCode);
  store = createReversumeServices().resolveWorkspace(cwd);
  assert.deepEqual(store.getDraft(original.meta.id), firstBackup);
  const secondBackup = store.saveDraft(original.meta.id, original.meta.revisionId, "= Draft B\n", firstBackup.token);
  assert.equal(secondBackup.previousToken, firstBackup.token);
  assert.throws(() => store.discardDraft(original.meta.id, firstBackup.token), /草稿已在其他位置更新/);
  assert.throws(() => store.saveVersion(original.meta.id, firstBackup.typstCode, undefined, {
    sourceRevisionId: original.meta.revisionId,
    expectedDraftToken: firstBackup.token,
  }), /草稿已在其他位置更新/);

  const published = store.saveVersion(original.meta.id, secondBackup.typstCode, undefined, {
    sourceRevisionId: original.meta.revisionId,
    expectedDraftToken: secondBackup.token,
  });
  assert.notEqual(published.revisionId, original.meta.revisionId);
  assert.equal(store.getDraft(original.meta.id), undefined);
  const afterPublish = store.saveDraft(original.meta.id, published.revisionId, "= Draft C\n", null);
  assert.equal(afterPublish.previousToken, undefined);
  assert.equal(store.discardDraft(original.meta.id, afterPublish.token), true);
  assert.equal(store.readVersion(original.meta.id, original.meta.revisionId).typstCode, original.typstCode);
  assert.equal(fs.readFileSync(legacyPath, "utf8"), secondBackup.typstCode);
  assert.throws(() => store.saveVersion(original.meta.id, "Stale", undefined, {
    sourceRevisionId: original.meta.revisionId,
  }), /当前版本已有更新/);

  const renamed = store.saveVersion(original.meta.id, secondBackup.typstCode, { name: "Renamed" });
  assert.equal(renamed.revisionId, published.revisionId);
  assert.equal(store.deleteVersion(original.meta.id), true);
  assert.equal(store.readVersion(original.meta.id), undefined);
  assert.equal(store.readVersion(original.meta.id, published.revisionId).typstCode, secondBackup.typstCode);
});

test("initialization keeps examples read-only, leaves a blank editable version, and preserves resumed onboarding edits", (t) => {
  const cwd = createWorkspace(t);
  const store = createReversumeServices().resolveWorkspace(cwd);
  store.saveProfile({ name: "真名" });
  const state = store.ensureInitialized();
  const editable = store.readVersion(state.activeVersionId);
  const example = store.readVersion("reversume-example");
  assert.match(editable.typstCode, /真名/);
  assert.doesNotMatch(editable.typstCode, /星海互联科技有限公司/);
  assert.equal(example.meta.readOnly, true);
  assert.doesNotMatch(example.typstCode, /真名/);
  assert.throws(() => store.saveVersion(example.meta.id, "Test"), /只读/);
  assert.throws(() => store.saveDraft(example.meta.id, example.meta.revisionId, "Test"), /只读/);
  assert.throws(() => store.deleteVersion(example.meta.id), /只读/);

  const source = "= My resume\n";
  const saved = store.saveVersion(editable.meta.id, source);
  store.ensureInitialized({ jdId: "first-jd" });
  assert.equal(store.readVersion(editable.meta.id).typstCode, source);
  assert.equal(store.readVersion(editable.meta.id).meta.revisionId, saved.revisionId);
  assert.equal(store.readVersion(editable.meta.id).meta.jdId, "first-jd");

  const fork = store.saveVersion("example-copy", example.typstCode, { parentId: example.meta.id });
  assert.equal(fork.readOnly, undefined);
  assert.equal(store.readVersion(fork.id, fork.revisionId).typstCode, example.typstCode);
});

test("private draft baselines cannot bind an application and publish as a separate revision", (t) => {
  const cwd = createWorkspace(t);
  const store = createReversumeServices().resolveWorkspace(cwd);
  const source = store.loadBlankTypst();
  const baseline = store.saveVersion("ai-draft", source, { draftOnly: true });
  const application = { company: "Company", roleTitle: "Role", versionId: baseline.id };
  const renamed = store.saveVersion(baseline.id, source, { name: "New name" });
  assert.equal(renamed.revisionId, baseline.revisionId);
  assert.equal(renamed.draftOnly, true);
  assert.throws(() => store.saveApplication({ ...application, revisionId: renamed.revisionId }), /找不到可用于投递/);
  assert.throws(() => store.saveApplication({ ...application, status: "applied" }), /找不到可用于投递/);

  const draft = store.saveDraft(baseline.id, baseline.revisionId, source, null);
  const published = store.saveVersion(baseline.id, source, undefined, {
    sourceRevisionId: baseline.revisionId,
    expectedDraftToken: draft.token,
  });
  assert.equal(published.draftOnly, undefined);
  assert.notEqual(published.revisionId, baseline.revisionId);
  assert.equal(store.readVersion(baseline.id, baseline.revisionId).meta.draftOnly, true);
  assert.equal(store.saveApplication({ ...application, status: "applied" }).revisionId, published.revisionId);
});

test("application history keeps the exact originally submitted revision", (t) => {
  const cwd = createWorkspace(t);
  const store = createReversumeServices().resolveWorkspace(cwd);
  const first = store.saveVersion("resume", "= First\n", { versionTag: "v0.2" });
  const planned = store.saveApplication({ company: "Company", roleTitle: "Role", versionId: first.id });
  assert.equal(planned.revisionId, undefined);
  const submitted = store.advanceApplication({ id: planned.id, status: "applied" });
  assert.equal(submitted.revisionId, first.revisionId);

  const next = store.saveVersion(first.id, "= Revised\n");
  assert.notEqual(next.revisionId, submitted.revisionId);
  assert.equal(store.advanceApplication({ id: planned.id, status: "interviewing" }).revisionId, first.revisionId);
  assert.throws(() => store.saveApplication({
    id: planned.id,
    company: "Company",
    roleTitle: "Role",
    versionId: next.id,
    revisionId: next.revisionId,
  }), /已固定到原简历修订/);
  assert.equal(store.readVersion(submitted.versionId, submitted.revisionId).typstCode, "= First\n");

  const closedWithoutApplying = store.saveApplication({ company: "Other", roleTitle: "Role", versionId: first.id });
  const closed = store.advanceApplication({ id: closedWithoutApplying.id, status: "rejected" });
  assert.equal(closed.revisionId, undefined);
  assert.equal(closed.appliedAt, undefined);
  const reopened = store.advanceApplication({ id: closed.id, status: "applied" });
  assert.equal(reopened.revisionId, next.revisionId);

  const appsPath = path.join(cwd, ".reversume", "applications.jsonl");
  const legacy = { id: "legacy", company: "Old", roleTitle: "Role", status: "applied", versionId: first.id };
  fs.appendFileSync(appsPath, JSON.stringify(legacy) + "\n");
  assert.equal(store.advanceApplication({ id: legacy.id, status: "interviewing" }).revisionId, undefined);
});

test("directly recorded interviews keep their submitted revision after closing and editing the timeline", (t) => {
  const cwd = createWorkspace(t);
  let store = createReversumeServices().resolveWorkspace(cwd);
  const original = store.saveVersion("resume", "= Submitted\n");
  const application = store.saveApplication({
    company: "Company",
    roleTitle: "Role",
    status: "interviewing",
    versionId: original.id,
    revisionId: original.revisionId,
  });
  const updated = store.saveVersion(original.id, "= New draft\n");
  const closed = store.advanceApplication({ id: application.id, status: "rejected" });
  assert.equal(closed.appliedAt, undefined);
  assert.equal(closed.submitted, true);
  assert.deepEqual(closed.timeline.map((event) => event.status), ["rejected"]);

  store.saveApplication({ ...closed, status: "planned", timeline: [] });
  store = createReversumeServices().resolveWorkspace(cwd);
  assert.throws(() => store.saveApplication({
    id: application.id,
    company: application.company,
    roleTitle: application.roleTitle,
    revisionId: updated.revisionId,
  }), /已固定到原简历修订/);
  assert.throws(() => store.advanceApplication({
    id: application.id,
    status: "viewed",
    revisionId: updated.revisionId,
  }), /已固定到原简历修订/);
  assert.equal(store.getApplication(application.id).revisionId, original.revisionId);
});

test("failed head update preserves the committed source and leaves the draft publishable", (t) => {
  const cwd = createWorkspace(t);
  const store = createReversumeServices().resolveWorkspace(cwd);
  const original = store.saveVersion("resume", "= Published\n");
  const draft = store.saveDraft(original.id, original.revisionId, "= Edited\n", null);
  const headPath = path.join(cwd, ".reversume", "versions", "resume.meta.json");
  const renameSync = fs.renameSync;
  const mockRename = t.mock.method(fs, "renameSync", (from, to) => {
    if (to === headPath) throw new Error("Simulated head write failure");
    return renameSync(from, to);
  });
  const options = { sourceRevisionId: original.revisionId, expectedDraftToken: draft.token };
  try {
    assert.throws(() => store.saveVersion(original.id, draft.typstCode, undefined, options), /Simulated head write failure/);
    assert.equal(store.readVersion(original.id).typstCode, "= Published\n");
    assert.deepEqual(store.getDraft(original.id), draft);
    assert.equal(fs.readFileSync(path.join(path.dirname(headPath), "resume.typ"), "utf8"), "= Published\n");
  } finally {
    mockRename.mock.restore();
  }
  const published = store.saveVersion(original.id, draft.typstCode, undefined, options);
  assert.equal(store.readVersion(original.id, published.revisionId).typstCode, "= Edited\n");
  assert.equal(store.getDraft(original.id), undefined);
});

test("a failed first head write leaves no version or archived revision and can be retried", (t) => {
  const cwd = createWorkspace(t);
  const store = createReversumeServices().resolveWorkspace(cwd);
  const headPath = path.join(cwd, ".reversume", "versions", "resume.meta.json");
  const revisionsDir = path.join(cwd, ".reversume", "revisions", "resume.revisions");
  const renameSync = fs.renameSync;
  const mockRename = t.mock.method(fs, "renameSync", (from, to) => {
    if (to === headPath) throw new Error("Simulated first head write failure");
    return renameSync(from, to);
  });
  try {
    assert.throws(() => store.saveVersion("resume", "= First\n"), /Simulated first head write failure/);
    assert.equal(store.readVersion("resume"), undefined);
    assert.deepEqual(store.listVersions(), []);
    assert.deepEqual(fs.readdirSync(revisionsDir), []);
    assert.deepEqual(fs.readdirSync(path.dirname(headPath)), []);
  } finally {
    mockRename.mock.restore();
  }

  const saved = store.saveVersion("resume", "= Retry\n");
  assert.match(saved.revisionId, /^rev-/);
  assert.equal(store.readVersion(saved.id, saved.revisionId).typstCode, "= Retry\n");
});

test("same-name imports produce separate read-only snapshots", async (t) => {
  const cwd = createWorkspace(t);
  const services = createReversumeServices();
  const store = services.resolveWorkspace(cwd);
  const snapshot = async (rawText) => {
    const source = { fileName: "resume.md", rawText };
    const { previewToken } = await services.importer.importIntoStore(store, source);
    return services.importer.importIntoStore(store, { ...source, mode: "snapshot", previewToken });
  };
  const first = await snapshot("# Candidate One\n\n## 项目经历\n\n### 项目一\n- 负责开发");
  const second = await snapshot("# Candidate Two\n\n## 项目经历\n\n### 项目二\n- 负责测试");
  assert.notEqual(first.snapshotVersion.id, second.snapshotVersion.id);
  assert.equal(store.readVersion(first.snapshotVersion.id).meta.readOnly, true);
  assert.equal(store.readVersion(second.snapshotVersion.id).meta.readOnly, true);
  assert.equal(store.deleteVersion(first.snapshotVersion.id), true);
  assert.ok(store.readVersion(first.snapshotVersion.id, first.snapshotVersion.revisionId));
});
