-- 002_audit_log.sql  (security audit finding F14: activity log)
--
-- Adds one table; changes nothing else. Run it by hand, first on the local test database
-- (tms_test), then on the development database. Never run by the application itself.
-- Undo: 002_audit_log.down.sql (drops the table and the log it holds).
-- 001 (baseline of the existing tables) is still to be written from the real database.
--
-- What is stored: who (sign-in name), role, action ("METHOD /route/pattern"), which record
-- (the IDs in the address, as JSON), the NAMES of the fields sent (never their values: they
-- may be personal data or passwords), the answer's status code, the client address, the time.

CREATE TABLE audit_log (
    id              BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
    at              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    actor           VARCHAR(255) NULL,
    role            VARCHAR(20)  NULL,
    action          VARCHAR(200) NOT NULL,
    record_key      VARCHAR(500) NULL,
    fields          VARCHAR(4000) NULL,
    outcome         SMALLINT     NOT NULL,
    client_address  VARCHAR(64)  NULL,
    KEY idx_audit_log_at (at),
    KEY idx_audit_log_actor (actor, at),
    KEY idx_audit_log_action (action, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Recommended (fill in the real names; needs table-level grants for the application user,
-- because database-level grants cannot be narrowed by REVOKE):
--   GRANT SELECT, INSERT ON <database>.audit_log TO '<app user>'@'<host>';
-- so the application can add and read entries but never change or delete them.
