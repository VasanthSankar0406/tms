# Database scripts

Numbered scripts that change the database structure. Each is run **by a person**, in number
order, first on the local test database (`tms_test`), then on the development database.
The application never runs them, and they are never run on a live database without review.

| No. | Script | What it does | Undo |
| --- | --- | --- | --- |
| 001 | (to be written) | Baseline: the tables as they exist today | n/a |
| 002 | `002_audit_log.sql` | Adds the `audit_log` table (activity log, security finding F14) | `002_audit_log.down.sql` (loses the log) |

The backend refuses to start if `audit_log` is missing, and names the script to run.

Run a script with the MySQL client, for example:

    mysql -u <user> -p <database> < migrations/002_audit_log.sql
