// Login session on the frontend.
// The backend rejects API calls without a valid token, so every axios request gets
// "Authorization: Bearer <token>" automatically, and a 401 sends the user back to login.
import axios from "axios";
import { io } from "socket.io-client";

const TOKEN_KEY = "authToken";
const ROLE_KEY = "authRole";
const EXPIRES_KEY = "authExpiresAt";
const SESSION_KEYS = [
  TOKEN_KEY,
  ROLE_KEY,
  EXPIRES_KEY,
  "isAdmin",
  "adminEmail",
  "isDriver",
  "vehicleId",
  "staffcode",
  "driverInfo"
];

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
};

export const getToken = () => {
  const token = read(TOKEN_KEY);
  const expiresAt = read(EXPIRES_KEY);
  if (!token) return null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) return null;
  return token;
};

export const getRole = () => (getToken() ? read(ROLE_KEY) : null);

export const saveSession = ({ token, expiresAt, role }) => {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(ROLE_KEY, role);
    if (expiresAt) localStorage.setItem(EXPIRES_KEY, expiresAt);
  } catch (_) {
    /* storage blocked — the user will need to log in again next time */
  }
};

export const clearSession = () => {
  SESSION_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch (_) {
      /* ignore */
    }
  });
};

/** Headers for fetch() calls. */
export const authHeaders = (extra = {}) => {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
};

/** For URLs the browser opens directly (iframe, img, new tab). Only works on routes the backend allows. */
export const withToken = (url) => {
  const token = getToken();
  if (!token) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
};

/**
 * Socket.IO connection that sends the login token (the server rejects sockets without one).
 * The token is read on every (re)connect, so a fresh login is picked up automatically.
 */
export const connectSocket = (url, options = {}) =>
  io(url, {
    transports: ["websocket", "polling"],
    ...options,
    auth: (cb) => cb({ token: getToken() })
  });

let installed = false;

export const installAuthInterceptors = () => {
  if (installed) return;
  installed = true;

  axios.interceptors.request.use((config) => {
    const token = getToken();
    if (token && !config.headers?.Authorization) {
      config.headers = { ...(config.headers || {}), Authorization: `Bearer ${token}` };
    }
    return config;
  });

  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error.response?.status;
      const url = String(error.config?.url || "");
      // A driver signed in with a temporary password must change it first (server finding F3).
      if (status === 403 && error.response?.data?.code === "PASSWORD_CHANGE_REQUIRED") {
        if (window.location.pathname !== "/driver-change-password") {
          window.location.assign("/driver-change-password");
        }
        return Promise.reject(error);
      }
      if (status === 401 && !url.endsWith("/login")) {
        clearSession();
        const path = window.location.pathname;
        if (path !== "/" && path !== "/login") {
          window.location.assign("/login?expired=1");
        }
      }
      return Promise.reject(error);
    }
  );
};
