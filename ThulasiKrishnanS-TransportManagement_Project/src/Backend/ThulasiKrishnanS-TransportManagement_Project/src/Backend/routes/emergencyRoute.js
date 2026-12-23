const express = require('express');
const router = express.Router();

// Helper to ensure table exists
const ensureTable = (connection) => {
    const sql = `
    CREATE TABLE IF NOT EXISTS emergency_route_requests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        request_id VARCHAR(50) NOT NULL UNIQUE,
        driver_id VARCHAR(50) NOT NULL,
        driver_name VARCHAR(255) NULL,
        vehicle_id VARCHAR(50) NOT NULL,
        original_route_id VARCHAR(50) NOT NULL,
        original_route_name VARCHAR(255) NULL,
        emergency_reason VARCHAR(255) NOT NULL,
        current_location VARCHAR(255) NOT NULL,
        proposed_route TEXT NOT NULL,
        description TEXT NOT NULL,
        attachment LONGTEXT NULL,
        status ENUM('Pending', 'Approved', 'Rejected', 'Completed') NOT NULL DEFAULT 'Pending',
        admin_remarks TEXT NULL,
        suggested_route TEXT NULL,
        reviewed_by VARCHAR(100) NULL,
        reviewed_at TIMESTAMP NULL DEFAULT NULL,
        completed_at TIMESTAMP NULL DEFAULT NULL,
        driver_acknowledged_at TIMESTAMP NULL DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_err_status (status),
        INDEX idx_err_driver (driver_id),
        INDEX idx_err_vehicle (vehicle_id),
        INDEX idx_err_route (original_route_id)
    );`;
    connection.query(sql, (err) => {
        if (err) console.error('Failed to ensure emergency_route_requests schema:', err);
    });
};

// Generate unique formatted Request ID
const generateRequestId = () => {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `ERR-${dateStr}-${rand}`;
};

