'use strict';

/* ============================================================
   Server Dashboard front-end
   - Service links are built from window.location.hostname so the
     same page works over LAN and Tailscale with no hardcoded IP.
   - Polls /api/status, /api/metrics, /api/docker; pauses when hidden.
   ============================================================ */

const POLL_STATUS_MS = 10000;
const POLL_METRICS_MS = 4000;
const POLL_DOCKER_MS = 15000;

let allServices = []; // last-known service list (for search filtering)
let timers = [];

/* ---------- helpers ---------- */
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

function fmtBytes(n) {
  if (!n || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
  return `${(n / Math.pow(1024, i)).toFixed(i ? 1 : 0)} ${u[i]}`;
}

function fmtUptime(sec) {
  sec = Math.floor(sec || 0);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

function serviceUrl(svc) {
  // Build from the host the user actually used (LAN or Tailscale).
  return `${location.protocol}//${location.hostname}:${svc.port}${svc.path || ''}`;
}

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('unauth');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ---------- services ---------- */
function renderServices(list) {
  allServices = list;
  applySearch();
}

function buildTile(svc) {
  const a = el('a', 'tile');
  a.href = serviceUrl(svc);
  a.target = '_blank';
  a.rel = 'noopener';
  a.dataset.name = (svc.name + ' ' + (svc.description || '') + ' ' + (svc.category || '')).toLowerCase();

  const statusCls = svc.up ? 'up' : 'down';
  const statusTxt = svc.up ? 'Online' : 'Offline';
  const ms = svc.up && svc.ms != null ? `${svc.ms} ms` : '';

  a.innerHTML = `
    <div class="tile-top">
      <div class="ticon">${svc.icon || '🔌'}</div>
      <div>
        <div class="tname">${escapeHtml(svc.name)}</div>
        <div class="tport">:${svc.port}</div>
      </div>
    </div>
    <div class="tdesc">${escapeHtml(svc.description || '')}</div>
    <div class="tile-foot">
      <span class="dot ${statusCls}"></span>
      <span>${statusTxt}</span>
      <span class="ms">${ms}</span>
    </div>`;
  return a;
}

function applySearch() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  const container = document.getElementById('services');
  container.innerHTML = '';

  const filtered = allServices.filter((s) =>
    q ? (s.name + ' ' + (s.description || '') + ' ' + (s.category || '')).toLowerCase().includes(q) : true
  );

  // Group by category, preserving first-seen order.
  const groups = new Map();
  filtered.forEach((s) => {
    const c = s.category || 'Other';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(s);
  });

  groups.forEach((items) => {
    items.forEach((s) => container.appendChild(buildTile(s)));
  });

  document.getElementById('svc-count').textContent =
    `${filtered.filter((s) => s.up).length}/${allServices.length} online`;
  document.getElementById('svc-empty').classList.toggle('hidden', filtered.length > 0);
}

/* ---------- metrics ---------- */
function statCard(label, valueHtml, meta, barPct, barWarn) {
  const c = el('div', 'card');
  let bar = '';
  if (barPct != null) {
    bar = `<div class="bar ${barWarn ? 'warn' : ''}"><span style="width:${Math.min(barPct, 100)}%"></span></div>`;
  }
  c.innerHTML = `<div class="label">${label}</div><div class="value">${valueHtml}</div>${
    meta ? `<div class="meta">${meta}</div>` : ''
  }${bar}`;
  return c;
}

function renderMetrics(m) {
  const stats = document.getElementById('stats');
  stats.innerHTML = '';
  document.getElementById('sys-host').textContent = m.os || m.hostname || '';

  // CPU
  stats.appendChild(
    statCard('CPU Load', `${m.cpu.load}<small>%</small>`, m.cpu.model || '', m.cpu.load, m.cpu.load > 85)
  );
  // Memory
  stats.appendChild(
    statCard(
      'Memory',
      `${m.memory.pct}<small>%</small>`,
      `${fmtBytes(m.memory.used)} / ${fmtBytes(m.memory.total)}`,
      m.memory.pct,
      m.memory.pct > 90
    )
  );
  // Disk
  stats.appendChild(
    statCard(
      'Disk',
      `${m.disk.pct}<small>%</small>`,
      `${fmtBytes(m.disk.used)} / ${fmtBytes(m.disk.total)} · ${m.disk.mount}`,
      m.disk.pct,
      m.disk.pct > 90
    )
  );
  // Uptime + network
  stats.appendChild(
    statCard(
      'Uptime',
      fmtUptime(m.uptime),
      `↓ ${fmtBytes(m.network.rx)}/s · ↑ ${fmtBytes(m.network.tx)}/s`
    )
  );

  // Temperatures
  if (m.temps && m.temps.length) {
    const c = el('div', 'card');
    c.innerHTML = `<div class="label">Temperatures</div>`;
    const wrap = el('div', 'temps');
    m.temps.forEach((t) => {
      const v = Math.round(t.value);
      let cls = 'temp-chip';
      if (v >= 80) cls += ' hot';
      else if (v >= 65) cls += ' warm';
      const chip = el('span', cls, `${t.label} <b>${v}°C</b>`);
      wrap.appendChild(chip);
    });
    c.appendChild(wrap);
    stats.appendChild(c);
  }
}

/* ---------- docker ---------- */
function renderDocker(d) {
  const section = document.getElementById('docker-section');
  const list = document.getElementById('docker');
  const count = document.getElementById('docker-count');
  list.innerHTML = '';

  if (!d.available) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');

  if (!d.containers.length) {
    count.textContent = '0';
    list.appendChild(el('div', 'empty', 'No containers.'));
    return;
  }

  const running = d.containers.filter((c) => c.state === 'running').length;
  count.textContent = `${running}/${d.containers.length} running`;

  d.containers.forEach((c) => {
    const row = el('div', 'docker-row');
    const stateCls = ['running', 'exited', 'paused', 'dead', 'created'].includes(c.state)
      ? c.state
      : 'created';
    row.innerHTML = `
      <div>
        <div class="name">${escapeHtml(c.name || '?')}</div>
        <div class="img">${escapeHtml(c.image || '')}</div>
      </div>
      <span class="badge ${stateCls}">${escapeHtml(c.state || 'unknown')}</span>`;
    list.appendChild(row);
  });
}

/* ---------- misc ---------- */
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function tickClock() {
  const now = new Date();
  document.getElementById('clock-time').textContent = now.toLocaleTimeString([], {
    hour: '2-digit', minute: '2-digit',
  });
  document.getElementById('clock-date').textContent = now.toLocaleDateString([], {
    weekday: 'short', month: 'short', day: 'numeric',
  });
}

function setGreeting(user) {
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  document.getElementById('greeting').textContent = user ? `${part}, ${user}` : `${part}`;
}

/* ---------- theme ---------- */
function initTheme() {
  const saved = localStorage.getItem('sd-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeIcon(saved);
  document.getElementById('theme-btn').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('sd-theme', next);
    updateThemeIcon(next);
  });
}
function updateThemeIcon(theme) {
  document.getElementById('theme-btn').textContent = theme === 'dark' ? '🌙' : '☀️';
}

/* ---------- polling orchestration ---------- */
async function pollStatus() {
  try { renderServices((await getJSON('/api/status')).services); } catch (e) { /* keep last */ }
}
async function pollMetrics() {
  try { renderMetrics(await getJSON('/api/metrics')); } catch (e) { /* keep last */ }
}
async function pollDocker() {
  try { renderDocker(await getJSON('/api/docker')); } catch (e) { /* keep last */ }
}

function startPolling() {
  stopPolling();
  pollStatus(); pollMetrics(); pollDocker();
  timers.push(setInterval(pollStatus, POLL_STATUS_MS));
  timers.push(setInterval(pollMetrics, POLL_METRICS_MS));
  timers.push(setInterval(pollDocker, POLL_DOCKER_MS));
}
function stopPolling() {
  timers.forEach(clearInterval);
  timers = [];
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else startPolling();
});

/* ---------- boot ---------- */
async function boot() {
  initTheme();
  tickClock();
  setInterval(tickClock, 1000);

  document.getElementById('search').addEventListener('input', applySearch);
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  });

  try {
    const me = await getJSON('/api/me');
    setGreeting(me.user);
  } catch (e) { /* getJSON already redirects on 401 */ }

  startPolling();
}

boot();
