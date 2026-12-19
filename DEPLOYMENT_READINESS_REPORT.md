# VPKBIET SmartAttend — Deployment Readiness Report

**Audit Target:** `P:\presentee project\smartattend\`  
**Targets:** Admin Panel (**Vercel**), Backend API (**Render**), Database (**SQLite + Persistent Disk**), Mobile App (**Expo Go**)

---

## 1. Completed Checks (Passed)

- **Git & Secret Hygiene**:
  - `.gitignore` excludes `.env`, `*.db`, `*.db-shm`, `*.db-wal`, `node_modules/`, `dist/`, and `database/backups/*.db`.
  - `git ls-files` confirmed **zero `.env` or `.db` files** are tracked in Git.
  - `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_VERIFY_TOKEN` are strictly backend-only; never referenced in `admin-panel/` or `mobile/`.
- **Backend Production Build & Startup**:
  - `npm run build` (`tsc`) compiles cleanly to `backend/dist/index.js`.
  - `backend/src/index.ts` binds to `0.0.0.0` and exposes `/api/health` (`200 OK`).
  - `backend/src/db/database.ts` resolves `schema.sql` via `path.resolve(__dirname, '../../../database/schema.sql')`, which works from both `src/db/` and `dist/db/` when the full repository is cloned.
- **Backend Automated Tests**:
  - All **17/17 tests across 5 suites** (`phase2`, `phase3_teacher_api`, `phase4_attendance`, `phase5_whatsapp`, `phase6_admin`) passed.
- **Admin Panel Production Build**:
  - `npm run build` (`tsc -b && vite build`) compiles cleanly (`2288` modules, `dist/index.html` + `dist/assets/*`).
  - Uses `import.meta.env.VITE_API_URL` cleanly via `src/services/api.ts`.
- **Mobile App (Expo SDK 58)**:
  - `npm run typecheck` (`tsc --noEmit`) passed with 0 errors.
  - Uses `EXPO_PUBLIC_API_URL` (`mobile/.env`) with clean `fetch` timeout and offline queue fallback.
- **SQLite & WAL Compatibility**:
  - WAL mode (`PRAGMA journal_mode = WAL`), `PRAGMA foreign_keys = ON`, and `VACUUM INTO` backups (`npm run db:backup`) are implemented and tested.
- **WhatsApp Mock / Demo Mode**:
  - `WHATSAPP_MOCK_MODE=true` safely simulates sends without calling Meta APIs, sets `is_mock = 1`, and displays a clear `MOCK` banner/badge in the Admin Notification Center.

---

## 2. Failed Checks & Critical Blockers

### Blocker 1 — Render Node.js Version (`node:sqlite` requires Node >= 22.13 / 24.x)
- **Issue**: `backend/src/db/database.ts` uses Node's built-in `node:sqlite` (`DatabaseSync`), which does **not** exist in Node 18 or Node 20 (Render's default if unspecified).
- **Status**: Mitigated in `render.yaml` (`NODE_VERSION=24.13.0`), and `engines` should also be added to `backend/package.json` if deploying without `render.yaml`.

### Blocker 2 — Render Free Tier Ephemeral Filesystem (SQLite Data Loss)
- **Issue**: Render's Free Web Service tier wipes the container disk on every redeploy or sleep/restart. SQLite (`smartattend.db`) will be lost unless a **Render Persistent Disk** (Starter plan+) is mounted (e.g., `/var/data`) with `SQLITE_DB_PATH=/var/data/smartattend.db`.
- **Also**: On the very first boot with an empty `/var/data` disk, `initializeSchema()` creates tables, **but** `seed.sql`/`seedDatabase()` does not run automatically — you must run `npm run db:seed` once in Render Shell (or seed before demo).

### Blocker 3 — Express `trust proxy` Missing for `express-rate-limit` on Render
- **Issue**: `backend/src/app.ts` uses `express-rate-limit` behind Render's reverse proxy (`X-Forwarded-For`), without `app.set('trust proxy', 1)`. In production behind Render's proxy, `express-rate-limit` will throw `ValidationError` or apply rate limits across all users under one proxy IP.
- **Recommended Fix**: Add `app.set('trust proxy', 1);` in `backend/src/app.ts` before registering `rateLimit`.

### Blocker 4 — Vercel SPA Routing 404 on Refresh
- **Issue**: `admin-panel` uses `BrowserRouter`. Refreshing `/students` or `/reports` on Vercel would return `404` without a rewrite rule.
- **Status**: **Fixed** by adding [admin-panel/vercel.json](file:///p:/presentee%20project/smartattend/admin-panel/vercel.json).

### Warning 5 — Mobile `EXPO_PUBLIC_API_URL` Currently Points to Local LAN IP
- **Issue**: `mobile/.env` currently has `EXPO_PUBLIC_API_URL=http://192.168.1.2:4000/api`. For the HOD/faculty demo against the deployed Render backend, update `mobile/.env` to `EXPO_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api` and restart Expo with `npx expo start --clear`.

### Warning 6 — Render Starter Cold/Sleep & Backup Strategy
- **Issue**: Render Free tier sleeps after 15 minutes of inactivity (causing slow first request on mobile); Starter tier with Persistent Disk stays awake and preserves `smartattend.db`.

---

## 3. Required Environment Variables

### Render (`smartattend-backend`)
| Variable | Value / Notes |
| --- | --- |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `24.13.0` |
| `PORT` | `4000` |
| `SQLITE_DB_PATH` | `/var/data/smartattend.db` (mounted Persistent Disk) |
| `CORS_ORIGIN` | `https://<your-vercel-app>.vercel.app` |
| `JWT_SECRET` | Strong 64-char random secret |
| `WHATSAPP_MOCK_MODE` | `true` (for live demo without Meta Business approval) |
| `WHATSAPP_API_VERSION` | `v21.0` |
| `WHATSAPP_TEMPLATE_NAME` | `student_absent_notification` |
| `WHATSAPP_TEMPLATE_LANG` | `en` |

### Vercel (`smartattend-admin-panel`, Root Directory: `admin-panel`)
| Variable | Value / Notes |
| --- | --- |
| `VITE_API_URL` | `https://<your-render-service>.onrender.com/api` |

### Expo Mobile App (`mobile/.env` for demo)
| Variable | Value / Notes |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | `https://<your-render-service>.onrender.com/api` |

---

## 4. Exact Deployment Steps

1. **Apply Recommended Pre-Deploy Fix (Backend)**:
   - Add `app.set('trust proxy', 1);` in `backend/src/app.ts` and `"engines": { "node": ">=22.13.0" }` in `backend/package.json`.
   - Commit and push `smartattend/` to GitHub.
2. **Deploy Backend on Render**:
   - Create a new **Blueprint** (using `render.yaml`) or **Web Service** on Render pointing to your GitHub repo.
   - Ensure **Persistent Disk** is mounted at `/var/data` and `SQLITE_DB_PATH=/var/data/smartattend.db`.
   - After first deploy, open **Render Shell** and run:
     ```bash
     cd backend && npm run db:seed
     ```
   - Verify `https://<your-render-service>.onrender.com/api/health` returns `{"status":"ok",...}`.
3. **Deploy Admin Panel on Vercel**:
   - Import the GitHub repo in Vercel with **Root Directory** set to `admin-panel`.
   - Set `VITE_API_URL=https://<your-render-service>.onrender.com/api`.
   - Deploy and copy the resulting `https://<your-vercel-app>.vercel.app` URL.
   - Update `CORS_ORIGIN` on Render to `https://<your-vercel-app>.vercel.app`.
4. **Connect Teacher Mobile App (Expo Go)**:
   - Update `mobile/.env`:
     ```env
     EXPO_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api
     ```
   - Start Expo locally for your HOD demo:
     ```bash
     cd "p:\presentee project\smartattend\mobile"
     npx expo start --clear
     ```
   - Scan the QR code in Expo Go on your Android phone.
