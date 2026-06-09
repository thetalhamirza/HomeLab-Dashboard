# Deploying Server Dashboard to your server

These steps install the dashboard on `192.168.100.100` and run it as a systemd
service. It will be reachable on both your LAN IP and your Tailscale address.

## 1. Copy the project to the server

From your machine:

```bash
rsync -av --exclude node_modules --exclude .env \
  ./Server-Dashboard/ root@192.168.100.100:/opt/server-dashboard/
```

(or `git clone` it into `/opt/server-dashboard`).

## 2. Install Node.js (if not present)

```bash
# Debian/Ubuntu
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
```

## 3. System packages for PAM + temperatures

```bash
# PAM headers are needed to build the authenticate-pam native module
sudo apt-get install -y build-essential libpam0g-dev

# lm-sensors exposes CPU/board temperatures
sudo apt-get install -y lm-sensors
sudo sensors-detect --auto   # answer YES to defaults
```

## 4. Install dependencies

```bash
cd /opt/server-dashboard
npm ci --omit=dev
# If you didn't lock deps, use: npm install --omit=dev
```

> `authenticate-pam` is an **optional** dependency. On the server it should build
> and install. If it fails, fix `libpam0g-dev`/`build-essential` and re-run
> `npm install authenticate-pam`.

## 5. Configure

```bash
cp .env.example .env
# Generate a session secret:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# Edit .env: paste SESSION_SECRET, set PORT, optionally ALLOWED_USER=<your-linux-user>.
# Keep AUTH_DISABLED=false on the server.
nano .env
```

## 6. Install the systemd service

```bash
sudo cp deploy/server-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now server-dashboard
sudo systemctl status server-dashboard
journalctl -u server-dashboard -f   # live logs
```

## 7. Open it

- LAN:       `http://192.168.100.100:8080`
- Tailscale: `http://<tailscale-hostname-or-ip>:8080`

Log in with your Linux username/password. Service tiles link to the same host you
loaded the dashboard from, so LAN and Tailscale both "just work" — provided each
service (Hermes, Cockpit, n8n…) listens on `0.0.0.0` rather than only `127.0.0.1`.

## Adding a new service later

Edit `config/services.json`, append an entry, save. No restart needed:

```json
{ "name": "Grafana", "port": 3000, "icon": "📊", "description": "Metrics & graphs", "category": "Monitoring", "enabled": true }
```

## Notes

- **Docker panel**: appears automatically if the Docker socket is reachable
  (the service runs as root, so it is). If Docker isn't installed, the panel hides itself.
- **Temperatures**: if the Temperatures card is empty, run `sensors` on the server
  to confirm lm-sensors reports values; some VMs/cloud hosts expose none.
- **HTTPS**: if you put this behind a TLS reverse proxy (Caddy/Nginx), set
  `SECURE_COOKIE=true` in `.env`.
