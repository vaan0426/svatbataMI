import "server-only";

// Входът на сайта — само на сървъра. Виж CONTRACT в отчета на основата.
export {
  currentPath,
  getAccessToken,
  getSession,
  getSessionState,
  hasRefreshCookie,
  redirectIfSignedIn,
  requireUser,
  requireUserState,
  SessionUnavailableError,
  toSession,
  type Session,
  type SessionState,
} from "./session";
export { clearSessionCookies, setSessionCookies, signIn, signInDemo, signOut } from "./auth";
export { firstPageFor } from "./firstPage";
export { safeNext } from "./safeNext";
export { isSameOrigin, rejectCrossOrigin } from "./origin";
export {
  ACCESS_COOKIE,
  ACCESS_MAX_AGE,
  REFRESH_COOKIE,
  REFRESH_MAX_AGE,
  accessCookieOptions,
  clearedCookieOptions,
  refreshCookieOptions,
} from "./cookies";
