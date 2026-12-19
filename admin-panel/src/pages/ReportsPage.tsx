import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  apiClient,
  downloadCsvReport,
  type AttendanceReportResponse,
  type ClassRow,
  type SubjectRow,
} from '../services/api';
import { AttendanceBadge, EmptyState, LoadingState } from '../components/Badges';

type PeriodTab = 'daily' | 'weekly' | 'monthly' | 'custom';
type ViewTab = 'period' | 'class' | 'subject' | 'student';

export default function ReportsPage() {
  const [period, setPeriod] = useState<PeriodTab>('daily');
  const [view, setView] = useState<ViewTab>('student');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [search, setSearch] = useState('');

  const [report, setReport] = useState<AttendanceReportResponse | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ period });
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (classId) qs.set('classId', classId);
      if (subjectId) qs.set('subjectId', subjectId);

      const [repRes, clsRes, subRes] = await Promise.all([
        apiClient.get<AttendanceReportResponse>(`/attendance/reports?${qs.toString()}`),
        apiClient.get<{ classes: ClassRow[] }>('/admin/classes'),
        apiClient.get<{ subjects: SubjectRow[] }>('/admin/subjects'),
      ]);
      setReport(repRes.data);
      setClasses(clsRes.data.classes);
      setSubjects(subRes.data.subjects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate, classId, subjectId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleExport = async (type: 'student' | 'class' | 'subject' | 'monthly') => {
    try {
      await downloadCsvReport(type, { startDate, endDate, classId, subjectId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  };

  const filteredStudents = (report?.byStudent ?? []).filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return s.fullName.toLowerCase().includes(q) || s.rollNumber.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">Attendance Reports</h2>
          <p className="text-sm text-slate-500">Daily, weekly, monthly, class, subject, and student analytics with CSV export</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void handleExport(view === 'period' ? 'monthly' : view)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
          >
            <Download className="w-4 h-4" />
            Export {view === 'period' ? 'Monthly' : view.charAt(0).toUpperCase() + view.slice(1)} CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['daily', 'weekly', 'monthly', 'custom'] as PeriodTab[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                period === p ? 'bg-[#0F294A] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">All Classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} {c.section}</option>)}
          </select>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">All Subjects</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </select>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student..."
            className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
      </div>

      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}

      {loading ? (
        <LoadingState />
      ) : !report ? null : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total Records</p>
              <p className="text-xl font-bold mt-1">{report.summary.totalLectures}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Present</p>
              <p className="text-xl font-bold text-emerald-700 mt-1">{report.summary.presentCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Absent</p>
              <p className="text-xl font-bold text-red-700 mt-1">{report.summary.absentCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Overall Rate</p>
              <div className="mt-1.5">
                <AttendanceBadge percentage={report.summary.attendancePercentage} color={report.summary.color} />
              </div>
            </div>
          </div>

          {/* Breakdown Tabs */}
          <div className="flex gap-2 border-b border-slate-200 pb-2">
            {([
              ['student', 'Student-wise'],
              ['class', 'Class-wise'],
              ['subject', 'Subject-wise'],
              ['period', 'Period-wise'],
            ] as [ViewTab, string][]).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setView(key)}
                className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${
                  view === key ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === 'student' && (
            filteredStudents.length === 0 ? <EmptyState title="No student records" /> : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                    <tr>
                      <th className="px-5 py-3">Roll No</th>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3">Class</th>
                      <th className="px-5 py-3">Present / Total</th>
                      <th className="px-5 py-3">Percentage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredStudents.map((s) => (
                      <tr key={s.studentId}>
                        <td className="px-5 py-3 font-semibold text-blue-700">{s.rollNumber}</td>
                        <td className="px-5 py-3 font-medium">{s.fullName}</td>
                        <td className="px-5 py-3">{s.className} {s.section}</td>
                        <td className="px-5 py-3">{s.presentCount} / {s.totalLectures}</td>
                        <td className="px-5 py-3"><AttendanceBadge percentage={s.attendancePercentage} color={s.color} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {view === 'class' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-5 py-3">Class</th>
                    <th className="px-5 py-3">Present / Total</th>
                    <th className="px-5 py-3">Absent</th>
                    <th className="px-5 py-3">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.byClass.map((c) => (
                    <tr key={c.classId}>
                      <td className="px-5 py-3 font-semibold">{c.className} {c.section}</td>
                      <td className="px-5 py-3">{c.presentCount} / {c.totalLectures}</td>
                      <td className="px-5 py-3 text-red-700">{c.absentCount}</td>
                      <td className="px-5 py-3"><AttendanceBadge percentage={c.attendancePercentage} color={c.color} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {view === 'subject' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-5 py-3">Code</th>
                    <th className="px-5 py-3">Subject</th>
                    <th className="px-5 py-3">Present / Total</th>
                    <th className="px-5 py-3">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.bySubject.map((s) => (
                    <tr key={s.subjectId}>
                      <td className="px-5 py-3 font-semibold text-blue-700">{s.subjectCode}</td>
                      <td className="px-5 py-3 font-medium">{s.subjectName}</td>
                      <td className="px-5 py-3">{s.presentCount} / {s.totalLectures}</td>
                      <td className="px-5 py-3"><AttendanceBadge percentage={s.attendancePercentage} color={s.color} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {view === 'period' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-5 py-3">Period</th>
                    <th className="px-5 py-3">Present / Total</th>
                    <th className="px-5 py-3">Absent</th>
                    <th className="px-5 py-3">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.byPeriod.map((p) => (
                    <tr key={p.period}>
                      <td className="px-5 py-3 font-semibold">{p.period}</td>
                      <td className="px-5 py-3">{p.presentCount} / {p.totalLectures}</td>
                      <td className="px-5 py-3 text-red-700">{p.absentCount}</td>
                      <td className="px-5 py-3"><AttendanceBadge percentage={p.attendancePercentage} color={p.color} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
