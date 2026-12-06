/**
 * dsh-reversume client plugin:
 *
 * Single clean entry in DSH's Left Sidebar (`sidebar.panellist` + `main` slot `dsh-reversume`),
 * hosting the 3-column Reversume Studio Workspace:
 *   1. Guided Onboarding Wizard (mandatory first JD + Boss直聘/实习僧/牛客/官网 guide + undecided branch)
 *   2. Workspace Pane (`Editor / XP Lib / JD Matrix`) + Full-Height Live A4 Paper Preview
 *   3. Embedded Copilot-Style Native DSH Conversation Sidebar (`评估专家` | `拷问专家` | `修改专家`)
 */
import type { ReactNode } from "react";
import { StudioApp } from "./components/StudioApp.js";
import { ReversumeArtwork } from "./components/icons.js";
import {
  COPILOT_CONVERSATION_SLOT,
  CopilotConversationSlotPanel,
  EMBEDDED_CONVERSATION_FACTORY_OPTIONS,
  setLiveDshServices,
  type DshConversationServiceLike,
  type DshSessionRefLike,
  type DshSessionsListStateLike,
  type DshSessionsServiceLike,
  type DshWorkspacesSnapshotLike,
  type RenderFactorySlotFnLike,
  type RenderSlotFnLike,
  type SessionProviderComponentLike,
} from "./dsh-bridge.js";
import { ensureStudioStyles } from "./studio-css.js";

export const PLUGIN_ID = "dsh-reversume";
export const PANEL_ID = "dsh-reversume";
const STUDIO_TITLE = "逆向简历";

type Disposer = () => void;

export interface DshSlotStandardProps {
  sessionId?: string;
  useSessions?: <T>(selector: (state: DshSessionsListStateLike) => T) => T;
  useWorkspaces?: <T>(selector: (state: DshWorkspacesSnapshotLike) => T) => T;
  SessionProvider?: SessionProviderComponentLike;
  renderSlot?: RenderSlotFnLike;
  renderFactorySlot?: RenderFactorySlotFnLike;
}

interface ClientContext {
  effect(fn: () => Disposer | void, label?: string): unknown;
  get?: <T = unknown>(name: string) => T | undefined;
  inject?: (deps: string[], callback: (subCtx: ClientContext) => void) => unknown;
  sessions?: DshSessionsServiceLike;
  conversation?: DshConversationServiceLike;
  slots: {
    inject(name: string, fn: () => Disposer): Disposer;
    register(
      options: {
        name: string;
        id?: string;
        key?: string;
        order?: number;
        label?: () => string;
        children?: Record<string, { kind: "single" | "list" | "keyed" | "chain"; scope: "root" | "session" | "session-maybe" }>;
        [extra: string]: unknown;
      },
      component: unknown,
    ): Disposer;
  };
}

/** `slots` is strictly required at apply time; `sessions` and `conversation` bind reactively via `get` / `inject`. */
export const inject = ["slots"];

function getOptionalService<T>(ctx: ClientContext, key: "sessions" | "conversation"): T | undefined {
  if (typeof ctx.get === "function") return ctx.get<T>(key);
  return ctx[key] as T | undefined;
}

function resolveCurrentSession(
  state: DshSessionsListStateLike | undefined,
  explicitId?: string,
): { id?: string; cwd?: string } {
  if (!state?.byId) return {};
  if (explicitId && state.byId[explicitId]) {
    const s = state.byId[explicitId]!;
    return { id: explicitId, cwd: s.cwd };
  }
  if (state.selectedId && state.byId[state.selectedId]) {
    const s = state.byId[state.selectedId]!;
    return { id: state.selectedId, cwd: s.cwd };
  }
  const mainRetained = Object.values(state.byId).find((s) => (s?.retainedBy?.mainView ?? 0) > 0);
  if (mainRetained) return { id: mainRetained.id, cwd: mainRetained.cwd };
  return {};
}

