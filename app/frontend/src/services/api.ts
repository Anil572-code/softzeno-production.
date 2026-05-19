import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  forceLogout,
  isTokenExpired,
} from "./auth-session";
import type { ApiErrorResponse, AuthUser, LoginResponse } from "../types";
const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:5000";
export class ApiError extends Error {
  status: number;
  details?: ApiErrorResponse;
  constructor(message: string, status: number, details?: ApiErrorResponse) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}
export const authStorage = {
  tokenKey: AUTH_TOKEN_KEY,
userKey: AUTH_USER_KEY,
  getToken() {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(this.tokenKey);
  },
  setToken(token: string) {
    localStorage.setItem(this.tokenKey, token);
  },
  removeToken() {
    localStorage.removeItem(this.tokenKey);
  },
  getUser(): AuthUser | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(this.userKey);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      localStorage.removeItem(this.userKey);
      return null;
    }
  },
  setUser(user: AuthUser) {
    localStorage.setItem(this.userKey, JSON.stringify(user));
  },
  removeUser() {
    localStorage.removeItem(this.userKey);
  },
  clear() {
    this.removeToken();
    this.removeUser();
  },
};
function normalizeErrorMessage(payload: ApiErrorResponse | null) {
  if (!payload?.message) return "Something went wrong";
  if (Array.isArray(payload.message)) {
    return payload.message.join(", ");
  }
  return payload.message;
}
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = authStorage.getToken();
  if (token && isTokenExpired(token)) {
  forceLogout();
  throw new ApiError("Session expired. Please login again.", 401);
}
  const headers: Record<string, string> = {
  "Content-Type": "application/json",
};

if (options.headers) {
  const optionHeaders = new Headers(options.headers);

  optionHeaders.forEach((value, key) => {
    headers[key] = value;
  });
}

if (token) {
  headers.Authorization = `Bearer ${token}`;
}
  
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (response.status === 401) {
  forceLogout();
  throw new ApiError("Session expired. Please login again.", 401);
}
  if (!response.ok) {
    let payload: ApiErrorResponse | null = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new ApiError(
      normalizeErrorMessage(payload),
      response.status,
      payload || undefined,
    );
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}
export const api = {
  login(email: string, password: string) {
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  me() {
    return apiRequest<AuthUser>("/auth/me", {
      method: "GET",
    });
  },
  logout() {
    authStorage.clear();
  },
};
