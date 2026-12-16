const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const config = require('../config');

let sqlJsPromise = null;
let dbInstance = null;
let activeDbPath = config.dbPath;

async function getSqlJs() {
  if (!sqlJsPromise) {
    const wasmDir = path.dirname(require.resolve('sql.js/dist/sql-wasm.wasm'));
    sqlJsPromise = initSqlJs({
      locateFile: (file) => path.join(wasmDir, file),
    });
  }
  return sqlJsPromise;
}

function ensureDirectory(filePath) {
  if (!filePath || filePath === ':memory:') return;
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function persistDatabase() {
  if (!dbInstance || !activeDbPath || activeDbPath === ':memory:') return;
  try {
    ensureDirectory(activeDbPath);
    const data = dbInstance.export();
    fs.writeFileSync(activeDbPath, Buffer.from(data));
  } catch (err) {
    // On read-only filesystems fallback silently after logging once
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[DB] Persistence skipped:', err.message);
    }
  }
}

function createSchema(db) {
  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'organizer', 'admin')),
      department TEXT DEFAULT 'Computer Science',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Technology',
      level TEXT NOT NULL DEFAULT 'All Levels',
      tags TEXT NOT NULL DEFAULT '[]',
      venue TEXT NOT NULL,
      event_date TEXT NOT NULL,
      end_date TEXT,
      registration_deadline TEXT NOT NULL,
      max_capacity INTEGER NOT NULL CHECK(max_capacity > 0),
      rating REAL NOT NULL DEFAULT 4.8,
      learning_hours INTEGER NOT NULL DEFAULT 4,
      status TEXT NOT NULL DEFAULT 'upcoming' CHECK(status IN ('upcoming', 'cancelled', 'completed')),
      organizer_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organizer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'registered' CHECK(status IN ('registered', 'cancelled', 'attended')),
      registered_at TEXT NOT NULL,
      cancelled_at TEXT,
      FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_events_date ON events(event_date);
    CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
    CREATE INDEX IF NOT EXISTS idx_events_organizer ON events(organizer_id);
    CREATE INDEX IF NOT EXISTS idx_registrations_event ON registrations(event_id);
    CREATE INDEX IF NOT EXISTS idx_registrations_student ON registrations(student_id);
  `);
}

async function initDatabase(customPath) {
  if (dbInstance && (!customPath || customPath === activeDbPath)) {
    return dbInstance;
  }

  activeDbPath = customPath || config.dbPath;
  const SQL = await getSqlJs();

  let loadedBuffer = null;
  if (activeDbPath !== ':memory:' && fs.existsSync(activeDbPath)) {
    loadedBuffer = fs.readFileSync(activeDbPath);
  }

  dbInstance = loadedBuffer ? new SQL.Database(loadedBuffer) : new SQL.Database();
  createSchema(dbInstance);
  persistDatabase();
  return dbInstance;
}

function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function getDb() {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

function all(sql, params = []) {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function run(sql, params = [], { persist = true } = {}) {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();

  const changes = db.getRowsModified();
  const lastRow = get('SELECT last_insert_rowid() AS id');
  if (persist) {
    persistDatabase();
  }
  return {
    changes,
    lastInsertRowid: lastRow ? lastRow.id : null,
  };
}

function transaction(fn) {
  const db = getDb();
  db.run('BEGIN TRANSACTION');
  try {
    const result = fn();
    db.run('COMMIT');
    persistDatabase();
    return result;
  } catch (err) {
    try {
      db.run('ROLLBACK');
    } catch (_rollbackErr) {
      // ignore rollback error
    }
    throw err;
  }
}

module.exports = {
  initDatabase,
  closeDatabase,
  getDb,
  all,
  get,
  run,
  transaction,
  persistDatabase,
};
