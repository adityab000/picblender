/**
 * server/validation.js  —  PicBlender Input Validation Rules
 * ─────────────────────────────────────────────────────────────
 * Single source of truth for ALL validation logic.
 * Same rules enforced on both server (here) and client (login.html).
 * ─────────────────────────────────────────────────────────────
 */

'use strict';

/**
 * Validates an email address.
 * Rules:
 *   • Must not be empty
 *   • Must contain exactly one @ symbol
 *   • Username before @ must not be empty
 *   • Domain after @ must be exactly "gmail.com"
 *
 * @param  {string} email
 * @returns {{ ok: boolean, error?: string }}
 */
function validateEmail(email) {
  email = (email || '').trim();

  if (!email)
    return { ok: false, error: 'Email is required.' };

  if (!email.includes('@'))
    return { ok: false, error: 'Email must include the @ symbol (e.g. name@gmail.com).' };

  const parts = email.split('@');

  if (parts.length !== 2)
    return { ok: false, error: 'Email must contain exactly one @ symbol.' };

  if (parts[0].length === 0)
    return { ok: false, error: 'Enter a username before @gmail.com (e.g. yourname@gmail.com).' };

  if (parts[1] === '')
    return { ok: false, error: 'Email is missing its domain — it must end with @gmail.com.' };

  if (parts[1].toLowerCase() !== 'gmail.com')
    return { ok: false, error: `"@${parts[1]}" is not accepted. Only @gmail.com addresses are allowed.` };

  // Final regex check for full format
  if (!/^[^\s@]+@gmail\.com$/i.test(email))
    return { ok: false, error: 'Enter a valid @gmail.com email address.' };

  return { ok: true };
}

/**
 * Validates a password.
 * Rules:
 *   • At least 8 characters
 *   • At least one uppercase letter (A–Z)
 *   • At least one lowercase letter (a–z)
 *   • At least one digit           (0–9)
 *   • At least one symbol          (non-alphanumeric)
 *
 * Returns every failing rule so the client can show specific errors.
 *
 * @param  {string} password
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validatePassword(password) {
  password = password || '';
  const errors = [];

  if (!password) {
    return { ok: false, errors: ['Password is required.'] };
  }

  if (password.length < 8)
    errors.push('Password must be at least 8 characters long.');

  if (!/[A-Z]/.test(password))
    errors.push('Password must contain at least one uppercase letter (A–Z).');

  if (!/[a-z]/.test(password))
    errors.push('Password must contain at least one lowercase letter (a–z).');

  if (!/[0-9]/.test(password))
    errors.push('Password must contain at least one number (0–9).');

  if (!/[^a-zA-Z0-9]/.test(password))
    errors.push('Password must contain at least one symbol (e.g. @ # ! $ %).');

  return { ok: errors.length === 0, errors };
}

module.exports = { validateEmail, validatePassword };
