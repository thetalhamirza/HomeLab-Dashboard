'use strict';

// Respect a previously chosen theme.
(function applyTheme() {
  const t = localStorage.getItem('sd-theme');
  if (t) document.documentElement.setAttribute('data-theme', t);
})();

const form = document.getElementById('login-form');
const errorEl = document.getElementById('error');
const btn = document.getElementById('submit-btn');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.textContent = '';
  btn.disabled = true;
  btn.textContent = 'Signing in…';

  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      window.location.href = '/';
      return;
    }
    errorEl.textContent = data.error || 'Sign in failed';
  } catch (err) {
    errorEl.textContent = 'Could not reach the server';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign in';
  }
});
