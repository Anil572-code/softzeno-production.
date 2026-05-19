export const AUTH_TOKEN_KEY = "softzeno_access_token";
export const AUTH_USER_KEY = "softzeno_user";
type JwtPayload = {
  exp?: number;
  iat?: number;
  sub?: string;
  email?: string;
  role?: string;
  businessId?: string;
};
export function getStoredToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(AUTH_TOKEN_KEY);
}
export function setStoredToken(token: string) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}
export function clearAuthSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.clear();
}
export function decodeJwtPayload(token: string): JwtPayload | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const normalizedPayload = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = window.atob(normalizedPayload);
    return JSON.parse(decoded) as JwtPayload;
  } catch {
    return null;
  }
}
export function isTokenExpired(token: string) {
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return true;
  const nowInSeconds = Math.floor(Date.now() / 1000);
  const safetyBufferSeconds = 30;
  return payload.exp <= nowInSeconds + safetyBufferSeconds;
}
export function forceLogout() {
  clearAuthSession();
  if (typeof window !== "undefined") {
    window.location.href = "/login";
  }
}
export function requireValidStoredToken() {
  const token = getStoredToken();
  if (!token) {
    forceLogout();
    return null;
  }
  if (isTokenExpired(token)) {
    forceLogout();
    return null;
  }
  return token;
}
