import { Router } from 'express';
import { z } from 'zod';
import { getDb, type DbClient } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import {
  calculatePercentage,
  getAttendanceColor,
  getAttendanceReports,
  getLowAttendanceDefaulters,
  getThresholds,
  toCsv,
  type ReportFilters,
} from '../services/attendanceAnalytics';

const router = Router();
router.use(authenticate);

async function getTeacherIdForUser(db: DbClient, userId: number): Promise<number> {
  const row = await db.get<{ id: number }>('SELECT id FROM teachers WHERE user_id = ?', userId);
  if (!row) {
    throw new AppError(404, 'Teacher profile not found');
  }
  return row.id;
}

async function parseReportFilters(
  db: DbClient,
  query: Record<string, unknown>,
  userRole: string,
  userId: number
): Promise<ReportFilters> {
  const periodRaw = typeof query.period === 'string' ? query.period : undefined;
  const period =
    periodRaw === 'daily' || periodRaw === 'weekly' || periodRaw === 'monthly' || periodRaw === 'custom'
      ? periodRaw
      : 'daily';

  const startDate =
    typeof query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.startDate)
      ? query.startDate
      : undefined;
  const endDate =
    typeof query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.endDate)
      ? query.endDate
      : undefined;

  const classId = query.classId !== undefined ? Number(query.classId) : undefined;
  const subjectId = query.subjectId !== undefined ? Number(query.subjectId) : undefined;
  const studentId = query.studentId !== undefined ? Number(query.studentId) : undefined;

  if (classId !== undefined && (!Number.isInteger(classId) || classId <= 0)) {
    throw new AppError(400, 'Invalid classId');
  }
  if (subjectId !== undefined && (!Number.isInteger(subjectId) || subjectId <= 0)) {
    throw new AppError(400, 'Invalid subjectId');
  }
  if (studentId !== undefined && (!Number.isInteger(studentId) || studentId <= 0)) {
    throw new AppError(400, 'Invalid studentId');
  }

  const teacherId = userRole === 'teacher' ? await getTeacherIdForUser(db, userId) : undefined;

  return { period, startDate, endDate, classId, subjectId, studentId, teacherId };
}

router.get('/reports', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const filters = await parseReportFilters(db, req.query as Record<string, unknown>, req.user!.role, req.user!.sub);
    const report = await getAttendanceReports(db, filters);
    res.json(report);
  } catch (err) {
    next(err);
  }
});

