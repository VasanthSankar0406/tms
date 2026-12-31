-- 004: the attendance table used by the attendance pages (routes/attendance.js) and the
-- privacy export. It is defined in full_schema.sql, but a database set up another way may
-- not have it (found in Phase 5: the attendance pages answered 500). Safe to run twice:
-- it only creates the table when it is missing and never changes an existing one.
-- Needs migration 003 first (the unique key on traveller.rollno used by the foreign key).
-- Undo: none needed while the table is empty; otherwise restore the backup taken before.

CREATE TABLE IF NOT EXISTS attendance (
    id INT AUTO_INCREMENT PRIMARY KEY,
    rollno VARCHAR(50) NOT NULL,
    attendance_date DATE NOT NULL,
    status ENUM('present', 'absent') NOT NULL,
    marked_by VARCHAR(50),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_attendance (rollno, attendance_date),
    FOREIGN KEY (rollno) REFERENCES traveller(rollno) ON DELETE CASCADE
);
