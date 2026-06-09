'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '..', 'config', 'services.json');

/**
 * Read and parse the service list fresh on each call so edits to
 * config/services.json are picked up without restarting the server.
 * Returns only enabled services.
 */
function getServices() {
  const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed.services) ? parsed.services : [];
  return list
    .filter((s) => s && s.enabled !== false && s.port)
    .map((s) => ({
      name: s.name || `Service ${s.port}`,
      port: s.port,
      path: s.path || '',
      icon: s.icon || '🔌',
      description: s.description || '',
      category: s.category || 'Other',
      check: s.check || '/',
    }));
}

module.exports = { getServices };
