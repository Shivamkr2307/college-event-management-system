const express = require('express');
const db = require('../db/database');
const { AppError } = require('../utils/errors');
const {
  parsePositiveId,
  parseIsoDate,
  parseCapacity,
  normalizeTags,
} = require('../utils/validators');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');
const {
  formatEventRow,
  getEventWithCounts,
  ensureEventManager,
  computeRegistrationStatus,
} = require('../services/eventService');

const router = express.Router();

function extractEventInput(body) {
  return {
    title: body.title,
    description: body.description,
    venue: body.venue,
    category: body.category,
    level: body.level,
    tags: body.tags,
    event_date: body.event_date || body.eventDate || body.date,
    end_date: body.end_date || body.endDate,
    registration_deadline:
      body.registration_deadline || body.registrationDeadline || body.deadline,
    max_capacity:
      body.max_capacity !== undefined
        ? body.max_capacity
        : body.maxCapacity !== undefined
          ? body.maxCapacity
          : body.capacity,
    learning_hours: body.learning_hours || body.learningHours,
    status: body.status,
    organizer_id: body.organizer_id || body.organizerId,
  };
}

// GET /api/events - List & search events (upcoming, past, by title, category, or date)
router.get('/', optionalAuth, (req, res, next) => {
  try {
    const {
      timeframe = 'all',
      type,
      search,
      title,
      category,
      date,
      dateFrom,
      dateTo,
      status,
    } = req.query;

    const currentUserId = req.user ? req.user.id : -1;
    const nowIso = new Date().toISOString();
    const effectiveTimeframe = String(type || timeframe).toLowerCase();

    const conditions = [];
    const params = [currentUserId, currentUserId];

    const searchQuery = (search || title || '').trim();
    if (searchQuery) {
      conditions.push('(LOWER(e.title) LIKE ? OR LOWER(e.description) LIKE ? OR LOWER(e.tags) LIKE ?)');
      const pattern = `%${searchQuery.toLowerCase()}%`;
      params.push(pattern, pattern, pattern);
    }

    if (category && category.trim().toLowerCase() !== 'all') {
      conditions.push('LOWER(e.category) = ?');
      params.push(category.trim().toLowerCase());
    }

    if (date) {
      conditions.push('substr(e.event_date, 1, 10) = ?');
      params.push(String(date).trim().slice(0, 10));
    }

    if (dateFrom) {
      const fromDate = parseIsoDate(String(dateFrom), 'dateFrom');
      conditions.push('e.event_date >= ?');
      params.push(fromDate.toISOString());
    }

    if (dateTo) {
      const toDate = parseIsoDate(String(dateTo), 'dateTo');
      conditions.push('e.event_date <= ?');
      params.push(toDate.toISOString());
    }

    if (status && status.trim().toLowerCase() !== 'all') {
      const s = status.trim().toLowerCase();
      if (!['upcoming', 'cancelled', 'completed'].includes(s)) {
        throw new AppError(400, 'Invalid status filter', 'VALIDATION_ERROR');
      }
      if (s === 'upcoming') {
        conditions.push("e.status = 'upcoming' AND e.event_date > ?");
        params.push(nowIso);
      } else if (s === 'completed') {
        conditions.push("(e.status = 'completed' OR (e.status = 'upcoming' AND e.event_date <= ?))");
        params.push(nowIso);
      } else {
        conditions.push("e.status = 'cancelled'");
      }
    } else if (effectiveTimeframe === 'upcoming') {
      conditions.push("e.status = 'upcoming' AND e.event_date > ?");
      params.push(nowIso);
    } else if (effectiveTimeframe === 'past') {
      conditions.push("(e.event_date <= ? OR e.status = 'completed')");
      params.push(nowIso);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderDirection = effectiveTimeframe === 'past' ? 'DESC' : 'ASC';

    const rows = db.all(
      `SELECT
        e.*,
        u.name AS organizer_name,
        u.email AS organizer_email,
        (
          SELECT COUNT(*)
          FROM registrations r
          WHERE r.event_id = e.id AND r.status IN ('registered', 'attended')
        ) AS registered_count,
        (
          SELECT r2.id
          FROM registrations r2
          WHERE r2.event_id = e.id
            AND r2.student_id = ?
            AND r2.status IN ('registered', 'attended')
          LIMIT 1
        ) AS my_registration_id,
        (
          SELECT r3.status
          FROM registrations r3
          WHERE r3.event_id = e.id
            AND r3.student_id = ?
            AND r3.status IN ('registered', 'attended')
          LIMIT 1
        ) AS my_registration_status
      FROM events e
      JOIN users u ON u.id = e.organizer_id
      ${whereClause}
      ORDER BY e.event_date ${orderDirection}`,
      params
    );

    const now = new Date();
    const events = rows.map((row) => formatEventRow(row, req.user ? req.user.id : null, now));

    res.json({
      count: events.length,
      events,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/events/:id - Single event details
router.get('/:id', optionalAuth, (req, res, next) => {
  try {
    const eventId = parsePositiveId(req.params.id, 'event ID');
    const event = getEventWithCounts(eventId, req.user ? req.user.id : null);
    res.json({ event });
  } catch (err) {
    next(err);
  }
});

// POST /api/events - Create an event (organizer or admin only)
router.post('/', authenticate, authorize('organizer', 'admin'), (req, res, next) => {
  try {
    const input = extractEventInput(req.body || {});

    if (!input.title || typeof input.title !== 'string' || input.title.trim().length < 3) {
      throw new AppError(400, 'Event title must be at least 3 characters', 'VALIDATION_ERROR');
    }
    if (
      !input.description ||
      typeof input.description !== 'string' ||
      input.description.trim().length < 10
    ) {
      throw new AppError(
        400,
        'Event description must be at least 10 characters',
        'VALIDATION_ERROR'
      );
    }
    if (!input.venue || typeof input.venue !== 'string' || input.venue.trim().length < 2) {
      throw new AppError(400, 'Event venue is required', 'VALIDATION_ERROR');
    }

    const eventDate = parseIsoDate(input.event_date, 'event_date');
    const deadlineDate = parseIsoDate(input.registration_deadline, 'registration_deadline');
    const now = new Date();

    if (eventDate <= now) {
      throw new AppError(400, 'Event date must be in the future', 'INVALID_EVENT_DATE');
    }
    if (deadlineDate > eventDate) {
      throw new AppError(
        400,
        'Registration deadline cannot be after the event date',
        'INVALID_DEADLINE'
      );
    }

    let endDateIso = null;
    if (input.end_date) {
      const endDate = parseIsoDate(input.end_date, 'end_date');
      if (endDate < eventDate) {
        throw new AppError(400, 'Event end_date cannot be before event_date', 'INVALID_DATE');
      }
      endDateIso = endDate.toISOString();
    }

    const maxCapacity = parseCapacity(input.max_capacity, 'max_capacity');

    let organizerId = req.user.id;
    if (req.user.role === 'admin' && input.organizer_id !== undefined) {
      const assignedId = parsePositiveId(input.organizer_id, 'organizer_id');
      const organizer = db.get(
        "SELECT id, role FROM users WHERE id = ? AND role IN ('organizer', 'admin')",
        [assignedId]
      );
      if (!organizer) {
        throw new AppError(
          404,
          'Specified organizer_id does not belong to an organizer or admin',
          'ORGANIZER_NOT_FOUND'
        );
      }
      organizerId = assignedId;
    }

    const nowIso = now.toISOString();
    const tags = normalizeTags(input.tags);
    const learningHours =
      input.learning_hours && Number(input.learning_hours) > 0
        ? Math.min(48, Math.round(Number(input.learning_hours)))
        : 4;

    const result = db.run(
      `INSERT INTO events (
        title, description, category, level, tags, venue,
        event_date, end_date, registration_deadline, max_capacity,
        learning_hours, status, organizer_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upcoming', ?, ?, ?)`,
      [
        input.title.trim(),
        input.description.trim(),
        (input.category && String(input.category).trim()) || 'Technology',
        (input.level && String(input.level).trim()) || 'All Levels',
        JSON.stringify(tags),
        input.venue.trim(),
        eventDate.toISOString(),
        endDateIso,
        deadlineDate.toISOString(),
        maxCapacity,
        learningHours,
        organizerId,
        nowIso,
        nowIso,
      ]
    );

    const created = getEventWithCounts(result.lastInsertRowid, req.user.id);
    res.status(201).json({
      message: 'Event created successfully',
      event: created,
    });
  } catch (err) {
    next(err);
  }
});

// Shared handler for PUT /api/events/:id and PATCH /api/events/:id
function handleUpdateEvent(req, res, next) {
  try {
    const eventId = parsePositiveId(req.params.id, 'event ID');
    const existing = getEventWithCounts(eventId, req.user.id);
    ensureEventManager(existing, req.user);

    const input = extractEventInput(req.body || {});
    const updates = {};

    if (input.title !== undefined) {
      if (typeof input.title !== 'string' || input.title.trim().length < 3) {
        throw new AppError(400, 'Event title must be at least 3 characters', 'VALIDATION_ERROR');
      }
      updates.title = input.title.trim();
    }

    if (input.description !== undefined) {
      if (typeof input.description !== 'string' || input.description.trim().length < 10) {
        throw new AppError(
          400,
          'Event description must be at least 10 characters',
          'VALIDATION_ERROR'
        );
      }
      updates.description = input.description.trim();
    }

    if (input.venue !== undefined) {
      if (typeof input.venue !== 'string' || input.venue.trim().length < 2) {
        throw new AppError(400, 'Event venue cannot be empty', 'VALIDATION_ERROR');
      }
      updates.venue = input.venue.trim();
    }

    if (input.category !== undefined) {
      updates.category = String(input.category).trim() || existing.category;
    }

    if (input.level !== undefined) {
      updates.level = String(input.level).trim() || existing.level;
    }

    if (input.tags !== undefined) {
      updates.tags = JSON.stringify(normalizeTags(input.tags));
    }

    const nextEventDate =
      input.event_date !== undefined
        ? parseIsoDate(input.event_date, 'event_date')
        : new Date(existing.event_date);

    const nextDeadline =
      input.registration_deadline !== undefined
        ? parseIsoDate(input.registration_deadline, 'registration_deadline')
        : new Date(existing.registration_deadline);

    if (nextDeadline > nextEventDate) {
      throw new AppError(
        400,
        'Registration deadline cannot be after the event date',
        'INVALID_DEADLINE'
      );
    }

    if (input.event_date !== undefined) {
      updates.event_date = nextEventDate.toISOString();
    }
    if (input.registration_deadline !== undefined) {
      updates.registration_deadline = nextDeadline.toISOString();
    }

    if (input.end_date !== undefined) {
      if (input.end_date === null || input.end_date === '') {
        updates.end_date = null;
      } else {
        const nextEndDate = parseIsoDate(input.end_date, 'end_date');
        if (nextEndDate < nextEventDate) {
          throw new AppError(400, 'Event end_date cannot be before event_date', 'INVALID_DATE');
        }
        updates.end_date = nextEndDate.toISOString();
      }
    }

    if (input.max_capacity !== undefined) {
      const nextCapacity = parseCapacity(input.max_capacity, 'max_capacity');
      if (nextCapacity < existing.registered_count) {
        throw new AppError(
          400,
          `Cannot reduce max_capacity (${nextCapacity}) below current registrations (${existing.registered_count})`,
          'CAPACITY_BELOW_REGISTERED'
        );
      }
      updates.max_capacity = nextCapacity;
    }

    if (input.status !== undefined) {
      const normalizedStatus = String(input.status).toLowerCase().trim();
      if (!['upcoming', 'cancelled', 'completed'].includes(normalizedStatus)) {
        throw new AppError(
          400,
          'Status must be upcoming, cancelled, or completed',
          'INVALID_STATUS'
        );
      }
      updates.status = normalizedStatus;
    }

    if (Object.keys(updates).length === 0) {
      throw new AppError(400, 'No valid fields provided for update', 'VALIDATION_ERROR');
    }

    updates.updated_at = new Date().toISOString();

    const setClauses = Object.keys(updates).map((col) => `${col} = ?`);
    const values = Object.values(updates);
    values.push(eventId);

    db.run(`UPDATE events SET ${setClauses.join(', ')} WHERE id = ?`, values);

    const updated = getEventWithCounts(eventId, req.user.id);
    res.json({
      message: 'Event updated successfully',
      event: updated,
    });
  } catch (err) {
    next(err);
  }
}

router.put('/:id', authenticate, authorize('organizer', 'admin'), handleUpdateEvent);
router.patch('/:id', authenticate, authorize('organizer', 'admin'), handleUpdateEvent);

// Shared cancel event handler
function handleCancelEvent(req, res, next) {
  try {
    const eventId = parsePositiveId(req.params.id, 'event ID');
    const existing = getEventWithCounts(eventId, req.user.id);
    ensureEventManager(existing, req.user);

    if (existing.status === 'cancelled') {
      throw new AppError(400, 'Event is already cancelled', 'ALREADY_CANCELLED');
    }

    const nowIso = new Date().toISOString();
    db.run("UPDATE events SET status = 'cancelled', updated_at = ? WHERE id = ?", [
      nowIso,
      eventId,
    ]);

    const updated = getEventWithCounts(eventId, req.user.id);
    res.json({
      message: 'Event cancelled successfully',
      event: updated,
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/events/:id/cancel and DELETE /api/events/:id
router.patch('/:id/cancel', authenticate, authorize('organizer', 'admin'), handleCancelEvent);
router.delete('/:id', authenticate, authorize('organizer', 'admin'), handleCancelEvent);

// POST /api/events/:id/register - Student registers for an upcoming event
router.post('/:id/register', authenticate, authorize('student'), (req, res, next) => {
  try {
    const eventId = parsePositiveId(req.params.id, 'event ID');
    const studentId = req.user.id;

    const registration = db.transaction(() => {
      const event = db.get('SELECT * FROM events WHERE id = ?', [eventId]);
      if (!event) {
        throw new AppError(404, `Event with ID ${eventId} not found`, 'EVENT_NOT_FOUND');
      }

      if (event.status === 'cancelled') {
        throw new AppError(
          400,
          'Cannot register for a cancelled event',
          'EVENT_CANCELLED'
        );
      }

      const now = new Date();
      if (event.status === 'completed' || new Date(event.event_date) <= now) {
        throw new AppError(400, 'Cannot register for a past event', 'EVENT_PAST');
      }

      if (new Date(event.registration_deadline) < now) {
        throw new AppError(
          400,
          'Registration deadline for this event has passed',
          'DEADLINE_PASSED'
        );
      }

      const duplicate = db.get(
        `SELECT id, status FROM registrations
         WHERE event_id = ? AND student_id = ? AND status IN ('registered', 'attended')`,
        [eventId, studentId]
      );
      if (duplicate) {
        throw new AppError(
          409,
          'You are already registered for this event',
          'DUPLICATE_REGISTRATION'
        );
      }

      const countRow = db.get(
        `SELECT COUNT(*) AS count FROM registrations
         WHERE event_id = ? AND status IN ('registered', 'attended')`,
        [eventId]
      );
      const currentCount = Number(countRow ? countRow.count : 0);

      if (currentCount >= event.max_capacity) {
        throw new AppError(
          409,
          'Event has reached maximum capacity; no seats available',
          'EVENT_FULL'
        );
      }

      const nowIso = now.toISOString();
      const inserted = db.run(
        `INSERT INTO registrations (event_id, student_id, status, registered_at)
         VALUES (?, ?, 'registered', ?)`,
        [eventId, studentId, nowIso],
        { persist: false }
      );

      return db.get('SELECT * FROM registrations WHERE id = ?', [inserted.lastInsertRowid]);
    });

    const updatedEvent = getEventWithCounts(eventId, studentId);

    res.status(201).json({
      message: 'Registered for event successfully',
      registration,
      event: updatedEvent,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/events/:id/registrations - View attendees (authorized organizer or admin)
router.get('/:id/registrations', authenticate, authorize('organizer', 'admin'), (req, res, next) => {
  try {
    const eventId = parsePositiveId(req.params.id, 'event ID');
    const event = getEventWithCounts(eventId, req.user.id);
    ensureEventManager(event, req.user);

    const searchQuery = (req.query.search || '').trim().toLowerCase();
    const statusFilter = (req.query.status || '').trim().toLowerCase();

    const conditions = ['r.event_id = ?'];
    const params = [eventId];

    if (searchQuery) {
      conditions.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)');
      const pattern = `%${searchQuery}%`;
      params.push(pattern, pattern);
    }

    if (statusFilter && statusFilter !== 'all') {
      if (!['registered', 'cancelled', 'attended'].includes(statusFilter)) {
        throw new AppError(400, 'Invalid registration status filter', 'VALIDATION_ERROR');
      }
      conditions.push('r.status = ?');
      params.push(statusFilter);
    } else {
      conditions.push("r.status IN ('registered', 'attended')");
    }

    const attendees = db.all(
      `SELECT
        r.id AS registration_id,
        r.status AS registration_status,
        r.registered_at,
        r.cancelled_at,
        u.id AS student_id,
        u.name AS student_name,
        u.email AS student_email,
        u.department
      FROM registrations r
      JOIN users u ON u.id = r.student_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY r.registered_at DESC`,
      params
    );

    const registrationStatus = computeRegistrationStatus(event, event.registered_count);

    res.json({
      event_id: event.id,
      event_title: event.title,
      total_registrations: event.registered_count,
      max_capacity: event.max_capacity,
      available_seats: event.available_seats,
      registration_status: registrationStatus,
      attendee_count: attendees.length,
      attendees,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
