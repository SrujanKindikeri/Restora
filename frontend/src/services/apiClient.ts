const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Short-lived access token is kept strictly in memory (never localStorage).
// Long-lived refresh token is managed via HttpOnly cookie by the backend.
let inMemoryAccessToken: string | null = null;

export const tokenStorage = {
  getAccess: () => inMemoryAccessToken,
  setAccess: (access: string | null) => {
    inMemoryAccessToken = access;
  },
  clear: () => {
    inMemoryAccessToken = null;
  },
};

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh/`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          tokenStorage.clear();
          return null;
        }
        const data = await res.json();
        if (data.access) {
          tokenStorage.setAccess(data.access as string);
          return data.access as string;
        }
        return null;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOnUnauthorized = true
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const access = tokenStorage.getAccess();
  if (access) {
    headers.set("Authorization", `Bearer ${access}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: "include",
    headers,
  });

  if (response.status === 401 && retryOnUnauthorized) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      return apiRequest<T>(path, options, false);
    }
  }

  if (!response.ok) {
    let message = "Request failed. Please try again.";
    try {
      const errData = await response.json();
      if (typeof errData?.detail === "string") {
        message = errData.detail;
      } else if (typeof errData === "object" && errData !== null) {
        const firstVal = Object.values(errData)[0];
        if (Array.isArray(firstVal) && typeof firstVal[0] === "string") {
          message = firstVal[0];
        }
      }
    } catch {
      // Ignore JSON parse errors
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}