router.get('/students/:studentId/percentage', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const studentId = Number(req.params.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      throw new AppError(400, 'Invalid studentId');
    }

    const student = await db.get<{
      id: number;
      rollNumber: string;
      fullName: string;
      classId: number;
      className: string;
      section: string;
    }>(
      `SELECT st.id, st.roll_number AS "rollNumber", st.full_name AS "fullName",
              c.id AS "classId", c.name AS "className", c.section
       FROM students st
       JOIN classes c ON c.id = st.class_id
       WHERE st.id = ? AND st.is_active = 1`,
      studentId
    );
    if (!student) {
      throw new AppError(404, 'Student not found');
    }

    let teacherId: number | undefined;
    if (req.user!.role === 'teacher') {
      teacherId = await getTeacherIdForUser(db, req.user!.sub);
      const assigned = await db.get<{ id: number }>(
        'SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? LIMIT 1',
        teacherId,
        student.classId
      );
      if (!assigned) {
        throw new AppError(403, 'You are not assigned to this student’s class');
      }
    }

    const thresholds = await getThresholds(db);
    const whereTeacher = teacherId !== undefined ? 'AND sess.teacher_id = ?' : '';
    const extraParams = teacherId !== undefined ? [teacherId] : [];

    const overall = await db.get<{ totalLectures: number; presentCount: number; absentCount: number }>(
      `SELECT COUNT(ar.id) AS "totalLectures",
              COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
              COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       WHERE ar.student_id = ? ${whereTeacher}`,
      studentId,
      ...extraParams
    );

    const totalLectures = Number(overall?.totalLectures ?? 0);
    const presentCount = Number(overall?.presentCount ?? 0);
    const absentCount = Number(overall?.absentCount ?? 0);
    const percentage = calculatePercentage(presentCount, totalLectures);

    const bySubjectRaw = await db.all<{
      subjectId: number;
      subjectCode: string;
      subjectName: string;
      totalLectures: number;
      presentCount: number;
      absentCount: number;
    }>(
      `SELECT sub.id AS "subjectId", sub.code AS "subjectCode", sub.name AS "subjectName",
              COUNT(ar.id) AS "totalLectures",
              COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
              COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
       FROM attendance_records ar
       JOIN attendance_sessions sess ON sess.id = ar.session_id
       JOIN subjects sub ON sub.id = sess.subject_id
       WHERE ar.student_id = ? ${whereTeacher}
       GROUP BY sub.id, sub.code, sub.name
       ORDER BY sub.name ASC`,
      studentId,
      ...extraParams
    );

    const bySubject = bySubjectRaw.map((s) => {
      const tot = Number(s.totalLectures);
      const pres = Number(s.presentCount);
      const abs = Number(s.absentCount);
      const pct = calculatePercentage(pres, tot);
      return {
        ...s,
        totalLectures: tot,
        presentCount: pres,
        absentCount: abs,
        attendancePercentage: pct,
        color: getAttendanceColor(pct, thresholds),
      };
    });

    res.json({
      student,
      thresholds,
      overall: {
        totalLectures,
        presentCount,
        absentCount,
        attendancePercentage: percentage,
        color: getAttendanceColor(percentage, thresholds),
      },
      bySubject,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/defaulters', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const filters = await parseReportFilters(db, req.query as Record<string, unknown>, req.user!.role, req.user!.sub);
    const thresholdParam = req.query.threshold !== undefined ? Number(req.query.threshold) : undefined;
    if (thresholdParam !== undefined && (!Number.isFinite(thresholdParam) || thresholdParam < 0 || thresholdParam > 100)) {
      throw new AppError(400, 'threshold must be between 0 and 100');
    }

    const result = await getLowAttendanceDefaulters(db, { ...filters, threshold: thresholdParam });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/export', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const type = typeof req.query.type === 'string' ? req.query.type : 'student';
    if (!['student', 'class', 'subject', 'monthly', 'low_attendance'].includes(type)) {
      throw new AppError(400, 'type must be one of: student, class, subject, monthly, low_attendance');
    }

    const filters = await parseReportFilters(db, req.query as Record<string, unknown>, req.user!.role, req.user!.sub);
    let csv = '';

    if (type === 'low_attendance') {
      const data = await getLowAttendanceDefaulters(db, filters);
      csv = toCsv(
        ['Roll Number', 'Student Name', 'Class', 'Section', 'Total Lectures', 'Attended', 'Missed', 'Percentage (%)', 'Status', 'Parent WhatsApp'],
        data.defaulters.map((d) => [
          d.rollNumber,
          d.fullName,
          d.className,
          d.section,
          d.totalLectures,
          d.attendedLectures,
          d.missedLectures,
          d.attendancePercentage,
          d.color.toUpperCase(),
          d.whatsappNumber || '',
        ])
      );
    } else if (type === 'monthly') {
      const data = await getAttendanceReports(db, { ...filters, period: 'monthly' });
      csv = toCsv(
        ['Month', 'Total Lectures', 'Present', 'Absent', 'Attendance Percentage (%)'],
        data.byPeriod.map((p) => [p.period, p.totalLectures, p.presentCount, p.absentCount, p.attendancePercentage])
      );
    } else if (type === 'class') {
      const data = await getAttendanceReports(db, filters);
      csv = toCsv(
        ['Class', 'Section', 'Total Lectures', 'Present', 'Absent', 'Attendance Percentage (%)'],
        data.byClass.map((c) => [c.className, c.section, c.totalLectures, c.presentCount, c.absentCount, c.attendancePercentage])
      );
    } else if (type === 'subject') {
      const data = await getAttendanceReports(db, filters);
      csv = toCsv(
        ['Subject Code', 'Subject Name', 'Total Lectures', 'Present', 'Absent', 'Attendance Percentage (%)'],
        data.bySubject.map((s) => [s.subjectCode, s.subjectName, s.totalLectures, s.presentCount, s.absentCount, s.attendancePercentage])
      );
    } else {
      const data = await getAttendanceReports(db, filters);
      csv = toCsv(
        ['Roll Number', 'Student Name', 'Class', 'Section', 'Total Lectures', 'Present', 'Absent', 'Attendance Percentage (%)', 'Status'],
        data.byStudent.map((s) => [
          s.rollNumber,
          s.fullName,
          s.className,
          s.section,
          s.totalLectures,
          s.presentCount,
          s.absentCount,
          s.attendancePercentage,
          s.color.toUpperCase(),
        ])
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="smartattend-${type}-report.csv"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
});

router.get('/settings', requireRole('admin', 'teacher'), async (_req, res, next) => {
  try {
    const db = getDb();
    res.json({ thresholds: await getThresholds(db) });
  } catch (err) {
    next(err);
  }
});

const updateSettingsSchema = z
  .object({
    greenMin: z.number().min(1).max(100),
    orangeMin: z.number().min(0).max(99),
  })
  .refine((d) => d.orangeMin < d.greenMin, {
    message: 'orangeMin must be less than greenMin',
  });

router.put('/settings', requireRole('admin'), validateBody(updateSettingsSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const { greenMin, orangeMin } = req.body as z.infer<typeof updateSettingsSchema>;
    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
         VALUES ('attendance_threshold_percent', ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by_user_id = excluded.updated_by_user_id, updated_at = CURRENT_TIMESTAMP`,
        String(greenMin),
        req.user!.sub
      );
      await tx.run(
        `INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
         VALUES ('orange_threshold_percent', ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by_user_id = excluded.updated_by_user_id, updated_at = CURRENT_TIMESTAMP`,
        String(orangeMin),
        req.user!.sub
      );
    });
    res.json({ thresholds: await getThresholds(db) });
  } catch (err) {
    next(err);
  }
});

const createCorrectionSchema = z.object({
  sessionId: z.number().int().positive(),
  studentId: z.number().int().positive(),
  requestedStatus: z.enum(['present', 'absent']),
  reason: z.string().trim().min(3, 'Correction reason must be at least 3 characters').max(500),
});

router.post('/corrections', requireRole('teacher'), validateBody(createCorrectionSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const teacherId = await getTeacherIdForUser(db, req.user!.sub);
    const { sessionId, studentId, requestedStatus, reason } = req.body as z.infer<
      typeof createCorrectionSchema
    >;

    const session = await db.get<{ id: number; teacher_id: number }>(
      'SELECT id, teacher_id FROM attendance_sessions WHERE id = ?',
      sessionId
    );
    if (!session) {
      throw new AppError(404, 'Attendance session not found');
    }
    if (session.teacher_id !== teacherId) {
      throw new AppError(403, 'You can only request corrections for your own attendance sessions');
    }

    const record = await db.get<{ id: number; status: 'present' | 'absent' }>(
      'SELECT id, status FROM attendance_records WHERE session_id = ? AND student_id = ?',
      sessionId,
      studentId
    );
    if (!record) {
      throw new AppError(404, 'Student attendance record not found in this session');
    }
    if (record.status === requestedStatus) {
      throw new AppError(400, `Student is already marked ${requestedStatus}`);
    }

    const existingPending = await db.get<{ id: number }>(
      "SELECT id FROM attendance_correction_requests WHERE session_id = ? AND student_id = ? AND status = 'pending'",
      sessionId,
      studentId
    );
    if (existingPending) {
      throw new AppError(409, 'A pending correction request already exists for this student in this session');
    }

    const insertRes = await db.run(
      `INSERT INTO attendance_correction_requests
        (session_id, student_id, teacher_id, requested_by_user_id, previous_status, requested_status, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending') RETURNING id`,
      sessionId,
      studentId,
      teacherId,
      req.user!.sub,
      record.status,
      requestedStatus,
      reason
    );

    res.status(201).json({
      correctionRequest: {
        id: Number(insertRes.lastInsertRowid),
        sessionId,
        studentId,
        previousStatus: record.status,
        requestedStatus,
        reason,
        status: 'pending',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/corrections', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (statusFilter && !['pending', 'approved', 'rejected'].includes(statusFilter)) {
      throw new AppError(400, 'status must be pending, approved, or rejected');
    }

    const clauses: string[] = ['1=1'];
    const params: (string | number)[] = [];

    if (req.user!.role === 'teacher') {
      const teacherId = await getTeacherIdForUser(db, req.user!.sub);
      clauses.push('cr.teacher_id = ?');
      params.push(teacherId);
    }
    if (statusFilter) {
      clauses.push('cr.status = ?');
      params.push(statusFilter);
    }

    const requests = await db.all(
      `SELECT cr.id,
              cr.session_id AS "sessionId",
              sess.session_date AS "sessionDate",
              cr.student_id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "studentName",
              c.name AS "className",
              c.section,
              sub.name AS "subjectName",
              tu.full_name AS "teacherName",
              cr.previous_status AS "previousStatus",
              cr.requested_status AS "requestedStatus",
              cr.reason,
              cr.status,
              cr.review_note AS "reviewNote",
              cr.created_at AS "createdAt",
              cr.reviewed_at AS "reviewedAt"
       FROM attendance_correction_requests cr
       JOIN attendance_sessions sess ON sess.id = cr.session_id
       JOIN students st ON st.id = cr.student_id
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects sub ON sub.id = sess.subject_id
       JOIN teachers t ON t.id = cr.teacher_id
       JOIN users tu ON tu.id = t.user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY cr.created_at DESC`,
      ...params
    );

    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

const reviewSchema = z.object({
  reviewNote: z.string().trim().max(500).optional(),
});

router.patch('/corrections/:id/approve', requireRole('admin'), validateBody(reviewSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      throw new AppError(400, 'Invalid correction request ID');
    }

    const { reviewNote } = req.body as z.infer<typeof reviewSchema>;

    const updated = await db.transaction(async (tx) => {
      const cr = await tx.get<{
        id: number;
        session_id: number;
        student_id: number;
        teacher_id: number;
        requested_by_user_id: number;
        previous_status: 'present' | 'absent';
        requested_status: 'present' | 'absent';
        reason: string;
        status: string;
      }>('SELECT * FROM attendance_correction_requests WHERE id = ?', requestId);

      if (!cr) {
        throw new AppError(404, 'Correction request not found');
      }
      if (cr.status !== 'pending') {
        throw new AppError(409, `Correction request is already ${cr.status}`);
      }
      if (cr.requested_by_user_id === req.user!.sub) {
        throw new AppError(403, 'You cannot approve your own correction request');
      }

      const currentRecord = await tx.get<{ status: 'present' | 'absent' }>(
        'SELECT status FROM attendance_records WHERE session_id = ? AND student_id = ?',
        cr.session_id,
        cr.student_id
      );
      if (!currentRecord) {
        throw new AppError(404, 'Attendance record no longer exists');
      }

      await tx.run(
        `UPDATE attendance_correction_requests
         SET status = 'approved', reviewed_by_user_id = ?, review_note = ?, reviewed_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        req.user!.sub,
        reviewNote ?? null,
        requestId
      );

      await tx.run(
        `UPDATE attendance_records SET status = ?, marked_at = CURRENT_TIMESTAMP
         WHERE session_id = ? AND student_id = ?`,
        cr.requested_status,
        cr.session_id,
        cr.student_id
      );

      const counts = await tx.get<{ total: number; present: number; absent: number }>(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present,
                COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent
         FROM attendance_records
         WHERE session_id = ?`,
        cr.session_id
      );

      await tx.run(
        `UPDATE attendance_sessions
         SET status = 'edited', total_students = ?, present_count = ?, absent_count = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        Number(counts?.total ?? 0),
        Number(counts?.present ?? 0),
        Number(counts?.absent ?? 0),
        cr.session_id
      );

      await tx.run(
        `INSERT INTO attendance_audit_logs
          (session_id, student_id, teacher_id, edited_by_user_id, previous_status, new_status, action, reason)
         VALUES (?, ?, ?, ?, ?, ?, 'correction_approved', ?)`,
        cr.session_id,
        cr.student_id,
        cr.teacher_id,
        req.user!.sub,
        currentRecord.status,
        cr.requested_status,
        cr.reason
      );

      return {
        id: requestId,
        status: 'approved',
        sessionId: cr.session_id,
        studentId: cr.student_id,
        previousStatus: currentRecord.status,
        newStatus: cr.requested_status,
      };
    });

    res.json({ message: 'Correction approved and audit log recorded', correction: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/corrections/:id/reject', requireRole('admin'), validateBody(reviewSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      throw new AppError(400, 'Invalid correction request ID');
    }
    const { reviewNote } = req.body as z.infer<typeof reviewSchema>;

    const cr = await db.get<{ id: number; status: string }>(
      'SELECT id, status FROM attendance_correction_requests WHERE id = ?',
      requestId
    );
    if (!cr) {
      throw new AppError(404, 'Correction request not found');
    }
    if (cr.status !== 'pending') {
      throw new AppError(409, `Correction request is already ${cr.status}`);
    }

    await db.run(
      `UPDATE attendance_correction_requests
       SET status = 'rejected', reviewed_by_user_id = ?, review_note = ?, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      req.user!.sub,
      reviewNote ?? null,
      requestId
    );

    res.json({ message: 'Correction request rejected', correction: { id: requestId, status: 'rejected' } });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', requireRole('admin', 'teacher'), async (req, res, next) => {
  try {
    const db = getDb();
    const clauses: string[] = ['1=1'];
    const params: (string | number)[] = [];

    if (req.user!.role === 'teacher') {
      const teacherId = await getTeacherIdForUser(db, req.user!.sub);
      clauses.push('sess.teacher_id = ?');
      params.push(teacherId);
    }

    if (req.query.sessionId !== undefined) {
      const sessionId = Number(req.query.sessionId);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        throw new AppError(400, 'Invalid sessionId');
      }
      clauses.push('al.session_id = ?');
      params.push(sessionId);
    }
    if (req.query.studentId !== undefined) {
      const studentId = Number(req.query.studentId);
      if (!Number.isInteger(studentId) || studentId <= 0) {
        throw new AppError(400, 'Invalid studentId');
      }
      clauses.push('al.student_id = ?');
      params.push(studentId);
    }

    const limit = Math.min(Number(req.query.limit || 50), 200);
    const offset = Math.max(Number(req.query.offset || 0), 0);

    const logs = await db.all(
      `SELECT al.id,
              al.session_id AS "sessionId",
              sess.session_date AS "sessionDate",
              al.student_id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "studentName",
              COALESCE(al.teacher_id, sess.teacher_id) AS "teacherId",
              al.edited_by_user_id AS "editedByUserId",
              eu.full_name AS "editedByName",
              al.previous_status AS "previousStatus",
              al.new_status AS "newStatus",
              al.action,
              al.reason,
              al.edited_at AS "editedAt"
       FROM attendance_audit_logs al
       JOIN attendance_sessions sess ON sess.id = al.session_id
       JOIN students st ON st.id = al.student_id
       JOIN users eu ON eu.id = al.edited_by_user_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY al.edited_at DESC, al.id DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
