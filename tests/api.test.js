const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const db = require('../src/db/database');
const { createApp, ensureInitialized, resetInitForTests } = require('../src/app');

let server;
let baseUrl;

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function futureIso(days, hours = 10) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hours, 0, 0, 0);
  return d.toISOString();
}

describe('College Event & Registration Management System API', () => {
  let adminToken;
  let organizer1Token;
  let organizer2Token;
  let student1Token;
  let student2Token;
  let createdEventId;
  let smallEventId;
  let student1RegId;

  before(async () => {
    process.env.NODE_ENV = 'test';
    resetInitForTests();
    await ensureInitialized(':memory:');
    const app = createApp({ dbPath: ':memory:' });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    db.closeDatabase();
  });

  it('serves health check and API docs', async () => {
    const health = await request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const docs = await request('/api/docs');
    assert.equal(docs.status, 200);
    assert.ok(Array.isArray(docs.data.endpoints));
  });

  it('registers a student with bcrypt hashing and prevents role escalation', async () => {
    const forbidden = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Sneaky User',
        email: 'sneaky@mohandas.edu',
        password: 'Password123!',
        role: 'admin',
      },
    });
    assert.equal(forbidden.status, 403);

    const reg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Test Student One',
        email: 'test.student1@mohandas.edu',
        password: 'Password123!',
        department: 'Computer Science',
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.token);
    assert.equal(reg.data.user.role, 'student');
    assert.equal(reg.data.user.password_hash, undefined);
    student1Token = reg.data.token;

    // Verify bcrypt hash in DB
    const row = db.get('SELECT password_hash FROM users WHERE email = ?', [
      'test.student1@mohandas.edu',
    ]);
    assert.ok(row.password_hash.startsWith('$2'));
    assert.notEqual(row.password_hash, 'Password123!');

    const reg2 = await request('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Test Student Two',
        email: 'test.student2@mohandas.edu',
        password: 'Password123!',
      },
    });
    assert.equal(reg2.status, 201);
    student2Token = reg2.data.token;
  });

  it('authenticates seeded admin and organizer accounts with JWT', async () => {
    const adminLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@mohandas.edu', password: 'Password123!' },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.data.token;

    const org1Login = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'sarah.johnson@mohandas.edu', password: 'Password123!' },
    });
    assert.equal(org1Login.status, 200);
    organizer1Token = org1Login.data.token;

    const org2Login = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'cultural@mohandas.edu', password: 'Password123!' },
    });
    assert.equal(org2Login.status, 200);
    organizer2Token = org2Login.data.token;

    const badLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@mohandas.edu', password: 'WrongPassword!' },
    });
    assert.equal(badLogin.status, 401);
  });

  it('restricts event creation to organizers/admins and validates dates & capacity', async () => {
    const studentCreate = await request('/api/events', {
      method: 'POST',
      token: student1Token,
      body: {
        title: 'Unauthorized Event',
        description: 'Students should not create events',
        venue: 'Room 101',
        event_date: futureIso(5),
        registration_deadline: futureIso(4),
        max_capacity: 20,
      },
    });
    assert.equal(studentCreate.status, 403);

    const badDeadline = await request('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Invalid Deadline Event',
        description: 'Deadline cannot be after event date',
        venue: 'Lab 2',
        event_date: futureIso(5),
        registration_deadline: futureIso(7),
        max_capacity: 20,
      },
    });
    assert.equal(badDeadline.status, 400);

    const badCapacity = await request('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Zero Capacity Event',
        description: 'Capacity must be positive',
        venue: 'Lab 2',
        event_date: futureIso(5),
        registration_deadline: futureIso(4),
        max_capacity: 0,
      },
    });
    assert.equal(badCapacity.status, 400);

    const validCreate = await request('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Systems Engineering Colloquium',
        description: 'Deep dive into distributed consensus and fault-tolerant systems.',
        category: 'Academic',
        venue: 'Lecture Hall C',
        event_date: futureIso(8),
        registration_deadline: futureIso(7),
        max_capacity: 25,
        tags: ['Distributed Systems', 'Architecture'],
      },
    });
    assert.equal(validCreate.status, 201);
    createdEventId = validCreate.data.event.id;
    assert.equal(validCreate.data.event.available_seats, 25);

    const smallCreate = await request('/api/events', {
      method: 'POST',
      token: organizer1Token,
      body: {
        title: 'Tiny Quantum Lab',
        description: 'Single-seat hands-on lab session for quantum computing.',
        category: 'Technology',
        venue: 'Quantum Room',
        event_date: futureIso(9),
        registration_deadline: futureIso(8),
        max_capacity: 1,
      },
    });
    assert.equal(smallCreate.status, 201);
    smallEventId = smallCreate.data.event.id;
  });

  it('lists upcoming and past events and supports searching by title, category, and date', async () => {
    const upcoming = await request('/api/events?timeframe=upcoming');
    assert.equal(upcoming.status, 200);
    assert.ok(upcoming.data.events.every((e) => !e.is_past));

    const past = await request('/api/events?timeframe=past');
    assert.equal(past.status, 200);
    assert.ok(past.data.events.length >= 1);
    assert.ok(past.data.events.every((e) => e.is_past));

    const byTitle = await request('/api/events?search=Colloquium');
    assert.equal(byTitle.status, 200);
    assert.equal(byTitle.data.events.length, 1);
    assert.equal(byTitle.data.events[0].id, createdEventId);

    const byCategory = await request('/api/events?category=Cultural');
    assert.equal(byCategory.status, 200);
    assert.ok(byCategory.data.events.every((e) => e.category === 'Cultural'));

    const targetDate = futureIso(8).slice(0, 10);
    const byDate = await request(`/api/events?date=${targetDate}`);
    assert.equal(byDate.status, 200);
    assert.ok(byDate.data.events.some((e) => e.id === createdEventId));
  });

  it('enforces organizer ownership on updates, cancellations, and attendee lists', async () => {
    const wrongOrgUpdate = await request(`/api/events/${createdEventId}`, {
      method: 'PUT',
      token: organizer2Token,
      body: { venue: 'Hijacked Room' },
    });
    assert.equal(wrongOrgUpdate.status, 403);

    const wrongOrgAttendees = await request(`/api/events/${createdEventId}/registrations`, {
      token: organizer2Token,
    });
    assert.equal(wrongOrgAttendees.status, 403);

    const ownUpdate = await request(`/api/events/${createdEventId}`, {
      method: 'PUT',
      token: organizer1Token,
      body: { venue: 'Main Seminar Auditorium' },
    });
    assert.equal(ownUpdate.status, 200);
    assert.equal(ownUpdate.data.event.venue, 'Main Seminar Auditorium');

    // Admin can inspect any organizer's event
    const adminCheck = await request(`/api/events/${createdEventId}/registrations`, {
      token: adminToken,
    });
    assert.equal(adminCheck.status, 200);
  });

  it('handles student registration, duplicates, capacity limits, deadlines, and cancellation', async () => {
    // Register student 1 for createdEventId
    const reg1 = await request(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(reg1.status, 201);
    student1RegId = reg1.data.registration.id;
    assert.equal(reg1.data.event.registered_count, 1);
    assert.equal(reg1.data.event.available_seats, 24);

    // Prevent duplicate registration
    const dup = await request(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.error, 'DUPLICATE_REGISTRATION');

    // Fill smallEventId (capacity 1) and verify second student is rejected with EVENT_FULL
    const fill1 = await request(`/api/events/${smallEventId}/register`, {
      method: 'POST',
      token: student1Token,
    });
    assert.equal(fill1.status, 201);

    const fullReject = await request(`/api/events/${smallEventId}/register`, {
      method: 'POST',
      token: student2Token,
    });
    assert.equal(fullReject.status, 409);
    assert.equal(fullReject.data.error, 'EVENT_FULL');

    // Student 1 sees only their own registrations
    const myRegs = await request('/api/registrations/my', { token: student1Token });
    assert.equal(myRegs.status, 200);
    assert.equal(myRegs.data.count, 2);

    // Student 2 cannot cancel Student 1's registration
    const otherCancel = await request(`/api/registrations/${student1RegId}`, {
      method: 'DELETE',
      token: student2Token,
    });
    assert.equal(otherCancel.status, 403);

    // Student 1 cancels own registration
    const selfCancel = await request(`/api/registrations/${student1RegId}`, {
      method: 'DELETE',
      token: student1Token,
    });
    assert.equal(selfCancel.status, 200);
    assert.equal(selfCancel.data.registration.status, 'cancelled');

    // Reject registration after deadline
    const pastDeadlineIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    db.run('UPDATE events SET registration_deadline = ? WHERE id = ?', [
      pastDeadlineIso,
      createdEventId,
    ]);

    const lateReg = await request(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student2Token,
    });
    assert.equal(lateReg.status, 400);
    assert.equal(lateReg.data.error, 'DEADLINE_PASSED');
  });

  it('provides organizer dashboard metrics and searchable attendee lists', async () => {
    const summary = await request('/api/organizer/summary', { token: organizer1Token });
    assert.equal(summary.status, 200);
    assert.ok(summary.data.summary.total_events >= 2);
    assert.ok(summary.data.summary.total_registrations >= 1);

    const searchMatch = await request(
      `/api/events/${smallEventId}/registrations?search=student1`,
      { token: organizer1Token }
    );
    assert.equal(searchMatch.status, 200);
    assert.equal(searchMatch.data.attendees.length, 1);
    assert.equal(searchMatch.data.attendees[0].student_email, 'test.student1@mohandas.edu');
    assert.equal(searchMatch.data.available_seats, 0);
    assert.equal(searchMatch.data.registration_status, 'full');

    const searchEmpty = await request(
      `/api/events/${smallEventId}/registrations?search=nobody`,
      { token: organizer1Token }
    );
    assert.equal(searchEmpty.status, 200);
    assert.equal(searchEmpty.data.attendees.length, 0);
  });

  it('returns meaningful 400/404 errors for invalid or missing IDs and prevents cancelled event registration', async () => {
    const invalidId = await request('/api/events/not-a-number');
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.data.error, 'INVALID_ID');

    const missingId = await request('/api/events/999999');
    assert.equal(missingId.status, 404);
    assert.equal(missingId.data.error, 'EVENT_NOT_FOUND');

    const cancelEvent = await request(`/api/events/${createdEventId}/cancel`, {
      method: 'PATCH',
      token: organizer1Token,
    });
    assert.equal(cancelEvent.status, 200);
    assert.equal(cancelEvent.data.event.status, 'cancelled');

    const registerCancelled = await request(`/api/events/${createdEventId}/register`, {
      method: 'POST',
      token: student2Token,
    });
    assert.equal(registerCancelled.status, 400);
    assert.equal(registerCancelled.data.error, 'EVENT_CANCELLED');
  });
});
