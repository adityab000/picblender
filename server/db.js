/**
 * server/db.js  —  PicBlender Database Connection
 * ─────────────────────────────────────────────────────────────
 * Render + Clever Cloud deployment build
 *
 * Clever Cloud MySQL requires SSL — this file enables it.
 * Env vars are set in the Render dashboard (Environment tab).
 *
 * Local dev: uses connection.properties as fallback.
 * ─────────────────────────────────────────────────────────────
 */

'use strict';

const path             = require('path');
const PropertiesReader = require('properties-reader');
const mysql            = require('mysql2/promise');
const fs               = require('fs');

// ── Load connection.properties (local dev only) ───────────────
const propsPath = path.join(__dirname, '..', 'connection.properties');
let props = null;

try {
  props = PropertiesReader(propsPath);
  console.log('[db.js] connection.properties loaded (local dev mode).');
} catch (err) {
  console.log('[db.js] No connection.properties — using environment variables (production mode).');
}

function fromProps(key, fallback) {
  try { return (props && props.get(key)) || fallback; } catch(e) { return fallback; }
}

// ── DB credentials — env vars first, then connection.properties ──
const DB_HOST = process.env.DB_HOST || fromProps('db.host', 'localhost');
const DB_PORT = parseInt(process.env.DB_PORT || fromProps('db.port', '3306'), 10);
const DB_NAME = process.env.DB_NAME || fromProps('db.name', 'picblender');
const DB_USER = process.env.DB_USER || fromProps('db.user', 'root');
const DB_PASS = process.env.DB_PASSWORD || fromProps('db.password', '');

// ── Warn clearly if password missing in production ────────────
const isProduction = !fs.existsSync(propsPath);
if (isProduction && !process.env.DB_PASSWORD) {
  console.warn('[db.js] WARNING: DB_PASSWORD is not set in Render environment variables!');
  console.warn('[db.js] Go to Render Dashboard → Your Service → Environment → Add Variable');
}

// ── Clever Cloud requires SSL — enabled only in production ────
// In local dev (connection.properties exists) SSL is skipped
const sslConfig = isProduction ? { rejectUnauthorized: false } : false;

// ── Connection pool ───────────────────────────────────────────
const pool = mysql.createPool({
  host             : DB_HOST,
  port             : DB_PORT,
  database         : DB_NAME,
  user             : DB_USER,
  password         : DB_PASS,
  ssl              : sslConfig,
  waitForConnections: true,
  connectionLimit  : 5,    // Clever Cloud free tier has connection limits
  queueLimit       : 0,
  charset          : 'utf8mb4',
});

// ── Test connection at startup ────────────────────────────────
pool.getConnection()
  .then(conn => {
    console.log(`[db.js] ✓ Connected to MySQL  →  ${DB_HOST}:${DB_PORT}/${DB_NAME}`);
    conn.release();
  })
  .catch(err => {
    console.error('[db.js] ✗ MySQL connection failed:', err.message);
    console.error('[db.js] Check DB_HOST, DB_USER, DB_PASSWORD, DB_NAME in Render Environment Variables.');
    process.exit(1);
  });

module.exports = pool;
