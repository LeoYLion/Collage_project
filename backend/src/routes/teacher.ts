import { Router } from 'express';
import { z } from 'zod';
import { getDb, type DbClient } from '../db/database';
import { authenticate, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { calculatePercentage, getAttendanceColor, getThresholds } from '../services/attendanceAnalytics';
import { formatAbsentMessage } from '../services/whatsappService';
import { triggerNotificationWorker } from '../services/whatsappWorker';

const router = Router();
router.use(authenticate, requireRole('teacher'));

interface TeacherContext {
  teacherId: number;
  fullName: string;
  email: string;
  employeeCode: string;
  department: string;
}

async function getTeacherContext(db: DbClient, userId: number): Promise<TeacherContext> {
  const teacher = await db.get<TeacherContext>(
    `SELECT t.id AS "teacherId", u.full_name AS "fullName", u.email, t.employee_code AS "employeeCode", t.department
     FROM teachers t
     JOIN users u ON u.id = t.user_id
     WHERE t.user_id = ?`,
    userId
  );
  if (!teacher) {
    throw new AppError(404, 'Teacher profile not found');
  }
  return teacher;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

router.get('/dashboard', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const todayDow = new Date().getDay();
    const todayDate = new Date().toISOString().slice(0, 10);

    const totalAssignedClasses = Number(
      (
        await db.get<{ count: number }>(
          'SELECT COUNT(DISTINCT class_id) AS count FROM teacher_assignments WHERE teacher_id = ?',
          teacher.teacherId
        )
      )?.count ?? 0
    );

    const todaySchedule = await db.all<{
      lectureId: number;
      classId: number;
      className: string;
      section: string;
      subjectId: number;
      subjectCode: string;
      subjectName: string;
      startTime: string;
      endTime: string;
      room: string | null;
      sessionId: number | null;
    }>(
      `SELECT l.id AS "lectureId",
              c.id AS "classId",
              c.name AS "className",
              c.section,
              s.id AS "subjectId",
              s.code AS "subjectCode",
              s.name AS "subjectName",
              l.start_time AS "startTime",
              l.end_time AS "endTime",
              l.room,
              sess.id AS "sessionId"
       FROM lectures l
       JOIN teacher_assignments ta ON ta.id = l.assignment_id
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       LEFT JOIN attendance_sessions sess ON sess.lecture_id = l.id AND sess.session_date = ?
       WHERE ta.teacher_id = ? AND l.day_of_week = ?
       ORDER BY l.start_time ASC`,
      todayDate,
      teacher.teacherId,
      todayDow
    );

    const pendingAttendanceCount = todaySchedule.filter((item) => item.sessionId === null).length;

    const recentlyCompleted = await db.all(
      `SELECT sess.id AS "sessionId",
              sess.session_date AS "sessionDate",
              c.name AS "className",
              c.section,
              s.name AS "subjectName",
              sess.present_count AS "presentCount",
              sess.absent_count AS "absentCount",
              sess.total_students AS "totalStudents",
              sess.submitted_at AS "submittedAt"
       FROM attendance_sessions sess
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects s ON s.id = sess.subject_id
       WHERE sess.teacher_id = ?
       ORDER BY sess.submitted_at DESC
       LIMIT 5`,
      teacher.teacherId
    );

    res.json({
      greeting: getGreeting(),
      teacher,
      stats: {
        totalAssignedClasses,
        todayLecturesCount: todaySchedule.length,
        pendingAttendanceCount,
      },
      todaySchedule,
      recentlyCompleted,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/classes', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);

    const classes = await db.all(
      `SELECT ta.id AS "assignmentId",
              c.id AS "classId",
              c.name AS "className",
              c.section,
              c.academic_year AS "academicYear",
              s.id AS "subjectId",
              s.code AS "subjectCode",
              s.name AS "subjectName",
              (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.is_active = 1) AS "studentCount"
       FROM teacher_assignments ta
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       WHERE ta.teacher_id = ?
       ORDER BY c.name ASC, s.name ASC`,
      teacher.teacherId
    );

    res.json({ classes });
  } catch (err) {
    next(err);
  }
});

router.get('/schedule', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const dayParam = req.query.dayOfWeek;

    if (dayParam !== undefined) {
      const dow = Number(dayParam);
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
        throw new AppError(400, 'dayOfWeek must be an integer between 0 and 6');
      }
      const schedule = await db.all(
        `SELECT l.id AS "lectureId", l.day_of_week AS "dayOfWeek", l.start_time AS "startTime", l.end_time AS "endTime", l.room,
                c.id AS "classId", c.name AS "className", c.section,
                s.id AS "subjectId", s.code AS "subjectCode", s.name AS "subjectName"
         FROM lectures l
         JOIN teacher_assignments ta ON ta.id = l.assignment_id
         JOIN classes c ON c.id = ta.class_id
         JOIN subjects s ON s.id = ta.subject_id
         WHERE ta.teacher_id = ? AND l.day_of_week = ?
         ORDER BY l.start_time ASC`,
        teacher.teacherId,
        dow
      );
      res.json({ schedule });
      return;
    }

    const schedule = await db.all(
      `SELECT l.id AS "lectureId", l.day_of_week AS "dayOfWeek", l.start_time AS "startTime", l.end_time AS "endTime", l.room,
              c.id AS "classId", c.name AS "className", c.section,
              s.id AS "subjectId", s.code AS "subjectCode", s.name AS "subjectName"
       FROM lectures l
       JOIN teacher_assignments ta ON ta.id = l.assignment_id
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       WHERE ta.teacher_id = ?
       ORDER BY l.day_of_week ASC, l.start_time ASC`,
      teacher.teacherId
    );
    res.json({ schedule });
  } catch (err) {
    next(err);
  }
});

