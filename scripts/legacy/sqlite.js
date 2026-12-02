import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
export const DATABASE_PATH = resolve(scriptDir, '../../data/legacy/sqlite/performance.db')

let database = null

const schema = `
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    period_start TEXT,
    period_end TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    project_type TEXT NOT NULL DEFAULT 'monthly',
    description TEXT NOT NULL DEFAULT '',
    source_file TEXT,
    created_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS project_employees (
    project_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    target_hours REAL NOT NULL DEFAULT 0,
    target_output REAL NOT NULL DEFAULT 0,
    output_unit TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, employee_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS performance_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    target_hours REAL NOT NULL DEFAULT 0,
    target_output REAL NOT NULL DEFAULT 0,
    output_unit TEXT NOT NULL DEFAULT '',
    output_value REAL NOT NULL DEFAULT 0,
    output_seconds REAL NOT NULL DEFAULT 0,
    output_items REAL NOT NULL DEFAULT 0,
    standard_hours REAL NOT NULL DEFAULT 0,
    base_standard_hours REAL NOT NULL DEFAULT 0,
    daily_standard_hours REAL NOT NULL DEFAULT 0,
    followup_count REAL NOT NULL DEFAULT 0,
    followup_hours REAL NOT NULL DEFAULT 0,
    total_hours REAL NOT NULL DEFAULT 0,
    excess_rate REAL NOT NULL DEFAULT 0,
    coefficient REAL NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE (project_id, employee_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS task_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    task_name TEXT NOT NULL,
    weeks_json TEXT NOT NULL DEFAULT '[]',
    unit_seconds REAL NOT NULL DEFAULT 0,
    difficulty REAL NOT NULL DEFAULT 1,
    output_seconds REAL NOT NULL DEFAULT 0,
    standard_hours REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT,
    updated_at TEXT,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS daily_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    employee_id INTEGER NOT NULL,
    work_date TEXT NOT NULL,
    task_name TEXT NOT NULL,
    output_value REAL NOT NULL DEFAULT 0,
    unit_seconds REAL NOT NULL DEFAULT 0,
    standard_hours REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT,
    updated_at TEXT,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_projects_period ON projects(year, month);
  CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
  CREATE INDEX IF NOT EXISTS idx_results_project ON performance_results(project_id);
  CREATE INDEX IF NOT EXISTS idx_results_employee ON performance_results(employee_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_project ON task_entries(project_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_employee ON task_entries(employee_id);
  CREATE INDEX IF NOT EXISTS idx_daily_project ON daily_entries(project_id);
  CREATE INDEX IF NOT EXISTS idx_daily_employee ON daily_entries(employee_id);
  CREATE INDEX IF NOT EXISTS idx_daily_date ON daily_entries(work_date);
`

function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

function migrateSchema(db) {
  ensureColumn(db, 'projects', 'project_type', "TEXT NOT NULL DEFAULT 'monthly'")
  ensureColumn(db, 'projects', 'description', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'project_employees', 'target_output', 'REAL NOT NULL DEFAULT 0')
  ensureColumn(db, 'project_employees', 'output_unit', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'performance_results', 'target_output', 'REAL NOT NULL DEFAULT 0')
  ensureColumn(db, 'performance_results', 'output_unit', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'performance_results', 'base_standard_hours', 'REAL NOT NULL DEFAULT 0')
  ensureColumn(db, 'performance_results', 'daily_standard_hours', 'REAL NOT NULL DEFAULT 0')
  ensureColumn(db, 'daily_entries', 'source_file', 'TEXT')
  ensureColumn(db, 'daily_entries', 'source_key', 'TEXT')
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_import_source_key
    ON daily_entries(project_id, source_key)
    WHERE source_key IS NOT NULL
  `)
  db.prepare(`
    UPDATE performance_results
    SET base_standard_hours = standard_hours
    WHERE base_standard_hours = 0 AND daily_standard_hours = 0 AND standard_hours <> 0
  `).run()
}

export function initDatabase() {
  if (database) return database

  mkdirSync(dirname(DATABASE_PATH), { recursive: true })
  database = new DatabaseSync(DATABASE_PATH)
  database.exec('PRAGMA foreign_keys = ON;')
  database.exec('PRAGMA journal_mode = WAL;')
  database.exec(schema)
  migrateSchema(database)

  return database
}

export function getDb() {
  return database || initDatabase()
}

export function closeDatabase() {
  if (database) {
    database.close()
    database = null
  }
}

export function transaction(callback) {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = callback(db)
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Preserve the original error when rollback is not possible.
    }
    throw error
  }
}
