import { useCallback, useEffect, useRef, useState } from "react";
import type { CompileReport, VersionDraft, VersionMeta } from "../shared/schema.js";
import { parseVisualConfig } from "../shared/typst-blocks.js";
import { ApiError, errorMessage, type ReversumeApi } from "./api.js";
import { useDebouncedEffect } from "./components/ui.js";
import type { ActiveDocState, ToastTone } from "./context.js";

type SaveOptions = { strict: boolean; silent?: boolean };

function isReadOnly(meta: VersionMeta): boolean {
  return Boolean(meta.readOnly || meta.isSnapshot);
}

function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

export async function canOpenSavedCopy(
  source: ActiveDocState,
  getDocument: () => ActiveDocState | null,
  writeBackup: (doc: ActiveDocState) => Promise<VersionDraft | null>,
): Promise<boolean> {
  if (getDocument() !== source) return false;
  if (source.code === source.savedCode) return true;
  const backup = await writeBackup(source);
  return Boolean(backup) && getDocument() === source;
}

export function useVersionDraft(
  api: ReversumeApi,
  versionId: string | undefined,
  toast: (message: string, tone?: ToastTone) => void,
  upsertVersionMeta: (meta: VersionMeta) => void,
) {
  const [doc, setDoc] = useState<ActiveDocState | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string>();
  const [report, setReport] = useState<CompileReport>();
  const [lastGood, setLastGood] = useState<{ svgs: string[]; redacted: boolean }>();
  const [compiling, setCompiling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftConflict, setDraftConflict] = useState(false);
  const docRef = useRef<ActiveDocState | null>(null);
  const backups = useRef(new Map<string, VersionDraft>());
  const activeId = useRef(versionId);
  activeId.current = versionId;
  const compiled = useRef<ActiveDocState | null>(null);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const action = useRef(false);
  const refreshSequence = useRef(0);
  const backupError = useRef<string>();

  const replaceDoc = useCallback((next: ActiveDocState | null) => {
    docRef.current = next;
    setDoc(next);
  }, []);

  const getDocument = useCallback(() => {
    const current = docRef.current;
    return current?.id === activeId.current ? current : null;
  }, []);

  const enqueue = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const result = pending.current.then(operation, operation);
    pending.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  const applyReport = useCallback((value: CompileReport, code: string) => {
    setReport(value);
    if (value.ok && value.svgs.length) {
      setLastGood({ svgs: value.svgs, redacted: parseVisualConfig(code).redactMode });
    }
  }, []);

  const readDocument = useCallback(async (id: string, draft: VersionDraft | null, signal?: AbortSignal) => {
    const head = await api.readVersion(id, signal);
    const base = draft && draft.sourceRevisionId !== head.meta.revisionId
      ? await api.readVersion(id, signal, draft.sourceRevisionId)
      : head;
    const committed: ActiveDocState = {
      id,
      code: base.typstCode,
      savedCode: base.typstCode,
      meta: { ...head.meta, revisionId: base.meta.revisionId },
    };
    return { committed, report: base.compileReport, conflict: base !== head };
  }, [api]);

  const installDocument = useCallback((
    result: Awaited<ReturnType<typeof readDocument>>,
    draft: VersionDraft | null,
  ) => {
    const { committed } = result;
    if (draft) backups.current.set(committed.id, draft);
    else backups.current.delete(committed.id);
    compiled.current = committed;
    setDraftConflict(result.conflict);
    setLastGood(undefined);
    applyReport(result.report, committed.code);
    replaceDoc(draft ? { ...committed, code: draft.typstCode } : committed);
  }, [applyReport, replaceDoc]);

  useEffect(() => {
    const ctrl = new AbortController();
    replaceDoc(null);
    compiled.current = null;
    backupError.current = undefined;
    setReport(undefined);
    setLastGood(undefined);
    setDocError(undefined);
    setDraftConflict(false);
    setDocLoading(!!versionId);
    if (!versionId) return;
    api.getDraft(versionId, ctrl.signal)
      .then(async ({ draft }) => {
        const result = await readDocument(versionId, draft, ctrl.signal);
        if (!ctrl.signal.aborted && activeId.current === versionId) installDocument(result, draft);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setDocError(errorMessage(err));
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setDocLoading(false);
      });
    return () => ctrl.abort();
  }, [api, installDocument, readDocument, replaceDoc, versionId]);

  const writeBackup = useCallback(async (current: ActiveDocState) => {
    if (isReadOnly(current.meta) || !current.meta.revisionId) return null;
    const backup = backups.current.get(current.id);
    const token = backup?.token ?? null;
    if (current.code === current.savedCode && !current.meta.draftOnly) {
      if (backup) {
        await api.discardDraft(current.id, undefined, token);
        backups.current.delete(current.id);
      }
      return null;
    }
    if (current.code === current.savedCode && !backup) return null;
    if (backup?.typstCode === current.code && backup.sourceRevisionId === current.meta.revisionId) return backup;
    const result = await api.saveDraft({
      id: current.id,
      sourceRevisionId: current.meta.revisionId,
      typstCode: current.code,
      expectedDraftToken: token,
    });
    if (result.draft) backups.current.set(current.id, result.draft);
    return result.draft;
  }, [api]);

  const prepareCopySwitch = useCallback(
    (source: ActiveDocState) => enqueue(() => canOpenSavedCopy(source, getDocument, writeBackup)),
    [enqueue, getDocument, writeBackup],
  );

  const checkpoint = useCallback(() => {
    void enqueue(async () => {
      const current = getDocument();
      if (!current || action.current) return;
      await writeBackup(current);
      backupError.current = undefined;
    }).catch((err) => {
      const message = errorMessage(err);
      if (isConflict(err)) setDraftConflict(true);
      if (backupError.current !== message) {
        backupError.current = message;
        toast(`草稿备份失败：${message}`, "warn");
      }
    });
  }, [enqueue, getDocument, toast, writeBackup]);

  useDebouncedEffect(checkpoint, [doc?.id, doc?.code, doc?.savedCode, doc?.meta.revisionId], 350);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") checkpoint();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const current = getDocument();
      if (current && current.code !== current.savedCode && current.code !== backups.current.get(current.id)?.typstCode) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("beforeunload", onBeforeUnload);
      checkpoint();
    };
  }, [checkpoint, getDocument]);

  const refreshDocument = useCallback(async (head?: VersionMeta) => {
    const start = getDocument();
    if (!start || action.current) return;
    const sequence = ++refreshSequence.current;
    const before = backups.current.get(start.id);
    const isCurrent = () =>
      sequence === refreshSequence.current &&
      getDocument() === start &&
      backups.current.get(start.id) === before &&
      !action.current;
    const { draft } = await api.getDraft(start.id);
    if (!isCurrent()) return;
    const headChanged = head?.revisionId !== undefined && head.revisionId !== start.meta.revisionId;
    const draftChanged = draft?.token !== before?.token;
    if (!headChanged && !draftChanged) {
      if (head && head.updatedAt !== start.meta.updatedAt) replaceDoc({ ...start, meta: head });
      return;
    }
    const dirty = start.code !== start.savedCode;
    const localChanges = dirty && start.code !== before?.typstCode;
    const competingDraft = dirty && draftChanged && draft && draft.previousToken !== before?.token;
    if (localChanges || competingDraft) {
      setDraftConflict(true);
      return;
    }
    const result = await readDocument(start.id, draft);
    if (!isCurrent()) return;
    if (start.code !== start.savedCode && !draft && result.committed.code !== start.code) {
      setDraftConflict(true);
      return;
    }
    installDocument(result, draft);
  }, [api, getDocument, installDocument, readDocument, replaceDoc]);

  useEffect(() => {
    const current = getDocument();
    if (!current || current.id !== versionId) return;
    if (compiled.current?.id === current.id && compiled.current.code === current.code) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setCompiling(true);
      void api.saveVersion({ id: current.id, typstCode: current.code, dryRun: true }, ctrl.signal)
        .then((result) => {
          if (!ctrl.signal.aborted && getDocument()?.code === current.code) {
            compiled.current = current;
            applyReport(result.compileReport, current.code);
          }
        })
        .catch((err) => {
          if (!ctrl.signal.aborted) toast(`预览编译请求失败：${errorMessage(err)}`, "error");
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setCompiling(false);
        });
    }, 240);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
      setCompiling(false);
    };
  }, [api, applyReport, doc?.id, doc?.code, getDocument, toast, versionId]);

  const setCode = useCallback((code: string) => {
    const current = getDocument();
    if (current && !isReadOnly(current.meta) && current.code !== code) replaceDoc({ ...current, code });
  }, [getDocument, replaceDoc]);

  const publish = useCallback(async (options: SaveOptions): Promise<ActiveDocState | null> => {
    const current = getDocument();
    if (!current || action.current) return null;
    if (current.code === current.savedCode && !current.meta.draftOnly) return current;
    if (isReadOnly(current.meta) || !current.meta.revisionId) return null;
    action.current = true;
    setSaving(true);
    try {
      return await enqueue(async () => {
        const backup = await writeBackup(current);
        const result = await api.saveVersion({
          id: current.id,
          typstCode: current.code,
          sourceRevisionId: current.meta.revisionId,
          expectedDraftToken: backup?.token ?? null,
          strictGate: options.strict,
        });
        if (!result.saved) {
          if (!options.silent) toast("保存未通过校验，草稿已保留。", "warn");
          return null;
        }
        backups.current.delete(current.id);
        const committed = { ...current, savedCode: current.code, meta: result.meta };
        const latest = getDocument();
        if (latest?.id === current.id) {
          replaceDoc({ ...committed, code: latest.code });
          setDraftConflict(false);
          if (latest.code === current.code) {
            compiled.current = committed;
            applyReport(result.compileReport, current.code);
          }
        }
        upsertVersionMeta(result.meta);
        if (!options.silent) toast("已保存版本", "success");
        return committed;
      });
    } catch (err) {
      if (isConflict(err)) setDraftConflict(true);
      if (!options.silent) toast(`保存失败：${errorMessage(err)}`, "error");
      return null;
    } finally {
      action.current = false;
      setSaving(false);
      checkpoint();
    }
  }, [api, applyReport, checkpoint, enqueue, getDocument, replaceDoc, toast, upsertVersionMeta, writeBackup]);

  const persist = useCallback(async (options: SaveOptions) => Boolean(await publish(options)), [publish]);

  const settleCleanDraft = useCallback(async () => {
    await enqueue(async () => {
      const current = getDocument();
      if (current && current.code === current.savedCode && backups.current.has(current.id)) {
        try {
          await writeBackup(current);
        } catch (err) {
          if (!isConflict(err)) throw err;
        }
      }
    });
  }, [enqueue, getDocument, writeBackup]);

  const discardChanges = useCallback(async (versionId: string) => {
    if (action.current) return false;
    action.current = true;
    setSaving(true);
    try {
      return await enqueue(async () => {
        const current = getDocument();
        if (current?.id !== versionId) return false;
        try {
          await api.discardDraft(versionId, undefined, backups.current.get(versionId)?.token ?? null);
        } catch (err) {
          if (!isConflict(err)) throw err;
          toast("已保留其他会话中的草稿。", "info");
        }
        backups.current.delete(current.id);
        replaceDoc({ ...current, code: current.savedCode });
        setDraftConflict(false);
        return true;
      });
    } catch (err) {
      toast(`无法清除旧草稿：${errorMessage(err)}`, "error");
      return false;
    } finally {
      action.current = false;
      setSaving(false);
    }
  }, [api, enqueue, getDocument, replaceDoc, toast]);

  const active = doc?.id === versionId ? doc : null;
  const activeReport = active ? report : undefined;
  const pendingRedaction = active && parseVisualConfig(active.code).redactMode && !lastGood?.redacted;
  const shownSvgs = active && !pendingRedaction ? lastGood?.svgs ?? [] : [];
  return {
    doc: active, getDocument, docLoading, docError, setCode, report: activeReport,
    shownSvgs, stale: !!active && compiled.current?.code !== active.code && shownSvgs.length > 0
      || !!activeReport && !activeReport.ok && shownSvgs.length > 0,
    compiling, saving, dirty: !!active && active.code !== active.savedCode, draftConflict,
    persist, discardChanges, refreshDocument, settleCleanDraft, prepareCopySwitch,
  };
}
