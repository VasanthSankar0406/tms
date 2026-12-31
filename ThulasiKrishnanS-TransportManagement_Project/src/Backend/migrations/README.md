# Database scripts

Numbered scripts that change the database structure. Each is run **by a person**, in number
order, first on the local test database (`tms_test`), then on the development database.
The application never runs them, and they are never run on a live database without review.

| No. | Script | What it does | Undo |
| --- | --- | --- | --- |
| 001 | (to be written) | Baseline: the tables as they exist today | n/a |
| 002 | `002_audit_log.sql` | Adds the `audit_log` table (activity log, security finding F14) | `002_audit_log.down.sql` (loses the log) |
| 003 | `003_app_schema.sql` | The tables, columns and keys the application used to create or change by itself at start-up or first use (records store, traveller columns, stop positions, trips and delays, emergency alerts, letters; finding F40). Safe on a database the application already set up: each step checks first. | none: restore the backup taken before running it |
| 004 | `004_attendance.sql` | Adds the `attendance` table (attendance pages, privacy export) when a database lacks it. Defined in `full_schema.sql`; never changes an existing table. Run after 003. | none needed while empty; otherwise restore the backup |

Optional, not numbered: `sample_stops_R001_R004.sql` adds eight sample stops for routes R001
and R004 (the application used to rewrite them at every start). It never changes existing stops.

The backend no longer creates or changes tables. At start-up it checks (`schemaCheck.js`)
that the tables, columns and keys it needs are there, and if not refuses to start, listing
what is missing and which script to run. Its own database account then needs only SELECT,
INSERT, UPDATE and DELETE; run the scripts with an account that may CREATE, ALTER and
CREATE ROUTINE (003 uses small helper procedures and removes them at the end).

Take a backup before running a script. 003 adds a unique key on `traveller.rollno`; if two
travellers share a roll number it stops there, and the duplicates must be resolved first.

Run a script with the MySQL client, for example:

    mysql -u <user> -p <database> < migrations/002_audit_log.sql
    mysql -u <user> -p <database> < migrations/003_app_schema.sql
    mysql -u <user> -p <database> < migrations/004_attendance.sql
