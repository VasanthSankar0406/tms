-- sample_stops_R001_R004.sql  (optional; not part of the numbered migrations)
--
-- Until finding F40 was fixed, the application wrote these eight sample stops (with GPS
-- positions and stop order, for the trip and delay screens) at EVERY start, using
-- INSERT ... ON DUPLICATE KEY UPDATE, so an admin's changes to them were overwritten at each
-- restart. The application no longer does this. Run this script by hand only if you want
-- the sample stops; it adds the ones that are missing and never changes existing stops.
--
-- Needs: routes R001 and R004 in the route table, and migration 003 (stop position columns).

INSERT IGNORE INTO stage (stageid, stagename, city, routeid, arrivaltime, departureTime, fee, latitude, longitude, sequence_order) VALUES
    ('S401', 'Kovilpatti Old Bus Stand',     'Kovilpatti', 'R004', '08:00:00', '08:02:00', 2000, 9.17220000, 77.86800000, 1),
    ('S402', 'Lakshmi Nagar',                'Kovilpatti', 'R004', '08:15:00', '08:17:00', 2500, 9.16200000, 77.87500000, 2),
    ('S403', 'Main Road (Roundana)',         'Kovilpatti', 'R004', '08:30:00', '08:32:00', 3000, 9.17400000, 77.87000000, 3),
    ('S404', 'National Engineering College', 'Kovilpatti', 'R004', '08:50:00', '08:55:00', 4000, 9.17640000, 77.86940000, 4),
    ('S101', 'Inam Maniyachi',               'Kovilpatti', 'R001', '08:00:00', '08:02:00', 2000, 9.15500000, 77.87800000, 1),
    ('S102', 'Byepass Junction',             'Kovilpatti', 'R001', '08:15:00', '08:17:00', 2500, 9.14800000, 77.88200000, 2),
    ('S103', 'New Bus Stand',                'Kovilpatti', 'R001', '08:30:00', '08:32:00', 3000, 9.16850000, 77.87200000, 3),
    ('S104', 'National Engineering College', 'Kovilpatti', 'R001', '08:50:00', '08:55:00', 4000, 9.17640000, 77.86940000, 4);
