-- Undo 002_audit_log.sql: removes the activity log table AND EVERY ENTRY IN IT.
-- Only for the local test database. Keep a copy of the table before running it anywhere else.
DROP TABLE audit_log;
