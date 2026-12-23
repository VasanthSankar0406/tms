const express = require('express');
const router = express.Router();
const internshipStore = require('../internshipStore');

// Students away on Internship / Placement / Industrial Visit are reported as
// "on_duty" instead of "absent". This is worked out when attendance is read
// (from the internship dates), so the attendance table's ENUM is unchanged and
// entries added or removed later are reflected automatically.
const onDutyMapSafe = async (connection, date) => {
    try {
        return await internshipStore.activeByRollno(connection, date);
    } catch (error) {
        console.error('Could not load internship entries for attendance:', error.message);
        return new Map();
    }
};

const withOnDuty = (row, entry) => ({
    ...row,
    on_duty: Boolean(entry),
    on_duty_label: entry ? internshipStore.dutyLabel(entry) : null,
    on_duty_company: entry ? entry.company : null,
    on_duty_until: entry ? entry.to_date : null
});

// Get students for a specific route (driver's route)
router.get('/getStudentsByRoute/:routeid', (req, res) => {
    const { routeid } = req.params;

    if (!routeid) {
        return res.status(400).json({
            success: false,
            message: 'Route ID is required'
        });
    }

    const connection = req.app.locals.connection;
    const query = 'SELECT rollno, name, role, branch FROM traveller WHERE routeid = ? ORDER BY rollno';

    connection.query(query, [routeid], async (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        const onDuty = await onDutyMapSafe(connection, internshipStore.todayString());
        return res.json(results.map((row) => withOnDuty(row, onDuty.get(internshipStore.normRoll(row.rollno)))));
    });
});

// Get attendance for a specific date and route
router.get('/getAttendance/:routeid/:date', (req, res) => {
    const { routeid, date } = req.params;

    if (!routeid || !date) {
        return res.status(400).json({
            success: false,
            message: 'Route ID and date are required'
        });
    }

    const connection = req.app.locals.connection;
    const query = `
        SELECT t.rollno, t.name, t.role, t.branch, a.status, a.timestamp
        FROM traveller t
        LEFT JOIN attendance a ON t.rollno = a.rollno AND a.attendance_date = ?
        WHERE t.routeid = ?
        ORDER BY t.rollno
    `;

    connection.query(query, [date, routeid], async (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        // On Duty replaces Absent (or no mark) for students away on that date
        const onDuty = await onDutyMapSafe(connection, internshipStore.toDateString(date));
        return res.json(results.map((row) => {
            const entry = onDuty.get(internshipStore.normRoll(row.rollno));
            const annotated = withOnDuty(row, entry);
            if (entry && row.status !== 'present') {
                annotated.recorded_status = row.status || null;
                annotated.status = 'on_duty';
            }
            return annotated;
        }));
    });
});

