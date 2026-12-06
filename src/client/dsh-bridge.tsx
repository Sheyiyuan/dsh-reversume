import { useEffect, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import type { ReversumeSpecialistRoleId } from "../shared/placeholders.js";

export const COPILOT_CONVERSATION_SLOT = "dsh-reversume.copilot.conversation";
export const COPILOT_RETAIN_SOURCE = "reversumeCopilot";

export interface DshSessionSnapshotLike {
  readonly sessionId?: string;
  readonly running?: boolean;
  readonly removed?: boolean;
  readonly blank?: boolean;
  readonly openState?: "cold" | "loading" | "open" | "error" | string;
  readonly promptAttempted?: boolean;
  readonly awaitingFirstTurn?: boolean;
  readonly subagent?: {
    readonly address?: { readonly mode?: string };
    readonly parentAvailable?: boolean;
  } | null;
}

export interface DshSessionFaceLike {
  readonly sessionId?: string;
  getSnapshot?: () => DshSessionSnapshotLike;
  subscribe?: (listener: () => void) => () => void;
}

export interface DshSessionRefLike {
  readonly sessionId: string;
  readonly ready?: Promise<unknown>;
  readonly binding?: {
    readonly session?: DshSessionFaceLike;
    readonly ctx?: unknown;
  };
  release(): void;
}

export interface DshSessionsListStateLike {
  readonly phase?: string;
  readonly selectedId?: string;
  readonly byId?: Record<
    string,
    | {
        readonly id?: string;
        readonly cwd?: string;
        readonly blank?: boolean;
        readonly retainedBy?: { readonly mainView?: number; readonly [k: string]: number | undefined };
      }
    | undefined
  >;
}

export interface DshSessionsServiceLike {
  readonly list?: {
    getSnapshot: () => DshSessionsListStateLike;
    subscribe?: (listener: () => void) => () => void;
  };
  create(opts?: {
    workspaceId?: string;
    cwd?: string;
    sessionId?: string;
    agentPreset?: string;
  }): Promise<string>;
  retain(
    target: string,
    options: { readonly source: string; readonly signal?: AbortSignal },
  ): DshSessionRefLike;
  scope?: (id: string) => unknown;
  binding?: (id: string) => { readonly session?: DshSessionFaceLike; readonly ctx?: unknown } | undefined;
}

export interface DshInputShellLike {
  setDraft(text: string): void;
  focus?: () => void;
  persistDraft?: () => void;
  readonly state?: {
    getSnapshot: () => { readonly draft?: string };
    subscribe?: (listener: () => void) => () => void;
  };
}

export interface DshConversationServiceLike {
  readonly input?: {
    shell?: (sessionId: string) => DshInputShellLike;
    for?: (actx: unknown) => DshInputShellLike;
  };
}

export interface DshWorkspacesSnapshotLike {
  readonly phase?: string;
  readonly items?: ReadonlyArray<{
    readonly workspaceId: string;
    readonly cwd?: string;
    readonly sessionIds?: readonly string[];
  }>;
}

export type SessionProviderComponentLike = ComponentType<{
  session: DshSessionRefLike | undefined;
  empty?: ReactNode;
  children?: ReactNode;
}>;

export type RenderSlotFnLike = (
  name: string,
  props?: Record<string, unknown>,
  options?: Record<string, unknown>,
) => ReactNode;

export type RenderFactorySlotFnLike = (
  name: string,
  input: Record<string, unknown>,
  options?: {
    slots?: Record<string, ComponentType<any>>;
    fallback?: ReactNode;
  },
) => ReactNode;

interface LiveDshServicesState {
  sessions: DshSessionsServiceLike | undefined;
  conversation: DshConversationServiceLike | undefined;
}

let liveServices: LiveDshServicesState = {
  sessions: undefined,
  conversation: undefined,
};

const serviceListeners = new Set<() => void>();
const slotInputActionsRegistry = new Map<string, DshInputShellLike>();
const turnSettledListeners = new Set<(sessionId: string) => void>();

function emitServicesChange(): void {
  for (const listener of serviceListeners) listener();
}

export function setLiveDshServices(patch: Partial<LiveDshServicesState>): void {
  const nextSessions = "sessions" in patch ? patch.sessions : liveServices.sessions;
  const nextConv = "conversation" in patch ? patch.conversation : liveServices.conversation;
  if (nextSessions === liveServices.sessions && nextConv === liveServices.conversation) return;
  liveServices = { sessions: nextSessions, conversation: nextConv };
  emitServicesChange();
}

export function getLiveDshServices(): LiveDshServicesState {
  return liveServices;
}

export function subscribeLiveDshServices(listener: () => void): () => void {
  serviceListeners.add(listener);
  return () => serviceListeners.delete(listener);
}

export function useLiveDshServices(): LiveDshServicesState {
  return useSyncExternalStore(subscribeLiveDshServices, getLiveDshServices, getLiveDshServices);
}

export function notifySessionTurnSettled(sessionId: string): void {
  for (const fn of turnSettledListeners) fn(sessionId);
}

export function subscribeSessionTurnSettled(fn: (sessionId: string) => void): () => void {
  turnSettledListeners.add(fn);
  return () => turnSettledListeners.delete(fn);
}

/** Write plain text into a live DSH session's composer draft and focus it. */
export function writeDshSessionDraft(sessionId: string, text: string): boolean {
  const { conversation, sessions } = liveServices;
  let applied = false;

  if (typeof conversation?.input?.shell === "function") {
    try {
      const shell = conversation.input.shell(sessionId);
      shell.setDraft(text);
      shell.focus?.();
      applied = true;
    } catch {
      /* try fallback path */
    }
  }

  if (!applied && typeof conversation?.input?.for === "function" && typeof sessions?.scope === "function") {
    try {
      const actx = sessions.scope(sessionId);
      if (actx !== undefined) {
        const facade = conversation.input.for(actx);
        facade.setDraft(text);
        facade.focus?.();
        applied = true;
      }
    } catch {
      /* try slot actions fallback */
    }
  }

  const slotActions = slotInputActionsRegistry.get(sessionId);
  if (!applied && slotActions) {
    try {
      slotActions.setDraft(text);
      slotActions.persistDraft?.();
      slotActions.focus?.();
      applied = true;
    } catch {
      /* ignore */
    }
  }

  return applied;
}

const PRESET_NOT_FOUND_RETRY_DELAYS_MS = [250, 600] as const;

function isAgentPresetNotFoundError(err: unknown): boolean {
  const rpcCode = (err as { rpcError?: { code?: string } } | null)?.rpcError?.code;
  if (rpcCode === "agent-preset/not-found") return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("agent-preset/not-found") || msg.includes("Unknown agent preset:");
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new Error("Aborted"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function enrichPresetNotFoundError(err: unknown, roleId: ReversumeSpecialistRoleId): Error {
  const baseMsg = err instanceof Error ? err.message : String(err);
  if (!isAgentPresetNotFoundError(err)) {
    return err instanceof Error ? err : new Error(baseMsg);
  }
  const enriched = new Error(
    `${baseMsg}（当前运行中的 dsh web 宿主尚未加载最新专家预设 "${roleId}"，请重启 dsh web 进程后刷新重试）`,
  );
  if (err && typeof err === "object" && "rpcError" in err) {
    (enriched as Error & { rpcError?: unknown }).rpcError = (err as { rpcError?: unknown }).rpcError;
  }
  return enriched;
}

/** Ensure a valid retained DSH session exists for one of our 3 specialist roles. */
export async function ensureDshRoleSession(opts: {
  sessions: DshSessionsServiceLike;
  roleId: ReversumeSpecialistRoleId;
  existingSessionId?: string;
  workspaceId?: string;
  cwd?: string;
  forceNew?: boolean;
  signal?: AbortSignal;
}): Promise<{ sessionId: string; reference: DshSessionRefLike; created: boolean }> {
  const { sessions, roleId, existingSessionId, workspaceId, cwd, forceNew, signal } = opts;

  if (existingSessionId && !forceNew) {
    const listSnap = sessions.list?.getSnapshot?.();
    const knownMissing =
      listSnap?.phase === "ready" &&
      listSnap.byId !== undefined &&
      listSnap.byId[existingSessionId] === undefined;

    if (!knownMissing) {
      let candidateRef: DshSessionRefLike | undefined;
      try {
        candidateRef = sessions.retain(existingSessionId, {
          source: COPILOT_RETAIN_SOURCE,
          ...(signal ? { signal } : {}),
        });
        if (candidateRef.ready) {
          await candidateRef.ready;
        }
        const snap = candidateRef.binding?.session?.getSnapshot?.();
        if (snap?.removed !== true) {
          return { sessionId: existingSessionId, reference: candidateRef, created: false };
        }
        candidateRef.release();
      } catch {
        candidateRef?.release?.();
      }
    }
  }

  // `SessionCommandController.create` accepts `workspaceId` OR `cwd` (never both);
  // prefer `workspaceId` when matched, otherwise pass `cwd`.
  const createPayload = workspaceId
    ? { workspaceId, agentPreset: roleId }
    : { ...(cwd ? { cwd } : {}), agentPreset: roleId };

  let createdId: string | undefined;
  let lastCreateError: unknown;
  for (let attempt = 0; attempt <= PRESET_NOT_FOUND_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      createdId = await sessions.create(createPayload);
      break;
    } catch (err) {
      lastCreateError = err;
      const delayMs = PRESET_NOT_FOUND_RETRY_DELAYS_MS[attempt];
      if (delayMs === undefined || !isAgentPresetNotFoundError(err)) {
        throw enrichPresetNotFoundError(err, roleId);
      }
      await sleepAbortable(delayMs, signal);
    }
  }

  if (!createdId) {
    throw enrichPresetNotFoundError(lastCreateError, roleId);
  }

  const reference = sessions.retain(createdId, {
    source: COPILOT_RETAIN_SOURCE,
    ...(signal ? { signal } : {}),
  });
  try {
    if (reference.ready) {
      await reference.ready;
    }
  } catch {
    /* keep retained reference so UI can surface open error or retry */
  }
  return { sessionId: createdId, reference, created: true };
}

/** Fixed Chat view adapter for embedded `conversation.content` factory occurrences. */
function FixedChatConversationView(props: { renderSlot?: RenderSlotFnLike }) {
  if (typeof props.renderSlot !== "function") return null;
  return <>{props.renderSlot("conversation.session", { view: "chat" })}</>;
}

export const EMBEDDED_CONVERSATION_FACTORY_OPTIONS = {
  slots: {
    views: FixedChatConversationView,
  },
};

export interface CopilotConversationSlotProps {
  sessionId?: string;
  useSession?: <T>(selector: (snap: DshSessionSnapshotLike) => T) => T;
  useConversation?: <T>(selector: (snap: { activeTargets?: ReadonlySet<unknown> }) => T) => T;
  useSessions?: <T>(selector: (state: DshSessionsListStateLike) => T) => T;
  inputActions?: DshInputShellLike;
  renderFactorySlot?: RenderFactorySlotFnLike;
}

/**
 * Strict `session`-scoped slot panel mounted inside `<SessionProvider session={reference}>`.
 * Renders DSH's genuine `"conversation.content"` factory in `"embedded"` mode (`hero: false`),
 * hiding generic DSH session header / preset-selector chrome so ONLY our 3 specialist roles appear.
 */
export function CopilotConversationSlotPanel(props: CopilotConversationSlotProps) {
  const { sessionId, useSession, useSessions, inputActions, renderFactorySlot } = props;
  const session = useSession ? useSession((s) => s) : undefined;
  const summaryBlank = useSessions
    ? useSessions((s) => (sessionId ? s.byId?.[sessionId]?.blank : undefined))
    : undefined;

  useEffect(() => {
    if (!sessionId || !inputActions) return;
    slotInputActionsRegistry.set(sessionId, inputActions);
    return () => {
      if (slotInputActionsRegistry.get(sessionId) === inputActions) {
        slotInputActionsRegistry.delete(sessionId);
      }
    };
  }, [sessionId, inputActions]);

  // Watch `running: true -> false` transitions to auto-refresh Studio `/state` & A4 preview
  const running = Boolean(session?.running);
  useEffect(() => {
    if (!sessionId || !running) return;
    return () => {
      notifySessionTurnSettled(sessionId);
    };
  }, [sessionId, running]);

  if (typeof renderFactorySlot !== "function") return null;

  const settling =
    session?.openState === "loading" && summaryBlank !== true && !session?.running && !session?.promptAttempted;

  return (
    <>
      {renderFactorySlot(
        "conversation.content",
        {
          variant: "embedded",
          phase: settling ? "settling" : "active",
          hero: false,
        },
        EMBEDDED_CONVERSATION_FACTORY_OPTIONS,
      )}
    </>
  );
}
