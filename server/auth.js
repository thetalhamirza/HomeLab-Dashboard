'use strict';

const rateLimit = require('express-rate-limit');

const AUTH_DISABLED = String(process.env.AUTH_DISABLED).toLowerCase() === 'true';
const PAM_SERVICE = process.env.PAM_SERVICE || 'login';
const ALLOWED_USER = (process.env.ALLOWED_USER || '').trim();

// authenticate-pam is an optional dependency so the app still installs/runs on a
// dev machine without PAM. Load it lazily and only when auth is actually enabled.
let pam = null;
function loadPam() {
  if (pam) return pam;
  try {
    pam = require('authenticate-pam');
  } catch (err) {
    throw new Error(
      'authenticate-pam is not installed. Install it on the Linux server, ' +
        'or set AUTH_DISABLED=true for local development.'
    );
  }
  return pam;
}

/**
 * Validate a username/password against Linux PAM.
 * Resolves to true on success, throws Error on failure.
 */
function login(username, password) {
  if (!username || !password) {
    return Promise.reject(new Error('Username and password are required'));
  }

  if (ALLOWED_USER && username !== ALLOWED_USER) {
    return Promise.reject(new Error('Invalid credentials'));
  }

  // Dev bypass: accept anything. Guarded loudly so it can't slip into prod silently.
  if (AUTH_DISABLED) {
    return Promise.resolve(true);
  }

  const auth = loadPam();
  return new Promise((resolve, reject) => {
    auth.authenticate(
      username,
      password,
      (err) => {
        if (err) return reject(new Error('Invalid credentials'));
        resolve(true);
      },
      { serviceName: PAM_SERVICE, remoteHost: 'localhost' }
    );
  });
}

/** Express middleware: require a logged-in session. */
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();

  // Distinguish API calls (want JSON 401) from page loads (want a redirect).
  // Use originalUrl because this middleware runs mounted on routers where
  // req.path is relative to the mount point (e.g. "/" under /api/status).
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  return res.redirect('/login');
}

/** Rate limiter for the login endpoint to blunt brute-force attempts. */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts per window per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again later.' },
});

module.exports = { login, requireAuth, loginLimiter, AUTH_DISABLED };
