import React, { useCallback, useEffect, useState } from 'react';
import { Search, Plus, X } from 'lucide-react';
import { apiClient, type TeacherRow } from '../services/api';
import { EmptyState, LoadingState } from '../components/Badges';

export default function TeachersPage() {
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [department, setDepartment] = useState('Computer Science');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptFilter) qs.set('department', deptFilter);
      const res = await apiClient.get<{ teachers: TeacherRow[] }>(`/admin/teachers?${qs.toString()}`);
      setTeachers(res.data.teachers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teachers');
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  const departments = Array.from(new Set(teachers.map((t) => t.department)));

  const handleAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.post('/admin/teachers', {
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        employeeCode: employeeCode.trim(),
        department: department.trim(),
        phone: phone.trim() || undefined,
      });
      setShowAdd(false);
      setFullName('');
      setEmail('');
      setPassword('');
      setEmployeeCode('');
      setPhone('');
      await loadTeachers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create teacher');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">Teachers</h2>
          <p className="text-sm text-slate-500">Faculty directory, assigned subjects, and today&apos;s attendance submission status</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Add Teacher
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search by name, employee ID, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>

      {error ? (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      ) : null}

      {loading ? (
        <LoadingState />
      ) : teachers.length === 0 ? (
        <EmptyState title="No teachers found" />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-5 py-3">Emp ID</th>
                  <th className="px-5 py-3">Teacher</th>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Assigned Classes &amp; Subjects</th>
                  <th className="px-5 py-3">Today&apos;s Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {teachers.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-semibold text-blue-700">{t.employeeCode}</td>
                    <td className="px-5 py-3">
                      <p className="font-semibold">{t.fullName}</p>
                      <p className="text-xs text-slate-500">{t.email}</p>
                    </td>
                    <td className="px-5 py-3">{t.department}</td>
                    <td className="px-5 py-3">
                      {t.assignments.length === 0 ? (
                        <span className="text-xs text-slate-400">No assignments</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {t.assignments.map((a, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-medium">
                              {a.className} {a.section} • {a.subjectCode}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <span className="text-xs font-semibold text-slate-700">
                        {t.submittedToday} / {t.todayLectures} today ({t.totalSessions} total)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showAdd ? (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddTeacher} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between items-center mb-1">
              <h3 className="text-lg font-bold text-[#0F294A]">Add New Teacher</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 6 chars)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} placeholder="Emp Code (TCH-105)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              <input required value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Department" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg text-sm border border-slate-300">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg text-sm bg-blue-700 text-white font-semibold">
                {saving ? 'Creating...' : 'Create Teacher'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
