const { AppError } = require('./errors');

function parsePositiveId(rawId, label = 'ID') {
  if (rawId === undefined || rawId === null || !/^\d+$/.test(String(rawId).trim())) {
    throw new AppError(400, `Invalid ${label}: must be a positive integer`, 'INVALID_ID');
  }
  const parsed = Number.parseInt(String(rawId).trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AppError(400, `Invalid ${label}: must be a positive integer`, 'INVALID_ID');
  }
  return parsed;
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function parseIsoDate(value, fieldName) {
  if (!value || typeof value !== 'string') {
    throw new AppError(400, `${fieldName} is required and must be a valid ISO date string`, 'VALIDATION_ERROR');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, `${fieldName} is not a valid date`, 'INVALID_DATE');
  }
  return date;
}

function parseCapacity(value, fieldName = 'max_capacity') {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 100000) {
    throw new AppError(
      400,
      `${fieldName} must be an integer between 1 and 100000`,
      'INVALID_CAPACITY'
    );
  }
  return num;
}

function normalizeTags(tags) {
  if (!tags) return [];
  if (Array.isArray(tags)) {
    return tags
      .map((t) => String(t).trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  if (typeof tags === 'string') {
    return tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

module.exports = {
  parsePositiveId,
  isValidEmail,
  parseIsoDate,
  parseCapacity,
  normalizeTags,
};
