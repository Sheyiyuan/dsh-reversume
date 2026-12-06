/**
 * Loop / race guard for the Copilot role-session lifecycle.
 *
 * Root cause of the "reset conversation" freeze: `ensureActiveSession` was re-run by an effect
 * whenever `workspace.profile.roleSessions` changed, so (a) a reset that was still creating a
 * session raced a second ensure using the stale persisted id, and (b) the cached branch kept
 * re-persisting a session id that disagreed with the profile, ping-ponging profile writes and
 * re-renders. This guard serialises work per role and de-duplicates persist calls.
 */
export interface RoleSessionGuard<R extends string> {
  /** Try to start work for a role; returns a token, or null when a run is already in flight. */
  begin(role: R, forceNew: boolean): number | null;
  /** Finish the run identified by the token. */
  end(role: R, token: number): void;
  /** True when the token is still the latest run for the role. */
  isCurrent(role: R, token: number): boolean;
  /** True while a run is in flight for the role. */
  busy(role: R): boolean;
  /** True when this (role, sessionId) pair has not been persisted yet; records it. */
  shouldPersist(role: R, sessionId: string): boolean;
}

export function createRoleSessionGuard<R extends string>(): RoleSessionGuard<R> {
  let seq = 0;
  const inflight = new Map<R, number>();
  const persisted = new Map<R, string>();
  return {
    begin(role, forceNew) {
      if (inflight.has(role) && !forceNew) return null;
      seq += 1;
      inflight.set(role, seq);
      return seq;
    },
    end(role, token) {
      if (inflight.get(role) === token) inflight.delete(role);
    },
    isCurrent(role, token) {
      return inflight.get(role) === token;
    },
    busy(role) {
      return inflight.has(role);
    },
    shouldPersist(role, sessionId) {
      if (persisted.get(role) === sessionId) return false;
      persisted.set(role, sessionId);
      return true;
    },
  };
}
