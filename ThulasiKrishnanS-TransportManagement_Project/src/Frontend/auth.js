// Sign-in session on the frontend (finding F5).
// The server keeps the session and puts its ID in an HttpOnly cookie that page scripts cannot
// read, so nothing secret is stored here. Every API call sends that cookie, and adds the
// X-TMS-Client header the server requires for changes (another site cannot add it).
// The session ends after 30 minutes without use, after 8 hours, or at sign-out; a 401 from
// the server sends the user back to the login page.
import axios from "axios";
import { io } from "socket.io-client";
import { API_URL } from "./config";

const ROLE_KEY = "authRole";
const EXPIRES_KEY = "authExpiresAt";
// Stored by versions before F5; removed so an old token does not stay in the browser.
const OLD_TOKEN_KEY = "authToken";
const CLIENT_HEADER = { "X-TMS-Client": "web" };
const SESSION_KEYS = [
  OLD_TOKEN_KEY,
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

const remove = (key) => {
  try {
    localStorage.removeItem(key);
  } catch (_) {
    /* storage blocked: nothing to remove */
  }
};

export const removeStoredToken = () => remove(OLD_TOKEN_KEY);

/**
 * The signed-in role, for choosing which screens to show. It is only a hint: the server checks
 * the session on every request, and a 401 brings the user back to login.
 */
export const getRole = () => {
  const role = read(ROLE_KEY);
  const expiresAt = read(EXPIRES_KEY);
  if (!role) return null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) return null;
  return role;
};

/** Remember who signed in (role and latest end time only; the session itself is in the cookie). */
export const saveSession = ({ expiresAt, role }) => {
  removeStoredToken();
  try {
    localStorage.setItem(ROLE_KEY, role);
    if (expiresAt) localStorage.setItem(EXPIRES_KEY, expiresAt);
  } catch (_) {
    /* storage blocked: the screens will ask the user to log in again */
  }
};

/** Forget the local sign-in details (does not contact the server; see signOut). */
export const clearSession = () => {
  SESSION_KEYS.forEach(remove);
};

/** Options for fetch() calls to the API: send the cookie and the client header. */
export const apiFetchOptions = (options = {}) => ({
  ...options,
  credentials: "include",
  headers: { ...(options.headers || {}), ...CLIENT_HEADER }
});

/** Socket.IO connection; the browser sends the session cookie with the handshake. */
export const connectSocket = (url, options = {}) =>
  io(url, {
    transports: ["websocket", "polling"],
    ...options,
    withCredentials: true
  });

/** Sign out: end the session on the server, then forget the local details. */
export const signOut = async (requestOptions = {}) => {
  try {
    await axios.post(`${API_URL}/api/auth/logout`, {}, requestOptions);
  } catch (error) {
    // The local details are cleared anyway; the server session ends by itself within 30 minutes.
    console.error("Sign-out request failed:", error.message);
  }
  clearSession();
};

let installed = false;

export const installAuthInterceptors = () => {
  if (installed) return;
  installed = true;
  removeStoredToken();

  axios.interceptors.request.use((config) => {
    config.withCredentials = true;
    config.headers = config.headers || {};
    if (typeof config.headers.set === "function") config.headers.set("X-TMS-Client", "web");
    else config.headers["X-TMS-Client"] = "web";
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
