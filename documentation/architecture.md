# SmartAttend — System Architecture

SmartAttend is a lightweight, offline-first attendance and parent communication platform designed for educational institutions.

## Directory Structure

```
smartattend/
├── mobile/          # React Native + Expo + TypeScript + Expo Router (Teacher & Parent app)
├── admin-panel/     # React + Vite + TypeScript responsive web dashboard (Administrator)
├── backend/         # Node.js + Express + TypeScript REST API & WhatsApp worker
├── database/        # Modular SQLite schema, seed scripts, backups, and PostgreSQL migration path
└── documentation/   # Architecture, API reference, WhatsApp setup, and deployment guides
```

## Major Components

1. **Mobile Application (`mobile/`)**
   - Built with Expo Router, TypeScript, and minimal dependencies for fast startup and low battery/memory usage.
   - **Teacher Flow**: Greeting & daily schedule dashboard, 30-second Quick Attendance workflow (Class -> Subject -> Lecture -> Mark/Search -> Submit), attendance history, class/subject reports, edit with audit reason, and offline queue with automatic sync on reconnect.
   - **Parent Flow**: Linked-child-only access to daily attendance, monthly percentage, and attendance summaries.

2. **Backend API & Notification Engine (`backend/`)**
   - Express.js REST API (`/api/v1/*`) with JWT authentication, bcrypt/scrypt password hashing, role-based access control (`admin`, `teacher`, `parent`), Zod request validation, rate limiting, and audit logging.
   - **Asynchronous WhatsApp Queue**: Attendance submission returns immediately to the teacher while absent-student notifications are queued, deduplicated per `(student_id, lecture_id, date)`, dispatched via the Meta WhatsApp Cloud API using approved templates, and retried on failure.

3. **Modular Database Layer (`database/` & `backend/src/db/`)**
   - Uses Node.js built-in `node:sqlite` (`DatabaseSync`) with WAL mode and indexed tables for fast local queries.
   - Isolated behind a clean repository/adapter layer so migrating to PostgreSQL requires only swapping the database adapter.

4. **Admin Web Dashboard (`admin-panel/`)**
   - Responsive React + Vite SPA for administrators to manage teachers, students, parents, classes, subjects, teacher assignments, lecture schedules, attendance reports, CSV exports, and WhatsApp delivery monitoring/retries.
