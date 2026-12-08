import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = resolve(__dirname, '..');
const DSH_MODULES_ROOT = process.env.DSH_MODULES_ROOT || '';
const TYPST_BIN = process.env.TYPST_BIN || 'typst';

/**
 * Bundle our owned TypeScript modules (`skills.ts`, `tools.ts`, `preset.ts`) into a
 * temporary ESM directory so `node --test` works both before and after `pnpm run build`.
 */
async function loadOwnedModules() {
  const outDir = mkdtempSync(join(tmpdir(), 'reversume-owned-build-'));
  await esbuild.build({
    entryPoints: [
      join(PACKAGE_ROOT, 'src/host/skills.ts'),
      join(PACKAGE_ROOT, 'src/host/tools.ts'),
      join(PACKAGE_ROOT, 'src/host/preset.ts'),
      join(PACKAGE_ROOT, 'src/shared/placeholders.ts'),
      join(PACKAGE_ROOT, 'src/client/dsh-bridge.tsx'),
    ],
    outbase: join(PACKAGE_ROOT, 'src'),
    outdir: outDir,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    alias: {
      react: join(PACKAGE_ROOT, 'node_modules/react/index.js'),
      'react/jsx-runtime': join(PACKAGE_ROOT, 'node_modules/react/jsx-runtime.js'),
    },
  });

  const skillsMod = await import(pathToFileURL(join(outDir, 'host/skills.js')).href);
  const toolsMod = await import(pathToFileURL(join(outDir, 'host/tools.js')).href);
  const presetMod = await import(pathToFileURL(join(outDir, 'host/preset.js')).href);
  const placeholdersMod = await import(pathToFileURL(join(outDir, 'shared/placeholders.js')).href);
  const bridgeMod = await import(pathToFileURL(join(outDir, 'client/dsh-bridge.js')).href);

  return {
    outDir,
    skillsMod,
    toolsMod,
    presetMod,
    placeholdersMod,
    bridgeMod,
  };
}

/**
 * Optionally load `typst-host`'s real `WorkspaceStore`, `TypstEngine`, and `DocumentImporter`
 * when present on disk; otherwise build a real Typst CLI + JSONL store harness against
 * `assets/typst/style.typ` and `fontawesome.typ` so tests are 100% real-compiler backed.
 */
