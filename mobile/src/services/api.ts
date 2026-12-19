import { Platform } from 'react-native';
import { getToken } from './storage';

const DEFAULT_BASE_URL =
  Platform.OS === 'android' ? 'http://10.0.2.2:4000/api' : 'http://localhost:4000/api';

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || DEFAULT_BASE_URL;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
    }
    return data as T;
  } finally {
    clearTimeout(timeout);
  }
}

export interface AuthUser {
  id: number;
  email: string;
  role: 'admin' | 'teacher' | 'parent';
  fullName: string;
  phone: string | null;
  profile?: {
    teacherId: number;
    employeeCode: string;
    department: string;
  } | null;
}

export interface ScheduleItem {
  lectureId: number;
  dayOfWeek?: number;
  classId: number;
  className: string;
  section: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  startTime: string;
  endTime: string;
  room: string | null;
  sessionId?: number | null;
}

export interface TeacherDashboardResponse {
  greeting: string;
  teacher: {
    teacherId: number;
    fullName: string;
    email: string;
    employeeCode: string;
    department: string;
  };
  stats: {
    totalAssignedClasses: number;
    todayLecturesCount: number;
    pendingAttendanceCount: number;
  };
  todaySchedule: ScheduleItem[];
  recentlyCompleted: {
    sessionId: number;
    sessionDate: string;
    className: string;
    section: string;
    subjectName: string;
    presentCount: number;
    absentCount: number;
    totalStudents: number;
    submittedAt: string;
  }[];
}

export interface TeacherClassItem {
  assignmentId: number;
  classId: number;
  className: string;
  section: string;
  academicYear: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  studentCount: number;
}

export interface StudentItem {
  id: number;
  rollNumber: string;
  fullName: string;
}

export interface SubmitAttendanceResponse {
  message?: string;
  duplicateSync?: boolean;
  session: {
    id: number;
    sessionDate: string;
    className?: string;
    subjectName?: string;
    totalStudents: number;
    presentCount: number;
    absentCount: number;
  };
  whatsappStatus: {
    queuedCount: number;
    status: string;
  };
}

export interface AttendanceHistoryItem {
  sessionId: number;
  date: string;
  classId?: number;
  className: string;
  section: string;
  subjectName: string;
  subjectCode: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  status: string;
  submittedAt: string;
  notificationsTotal: number;
  notificationsSent: number;
}

export type AttendanceColor = 'green' | 'orange' | 'red';

export interface SessionDetailResponse {
  session: {
    sessionId: number;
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
    attendancePercentage: number;
    color: AttendanceColor;
  };
  students: {
    studentId: number;
    rollNumber: string;
    fullName: string;
    status: 'present' | 'absent';
    overallTotal: number;
    overallPresent: number;
    overallPercentage: number;
    color: AttendanceColor;
    pendingCorrectionStatus: string | null;
  }[];
}

export interface CorrectionRequestItem {
  id: number;
  sessionId: number;
  sessionDate: string;
  studentId: number;
  rollNumber: string;
  studentName: string;
  className: string;
  section: string;
  subjectName: string;
  previousStatus: 'present' | 'absent';
  requestedStatus: 'present' | 'absent';
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string | null;
  createdAt: string;
}

export interface AttendanceReportResponse {
  summary: {
    totalSessions: number;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  };
  byClass: {
    classId: number;
    className: string;
    section: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  }[];
}

export interface DefaultersResponse {
  threshold: number;
  count: number;
  defaulters: {
    studentId: number;
    rollNumber: string;
    fullName: string;
    classId: number;
    className: string;
    section: string;
    totalLectures: number;
    attendedLectures: number;
    missedLectures: number;
    attendancePercentage: number;
    color: AttendanceColor;
  }[];
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
  getMe: () => request<{ user: AuthUser }>('/auth/me'),
  getTeacherDashboard: () => request<TeacherDashboardResponse>('/teacher/dashboard'),
  getTeacherClasses: () => request<{ classes: TeacherClassItem[] }>('/teacher/classes'),
  getTeacherSchedule: (dayOfWeek?: number) =>
    request<{ schedule: ScheduleItem[] }>(
      dayOfWeek !== undefined ? `/teacher/schedule?dayOfWeek=${dayOfWeek}` : '/teacher/schedule'
    ),
  getClassStudents: (classId: number) =>
    request<{ students: StudentItem[] }>(`/teacher/classes/${classId}/students`),
  submitAttendance: (payload: {
    lectureId: number;
    sessionDate: string;
    clientSyncId: string;
    records: { studentId: number; status: 'present' | 'absent' }[];
  }) =>
    request<SubmitAttendanceResponse>('/teacher/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAttendanceHistory: (
    limit = 30,
    offset = 0,
    filters?: { startDate?: string; endDate?: string; classId?: number }
  ) => {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (filters?.startDate) qs.set('startDate', filters.startDate);
    if (filters?.endDate) qs.set('endDate', filters.endDate);
    if (filters?.classId) qs.set('classId', String(filters.classId));
    return request<{ history: AttendanceHistoryItem[] }>(`/teacher/attendance/history?${qs.toString()}`);
  },
  getSessionDetail: (sessionId: number) =>
    request<SessionDetailResponse>(`/teacher/attendance/${sessionId}`),
  getCorrectionRequests: () =>
    request<{ requests: CorrectionRequestItem[] }>('/attendance/corrections'),
  createCorrectionRequest: (payload: {
    sessionId: number;
    studentId: number;
    requestedStatus: 'present' | 'absent';
    reason: string;
  }) =>
    request<{ correctionRequest: { id: number; status: string } }>('/attendance/corrections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAttendanceReports: () => request<AttendanceReportResponse>('/attendance/reports?period=monthly'),
  getDefaulters: () => request<DefaultersResponse>('/attendance/defaulters'),
};