router.get('/classes/:classId/students', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const classId = Number(req.params.classId);

    if (!Number.isInteger(classId) || classId <= 0) {
      throw new AppError(400, 'Invalid classId');
    }

    const assigned = await db.get<{ id: number }>(
      'SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? LIMIT 1',
      teacher.teacherId,
      classId
    );
    if (!assigned) {
      throw new AppError(403, 'You are not assigned to this class');
    }

    const students = await db.all(
      `SELECT id, roll_number AS "rollNumber", full_name AS "fullName"
       FROM students
       WHERE class_id = ? AND is_active = 1
       ORDER BY roll_number ASC, full_name ASC`,
      classId
    );

    res.json({ students });
  } catch (err) {
    next(err);
  }
});

const submitAttendanceSchema = z.object({
  lectureId: z.number().int().positive(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'sessionDate must be YYYY-MM-DD').optional(),
  clientSyncId: z.string().trim().min(4).max(100).optional(),
  records: z
    .array(
      z.object({
        studentId: z.number().int().positive(),
        status: z.enum(['present', 'absent']),
      })
    )
    .min(1, 'At least one student attendance record is required'),
});

router.post('/attendance', validateBody(submitAttendanceSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const { lectureId, sessionDate, clientSyncId, records } = req.body as z.infer<typeof submitAttendanceSchema>;
    const targetDate = sessionDate || new Date().toISOString().slice(0, 10);

    if (clientSyncId) {
      const existingBySync = await db.get<{
        id: number;
        total_students: number;
        present_count: number;
        absent_count: number;
        session_date: string;
      }>(
        'SELECT id, total_students, present_count, absent_count, session_date FROM attendance_sessions WHERE client_sync_id = ?',
        clientSyncId
      );
      if (existingBySync) {
        const queuedCount = Number(
          (
            await db.get<{ count: number }>(
              'SELECT COUNT(*) AS count FROM whatsapp_notifications WHERE session_id = ?',
              existingBySync.id
            )
          )?.count ?? 0
        );
        res.status(200).json({
          duplicateSync: true,
          session: {
            id: existingBySync.id,
            sessionDate: existingBySync.session_date,
            totalStudents: existingBySync.total_students,
            presentCount: existingBySync.present_count,
            absentCount: existingBySync.absent_count,
          },
          whatsappStatus: {
            queuedCount,
            status: queuedCount > 0 ? 'queued' : 'none',
          },
        });
        return;
      }
    }

    const lecture = await db.get<{
      lectureId: number;
      classId: number;
      className: string;
      section: string;
      subjectId: number;
      subjectName: string;
      teacherId: number;
    }>(
      `SELECT l.id AS "lectureId", ta.class_id AS "classId", c.name AS "className", c.section,
              ta.subject_id AS "subjectId", s.name AS "subjectName", ta.teacher_id AS "teacherId"
       FROM lectures l
       JOIN teacher_assignments ta ON ta.id = l.assignment_id
       JOIN classes c ON c.id = ta.class_id
       JOIN subjects s ON s.id = ta.subject_id
       WHERE l.id = ?`,
      lectureId
    );

    if (!lecture) {
      throw new AppError(404, 'Lecture not found');
    }
    if (lecture.teacherId !== teacher.teacherId) {
      throw new AppError(403, 'You are not assigned to this lecture');
    }

    const existingSession = await db.get<{ id: number }>(
      'SELECT id FROM attendance_sessions WHERE lecture_id = ? AND session_date = ?',
      lectureId,
      targetDate
    );
    if (existingSession) {
      throw new AppError(409, 'Attendance has already been submitted for this lecture today');
    }

    const uniqueRecords = new Map<number, 'present' | 'absent'>();
    for (const r of records) {
      uniqueRecords.set(r.studentId, r.status);
    }

    const totalStudents = uniqueRecords.size;
    let presentCount = 0;
    let absentCount = 0;
    const absentStudentIds: number[] = [];

    for (const [studentId, status] of uniqueRecords.entries()) {
      if (status === 'present') {
        presentCount++;
      } else {
        absentCount++;
        absentStudentIds.push(studentId);
      }
    }

    const templateName = process.env.WHATSAPP_TEMPLATE_NAME || 'student_absent_notification';

    const result = await db.transaction(async (tx) => {
      const sessionRes = await tx.run(
        `INSERT INTO attendance_sessions
          (lecture_id, teacher_id, class_id, subject_id, session_date, status, total_students, present_count, absent_count, client_sync_id)
         VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?) RETURNING id`,
        lectureId,
        teacher.teacherId,
        lecture.classId,
        lecture.subjectId,
        targetDate,
        totalStudents,
        presentCount,
        absentCount,
        clientSyncId ?? null
      );
      const sessionId = Number(sessionRes.lastInsertRowid);

      for (const [studentId, status] of uniqueRecords.entries()) {
        await tx.run(
          'INSERT INTO attendance_records (session_id, student_id, status) VALUES (?, ?, ?)',
          sessionId,
          studentId,
          status
        );
      }

      let queuedCount = 0;
      if (absentStudentIds.length > 0) {
        const placeholders = absentStudentIds.map(() => '?').join(', ');
        const absentStudents = await tx.all<{
          studentId: number;
          studentName: string;
          parentId: number | null;
          whatsappNumber: string | null;
        }>(
          `SELECT st.id AS "studentId", st.full_name AS "studentName", p.id AS "parentId", p.whatsapp_number AS "whatsappNumber"
           FROM students st
           LEFT JOIN parents p ON p.id = st.parent_id
           WHERE st.id IN (${placeholders})`,
          ...absentStudentIds
        );

        for (const st of absentStudents) {
          if (st.parentId && st.whatsappNumber) {
            const templateParams = {
              student_name: st.studentName,
              class_name: `${lecture.className} ${lecture.section}`,
              subject_name: lecture.subjectName,
              date: targetDate,
              teacher_name: teacher.fullName,
            };
            const payload = JSON.stringify(templateParams);
            const messageText = formatAbsentMessage(templateParams);
            await tx.run(
              `INSERT INTO whatsapp_notifications
                (session_id, student_id, parent_id, recipient_phone, template_name, payload_json, message_text, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'queued')
               ON CONFLICT (session_id, student_id) DO NOTHING`,
              sessionId,
              st.studentId,
              st.parentId,
              st.whatsappNumber,
              templateName,
              payload,
              messageText
            );
            queuedCount++;
          }
        }
      }

      return { sessionId, queuedCount };
    });

    if (result.queuedCount > 0) {
      triggerNotificationWorker();
    }

    res.status(201).json({
      message: 'Attendance successfully saved',
      session: {
        id: result.sessionId,
        sessionDate: targetDate,
        className: `${lecture.className} ${lecture.section}`,
        subjectName: lecture.subjectName,
        totalStudents,
        presentCount,
        absentCount,
      },
      whatsappStatus: {
        queuedCount: result.queuedCount,
        status: result.queuedCount > 0 ? 'queued' : 'none',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/attendance/history', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const limit = Math.min(Number(req.query.limit || 25), 100);
    const offset = Math.max(Number(req.query.offset || 0), 0);
    const startDate =
      typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
        ? req.query.startDate
        : undefined;
    const endDate =
      typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
        ? req.query.endDate
        : undefined;
    const classId = req.query.classId !== undefined ? Number(req.query.classId) : undefined;

    const clauses: string[] = ['sess.teacher_id = ?'];
    const params: (string | number)[] = [teacher.teacherId];

    if (startDate) {
      clauses.push('sess.session_date >= ?');
      params.push(startDate);
    }
    if (endDate) {
      clauses.push('sess.session_date <= ?');
      params.push(endDate);
    }
    if (classId !== undefined && Number.isInteger(classId) && classId > 0) {
      clauses.push('sess.class_id = ?');
      params.push(classId);
    }

    const history = await db.all(
      `SELECT sess.id AS "sessionId",
              sess.session_date AS date,
              c.id AS "classId",
              c.name AS "className",
              c.section,
              s.name AS "subjectName",
              s.code AS "subjectCode",
              sess.total_students AS "totalStudents",
              sess.present_count AS "presentCount",
              sess.absent_count AS "absentCount",
              sess.status,
              sess.submitted_at AS "submittedAt",
              (SELECT COUNT(*) FROM whatsapp_notifications wn WHERE wn.session_id = sess.id) AS "notificationsTotal",
              (SELECT COUNT(*) FROM whatsapp_notifications wn WHERE wn.session_id = sess.id AND wn.status IN ('sent', 'delivered', 'read')) AS "notificationsSent"
       FROM attendance_sessions sess
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects s ON s.id = sess.subject_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY sess.session_date DESC, sess.submitted_at DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    res.json({ history });
  } catch (err) {
    next(err);
  }
});

router.get('/attendance/:sessionId', async (req, res, next) => {
  try {
    const db = getDb();
    const teacher = await getTeacherContext(db, req.user!.sub);
    const sessionId = Number(req.params.sessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      throw new AppError(400, 'Invalid sessionId');
    }

    const session = await db.get<{
      sessionId: number;
      teacherId: number;
      date: string;
      classId: number;
      className: string;
      section: string;
      subjectName: string;
      subjectCode: string;
      totalStudents: number;
      presentCount: number;
      absentCount: number;
      status: string;
    }>(
      `SELECT sess.id AS "sessionId", sess.teacher_id AS "teacherId", sess.session_date AS date,
              c.id AS "classId", c.name AS "className", c.section,
              s.name AS "subjectName", s.code AS "subjectCode",
              sess.total_students AS "totalStudents", sess.present_count AS "presentCount",
              sess.absent_count AS "absentCount", sess.status
       FROM attendance_sessions sess
       JOIN classes c ON c.id = sess.class_id
       JOIN subjects s ON s.id = sess.subject_id
       WHERE sess.id = ?`,
      sessionId
    );

    if (!session) {
      throw new AppError(404, 'Attendance session not found');
    }
    if (session.teacherId !== teacher.teacherId) {
      throw new AppError(403, 'You can only view your own attendance sessions');
    }

    const thresholds = await getThresholds(db);
    const sessionPct = calculatePercentage(session.presentCount, session.totalStudents);

    const studentsRaw = await db.all<{
      studentId: number;
      rollNumber: string;
      fullName: string;
      status: 'present' | 'absent';
      overallTotal: number;
      overallPresent: number;
      pendingCorrectionStatus: string | null;
    }>(
      `SELECT st.id AS "studentId",
              st.roll_number AS "rollNumber",
              st.full_name AS "fullName",
              ar.status,
              (SELECT COUNT(*) FROM attendance_records ar2 WHERE ar2.student_id = st.id) AS "overallTotal",
              (SELECT COALESCE(SUM(CASE WHEN ar2.status = 'present' THEN 1 ELSE 0 END), 0)
               FROM attendance_records ar2 WHERE ar2.student_id = st.id) AS "overallPresent",
              (SELECT cr.status FROM attendance_correction_requests cr
               WHERE cr.session_id = ar.session_id AND cr.student_id = st.id AND cr.status = 'pending'
               LIMIT 1) AS "pendingCorrectionStatus"
       FROM attendance_records ar
       JOIN students st ON st.id = ar.student_id
       WHERE ar.session_id = ?
       ORDER BY st.roll_number ASC, st.full_name ASC`,
      sessionId
    );

    const students = studentsRaw.map((row) => {
      const overallTotal = Number(row.overallTotal);
      const overallPresent = Number(row.overallPresent);
      const pct = calculatePercentage(overallPresent, overallTotal);
      return {
        ...row,
        overallTotal,
        overallPresent,
        overallPercentage: pct,
        color: getAttendanceColor(pct, thresholds),
      };
    });

    res.json({
      session: {
        ...session,
        attendancePercentage: sessionPct,
        color: getAttendanceColor(sessionPct, thresholds),
      },
      thresholds,
      students,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
