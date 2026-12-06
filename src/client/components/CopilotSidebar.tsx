import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { WorkspaceStateResponse } from "../../shared/api-types.js";
import {
  REVERSUME_SPECIALIST_ROLES,
  ROLE_QUICK_PROMPT_TEMPLATES,
  type DraftTemplateContext,
  type QuickPromptTemplate,
  type ReversumeSpecialistRoleId,
} from "../../shared/placeholders.js";
import {
  ensureDshRoleSession,
  subscribeSessionTurnSettled,
  useLiveDshServices,
  writeDshSessionDraft,
  type DshSessionRefLike,
} from "../dsh-bridge.js";
import { createRoleSessionGuard } from "../role-session-guard.js";
import { Icon, cx, type IconName } from "./ui.js";

/** Opt-in diagnostics: `localStorage.setItem("reversume:debug","1")` then reload. */
function diag(msg: string, roleId: string, extra?: Record<string, unknown>) {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem("reversume:debug") === "1") {
      console.debug(`[reversume:copilot] ${msg}`, roleId, extra ?? "");
    }
  } catch {
    /* ignore */
  }
}

export interface PendingDraftRequest {
  seq: number;
  roleId: ReversumeSpecialistRoleId;
  text: string;
}

interface StandaloneMessage {
  id: string;
  sender: "user" | "system";
  text: string;
  time: string;
}

export interface CopilotSidebarProps {
  cwd: string | undefined;
  workspaceId: string | undefined;
  workspace: WorkspaceStateResponse | undefined;
  activeRole: ReversumeSpecialistRoleId;
  onSelectRole: (roleId: ReversumeSpecialistRoleId) => void;
  pendingDraftRequest: PendingDraftRequest | null;
  onConsumedDraftRequest: (seq: number) => void;
  draftContext: DraftTemplateContext;
  onCollapse: () => void;
  onPersistRoleSession: (roleId: ReversumeSpecialistRoleId, sessionId: string) => void;
  onAssistantTurnSettled: () => void;
  renderNativeConversation?: (reference: DshSessionRefLike) => ReactNode;
}

const ROLE_ICONS: Record<ReversumeSpecialistRoleId, IconName> = {
  "reversume-advisor": "compass",
  "reversume-grill": "flame",
  "reversume-editor": "wand",
};

