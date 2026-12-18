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
   npm run android
   ```
