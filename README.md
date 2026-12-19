# SmartAttend

Smart Attendance & Parent Communication System (Teacher Mobile App + Admin Web Dashboard + Backend API + Meta WhatsApp Cloud API).

## Project Structure

- `mobile/` — React Native + Expo + TypeScript + Expo Router app
- `admin-panel/` — React + Vite + TypeScript Admin Web Dashboard
- `backend/` — Node.js + Express + TypeScript REST API & WhatsApp service
- `database/` — SQLite schema (`schema.sql`), seed data, and backups
- `documentation/` — System architecture & setup docs

## Quick Start (Backend)

1. Navigate to `smartattend/backend` and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure `JWT_SECRET`:
   ```bash
   cp .env.example .env
   ```
3. Initialize and seed the SQLite database:
   ```bash
   npm run db:seed
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Create a database backup snapshot:
   ```bash
   npm run db:backup
   ```
6. Run TypeScript build and automated tests:
   ```bash
   npm run build
   npm test
   ```

## Sample Development Credentials (Seeded)

- **Admin**: `admin@smartattend.edu` / `Admin@123`
- **Teacher**: `anita.desai@smartattend.edu` / `Teacher@123`
- **Parent**: `parent.verma@smartattend.edu` / `Parent@123`

## Quick Start (Teacher Mobile App - Expo)

1. Start the backend server first (`smartattend/backend`: `npm run dev`).
2. Navigate to `smartattend/mobile` and install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` (for Android emulator, `http://10.0.2.2:4000/api` is used automatically when `EXPO_PUBLIC_API_URL` is not set; for physical devices, set `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:4000/api`).
4. Run TypeScript check and start Expo:
   ```bash
   npm run typecheck
   npx expo start --clear
   ```

## Phase 4: Advanced Attendance Management APIs

- **Reports**: `GET /api/attendance/reports` (`period=daily|weekly|monthly|custom`, `startDate`, `endDate`, `classId`, `subjectId`, `studentId`)
- **Student Percentage**: `GET /api/attendance/students/:studentId/percentage`
- **Low Attendance Defaulters**: `GET /api/attendance/defaulters`
- **Configurable Thresholds**: `GET /api/attendance/settings`, `PUT /api/attendance/settings` (Admin)
- **Corrections**: `POST /api/attendance/corrections` (Teacher), `GET /api/attendance/corrections`, `PATCH /api/attendance/corrections/:id/approve` (Admin), `PATCH /api/attendance/corrections/:id/reject` (Admin)
- **Audit Logs (Read-Only)**: `GET /api/attendance/audit-logs`
- **CSV Export**: `GET /api/attendance/export?type=student|class|subject|monthly|low_attendance`

## Phase 5: WhatsApp Cloud API & Webhooks

- **Webhooks**: `GET /api/webhooks/whatsapp` (verification) & `POST /api/webhooks/whatsapp` (delivery status)
- **Admin Notification APIs**: `GET /api/admin/notifications/stats`, `GET /api/admin/notifications`, `GET /api/admin/notifications/failed`, `POST /api/admin/notifications/retry`, `GET /api/admin/notifications/:id`
- See [documentation/whatsapp-setup.md](documentation/whatsapp-setup.md) for Meta Cloud API, template, and demo/mock mode configuration.

## Quick Start (Admin Web Dashboard - React + Vite)

1. Navigate to `smartattend/admin-panel` and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` (`VITE_API_URL=http://localhost:4000/api`).
3. Start the dev server (or build for production):
   ```bash
   npm run dev
   npm run build
   ```
4. Log in at `http://localhost:5173` using `admin@smartattend.edu` / `Admin@123`.
