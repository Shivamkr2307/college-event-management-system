const express = require('express');
const db = require('../db/database');
const { AppError } = require('../utils/errors');
const { parsePositiveId } = require('../utils/validators');
const { authenticate, authorize } = require('../middleware/auth');
const { computeRegistrationStatus } = require('../services/eventService');

const router = express.Router();

// GET /api/registrations/my - Students view only their own registrations
router.get('/my', authenticate, (req, res, next) => {
  try {
    const includeCancelled = req.query.includeCancelled === 'true';
    const statusClause = includeCancelled
      ? "r.status IN ('registered', 'attended', 'cancelled')"
      : "r.status IN ('registered', 'attended')";

    const rows = db.all(
      `SELECT
        r.id AS registration_id,
        r.status AS registration_status,
        r.registered_at,
        r.cancelled_at,
        e.id AS event_id,
        e.title,
        e.description,
        e.category,
        e.level,
        e.tags,
        e.venue,
        e.event_date,
        e.end_date,
        e.registration_deadline,
        e.max_capacity,
        e.learning_hours,
        e.status AS event_status,
        u.name AS organizer_name,
        (
          SELECT COUNT(*)
          FROM registrations r2
          WHERE r2.event_id = e.id AND r2.status IN ('registered', 'attended')
        ) AS registered_count
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      JOIN users u ON u.id = e.organizer_id
      WHERE r.student_id = ? AND ${statusClause}
      ORDER BY e.event_date ASC`,
      [req.user.id]
    );

    const now = new Date();
    const registrations = rows.map((row) => {
      const eventDate = new Date(row.event_date);
      const isPast = eventDate <= now || row.event_status === 'completed';
      const canCancel =
        row.registration_status === 'registered' &&
        row.event_status === 'upcoming' &&
        eventDate > now;

      let tags = [];
      try {
        tags = JSON.parse(row.tags || '[]');
      } catch (_e) {
        tags = [];
      }

      return {
        id: row.registration_id,
        registration_id: row.registration_id,
        status: row.registration_status,
        registered_at: row.registered_at,
        cancelled_at: row.cancelled_at,
        can_cancel: canCancel,
        event: {
          id: row.event_id,
          title: row.title,
          description: row.description,
          category: row.category,
          level: row.level,
          tags,
          venue: row.venue,
          event_date: row.event_date,
          end_date: row.end_date,
          registration_deadline: row.registration_deadline,
          max_capacity: row.max_capacity,
          registered_count: Number(row.registered_count || 0),
          available_seats: Math.max(0, row.max_capacity - Number(row.registered_count || 0)),
          learning_hours: row.learning_hours,
          status: row.event_status === 'upcoming' && isPast ? 'completed' : row.event_status,
          registration_status: computeRegistrationStatus(
            {
              status: row.event_status,
              event_date: row.event_date,
              registration_deadline: row.registration_deadline,
              max_capacity: row.max_capacity,
            },
            Number(row.registered_count || 0),
            now
          ),
          organizer_name: row.organizer_name,
        },
      };
    });

    res.json({
      count: registrations.length,
      registrations,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/registrations/:id - Student cancels own registration when permitted
router.delete('/:id', authenticate, authorize('student', 'admin'), (req, res, next) => {
  try {
    const registrationId = parsePositiveId(req.params.id, 'registration ID');

    const reg = db.get(
      `SELECT
        r.*,
        e.title AS event_title,
        e.event_date,
        e.status AS event_status
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      WHERE r.id = ?`,
      [registrationId]
    );

    if (!reg) {
      throw new AppError(
        404,
        `Registration with ID ${registrationId} not found`,
        'REGISTRATION_NOT_FOUND'
      );
    }

    if (req.user.role !== 'admin' && Number(reg.student_id) !== Number(req.user.id)) {
      throw new AppError(
        403,
        'You can only cancel your own registrations',
        'FORBIDDEN_REGISTRATION_ACCESS'
      );
    }

    if (reg.status === 'cancelled') {
      throw new AppError(400, 'Registration is already cancelled', 'ALREADY_CANCELLED');
    }

    if (reg.status === 'attended') {
      throw new AppError(
        400,
        'Cannot cancel an event registration that has already been attended',
        'CANCELLATION_NOT_PERMITTED'
      );
    }

    const now = new Date();
    if (reg.event_status === 'cancelled' || reg.event_status === 'completed' || new Date(reg.event_date) <= now) {
      throw new AppError(
        400,
        'Cancellation is not permitted for past or cancelled events',
        'CANCELLATION_NOT_PERMITTED'
      );
    }

    const nowIso = now.toISOString();
    db.run("UPDATE registrations SET status = 'cancelled', cancelled_at = ? WHERE id = ?", [
      nowIso,
      registrationId,
    ]);

    res.json({
      message: 'Registration cancelled successfully',
      registration: {
        id: registrationId,
        event_id: reg.event_id,
        event_title: reg.event_title,
        status: 'cancelled',
        cancelled_at: nowIso,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
