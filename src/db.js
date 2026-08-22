/*import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const dbPath = path.resolve(
  root,
  process.env.DATABASE_PATH || 'data/delivery.db'
);

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);

db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('CUSTOMER','ADMIN','AGENT')),
    phone TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    active INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS areas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    postal_code TEXT NOT NULL UNIQUE,
    zone_id TEXT NOT NULL REFERENCES zones(id)
  );

  CREATE TABLE IF NOT EXISTS rate_cards (
    id TEXT PRIMARY KEY,
    service_type TEXT NOT NULL CHECK(service_type IN ('B2B','B2C')),
    rate_kind TEXT NOT NULL CHECK(rate_kind IN ('INTRA','INTER')),
    base_weight REAL NOT NULL,
    base_price REAL NOT NULL,
    additional_price_per_kg REAL NOT NULL,
    active INTEGER DEFAULT 1,
    UNIQUE(service_type, rate_kind)
  );

  CREATE TABLE IF NOT EXISTS cod_surcharges (
    id TEXT PRIMARY KEY,
    service_type TEXT NOT NULL UNIQUE CHECK(service_type IN ('B2B','B2C')),
    amount REAL NOT NULL,
    active INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS agents (
    user_id TEXT PRIMARY KEY REFERENCES users(id),
    zone_id TEXT REFERENCES zones(id),
    latitude REAL,
    longitude REAL,
    available INTEGER DEFAULT 1,
    active_orders INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    tracking_no TEXT NOT NULL UNIQUE,
    customer_id TEXT NOT NULL REFERENCES users(id),
    created_by TEXT REFERENCES users(id),
    pickup_address TEXT NOT NULL,
    pickup_postal_code TEXT NOT NULL,
    drop_address TEXT NOT NULL,
    drop_postal_code TEXT NOT NULL,
    pickup_zone_id TEXT REFERENCES zones(id),
    drop_zone_id TEXT REFERENCES zones(id),
    length_cm REAL NOT NULL,
    breadth_cm REAL NOT NULL,
    height_cm REAL NOT NULL,
    actual_weight REAL NOT NULL,
    billable_weight REAL NOT NULL,
    order_type TEXT NOT NULL CHECK(order_type IN ('B2B','B2C')),
    payment_type TEXT NOT NULL CHECK(payment_type IN ('PREPAID','COD')),
    charge REAL NOT NULL,
    status TEXT NOT NULL,
    assigned_agent_id TEXT REFERENCES users(id),
    scheduled_date TEXT,
    failed_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tracking_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL REFERENCES orders(id),
    status TEXT NOT NULL,
    note TEXT,
    actor_id TEXT REFERENCES users(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT REFERENCES orders(id),
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    subject TEXT,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'QUEUED',
    created_at TEXT NOT NULL
  );
`);
*/
import pg from 'pg';

const { Pool } = pg;

