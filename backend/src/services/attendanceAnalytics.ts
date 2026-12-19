import type { DbClient, DbParam } from '../db/database';

export type AttendanceColor = 'green' | 'orange' | 'red';

export interface AttendanceThresholds {
  greenMin: number;
  orangeMin: number;
}

export interface ReportFilters {
  period?: 'daily' | 'weekly' | 'monthly' | 'custom';
  startDate?: string;
  endDate?: string;
  classId?: number;
  subjectId?: number;
  studentId?: number;
  teacherId?: number;
}

export async function getThresholds(db: DbClient): Promise<AttendanceThresholds> {
  const greenRow = await db.get<{ value: string }>(
    "SELECT value FROM system_settings WHERE key = 'attendance_threshold_percent'"
  );
  const orangeRow = await db.get<{ value: string }>(
    "SELECT value FROM system_settings WHERE key = 'orange_threshold_percent'"
  );
  const greenMin = greenRow ? Number(greenRow.value) : 75;
  const orangeMin = orangeRow ? Number(orangeRow.value) : 65;
  return {
    greenMin: Number.isFinite(greenMin) ? greenMin : 75,
    orangeMin: Number.isFinite(orangeMin) ? orangeMin : 65,
  };
}

export function getAttendanceColor(
  percentage: number,
  thresholds: AttendanceThresholds
): AttendanceColor {
  if (percentage >= thresholds.greenMin) return 'green';
  if (percentage >= thresholds.orangeMin) return 'orange';
  return 'red';
}

export function calculatePercentage(presentCount: number, totalLectures: number): number {
  if (totalLectures <= 0) return 0;
  return Math.round((presentCount / totalLectures) * 1000) / 10;
}

function buildWhereClause(filters: ReportFilters): { whereSql: string; params: DbParam[] } {
  const clauses: string[] = ['1=1'];
  const params: DbParam[] = [];

  if (filters.teacherId !== undefined) {
    clauses.push('sess.teacher_id = ?');
    params.push(filters.teacherId);
  }
  if (filters.classId !== undefined) {
    clauses.push('sess.class_id = ?');
    params.push(filters.classId);
  }
  if (filters.subjectId !== undefined) {
    clauses.push('sess.subject_id = ?');
    params.push(filters.subjectId);
  }
  if (filters.studentId !== undefined) {
    clauses.push('ar.student_id = ?');
    params.push(filters.studentId);
  }
  if (filters.startDate) {
    clauses.push('sess.session_date >= ?');
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    clauses.push('sess.session_date <= ?');
    params.push(filters.endDate);
  }

  return { whereSql: clauses.join(' AND '), params };
}

