const express = require('express');
const router = express.Router();

// GET /getLeaveRequests, POST /submitLeaveRequest and PUT /approveLeaveRequest/:id are served by
// routes/route.js (mounted first). The copies that were here were never reached and were removed
// (owner decision Q4, 2026-12-29; finding F9).


router.get('/getAvailableTempDrivers/:leaveDate', (req, res) => {
  const connection = req.app.locals.connection;
  const { leaveDate } = req.params;

  if (!leaveDate) {
    return res.status(400).json({ error: 'Leave date is required' });
  }

  const query = `
    SELECT d.staffcode, d.staffname, d.email, d.mobileno, d.city
    FROM driver d
    WHERE d.driver_type = 'temporary'
      AND d.staffcode NOT IN (
        SELECT tda.temp_driver_staffcode
        FROM temp_driver_assignments tda
        WHERE tda.assignment_date = ?
          AND tda.status = 'active'
      )
    ORDER BY d.staffname ASC
  `;

  connection.query(query, [leaveDate], (err, results) => {
    if (err) {
      console.error('Error fetching available temporary drivers:', err);
      return res.status(500).json({ error: 'Failed to fetch available temporary drivers' });
    }

    res.json(results);
  });
});

router.get('/getDriverLeaveRequests/:staffcode', (req, res) => {
  const connection = req.app.locals.connection;
  const { staffcode } = req.params;

  const query = `
    SELECT lr.id, lr.staffcode, d.staffname, lr.reason, lr.leave_date, lr.status, lr.submitted_at, d.vehicleid
    FROM leave_requests lr
    JOIN driver d ON lr.staffcode = d.staffcode
    WHERE lr.staffcode = ?
    ORDER BY lr.submitted_at DESC
  `;

  connection.query(query, [staffcode], (err, results) => {
    if (err) {
      console.error('Error fetching driver leave requests:', err);
      return res.status(500).json({ error: 'Failed to fetch leave requests' });
    }
    res.json(results);
  });
});

// Get all driver queries with driver details
router.get('/getDriverQueries', (req, res) => {
  const connection = req.app.locals.connection;

  const query = `
    SELECT dq.id, dq.staffcode, d.staffname, dq.query_text, dq.status, dq.submitted_at, d.vehicleid
    FROM driver_queries dq
    JOIN driver d ON dq.staffcode = d.staffcode
    ORDER BY dq.submitted_at DESC
  `;

  connection.query(query, (err, results) => {
    if (err) {
      console.error('Error fetching driver queries:', err);
      return res.status(500).json({ error: 'Failed to fetch driver queries' });
    }
    res.json(results);
  });
});

// Submit a new driver query
router.post('/submitDriverQuery', (req, res) => {
  const connection = req.app.locals.connection;
  const { staffcode, queryText } = req.body;

  if (!staffcode || !queryText) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  const query = 'INSERT INTO driver_queries (staffcode, query_text) VALUES (?, ?)';
  const values = [staffcode, queryText];

  connection.query(query, values, (err, result) => {
    if (err) {
      console.error('Error submitting driver query:', err);
      return res.status(500).json({ error: 'Failed to submit driver query' });
    }
    res.json({ success: true, message: 'Driver query submitted successfully', id: result.insertId });
  });
});

// Update driver query status
router.put('/updateDriverQueryStatus/:id', (req, res) => {
  const connection = req.app.locals.connection;
  const { id } = req.params;
  const { status } = req.body;

  if (!status || !['resolved', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status. Must be resolved or pending' });
  }

  const query = 'UPDATE driver_queries SET status = ? WHERE id = ?';
  const values = [status, id];

  connection.query(query, values, (err, result) => {
    if (err) {
      console.error('Error updating driver query:', err);
      return res.status(500).json({ error: 'Failed to update driver query' });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Driver query not found' });
    }

    res.json({ success: true, message: `Driver query ${status} successfully` });
  });
});

router.get('/getDriverQueriesByStaffcode/:staffcode', (req, res) => {
  const connection = req.app.locals.connection;
  const { staffcode } = req.params;

  const query = `
    SELECT dq.id, dq.staffcode, d.staffname, dq.query_text, dq.status, dq.submitted_at, d.vehicleid
    FROM driver_queries dq
    JOIN driver d ON dq.staffcode = d.staffcode
    WHERE dq.staffcode = ?
    ORDER BY dq.submitted_at DESC
  `;

  connection.query(query, [staffcode], (err, results) => {
    if (err) {
      console.error('Error fetching driver queries:', err);
      console.error('Detailed error:', err.sqlMessage || err.message || err);
      return res.status(500).json({ error: 'Failed to fetch driver queries' });
    }
    res.json(results);
  });
});

module.exports = router;
