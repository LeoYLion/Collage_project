import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env';
import { getDb } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import {
  calculatePercentage,
  getAttendanceColor,
  getLowAttendanceDefaulters,
  getThresholds,
} from '../services/attendanceAnalytics';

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

router.get('/dashboard', async (_req, res, next) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);
    const todayDow = new Date().getDay();

    const teachers = Number((await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM teachers'))?.count ?? 0);
    const students = Number(
      (await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM students WHERE is_active = 1'))?.count ?? 0
    );
    const parents = Number((await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM parents'))?.count ?? 0);
    const classes = Number((await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM classes'))?.count ?? 0);
    const subjects = Number((await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM subjects'))?.count ?? 0);
    const todaySessions = Number(
      (
        await db.get<{ count: number }>(
          'SELECT COUNT(*) AS count FROM attendance_sessions WHERE session_date = ?',
          today
        )
      )?.count ?? 0
    );

    const todayTotals = await db.get<{ present: number; absent: number; total: number }>(
      `SELECT COALESCE(SUM(present_count), 0) AS present,
              COALESCE(SUM(absent_count), 0) AS absent,
              COALESCE(SUM(total_students), 0) AS total
       FROM attendance_sessions
       WHERE session_date = ?`,
      today
    );

    const todayLecturesTotal = Number(
      (await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM lectures WHERE day_of_week = ?', todayDow))
        ?.count ?? 0
    );
    const pendingSubmissionsCount = Math.max(todayLecturesTotal - todaySessions, 0);

    const defaultersCount = (await getLowAttendanceDefaulters(db, {})).count;
    const pendingCorrectionsCount = Number(
      (
        await db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM attendance_correction_requests WHERE status = 'pending'"
        )
      )?.count ?? 0
    );

    const recentActivity = await db.all(
      `SELECT sess.id AS "sessionId",
              sess.session_date AS "sessionDate",
              c.name AS "className",
              c.section,
              sub.name AS "subjectName",
              u.full_name AS "teacherName",
              sess.total_students AS "totalStudents",
              sess.present_count AS "presentCount",
              sess.absent_count AS "absentCount",
              sess.status,
              sess.submitted_at AS "submittedAt"
       FROM attendance_sessions sess
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN teachers t ON t.id = sess.teacher_id
       JOIN users u ON u.id = t.user_id
       ORDER BY sess.submitted_at DESC, sess.id DESC
       LIMIT 8`
    );

    res.json({
      summary: {
        teachers,
        students,
        parents,
        classes,
        subjects,
        todaySessions,
        todayAttendancePercentage: calculatePercentage(
          Number(todayTotals?.present ?? 0),
          Number(todayTotals?.total ?? 0)
        ),
        todayAbsentCount: Number(todayTotals?.absent ?? 0),
        pendingSubmissionsCount,
        defaultersCount,
        pendingCorrectionsCount,
      },
      recentActivity,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/teachers', validateBody(createTeacherSchema), async (req, res, next) => {
  try {
    const { email, password, fullName, phone, employeeCode, department } = req.body as z.infer<
      typeof createTeacherSchema
    >;
    const db = getDb();
    const passwordHash = bcrypt.hashSync(password, env.bcryptSaltRounds);

    const created = await db.transaction(async (tx) => {
      const userRes = await tx.run(
        'INSERT INTO users (email, password_hash, role, full_name, phone) VALUES (?, ?, ?, ?, ?) RETURNING id',
        email,
        passwordHash,
        'teacher',
        fullName,
        phone ?? null
      );
      const userId = Number(userRes.lastInsertRowid);
      const teacherRes = await tx.run(
        'INSERT INTO teachers (user_id, employee_code, department) VALUES (?, ?, ?) RETURNING id',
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

router.post('/students', validateBody(createStudentSchema), async (req, res, next) => {
  try {
    const { rollNumber, fullName, classId, parentId } = req.body as z.infer<typeof createStudentSchema>;
    const db = getDb();

    const classExists = await db.get<{ id: number }>('SELECT id FROM classes WHERE id = ?', classId);
    if (!classExists) {
      throw new AppError(404, 'Class not found');
    }

    if (parentId !== undefined) {
      const parentExists = await db.get<{ id: number }>('SELECT id FROM parents WHERE id = ?', parentId);
      if (!parentExists) {
        throw new AppError(404, 'Parent not found');
      }
    }

    const result = await db.run(
      'INSERT INTO students (roll_number, full_name, class_id, parent_id) VALUES (?, ?, ?, ?) RETURNING id',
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

router.post('/classes', validateBody(createClassSchema), async (req, res, next) => {
  try {
    const { name, section, academicYear } = req.body as z.infer<typeof createClassSchema>;
    const db = getDb();
    const result = await db.run(
      'INSERT INTO classes (name, section, academic_year) VALUES (?, ?, ?) RETURNING id',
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

router.post('/subjects', validateBody(createSubjectSchema), async (req, res, next) => {
  try {
    const { code, name } = req.body as z.infer<typeof createSubjectSchema>;
    const db = getDb();
    const result = await db.run('INSERT INTO subjects (code, name) VALUES (?, ?) RETURNING id', code, name);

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

router.get('/students', async (req, res, next) => {
  try {
    const db = getDb();
    const thresholds = await getThresholds(db);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const classId = req.query.classId !== undefined && req.query.classId !== '' ? Number(req.query.classId) : undefined;
    const limit = Math.min(Number(req.query.limit || 50), 200);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    const clauses: string[] = ['st.is_active = 1'];
    const params: (string | number)[] = [];

    if (classId !== undefined && Number.isInteger(classId) && classId > 0) {
      clauses.push('st.class_id = ?');
      params.push(classId);
    }
    if (search) {
      clauses.push('(LOWER(st.full_name) LIKE ? OR LOWER(st.roll_number) LIKE ? OR LOWER(c.name) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const total = Number(
      (
        await db.get<{ count: number }>(
          `SELECT COUNT(*) AS count
           FROM students st
           JOIN classes c ON c.id = st.class_id
           WHERE ${clauses.join(' AND ')}`,
          ...params
        )
      )?.count ?? 0
    );

    const studentsRaw = await db.all<{
      id: number;
      rollNumber: string;
      fullName: string;
      classId: number;
      className: string;
      section: string;
      academicYear: string;
      parentId: number | null;
      parentName: string | null;
      whatsappNumber: string | null;
      totalLectures: number;
      presentCount: number;
    }>(
      `SELECT st.id,
              st.roll_number AS "rollNumber",
              st.full_name AS "fullName",
              c.id AS "classId",
              c.name AS "className",
              c.section,
              c.academic_year AS "academicYear",
              p.id AS "parentId",
              pu.full_name AS "parentName",
              p.whatsapp_number AS "whatsappNumber",
              (SELECT COUNT(*) FROM attendance_records ar WHERE ar.student_id = st.id) AS "totalLectures",
              (SELECT COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0)
               FROM attendance_records ar WHERE ar.student_id = st.id) AS "presentCount"
       FROM students st
       JOIN classes c ON c.id = st.class_id
       LEFT JOIN parents p ON p.id = st.parent_id
       LEFT JOIN users pu ON pu.id = p.user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY c.name ASC, st.roll_number ASC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    const students = studentsRaw.map((s) => {
      const totalLectures = Number(s.totalLectures);
      const presentCount = Number(s.presentCount);
      const pct = totalLectures > 0 ? calculatePercentage(presentCount, totalLectures) : 100;
      const color = totalLectures > 0 ? getAttendanceColor(pct, thresholds) : 'green';
      return { ...s, totalLectures, presentCount, attendancePercentage: pct, color };
    });

    res.json({ total, students, thresholds });
  } catch (err) {
    next(err);
  }
});

router.get('/teachers', async (req, res, next) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);
    const todayDow = new Date().getDay();
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const department = typeof req.query.department === 'string' ? req.query.department.trim() : '';

    const clauses: string[] = ['u.is_active = 1'];
    const params: (string | number)[] = [];

    if (department) {
      clauses.push('t.department = ?');
      params.push(department);
    }
    if (search) {
      clauses.push('(LOWER(u.full_name) LIKE ? OR LOWER(t.employee_code) LIKE ? OR LOWER(u.email) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const teachers = await db.all<{
      id: number;
      userId: number;
      fullName: string;
      email: string;
      phone: string | null;
      employeeCode: string;
      department: string;
      todayLectures: number;
      submittedToday: number;
      totalSessions: number;
    }>(
      `SELECT t.id,
              u.id AS "userId",
              u.full_name AS "fullName",
              u.email,
              u.phone,
              t.employee_code AS "employeeCode",
              t.department,
              (SELECT COUNT(*) FROM lectures l
               JOIN teacher_assignments ta ON ta.id = l.assignment_id
               WHERE ta.teacher_id = t.id AND l.day_of_week = ?) AS "todayLectures",
              (SELECT COUNT(*) FROM attendance_sessions sess
               WHERE sess.teacher_id = t.id AND sess.session_date = ?) AS "submittedToday",
              (SELECT COUNT(*) FROM attendance_sessions sess WHERE sess.teacher_id = t.id) AS "totalSessions"
       FROM teachers t
       JOIN users u ON u.id = t.user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY u.full_name ASC`,
      todayDow,
      today,
      ...params
    );

    const assignments = await db.all<{
      teacherId: number;
      classId: number;
      className: string;
      section: string;
      subjectId: number;
      subjectCode: string;
      subjectName: string;
    }>(
      `SELECT ta.teacher_id AS "teacherId",
              c.id AS "classId", c.name AS "className", c.section,
              s.id AS "subjectId", s.code AS "subjectCode", s.name AS "subjectName"
       FROM teacher_assignments ta
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       ORDER BY c.name ASC, s.name ASC`
    );

    const enriched = teachers.map((t) => ({
      ...t,
      todayLectures: Number(t.todayLectures),
      submittedToday: Number(t.submittedToday),
      totalSessions: Number(t.totalSessions),
      assignments: assignments.filter((a) => a.teacherId === t.id),
    }));

    res.json({ teachers: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/classes', async (_req, res, next) => {
  try {
    const db = getDb();
    const thresholds = await getThresholds(db);
    const classesRaw = await db.all<{
      id: number;
      name: string;
      section: string;
      academicYear: string;
      studentCount: number;
      totalRecords: number;
      presentRecords: number;
    }>(
      `SELECT c.id,
              c.name,
              c.section,
              c.academic_year AS "academicYear",
              (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.is_active = 1) AS "studentCount",
              (SELECT COUNT(*) FROM attendance_records ar
               JOIN attendance_sessions sess ON sess.id = ar.session_id
               WHERE sess.class_id = c.id) AS "totalRecords",
              (SELECT COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0)
               FROM attendance_records ar
               JOIN attendance_sessions sess ON sess.id = ar.session_id
               WHERE sess.class_id = c.id) AS "presentRecords"
       FROM classes c
       ORDER BY c.name ASC, c.section ASC`
    );

    const classes = classesRaw.map((c) => {
      const totalRecords = Number(c.totalRecords);
      const presentRecords = Number(c.presentRecords);
      const pct = totalRecords > 0 ? calculatePercentage(presentRecords, totalRecords) : 100;
      return {
        ...c,
        studentCount: Number(c.studentCount),
        totalRecords,
        presentRecords,
        attendancePercentage: pct,
        color: totalRecords > 0 ? getAttendanceColor(pct, thresholds) : 'green',
      };
    });

    res.json({ classes });
  } catch (err) {
    next(err);
  }
});

router.put('/classes/:id', validateBody(createClassSchema), async (req, res, next) => {
  try {
    const classId = Number(req.params.id);
    if (!Number.isInteger(classId) || classId <= 0) {
      throw new AppError(400, 'Invalid class ID');
    }
    const { name, section, academicYear } = req.body as z.infer<typeof createClassSchema>;
    const db = getDb();
    const result = await db.run(
      'UPDATE classes SET name = ?, section = ?, academic_year = ? WHERE id = ?',
      name,
      section,
      academicYear,
      classId
    );
    if (Number(result.changes) === 0) {
      throw new AppError(404, 'Class not found');
    }
    res.json({ class: { id: classId, name, section, academicYear } });
  } catch (err) {
    next(err);
  }
});

router.get('/subjects', async (_req, res, next) => {
  try {
    const db = getDb();
    const subjects = await db.all('SELECT id, code, name FROM subjects ORDER BY code ASC');
    res.json({ subjects });
  } catch (err) {
    next(err);
  }
});

const assignTeacherSchema = z.object({
  teacherId: z.number().int().positive(),
  classId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
});

router.post('/assignments', validateBody(assignTeacherSchema), async (req, res, next) => {
  try {
    const { teacherId, classId, subjectId } = req.body as z.infer<typeof assignTeacherSchema>;
    const db = getDb();
    const result = await db.run(
      'INSERT INTO teacher_assignments (teacher_id, class_id, subject_id) VALUES (?, ?, ?) RETURNING id',
      teacherId,
      classId,
      subjectId
    );
    res.status(201).json({
      assignment: { id: Number(result.lastInsertRowid), teacherId, classId, subjectId },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/college-settings', async (_req, res, next) => {
  try {
    const db = getDb();
    const getVal = async (key: string, fallback: string) =>
      (await db.get<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', key))?.value ?? fallback;

    res.json({
      settings: {
        collegeName: await getVal('college_name', 'VPKBIET Baramati'),
        departmentName: await getVal('department_name', 'Computer Science & Engineering'),
        academicYear: await getVal('academic_year', '2026-2027'),
      },
    });
  } catch (err) {
    next(err);
  }
});

const collegeSettingsSchema = z.object({
  collegeName: z.string().trim().min(2).max(150),
  departmentName: z.string().trim().min(2).max(150),
  academicYear: z.string().trim().min(4).max(30),
});

router.put('/college-settings', validateBody(collegeSettingsSchema), async (req, res, next) => {
  try {
    const { collegeName, departmentName, academicYear } = req.body as z.infer<typeof collegeSettingsSchema>;
    const db = getDb();
    await db.transaction(async (tx) => {
      const upsert = (key: string, value: string) =>
        tx.run(
          `INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
           VALUES (?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by_user_id = excluded.updated_by_user_id, updated_at = CURRENT_TIMESTAMP`,
          key,
          value,
          req.user!.sub
        );

      await upsert('college_name', collegeName);
      await upsert('department_name', departmentName);
      await upsert('academic_year', academicYear);
    });

    res.json({ settings: { collegeName, departmentName, academicYear } });
  } catch (err) {
    next(err);
  }
});

export default router;
