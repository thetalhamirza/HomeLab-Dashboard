'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const { login, requireAuth, loginLimiter, AUTH_DISABLED } = require('./auth');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const SESSION_SECRET = process.env.SESSION_SECRET || 'insecure-dev-secret-change-me';
const SECURE_COOKIE = String(process.env.SECURE_COOKIE).toLowerCase() === 'true';

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();

// Behind a reverse proxy (TLS termination), trust it so Secure cookies work.
app.set('trust proxy', 1);

app.use(
  helmet({
    // The dashboard only loads its own assets + connects to its own API,
    // but service tiles link out to other origins. Keep CSP permissive for
    // navigation while locking down what *this* page can load.
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
      },
    },
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use(
  session({
    name: 'sd.sid',
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: SECURE_COOKIE,
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    },
  })
);

// ---- Auth endpoints ----
app.post('/api/login', loginLimiter, async (req, res) => {
  const { username, password } = req.body || {};
  try {
    await login(username, password);
    req.session.user = username;
    res.json({ ok: true, user: username });
  } catch (err) {
    res.status(401).json({ error: err.message || 'Invalid credentials' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sd.sid');
    res.json({ ok: true });
  });
});

app.get('/api/me', (req, res) => {
  if (req.session && req.session.user) {
    return res.json({ user: req.session.user, authDisabled: AUTH_DISABLED });
  }
  res.status(401).json({ error: 'Not authenticated' });
});

// ---- Protected data APIs ----
app.use('/api/status', requireAuth, require('./routes/status'));
app.use('/api/metrics', requireAuth, require('./routes/metrics'));
app.use('/api/docker', requireAuth, require('./routes/docker'));

// ---- Pages ----
// Login page is public.
app.get('/login', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
});

// Dashboard is gated.
app.get('/', requireAuth, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// Public static assets (css/js). These are not sensitive and the dashboard
// HTML itself is already gated above.
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    extensions: false,
  })
);

// Fallback: send unknown routes to the dashboard (which will redirect to login
// if unauthenticated).
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.redirect('/');
});

app.listen(PORT, HOST, () => {
  /* eslint-disable no-console */
  console.log(`Server Dashboard listening on http://${HOST}:${PORT}`);
  if (AUTH_DISABLED) {
    console.warn(
      '⚠  AUTH_DISABLED=true — any username/password is accepted. ' +
        'Use this for local dev ONLY, never on the server.'
    );
  }
});
