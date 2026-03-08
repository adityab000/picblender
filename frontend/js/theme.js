/**
 * theme.js — PicBlender
 * ─────────────────────
 * Shared script for ALL tool pages.
 * Handles:
 *   • Dark / light mode toggle (persisted in localStorage)
 *   • Mobile hamburger nav open/close
 *
 * HOW TO USE ON YOUR WEBSITE:
 *   1. Add id="theme-btn"    to your dark-mode toggle button
 *   2. Add id="menu-toggle"  to your mobile hamburger button
 *   3. Add id="nav-links"    to your nav link container
 *   4. Add class "dark-theme" CSS rules to your stylesheet
 *   5. Include this file:  <script src="js/theme.js"></script>
 */

(function () {
  'use strict';

  const themeBtn  = document.getElementById('theme-btn');
  const menuBtn   = document.getElementById('menu-toggle');
  const navLinks  = document.getElementById('nav-links');
  const STORAGE_KEY = 'pb-theme';

  /* ── Restore saved theme on page load ── */
  if (localStorage.getItem(STORAGE_KEY) === 'dark') {
    document.body.classList.add('dark-theme');
  }

  /* ── Toggle dark / light on button click ── */
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      document.body.classList.toggle('dark-theme');
      const isDark = document.body.classList.contains('dark-theme');
      localStorage.setItem(STORAGE_KEY, isDark ? 'dark' : 'light');
    });
  }

  /* ── Mobile nav open / close ── */
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', function () {
      navLinks.classList.toggle('open');
    });

    /* Close nav when any link is tapped (mobile UX) */
    navLinks.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        navLinks.classList.remove('open');
      });
    });
  }

})();
