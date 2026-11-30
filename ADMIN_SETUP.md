# Striker 3D — Private Admin Backend & Database Setup

Your game now includes a private **Owner-Only Admin Dashboard** at **`/admin`** that tracks every player login, live presence (`Online Now`), multiplayer lobbies, matches started/finished, goals/tries, and skill moves.

---

## 1. Local Testing (SQLite)
When running locally with Node.js v22.5+ / v24:
```bash
node server.js
```
- Uses **SQLite** by default (`DB_DRIVER=sqlite`) via Node 24's built-in `node:sqlite`.
- Automatically creates `data/striker3d.sqlite` (ignored by `.gitignore`).
- Open the game at `http://127.0.0.1:3001/` and your private Admin console at `http://127.0.0.1:3001/admin`.

---

## 2. Going Live on Ploi (`https://games.elliot.house`) with MySQL / MariaDB

### Step 0 — Set Web Directory to `/public` (Keeps `.env` & Backend Private!)
1. In **Ploi**, open your site (`games.elliot.house`) → **Settings** → set **Web Directory** to **`/public`** (so Nginx points to `/home/ploi/games.elliot.house/public`).
2. Because `.env`, `server.js`, `db.js`, and `package.json` live one folder above `/public`, nobody can ever download your `.env` or server code!

### Step A — Create a Database in Ploi
1. In **Ploi**, open your server → **Databases** → create a new MySQL/MariaDB database (e.g., `striker3d`) and a user/password.

### Step B — Add `.env` on Your Ploi Site
In Ploi → your site (`games.elliot.house`) → **Environment** (or SSH to `/home/ploi/games.elliot.house/.env`), create `.env`:
```env
PORT=3001
DB_DRIVER=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=your_database_name
DB_USER=your_database_user
DB_PASS=your_database_password
```
*(Tables `admin_users`, `admin_sessions`, `player_sessions`, and `activity_logs` are created automatically on first startup!)*

### Step C — Install `mysql2` on Ploi
In Ploi → **Deploy Script** (or SSH into `/home/ploi/games.elliot.house`), make sure `npm install --omit=dev` runs once so `mysql2` is installed.

### Step D — Proxy `/admin` and `/api/` in Ploi Nginx Config
In Ploi → `games.elliot.house` → **Nginx Configuration**, add these blocks right next to your existing `/ws` and `/ws-health` locations:
```nginx
location = /admin {
    proxy_pass http://127.0.0.1:3001/admin;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location /api/ {
    proxy_pass http://127.0.0.1:3001/api/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```
*(Also make sure `/admin.css` and `/admin.js` are served by Nginx — they are in the site root already, or you can proxy them too.)*

### Step E — Deploy, Restart Daemon & Claim Your Owner Account
1. Click **Deploy now** in Ploi and **Restart** your `server.js` daemon.
2. Immediately visit **`https://games.elliot.house/admin`**.
3. Create your private Admin Username & Password on the **First-Time Owner Setup** form.
4. Setup locks **permanently** after you create your account — nobody else can ever sign up!
