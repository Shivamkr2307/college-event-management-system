const express = require('express');
const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('../db/database');
const { AppError } = require('../utils/errors');
const { isValidEmail, parsePositiveId } = require('../utils/validators');
const { authenticate, authorize, signToken } = require('../middleware/auth');

const authRouter = express.Router();
const adminRouter = express.Router();

// POST /api/auth/register
authRouter.post('/register', (req, res, next) => {
  try {
    const { name, email, password, department, role } = req.body || {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new AppError(400, 'Name must be at least 2 characters', 'VALIDATION_ERROR');
    }
    if (!isValidEmail(email)) {
      throw new AppError(400, 'A valid email address is required', 'VALIDATION_ERROR');
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      throw new AppError(400, 'Password must be at least 6 characters', 'VALIDATION_ERROR');
    }

    // Public self-registration is restricted to student accounts for security
    const requestedRole = role ? String(role).toLowerCase().trim() : 'student';
    if (requestedRole !== 'student') {
      throw new AppError(
        403,
        'Public registration creates student accounts only. Contact an admin for organizer/admin roles.',
        'ROLE_SELF_ASSIGN_FORBIDDEN'
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.get('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = bcrypt.hashSync(password, config.bcryptRounds);
    const nowIso = new Date().toISOString();

    const result = db.run(
      `INSERT INTO users (name, email, password_hash, role, department, created_at)
       VALUES (?, ?, ?, 'student', ?, ?)`,
      [
        name.trim(),
        normalizedEmail,
        passwordHash,
        (department && String(department).trim()) || 'Computer Science',
        nowIso,
      ]
    );

    const user = db.get(
      'SELECT id, name, email, role, department, created_at FROM users WHERE id = ?',
      [result.lastInsertRowid]
    );
    const token = signToken(user);

    res.status(201).json({
      message: 'Student registered successfully',
      token,
      user,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
authRouter.post('/login', (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!isValidEmail(email) || !password || typeof password !== 'string') {
      throw new AppError(400, 'Email and password are required', 'VALIDATION_ERROR');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const userRow = db.get('SELECT * FROM users WHERE email = ?', [normalizedEmail]);

    if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      department: userRow.department,
      created_at: userRow.created_at,
    };

    const token = signToken(user);

    res.json({
      message: 'Login successful',
      token,
      user,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
authRouter.get('/me', authenticate, (req, res, next) => {
  try {
    const stats = db.get(
      `SELECT
        SUM(CASE WHEN r.status = 'registered' THEN 1 ELSE 0 END) AS active_registrations,
        SUM(CASE WHEN r.status = 'attended' THEN 1 ELSE 0 END) AS completed_events,
        COALESCE(SUM(CASE WHEN r.status = 'attended' THEN e.learning_hours ELSE 0 END), 0) AS learning_hours
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      WHERE r.student_id = ?`,
      [req.user.id]
    );

    res.json({
      user: req.user,
      stats: {
        registered_events: Number(stats?.active_registrations || 0),
        completed_events: Number(stats?.completed_events || 0),
        learning_hours: Number(stats?.learning_hours || 0),
        certificates: Number(stats?.completed_events || 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Admin endpoints for user & role management
// GET /api/admin/users
adminRouter.get('/users', authenticate, authorize('admin'), (_req, res, next) => {
  try {
    const users = db.all(
      'SELECT id, name, email, role, department, created_at FROM users ORDER BY id ASC'
    );
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users - Admin creates student, organizer, or admin user
adminRouter.post('/users', authenticate, authorize('admin'), (req, res, next) => {
  try {
    const { name, email, password, role = 'organizer', department } = req.body || {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      throw new AppError(400, 'Name must be at least 2 characters', 'VALIDATION_ERROR');
    }
    if (!isValidEmail(email)) {
      throw new AppError(400, 'A valid email address is required', 'VALIDATION_ERROR');
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      throw new AppError(400, 'Password must be at least 6 characters', 'VALIDATION_ERROR');
    }
    if (!config.roles.includes(role)) {
      throw new AppError(
        400,
        `Role must be one of: ${config.roles.join(', ')}`,
        'INVALID_ROLE'
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.get('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = bcrypt.hashSync(password, config.bcryptRounds);
    const nowIso = new Date().toISOString();

    const result = db.run(
      `INSERT INTO users (name, email, password_hash, role, department, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        normalizedEmail,
        passwordHash,
        role,
        (department && String(department).trim()) || 'General',
        nowIso,
      ]
    );

    const user = db.get(
      'SELECT id, name, email, role, department, created_at FROM users WHERE id = ?',
      [result.lastInsertRowid]
    );

    res.status(201).json({
      message: `${role} user created successfully`,
      user,
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/users/:id/role
adminRouter.patch('/users/:id/role', authenticate, authorize('admin'), (req, res, next) => {
  try {
    const userId = parsePositiveId(req.params.id, 'user ID');
    const { role } = req.body || {};

    if (!config.roles.includes(role)) {
      throw new AppError(
        400,
        `Role must be one of: ${config.roles.join(', ')}`,
        'INVALID_ROLE'
      );
    }

    const target = db.get(
      'SELECT id, name, email, role, department, created_at FROM users WHERE id = ?',
      [userId]
    );
    if (!target) {
      throw new AppError(404, `User with ID ${userId} not found`, 'USER_NOT_FOUND');
    }

    db.run('UPDATE users SET role = ? WHERE id = ?', [role, userId]);
    const updated = db.get(
      'SELECT id, name, email, role, department, created_at FROM users WHERE id = ?',
      [userId]
    );

    res.json({
      message: 'User role updated successfully',
      user: updated,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = {
  authRouter,
  adminRouter,
};
