import { createClient } from '@libsql/client';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hashPassword } from './auth.js';
import { TEAM } from '../src/data/content.js';
import { createSampleTasks } from '../src/data/tasks.js';
import { DEMO_EMAIL, DEMO_PASSWORD, TEAM_PASSWORD } from './config.js';

/*
  Database: a hosted Turso (libSQL) database when TURSO_DATABASE_URL is set (production on Vercel),
  otherwise a local SQLite file in data/ (development). Both speak SQLite, so the schema and queries are shared.

  `db.prepare(sql)` mirrors the node:sqlite API used before, but every method is async:
    await db.prepare(sql).get(...args)  -> first row or undefined
    await db.prepare(sql).all(...args)  -> rows
    await db.prepare(sql).run(...args)  -> { changes, lastInsertRowid }
  Inside `transaction(fn)`, the same calls automatically run on the open transaction.
*/

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function connect() {
  if (process.env.TURSO_DATABASE_URL) {
    return createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  if (process.env.VERCEL) {
    throw new Error('TURSO_DATABASE_URL is not set. Add it (and TURSO_AUTH_TOKEN) in the Vercel project settings.');
  }
  // Kept outside server/ so the dev file-watcher doesn't restart on every database write.
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  fs.mkdirSync(dir, { recursive: true });
  const file = process.env.DB_FILE || path.join(dir, 'amy.db');
  return createClient({ url: pathToFileURL(file).href });
}

const client = connect();
const txStore = new AsyncLocalStorage();
const executor = () => txStore.getStore() || client;

export const db = {
  prepare(sql) {
    return {
      async get(...args) {
        const rs = await executor().execute({ sql, args });
        return rs.rows[0];
      },
      async all(...args) {
        const rs = await executor().execute({ sql, args });
        return rs.rows;
      },
      async run(...args) {
        const rs = await executor().execute({ sql, args });
        return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid === undefined ? undefined : Number(rs.lastInsertRowid) };
      },
    };
  },
};

/** Runs fn inside a write transaction; db calls made inside it join the transaction. Nested calls reuse the outer one. */
export async function transaction(fn) {
  if (txStore.getStore()) return fn();
  const tx = await client.transaction('write');
  try {
    const result = await txStore.run(tx, fn);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  } finally {
    tx.close();
  }
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone         TEXT NOT NULL DEFAULT '',
    business      TEXT NOT NULL DEFAULT '',
    business_type TEXT NOT NULL DEFAULT 'Other',
    role          TEXT NOT NULL CHECK (role IN ('client', 'team')),
    team_key      TEXT,
    plan          TEXT NOT NULL DEFAULT 'basic' CHECK (plan IN ('basic', 'growth', 'pro')),
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT NOT NULL,
    category    TEXT NOT NULL,
    priority    TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'submitted',
    assignee    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_client ON tasks(client_id);

  CREATE TABLE IF NOT EXISTS task_events (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    at        TEXT NOT NULL,
    text      TEXT NOT NULL,
    kind      TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'comment')),
    author    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_events_task ON task_events(task_id);

  CREATE TABLE IF NOT EXISTS bookings (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ref           TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    business_type TEXT NOT NULL,
    phone         TEXT NOT NULL,
    service       TEXT NOT NULL,
    contact_time  TEXT NOT NULL,
    message       TEXT NOT NULL DEFAULT '',
    source        TEXT NOT NULL DEFAULT 'Website form',
    status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'converted', 'closed')),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`;

export { DEMO_EMAIL, DEMO_PASSWORD, usingDefaultTeamPassword } from './config.js';

export function teamEmail(key) {
  return `${key}@amy-team.local`;
}

let readyPromise;
/**
 * Creates the schema and seeds the first accounts. Safe to call on every request: it runs once per process.
 * Resolves to true when this call created the seed data.
 */
export function ready() {
  readyPromise ??= init().catch((err) => {
    readyPromise = undefined; // let the next request retry (e.g. a brief network error to Turso)
    throw err;
  });
  return readyPromise;
}

async function init() {
  if (!process.env.TURSO_DATABASE_URL) await client.execute('PRAGMA journal_mode = WAL');
  await client.executeMultiple(SCHEMA);

  // Tasks start at AMY-1041 so references look like real ticket numbers.
  const seq = await db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'tasks'").get();
  if (!seq) await db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('tasks', 1040)").run();

  try {
    return await seed();
  } catch (err) {
    // Two cold starts can race to seed; the loser hits the UNIQUE email constraint and the data is already there.
    if (/UNIQUE/i.test(String(err?.message))) return false;
    throw err;
  }
}

/** Inserts the three founder accounts and a demo client with sample tickets, once. */
async function seed() {
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return false;

  return transaction(async () => {
    const insertUser = db.prepare(
      `INSERT INTO users (name, email, phone, business, business_type, role, team_key, plan, password_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const teamHash = hashPassword(TEAM_PASSWORD);
    for (const m of TEAM) {
      await insertUser.run(m.name, teamEmail(m.key), '', 'AMY Tech Solutions', 'Other', 'team', m.key, 'pro', teamHash);
    }
    const demo = await insertUser.run(
      'Demo Client', DEMO_EMAIL, '', 'Indus Crafts Store (demo)', 'Retail', 'client', null, 'growth', hashPassword(DEMO_PASSWORD)
    );
    await seedDemoTasks(demo.lastInsertRowid);
    return true;
  });
}

async function seedDemoTasks(clientId) {
  const insertTask = db.prepare(
    `INSERT INTO tasks (id, client_id, title, description, category, priority, status, assignee, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertEvent = db.prepare('INSERT INTO task_events (task_id, at, text, kind) VALUES (?, ?, ?, ?)');
  for (const t of createSampleTasks()) {
    await insertTask.run(t.id, clientId, t.title, t.description, t.category, t.priority, t.status, t.assignee, t.createdAt, t.updatedAt);
    for (const h of t.history) await insertEvent.run(t.id, h.at, h.text, 'event');
  }
}

/** Deletes tasks and their history. History is removed explicitly so it doesn't depend on foreign-key cascades being on. */
export async function deleteTasks(where, ...args) {
  await db.prepare(`DELETE FROM task_events WHERE task_id IN (SELECT id FROM tasks WHERE ${where})`).run(...args);
  await db.prepare(`DELETE FROM tasks WHERE ${where}`).run(...args);
}

/** Restores the demo client's tickets to the original sample set. Call inside transaction(). */
export async function resetDemoTasks(clientId) {
  await deleteTasks('client_id = ?', clientId);
  await seedDemoTasks(clientId);
}
