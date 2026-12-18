import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env';
import { getDb } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate, requireRole('admin'));

const createTeacherSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20).optional(),
  employeeCode: z.string().trim().min(2).max(32),
  department: z.string().trim().min(2).max(80),
});

const createStudentSchema = z.object({
  rollNumber: z.string().trim().min(1).max(32),
  fullName: z.string().trim().min(2).max(120),
  classId: z.number().int().positive(),
  parentId: z.number().int().positive().optional(),
});

const createClassSchema = z.object({
  name: z.string().trim().min(2).max(80),
  section: z.string().trim().min(1).max(16).default('A'),
  academicYear: z.string().trim().min(4).max(20),
});

const createSubjectSchema = z.object({
  code: z.string().trim().min(2).max(24).toUpperCase(),
  name: z.string().trim().min(2).max(120),
});

router.get('/dashboard', (_req, res, next) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);

    const teachers = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM teachers')?.count ?? 0;
    const students = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM students WHERE is_active = 1')?.count ?? 0;
    const parents = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM parents')?.count ?? 0;
    const classes = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM classes')?.count ?? 0;
    const subjects = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM subjects')?.count ?? 0;
    const todaySessions =
      db.get<{ count: number }>('SELECT COUNT(*) AS count FROM attendance_sessions WHERE session_date = ?', today)
        ?.count ?? 0;

    res.json({
      summary: { teachers, students, parents, classes, subjects, todaySessions },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/teachers', validateBody(createTeacherSchema), (req, res, next) => {
  try {
    const { email, password, fullName, phone, employeeCode, department } = req.body as z.infer<
      typeof createTeacherSchema
    >;
    const db = getDb();
    const passwordHash = bcrypt.hashSync(password, env.bcryptSaltRounds);

    const created = db.transaction(() => {
      const userRes = db.run(
        'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?)',
        email,
        passwordHash,
        'teacher',
        fullName,
        phone ?? null
      );
      const userId = Number(userRes.lastInsertRowid);
      const teacherRes = db.run(
        'INSERT INTO teachers (user_id, employee_code, department) VALUES (?, ?, ?)',
        userId,
        employeeCode,
        department
      );
      return {
        id: Number(teacherRes.lastInsertRowid),
        userId,
        email,
        fullName,
        phone: phone ?? null,
        employeeCode,
        department,
      };
    });

    res.status(201).json({ teacher: created });
  } catch (err) {
    next(err);
  }
});

router.post('/students', validateBody(createStudentSchema), (req, res, next) => {
  try {
    const { rollNumber, fullName, classId, parentId } = req.body as z.infer<typeof createStudentSchema>;
    const db = getDb();

    const classExists = db.get<{ id: number }>('SELECT id FROM classes WHERE id = ?', classId);
    if (!classExists) {
      throw new AppError(404, 'Class not found');
    }

    if (parentId !== undefined) {
      const parentExists = db.get<{ id: number }>('SELECT id FROM parents WHERE id = ?', parentId);
      if (!parentExists) {
        throw new AppError(404, 'Parent not found');
      }
    }

    const result = db.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?)',
      rollNumber,
      fullName,
      classId,
      parentId ?? null
    );

    res.status(201).json({
      student: {
        id: Number(result.lastInsertRowid),
        rollNumber,
        fullName,
        classId,
        parentId: parentId ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/classes', validateBody(createClassSchema), (req, res, next) => {
  try {
    const { name, section, academicYear } = req.body as z.infer<typeof createClassSchema>;
    const db = getDb();
    const result = db.run(
      'INSERT INTO classes (name, section, academic_year) VALUES (?, ?, ?)',
      name,
      section,
      academicYear
    );

    res.status(201).json({
      class: {
        id: Number(result.lastInsertRowid),
        name,
        section,
        academicYear,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/subjects', validateBody(createSubjectSchema), (req, res, next) => {
  try {
    const { code, name } = req.body as z.infer<typeof createSubjectSchema>;
    const db = getDb();
    const result = db.run('INSERT INTO subjects (code, name) VALUES (?, ?)', code, name);

    res.status(201).json({
      subject: {
        id: Number(result.lastInsertRowid),
        code,
        name,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
