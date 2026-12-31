# SSO readiness (IMS sign-in)

No SSO code was added. This records how ready the app is, so the SSO team can plan.

| Item | Result | Where / what remains |
| --- | --- | --- |
| One place for identity: `req.user.userId` and `req.user.role` | **Partly** | Set in one place, `src/Backend/authToken.js` (`requireAuth`), from the server session. But the fields are named `sub` (staff code or admin email), `role`, `name` and `vehicleId`, not `userId`. Routes read `req.user` in `accessPolicy.js`, `driverScope.js`, `auditLog.js`, `rateLimit.js`, `routes/auth.js`, `busLookup.js`, `emergencyRoute.js`, `feesAndFleet.js`, `privacy.js` and `route.js`. Renaming `sub` to `userId` is a small mechanical change; best done together with the SSO change. |
| `ims_user_id` column from a numbered script, never filled by matching | **No** | There is no users table: the admin is one account in `.env` (`ADMIN_EMAIL`), and drivers are in `driver` with no IMS accounts (Q2). Which table gets `ims_user_id` is a question for the SSO team (below). The next free script number is `004`. |
| Every role, and anyone who needs two | **Partly** | Roles: `admin` (transport office, one shared account) and `driver` (one per staff code, own password since F3). Students and staff have no sign-in. Nobody needs both roles as far as the code shows; the owner must confirm (Q13). |
| Who has an IMS account, by role and count | **Not verified** | Drivers: none (owner, Q2). Admin users: not known (Q13). Counts must come from the college. |
| Password code kept together | **Yes** | `src/Backend/routes/auth.js` (sign-in, change password), `authToken.js` (sessions, sign-in limits), `driverCredentials.js` (driver hashes), `scripts/hash_password.js` (admin hash). |
| One API prefix, or the present one recorded | **No (recorded)** | No single prefix: routes are mounted at `/` (`server.js` lines 126-138) and use both `/api/...` and bare paths (`/login`, `/getdrivers`, `/addFC`, ...). Full list in `02-routes.csv` (154 routes). |
| Relative paths and cookies | **Partly** | Cookie `tms_session` (HttpOnly, Secure, SameSite=Strict, path `/`). Most calls use `API_BASE_URL` from `src/Frontend/config.js`, but 6 files (10 calls) still use `http://localhost:5000` directly, e.g. `pages/VehicleMaster/FCDetails/AddFC.js` lines 22 and 50, `InsuranceDetails/AddInsurance.js`, `PermitDetails/AddPermit.js`, and the socket fallbacks in `DriverApp.js` line 216 and `StopWiseDelayMonitoring.js` line 258. These break behind any other host. |
| Reserved path words (`login`, `google-login`, `register`, `refresh`, `forgot-password`, `reset-password`, `password-reset`) and no ordinary POST ending in `/logout` | **Partly** | The app uses `POST /login` and `POST /api/auth/logout`; both belong to the password sign-in and would be replaced by SSO. `POST /api/registerDevice` contains `register` (F4: may be removed, Q6). `POST /api/bus-fees/refresh-roster` and `POST /api/bus-washing/refresh` contain `refresh`; they are ordinary data routes and may need renaming if the SSO gateway reserves that word anywhere in a path. |
| One shared handler for 401, 403 and 503 | **Partly** | `src/Frontend/auth.js` lines 115-135 (axios): 401 → back to sign-in; 403 `PASSWORD_CHANGE_REQUIRED` → change-password page. Other 403 and 503 answers are shown by each page. 3 files use `fetch()`, which this handler does not cover. |
| Routes called without a browser session | **Yes (listed)** | Public routes in `authToken.js` `PUBLIC_ROUTES` (lines 228-240): `POST /login`, `POST /api/auth/logout`, `GET /api/health`, `POST /api/registerDevice`, `POST /api/updateDeviceLocation` (GPS hardware), `GET /driver-app`, `GET /api/privacy/notice`. The driver tracking page (`/driver-app`) then uses the driver's session. |
| Node 22+ and `mysql2 ~3.25.0` | **No** | Backend `engines` is `node >=20`; the Docker build stage uses `node:18-alpine` (frontend build only); `mysql2` is `^3.12.0` in `package.json` and 3.27.0 is installed. Changing them is the SSO team's call (tests would be rerun). |
| Settings `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | **Yes** | `src/Backend/settings.js`; the server refuses to start without them (`tests/settings.test.js`). |
| All IMS reads in one read-only module | **Not applicable** | The app reads nothing from IMS yet. |
| Set-up from the README with invented data | **Partly** | `src/Backend/migrations/README.md` lists the scripts in order, and `sample_stops_R001_R004.sql` holds invented stops. No full README walk-through was tried on an empty database (no test login, Q22). |

Also unused: `src/Backend/db.js` (two separate connections; nothing requires it). It can be removed with the SSO change.

## Questions for the SSO team

1. Which identifier will IMS give (staff number, email, a numeric id), and should `req.user.userId` hold it?
2. Should admins get rows in a new users table with `ims_user_id`, replacing the single `.env` admin? Who will link the rows (never by matching names or emails)?
3. Drivers have no IMS accounts. Will they stay on the app's own password sign-in after SSO, or get IMS accounts?
4. Which path prefix will the gateway use, and must the bare routes (`/login`, `/getdrivers`, ...) move under `/api`?
5. Does the gateway reserve `refresh` or `register` anywhere in a path, or only at the end?
6. How will sign-out work: the app's `POST /api/auth/logout`, the IMS sign-out, or both?
7. Node 22 and `mysql2 ~3.25.0`: is moving down from 3.27.0 required, or is "3.25 or newer" fine?
8. Will the GPS hardware routes (if kept, Q6) and `/driver-app` stay outside SSO?
