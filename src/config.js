require('dotenv').config();
const path = require('path');

const isVercel = Boolean(process.env.VERCEL);

const defaultDbPath = isVercel
  ? '/tmp/events.db'
  : path.join(process.cwd(), 'data', 'events.db');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  jwtSecret:
    process.env.JWT_SECRET || 'college-event-system-dev-secret-change-in-prod',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  dbPath: process.env.DB_PATH || defaultDbPath,
  nodeEnv: process.env.NODE_ENV || 'development',
  bcryptRounds: 10,
  roles: ['student', 'organizer', 'admin'],
};
