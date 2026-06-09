'use strict';

const express = require('express');
const si = require('systeminformation');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    // includeNonRunning=true so stopped/exited containers are visible too.
    const containers = await si.dockerContainers(true);
    const list = (containers || []).map((c) => ({
      name: Array.isArray(c.name) ? c.name[0] : c.name,
      image: c.image,
      state: c.state, // running | exited | paused ...
      status: c.status,
    }));
    res.json({ available: true, containers: list, ts: Date.now() });
  } catch (err) {
    // Docker not installed / socket not accessible — degrade gracefully.
    res.json({ available: false, containers: [], detail: String(err.message), ts: Date.now() });
  }
});

module.exports = router;
