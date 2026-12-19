import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const TOKEN_KEY = 'smartattend_admin_token';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 12000,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    const message = err.response?.data?.error || err.message || 'Request failed';
    return Promise.reject(new Error(message));
  }
);

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export type AttendanceColor = 'green' | 'orange' | 'red';

export interface AdminUser {
  id: number;
  email: string;
  role: 'admin' | 'teacher' | 'parent';
  fullName: string;
  phone: string | null;
}

export interface AdminDashboardResponse {
  summary: {
    teachers: number;
    students: number;
    parents: number;
    classes: number;
    subjects: number;
    todaySessions: number;
    todayAttendancePercentage: number;
    todayAbsentCount: number;
    pendingSubmissionsCount: number;
    defaultersCount: number;
    pendingCorrectionsCount: number;
  };
  recentActivity: {
    sessionId: number;
    sessionDate: string;
    className: string;
    section: string;
    subjectName: string;
    teacherName: string;
    totalStudents: number;
    presentCount: number;
    absentCount: number;
    status: string;
  }[];
}

export interface StudentRow {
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
  attendancePercentage: number;
  color: AttendanceColor;
}

export interface TeacherRow {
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
  assignments: {
    classId: number;
    className: string;
    section: string;
    subjectId: number;
    subjectCode: string;
    subjectName: string;
  }[];
}

export interface ClassRow {
  id: number;
  name: string;
  section: string;
  academicYear: string;
  studentCount: number;
  attendancePercentage: number;
  color: AttendanceColor;
}

export interface SubjectRow {
  id: number;
  code: string;
  name: string;
}

export interface AttendanceReportResponse {
  thresholds: { greenMin: number; orangeMin: number };
  summary: {
    totalSessions: number;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  };
  byPeriod: {
    period: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  }[];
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
  bySubject: {
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  }[];
  byStudent: {
    studentId: number;
    rollNumber: string;
    fullName: string;
    className: string;
    section: string;
    totalLectures: number;
    presentCount: number;
    absentCount: number;
    attendancePercentage: number;
    color: AttendanceColor;
  }[];
}

export interface DefaulterRow {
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
  parentName: string | null;
  whatsappNumber: string | null;
}

export interface NotificationStatsResponse {
  stats: {
    total: number;
    queued: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    mockCount: number;
  };
  configStatus: {
    configured: boolean;
    mode: 'live' | 'mock' | 'unconfigured';
    missingVars: string[];
    apiVersion: string;
    templateName: string;
  };
}

export interface NotificationRow {
  id: number;
  sessionId: number;
  sessionDate: string;
  rollNumber: string;
  studentName: string;
  className: string;
  section: string;
  subjectName: string;
  parentName: string;
  recipientPhone: string;
  templateName: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  providerMessageId: string | null;
  errorMessage: string | null;
  retryCount: number;
  isMock: number;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  messageText?: string | null;
}

export interface CorrectionRequestRow {
  id: number;
  sessionId: number;
  sessionDate: string;
  studentId: number;
  rollNumber: string;
  studentName: string;
  className: string;
  section: string;
  subjectName: string;
  teacherName: string;
  previousStatus: 'present' | 'absent';
  requestedStatus: 'present' | 'absent';
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AuditLogRow {
  id: number;
  sessionId: number;
  sessionDate: string;
  rollNumber: string;
  studentName: string;
  editedByName: string;
  previousStatus: string;
  newStatus: string;
  action: string;
  reason: string;
  editedAt: string;
}

export async function downloadCsvReport(
  type: 'student' | 'class' | 'subject' | 'monthly' | 'low_attendance',
  params: Record<string, string | number | undefined> = {}
) {
  const qs = new URLSearchParams({ type });
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  });
  const res = await apiClient.get(`/attendance/export?${qs.toString()}`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smartattend-${type}-report.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