// 1. Get driver's assigned trip & route information
router.get('/api/driver-assigned-trip/:identifier', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const { identifier } = req.params;

    const query = `
        SELECT 
            d.staffcode,
            d.staffname,
            d.mobileno,
            d.vehicleid,
            v.vehicletype,
            v.registrationno,
            v.routeid,
            r.routename,
            r.city,
            r.totalstages,
            r.totaldistance
        FROM driver d
        LEFT JOIN vehicle v ON String(d.vehicleid) = String(v.vehicleid) OR d.vehicleid = v.vehicleid
        LEFT JOIN route r ON String(v.routeid) = String(r.routeid) OR v.routeid = r.routeid
        WHERE d.vehicleid = ? OR d.staffcode = ?
        LIMIT 1
    `;

    connection.query(query, [identifier, identifier], (err, results) => {
        if (err) {
            console.error('Error fetching driver assigned trip:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }

        if (results && results.length > 0) {
            return res.json({ success: true, data: results[0] });
        }

        // Fallback: check vehicle table directly
        const vQuery = `
            SELECT 
                v.vehicleid,
                v.vehicletype,
                v.registrationno,
                v.routeid,
                r.routename,
                r.city,
                r.totalstages,
                r.totaldistance
            FROM vehicle v
            LEFT JOIN route r ON v.routeid = r.routeid
            WHERE v.vehicleid = ?
            LIMIT 1
        `;
        connection.query(vQuery, [identifier], (vErr, vResults) => {
            if (vErr || !vResults || vResults.length === 0) {
                return res.json({
                    success: true,
                    data: {
                        staffcode: identifier,
                        staffname: 'Assigned Driver',
                        vehicleid: identifier,
                        routeid: '1',
                        routename: 'Default Campus Route'
                    }
                });
            }
            return res.json({
                success: true,
                data: {
                    staffcode: identifier,
                    staffname: 'Assigned Driver',
                    ...vResults[0]
                }
            });
        });
    });
});

// 2. Submit an Emergency Route Change Request (Driver)
router.post('/api/emergency-route-request', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const io = req.app.locals.io;

    const {
        driver_id,
        driver_name,
        vehicle_id,
        original_route_id,
        original_route_name,
        emergency_reason,
        current_location,
        proposed_route,
        description,
        attachment
    } = req.body;

    // Validation of mandatory fields
    if (!driver_id || !vehicle_id || !emergency_reason || !current_location || !proposed_route || !description) {
        return res.status(400).json({
            success: false,
            message: 'All mandatory fields (Reason, Location, Proposed Route, and Detailed Explanation) must be provided.'
        });
    }

    // Check for existing pending request from the same driver/vehicle to prevent duplicate submissions
    const checkQuery = `
        SELECT id, request_id, created_at
        FROM emergency_route_requests
        WHERE driver_id = ? AND vehicle_id = ? AND status = 'Pending'
        LIMIT 1
    `;

    connection.query(checkQuery, [driver_id, vehicle_id], (checkErr, checkResults) => {
        if (checkErr) {
            console.error('Error checking duplicate pending requests:', checkErr);
        } else if (checkResults && checkResults.length > 0) {
            return res.status(409).json({
                success: false,
                message: `You already have an active pending emergency request (${checkResults[0].request_id}). Please await administrative review or update that request.`,
                existing_request_id: checkResults[0].request_id
            });
        }

        const requestId = generateRequestId();
        const insertQuery = `
            INSERT INTO emergency_route_requests (
                request_id,
                driver_id,
                driver_name,
                vehicle_id,
                original_route_id,
                original_route_name,
                emergency_reason,
                current_location,
                proposed_route,
                description,
                attachment,
                status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')
        `;

        const params = [
            requestId,
            String(driver_id).trim(),
            driver_name ? String(driver_name).trim() : 'Assigned Driver',
            String(vehicle_id).trim(),
            original_route_id ? String(original_route_id).trim() : 'N/A',
            original_route_name ? String(original_route_name).trim() : 'Assigned Route',
            String(emergency_reason).trim(),
            String(current_location).trim(),
            String(proposed_route).trim(),
            String(description).trim(),
            attachment || null
        ];

        connection.query(insertQuery, params, (err, result) => {
            if (err) {
                console.error('Error inserting emergency route request:', err);
                return res.status(500).json({ success: false, message: 'Database error occurred while submitting request.' });
            }

            const createdPayload = {
                id: result.insertId,
                request_id: requestId,
                driver_id,
                driver_name,
                vehicle_id,
                original_route_id,
                original_route_name,
                emergency_reason,
                current_location,
                proposed_route,
                description,
                status: 'Pending',
                created_at: new Date()
            };

            // Real-time notification to Transport Control / Admin
            if (io) {
                try {
                    io.emit('emergencyRouteRequestCreated', createdPayload);
                } catch (socketErr) {
                    console.error('Socket emit error:', socketErr);
                }
            }

            return res.status(201).json({
                success: true,
                message: 'Emergency Route Change Request submitted successfully! Transport administration has been notified immediately.',
                request_id: requestId,
                data: createdPayload
            });
        });
    });
});