async function createTestHostServices(workspaceDir) {
  const storeTs = join(PACKAGE_ROOT, 'src/host/store.ts');
  const engineTs = join(PACKAGE_ROOT, 'src/host/typst-engine.ts');
  const importerTs = join(PACKAGE_ROOT, 'src/host/importer.ts');

  if (existsSync(storeTs) && existsSync(engineTs) && existsSync(importerTs)) {
    const hostOutDir = mkdtempSync(join(tmpdir(), 'reversume-host-peer-'));
    try {
      symlinkSync(join(PACKAGE_ROOT, 'node_modules'), join(hostOutDir, 'node_modules'), 'junction');
      await esbuild.build({
        entryPoints: [storeTs, engineTs, importerTs],
        outdir: hostOutDir,
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node22',
        packages: 'external',
      });
      const storeMod = await import(pathToFileURL(join(hostOutDir, 'store.js')).href);
      const engineMod = await import(pathToFileURL(join(hostOutDir, 'typst-engine.js')).href);
      const importerMod = await import(pathToFileURL(join(hostOutDir, 'importer.js')).href);

      if (storeMod.WorkspaceStore && engineMod.TypstEngine && importerMod.DocumentImporter) {
        const typstEngine = new engineMod.TypstEngine(PACKAGE_ROOT);
        const importer = new importerMod.DocumentImporter();
        const stores = new Map();
        return {
          cleanup: () => rmSync(hostOutDir, { recursive: true, force: true }),
          services: {
            packageRoot: PACKAGE_ROOT,
            resolveWorkspace(cwd = workspaceDir) {
              const key = resolve(cwd);
              if (!stores.has(key)) {
                stores.set(key, new storeMod.WorkspaceStore(key, PACKAGE_ROOT));
              }
              return stores.get(key);
            },
            typstEngine,
            importer,
            extractJDKeywords: (content) => importer.extractKeywordsFromJD(content),
          },
        };
      }
    } catch {
      rmSync(hostOutDir, { recursive: true, force: true });
    }
  }

  // Fallback real-filesystem JSONL store + real Typst CLI compiler engine
  const stores = new Map();
  function makeDiskStore(cwd) {
    const rootDir = join(cwd, '.reversume');
    const versionsDir = join(rootDir, 'versions');
    const jdsDir = join(rootDir, 'jds');
    const profilePath = join(rootDir, 'profile.json');
    const xpPath = join(rootDir, 'xp-lib.jsonl');

    const defaultProfile = {
      name: '',
      nameAlt: 'Candidate',
      school: '',
      major: '',
      degree: '',
      graduationYear: '',
      phone: '',
      email: '',
      politicalStatus: '',
      hometown: '',
      github: '',
      website: '',
      targetRoles: [],
      updatedAt: new Date(0).toISOString(),
    };

    const ensureDirs = () => {
      mkdirSync(versionsDir, { recursive: true });
      mkdirSync(jdsDir, { recursive: true });
      if (!existsSync(profilePath)) {
        writeFileSync(profilePath, JSON.stringify(defaultProfile, null, 2));
      }
      if (!existsSync(xpPath)) {
        writeFileSync(xpPath, '');
      }
    };

    const readXpRecords = () => {
      if (!existsSync(xpPath)) return [];
      return readFileSync(xpPath, 'utf8')
        .split(/\r?\n/u)
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l));
    };

    const writeXpRecords = (records) => {
      ensureDirs();
      writeFileSync(xpPath, records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));
    };

    const splitXp = (records) => ({
      experiences: records.filter((r) => r.kind === 'experience'),
      bullets: records.filter((r) => r.kind === 'bullet'),
    });

    const jdsMap = new Map();
    const versionsIndex = new Map();
    const appsPath = join(rootDir, 'applications.jsonl');

    const readApps = () => {
      if (!existsSync(appsPath)) return [];
      const map = new Map();
      for (const line of readFileSync(appsPath, 'utf8').split(/\r?\n/u)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed = JSON.parse(trimmed);
        map.set(parsed.id, parsed);
      }
      return [...map.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    };

    const writeApps = (apps) => {
      ensureDirs();
      const sorted = [...apps].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      writeFileSync(
        appsPath,
        sorted.map((a) => JSON.stringify(a)).join('\n') + (sorted.length ? '\n' : ''),
      );
      return sorted;
    };

    return {
      workspaceDir: cwd,
      rootDir,
      isInitialized: () => existsSync(rootDir),
      ensureInitialized() {
        ensureDirs();
        return this.getState();
      },
      readProfile() {
        if (!existsSync(profilePath)) return { ...defaultProfile };
        return { ...defaultProfile, ...JSON.parse(readFileSync(profilePath, 'utf8')) };
      },
      saveProfile(patch) {
        ensureDirs();
        const next = { ...this.readProfile(), ...patch, updatedAt: new Date().toISOString() };
        writeFileSync(profilePath, JSON.stringify(next, null, 2));
        return next;
      },
      readXpRecords,
      queryXpLib(filter = {}) {
        const { experiences, bullets } = splitXp(readXpRecords());
        let exps = experiences;
        let buls = bullets;
        if (filter.section) {
          exps = exps.filter((e) => e.section === filter.section);
          const allowedExpIds = new Set(exps.map((e) => e.id));
          buls = buls.filter((b) => allowedExpIds.has(b.expId));
        }
        if (filter.expId) {
          exps = exps.filter((e) => e.id === filter.expId);
          buls = buls.filter((b) => b.expId === filter.expId);
        }
        if (filter.tag) {
          const t = filter.tag.toLowerCase();
          buls = buls.filter((b) => (b.tags ?? []).some((x) => x.toLowerCase().includes(t)));
        }
        if (filter.keyword) {
          const kw = filter.keyword.toLowerCase();
          buls = buls.filter((b) => JSON.stringify(b).toLowerCase().includes(kw));
          exps = exps.filter(
            (e) =>
              JSON.stringify(e).toLowerCase().includes(kw) ||
              buls.some((b) => b.expId === e.id),
          );
        }
        if (filter.verifiedOnly) {
          buls = buls.filter((b) => b.verified === true);
        }
        return {
          profile: this.readProfile(),
          experiences: exps,
          bullets: buls,
        };
      },
      upsertXpRecords(incoming) {
        const existing = readXpRecords();
        const map = new Map(existing.map((r) => [`${r.kind}:${r.id}`, r]));
        for (const item of incoming) {
          map.set(`${item.kind}:${item.id}`, item);
        }
        const merged = [...map.values()];
        writeXpRecords(merged);
        return splitXp(merged);
      },
      replaceXpRecords(incoming) {
        writeXpRecords(incoming);
        return splitXp(incoming);
      },
      deleteXpRecords(ids, cascade = true) {
        const delSet = new Set(ids);
        const existing = readXpRecords();
        const kept = existing.filter((r) => {
          if (delSet.has(r.id)) return false;
          if (cascade && r.kind === 'bullet' && delSet.has(r.expId)) return false;
          return true;
        });
        writeXpRecords(kept);
        return {
          deletedIds: ids,
          ...splitXp(kept),
        };
      },
      listJDs: () => [...jdsMap.values()],
      getJD: (id) => jdsMap.get(id),
      saveJD(input) {
        ensureDirs();
        const id = input.id || `jd-${jdsMap.size + 1}`;
        const now = new Date().toISOString();
        const record = {
          id,
          title: input.title,
          company: input.company ?? '',
          pool: input.pool ?? 'practice',
          content: input.content,
          keywords: input.keywords ?? [],
          ...(input.notes ? { notes: input.notes } : {}),
          createdAt: jdsMap.get(id)?.createdAt ?? now,
          updatedAt: now,
        };
        jdsMap.set(id, record);
        writeFileSync(join(jdsDir, `${id}.json`), JSON.stringify(record, null, 2));
        return record;
      },
      deleteJD(id) {
        return jdsMap.delete(id);
      },
      listVersions() {
        return [...versionsIndex.values()];
      },
      readVersion(id) {
        const typPath = join(versionsDir, `${id}.typ`);
        const metaPath = join(versionsDir, `${id}.meta.json`);
        if (!existsSync(typPath) || !existsSync(metaPath)) return undefined;
        return {
          typstCode: readFileSync(typPath, 'utf8'),
          meta: JSON.parse(readFileSync(metaPath, 'utf8')),
        };
      },
      saveVersion(id, typstCode, metaPatch = {}) {
        ensureDirs();
        const now = new Date().toISOString();
        const prev = this.readVersion(id)?.meta;
        const meta = {
          id,
          name: metaPatch.name ?? prev?.name ?? id,
          versionTag: metaPatch.versionTag ?? prev?.versionTag ?? 'v0.1',
          ...(metaPatch.jdId ?? prev?.jdId ? { jdId: metaPatch.jdId ?? prev?.jdId } : {}),
          ...(metaPatch.parentId ?? prev?.parentId ? { parentId: metaPatch.parentId ?? prev?.parentId } : {}),
          ...(metaPatch.notes ?? prev?.notes ? { notes: metaPatch.notes ?? prev?.notes } : {}),
          ...(metaPatch.lastCompile ? { lastCompile: metaPatch.lastCompile } : {}),
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
        };
        writeFileSync(join(versionsDir, `${id}.typ`), typstCode, 'utf8');
        writeFileSync(join(versionsDir, `${id}.meta.json`), JSON.stringify(meta, null, 2), 'utf8');
        versionsIndex.set(id, meta);
        return meta;
      },
      deleteVersion(id) {
        return versionsIndex.delete(id);
      },
      listApplications() {
        return readApps();
      },
      getApplication(id) {
        return readApps().find((a) => a.id === id);
      },
      saveApplication(input, opts = {}) {
        ensureDirs();
        const now = new Date().toISOString();
        const existingList = readApps();
        const id = input.id || `app-${existingList.length + 1}`;
        const existing = existingList.find((a) => a.id === id);
        const nextStatus =
          opts.markAppliedNow && (!input.status || input.status === 'planned')
            ? 'applied'
            : (input.status ?? existing?.status ?? 'planned');
        const timeline = Array.isArray(input.timeline)
          ? [...input.timeline]
          : [...(existing?.timeline ?? [])];
        const versionTag = input.versionTag ?? existing?.versionTag;
        let appliedAt = input.appliedAt ?? existing?.appliedAt;
        if (opts.markAppliedNow || (nextStatus === 'applied' && !appliedAt)) {
          appliedAt = input.appliedAt ?? appliedAt ?? now;
          timeline.push({
            id: `tl-${Date.now().toString(36)}-${timeline.length + 1}`,
            at: appliedAt,
            status: 'applied',
            stage: '已投递',
            ...(versionTag ? { note: `使用版本 ${versionTag}` } : {}),
          });
        }
        const record = {
          ...existing,
          ...input,
          id,
          company: input.company,
          roleTitle: input.roleTitle,
          pool: input.pool ?? existing?.pool ?? 'practice',
          status: nextStatus,
          ...(appliedAt ? { appliedAt } : {}),
          timeline,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        const map = new Map(existingList.map((a) => [a.id, a]));
        map.set(id, record);
        writeApps([...map.values()]);
        return record;
      },
      advanceApplication(input) {
        const existingList = readApps();
        const existing = existingList.find((a) => a.id === input.id);
        if (!existing) return undefined;
        const now = new Date().toISOString();
        const at = input.at || now;
        const nextStatus = input.status ?? existing.status;
        const appliedAt =
          nextStatus === 'applied' && !existing.appliedAt ? at : existing.appliedAt;
        const timeline = [
          ...existing.timeline,
          {
            id: `tl-${Date.now().toString(36)}-${existing.timeline.length + 1}`,
            at,
            status: nextStatus,
            stage: input.interviewStage || nextStatus,
            ...(input.note ? { note: input.note } : {}),
          },
        ];
        const record = {
          ...existing,
          status: nextStatus,
          ...(appliedAt ? { appliedAt } : {}),
          ...(input.interviewStage !== undefined ? { interviewStage: input.interviewStage } : {}),
          ...(input.nextInterviewAt !== undefined ? { nextInterviewAt: input.nextInterviewAt } : {}),
          timeline,
          updatedAt: now,
        };
        const map = new Map(existingList.map((a) => [a.id, a]));
        map.set(record.id, record);
        writeApps([...map.values()]);
        return record;
      },
      deleteApplication(id) {
        const existingList = readApps();
        const remaining = existingList.filter((a) => a.id !== id);
        if (remaining.length === existingList.length) return false;
        writeApps(remaining);
        return true;
      },
      getState() {
        const { experiences, bullets } = splitXp(readXpRecords());
        return {
          ok: true,
          cwd,
          reversumeDir: rootDir,
          initialized: this.isInitialized(),
          profile: this.readProfile(),
          experiences,
          bullets,
          jds: this.listJDs(),
          versions: this.listVersions(),
          applications: this.listApplications(),
        };
      },
    };
  }

  function extractKeywords(content) {
    const dictionary = [
      'Python',
      'SQL',
      'TypeScript',
      'React',
      'FastAPI',
      '数据分析',
      '回归分析',
      'A/B测试',
      'A/B 实验',
      'Agent',
      'LLM',
      '机器学习',
      '数据清洗',
    ];
    return dictionary.filter((kw) => content.toLowerCase().includes(kw.toLowerCase()));
  }

  const typstEngine = {
    packageRoot: PACKAGE_ROOT,
    fontsDir: join(PACKAGE_ROOT, 'assets/fonts'),
    typstAssetsDir: join(PACKAGE_ROOT, 'assets/typst'),
    async compile(typstCode) {
      const stageDir = mkdtempSync(join(tmpdir(), 'reversume-typst-stage-'));
      try {
        for (const assetName of ['style.typ', 'fontawesome.typ']) {
          const src = join(PACKAGE_ROOT, 'assets/typst', assetName);
          if (existsSync(src)) {
            writeFileSync(join(stageDir, assetName), readFileSync(src));
          }
        }
        const mainTyp = join(stageDir, 'main.typ');
        writeFileSync(mainTyp, typstCode, 'utf8');

        const fontArgs = [];
        for (const fontDir of [
          join(PACKAGE_ROOT, 'assets/fonts'),
          join(homedir(), '.local', 'share', 'fonts'),
        ]) {
          if (existsSync(fontDir)) {
            fontArgs.push('--font-path', fontDir);
          }
        }

        try {
          execFileSync(
            TYPST_BIN,
            ['compile', ...fontArgs, mainTyp, join(stageDir, 'page-{p}.svg'), '--format', 'svg'],
            { stdio: 'pipe', encoding: 'utf8' },
          );
          const pdfPath = join(stageDir, 'out.pdf');
          execFileSync(TYPST_BIN, ['compile', ...fontArgs, mainTyp, pdfPath, '--format', 'pdf'], {
            stdio: 'pipe',
            encoding: 'utf8',
          });

          const svgs = [];
          for (let p = 1; p <= 20; p += 1) {
            const pSvg = join(stageDir, `page-${p}.svg`);
            if (!existsSync(pSvg)) break;
            svgs.push(readFileSync(pSvg, 'utf8'));
          }
          const pageCount = svgs.length;
          // Estimate fillRatio from matrix(1 0 0 ±1 tx ty) / translate(tx, ty) y-coords inside page 1 SVG
          const page1 = svgs[0] ?? '';
          const vbMatch = /viewBox="0 0 ([0-9.]+) ([0-9.]+)"/u.exec(page1);
          const pageHeightPt = vbMatch ? Number.parseFloat(vbMatch[2]) : 841.89;
          const extractMaxY = (svgStr) => {
            let maxVal = 0;
            const matRe = /matrix\(\s*1\s+0\s+0\s+-?1\s+[0-9.-]+\s+([0-9.]+)\s*\)/gu;
            for (let m = matRe.exec(svgStr); m !== null; m = matRe.exec(svgStr)) {
              const y = Number.parseFloat(m[1]);
              if (Number.isFinite(y) && y < pageHeightPt - 12 && y > maxVal) {
                maxVal = y;
              }
            }
            const trRe = /translate\([0-9.-]+[\s,]+([0-9.]+)\)/gu;
            for (let m = trRe.exec(svgStr); m !== null; m = trRe.exec(svgStr)) {
              const y = Number.parseFloat(m[1]);
              if (Number.isFinite(y) && y < pageHeightPt - 12 && y > maxVal) {
                maxVal = y;
              }
            }
            return maxVal;
          };
          const maxY = extractMaxY(page1);
          const maxYPage2 = pageCount > 1 && svgs[1] ? extractMaxY(svgs[1]) : 0;
          const usableHeight = Math.max(1, pageHeightPt - 56);
          const fillRatio =
            pageCount > 1
              ? 1 + Math.max(0.05, maxYPage2 / usableHeight)
              : Math.min(0.99, Math.max(0.05, maxY / usableHeight));
          const overflowPt = pageCount > 1 ? Math.max(18, maxYPage2) : 0;

          return {
            ok: true,
            pageCount,
            fillRatio,
            pageHeightsPt: svgs.map(() => pageHeightPt),
            overflowPt,
            compiledAt: new Date().toISOString(),
            svgs,
            pdfBytes: new Uint8Array(readFileSync(pdfPath)),
            diagnostics: [],
          };
        } catch (err) {
          const stderr = String(err?.stderr ?? err?.message ?? err);
          const locMatch = /main\.typ:(\d+):(\d+)/u.exec(stderr);
          const errMsgMatch = /error:\s*([^\n]+)/u.exec(stderr);
          return {
            ok: false,
            pageCount: 0,
            fillRatio: 0,
            pageHeightsPt: [],
            overflowPt: 0,
            compiledAt: new Date().toISOString(),
            svgs: [],
            diagnostics: [
              {
                severity: 'error',
                ...(locMatch ? { line: Number(locMatch[1]), column: Number(locMatch[2]) } : {}),
                message: errMsgMatch?.[1]?.trim() ?? stderr.trim(),
                raw: stderr.trim(),
              },
            ],
          };
        }
      } finally {
        rmSync(stageDir, { recursive: true, force: true });
      }
    },
    async exportBundleZip() {
      return new Uint8Array();
    },
  };

  const importer = {
    async extractAndParse(input) {
      const rawText =
        input.rawText ?? (input.filePath ? readFileSync(input.filePath, 'utf8') : '');
      const expId = 'exp-imported-1';
      return {
        fileName: input.fileName ?? 'imported.md',
        format: 'markdown',
        rawText,
        profilePatch: {
          name: '林知远',
          school: '江海大学',
          major: '软件工程',
        },
        experiences: [
          {
            kind: 'experience',
            id: expId,
            section: 'project',
            title: '云端协作文档组件库（CloudDoc Kit）',
            subtitle: undefined,
            role: '核心开发者',
            period: '2025.10 - 2026.05',
            summary: rawText.slice(0, 120),
            updatedAt: new Date().toISOString(),
          },
        ],
        bullets: [
          {
            kind: 'bullet',
            id: 'bul-imported-1',
            expId,
            topic: undefined,
            tags: ['TypeScript', '协同编辑'],
            star: { s: '弱网并发编辑易冲突', t: '主导状态同步', a: '封装20+组件块', r: '首屏性能提升40%' },
            typstSpec: '*无冲突协同*：封装 20+ 结构化文档组件块，首屏响应性能提升 #res[40%]。',
            verified: false,
            updatedAt: new Date().toISOString(),
          },
        ],
        warnings: [],
      };
    },
    async importIntoStore(store, input) {
      const preview = await this.extractAndParse(input);
      if (input.dryRun || !input.mode) {
        const current = store.queryXpLib();
        return { ...preview, previewToken: 'test-preview', totalExperiences: current.experiences.length, totalBullets: current.bullets.length };
      }
      if (input.selection && input.mode === 'merge') {
        preview.experiences = preview.experiences.filter((exp) => input.selection.experienceIds.includes(exp.id));
        preview.bullets = preview.bullets.filter((item) => input.selection.bulletIds.includes(item.id));
      }
      if (input.mode === 'merge') {
        if (preview.profilePatch) store.saveProfile(preview.profilePatch);
        const after = store.upsertXpRecords([...preview.experiences, ...preview.bullets]);
        return {
          ...preview,
          appliedMode: 'merge',
          totalExperiences: after.experiences.length,
          totalBullets: after.bullets.length,
        };
      }
      if (input.mode === 'replace') {
        if (preview.profilePatch) store.saveProfile(preview.profilePatch);
        const after = store.replaceXpRecords([...preview.experiences, ...preview.bullets]);
        return {
          ...preview,
          appliedMode: 'replace',
          totalExperiences: after.experiences.length,
          totalBullets: after.bullets.length,
        };
      }
      // snapshot mode: do not mutate xp-lib
      const snapMeta = store.saveVersion('snapshot-imported', '// snapshot\n' + preview.rawText, {
        name: '导入快照',
        versionTag: 'snapshot',
      });
      const cur = store.queryXpLib();
      return {
        ...preview,
        appliedMode: 'snapshot',
        snapshotVersion: snapMeta,
        totalExperiences: cur.experiences.length,
        totalBullets: cur.bullets.length,
      };
    },
    extractKeywordsFromJD: extractKeywords,
  };

  return {
    cleanup: () => {},
    services: {
      packageRoot: PACKAGE_ROOT,
      resolveWorkspace(cwd = workspaceDir) {
        const key = resolve(cwd);
        if (!stores.has(key)) {
          stores.set(key, makeDiskStore(key));
        }
        return stores.get(key);
      },
      typstEngine,
      importer,
      extractJDKeywords: extractKeywords,
    },
  };
}