function useActiveWorkspaceContext(props: DshSlotStandardProps): {
  cwd: string | undefined;
  workspaceId: string | undefined;
  hasSession: boolean;
} {
  const { sessionId, useSessions, useWorkspaces } = props;
  const info = useSessions
    ? useSessions((state) => {
        const found = resolveCurrentSession(state, sessionId);
        return `${found.id ?? ""}\n${found.cwd ?? ""}`;
      })
    : `${sessionId ?? ""}\n`;
  const nl = info.indexOf("\n");
  const activeId = info.slice(0, nl);
  const rawCwd = info.slice(nl + 1).trim();
  const cwd = rawCwd || undefined;

  const workspaceId = useWorkspaces
    ? useWorkspaces((ws) => {
        if (!ws?.items?.length) return undefined;
        if (activeId) {
          const bySession = ws.items.find((w) => w.sessionIds?.includes(activeId));
          if (bySession && (!cwd || !bySession.cwd || bySession.cwd === cwd)) {
            return bySession.workspaceId;
          }
        }
        if (cwd) {
          const byCwd = ws.items.find((w) => w.cwd === cwd);
          return byCwd?.workspaceId;
        }
        return ws.items[0]?.workspaceId;
      })
    : undefined;

  return { cwd, workspaceId, hasSession: Boolean(activeId || sessionId) };
}

/** Left-sidebar global panel icon (`sidebar.panellist`). */
export function ReversumeSidebarIcon({ size = 16 }: { size?: number; active?: boolean }) {
  return <ReversumeArtwork size={size} />;
}

export { StudioApp };

/**
 * Client plugin body: registers ONLY the native Left Sidebar panel (`sidebar.panellist` + `main` key `dsh-reversume`)
 * and its embedded Copilot conversation child slot (`dsh-reversume.copilot.conversation`).
 */
export function apply(ctx: ClientContext): void {
  ensureStudioStyles();

  // Sync optional live DSH session & conversation services (Cordis Proxy-safe)
  const syncServicesFrom = (sourceCtx: ClientContext) => {
    const sessions = getOptionalService<DshSessionsServiceLike>(sourceCtx, "sessions");
    const conversation = getOptionalService<DshConversationServiceLike>(sourceCtx, "conversation");
    setLiveDshServices({
      ...(sessions ? { sessions } : {}),
      ...(conversation ? { conversation } : {}),
    });
  };

  syncServicesFrom(ctx);

  if (typeof ctx.inject === "function") {
    ctx.inject(["sessions", "conversation"], (subCtx) => {
      subCtx.effect(() => {
        setLiveDshServices({
          sessions: getOptionalService<DshSessionsServiceLike>(subCtx, "sessions") ?? subCtx.sessions,
          conversation: getOptionalService<DshConversationServiceLike>(subCtx, "conversation") ?? subCtx.conversation,
        });
        return () => {
          setLiveDshServices({ sessions: undefined, conversation: undefined });
        };
      }, "dsh-reversume.live-conversation-services");
    });
  }

  function MainStudioPanel(props: DshSlotStandardProps) {
    const { cwd, workspaceId, hasSession } = useActiveWorkspaceContext(props);
    const { SessionProvider, renderSlot, renderFactorySlot } = props;

    const renderNativeConversation =
      SessionProvider && renderSlot
        ? (reference: DshSessionRefLike): ReactNode => (
            <SessionProvider key={reference.sessionId} session={reference}>
              {renderSlot(COPILOT_CONVERSATION_SLOT, {})}
            </SessionProvider>
          )
        : renderFactorySlot
          ? (reference: DshSessionRefLike): ReactNode =>
              renderFactorySlot(
                "conversation.content",
                {
                  sessionId: reference.sessionId,
                  variant: "embedded",
                  phase: "active",
                  hero: false,
                },
                EMBEDDED_CONVERSATION_FACTORY_OPTIONS,
              )
          : undefined;

    return (
      <StudioApp
        cwd={cwd}
        workspaceId={workspaceId}
        hasSession={hasSession}
        renderNativeConversation={renderNativeConversation}
      />
    );
  }

  ctx.effect(
    () =>
      ctx.slots.inject("main", () =>
        ctx.slots.register(
          {
            name: "main",
            key: PANEL_ID,
            children: {
              [COPILOT_CONVERSATION_SLOT]: {
                kind: "single",
                scope: "session",
              },
            },
          },
          MainStudioPanel,
        ),
      ),
    "dsh-reversume.main-panel",
  );

  ctx.effect(
    () =>
      ctx.slots.inject(COPILOT_CONVERSATION_SLOT, () =>
        ctx.slots.register({ name: COPILOT_CONVERSATION_SLOT }, CopilotConversationSlotPanel),
      ),
    "dsh-reversume.copilot-conversation",
  );

  ctx.effect(
    () =>
      ctx.slots.inject("sidebar.panellist", () =>
        ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: 25,
            label: () => STUDIO_TITLE,
          },
          ReversumeSidebarIcon,
        ),
      ),
    "dsh-reversume.sidebar-entry",
  );
}
