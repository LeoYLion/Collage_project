# SmartAttend Database Directory

This directory stores:
- `schema.sql`: Normalized relational schema (SQLite-ready, PostgreSQL-compatible design).
- `seed.sql`: Initial development seed data (Admin, Teachers, Parents, Students, Classes, Subjects, Lectures).
- `backups/`: Timestamped SQLite database backups created by `npm run db:backup` in `backend/`.
- `smartattend.db`: Local SQLite database file (gitignored in production).
