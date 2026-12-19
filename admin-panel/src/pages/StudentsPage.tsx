import React, { useCallback, useEffect, useState } from 'react';
import { Search, Plus, Eye, X } from 'lucide-react';
import { apiClient, type ClassRow, type StudentRow } from '../services/api';
import { AttendanceBadge, EmptyState, LoadingState } from '../components/Badges';

export default function StudentsPage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<StudentRow | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [newRoll, setNewRoll] = useState('');
  const [newName, setNewName] = useState('');
  const [newClassId, setNewClassId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (classFilter) qs.set('classId', classFilter);
      const [stuRes, clsRes] = await Promise.all([
        apiClient.get<{ students: StudentRow[] }>(`/admin/students?${qs.toString()}`),
        apiClient.get<{ classes: ClassRow[] }>('/admin/classes'),
      ]);
      setStudents(stuRes.data.students);
      setClasses(clsRes.data.classes);
      if (!newClassId && clsRes.data.classes.length > 0) {
        setNewClassId(String(clsRes.data.classes[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load students');
    } finally {
      setLoading(false);
    }
  }, [search, classFilter, newClassId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiClient.post('/admin/students', {
        rollNumber: newRoll.trim(),
        fullName: newName.trim(),
        classId: Number(newClassId),
      });
      setShowAdd(false);
      setNewRoll('');
      setNewName('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add student');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">Students</h2>
          <p className="text-sm text-slate-500">View student attendance percentages, parent contacts, and low-attendance indicators</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Add Student
        </button>
      </div>

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search by name, roll number, or class..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.section}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      ) : null}

      {loading ? (
        <LoadingState />
      ) : students.length === 0 ? (
        <EmptyState title="No students found" description="Adjust your search or add a new student." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-5 py-3">Roll No</th>
                  <th className="px-5 py-3">Student Name</th>
                  <th className="px-5 py-3">Class</th>
                  <th className="px-5 py-3">Parent WhatsApp</th>
                  <th className="px-5 py-3">Attendance</th>
                  <th className="px-5 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-semibold text-blue-700">{st.rollNumber}</td>
                    <td className="px-5 py-3 font-medium">{st.fullName}</td>
                    <td className="px-5 py-3">{st.className} {st.section}</td>
                    <td className="px-5 py-3 text-slate-600">{st.whatsappNumber || 'Not linked'}</td>
                    <td className="px-5 py-3">
                      <AttendanceBadge percentage={st.attendancePercentage} color={st.color} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => setSelectedStudent(st)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Student Detail Modal */}
      {selectedStudent ? (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-[#0F294A]">Student Details</h3>
              <button onClick={() => setSelectedStudent(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <p><span className="font-semibold">Name:</span> {selectedStudent.fullName}</p>
              <p><span className="font-semibold">Roll Number:</span> {selectedStudent.rollNumber}</p>
              <p><span className="font-semibold">Class:</span> {selectedStudent.className} {selectedStudent.section} ({selectedStudent.academicYear})</p>
              <p><span className="font-semibold">Parent:</span> {selectedStudent.parentName || 'Not linked'}</p>
              <p><span className="font-semibold">Parent WhatsApp:</span> {selectedStudent.whatsappNumber || 'Not linked'}</p>
              <p><span className="font-semibold">Lectures Attended:</span> {selectedStudent.presentCount} / {selectedStudent.totalLectures}</p>
              <div className="pt-1">
                <AttendanceBadge percentage={selectedStudent.attendancePercentage} color={selectedStudent.color} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Add Student Modal */}
      {showAdd ? (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddStudent} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-[#0F294A]">Add New Student</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Roll Number</label>
              <input
                required
                value={newRoll}
                onChange={(e) => setNewRoll(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                placeholder="e.g., CS205"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                placeholder="Student Full Name"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Class</label>
              <select
                value={newClassId}
                onChange={(e) => setNewClassId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.section}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg text-sm border border-slate-300">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg text-sm bg-blue-700 text-white font-semibold">
                {saving ? 'Saving...' : 'Create Student'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
