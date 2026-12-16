const express = require('express');
const db = require('../db/database');
const { authenticate, authorize } = require('../middleware/auth');
const { formatEventRow } = require('../services/eventService');

const router = express.Router();

// GET /api/organizer/events - Events managed by current organizer (or all for admin)
router.get('/events', authenticate, authorize('organizer', 'admin'), (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const whereClause = isAdmin ? '' : 'WHERE e.organizer_id = ?';
    const params = isAdmin ? [] : [req.user.id];

    const rows = db.all(
      `SELECT
        e.*,
        u.name AS organizer_name,
        u.email AS organizer_email,
        (
          SELECT COUNT(*)
          FROM registrations r
          WHERE r.event_id = e.id AND r.status IN ('registered', 'attended')
        ) AS registered_count
      FROM events e
      JOIN users u ON u.id = e.organizer_id
      ${whereClause}
      ORDER BY e.event_date ASC`,
      params
    );

    const now = new Date();
    const events = rows.map((row) => formatEventRow(row, req.user.id, now));

    res.json({
      count: events.length,
      events,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/organizer/summary - Aggregate metrics for organizer dashboard
router.get('/summary', authenticate, authorize('organizer', 'admin'), (req, res, next) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const whereClause = isAdmin ? '' : 'WHERE e.organizer_id = ?';
    const params = isAdmin ? [] : [req.user.id];

    const rows = db.all(
      `SELECT
        e.*,
        u.name AS organizer_name,
        u.email AS organizer_email,
        (
          SELECT COUNT(*)
          FROM registrations r
          WHERE r.event_id = e.id AND r.status IN ('registered', 'attended')
        ) AS registered_count
      FROM events e
      JOIN users u ON u.id = e.organizer_id
      ${whereClause}`,
      params
    );

    const now = new Date();
    const events = rows.map((row) => formatEventRow(row, req.user.id, now));

    const totalEvents = events.length;
    const upcomingEvents = events.filter((e) => !e.is_past && e.status === 'upcoming').length;
    const totalRegistrations = events.reduce((sum, e) => sum + e.registered_count, 0);
    const totalCapacity = events
      .filter((e) => e.status !== 'cancelled')
      .reduce((sum, e) => sum + e.max_capacity, 0);
    const totalAvailableSeats = events
      .filter((e) => !e.is_past && e.status === 'upcoming')
      .reduce((sum, e) => sum + e.available_seats, 0);

    res.json({
      summary: {
        total_events: totalEvents,
        upcoming_events: upcomingEvents,
        total_registrations: totalRegistrations,
        total_available_seats: totalAvailableSeats,
        capacity_utilization_percent:
          totalCapacity > 0 ? Math.round((totalRegistrations / totalCapacity) * 100) : 0,
      },
      events,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