let sharedBuild;
test.before(async () => {
  sharedBuild = await loadOwnedModules();
});

test.after(() => {
  if (sharedBuild?.outDir) {
    rmSync(sharedBuild.outDir, { recursive: true, force: true });
  }
});

test('1. Bundled SKILL.md files pass strict validation & register cleanly in DSH SkillRegistry', async () => {
  const { skillsMod } = sharedBuild;
  const loaded = skillsMod.loadBundledSkills(PACKAGE_ROOT);
  assert.equal(loaded.length, 4);

  const byName = new Map(loaded.map((s) => [s.name, s]));
  const advisor = byName.get('reversume-advisor');
  const grill = byName.get('reversume-grill');
  const editor = byName.get('reversume-editor');
  const typstAuthor = byName.get('reversume-typst-author');

  assert.ok(advisor, 'reversume-advisor skill must exist');
  assert.ok(grill, 'reversume-grill skill must exist');
  assert.ok(editor, 'reversume-editor skill must exist');
  assert.ok(typstAuthor, 'reversume-typst-author skill must exist');
  for (const s of [advisor, grill, editor, typstAuthor]) {
    assert.equal(skillsMod.isSkillName(s.name), true);
  }

  // Verify reversume-advisor covers career exploration, Boss直聘/实习僧 JD channels, grade calibration & pools
  assert.match(advisor.content, /reversume_xplib_query/);
  assert.match(advisor.content, /reversume_jd_manage/);
  assert.match(advisor.content, /Boss 直聘/);
  assert.match(advisor.content, /实习僧/);
  assert.match(advisor.content, /练兵池/);
  assert.match(advisor.content, /保护池/);
  assert.match(advisor.content, /大一/);
  assert.match(advisor.content, /大三/);

  // Verify reversume-editor covers XP Lib tailoring, reversume-typst-author, and reversume_write_typst 85%-95% gate
  assert.match(editor.content, /reversume_xplib_query/);
  assert.match(editor.content, /reversume-typst-author/);
  assert.match(editor.content, /reversume_write_typst/);
  assert.match(editor.content, /85%～95%/);

  // Verify reversume-grill captures methodology DNA & tool workflows
  assert.match(grill.content, /reversume_xplib_query/);
  assert.match(grill.content, /reversume_jd_manage/);
  assert.match(grill.content, /ask_user_question/);
  assert.match(grill.content, /练兵池/);
  assert.match(grill.content, /保护池/);
  assert.match(grill.content, /STAR/);
  assert.match(grill.content, /verified:\s*true/);
  assert.match(grill.content, /v0\.1 -> v0\.2/);

  // Verify reversume-typst-author captures macros, 5 anti-mistake rules, and 85%-96% fill playbook
  assert.match(typstAuthor.content, /@reversume-config/);
  assert.match(typstAuthor.content, /#cventry/);
  assert.match(typstAuthor.content, /#tech/);
  assert.match(typstAuthor.content, /#res/);
  assert.match(typstAuthor.content, /#ghrepo/);
  assert.match(typstAuthor.content, /#redact/);
  assert.match(typstAuthor.content, /\\@/);
  assert.match(typstAuthor.content, /\*\*加粗\*\*/);
  assert.match(typstAuthor.content, /85%～95%/);

  // Negative frontmatter validation checks
  assert.throws(
    () => skillsMod.parseBundledSkillMarkdown('# no frontmatter', '/tmp/bad.md', '/tmp'),
    /missing YAML frontmatter/,
  );
  assert.throws(
    () =>
      skillsMod.parseBundledSkillMarkdown(
        '---\nname: Invalid_CamelCase\ndescription: "bad"\n---\nbody',
        '/tmp/bad.md',
        '/tmp',
      ),
    /isSkillName failed/,
  );

  // Test against real DSH SkillRegistry if installed on host
  const dshSkillPath = join(DSH_MODULES_ROOT, 'dsh-skill/lib/index.js');
  const cordisPath = join(DSH_MODULES_ROOT, 'cordis/lib/index.js');
  if (existsSync(dshSkillPath) && existsSync(cordisPath)) {
    const { Context } = await import(pathToFileURL(cordisPath).href);
    const { default: SkillRegistry, renderSkillContent } = await import(
      pathToFileURL(dshSkillPath).href
    );
    const ctx = new Context();
    await ctx.plugin(SkillRegistry);

    const dispose = skillsMod.registerReversumeSkills(ctx, PACKAGE_ROOT);
    const summaries = await ctx.skills.list();
    assert.deepEqual(
      summaries.map((s) => s.name),
      ['reversume-advisor', 'reversume-editor', 'reversume-grill', 'reversume-typst-author'],
    );

    const fullGrill = await ctx.skills.get('reversume-grill');
    assert.ok(fullGrill);
    assert.equal(fullGrill.source, 'bundled');
    const rendered = renderSkillContent(fullGrill);
    assert.match(rendered, /<skill_content name="reversume-grill">/);

    dispose();
    const afterDispose = await ctx.skills.list();
    assert.equal(afterDispose.length, 0);
    await ctx.fiber.dispose();
  }
});

test('2. All 3 Specialist Agent Presets pass DSH entryListProblem & strict prompt interpolation', async () => {
  const { presetMod } = sharedBuild;
  const registered = [];
  const mockCtx = {
    agentPresets: {
      async register(def) {
        registered.push(def);
        return async () => {
          const idx = registered.indexOf(def);
          if (idx >= 0) registered.splice(idx, 1);
        };
      },
    },
  };

  const unregister = await presetMod.registerReversumePresets(mockCtx, {});
  assert.equal(registered.length, 3);
  assert.deepEqual(
    registered.map((p) => ({ id: p.id, name: p.name })),
    [
      { id: 'reversume-advisor', name: '逆向简历 · 评估专家' },
      { id: 'reversume-grill', name: '逆向简历 · 拷问专家' },
      { id: 'reversume-editor', name: '逆向简历 · 修改专家' },
    ],
  );

  for (const preset of registered) {
    const pluginNames = preset.plugins.map((p) => p.name);
    assert.ok(pluginNames.includes('@deepseek-ai/dsh-persona'));
    assert.ok(pluginNames.includes('@deepseek-ai/dsh-agent-instructions'));
    assert.ok(pluginNames.includes('@deepseek-ai/dsh-tool-skill'));
    assert.ok(pluginNames.includes('@deepseek-ai/dsh-tool-ask-user'));
  }

  // Validate against real DSH AgentPresetRegistry entryListProblem & SystemPrompt renderPrompt
  const presetRegPath = join(DSH_MODULES_ROOT, 'dsh-agent-preset-registry/lib/types/index.js');
  const sysPromptPath = join(DSH_MODULES_ROOT, 'dsh-system-prompt/lib/index.js');
  if (existsSync(presetRegPath)) {
    const { entryListProblem } = await import(pathToFileURL(presetRegPath).href);
    for (const preset of registered) {
      assert.equal(
        entryListProblem(preset.plugins),
        undefined,
        `Preset ${preset.id} plugins must have zero Cordis entryList validation problems`,
      );
    }
  }
  if (existsSync(sysPromptPath)) {
    const { renderPrompt } = await import(pathToFileURL(sysPromptPath).href);
    for (const [prefix, expectedSkill] of [
      [presetMod.REVERSUME_ADVISOR_PERSONA_PREFIX, 'reversume-advisor'],
      [presetMod.REVERSUME_GRILL_PERSONA_PREFIX, 'reversume-grill'],
      [presetMod.REVERSUME_EDITOR_PERSONA_PREFIX, 'reversume-editor'],
    ]) {
      const rendered = renderPrompt({
        sections: [{ name: 'persona', text: prefix }],
        contexts: [],
        variables: { model: 'deepseek-reasoner' },
        tools: [],
      });
      assert.match(rendered, /deepseek-reasoner/);
      assert.match(rendered, new RegExp(expectedSkill));
    }
  }

  await unregister();
  assert.equal(registered.length, 0);
});

test('3. Model tools register in DSH ToolsService & manage Import, XP Lib, and JDs end-to-end', async () => {
  const { toolsMod } = sharedBuild;
  const workspaceDir = mkdtempSync(join(tmpdir(), 'reversume-tools-ws-'));
  const { services, cleanup } = await createTestHostServices(workspaceDir);

  try {
    // Also validate registration against real DSH ToolsService (runs assertSupportedJsonSchema!)
    const dshToolsPath = join(DSH_MODULES_ROOT, 'dsh-tools/lib/types/index.js');
    const sysPromptPath = join(DSH_MODULES_ROOT, 'dsh-system-prompt/lib/index.js');
    const cordisPath = join(DSH_MODULES_ROOT, 'cordis/lib/index.js');
    const toolMap = new Map();

    let dshCtx;
    if (existsSync(dshToolsPath) && existsSync(sysPromptPath) && existsSync(cordisPath)) {
      const { Context } = await import(pathToFileURL(cordisPath).href);
      const { default: SystemPrompt } = await import(pathToFileURL(sysPromptPath).href);
      const { default: ToolsService } = await import(pathToFileURL(dshToolsPath).href);
      dshCtx = new Context();
      dshCtx.plugin(SystemPrompt, {});
      dshCtx.plugin(ToolsService, {});
      await new Promise((r) => setTimeout(r, 30));
      toolsMod.registerReversumeTools(dshCtx, services);

      const schemas = dshCtx.tools.schemas();
      assert.equal(schemas.length, 6);
      for (const def of dshCtx.tools.definitions()) {
        toolMap.set(def.name, def);
      }
    } else {
      const fakeCtx = {
        tools: {
          register(def) {
            toolMap.set(def.name, def);
            return () => toolMap.delete(def.name);
          },
        },
      };
      toolsMod.registerReversumeTools(fakeCtx, services);
    }

    assert.deepEqual(
      [...toolMap.keys()].sort(),
      [...toolsMod.REVERSUME_TOOL_NAMES].sort(),
    );

    const execCtx = {
      callId: 'call-test-1',
      signal: new AbortController().signal,
      agent: { session: { id: 'sess-1', meta: { cwd: workspaceDir } } },
    };

    // 3a. Initial XP Lib query on uninitialized workspace
    const q0 = await toolMap.get('reversume_xplib_query').execute({}, execCtx);
    assert.equal(q0.ok, true);
    assert.equal(q0.counts.experiences, 0);
    assert.equal(q0.counts.bullets, 0);

    // 3b. Import resume text in preview (no mode) vs merge mode
    const sampleMd = [
      '# 林知远',
      '邮箱: lin.zhiyuan@example.com | 江海大学 软件工程 2027届',
      '## 项目经历',
      '### 云端协作文档组件库 (2025.10 - 2026.05)',
      '- 基于 CRDT 封装 20 余种结构化文档块插件，首屏渲染性能提升 40%。',
    ].join('\n');

    const previewRes = await toolMap
      .get('reversume_import_doc')
      .execute({ rawText: sampleMd, fileName: 'resume.md' }, execCtx);
    assert.equal(previewRes.ok, true);
    assert.equal(previewRes.dryRun, true);
    assert.equal(typeof previewRes.previewToken, 'string');
    assert.ok(previewRes.extractedExperiencesCount >= 1);
    assert.deepEqual(previewRes, JSON.parse(JSON.stringify(previewRes)));
    // Store must remain untouched after dryRun preview
    assert.equal(
      (await toolMap.get('reversume_xplib_query').execute({}, execCtx)).counts.experiences,
      0,
    );

    const mergeRes = await toolMap
      .get('reversume_import_doc')
      .execute({
        rawText: sampleMd,
        fileName: 'resume.md',
        mode: 'merge',
        previewToken: previewRes.previewToken,
        selection: { experienceIds: [previewRes.experiences[0].id], bulletIds: [] },
      }, execCtx);
    assert.equal(mergeRes.ok, true);
    assert.equal(mergeRes.appliedMode, 'merge');
    assert.equal(mergeRes.totalExperiences, 1);
    assert.equal(mergeRes.totalBullets, 0);

    // 3c. Upsert verified STAR experience + bullet and filter via reversume_xplib_query
    const upsertRes = await toolMap.get('reversume_xplib_upsert').execute(
      {
        profile: {
          name: '林知远',
          school: '江海大学',
          major: '软件工程',
          graduationYear: '2027',
        },
        experiences: [
          {
            id: 'exp-xinghai-inst',
            section: '实习经历',
            title: '星海互联科技有限公司',
            role: '全栈开发实习生',
            period: '2026.03 - 2026.06',
            summary: '负责智能知识库双路检索架构升级与流式工作台优化',
          },
        ],
        bullets: [
          {
            id: 'bul-xinghai-1',
            expId: 'exp-xinghai-inst',
            topic: '混合检索升级',
            tags: ['TypeScript', 'PostgreSQL', 'RAG'],
            star: {
              s: '跨库技术文档检索召回率偏低',
              t: '独立重构双路召回链路',
              a: '结合关键词与 pgvector 向量索引优化排序',
              r: '首条命中率提升 38%',
            },
            typstSpec:
              '*混合检索升级*：基于 #tech[TypeScript] 与 #tech[pgvector] 重构双路召回，首条命中率提升 #res[38%]。',
            verified: true,
          },
          {
            id: 'bul-xinghai-unverified',
            expId: 'exp-xinghai-inst',
            topic: '待核实指标',
            tags: ['SSE'],
            typstSpec: '*流式渲染*：重构增量渲染管线。',
            // omit verified -> must default to false (Zero Fabrication safety!)
          },
        ],
      },
      execCtx,
    );
    assert.equal(upsertRes.ok, true);
    assert.equal(upsertRes.profile.name, '林知远');

    const verifiedOnlyRes = await toolMap
      .get('reversume_xplib_query')
      .execute({ expId: 'exp-xinghai-inst', verifiedOnly: true }, execCtx);
    assert.equal(verifiedOnlyRes.bullets.length, 1);
    assert.equal(verifiedOnlyRes.bullets[0].id, 'bul-xinghai-1');

    // 3d. Manage JDs (practice vs protected pool + automatic keyword extraction)
    const savePractice = await toolMap.get('reversume_jd_manage').execute(
      {
        action: 'save',
        id: 'jd-practice-1',
        title: '数据分析实习生',
        company: '某创业小公司',
        pool: 'practice',
        content: '负责业务日常 SQL 取数、Python 数据清洗、回归分析与 A/B 实验看板搭建。',
      },
      execCtx,
    );
    assert.equal(savePractice.ok, true);
    assert.equal(savePractice.jd.pool, 'practice');
    assert.ok(savePractice.jd.keywords.length >= 2);
    assert.equal(savePractice.poolReminder, undefined);

    const saveProtected = await toolMap.get('reversume_jd_manage').execute(
      {
        action: 'save',
        id: 'jd-protected-bytedance',
        title: 'AI Agent 算法与数据实习生',
        company: '字节跳动',
        pool: 'protected',
        content: '要求熟练掌握 Python、TypeScript、LLM Agent 工具调用与数据分析实验评估。',
      },
      execCtx,
    );
    assert.equal(saveProtected.ok, true);
    assert.equal(saveProtected.jd.pool, 'protected');
    assert.match(saveProtected.poolReminder, /保护池/);

    const listJds = await toolMap.get('reversume_jd_manage').execute({ action: 'list' }, execCtx);
    assert.equal(listJds.count, 2);
    assert.equal(listJds.practiceCount, 1);
    assert.equal(listJds.protectedCount, 1);

    if (dshCtx) {
      await dshCtx.fiber.dispose();
    }
  } finally {
    cleanup();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('Typst tool results round-trip without optional fields and reject invalid telemetry before saving', async () => {
  const { toolsMod } = sharedBuild;
  const writes = [];
  const report = {
    ok: true,
    pageCount: 1,
    fillRatio: 0.853,
    pageHeightsPt: [841.89],
    overflowPt: 0,
    compiledAt: new Date().toISOString(),
    diagnostics: [{ severity: 'warning', message: 'Global warning', line: undefined, column: undefined }],
  };
  const store = {
    listJDs: () => [],
    listVersions: () => [],
    readVersion: () => undefined,
    ensureInitialized() {},
    saveVersion(id, typstCode, meta) {
      writes.push({ id, typstCode, meta });
      return { ...meta, id };
    },
  };
  const services = {
    resolveWorkspace: () => store,
    typstEngine: { compile: async () => report },
  };
  const tool = toolsMod.createReversumeToolDefinitions({}, services)
    .find((definition) => definition.name === 'reversume_write_typst');
  const args = { id: 'resume-v0.1', typstCode: '= Resume', publish: true };

  const saved = await tool.execute(args);
  assert.equal(saved.saved, true);
  assert.equal(saved.verdict.kind, 'ideal');
  assert.equal(Object.hasOwn(saved.verdict, 'protectedPoolWarning'), false);
  assert.equal(Object.hasOwn(saved.diagnostics[0], 'line'), false);
  assert.equal(Object.hasOwn(saved.diagnostics[0], 'column'), false);
  assert.match(saved.diagnostics[0].hintZh, /括号/);
  assert.deepEqual(saved, JSON.parse(JSON.stringify(saved)));
  assert.equal(writes.length, 1);

  report.fillRatio = 0.77;
  const preview = await tool.execute({ ...args, dryRun: true });
  assert.equal(preview.ok, true);
  assert.equal(preview.saved, false);
  assert.equal(preview.verdict.kind, 'sparse');
  assert.match(tool.output.render(args, preview)[0].text, /预览未写入文件/);
  const sparse = await tool.execute(args);
  assert.equal(sparse.saved, true);
  assert.equal(sparse.verdict.kind, 'sparse');

  report.fillRatio = NaN;
  const invalid = await tool.execute(args);
  assert.equal(invalid.saved, false);
  assert.equal(invalid.errorCode, 'TYPST_INVALID_TELEMETRY');
  assert.deepEqual(invalid, JSON.parse(JSON.stringify(invalid)));
  assert.equal(writes.length, 2);
});

test('4. reversume_write_typst Compiler Hard-Gate rejects **bold**, bare @email, & syntax errors without overwriting valid .typ, and emits 1-page / overflow / protected-pool telemetry', async () => {
  const { toolsMod } = sharedBuild;
  const workspaceDir = mkdtempSync(join(tmpdir(), 'reversume-gate-ws-'));
  const { services, cleanup } = await createTestHostServices(workspaceDir);

  try {
    const defs = toolsMod.createReversumeToolDefinitions({}, services);
    const byName = new Map(defs.map((d) => [d.name, d]));
    const writeTypst = byName.get('reversume_write_typst');
    const jdManage = byName.get('reversume_jd_manage');
    const execCtx = {
      callId: 'call-gate-1',
      signal: new AbortController().signal,
      agent: { session: { id: 'sess-gate', meta: { cwd: workspaceDir } } },
    };

    // Save a protected-pool JD to test protected-pool v0.1 warning
    await jdManage.execute(
      {
        action: 'save',
        id: 'jd-dream-bigtech',
        title: '核心数据科学实习生',
        company: '头部大厂核心部门',
        pool: 'protected',
        content: '负责 Python 统计分析、机器学习与核心指标体系建设。',
      },
      execCtx,
    );

    const validStarterTypst = readFileSync(
      join(PACKAGE_ROOT, 'assets/typst/starter-cn.typ'),
      'utf8',
    );

    // 4a. Valid 1-page Typst linked to protected JD on v0.1 -> compiles, saves .typ, & warns on protected pool!
    const okRes = await writeTypst.execute(
      {
        id: 'resume-v0.1',
        name: '初版逆向简历 V0.1',
        publish: true,
        versionTag: 'v0.1',
        jdId: 'jd-dream-bigtech',
        typstCode: validStarterTypst,
      },
      execCtx,
    );
    assert.equal(okRes.ok, true, `Expected starter-cn.typ to compile cleanly: ${JSON.stringify(okRes.diagnostics)}`);
    assert.equal(okRes.saved, true);
    assert.equal(okRes.pageCount, 1);
    assert.ok(okRes.fillRatio >= 0.65 && okRes.fillRatio <= 0.99, `Unexpected fillRatio=${okRes.fillRatio}`);
    assert.ok(okRes.pdfByteLength > 500, 'Expected real PDF bytes');
    assert.match(okRes.protectedPoolWarning ?? '', /PROTECTED POOL WARNING/);
    assert.match(okRes.protectedPoolWarning ?? '', /保护池预警/);

    const savedDiskBefore = services.resolveWorkspace(workspaceDir).readVersion('resume-v0.1');
    assert.ok(savedDiskBefore);
    assert.equal(savedDiskBefore.typstCode, validStarterTypst);

    const opened = await writeTypst.execute({ id: 'resume-v0.1', action: 'read_draft' }, execCtx);
    assert.equal(opened.typstCode, validStarterTypst);
    assert.equal(opened.draft, null);
    const revisedSource = validStarterTypst.replace('混合检索架构升级', '混合检索方案优化');
    const staged = await writeTypst.execute({
      id: 'resume-v0.1',
      typstCode: revisedSource,
      sourceRevisionId: opened.sourceRevisionId,
      expectedDraftToken: null,
    }, execCtx);
    assert.equal(staged.staged, true);
    assert.equal(staged.saved, false);
    const reopened = await writeTypst.execute({ id: 'resume-v0.1', action: 'read_draft' }, execCtx);
    assert.equal(reopened.typstCode, revisedSource);
    assert.equal(reopened.draft.token, staged.draftToken);
    assert.equal(services.resolveWorkspace(workspaceDir).readVersion('resume-v0.1').typstCode, validStarterTypst);

    // 4b. Broken Markdown `**加粗**` -> MUST be rejected by hard gate & MUST NOT overwrite `resume-v0.1.typ`!
    const brokenMarkdownBold = validStarterTypst.replace(
      '*混合检索架构升级*',
      '**混合检索架构升级**',
    );
    const boldReject = await writeTypst.execute(
      {
        id: 'resume-v0.1',
        typstCode: brokenMarkdownBold,
      },
      execCtx,
    );
    assert.equal(boldReject.ok, false);
    assert.equal(boldReject.saved, false);
    assert.equal(boldReject.preservedExistingFile, true);
    assert.ok(boldReject.diagnostics.length >= 1);
    assert.equal(typeof boldReject.diagnostics[0].line, 'number');
    assert.match(boldReject.formattedDiagnostics, /双星号|\*加粗\*/);
    assert.equal(
      services.resolveWorkspace(workspaceDir).readVersion('resume-v0.1').typstCode,
      validStarterTypst,
      'Valid .typ on disk MUST remain untouched after hard-gate rejection!',
    );

    // 4c. Unescaped `@` in email `test@163.com` -> MUST be rejected with line number + Chinese `\@` hint!
    const brokenEmailTypst = validStarterTypst.replace(
      /[A-Za-z0-9._%+-]+\\@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/u,
      'test@163.com',
    );
    const emailReject = await writeTypst.execute(
      {
        id: 'resume-v0.1',
        typstCode: brokenEmailTypst,
      },
      execCtx,
    );
    assert.equal(emailReject.ok, false);
    assert.equal(emailReject.saved, false);
    assert.ok(emailReject.diagnostics.some((d) => typeof d.line === 'number' && d.line > 0));
    assert.match(emailReject.formattedDiagnostics, /\\@/);

    // 4d. Unclosed Typst syntax error (`#cventry(` missing closing delimiter) -> rejected with compiler diagnostic!
    const brokenSyntaxTypst = validStarterTypst + '\n#cventry(tl: [未闭合括号]\n';
    const syntaxReject = await writeTypst.execute(
      {
        id: 'resume-v0.1',
        typstCode: brokenSyntaxTypst,
      },
      execCtx,
    );
    assert.equal(syntaxReject.ok, false);
    assert.equal(syntaxReject.saved, false);
    assert.ok(syntaxReject.diagnostics.length >= 1);
    assert.equal(
      services.resolveWorkspace(workspaceDir).readVersion('resume-v0.1').typstCode,
      validStarterTypst,
    );

    // 4e. Overflow can be measured in a preview and must not replace a valid version.
    const extraEntries = Array.from({ length: 8 }, (_, i) => [
      '#cventry(',
      `  tl: [扩展填充项目经历 ${i + 1}],`,
      '  tm: [核心开发者],',
      '  tr: [2025.01 - 2026.01],',
      ')[',
      '  - *系统建设*：围绕高并发数据处理流水线完成端到端重构，显著降低延迟并提升吞吐率 #res[45%]，覆盖多业务部门日常统计报表需求。',
      '  - *指标监控*：搭建自动化异常检测告警机制与多维归因分析看板，支撑核心业务决策闭环。',
      ']',
    ].join('\n')).join('\n\n');

    const overflowTypst = `${validStarterTypst}\n\n== #fa[#project-diagram] 附加项目\n\n${extraEntries}\n`;
    const overflowArgs = { id: 'resume-v0.1', typstCode: overflowTypst };
    const overflowPreview = await writeTypst.execute({ ...overflowArgs, dryRun: true }, execCtx);
    assert.equal(overflowPreview.ok, true);
    assert.equal(overflowPreview.saved, false);
    assert.equal(overflowPreview.verdict.kind, 'overflow');

    const overflowRes = await writeTypst.execute(overflowArgs, execCtx);
    assert.equal(overflowRes.ok, false);
    assert.equal(overflowRes.saved, false);
    assert.equal(overflowRes.errorCode, 'TYPST_LAYOUT_GATE_REJECTED');
    assert.equal(overflowRes.preservedExistingFile, true);
    assert.ok(overflowRes.pageCount >= 2, `Expected >=2 pages, got ${overflowRes.pageCount}`);
    assert.ok(overflowRes.overflowPt > 0);
    assert.equal(overflowRes.verdict.kind, 'overflow');
    assert.match(overflowRes.verdictBanner, /OVERFLOWED TO 2 PAGES|OVERFLOWED TO/);
    assert.deepEqual(services.resolveWorkspace(workspaceDir).readVersion('resume-v0.1'), savedDiskBefore);

    // 4f. Sparse (<65%) Warning + v0.3 clears protected-pool early-version warning
    const sparseTypst = [
      '#import "style.typ": *',
      '// === @reversume-config ===',
      '#let cfg = (font-size: 10pt, leading: 0.86em, list-spacing: 0.95em, section-gap: 0.2em, margin-x: 0.6cm, margin-y: 1cm, accent-color: rgb("#1e5a85"), redact-mode: false, show-page-number: false)',
      '#show: style.with(..cfg)',
      '// === @reversume-config-end ===',
      '',
      '= 候选人',
      '== #fa[#graduation-cap] 教育背景',
      '#cventry(tl: [江海大学], tm: [软件工程], tr: [2023 - 2027])[]',
    ].join('\n');

    const sparseV03Res = await writeTypst.execute(
      {
        id: 'resume-v0.3',
        versionTag: 'v0.3',
        jdId: 'jd-dream-bigtech',
        parentId: 'resume-v0.1',
        typstCode: sparseTypst,
      },
      execCtx,
    );
    assert.equal(sparseV03Res.ok, true);
    assert.equal(sparseV03Res.pageCount, 1);
    assert.equal(sparseV03Res.verdict.kind, 'sparse');
    assert.match(sparseV03Res.verdictBanner, /TOO SPARSE/);
    assert.equal(
      sparseV03Res.protectedPoolWarning,
      undefined,
      'v0.3 battle-tested resume should no longer trigger v0.1 protected-pool warning',
    );
  } finally {
    cleanup();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('a new AI draft can be resumed but cannot be recorded as a submission before publication', async (t) => {
  const { toolsMod } = sharedBuild;
  const workspaceDir = mkdtempSync(join(tmpdir(), 'reversume-unpublished-ai-ws-'));
  t.after(() => rmSync(workspaceDir, { recursive: true, force: true }));
  const { services, cleanup } = await createTestHostServices(workspaceDir);
  t.after(cleanup);

  const byName = new Map(toolsMod.createReversumeToolDefinitions({}, services).map((tool) => [tool.name, tool]));
  const writeTypst = byName.get('reversume_write_typst');
  const appTool = byName.get('reversume_application_manage');
  const store = services.resolveWorkspace(workspaceDir);
  const id = 'ai-draft';
  const typstCode = '= Ada Engineer\n\n- Developed and tested a scheduling service.\n';
  const args = { id, typstCode, cwd: workspaceDir };
  const staged = await writeTypst.execute(args);
  assert.equal(staged.staged, true);
  assert.equal(staged.saved, false);
  assert.equal(staged.meta.draftOnly, true);

  const draft = await writeTypst.execute({ id, action: 'read_draft', cwd: workspaceDir });
  assert.equal(draft.typstCode, typstCode);
  assert.equal(draft.sourceRevisionId, staged.meta.revisionId);
  const baselineLookup = { id, action: 'read_revision', revisionId: draft.sourceRevisionId, cwd: workspaceDir };
  assert.equal((await writeTypst.execute(baselineLookup)).ok, false);

  const application = {
    action: 'save',
    company: 'Test Company',
    roleTitle: 'Software Engineer',
    versionId: id,
    markAppliedNow: true,
    cwd: workspaceDir,
  };
  await assert.rejects(appTool.execute(application), /修订/);
  await assert.rejects(
    appTool.execute({ ...application, revisionId: draft.sourceRevisionId }),
    /修订/,
  );
  assert.deepEqual(store.listApplications(), []);

  const published = await writeTypst.execute({
    ...args,
    publish: true,
    sourceRevisionId: draft.sourceRevisionId,
    expectedDraftToken: draft.draft.token,
  });
  assert.equal(published.saved, true);
  assert.equal(published.meta.draftOnly, undefined);
  assert.notEqual(published.meta.revisionId, draft.sourceRevisionId);
  assert.equal((await writeTypst.execute(baselineLookup)).ok, false);

  const submitted = await appTool.execute(application);
  assert.equal(submitted.application.revisionId, published.meta.revisionId);
  const saved = await writeTypst.execute({ ...baselineLookup, revisionId: published.meta.revisionId });
  assert.equal(saved.typstCode, typstCode);
});

test('5. Cordis v4 un-injected plugin fiber Proxy safety (skills, tools, workingDirectory, agentPresets)', async () => {
  const { skillsMod, toolsMod, presetMod } = sharedBuild;
  const cordisPath = join(DSH_MODULES_ROOT, 'cordis/lib/index.js');
  const dshSkillPath = join(DSH_MODULES_ROOT, 'dsh-skill/lib/index.js');
  const dshToolsPath = join(DSH_MODULES_ROOT, 'dsh-tools/lib/types/index.js');
  if (!existsSync(cordisPath) || !existsSync(dshSkillPath) || !existsSync(dshToolsPath)) {
    return;
  }

  const workspaceDir = mkdtempSync(join(tmpdir(), 'reversume-cordis-proxy-ws-'));
  const { services, cleanup } = await createTestHostServices(workspaceDir);

  try {
    const { Context, Service } = await import(pathToFileURL(cordisPath).href);
    const { default: SkillRegistry } = await import(pathToFileURL(dshSkillPath).href);
    const sysPromptPath = join(DSH_MODULES_ROOT, 'dsh-system-prompt/lib/index.js');
    const { default: SystemPrompt } = await import(pathToFileURL(sysPromptPath).href);
    const { default: ToolsService } = await import(pathToFileURL(dshToolsPath).href);

    const root = new Context();
    root.plugin(SkillRegistry, {});
    root.plugin(SystemPrompt, {});
    root.plugin(ToolsService, {});
    await new Promise((r) => setTimeout(r, 30));

    const registeredPresets = [];
    // Mount our functions inside a child plugin with NO `inject` declared —
    // any direct `ctx.skills` / `ctx.tools` / `ctx.workingDirectory` / `ctx.agentPresets`
    // read would throw `cannot get property "..." without inject`!
    root.plugin({
      name: 'uninjected-reversume-probe',
      async apply(fiberCtx) {
        skillsMod.registerReversumeSkills(fiberCtx, PACKAGE_ROOT);
        toolsMod.registerReversumeTools(fiberCtx, services);
        await presetMod.registerReversumePresets(fiberCtx, services);
      },
    });

    // Register `agentPresets` AFTER the plugin mounted to verify deferred `ctx.inject(['agentPresets'])`!
    class MockAgentPresetsService extends Service {
      constructor(ctx) {
        super(ctx, 'agentPresets');
      }
      async register(def) {
        registeredPresets.push(def);
        return async () => {
          const i = registeredPresets.indexOf(def);
          if (i >= 0) registeredPresets.splice(i, 1);
        };
      }
    }
    root.plugin(MockAgentPresetsService);
    await new Promise((r) => setTimeout(r, 50));

    assert.equal((await root.skills.list()).length, 4);
    assert.equal(root.tools.definitions().length, 6);
    assert.deepEqual(
      registeredPresets.map((p) => p.id),
      ['reversume-advisor', 'reversume-grill', 'reversume-editor'],
    );

    // Execute a tool inside an agent session when `workingDirectory` was NOT injected on the fiber!
    const queryDef = root.tools.definitions().find((d) => d.name === 'reversume_xplib_query');
    const qRes = await queryDef.execute(
      {},
      {
        callId: 'cordis-proxy-call',
        signal: new AbortController().signal,
        agent: { session: { id: 'sess-proxy', meta: { cwd: workspaceDir } } },
      },
    );
    assert.equal(qRes.ok, true);
    assert.equal(qRes.workspaceDir, workspaceDir);

    await root.fiber.dispose();
  } finally {
    cleanup();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

test('6. Centralized placeholders.ts exports 3 specialist roles, JD channels guide, and context-interpolated prompt drafts', () => {
  const { placeholdersMod } = sharedBuild;
  assert.equal(placeholdersMod.REVERSUME_SPECIALIST_ROLES.length, 3);
  assert.deepEqual(
    placeholdersMod.REVERSUME_SPECIALIST_ROLES.map((r) => r.id),
    ['reversume-advisor', 'reversume-grill', 'reversume-editor'],
  );

  const channelNames = placeholdersMod.ONBOARDING_JD_CHANNELS_GUIDE.channels.map((c) => c.name);
  assert.ok(channelNames.includes('Boss 直聘'));
  assert.ok(channelNames.includes('实习僧'));
  assert.ok(channelNames.includes('牛客网'));
  assert.ok(channelNames.includes('目标企业校招官网'));

  const postOnboardDraft = placeholdersMod.buildPostOnboardingAdvisorDraft({
    profile: {
      name: '周明澈',
      school: '星海大学',
      major: '软件工程',
      degree: '本科',
      currentGrade: '大三',
      availableDuration: '每周 4 天 · 可实习 3 个月以上',
      intentMode: 'explore',
    },
    activeJd: {
      id: 'jd-1',
      company: '青禾科技',
      title: '前端研发实习生',
      pool: 'practice',
      content: 'React / TypeScript',
      keywords: ['React', 'TypeScript'],
    },
  });
  assert.match(postOnboardDraft, /星海大学/);
  assert.match(postOnboardDraft, /软件工程/);
  assert.match(postOnboardDraft, /大三/);
  assert.match(postOnboardDraft, /前端研发实习生/);
  assert.match(postOnboardDraft, /练兵池/);

  const undecidedDraft = placeholdersMod.buildUndecidedCareerExploreDraft({
    profile: {
      school: '星海大学',
      major: '统计学',
      currentGrade: '大二',
      availableDuration: '每周 3 天',
    },
  });
  assert.match(undecidedDraft, /统计学/);
  assert.match(undecidedDraft, /大二/);
  assert.match(undecidedDraft, /Boss 直聘/);

  for (const role of placeholdersMod.REVERSUME_SPECIALIST_ROLES) {
    const templates = placeholdersMod.ROLE_QUICK_PROMPT_TEMPLATES[role.id];
    assert.ok(Array.isArray(templates) && templates.length >= 3);
    for (const tpl of templates) {
      const draft = tpl.buildDraft({
        profile: { school: '星海大学', major: '软件工程', currentGrade: '大三' },
        activeJd: { id: 'jd-1', company: '青禾科技', title: '全栈实习生', pool: 'practice', content: '', keywords: [] },
        activeVersion: { id: 'v0.1-starter', name: '初始版', versionTag: 'v0.1' },
        compileTelemetry: { ok: true, pageCount: 1, fillRatio: 0.9, overflowPt: 0 },
        xpCount: 2,
        bulletCount: 5,
      });
      assert.ok(typeof draft === 'string' && draft.length > 30);
      assert.equal(/\p{Extended_Pictographic}/u.test(draft), false, `Draft ${tpl.id} must have zero emojis`);
    }
  }
});

test('7. Real DSH AgentPresetRegistry + Loader Tree reproduces not-found, mounts all 3 presets with 0 audit problems, and creates live specialist Agent sessions', async () => {
  const dshPkgPath = process.env.DSH_PACKAGE_JSON || '';
  if (!dshPkgPath || !existsSync(dshPkgPath)) return;

  const { createRequire } = await import('node:module');
  const req = createRequire(dshPkgPath);
  const { Context } = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href);
  const Loader = (await import(pathToFileURL(req.resolve('@deepseek-ai/cordis-plugin-loader')).href)).default;
  const { dshHomePath, loadOverlayPatches, composeEntries } = await import(
    pathToFileURL(req.resolve('@deepseek-ai/dsh-app-boot')).href
  );
  const { installModelSelection } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-agent')).href);
  const { brandString } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-brand')).href);
  const { scopeOf } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-scope')).href);
  const { renderPrompt } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-system-prompt')).href);

  const hostIndexUrl = pathToFileURL(join(PACKAGE_ROOT, 'lib/index.js')).href;

  function buildBaseHostEntries(tmpHome) {
    const isWin = process.platform === 'win32';
    return [
      { id: 'timer', name: '@deepseek-ai/cordis-plugin-timer' },
      { id: 'llm', name: '@deepseek-ai/dsh-llm' },
      { id: 'deepseek-llm-api-extensions', name: '@deepseek-ai/dsh-deepseek-llm-api-extensions' },
      { id: 'session', name: '@deepseek-ai/dsh-session' },
      { id: 'session-log', name: '@deepseek-ai/dsh-session-log-deepseek' },
      {
        id: 'session-persistence-jsonl',
        name: '@deepseek-ai/dsh-session-persistence-jsonl',
        config: { root: join(tmpHome, 'sessions') },
      },
      { id: 'attachment-local', name: '@deepseek-ai/dsh-attachment-local' },
      {
        id: 'session-query-sqlite',
        name: '@deepseek-ai/dsh-session-query-sqlite',
        config: { path: ':memory:', openAt: 'never' },
      },
      { id: 'working-directory', name: '@deepseek-ai/dsh-working-directory' },
      { id: 'tool-working-directory', name: '@deepseek-ai/dsh-tool-working-directory' },
      { id: 'session-projection', name: '@deepseek-ai/dsh-session-projection' },
      { id: 'typert', name: '@deepseek-ai/dsh-typert-registry' },
      { id: 'user-questions', name: '@deepseek-ai/dsh-user-questions' },
      { id: 'agent', name: '@deepseek-ai/dsh-agent' },
      {
        id: 'agent-default-model',
        name: '@deepseek-ai/dsh-agent-default-model',
        config: { provider: 'deepseek', model: 'deepseek-chat' },
      },
      { id: 'jobs', name: '@deepseek-ai/dsh-jobs-local' },
      { id: 'subprocess', name: '@deepseek-ai/dsh-subprocess-local' },
      { id: 'sandbox', name: '@deepseek-ai/dsh-sandbox-local' },
      {
        id: 'sandbox-policy',
        name: '@deepseek-ai/dsh-sandbox-policy',
        config: { mode: 'workspace-write', workspaceRoot: tmpHome },
      },
      { id: 'bash-sandbox', name: '@deepseek-ai/dsh-bash-sandbox', disabled: isWin, config: { timeoutMs: 60000 } },
      { id: 'pwsh-sandbox', name: '@deepseek-ai/dsh-pwsh-sandbox', disabled: !isWin },
      { id: 'approval', name: '@deepseek-ai/dsh-user-approval', config: { policy: 'never' } },
      { id: 'shell-env', name: '@deepseek-ai/dsh-shell-env' },
      { id: 'fs-sandbox', name: '@deepseek-ai/dsh-fs-sandbox' },
      { id: 'skill', name: '@deepseek-ai/dsh-skill' },
      { id: 'commands', name: '@deepseek-ai/dsh-commands' },
      { id: 'goal', name: '@deepseek-ai/dsh-goal' },
      { id: 'goal-round-driver', name: '@deepseek-ai/dsh-goal-round-driver' },
      { id: 'token-meter', name: '@deepseek-ai/dsh-token-meter' },
      { id: 'subagent', name: '@deepseek-ai/dsh-subagent' },
      {
        id: 'subagent-spawn-in-process',
        name: '@deepseek-ai/dsh-subagent-spawn-in-process',
        config: { providerName: 'spawn' },
      },
      {
        id: 'subagent-fork-in-process',
        name: '@deepseek-ai/dsh-subagent-fork-in-process',
        config: { providerName: 'fork' },
      },
      { id: 'ptc-runtime', name: '@deepseek-ai/dsh-ptc-runtime-node' },
      {
        id: 'web',
        name: '@deepseek-ai/dsh-web',
        config: { searchProvider: 'deepseek-official', fetchProvider: 'http' },
      },
      { id: 'web-search-deepseek', name: '@deepseek-ai/dsh-web-search-deepseek', config: { apiKeyEnv: 'DEEPSEEK_API_KEY' } },
      { id: 'web-deepseek-api', name: '@deepseek-ai/dsh-web-deepseek-api', config: { apiKeyEnv: 'DEEPSEEK_API_KEY' } },
      { id: 'web-fetch-http', name: '@deepseek-ai/dsh-web-fetch-http' },
      { id: 'tools', name: '@deepseek-ai/dsh-tools' },
      { id: 'tool-executor-native', name: '@deepseek-ai/dsh-tool-executor-native' },
      {
        id: 'system-prompt',
        name: '@deepseek-ai/dsh-system-prompt',
        config: { personaPrefix: 'You are a coding agent powered by the {{model}} model.' },
      },
      { id: 'agent-loop', name: '@deepseek-ai/dsh-agent-loop', config: { agents: [] } },
      {
        id: 'agent-preset-registry',
        name: '@deepseek-ai/dsh-agent-preset-registry',
        config: { default: 'reversume-advisor' },
      },
    ];
  }

  // Mode A: Reproduce exact `agent-preset/not-found` BEFORE dsh-reversume is mounted,
  // then mount via `cordis.patch.yml` (official `@deepseek-ai/dsh-agent-preset` + `dsh-reversume`)!
  const tmpHomeA = mkdtempSync(join(tmpdir(), 'reversume-dsh-loader-a-'));
  const prevDshHome = process.env.DSH_HOME;
  process.env.DSH_HOME = tmpHomeA;
  const ctxA = new Context();
  try {
    ctxA.baseUrl = pathToFileURL(dshPkgPath).href;
    ctxA.provide('dshHomePath', dshHomePath);
    await ctxA.plugin(Loader);
    await ctxA.loader.root.update(buildBaseHostEntries(tmpHomeA));
    await ctxA.loader.await();

    const regA = ctxA.get('agentPresets');
    assert.ok(regA, 'AgentPresetRegistry must be active');

    // 7a. Exact reproduction of the reported runtime error when preset is absent
    await assert.rejects(
      () => regA.resolve('reversume-advisor'),
      (err) => {
        assert.equal(err.code, 'agent-preset/not-found');
        assert.match(err.message, /Unknown agent preset: reversume-advisor/);
        return true;
      },
    );

    // 7b. Apply `cordis.patch.yml` (pointing `dsh-reversume` row to our freshly built host entry)
    const patchEntries = loadOverlayPatches('dsh', join(PACKAGE_ROOT, 'cordis.patch.yml'));
    const composed = composeEntries([[{ insert: buildBaseHostEntries(tmpHomeA) }], patchEntries]).map((row) =>
      row.name === 'dsh-reversume' ? { ...row, name: hostIndexUrl } : row,
    );
    const Group = (await import(pathToFileURL(req.resolve('@deepseek-ai/cordis-plugin-group')).href)).default;
    ctxA.loader.builtins.group = Group;

    await ctxA.loader.root.update(composed);
    await ctxA.loader.await();

    // IMMEDIATELY after `ctx.loader.await()` (zero setTimeout!), all 3 presets MUST be registered & healthy
    const listedA = await regA.list();
    assert.deepEqual(
      listedA.map((p) => p.id),
      ['reversume-advisor', 'reversume-grill', 'reversume-editor'],
    );
    for (const row of listedA) {
      assert.equal(row.broken, undefined, `Preset ${row.id} must have 0 row audit problems, got: ${row.broken}`);
    }

    // Verify `compositionInventory()` and `inspectCompositions()` report 0 leaked services and active rows
    const inventory = await regA.compositionInventory();
    assert.equal(inventory.length, 3);
    for (const item of inventory) {
      assert.equal(item.broken, undefined);
      const enabledRows = item.rows.filter((r) => r.enabled === true);
      assert.ok(enabledRows.length >= 14, `Expected full standard agent capability stack in ${item.id}`);
      for (const r of enabledRows) {
        assert.equal(r.fiberState, 2, `Row ${r.entryId} (${r.moduleName}) in ${item.id} must be active (state 2)`);
      }
    }
    const inspected = regA.inspectCompositions();
    assert.equal(inspected.length, 3);
    for (const comp of inspected) {
      assert.deepEqual(comp.leakedServices, [], `Preset ${comp.id} must leak zero services to root realm`);
    }

    // 7c. Create live Agent sessions for ALL 3 specialist presets & verify tools, skills, prompt, and tool execution
    const wsDir = join(tmpHomeA, 'candidate-workspace');
    mkdirSync(wsDir, { recursive: true });

    for (const [presetId, expectedSkill, expectedPersona] of [
      ['reversume-advisor', 'reversume-advisor', '逆向简历 · 评估专家'],
      ['reversume-grill', 'reversume-grill', '逆向简历 · 拷问专家'],
      ['reversume-editor', 'reversume-editor', '逆向简历 · 修改专家'],
    ]) {
      const resolved = await regA.resolve(presetId);
      assert.equal(resolved.id, presetId);
      assert.equal(resolved.broken, undefined);

      const { agent } = await ctxA.agents.create({
        sessionId: brandString(`session-${presetId}`),
        agentOptions: { provider: 'deepseek', model: 'deepseek-chat' },
        meta: { cwd: wsDir, agentPreset: presetId },
        setup: async (agentCtx) => {
          installModelSelection(agentCtx);
          await regA.mount(agentCtx, presetId);
        },
      });

      assert.equal(regA.composedPreset(agent.ctx), presetId);
      assert.ok(agent.ctx.get('agentLoop'), `Agent session for ${presetId} must have active agentLoop`);

      // Check standard + Reversume tools are visible in the Agent's scope (`schemas(agent)` passes the Agent scope)
      const toolSchemas = agent.ctx.get('tools').schemas(agent);
      const toolNames = toolSchemas.map((t) => t.name);
      for (const expectedTool of [
        'reversume_xplib_query',
        'reversume_xplib_upsert',
        'reversume_jd_manage',
        'reversume_write_typst',
        'reversume_import_doc',
        'skill',
        'ask_user_question',
        'read',
        'write',
        'edit',
        'todo_write',
      ]) {
        assert.ok(
          toolNames.includes(expectedTool),
          `Preset ${presetId} agent must expose tool "${expectedTool}", got: ${toolNames.join(', ')}`,
        );
      }

      // Check all 4 bundled Reversume skills are visible in the Agent's scope
      const skills = await agent.ctx.get('skills').list({ scope: agent });
      const skillNames = skills.map((s) => s.name);
      assert.ok(skillNames.includes(expectedSkill));
      assert.ok(skillNames.includes('reversume-typst-author'));

      // Check assembled SystemPrompt renders the specialist persona without variable errors
      const assembled = await agent.ctx.get('systemPrompt').assemble({
        scope: agent,
      });
      const renderedPrompt = renderPrompt({
        ...assembled,
        variables: { ...assembled.variables, model: 'deepseek-chat' },
      });
      assert.match(renderedPrompt, new RegExp(expectedPersona));
      assert.match(renderedPrompt, new RegExp(expectedSkill));

      // Execute a real Reversume tool directly inside the mounted Agent session context
      const xplibTool = agent.ctx
        .get('tools')
        .definitions()
        .find((d) => d.name === 'reversume_xplib_query');
      assert.ok(xplibTool);
      const toolOut = await xplibTool.execute(
        {},
        {
          callId: `call-${presetId}`,
          signal: new AbortController().signal,
          agent,
        },
      );
      assert.equal(toolOut.ok, true);
    }
  } finally {
    await ctxA.fiber.dispose();
    if (prevDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevDshHome;
    rmSync(tmpHomeA, { recursive: true, force: true });
  }

  // Mode B: Direct `dsh-reversume` mount (without `cordis.patch.yml` `@deepseek-ai/dsh-agent-preset` rows,
  // and WITHOUT pre-populating `ctx.loader.builtins.group`) MUST ALSO register all 3 presets synchronously
  // before `ctx.loader.await()` returns, with 0 `cordis:group` audit problems!
  const tmpHomeB = mkdtempSync(join(tmpdir(), 'reversume-dsh-loader-b-'));
  process.env.DSH_HOME = tmpHomeB;
  const ctxB = new Context();
  try {
    ctxB.baseUrl = pathToFileURL(dshPkgPath).href;
    ctxB.provide('dshHomePath', dshHomePath);
    await ctxB.plugin(Loader);
    await ctxB.loader.root.update([
      ...buildBaseHostEntries(tmpHomeB),
      { id: 'dsh-reversume', name: hostIndexUrl },
    ]);
    await ctxB.loader.await();

    const regB = ctxB.get('agentPresets');
    const listedB = await regB.list();
    assert.deepEqual(
      listedB.map((p) => ({ id: p.id, broken: p.broken })),
      [
        { id: 'reversume-advisor', broken: undefined },
        { id: 'reversume-grill', broken: undefined },
        { id: 'reversume-editor', broken: undefined },
      ],
    );
  } finally {
    await ctxB.fiber.dispose();
    if (prevDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevDshHome;
    rmSync(tmpHomeB, { recursive: true, force: true });
  }
});

test('8. Client ensureDshRoleSession retries transient agent-preset/not-found, enriches stale-host errors, and avoids workspaceId+cwd conflict', async () => {
  const { bridgeMod } = sharedBuild;

  // 8a. Transient `agent-preset/not-found` on first attempt succeeds on retry and never sends both workspaceId & cwd
  const payloads = [];
  let createCalls = 0;
  const mockSessionsRecover = {
    async create(opts) {
      payloads.push(opts);
      createCalls += 1;
      if (createCalls === 1) {
        const err = new Error('session create failed: agent-preset/not-found: Unknown agent preset: reversume-advisor');
        err.rpcError = { code: 'agent-preset/not-found', message: 'Unknown agent preset: reversume-advisor' };
        throw err;
      }
      return 'session-advisor-recovered';
    },
    retain(id) {
      return {
        sessionId: id,
        ready: Promise.resolve(),
        binding: { session: { getSnapshot: () => ({ removed: false }) } },
        release() {},
      };
    },
  };

  const recovered = await bridgeMod.ensureDshRoleSession({
    sessions: mockSessionsRecover,
    roleId: 'reversume-advisor',
    workspaceId: 'ws-123',
    cwd: '/tmp/should-not-also-be-sent-with-workspaceId',
  });
  assert.equal(recovered.sessionId, 'session-advisor-recovered');
  assert.equal(recovered.created, true);
  assert.equal(createCalls, 2);
  assert.deepEqual(payloads[0], { workspaceId: 'ws-123', agentPreset: 'reversume-advisor' });
  assert.equal('cwd' in payloads[0], false, 'Must not send both workspaceId and cwd to SessionCommandController.create');

  // 8b. Persistent `agent-preset/not-found` surfaces actionable restart guidance
  const mockSessionsStale = {
    async create() {
      const err = new Error('session create failed: agent-preset/not-found: Unknown agent preset: reversume-advisor');
      err.rpcError = { code: 'agent-preset/not-found', message: 'Unknown agent preset: reversume-advisor' };
      throw err;
    },
    retain() {
      throw new Error('unreachable');
    },
  };

  await assert.rejects(
    () =>
      bridgeMod.ensureDshRoleSession({
        sessions: mockSessionsStale,
        roleId: 'reversume-advisor',
        cwd: '/tmp/ws',
      }),
    /请重启 dsh web 进程/,
  );
});

test('9. reversume_application_manage tool & buildInterviewRetroDraft manage funnel metrics and retro prompts', async () => {
  const { toolsMod, placeholdersMod } = sharedBuild;
  const workspaceDir = mkdtempSync(join(tmpdir(), 'reversume-app-tool-ws-'));
  const { services, cleanup } = await createTestHostServices(workspaceDir);

  try {
    const toolMap = new Map();
    const fakeCtx = {
      tools: {
        register(def) {
          toolMap.set(def.name, def);
          return () => toolMap.delete(def.name);
        },
      },
    };
    toolsMod.registerReversumeTools(fakeCtx, services);
    const appTool = toolMap.get('reversume_application_manage');
    assert.ok(appTool, 'reversume_application_manage must be registered');

    const execCtx = {
      callId: 'call-app-1',
      signal: new AbortController().signal,
      agent: { cwd: workspaceDir },
    };

    const store = services.resolveWorkspace(workspaceDir);
    const submitted = store.saveVersion('v0.1-starter', '= 候选人', { versionTag: 'v0.1' });
    store.saveVersion('v0.1-starter', '= 新修订', { versionTag: 'v0.2' });

    // 1. Save with markAppliedNow
    const saved = await appTool.execute(
      {
        action: 'save',
        id: 'app-xinghai-fe',
        company: '星海互联科技',
        roleTitle: '前端研发实习生',
        pool: 'practice',
        versionId: 'v0.1-starter',
        revisionId: submitted.revisionId,
        versionTag: 'v0.1',
        channel: '实习僧',
        markAppliedNow: true,
      },
      execCtx,
    );
    assert.equal(saved.ok, true);
    assert.equal(saved.application.status, 'applied');
    assert.equal(saved.application.revisionId, submitted.revisionId);
    assert.ok(saved.application.appliedAt);
    assert.equal(saved.application.timeline.length, 1);
    assert.equal(saved.application.timeline[0].stage, '已投递');
    assert.equal(saved.application.timeline[0].note, '使用版本 v0.1');

    // 2. Advance to interviewing stage
    const advanced = await appTool.execute(
      {
        action: 'advance',
        id: 'app-xinghai-fe',
        status: 'interviewing',
        interviewStage: '二面',
        nextInterviewAt: '2026-04-20 14:30',
        note: '系统设计追问了弱网协同冲突解决策略',
      },
      execCtx,
    );
    assert.equal(advanced.ok, true);
    assert.equal(advanced.application.status, 'interviewing');
    assert.equal(advanced.application.interviewStage, '二面');
    assert.equal(advanced.application.timeline.length, 2);

    // 3. List funnel metrics
    const listed = await appTool.execute({ action: 'list' }, execCtx);
    assert.equal(listed.ok, true);
    assert.equal(listed.funnel.total, 1);
    assert.equal(listed.funnel.appliedCount, 1);
    assert.equal(listed.funnel.interviewCount, 1);
    assert.equal(listed.funnel.byPool.practice, 1);
    assert.equal(listed.funnel.interviewRate, 1);

    // 4. The retro prompt uses the submitted revision, with a fallback question for unpinned records.
    const retroDraft = placeholdersMod.buildInterviewRetroDraft({
      ...advanced.application,
      versionId: 'resume-fe',
      revisionId: 'rev-archived',
    });
    assert.match(retroDraft, /星海互联科技/);
    assert.match(retroDraft, /前端研发实习生/);
    assert.match(retroDraft, /v0\.1/);
    assert.match(retroDraft, /versionId: resume-fe/);
    assert.match(retroDraft, /revisionId: rev-archived/);
    assert.ok(retroDraft.includes('reversume_write_typst({"action":"read_revision","id":"resume-fe","revisionId":"rev-archived"})'));
    assert.match(retroDraft, /二面/);
    assert.match(retroDraft, /弱网协同冲突解决策略/);

    const unpinnedRetro = placeholdersMod.buildInterviewRetroDraft({
      ...advanced.application,
      versionId: undefined,
      versionTag: undefined,
      revisionId: undefined,
    });
    assert.match(unpinnedRetro, /请先让我补充实际投递的成稿/);
    assert.match(unpinnedRetro.split('\n')[0], /尚未固定修订/);
    assert.doesNotMatch(unpinnedRetro, /read_revision|revisionId:/);

    const closed = await appTool.execute({
      action: 'save',
      id: 'app-never-submitted',
      company: '另一家公司',
      roleTitle: '前端研发实习生',
      status: 'rejected',
    }, execCtx);
    assert.equal(closed.funnel.total, 2);
    assert.equal(closed.funnel.appliedCount, 1);
    assert.equal(closed.funnel.interviewRate, 1);
    await appTool.execute({ action: 'delete', id: 'app-never-submitted' }, execCtx);

    // 5. Delete
    const deleted = await appTool.execute({ action: 'delete', id: 'app-xinghai-fe' }, execCtx);
    assert.equal(deleted.ok, true);
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.applications.length, 0);
  } finally {
    cleanup();
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});
