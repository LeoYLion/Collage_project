import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  apiClient,
  downloadCsvReport,
  type ClassRow,
  type DefaulterRow,
  type SubjectRow,
} from '../services/api';
import { AttendanceBadge, EmptyState, LoadingState } from '../components/Badges';

export default function DefaultersPage() {
  const [defaulters, setDefaulters] = useState<DefaulterRow[]>([]);
  const [threshold, setThreshold] = useState(75);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDefaulters = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (classId) qs.set('classId', classId);
      if (subjectId) qs.set('subjectId', subjectId);
      const [defRes, clsRes, subRes] = await Promise.all([
        apiClient.get<{ threshold: number; defaulters: DefaulterRow[] }>(`/attendance/defaulters?${qs.toString()}`),
        apiClient.get<{ classes: ClassRow[] }>('/admin/classes'),
        apiClient.get<{ subjects: SubjectRow[] }>('/admin/subjects'),
      ]);
      setDefaulters(defRes.data.defaulters);
      setThreshold(defRes.data.threshold);
      setClasses(clsRes.data.classes);
      setSubjects(subRes.data.subjects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load defaulters');
    } finally {
      setLoading(false);
    }
  }, [classId, subjectId]);

  useEffect(() => {
    void loadDefaulters();
  }, [loadDefaulters]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">Low Attendance Defaulters</h2>
          <p className="text-sm text-slate-500">
            Students currently below the configured <strong>{threshold}%</strong> attendance threshold
          </p>
        </div>
        <button
          onClick={() => void downloadCsvReport('low_attendance', { classId, subjectId })}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
        >
          <Download className="w-4 h-4" /> Export Defaulters CSV
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="">All Classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name} {c.section}</option>)}
        </select>
        <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
          <option value="">All Subjects</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </select>
      </div>

      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}

      {loading ? (
        <LoadingState />
      ) : defaulters.length === 0 ? (
        <EmptyState title="No defaulters found" description={`All students meet or exceed ${threshold}% attendance.`} />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Roll No</th>
                <th className="px-5 py-3">Student</th>
                <th className="px-5 py-3">Class</th>
                <th className="px-5 py-3">Attended / Missed</th>
                <th className="px-5 py-3">Attendance %</th>
                <th className="px-5 py-3">Parent Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {defaulters.map((d) => (
                <tr key={d.studentId} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-semibold text-blue-700">{d.rollNumber}</td>
                  <td className="px-5 py-3 font-medium">{d.fullName}</td>
                  <td className="px-5 py-3">{d.className} {d.section}</td>
                  <td className="px-5 py-3">
                    <span className="text-emerald-700 font-semibold">{d.attendedLectures}</span> /{' '}
                    <span className="text-red-700 font-semibold">{d.missedLectures}</span> (of {d.totalLectures})
                  </td>
                  <td className="px-5 py-3">
                    <AttendanceBadge percentage={d.attendancePercentage} color={d.color} />
                  </td>
                  <td className="px-5 py-3 text-slate-600">
                    {d.parentName ? `${d.parentName} (${d.whatsappNumber || 'No phone'})` : 'Not linked'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
