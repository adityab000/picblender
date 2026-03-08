/**
 * server/app.js  —  PicBlender Express Server
 * ─────────────────────────────────────────────────────────────
 * Render + Clever Cloud deployment build
 *
 * • Serves all static frontend files
 * • Mounts auth API routes at /api/login and /api/register
 * • Reads DB config from environment variables (Render dashboard)
 * ─────────────────────────────────────────────────────────────
 * START (local):  npm run dev
 * START (prod):   npm start   ← Render calls this automatically
 * ─────────────────────────────────────────────────────────────
 */

'use strict';

const express   = require('express');
const cors      = require('cors');
const helmet    = require('helmet');
const rateLimit = require('express-rate-limit');
const path      = require('path');
const authRoutes = require('./authRoutes');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Trust Render's reverse proxy so rate limiter sees real client IPs ──
// Without this, all users appear as the same proxy IP → everyone gets blocked
app.set('trust proxy', 1);

// ── CORS — set ALLOWED_ORIGIN env var in Render dashboard ─────────────
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

// ── Security headers ──────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));

// ── Rate limiter: max 20 login/register attempts per 15 min per IP ────
const authLimiter = rateLimit({
  windowMs       : 15 * 60 * 1000,
  max            : 20,
  standardHeaders: true,
  legacyHeaders  : false,
  message        : { ok: false, error: 'Too many attempts. Please wait 15 minutes and try again.' }
});

// ── Middleware ────────────────────────────────────────────────────────
app.use(cors({ origin: ALLOWED_ORIGIN, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Static frontend files ─────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '..')));

// ── Auth API (rate limited) ───────────────────────────────────────────
app.use('/api', authLimiter, authRoutes);

// ── Root → login ──────────────────────────────────────────────────────
app.get('/', (req, res) => res.redirect('/login.html'));

// ── 404 ───────────────────────────────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));

// ── Global error handler (no stack trace leaks) ───────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[app.js] Unhandled error:', err.message);
  res.status(500).json({ ok: false, error: 'An unexpected error occurred.' });
});

// ── Start — bind 0.0.0.0 required on Render ───────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  ██████╗ ██╗ ██████╗  ██████╗ ██╗     ███████╗███╗   ██╗██████╗ ███████╗██████╗ ');
  console.log('  ██╔══██╗██║██╔════╝ ██╔══██╗██║     ██╔════╝████╗  ██║██╔══██╗██╔════╝██╔══██╗');
  console.log('  ██████╔╝██║██║      ██████╔╝██║     █████╗  ██╔██╗ ██║██║  ██║█████╗  ██████╔╝');
  console.log('  ██╔═══╝ ██║██║      ██╔══██╗██║     ██╔══╝  ██║╚██╗██║██║  ██║██╔══╝  ██╔══██╗');
  console.log('  ██║     ██║╚██████╗ ██████╔╝███████╗███████╗██║ ╚████║██████╔╝███████╗██║  ██║');
  console.log('  ╚═╝     ╚═╝ ╚═════╝ ╚═════╝ ╚══════╝╚══════╝╚═╝  ╚═══╝╚═════╝ ╚══════╝╚═╝  ╚═╝');
  console.log('');
  console.log(`  ✓ Server running  →  http://localhost:${PORT}/login.html`);
  console.log(`  ✓ Environment     →  ${process.env.NODE_ENV || 'development'}`);
  console.log('');
});

module.exports = app;
