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
  getAttendanceHistory: (limit = 30, offset = 0) =>
    request<{ history: AttendanceHistoryItem[] }>(
      `/teacher/attendance/history?limit=${limit}&offset=${offset}`
    ),
};
