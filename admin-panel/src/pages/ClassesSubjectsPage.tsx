import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Edit2, X } from 'lucide-react';
import {
  apiClient,
  type ClassRow,
  type SubjectRow,
  type TeacherRow,
} from '../services/api';
import { AttendanceBadge, LoadingState } from '../components/Badges';

export default function ClassesSubjectsPage() {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Class modal
  const [editingClass, setEditingClass] = useState<ClassRow | null>(null);
  const [showClassModal, setShowClassModal] = useState(false);
  const [className, setClassName] = useState('');
  const [section, setSection] = useState('A');
  const [academicYear, setAcademicYear] = useState('2026-2027');

  // Subject form
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');

  // Assignment form
  const [assignTeacherId, setAssignTeacherId] = useState('');
  const [assignClassId, setAssignClassId] = useState('');
  const [assignSubjectId, setAssignSubjectId] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, subRes, tchRes] = await Promise.all([
        apiClient.get<{ classes: ClassRow[] }>('/admin/classes'),
        apiClient.get<{ subjects: SubjectRow[] }>('/admin/subjects'),
        apiClient.get<{ teachers: TeacherRow[] }>('/admin/teachers'),
      ]);
      setClasses(clsRes.data.classes);
      setSubjects(subRes.data.subjects);
      setTeachers(tchRes.data.teachers);
      if (tchRes.data.teachers.length > 0 && !assignTeacherId) {
        setAssignTeacherId(String(tchRes.data.teachers[0].id));
      }
      if (clsRes.data.classes.length > 0 && !assignClassId) {
        setAssignClassId(String(clsRes.data.classes[0].id));
      }
      if (subRes.data.subjects.length > 0 && !assignSubjectId) {
        setAssignSubjectId(String(subRes.data.subjects[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load classes & subjects');
    } finally {
      setLoading(false);
    }
  }, [assignTeacherId, assignClassId, assignSubjectId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingClass) {
        await apiClient.put(`/admin/classes/${editingClass.id}`, {
          name: className.trim(),
          section: section.trim(),
          academicYear: academicYear.trim(),
        });
        setMsg('Class updated successfully.');
      } else {
        await apiClient.post('/admin/classes', {
          name: className.trim(),
          section: section.trim(),
          academicYear: academicYear.trim(),
        });
        setMsg('Class created successfully.');
      }
      setShowClassModal(false);
      setEditingClass(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save class');
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.post('/admin/subjects', { code: subCode.trim(), name: subName.trim() });
      setSubCode('');
      setSubName('');
      setMsg('Subject created successfully.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create subject');
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.post('/admin/assignments', {
        teacherId: Number(assignTeacherId),
        classId: Number(assignClassId),
        subjectId: Number(assignSubjectId),
      });
      setMsg('Teacher assigned to class and subject.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign teacher');
    }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">Classes &amp; Subjects</h2>
          <p className="text-sm text-slate-500">Manage academic classes, subjects, and teacher assignments</p>
        </div>
        <button
          onClick={() => {
            setEditingClass(null);
            setClassName('');
            setSection('A');
            setAcademicYear('2026-2027');
            setShowClassModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" /> Create Class
        </button>
      </div>

      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}
      {msg ? <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{msg}</div> : null}

      {/* Classes Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm">Classes</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Class Name</th>
                <th className="px-5 py-3">Section</th>
                <th className="px-5 py-3">Academic Year</th>
                <th className="px-5 py-3">Enrolled</th>
                <th className="px-5 py-3">Attendance</th>
                <th className="px-5 py-3 text-right">Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {classes.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-semibold">{c.name}</td>
                  <td className="px-5 py-3">{c.section}</td>
                  <td className="px-5 py-3">{c.academicYear}</td>
                  <td className="px-5 py-3">{c.studentCount} students</td>
                  <td className="px-5 py-3">
                    <AttendanceBadge percentage={c.attendancePercentage} color={c.color} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={() => {
                        setEditingClass(c);
                        setClassName(c.name);
                        setSection(c.section);
                        setAcademicYear(c.academicYear);
                        setShowClassModal(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Subjects & Teacher Assignment Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0F294A]">Subjects ({subjects.length})</h3>
          <form onSubmit={handleCreateSubject} className="flex gap-2">
            <input
              required
              value={subCode}
              onChange={(e) => setSubCode(e.target.value)}
              placeholder="Code (CS301)"
              className="w-28 px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <input
              required
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="Subject Name"
              className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-semibold">
              Add
            </button>
          </form>
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {subjects.map((s) => (
              <div key={s.id} className="px-3.5 py-2.5 flex justify-between text-sm">
                <span className="font-medium">{s.name}</span>
                <span className="font-semibold text-blue-700">{s.code}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0F294A]">Assign Teacher to Class &amp; Subject</h3>
          <form onSubmit={handleAssignTeacher} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Teacher</label>
              <select
                value={assignTeacherId}
                onChange={(e) => setAssignTeacherId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.fullName} ({t.employeeCode})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Class</label>
              <select
                value={assignClassId}
                onChange={(e) => setAssignClassId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} {c.section}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Subject</label>
              <select
                value={assignSubjectId}
                onChange={(e) => setAssignSubjectId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </select>
            </div>
            <button type="submit" className="w-full py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold">
              Assign Teacher
            </button>
          </form>
        </div>
      </div>

      {showClassModal ? (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveClass} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-[#0F294A]">{editingClass ? 'Edit Class' : 'Create Class'}</h3>
              <button type="button" onClick={() => setShowClassModal(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input required value={className} onChange={(e) => setClassName(e.target.value)} placeholder="Class Name (e.g., B.Sc CS Year 2)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={section} onChange={(e) => setSection(e.target.value)} placeholder="Section (A)" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
              <input required value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} placeholder="Academic Year" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowClassModal(false)} className="px-4 py-2 rounded-lg text-sm border border-slate-300">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg text-sm bg-blue-700 text-white font-semibold">Save</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