// Mark attendance for students
router.post('/markAttendance', (req, res) => {
    const { attendanceData, markedBy } = req.body;

    if (!attendanceData || !Array.isArray(attendanceData) || !markedBy) {
        return res.status(400).json({
            success: false,
            message: 'Attendance data and marker are required'
        });
    }

    const connection = req.app.locals.connection;
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format

    // Use transaction to ensure atomicity
    connection.beginTransaction((err) => {
        if (err) {
            console.error('Transaction error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        let completed = 0;
        const total = attendanceData.length;

        if (total === 0) {
            connection.rollback(() => {
                return res.status(400).json({
                    success: false,
                    message: 'No attendance data provided'
                });
            });
            return;
        }

        attendanceData.forEach(({ rollno, status: requestedStatus }) => {
            // The attendance.status column only allows present/absent; On Duty is
            // derived from internship dates when attendance is read back.
            const status = requestedStatus === 'on_duty' ? 'absent' : requestedStatus;
            const query = `
                INSERT INTO attendance (rollno, attendance_date, status, marked_by)
                VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE status = VALUES(status), marked_by = VALUES(marked_by), timestamp = CURRENT_TIMESTAMP
            `;

            connection.query(query, [rollno, today, status, markedBy], (err, results) => {
                if (err) {
                    console.error('Database error:', err);
                    return connection.rollback(() => {
                        return res.status(500).json({
                            success: false,
                            message: 'Database error'
                        });
                    });
                }

                completed++;
                if (completed === total) {
                    connection.commit((err) => {
                        if (err) {
                            console.error('Commit error:', err);
                            return connection.rollback(() => {
                                return res.status(500).json({
                                    success: false,
                                    message: 'Database error'
                                });
                            });
                        }

                        return res.json({
                            success: true,
                            message: 'Attendance marked successfully'
                        });
                    });
                }
            });
        });
    });
});

// Get attendance summary for a route and date range.
// Days on which a student was away on Internship / Placement count as on_duty_days, not absent_days.
router.get('/getAttendanceSummary/:routeid', async (req, res) => {
    const { routeid } = req.params;
    const { startDate, endDate } = req.query;

    if (!routeid) {
        return res.status(400).json({
            success: false,
            message: 'Route ID is required'
        });
    }

    const connection = req.app.locals.connection;

    try {
        const [students] = await connection.promise().query(
            'SELECT rollno, name FROM traveller WHERE routeid = ? ORDER BY rollno',
            [routeid]
        );

        let attendanceQuery = `
            SELECT a.rollno, a.attendance_date, a.status
            FROM attendance a
            JOIN traveller t ON t.rollno = a.rollno
            WHERE t.routeid = ?
        `;
        const params = [routeid];
        if (startDate && endDate) {
            attendanceQuery += ' AND a.attendance_date BETWEEN ? AND ?';
            params.push(startDate, endDate);
        }
        const [marks] = await connection.promise().query(attendanceQuery, params);

        let entries = [];
        try {
            entries = await internshipStore.listInternships(connection);
        } catch (error) {
            console.error('Could not load internship entries for attendance summary:', error.message);
        }
        const isOnDuty = (rollno, date) =>
            entries.some((e) => internshipStore.normRoll(e.rollno) === internshipStore.normRoll(rollno) && internshipStore.isActiveOn(e, date));

        const summary = new Map(students.map((s) => [
            internshipStore.normRoll(s.rollno),
            { rollno: s.rollno, name: s.name, present_days: 0, absent_days: 0, on_duty_days: 0, total_days: 0 }
        ]));

        marks.forEach((mark) => {
            const row = summary.get(internshipStore.normRoll(mark.rollno));
            if (!row) return;
            row.total_days += 1;
            if (mark.status === 'present') {
                row.present_days += 1;
            } else if (isOnDuty(mark.rollno, internshipStore.toDateString(mark.attendance_date))) {
                row.on_duty_days += 1;
            } else if (mark.status === 'absent') {
                row.absent_days += 1;
            }
        });

        return res.json(Array.from(summary.values()));
    } catch (err) {
        console.error('Database error:', err);
        return res.status(500).json({
            success: false,
            message: 'Database error'
        });
    }
});

// Submit student attendance count by driver
router.post('/submitStudentCount', (req, res) => {
    const { vehicleid, routeid, attendance_date, student_count, marked_by } = req.body;

    if (!vehicleid || !attendance_date || student_count === undefined || !marked_by) {
        return res.status(400).json({
            success: false,
            message: 'Vehicle ID, attendance date, student count, and marker are required'
        });
    }

    const connection = req.app.locals.connection;
    const query = `
        INSERT INTO student_attendance_count (vehicleid, routeid, attendance_date, student_count, marked_by)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE student_count = VALUES(student_count), marked_by = VALUES(marked_by), timestamp = CURRENT_TIMESTAMP
    `;

    connection.query(query, [vehicleid, routeid, attendance_date, student_count, marked_by], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        return res.json({
            success: true,
            message: 'Student count submitted successfully'
        });
    });
});

// Get student attendance counts for admin view
router.get('/getStudentCounts', (req, res) => {
    const { startDate, endDate } = req.query;

    const connection = req.app.locals.connection;
    let query = `
        SELECT
            sac.id,
            sac.vehicleid,
            v.registrationno,
            sac.routeid,
            r.routename,
            sac.attendance_date,
            sac.student_count,
            sac.marked_by,
            d.staffname as driver_name,
            sac.timestamp
        FROM student_attendance_count sac
        LEFT JOIN vehicle v ON sac.vehicleid = v.vehicleid
        LEFT JOIN route r ON sac.routeid = r.routeid
        LEFT JOIN driver d ON sac.marked_by = d.staffcode
    `;

    const params = [];

    if (startDate && endDate) {
        query += ' WHERE sac.attendance_date BETWEEN ? AND ?';
        params.push(startDate, endDate);
    }

    query += ' ORDER BY sac.attendance_date DESC, sac.vehicleid';

    connection.query(query, params, async (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        // For each submitted count, list the route's students who were On Duty
        // (internship / placement) that day, so they are not treated as absent.
        try {
            const entries = await internshipStore.listInternships(connection);
            if (!entries.length) {
                return res.json(results.map((r) => ({ ...r, on_duty_count: 0, on_duty_students: [] })));
            }
            const [travellers] = await connection.promise().query(
                'SELECT rollno, name, routeid FROM traveller WHERE rollno IN (?)',
                [[...new Set(entries.map((e) => String(e.rollno)))]]
            );
            const routeByRoll = new Map(travellers.map((t) => [internshipStore.normRoll(t.rollno), t]));

            return res.json(results.map((record) => {
                const date = internshipStore.toDateString(record.attendance_date);
                const onDuty = entries
                    .filter((e) => {
                        const t = routeByRoll.get(internshipStore.normRoll(e.rollno));
                        return t && String(t.routeid) === String(record.routeid) && internshipStore.isActiveOn(e, date);
                    })
                    .map((e) => ({
                        rollno: e.rollno,
                        name: routeByRoll.get(internshipStore.normRoll(e.rollno)).name || e.name,
                        label: internshipStore.dutyLabel(e),
                        company: e.company
                    }));
                return { ...record, on_duty_count: onDuty.length, on_duty_students: onDuty };
            }));
        } catch (error) {
            console.error('Could not add On Duty counts:', error.message);
            return res.json(results);
        }
    });
});

// Update student attendance count
router.put('/updateStudentCount/:id', (req, res) => {
    const { id } = req.params;
    const { vehicleid, routeid, attendance_date, student_count, marked_by } = req.body;

    if (!vehicleid || !attendance_date || student_count === undefined || !marked_by) {
        return res.status(400).json({
            success: false,
            message: 'Vehicle ID, attendance date, student count, and marker are required'
        });
    }

    const connection = req.app.locals.connection;
    const query = `
        UPDATE student_attendance_count
        SET vehicleid = ?, routeid = ?, attendance_date = ?, student_count = ?, marked_by = ?, timestamp = CURRENT_TIMESTAMP
        WHERE id = ?
    `;

    connection.query(query, [vehicleid, routeid, attendance_date, student_count, marked_by, id], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        if (results.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Student attendance record not found'
            });
        }

        return res.json({
            success: true,
            message: 'Student count updated successfully'
        });
    });
});

// Delete student attendance count
router.delete('/deleteStudentCount/:id', (req, res) => {
    const { id } = req.params;

    const connection = req.app.locals.connection;
    const query = 'DELETE FROM student_attendance_count WHERE id = ?';

    connection.query(query, [id], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({
                success: false,
                message: 'Database error'
            });
        }

        if (results.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Student attendance record not found'
            });
        }

        return res.json({
            success: true,
            message: 'Student count deleted successfully'
        });
    });
});

module.exports = router;
