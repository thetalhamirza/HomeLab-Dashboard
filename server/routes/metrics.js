'use strict';

const express = require('express');
const si = require('systeminformation');

const router = express.Router();

function pct(used, total) {
  if (!total) return 0;
  return Math.round((used / total) * 1000) / 10; // one decimal
}

router.get('/', async (req, res) => {
  try {
    const [load, mem, fsSize, net, time, temp, osInfo, cpu] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize(),
      si.networkStats(),
      si.time(),
      si.cpuTemperature(),
      si.osInfo(),
      si.cpu(),
    ]);

    // Primary disk = largest mounted real filesystem.
    const disks = (fsSize || [])
      .filter((d) => d.size > 0)
      .sort((a, b) => b.size - a.size);
    const rootDisk = disks[0] || { size: 0, used: 0, mount: '/' };

    // Network: sum across interfaces.
    const rx = (net || []).reduce((a, n) => a + (n.rx_sec || 0), 0);
    const tx = (net || []).reduce((a, n) => a + (n.tx_sec || 0), 0);

    // Temperatures: main CPU temp plus any per-core / sensor readings exposed.
    const temps = [];
    if (temp && typeof temp.main === 'number' && !Number.isNaN(temp.main)) {
      temps.push({ label: 'CPU', value: temp.main });
    }
    if (Array.isArray(temp && temp.cores)) {
      temp.cores.forEach((c, i) => {
        if (typeof c === 'number' && !Number.isNaN(c)) {
          temps.push({ label: `Core ${i}`, value: c });
        }
      });
    }
    if (temp && typeof temp.chipset === 'number' && !Number.isNaN(temp.chipset)) {
      temps.push({ label: 'Chipset', value: temp.chipset });
    }

    res.json({
      cpu: {
        load: Math.round((load.currentLoad || 0) * 10) / 10,
        cores: load.cpus ? load.cpus.map((c) => Math.round(c.load * 10) / 10) : [],
        model: `${cpu.manufacturer || ''} ${cpu.brand || ''}`.trim(),
      },
      memory: {
        total: mem.total,
        used: mem.active, // "active" excludes cache/buffers — the meaningful figure
        pct: pct(mem.active, mem.total),
      },
      disk: {
        total: rootDisk.size,
        used: rootDisk.used,
        mount: rootDisk.mount,
        pct: pct(rootDisk.used, rootDisk.size),
      },
      network: { rx, tx },
      temps,
      uptime: time.uptime,
      os: `${osInfo.distro || osInfo.platform} ${osInfo.release || ''}`.trim(),
      hostname: osInfo.hostname,
      ts: Date.now(),
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to read metrics', detail: String(err.message) });
  }
});

module.exports = router;
