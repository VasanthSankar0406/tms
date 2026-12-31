// Finding F5 (owner approved 2026-12-29): the sign-in session lives in an HttpOnly cookie set by
// the server. The page must not keep a token anywhere a script can read it, must not put one in
// a URL, sends the cookie with every API call, adds the X-TMS-Client header the server requires
// for changes, and signs out on the server.
import axios from "axios";
import { io } from "socket.io-client";
import * as auth from "./auth";

jest.mock("socket.io-client", () => ({ io: jest.fn(() => ({ on: jest.fn() })) }));

const sent = [];
const adapter = (config) => {
  sent.push(config);
  return Promise.resolve({ data: { success: true }, status: 200, statusText: "OK", headers: {}, config });
};

beforeAll(() => auth.installAuthInterceptors());
beforeEach(() => {
  sent.length = 0;
  localStorage.clear();
});

test("saving a session keeps no token in browser storage", () => {
  auth.saveSession({ token: "should-not-be-kept", expiresAt: new Date(Date.now() + 60000).toISOString(), role: "admin" });
  const everything = JSON.stringify({ ...localStorage });
  expect(everything).not.toContain("should-not-be-kept");
  expect(auth.getRole()).toBe("admin");
});

test("a token left in storage by the old version is removed", () => {
  localStorage.setItem("authToken", "old-token-value");
  auth.installAuthInterceptors();
  auth.removeStoredToken();
  expect(localStorage.getItem("authToken")).toBeNull();
});

test("API calls send the cookie and the X-TMS-Client header, and no Authorization header", async () => {
  localStorage.setItem("authToken", "old-token-value");
  await axios.post("http://localhost:5000/api/x", {}, { adapter });
  const config = sent[0];
  expect(config.withCredentials).toBe(true);
  expect(config.headers["X-TMS-Client"]).toBe("web");
  expect(config.headers.Authorization).toBeUndefined();
});

test("fetch() options include the cookie and the header, and no Authorization header", () => {
  const options = auth.apiFetchOptions({ method: "POST", headers: { "Content-Type": "application/json" } });
  expect(options.credentials).toBe("include");
  expect(options.headers["X-TMS-Client"]).toBe("web");
  expect(options.headers["Content-Type"]).toBe("application/json");
  expect(options.headers.Authorization).toBeUndefined();
});

test("live updates connect with the cookie, not with a token", () => {
  auth.connectSocket("http://localhost:5000", { timeout: 5000 });
  const options = io.mock.calls[0][1];
  expect(options.withCredentials).toBe(true);
  expect(options.auth).toBeUndefined();
  expect(options.query).toBeUndefined();
});

test("no helper puts a token in a URL any more", () => {
  expect(auth.withToken).toBeUndefined();
});

test("signing out ends the session on the server and clears local details", async () => {
  auth.saveSession({ expiresAt: new Date(Date.now() + 60000).toISOString(), role: "driver" });
  localStorage.setItem("staffcode", "TEST-D01");
  await auth.signOut({ adapter });
  expect(sent[0].method).toBe("post");
  expect(sent[0].url).toMatch(/\/api\/auth\/logout$/);
  expect(sent[0].withCredentials).toBe(true);
  expect(localStorage.getItem("staffcode")).toBeNull();
  expect(auth.getRole()).toBeNull();
});
