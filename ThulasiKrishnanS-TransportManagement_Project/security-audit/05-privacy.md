# Privacy notes (S31-S36)

Branch `security-audit`. These notes come from reading the code. No real records were read or copied. Results use the audit words only: Yes / Partly / No / Not verified / Not applicable / At integration.

## 1. Personal fields and their purpose (S31)

| Where | Fields | Purpose in the code | Who can read it now |
| --- | --- | --- | --- |
| `traveller` (students, staff) | name, roll/staff number, role, year, staff type, branch, phone, city, place, stage, point, route | Bus allocation and seating (`allocation` purpose in `routes/privacy.js` line 62) | Admin only (F2; `/getTraveller` is admin-only) |
| `driver` | staff code, name, bus, door no, street, city, state, pincode, mobile, photo | Running the bus service; contacting the driver | Admin; a driver sees only the record of their own bus (`driverScope.js`) |
| `app_records` `driver_credential` | password hash, must-change flag | Driver sign-in (F3) | Nobody through the API; never returned |
| `attendance`, `student_attendance_count` | daily counts, marked by | Attendance (`attendance` purpose) | Admin; driver for their own bus |
| `bus_location`, `gps_location_history`, `device_location`, trip tables | bus and driver-device GPS | Live tracking (`tracking` purpose) | Admin; driver for their own bus; live socket only in the matching room (F30) |
| Emergency alerts (`emergency_route_requests`) | location, photo, details | Emergency alerts | Admin; the sending driver |
| `app_records` `bus_fee`, fee ledger | amounts, payments, who recorded each payment | Bus fees | Admin |
| `internship_letter`, `student_internship` | company, dates, letters | Internship / on-duty | Admin only (F33) |
| `app_records` `privacy_consent`, guardian details | consent, guardian name / relation / phone, verification note | Consent records | Admin; the person themselves through `/api/privacy/consent/me` |
| `app_records` `complaint` | complainant name, roll number, text | Complaints | Admin (F28: who may file one is open) |
| `audit_log` | user id, role, action, record ids, field **names**, address, time | Activity log (S19) | No route reads it; database only |
| `leave_requests`, `driver_queries` | driver, dates, reason, query text | Driver leave and questions | Admin; the driver for their own |

Result **Partly**: each table has a purpose in the notice, but the complaint sample rows (F27) and the guardian phone have no separate purpose line. Admin screens still receive whole rows (F16).

## 2. Notice and consent (S32)

- `GET /api/privacy/notice` is public and shows the organisation, purposes and retention text (`routes/privacy.js` lines 56-70, 79).
- The privacy contact (`contact.name`, `email`, `phone`) is **empty by default**. The admin must fill it in through `PUT /api/privacy/settings` before use.
- Consent is recorded per traveller by the admin (paper form or email), or by the signed-in person (`/api/privacy/consent/me`). Students and staff have no sign-in at present, so in practice only the admin records consent.

Result **Partly**: the notice and consent records exist; the contact is empty and the college must approve the wording (Q14 in `06-questions.md`).

## 3. Requests to see, correct or remove data (S33)

- `POST /api/privacy/requests` records a request; `PUT /api/privacy/requests/:id` (admin) closes it.
- `GET /api/privacy/export/:kind/:id` gives a copy. It is limited by role and record (`tests/privacy-export-scope.test.js`) and logged (`861acc3`).
- Correction is done in the normal edit screens. Erasure is done by hand by the admin; no automatic erasure after the retention period.

Result **Partly**.

## 4. Under-18s (S34)

First-year students can be 17. The admin consent form has `is_minor`, `needs_guardian` and guardian details with a "verified" flag (`routes/privacy.js` lines 206-213). Nothing checks age automatically; there is no date of birth field (good: not collected).

Result **Partly**: depends on the admin ticking `is_minor`. The college must say how guardian consent is checked (Q15).

## 5. Outside services (S35)

| Service | What it receives | In use? |
| --- | --- | --- |
| Gmail SMTP (`utils/emailService.js`, settings `EMAIL_USER`, `EMAIL_PASS`) | email address and message text | Not called by any route since the unreachable `leave.js` copies were removed (F9). F26: screens still say "Sent" |
| Fast2SMS (`utils/smsService.js`, setting `FAST2SMS_API_KEY`) | phone number and message text | Not called by any route (F26, Q5) |
| OpenStreetMap tiles (`BusLocation.js` line 166, `StopWiseDelayMonitoring.js` line 1042) | the viewer's address and the map area being viewed | Yes, from the browser |
| Esri / ArcGIS imagery (`BusLocation.js` line 168) | same as above | Yes, when satellite view is chosen |
| Google Maps embed (`emergencyConfig.js` line 54) | the emergency alert's coordinates | Yes, in the emergency drawer |
| unpkg.com (`StopWiseDelayMonitoring.js` lines 40-42) | the viewer's address (marker images only) | Yes |

Result **Partly**: all are listed here, but the notice does not name them. The Google Maps embed sends an emergency location to Google; the college must decide whether that is acceptable (Q16).

## 6. Breach plan (S36, level "Plan")

The app has a breach register (`/api/privacy/breaches`, admin only) with dates checked in order (F13). There is no written plan yet. A plan for the college to approve:

1. Whoever notices a possible breach tells the transport office and the college's data contact on the same day.
2. Stop the leak first: change the affected passwords and settings, and take the service offline if needed.
3. Record it in the breach register: what, when found, which people, which fields.
4. Decide with the college whether the Data Protection Board and the affected people must be told, and tell them in plain language within the time the law requires.
5. Afterwards: find the cause, fix it with a test, and add a note to the register.

Result **Partly** (plan written here; not approved by the college).