// Neon (and most hosted Postgres) require SSL; rejectUnauthorized:false is
// the standard setting for Neon's pooled connection string.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// better-sqlite3 used '?' placeholders; pg requires '$1, $2, ...'.
// This converts a '?'-style query string so call sites don't need to change.
function toPgPlaceholders(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

// Thin compatibility layer so the rest of the app can keep using the same
// db.prepare(sql).get/.all/.run(...) shape it used with better-sqlite3 —
// just awaited, since pg is async.
export const db = {
  prepare(sql) {
    const pgSql = toPgPlaceholders(sql);
    return {
      async get(...params) {
        const { rows } = await pool.query(pgSql, params);
        return rows[0];
      },
      async all(...params) {
        const { rows } = await pool.query(pgSql, params);
        return rows;
      },
      async run(...params) {
        const { rows, rowCount } = await pool.query(pgSql, params);
        // Only meaningful for INSERT statements that include RETURNING id.
        return { changes: rowCount, lastInsertRowid: rows[0]?.id };
      },
    };
  },
};

// Schema creation must be awaited before the app starts handling requests —
// call and await this once from server.js / seed.js.
export async function initDb() {
  await pool.query(`
    -- Role-based identities. A single table covers customers, agents and
    -- admins; the 'agents' table below adds delivery-specific fields.
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'ADMIN', 'AGENT')),
      phone TEXT,
      created_at TEXT NOT NULL
    );

    -- Operational zones used for INTRA/INTER rate selection.
    CREATE TABLE IF NOT EXISTS zones (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      active INTEGER DEFAULT 1
    );

    -- Postal code to zone mapping. Each postal code belongs to exactly one area.
    CREATE TABLE IF NOT EXISTS areas (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      postal_code TEXT NOT NULL UNIQUE,
      zone_id TEXT NOT NULL REFERENCES zones(id)
    );

    -- Configurable pricing: one row per (service_type, rate_kind) combination.
    CREATE TABLE IF NOT EXISTS rate_cards (
      id TEXT PRIMARY KEY,
      service_type TEXT NOT NULL CHECK (service_type IN ('B2B', 'B2C')),
      rate_kind TEXT NOT NULL CHECK (rate_kind IN ('INTRA', 'INTER')),
      base_weight REAL NOT NULL,
      base_price REAL NOT NULL,
      additional_price_per_kg REAL NOT NULL,
      active INTEGER DEFAULT 1,
      UNIQUE (service_type, rate_kind)
    );

    -- COD add-on, configurable per order type.
    CREATE TABLE IF NOT EXISTS cod_surcharges (
      id TEXT PRIMARY KEY,
      service_type TEXT NOT NULL UNIQUE CHECK (service_type IN ('B2B', 'B2C')),
      amount REAL NOT NULL,
      active INTEGER DEFAULT 1
    );

    -- Delivery-agent-specific state, kept separate from user identity.
    CREATE TABLE IF NOT EXISTS agents (
      user_id TEXT PRIMARY KEY REFERENCES users(id),
      zone_id TEXT REFERENCES zones(id),
      latitude REAL,
      longitude REAL,
      available INTEGER DEFAULT 1,
      active_orders INTEGER DEFAULT 0
    );

    -- Shipments. Stores the quoted snapshot (dimensions, weight, charge) plus
    -- current status; the full history lives in tracking_events below.
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      tracking_no TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL REFERENCES users(id),
      created_by TEXT REFERENCES users(id),
      pickup_address TEXT NOT NULL,
      pickup_postal_code TEXT NOT NULL,
      drop_address TEXT NOT NULL,
      drop_postal_code TEXT NOT NULL,
      pickup_zone_id TEXT REFERENCES zones(id),
      drop_zone_id TEXT REFERENCES zones(id),
      length_cm REAL NOT NULL,
      breadth_cm REAL NOT NULL,
      height_cm REAL NOT NULL,
      actual_weight REAL NOT NULL,
      billable_weight REAL NOT NULL,
      order_type TEXT NOT NULL CHECK (order_type IN ('B2B', 'B2C')),
      payment_type TEXT NOT NULL CHECK (payment_type IN ('PREPAID', 'COD')),
      charge REAL NOT NULL,
      status TEXT NOT NULL,
      assigned_agent_id TEXT REFERENCES users(id),
      scheduled_date TEXT,
      failed_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Append-only audit log. Every status transition is recorded here with
    -- who made the change and when; rows are never updated or deleted.
    -- SERIAL replaces SQLite's INTEGER PRIMARY KEY AUTOINCREMENT.
    CREATE TABLE IF NOT EXISTS tracking_events (
      id SERIAL PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id),
      status TEXT NOT NULL,
      note TEXT,
      actor_id TEXT REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    -- Email/SMS outbox. Provider delivery status is tracked per row
    -- (QUEUED / SENT / FAILED).
    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      order_id TEXT REFERENCES orders(id),
      channel TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'QUEUED',
      created_at TEXT NOT NULL
    );
  `);
}