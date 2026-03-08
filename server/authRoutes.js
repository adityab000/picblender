/**
 * server/authRoutes.js  —  PicBlender Auth Routes
 * ─────────────────────────────────────────────────────────────
 * POST /api/register  — creates a new user account
 * POST /api/login     — verifies credentials against MySQL
 *
 * All SQL uses parameterised placeholders (?).
 * Passwords stored as bcrypt hashes (cost 12) — never plain text.
 * ─────────────────────────────────────────────────────────────
 */

'use strict';

const express            = require('express');
const bcrypt             = require('bcrypt');
const pool               = require('./db');
const { validateEmail, validatePassword } = require('./validation');

const router      = express.Router();
const BCRYPT_COST = 12;   // work factor — higher = slower but safer

/* ════════════════════════════════════════════════════════════
   POST /api/register
   Body: { email, password, confirm }
════════════════════════════════════════════════════════════ */
router.post('/register', async (req, res) => {
  const { email = '', password = '', confirm = '' } = req.body;

  // ── 1. Validate email ──────────────────────────────────────
  const emailResult = validateEmail(email);
  if (!emailResult.ok) {
    return res.status(422).json({ ok: false, field: 'email', error: emailResult.error });
  }

  // ── 2. Validate password ───────────────────────────────────
  const passResult = validatePassword(password);
  if (!passResult.ok) {
    return res.status(422).json({ ok: false, field: 'password', errors: passResult.errors,
      error: passResult.errors[0] });
  }

  // ── 3. Confirm passwords match ─────────────────────────────
  if (password !== confirm) {
    return res.status(422).json({ ok: false, field: 'confirm', error: 'Passwords do not match.' });
  }

  // ── 4. Check for duplicate email (parameterised query) ─────
  try {
    const [rows] = await pool.execute(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [email.trim().toLowerCase()]
    );
    if (rows.length > 0) {
      return res.status(409).json({ ok: false, field: 'email',
        error: 'An account with this email already exists.' });
    }

    // ── 5. Hash password with bcrypt ────────────────────────
    const hash = await bcrypt.hash(password, BCRYPT_COST);

    // ── 6. Insert new user (parameterised) ──────────────────
    await pool.execute(
      'INSERT INTO users (email, password_hash) VALUES (?, ?)',
      [email.trim().toLowerCase(), hash]
    );

    console.log(`[register] ✓ New user registered: ${email}`);
    return res.status(201).json({ ok: true, message: 'Account created successfully.' });

  } catch (err) {
    console.error('[register] DB error:', err.message);
    return res.status(500).json({ ok: false, error: 'Server error. Please try again.' });
  }
});

/* ════════════════════════════════════════════════════════════
   POST /api/login
   Body: { email, password }
════════════════════════════════════════════════════════════ */
router.post('/login', async (req, res) => {
  const { email = '', password = '' } = req.body;

  // ── 1. Validate email ──────────────────────────────────────
  const emailResult = validateEmail(email);
  if (!emailResult.ok) {
    return res.status(422).json({ ok: false, field: 'email', error: emailResult.error });
  }

  // ── 2. Validate password format ────────────────────────────
  const passResult = validatePassword(password);
  if (!passResult.ok) {
    return res.status(422).json({ ok: false, field: 'password', errors: passResult.errors,
      error: passResult.errors[0] });
  }

  // ── 3. Look up user (parameterised query) ──────────────────
  try {
    const [rows] = await pool.execute(
      'SELECT id, email, password_hash FROM users WHERE email = ? LIMIT 1',
      [email.trim().toLowerCase()]
    );

    if (rows.length === 0) {
      // Return same message for wrong email OR wrong password (security)
      return res.status(401).json({ ok: false, error: 'Incorrect email or password.' });
    }

    // ── 4. Compare password with bcrypt hash ────────────────
    const user  = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);

    if (!match) {
      return res.status(401).json({ ok: false, error: 'Incorrect email or password.' });
    }

    console.log(`[login] ✓ User signed in: ${email}`);
    return res.status(200).json({ ok: true, message: 'Login successful.' });

  } catch (err) {
    console.error('[login] DB error:', err.message);
    return res.status(500).json({ ok: false, error: 'Server error. Please try again.' });
  }
});

module.exports = router;
