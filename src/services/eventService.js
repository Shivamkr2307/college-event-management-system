const db = require('../db/database');
const { AppError } = require('../utils/errors');

function computeRegistrationStatus(event, registeredCount, now = new Date()) {
  if (event.status === 'cancelled') return 'cancelled';
  const eventDate = new Date(event.event_date);
  if (event.status === 'completed' || eventDate <= now) return 'completed';
  const deadline = new Date(event.registration_deadline);
  if (deadline < now) return 'deadline_passed';
  if (registeredCount >= event.max_capacity) return 'full';
  return 'open';
}

function formatEventRow(row, currentUserId = null, now = new Date()) {
  const registeredCount = Number(row.registered_count || 0);
  const maxCapacity = Number(row.max_capacity);
  const availableSeats = Math.max(0, maxCapacity - registeredCount);
  const eventDate = new Date(row.event_date);
  const deadline = new Date(row.registration_deadline);
  const isPast = eventDate <= now || row.status === 'completed';
  const isDeadlinePassed = deadline < now;
  const isFull = registeredCount >= maxCapacity;
  const registrationStatus = computeRegistrationStatus(row, registeredCount, now);

  let tags = [];
  try {
    tags = typeof row.tags === 'string' ? JSON.parse(row.tags) : row.tags || [];
  } catch (_e) {
    tags = [];
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    level: row.level,
    tags,
    venue: row.venue,
    event_date: row.event_date,
    end_date: row.end_date,
    registration_deadline: row.registration_deadline,
    max_capacity: maxCapacity,
    registered_count: registeredCount,
    available_seats: availableSeats,
    is_full: isFull,
    is_past: isPast,
    is_deadline_passed: isDeadlinePassed,
    registration_status: registrationStatus,
    rating: Number(row.rating || 4.8),
    learning_hours: Number(row.learning_hours || 4),
    status: row.status === 'upcoming' && eventDate <= now ? 'completed' : row.status,
    organizer_id: row.organizer_id,
    organizer_name: row.organizer_name || null,
    organizer_email: row.organizer_email || null,
    my_registration_id: row.my_registration_id || null,
    my_registration_status: row.my_registration_status || null,
    is_registered:
      Boolean(currentUserId) &&
      (row.my_registration_status === 'registered' || row.my_registration_status === 'attended'),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function getEventWithCounts(eventId, currentUserId = null) {
  const row = db.get(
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
    WHERE e.id = ?`,
    [currentUserId || -1, currentUserId || -1, eventId]
  );

  if (!row) {
    throw new AppError(404, `Event with ID ${eventId} not found`, 'EVENT_NOT_FOUND');
  }

  return formatEventRow(row, currentUserId);
}

function ensureEventManager(event, user) {
  if (!user) {
    throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
  }
  if (user.role === 'admin') {
    return;
  }
  if (user.role === 'organizer' && Number(event.organizer_id) === Number(user.id)) {
    return;
  }
  throw new AppError(
    403,
    'You are not authorized to manage or inspect registrations for this event',
    'FORBIDDEN_EVENT_ACCESS'
  );
}

module.exports = {
  computeRegistrationStatus,
  formatEventRow,
  getEventWithCounts,
  ensureEventManager,
};