// 3. Get all emergency requests (Admin View with Filters)
router.get('/api/emergency-route-requests', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);

    const { status, reason, route_id, search, date } = req.query;
    const conditions = [];
    const params = [];

    if (status && status !== 'all' && status !== 'All') {
        conditions.push('LOWER(status) = LOWER(?)');
        params.push(status);
    }

    if (reason && reason !== 'all' && reason !== 'All') {
        conditions.push('LOWER(emergency_reason) = LOWER(?)');
        params.push(reason);
    }

    if (route_id && route_id !== 'all' && route_id !== 'All') {
        conditions.push('(original_route_id = ? OR original_route_name LIKE ?)');
        params.push(route_id, `%${route_id}%`);
    }

    if (date) {
        conditions.push('DATE(created_at) = DATE(?)');
        params.push(date);
    }

    if (search && search.trim()) {
        const term = `%${search.trim()}%`;
        conditions.push('(request_id LIKE ? OR driver_name LIKE ? OR driver_id LIKE ? OR vehicle_id LIKE ? OR current_location LIKE ?)');
        params.push(term, term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    // Priority ordering: 'Pending' requests always first, then by created_at DESC
    const query = `
        SELECT *
        FROM emergency_route_requests
        ${whereClause}
        ORDER BY 
            CASE 
                WHEN status = 'Pending' THEN 1 
                WHEN status = 'Approved' THEN 2 
                WHEN status = 'Rejected' THEN 3 
                ELSE 4 
            END ASC,
            created_at DESC
    `;

    connection.query(query, params, (err, results) => {
        if (err) {
            console.error('Error fetching emergency route requests:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }
        return res.json({ success: true, data: results || [] });
    });
});

// 4. Get Statistics for Admin Dashboard
router.get('/api/emergency-route-requests/stats', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);

    const query = `
        SELECT 
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected,
            SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
        FROM emergency_route_requests
    `;

    connection.query(query, (err, results) => {
        if (err) {
            console.error('Error fetching emergency stats:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }

        const stats = results && results[0] ? results[0] : {};
        return res.json({
            success: true,
            stats: {
                total: Number(stats.total) || 0,
                pending: Number(stats.pending) || 0,
                approved: Number(stats.approved) || 0,
                rejected: Number(stats.rejected) || 0,
                completed: Number(stats.completed) || 0
            }
        });
    });
});

// 5. Get emergency requests for a specific driver
router.get('/api/emergency-route-requests/driver/:staffcode', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const { staffcode } = req.params;

    const query = `
        SELECT *
        FROM emergency_route_requests
        WHERE driver_id = ? OR vehicle_id = ?
        ORDER BY created_at DESC
    `;

    connection.query(query, [staffcode, staffcode], (err, results) => {
        if (err) {
            console.error('Error fetching driver emergency requests:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }
        return res.json({ success: true, data: results || [] });
    });
});

// 6. Admin Review & Decision (Approve / Reject / Suggest Alternative Route)
router.put('/api/emergency-route-request/:id/review', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const io = req.app.locals.io;
    const { id } = req.params;

    const {
        decision, // 'Approved' or 'Rejected'
        admin_remarks,
        suggested_route,
        apply_route_change, // boolean: update vehicle table
        new_route_id,
        reviewed_by
    } = req.body;

    if (!decision || (decision !== 'Approved' && decision !== 'Rejected')) {
        return res.status(400).json({
            success: false,
            message: "Decision must be either 'Approved' or 'Rejected'."
        });
    }

    if (decision === 'Rejected' && (!admin_remarks || !admin_remarks.trim())) {
        return res.status(400).json({
            success: false,
            message: 'Admin remarks are mandatory when rejecting an emergency request.'
        });
    }

    // Retrieve the request first
    const selectQuery = 'SELECT * FROM emergency_route_requests WHERE id = ? OR request_id = ?';
    connection.query(selectQuery, [id, id], (selErr, selRows) => {
        if (selErr || !selRows || selRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Emergency request not found' });
        }

        const currentRequest = selRows[0];

        const updateQuery = `
            UPDATE emergency_route_requests
            SET 
                status = ?,
                admin_remarks = ?,
                suggested_route = ?,
                reviewed_by = ?,
                reviewed_at = NOW()
            WHERE id = ?
        `;

        const reviewer = reviewed_by ? String(reviewed_by).trim() : 'Transport Admin';
        const remarks = admin_remarks ? String(admin_remarks).trim() : null;
        const altRoute = suggested_route ? String(suggested_route).trim() : null;

        connection.query(updateQuery, [decision, remarks, altRoute, currentRequest.id], (updErr) => {
            if (updErr) {
                console.error('Error updating emergency request decision:', updErr);
                return res.status(500).json({ success: false, message: 'Database error updating decision' });
            }

            // Route Management Integration:
            // If approved and apply_route_change is enabled with a valid new_route_id
            if (decision === 'Approved' && apply_route_change && new_route_id && currentRequest.vehicle_id) {
                const updateVehicleRouteQuery = 'UPDATE vehicle SET routeid = ? WHERE vehicleid = ?';
                connection.query(updateVehicleRouteQuery, [new_route_id, currentRequest.vehicle_id], (vErr) => {
                    if (vErr) {
                        console.error('Failed to update vehicle routeid:', vErr);
                    } else {
                        console.log(`Vehicle #${currentRequest.vehicle_id} route updated to #${new_route_id} following emergency approval.`);
                    }
                });
            }

            const updatedPayload = {
                id: currentRequest.id,
                request_id: currentRequest.request_id,
                driver_id: currentRequest.driver_id,
                vehicle_id: currentRequest.vehicle_id,
                status: decision,
                admin_remarks: remarks,
                suggested_route: altRoute,
                reviewed_by: reviewer,
                reviewed_at: new Date()
            };

            // Notify driver immediately via socket
            if (io) {
                try {
                    io.emit('emergencyRouteRequestUpdated', updatedPayload);
                } catch (socketErr) {
                    console.error('Socket emit error:', socketErr);
                }
            }

            return res.json({
                success: true,
                message: `Request ${currentRequest.request_id} has been ${decision.toLowerCase()} successfully.`,
                data: updatedPayload
            });
        });
    });
});

// 7. Driver Acknowledge Decision
router.put('/api/emergency-route-request/:id/acknowledge', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const io = req.app.locals.io;
    const { id } = req.params;

    const query = `
        UPDATE emergency_route_requests
        SET driver_acknowledged_at = NOW()
        WHERE id = ? OR request_id = ?
    `;

    connection.query(query, [id, id], (err) => {
        if (err) {
            console.error('Error recording driver acknowledgement:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }

        if (io) {
            io.emit('emergencyRouteRequestAcknowledged', { id });
        }

        return res.json({ success: true, message: 'Decision acknowledged.' });
    });
});

// 8. Driver / Admin Mark Completed
router.put('/api/emergency-route-request/:id/complete', (req, res) => {
    const connection = req.app.locals.connection;
    ensureTable(connection);
    const io = req.app.locals.io;
    const { id } = req.params;
    const { restore_original_route } = req.body;

    const selectQuery = 'SELECT * FROM emergency_route_requests WHERE id = ? OR request_id = ?';
    connection.query(selectQuery, [id, id], (selErr, selRows) => {
        if (selErr || !selRows || selRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Request not found' });
        }

        const currentRequest = selRows[0];

        const query = `
            UPDATE emergency_route_requests
            SET status = 'Completed', completed_at = NOW()
            WHERE id = ?
        `;

        connection.query(query, [currentRequest.id], (err) => {
            if (err) {
                console.error('Error marking request completed:', err);
                return res.status(500).json({ success: false, message: 'Database error' });
            }

            // If requested, restore vehicle's original route
            if (restore_original_route && currentRequest.original_route_id && currentRequest.vehicle_id) {
                const restoreRouteQuery = 'UPDATE vehicle SET routeid = ? WHERE vehicleid = ?';
                connection.query(restoreRouteQuery, [currentRequest.original_route_id, currentRequest.vehicle_id], (rErr) => {
                    if (rErr) console.error('Failed to restore original route:', rErr);
                });
            }

            if (io) {
                io.emit('emergencyRouteRequestCompleted', { id: currentRequest.id, request_id: currentRequest.request_id });
            }

            return res.json({
                success: true,
                message: 'Emergency route deviation confirmed as completed.'
            });
        });
    });
});

module.exports = router;
