'use strict';

const express = require('express');
const http = require('http');
const { getServices } = require('../services');

const router = express.Router();

const PROBE_TIMEOUT_MS = 2500;

/**
 * Probe a single service on localhost. The dashboard runs on the same box as the
 * services, so health is checked against 127.0.0.1 regardless of how the browser
 * (LAN or Tailscale) reached the dashboard. Any HTTP response (even 401/302/404)
 * counts as "up" — it means something is listening and answering.
 */
function probe(service) {
  return new Promise((resolve) => {
    const started = Date.now();
    const req = http.get(
      {
        host: '127.0.0.1',
        port: service.port,
        path: service.check || '/',
        timeout: PROBE_TIMEOUT_MS,
      },
      (res) => {
        const ms = Date.now() - started;
        res.resume(); // drain
        resolve({ up: true, ms, code: res.statusCode });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ up: false, ms: Date.now() - started, code: null });
    });
    req.on('error', () => {
      resolve({ up: false, ms: Date.now() - started, code: null });
    });
  });
}

router.get('/', async (req, res) => {
  try {
    const services = getServices();
    const results = await Promise.all(
      services.map(async (s) => {
        const r = await probe(s);
        return {
          name: s.name,
          port: s.port,
          path: s.path,
          icon: s.icon,
          description: s.description,
          category: s.category,
          up: r.up,
          ms: r.ms,
          code: r.code,
        };
      })
    );
    res.json({ services: results, ts: Date.now() });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read services', detail: String(err.message) });
  }
});

module.exports = router;
