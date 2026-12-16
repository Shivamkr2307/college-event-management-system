class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function notFoundHandler(req, res, next) {
  if (req.path.startsWith('/api/')) {
    return next(
      new AppError(404, `API route ${req.method} ${req.path} not found`, 'ROUTE_NOT_FOUND')
    );
  }
  return next();
}

function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || 500;
  const code = err.code || (statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'ERROR');
  const message =
    statusCode === 500 && process.env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred'
      : err.message || 'An unexpected error occurred';

  const payload = {
    error: code,
    message,
  };

  if (err.details) {
    payload.details = err.details;
  }

  if (statusCode === 500 && process.env.NODE_ENV !== 'test') {
    console.error('[Error]', err);
  }

  res.status(statusCode).json(payload);
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