export async function getAttendanceReports(db: DbClient, filters: ReportFilters) {
  const thresholds = await getThresholds(db);
  const { whereSql, params } = buildWhereClause(filters);

  const overallRow = await db.get<{
    totalSessions: number;
    totalRecords: number;
    presentCount: number;
    absentCount: number;
  }>(
    `SELECT COUNT(DISTINCT sess.id) AS "totalSessions",
            COUNT(ar.id) AS "totalRecords",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     WHERE ${whereSql}`,
    ...params
  );

  const totalRecords = Number(overallRow?.totalRecords ?? 0);
  const presentCount = Number(overallRow?.presentCount ?? 0);
  const absentCount = Number(overallRow?.absentCount ?? 0);

  const weeklyExpr =
    db.dialect === 'postgres'
      ? `to_char(sess.session_date::date, 'IYYY-"W"IW')`
      : `strftime('%Y-W%W', sess.session_date)`;

  const periodExpr =
    filters.period === 'monthly'
      ? 'substr(sess.session_date, 1, 7)'
      : filters.period === 'weekly'
        ? weeklyExpr
        : 'sess.session_date';

  const byPeriodRaw = await db.all<{
    period: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
  }>(
    `SELECT ${periodExpr} AS period,
            COUNT(ar.id) AS "totalLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     WHERE ${whereSql}
     GROUP BY ${periodExpr}
     ORDER BY period DESC`,
    ...params
  );
  const byPeriod = byPeriodRaw.map((r) => {
    const totalLectures = Number(r.totalLectures);
    const present = Number(r.presentCount);
    const absent = Number(r.absentCount);
    const pct = calculatePercentage(present, totalLectures);
    return {
      period: r.period,
      totalLectures,
      presentCount: present,
      absentCount: absent,
      attendancePercentage: pct,
      color: getAttendanceColor(pct, thresholds),
    };
  });

  const byClassRaw = await db.all<{
    classId: number;
    className: string;
    section: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
  }>(
    `SELECT c.id AS "classId",
            c.name AS "className",
            c.section,
            COUNT(ar.id) AS "totalLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     JOIN classes c ON c.id = sess.class_id
     WHERE ${whereSql}
     GROUP BY c.id, c.name, c.section
     ORDER BY c.name ASC`,
    ...params
  );
  const byClass = byClassRaw.map((r) => {
    const totalLectures = Number(r.totalLectures);
    const present = Number(r.presentCount);
    const absent = Number(r.absentCount);
    const pct = calculatePercentage(present, totalLectures);
    return {
      ...r,
      totalLectures,
      presentCount: present,
      absentCount: absent,
      attendancePercentage: pct,
      color: getAttendanceColor(pct, thresholds),
    };
  });

  const bySubjectRaw = await db.all<{
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
  }>(
    `SELECT sub.id AS "subjectId",
            sub.code AS "subjectCode",
            sub.name AS "subjectName",
            COUNT(ar.id) AS "totalLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     JOIN subjects sub ON sub.id = sess.subject_id
     WHERE ${whereSql}
     GROUP BY sub.id, sub.code, sub.name
     ORDER BY sub.name ASC`,
    ...params
  );
  const bySubject = bySubjectRaw.map((r) => {
    const totalLectures = Number(r.totalLectures);
    const present = Number(r.presentCount);
    const absent = Number(r.absentCount);
    const pct = calculatePercentage(present, totalLectures);
    return {
      ...r,
      totalLectures,
      presentCount: present,
      absentCount: absent,
      attendancePercentage: pct,
      color: getAttendanceColor(pct, thresholds),
    };
  });

  const byStudentRaw = await db.all<{
    studentId: number;
    rollNumber: string;
    fullName: string;
    className: string;
    section: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
  }>(
    `SELECT st.id AS "studentId",
            st.roll_number AS "rollNumber",
            st.full_name AS "fullName",
            c.name AS "className",
            c.section,
            COUNT(ar.id) AS "totalLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "presentCount",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "absentCount"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     JOIN students st ON st.id = ar.student_id
     JOIN classes c ON c.id = st.class_id
     WHERE ${whereSql}
     GROUP BY st.id, st.roll_number, st.full_name, c.name, c.section
     ORDER BY st.roll_number ASC`,
    ...params
  );
  const byStudent = byStudentRaw.map((r) => {
    const totalLectures = Number(r.totalLectures);
    const present = Number(r.presentCount);
    const absent = Number(r.absentCount);
    const pct = calculatePercentage(present, totalLectures);
    return {
      ...r,
      totalLectures,
      presentCount: present,
      absentCount: absent,
      attendancePercentage: pct,
      color: getAttendanceColor(pct, thresholds),
    };
  });

  const overallPercentage = calculatePercentage(presentCount, totalRecords);

  return {
    thresholds,
    summary: {
      totalSessions: Number(overallRow?.totalSessions ?? 0),
      totalLectures: totalRecords,
      presentCount,
      absentCount,
      attendancePercentage: overallPercentage,
      color: getAttendanceColor(overallPercentage, thresholds),
    },
    byPeriod,
    byClass,
    bySubject,
    byStudent,
  };
}

export async function getLowAttendanceDefaulters(
  db: DbClient,
  filters: ReportFilters & { threshold?: number }
) {
  const thresholds = await getThresholds(db);
  const cutoff = filters.threshold ?? thresholds.greenMin;
  const { whereSql, params } = buildWhereClause(filters);

  const rows = await db.all<{
    studentId: number;
    rollNumber: string;
    fullName: string;
    classId: number;
    className: string;
    section: string;
    totalLectures: number;
    attendedLectures: number;
    missedLectures: number;
    parentId: number | null;
    parentName: string | null;
    whatsappNumber: string | null;
  }>(
    `SELECT st.id AS "studentId",
            st.roll_number AS "rollNumber",
            st.full_name AS "fullName",
            c.id AS "classId",
            c.name AS "className",
            c.section,
            COUNT(ar.id) AS "totalLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END), 0) AS "attendedLectures",
            COALESCE(SUM(CASE WHEN ar.status = 'absent' THEN 1 ELSE 0 END), 0) AS "missedLectures",
            p.id AS "parentId",
            pu.full_name AS "parentName",
            p.whatsapp_number AS "whatsappNumber"
     FROM attendance_sessions sess
     JOIN attendance_records ar ON ar.session_id = sess.id
     JOIN students st ON st.id = ar.student_id
     JOIN classes c ON c.id = st.class_id
     LEFT JOIN parents p ON p.id = st.parent_id
     LEFT JOIN users pu ON pu.id = p.user_id
     WHERE ${whereSql} AND st.is_active = 1
     GROUP BY st.id, st.roll_number, st.full_name, c.id, c.name, c.section, p.id, pu.full_name, p.whatsapp_number
     HAVING COUNT(ar.id) > 0
     ORDER BY (100.0 * SUM(CASE WHEN ar.status = 'present' THEN 1 ELSE 0 END) / COUNT(ar.id)) ASC, st.roll_number ASC`,
    ...params
  );

  const defaulters = rows
    .map((r) => {
      const totalLectures = Number(r.totalLectures);
      const attendedLectures = Number(r.attendedLectures);
      const missedLectures = Number(r.missedLectures);
      const pct = calculatePercentage(attendedLectures, totalLectures);
      return {
        ...r,
        totalLectures,
        attendedLectures,
        missedLectures,
        attendancePercentage: pct,
        color: getAttendanceColor(pct, thresholds),
      };
    })
    .filter((r) => r.attendancePercentage < cutoff);

  return {
    threshold: cutoff,
    thresholds,
    count: defaulters.length,
    defaulters,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}
