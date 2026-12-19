import { Router } from 'express';
import { getDb, type DbClient } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const router = Router();
router.use(authenticate, requireRole('parent'));

interface ParentContext {
  parentId: number;
  fullName: string;
  email: string;
  whatsappNumber: string;
  relationship: string;
}

async function getParentContext(db: DbClient, userId: number): Promise<ParentContext> {
  const parent = await db.get<ParentContext>(
    `SELECT p.id AS "parentId", u.full_name AS "fullName", u.email, p.whatsapp_number AS "whatsappNumber", p.relationship
     FROM parents p
     JOIN users u ON u.id = p.user_id
     WHERE p.user_id = ?`,
    userId
  );
  if (!parent) {
    throw new AppError(404, 'Parent profile not found');
  }
  return parent;
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const db = getDb();
    const parent = await getParentContext(db, req.user!.sub);

    const children = await db.all<{
      studentId: number;
      rollNumber: string;
      fullName: string;
      className: string;
      section: string;
      totalSessions: number;
      presentSessions: number;
    }>(
      `SELECT st.id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "fullName",
              c.name AS "className",
              c.section,
              COUNT(ar.id) AS "totalSessions",
              COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentSessions"
       FROM students st
       JOIN classes c ON c.id = st.class_id
       LEFT JOIN attendance_records ar ON ar.student_id = st.id
       WHERE st.parent_id = ? AND st.is_active = 1
       GROUP BY st.id, c.name, c.section
       ORDER BY st.full_name ASC`,
      parent.parentId
    );

    const formattedChildren = children.map((child) => ({
      ...child,
      presentSessions: Number(child.presentSessions ?? 0),
      totalSessions: Number(child.totalSessions ?? 0),
      attendancePercentage:
        Number(child.totalSessions) > 0
          ? Math.round((Number(child.presentSessions ?? 0) / Number(child.totalSessions)) * 1000) / 10
          : 100,
    }));

    res.json({ parent, children: formattedChildren });
  } catch (err) {
    next(err);
  }
});

router.get('/children', async (req, res, next) => {
  try {
    const db = getDb();
    const parent = await getParentContext(db, req.user!.sub);

    const children = await db.all(
      `SELECT st.id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "fullName",
              c.id AS "classId",
              c.name AS "className",
              c.section,
              c.academic_year AS "academicYear"
       FROM students st
       JOIN classes c ON c.id = st.class_id
       WHERE st.parent_id = ? AND st.is_active = 1
       ORDER BY st.full_name ASC`,
      parent.parentId
    );

    res.json({ children });
  } catch (err) {
    next(err);
  }
});

router.get('/attendance', async (req, res, next) => {
  try {
    const db = getDb();
    const parent = await getParentContext(db, req.user!.sub);
    const studentIdParam = req.query.studentId;

    let targetStudentIds: number[] = [];
    if (studentIdParam !== undefined) {
      const requestedId = Number(studentIdParam);
      if (!Number.isInteger(requestedId) || requestedId <= 0) {
        throw new AppError(400, 'Invalid studentId');
      }
      const student = await db.get<{ id: number; parent_id: number | null }>(
        'SELECT id, parent_id FROM students WHERE id = ? AND is_active = 1',
        requestedId
      );
      if (!student) {
        throw new AppError(404, 'Student not found');
      }
      if (student.parent_id !== parent.parentId) {
        throw new AppError(403, 'Forbidden: you can only access attendance for your linked children');
      }
      targetStudentIds = [requestedId];
    } else {
      const rows = await db.all<{ id: number }>(
        'SELECT id FROM students WHERE parent_id = ? AND is_active = 1',
        parent.parentId
      );
      targetStudentIds = rows.map((r) => r.id);
    }

    if (targetStudentIds.length === 0) {
      res.json({ records: [], monthlySummary: [] });
      return;
    }

    const placeholders = targetStudentIds.map(() => '?').join(', ');
    const records = await db.all(
      `SELECT ar.id,
              st.id AS "studentId",
              st.full_name AS "studentName",
              st.roll_number AS "rollNumber",
              sess.session_date AS date,
              ar.status,
              s.name AS "subjectName",
              s.code AS "subjectCode",
              c.name AS "className",
              c.section
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       JOIN students st ON st.id = ar.student_id
       JOIN subjects s ON s.id = sess.subject_id
       JOIN classes c ON c.id = sess.class_id
       WHERE ar.student_id IN (${placeholders})
       ORDER BY sess.session_date DESC, ar.marked_at DESC
       LIMIT 100`,
      ...targetStudentIds
    );

    const monthlySummary = await db.all(
      `SELECT substr(sess.session_date, 1, 7) AS month,
              st.id AS "studentId",
              st.full_name AS "studentName",
              COUNT(ar.id) AS "totalClasses",
              COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
              ROUND(100.0 * SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END) / COUNT(ar.id), 1) AS percentage
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       JOIN students st ON st.id = ar.student_id
       WHERE ar.student_id IN (${placeholders})
       GROUP BY substr(sess.session_date, 1, 7), st.id, st.full_name
       ORDER BY month DESC`,
      ...targetStudentIds
    );

    res.json({ records, monthlySummary });
  } catch (err) {
    next(err);
  }
});

export default router;
