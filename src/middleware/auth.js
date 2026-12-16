const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db/database');
const { AppError } = require('../utils/errors');

function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

function resolveUserFromToken(token) {
  const payload = jwt.verify(token, config.jwtSecret);
  const user = db.get(
    'SELECT id, name, email, role, department, created_at FROM users WHERE id = ?',
    [payload.id]
  );
  return user || null;
}

function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError(401, 'Authentication token is required', 'UNAUTHORIZED'));
  }

  try {
    const user = resolveUserFromToken(token);
    if (!user) {
      return next(new AppError(401, 'User account no longer exists', 'UNAUTHORIZED'));
    }
    req.user = user;
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(new AppError(401, 'Authentication token has expired', 'TOKEN_EXPIRED'));
    }
    return next(new AppError(401, 'Invalid authentication token', 'INVALID_TOKEN'));
  }
}

function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next();
  }

  try {
    const user = resolveUserFromToken(token);
    if (user) {
      req.user = user;
    }
  } catch (_err) {
    // Ignore invalid optional tokens so public endpoints remain accessible
  }
  return next();
}

function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          `Access denied: requires one of [${allowedRoles.join(', ')}] role`,
          'FORBIDDEN'
        )
      );
    }
    return next();
  };
}

module.exports = {
  signToken,
  authenticate,
  optionalAuth,
  authorize,
};