function nowHm(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function CopilotSidebar({
  cwd,
  workspaceId,
  workspace,
  activeRole,
  onSelectRole,
  pendingDraftRequest,
  onConsumedDraftRequest,
  draftContext,
  onCollapse,
  onPersistRoleSession,
  onAssistantTurnSettled,
  renderNativeConversation,
}: CopilotSidebarProps) {
  const liveDsh = useLiveDshServices();
  const isLiveDsh = Boolean(liveDsh.sessions && renderNativeConversation);

  const [promptsExpanded, setPromptsExpanded] = useState(true);
  const [ensuringRole, setEnsuringRole] = useState<ReversumeSpecialistRoleId | null>(null);
  const [sessionError, setSessionError] = useState<string | undefined>();
  const [activeRefState, setActiveRefState] = useState<{
    roleId: ReversumeSpecialistRoleId;
    reference: DshSessionRefLike;
  } | null>(null);

  /* Standalone mode state (shares exact role switcher, quick-prompt chips, and per-role draft state) */
  const [draftByRole, setDraftByRole] = useState<Record<ReversumeSpecialistRoleId, string>>({
    "reversume-advisor": "",
    "reversume-grill": "",
    "reversume-editor": "",
  });
  const [messagesByRole, setMessagesByRole] = useState<
    Record<ReversumeSpecialistRoleId, StandaloneMessage[]>
  >({
    "reversume-advisor": [],
    "reversume-grill": [],
    "reversume-editor": [],
  });

  const guardRef = useRef(createRoleSessionGuard<ReversumeSpecialistRoleId>());
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const retainedRefs = useRef<Partial<Record<ReversumeSpecialistRoleId, DshSessionRefLike>>>({});
  const queuedNativeDrafts = useRef<Partial<Record<ReversumeSpecialistRoleId, string>>>({});
  const standaloneInputRef = useRef<HTMLTextAreaElement | null>(null);
  const nativeHostRef = useRef<HTMLDivElement | null>(null);
  const [composerPortalTarget, setComposerPortalTarget] = useState<HTMLElement | null>(null);

  const roleMeta = useMemo(
    () => REVERSUME_SPECIALIST_ROLES.find((r) => r.id === activeRole) ?? REVERSUME_SPECIALIST_ROLES[0],
    [activeRole],
  );
  const quickTemplates = ROLE_QUICK_PROMPT_TEMPLATES[activeRole];

  // Release any retained live DSH session references on unmount or workspace switch
  useEffect(() => {
    return () => {
      for (const ref of Object.values(retainedRefs.current)) {
        ref?.release?.();
      }
      retainedRefs.current = {};
    };
  }, [cwd]);

  const applyDraftToRole = useCallback(
    (roleId: ReversumeSpecialistRoleId, text: string, focusComposer = true) => {
      setDraftByRole((prev) => ({ ...prev, [roleId]: text }));

      if (isLiveDsh) {
        const ref = retainedRefs.current[roleId];
        if (ref?.sessionId) {
          const ok = writeDshSessionDraft(ref.sessionId, text);
          if (!ok) {
            queuedNativeDrafts.current[roleId] = text;
          } else {
            // Follow-up frame ensures freshly mounted Lexical contentEditable reflects focus & text
            requestAnimationFrame(() => {
              writeDshSessionDraft(ref.sessionId, text);
            });
          }
        } else {
          queuedNativeDrafts.current[roleId] = text;
        }
        return;
      }

      if (focusComposer) {
        requestAnimationFrame(() => {
          const el = standaloneInputRef.current;
          if (!el) return;
          el.focus();
          el.setSelectionRange(text.length, text.length);
          el.scrollTop = 0;
        });
      }
    },
    [isLiveDsh],
  );

  // Consume external draft injection requests (from Onboarding completion / Undecided branch / Studio actions)
  useEffect(() => {
    if (!pendingDraftRequest) return;
    const { seq, roleId, text } = pendingDraftRequest;
    if (roleId !== activeRole) {
      onSelectRole(roleId);
    }
    applyDraftToRole(roleId, text, true);
    onConsumedDraftRequest(seq);
  }, [pendingDraftRequest, activeRole, onSelectRole, applyDraftToRole, onConsumedDraftRequest]);

  // Ensure live DSH session for the active specialist role
  const ensureActiveSession = useCallback(
    async (roleId: ReversumeSpecialistRoleId, forceNew = false) => {
      if (!liveDsh.sessions) return;
      const guard = guardRef.current;
      const token = guard.begin(roleId, forceNew);
      if (token === null) {
        diag("ensure skipped (in flight)", roleId);
        return;
      }
      diag("ensure start", roleId, { forceNew });

      try {
        if (!forceNew && retainedRefs.current[roleId]) {
          const cached = retainedRefs.current[roleId]!;
          setActiveRefState((curr) =>
            curr?.roleId === roleId && curr.reference === cached ? curr : { roleId, reference: cached },
          );
          const ws = workspaceRef.current;
          if (ws?.initialized && ws.profile?.roleSessions?.[roleId] !== cached.sessionId) {
            if (guard.shouldPersist(roleId, cached.sessionId)) onPersistRoleSession(roleId, cached.sessionId);
          }
          const pendingText = queuedNativeDrafts.current[roleId];
          if (pendingText !== undefined) {
            delete queuedNativeDrafts.current[roleId];
            requestAnimationFrame(() => {
              writeDshSessionDraft(cached.sessionId, pendingText);
            });
          }
          return;
        }

        if (forceNew) {
          // Unmount the native slot from the old reference BEFORE releasing it.
          const old = retainedRefs.current[roleId];
          delete retainedRefs.current[roleId];
          setActiveRefState((curr) => (curr?.roleId === roleId ? null : curr));
          if (old) {
            // Release after the native slot has certainly unmounted (commit + paint + settle).
            setTimeout(() => {
              try {
                old.release?.();
              } catch {
                /* already released */
              }
            }, 600);
          }
        }

        const ws = workspaceRef.current;
        const persistedId = forceNew ? undefined : ws?.profile?.roleSessions?.[roleId];
        setEnsuringRole(roleId);
        setSessionError(undefined);
        const { sessionId, reference } = await ensureDshRoleSession({
          sessions: liveDsh.sessions,
          roleId,
          existingSessionId: persistedId,
          workspaceId,
          cwd: ws?.cwd ?? cwd,
          forceNew,
        });
        if (!guard.isCurrent(roleId, token)) {
          diag("ensure superseded; releasing", roleId, { sessionId });
          reference.release?.();
          return;
        }
        retainedRefs.current[roleId] = reference;
        setActiveRefState({ roleId, reference });
        diag("ensure done", roleId, { sessionId, forceNew });

        if (sessionId !== persistedId && guard.shouldPersist(roleId, sessionId)) {
          onPersistRoleSession(roleId, sessionId);
        }

        const pendingText = queuedNativeDrafts.current[roleId];
        if (pendingText !== undefined) {
          delete queuedNativeDrafts.current[roleId];
          writeDshSessionDraft(sessionId, pendingText);
          requestAnimationFrame(() => {
            writeDshSessionDraft(sessionId, pendingText);
          });
        }
      } catch (err) {
        setSessionError(err instanceof Error ? err.message : String(err));
      } finally {
        guard.end(roleId, token);
        setEnsuringRole((curr) => (curr === roleId ? null : curr));
      }
    },
    // workspace is read through `workspaceRef` so profile writes never re-trigger this callback.
    [liveDsh.sessions, workspaceId, cwd, onPersistRoleSession],
  );

  useEffect(() => {
    if (!isLiveDsh) return;
    void ensureActiveSession(activeRole, false);
  }, [isLiveDsh, activeRole, ensureActiveSession]);

  // Subscribe to turn completion across both slot-level hook & direct session binding
  useEffect(() => {
    if (!isLiveDsh) return;
    const activeSessionId = activeRefState?.reference.sessionId;
    const offSlot = subscribeSessionTurnSettled((settledId) => {
      if (!activeSessionId || settledId === activeSessionId) {
        onAssistantTurnSettled();
      }
    });

    const sessionFace = activeRefState?.reference.binding?.session;
    let wasRunning = Boolean(sessionFace?.getSnapshot?.()?.running);
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const syncRunningState = () => {
      const nowRunning = Boolean(sessionFace?.getSnapshot?.()?.running);
      if (nowRunning && !pollTimer) {
        // Gentle poll while a specialist tool turn is running so live A4 preview updates mid-turn too
        pollTimer = setInterval(() => {
          onAssistantTurnSettled();
        }, 2400);
      } else if (!nowRunning && pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (wasRunning && !nowRunning) {
        onAssistantTurnSettled();
      }
      wasRunning = nowRunning;
    };

    syncRunningState();
    const offFace = sessionFace?.subscribe?.(syncRunningState);

    return () => {
      offSlot();
      offFace?.();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [isLiveDsh, activeRefState, onAssistantTurnSettled]);

  // Locate native `[data-composer-seat]` inside DSH `ConversationContent` so Quick Prompt chips sit right above DSH InputBar
  useEffect(() => {
    if (!isLiveDsh) {
      setComposerPortalTarget(null);
      return;
    }
    const host = nativeHostRef.current;
    if (!host) {
      setComposerPortalTarget(null);
      return;
    }

    let slotDiv: HTMLDivElement | null = null;
    const attachIfPresent = () => {
      const seat = host.querySelector<HTMLElement>("[data-composer-seat]");
      if (!seat) {
        if (slotDiv) {
          slotDiv.remove();
          slotDiv = null;
        }
        setComposerPortalTarget(null);
        return;
      }
      if (!slotDiv || slotDiv.parentElement !== seat) {
        slotDiv?.remove();
        slotDiv = document.createElement("div");
        slotDiv.className = "rvs-copilot-portal-prompts";
        seat.insertBefore(slotDiv, seat.firstChild);
        setComposerPortalTarget(slotDiv);
      }
    };

    attachIfPresent();
    const mo = new MutationObserver(() => attachIfPresent());
    mo.observe(host, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      slotDiv?.remove();
      setComposerPortalTarget(null);
    };
  }, [isLiveDsh, activeRefState?.reference.sessionId]);

  const handleResetRoleSession = () => {
    if (isLiveDsh) {
      void ensureActiveSession(activeRole, true);
      return;
    }
    setMessagesByRole((prev) => ({ ...prev, [activeRole]: [] }));
    setDraftByRole((prev) => ({ ...prev, [activeRole]: "" }));
    if (workspace?.profile?.roleSessions?.[activeRole]) {
      onPersistRoleSession(activeRole, `local-${activeRole}-${Date.now().toString(36)}`);
    }
  };

  const handlePickTemplate = (tpl: QuickPromptTemplate) => {
    const built = tpl.buildDraft(draftContext);
    applyDraftToRole(activeRole, built, true);
  };

  const handleStandaloneSend = () => {
    const text = (draftByRole[activeRole] ?? "").trim();
    if (!text) return;
    const userMsg: StandaloneMessage = {
      id: `m-${Date.now()}-u`,
      sender: "user",
      text,
      time: nowHm(),
    };
    const replyMsg: StandaloneMessage = {
      id: `m-${Date.now()}-s`,
      sender: "system",
      text: `已向「${roleMeta.label}」提交指令。在完整 DSH 客户端运行环境中，该会话绑定内置预设 \`${roleMeta.id}\` 并直接读写当前 .reversume 工作区。`,
      time: nowHm(),
    };
    setMessagesByRole((prev) => ({
      ...prev,
      [activeRole]: [...prev[activeRole], userMsg, replyMsg],
    }));
    setDraftByRole((prev) => ({ ...prev, [activeRole]: "" }));
  };

  const handleStandaloneKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleStandaloneSend();
    }
  };

  const quickPromptsBar = (
    <div className="rvs-copilot-prompts" data-copilot-quick-prompts="">
      <div className="rvs-copilot-prompts-head">
        <button
          type="button"
          className="rvs-copilot-prompts-toggle"
          onClick={() => setPromptsExpanded((v) => !v)}
          aria-expanded={promptsExpanded}
        >
          <Icon name="spark" size={11} />
          <span>快捷提问模板 · {roleMeta.label}</span>
          <Icon name="chevron" size={11} className={promptsExpanded ? undefined : "rvs-rot"} />
        </button>
        <span className="rvs-muted" style={{ fontSize: 10.5 }}>
          点击填入草稿，可修改后发送
        </span>
      </div>
      {promptsExpanded && (
        <div className="rvs-copilot-chip-list">
          {quickTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="rvs-copilot-tpl-chip"
              title={tpl.summary}
              onClick={() => handlePickTemplate(tpl)}
              data-copilot-template={tpl.id}
            >
              <Icon name="arrowRight" size={11} />
              <span>{tpl.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const currentMessages = messagesByRole[activeRole] ?? [];
  const currentDraft = draftByRole[activeRole] ?? "";
  const activeReference =
    activeRefState?.roleId === activeRole ? activeRefState.reference : retainedRefs.current[activeRole];

  return (
    <aside className="rvs-copilot" data-reversume-copilot="" data-copilot-role={activeRole}>
      {/* 1. 3-Specialist Flat Switcher Header (ONLY our 3 built-in roles) */}
      <div className="rvs-copilot-head">
        <div className="rvs-copilot-tabs" role="tablist" aria-label="逆向简历 AI 专家角色">
          {REVERSUME_SPECIALIST_ROLES.map((role) => {
            const active = role.id === activeRole;
            return (
              <button
                key={role.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={cx("rvs-copilot-tab", active && "is-active")}
                onClick={() => onSelectRole(role.id)}
                data-copilot-role-tab={role.id}
              >
                <Icon name={ROLE_ICONS[role.id]} size={13} />
                <span>{role.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="rvs-icon-btn rvs-icon-btn-sm"
          title="收起 AI 助手侧栏，最大化编辑与 A4 预览空间"
          aria-label="收起 AI 助手侧栏"
          onClick={onCollapse}
          data-copilot-collapse=""
        >
          <Icon name="panelClose" size={14} />
        </button>
      </div>

      {/* Active Specialist 1-line Description + Session Reset */}
      <div className="rvs-copilot-rolebar">
        <span className="rvs-badge rvs-badge-brand">{roleMeta.badge}</span>
        <span className="rvs-copilot-roledesc" title={roleMeta.description}>
          {roleMeta.description}
        </span>
        <button
          type="button"
          className="rvs-icon-btn rvs-icon-btn-sm"
          title={`重置「${roleMeta.label}」对话并开启新会话`}
          aria-label={`重置${roleMeta.label}对话`}
          onClick={handleResetRoleSession}
          data-copilot-reset=""
        >
          <Icon name="reset" size={12.5} />
        </button>
      </div>

      {/* 2. Conversation Body: Live DSH Native Slot OR Faithful Standalone Shell */}
      {isLiveDsh ? (
        <div className="rvs-copilot-native-wrap" ref={nativeHostRef} data-copilot-mode="native">
          {sessionError && (
            <div className="rvs-banner rvs-banner-err">
              <Icon name="error" size={13} />
              <span style={{ flex: 1 }}>创建专家会话失败：{sessionError}</span>
              <button
                type="button"
                className="rvs-btn rvs-btn-sm"
                onClick={() => void ensureActiveSession(activeRole, true)}
              >
                重试
              </button>
            </div>
          )}

          <div className="rvs-copilot-native-host">
            {activeReference ? (
              renderNativeConversation!(activeReference)
            ) : (
              <div className="rvs-copilot-loading">
                <Icon name="loader" size={16} className="rvs-spin" />
                <span>
                  正在连接「{roleMeta.label}」会话
                  {ensuringRole ? "…" : ""}
                </span>
              </div>
            )}
          </div>

          {composerPortalTarget
            ? createPortal(quickPromptsBar, composerPortalTarget)
            : quickPromptsBar}
        </div>
      ) : (
        <div className="rvs-copilot-standalone" data-copilot-mode="standalone">
          <div className="rvs-copilot-feed rvs-scroll" data-copilot-feed="">
            {currentMessages.length === 0 ? (
              <div className="rvs-copilot-welcome">
                <div className="rvs-copilot-welcome-icon">
                  <Icon name={ROLE_ICONS[activeRole]} size={18} />
                </div>
                <div className="rvs-copilot-welcome-title">
                  {roleMeta.label} · {roleMeta.badge}
                </div>
                <p className="rvs-copilot-welcome-desc">{roleMeta.description}</p>
                <div className="rvs-copilot-context-card">
                  <div className="rvs-row" style={{ justifyContent: "space-between" }}>
                    <span className="rvs-muted">当前绑定上下文</span>
                    <span className="rvs-badge">实时同步</span>
                  </div>
                  <div className="rvs-copilot-ctx-row">
                    <Icon name="user" size={12} />
                    <span className="rvs-ellipsis">
                      {draftContext.profile?.name
                        ? `${draftContext.profile.name} · ${draftContext.profile.school || "未填院校"} · ${draftContext.profile.currentGrade || "在校生"}`
                        : "待完成引导建档"}
                    </span>
                  </div>
                  <div className="rvs-copilot-ctx-row">
                    <Icon name="matrix" size={12} />
                    <span className="rvs-ellipsis">
                      {draftContext.activeJd
                        ? `${draftContext.activeJd.company ? `${draftContext.activeJd.company} · ` : ""}${draftContext.activeJd.title}（${draftContext.activeJd.pool === "protected" ? "保护池" : "练兵池"}）`
                        : "尚未选定目标岗位 JD"}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rvs-copilot-msgs">
                {currentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cx("rvs-copilot-msg", msg.sender === "user" ? "is-user" : "is-assistant")}
                  >
                    <div className="rvs-copilot-msg-meta">
                      <span>{msg.sender === "user" ? "你" : roleMeta.label}</span>
                      <span>{msg.time}</span>
                    </div>
                    <div className="rvs-copilot-msg-bubble">{msg.text}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {quickPromptsBar}

          <div className="rvs-copilot-composer" data-copilot-composer="">
            <textarea
              ref={standaloneInputRef}
              className="rvs-copilot-input"
              rows={currentDraft.includes("\n") ? 6 : 3}
              value={currentDraft}
              onChange={(e) => {
                const nextValue = e.currentTarget.value;
                setDraftByRole((prev) => ({ ...prev, [activeRole]: nextValue }));
              }}
              onKeyDown={handleStandaloneKeyDown}
              placeholder={`向${roleMeta.label}提问，或点击上方快捷提问模板生成草稿…`}
              aria-label={`${roleMeta.label}对话输入框`}
              data-copilot-composer-input=""
            />
            <div className="rvs-copilot-composer-foot">
              <span className="rvs-muted" style={{ fontSize: 11 }}>
                预设 <span className="rvs-mono">{roleMeta.id}</span> · Enter 发送 / Shift+Enter 换行
              </span>
              <button
                type="button"
                className="rvs-btn rvs-btn-primary rvs-btn-sm"
                disabled={currentDraft.trim().length === 0}
                onClick={handleStandaloneSend}
                data-copilot-send=""
              >
                <Icon name="send" size={11.5} />
                <span>发送</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
