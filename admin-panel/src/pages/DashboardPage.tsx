import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Users, UserCheck, BookOpen, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import {
  apiClient,
  type AdminDashboardResponse,
  type AttendanceReportResponse,
} from '../services/api';
import { LoadingState, StatusBadge } from '../components/Badges';

export default function DashboardPage() {
  const [dashboard, setDashboard] = useState<AdminDashboardResponse | null>(null);
  const [dailyReport, setDailyReport] = useState<AttendanceReportResponse | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<AttendanceReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiClient.get<AdminDashboardResponse>('/admin/dashboard'),
      apiClient.get<AttendanceReportResponse>('/attendance/reports?period=daily'),
      apiClient.get<AttendanceReportResponse>('/attendance/reports?period=weekly'),
    ])
      .then(([dashRes, dailyRes, weeklyRes]) => {
        setDashboard(dashRes.data);
        setDailyReport(dailyRes.data);
        setWeeklyReport(weeklyRes.data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState message="Loading HOD dashboard..." />;
  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
        {error}
      </div>
    );
  }
  if (!dashboard) return null;

  const { summary, recentActivity } = dashboard;
  const dailyChartData = [...(dailyReport?.byPeriod ?? [])].slice(0, 7).reverse();
  const weeklyChartData = [...(weeklyReport?.byPeriod ?? [])].slice(0, 8).reverse();
  const classChartData = (dailyReport?.byClass ?? []).map((c) => ({
    name: `${c.className} ${c.section}`,
    attendancePercentage: c.attendancePercentage,
  }));

  const cards = [
    { label: 'Total Students', value: summary.students, icon: Users, accent: 'text-blue-700 bg-blue-50' },
    { label: 'Total Teachers', value: summary.teachers, icon: UserCheck, accent: 'text-navy-700 bg-slate-100' },
    { label: 'Total Classes', value: summary.classes, icon: BookOpen, accent: 'text-blue-700 bg-blue-50' },
    {
      label: "Today's Attendance",
      value: `${summary.todayAttendancePercentage}%`,
      icon: CheckCircle2,
      accent: 'text-emerald-700 bg-emerald-50',
    },
    { label: "Today's Absent", value: summary.todayAbsentCount, icon: AlertTriangle, accent: 'text-red-700 bg-red-50' },
    { label: 'Pending Submissions', value: summary.pendingSubmissionsCount, icon: Clock, accent: 'text-amber-700 bg-amber-50' },
    { label: 'Low Attendance Students', value: summary.defaultersCount, icon: AlertTriangle, accent: 'text-red-700 bg-red-50' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0F294A]">Department Overview</h2>
        <p className="text-sm text-slate-500">Live attendance, faculty submissions, and defaulter metrics</p>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className="text-2xl font-bold text-[#0F294A] mt-1">{card.value}</p>
              </div>
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${card.accent}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#0F294A] mb-4">Daily Attendance (%)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="attendancePercentage" name="Attendance %" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-[#0F294A] mb-4">Weekly Attendance Trend (%)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weeklyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="attendancePercentage"
                  name="Attendance %"
                  stroke="#0f294a"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Class-wise Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-bold text-[#0F294A] mb-4">Class-wise Attendance Comparison (%)</h3>
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={classChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="attendancePercentage" name="Attendance %" fill="#3b82f6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Attendance Activity */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-bold text-[#0F294A]">Recent Attendance Activity</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Class</th>
                <th className="px-5 py-3">Subject</th>
                <th className="px-5 py-3">Teacher</th>
                <th className="px-5 py-3">Present / Total</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {recentActivity.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    No attendance sessions submitted yet.
                  </td>
                </tr>
              ) : (
                recentActivity.map((item) => (
                  <tr key={item.sessionId} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium">{item.sessionDate}</td>
                    <td className="px-5 py-3">{item.className} {item.section}</td>
                    <td className="px-5 py-3">{item.subjectName}</td>
                    <td className="px-5 py-3">{item.teacherName}</td>
                    <td className="px-5 py-3 font-semibold">
                      {item.presentCount} / {item.totalStudents}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
