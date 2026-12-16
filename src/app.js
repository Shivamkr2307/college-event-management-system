const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const db = require('./db/database');
const { seedIfEmpty } = require('./db/seed');
const { authRouter, adminRouter } = require('./routes/auth');
const eventsRouter = require('./routes/events');
const registrationsRouter = require('./routes/registrations');
const organizerRouter = require('./routes/organizer');
const { notFoundHandler, errorHandler } = require('./utils/errors');

let initPromise = null;

async function ensureInitialized(dbPath) {
  if (!initPromise) {
    initPromise = (async () => {
      await db.initDatabase(dbPath);
      seedIfEmpty();
    })();
  }
  return initPromise;
}

function resetInitForTests() {
  initPromise = null;
}

function createApp(options = {}) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Ensure DB is initialized on first request (serverless-safe)
  app.use(async (_req, _res, next) => {
    try {
      await ensureInitialized(options.dbPath);
      next();
    } catch (err) {
      next(err);
    }
  });

  // Health & API specification summary
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'College Event & Registration Management System',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/docs', (_req, res) => {
    res.json({
      title: 'College Event & Registration Management System API',
      version: '1.0.0',
      auth: 'Bearer JWT token in Authorization header',
      roles: ['student', 'organizer', 'admin'],
      endpoints: [
        { method: 'POST', path: '/api/auth/register', access: 'Public', purpose: 'Register student account' },
        { method: 'POST', path: '/api/auth/login', access: 'Public', purpose: 'Authenticate and receive JWT' },
        { method: 'GET', path: '/api/auth/me', access: 'Authenticated', purpose: 'Current user profile & stats' },
        { method: 'GET', path: '/api/events', access: 'Public / Optional Auth', purpose: 'List & search events (timeframe, category, date, title)' },
        { method: 'GET', path: '/api/events/:id', access: 'Public / Optional Auth', purpose: 'Get event details & seat availability' },
        { method: 'POST', path: '/api/events', access: 'Organizer / Admin', purpose: 'Create a new event' },
        { method: 'PUT', path: '/api/events/:id', access: 'Owning Organizer / Admin', purpose: 'Update event details' },
        { method: 'PATCH', path: '/api/events/:id/cancel', access: 'Owning Organizer / Admin', purpose: 'Cancel an event' },
        { method: 'POST', path: '/api/events/:id/register', access: 'Student', purpose: 'Register for an upcoming event' },
        { method: 'GET', path: '/api/events/:id/registrations', access: 'Owning Organizer / Admin', purpose: 'View & search event attendees' },
        { method: 'GET', path: '/api/registrations/my', access: 'Authenticated', purpose: 'View own registrations' },
        { method: 'DELETE', path: '/api/registrations/:id', access: 'Owning Student / Admin', purpose: 'Cancel a registration when permitted' },
        { method: 'GET', path: '/api/organizer/summary', access: 'Organizer / Admin', purpose: 'Organizer dashboard summary metrics' },
        { method: 'GET', path: '/api/organizer/events', access: 'Organizer / Admin', purpose: 'List organizer managed events' },
        { method: 'GET', path: '/api/admin/users', access: 'Admin', purpose: 'List all users' },
        { method: 'POST', path: '/api/admin/users', access: 'Admin', purpose: 'Create user with specific role' },
        { method: 'PATCH', path: '/api/admin/users/:id/role', access: 'Admin', purpose: 'Update user role' },
      ],
    });
  });

  // API routes
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/registrations', registrationsRouter);
  app.use('/api/organizer', organizerRouter);

  // Serve frontend static assets
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // SPA fallback for non-API routes
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return next();
    }
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const defaultApp = createApp();
defaultApp.createApp = createApp;
defaultApp.ensureInitialized = ensureInitialized;
defaultApp.resetInitForTests = resetInitForTests;

module.exports = defaultApp;
