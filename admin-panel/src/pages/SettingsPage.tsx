import React, { useEffect, useState } from 'react';
import { apiClient, type NotificationStatsResponse } from '../services/api';
import { LoadingState } from '../components/Badges';

export default function SettingsPage() {
  const [greenMin, setGreenMin] = useState(75);
  const [orangeMin, setOrangeMin] = useState(65);
  const [collegeName, setCollegeName] = useState('VPKBIET Baramati');
  const [departmentName, setDepartmentName] = useState('Computer Science & Engineering');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [waConfig, setWaConfig] = useState<NotificationStatsResponse['configStatus'] | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiClient.get<{ thresholds: { greenMin: number; orangeMin: number } }>('/attendance/settings'),
      apiClient.get<{ settings: { collegeName: string; departmentName: string; academicYear: string } }>('/admin/college-settings'),
      apiClient.get<NotificationStatsResponse>('/admin/notifications/stats'),
    ])
      .then(([tRes, cRes, nRes]) => {
        setGreenMin(tRes.data.thresholds.greenMin);
        setOrangeMin(tRes.data.thresholds.orangeMin);
        setCollegeName(cRes.data.settings.collegeName);
        setDepartmentName(cRes.data.settings.departmentName);
        setAcademicYear(cRes.data.settings.academicYear);
        setWaConfig(nRes.data.configStatus);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load settings'))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setError(null);
    try {
      await apiClient.put('/attendance/settings', {
        greenMin: Number(greenMin),
        orangeMin: Number(orangeMin),
      });
      setMsg('Attendance thresholds updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update thresholds');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setError(null);
    try {
      await apiClient.put('/admin/college-settings', {
        collegeName: collegeName.trim(),
        departmentName: departmentName.trim(),
        academicYear: academicYear.trim(),
      });
      setMsg('College & academic year settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update college settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold text-[#0F294A]">Settings</h2>
        <p className="text-sm text-slate-500">Configure attendance thresholds, college metadata, and view WhatsApp status</p>
      </div>

      {msg ? <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">{msg}</div> : null}
      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleSaveThresholds} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0F294A]">Attendance Thresholds</h3>
          <div>
            <label className="block text-xs font-semibold mb-1">Good (Green) Minimum %</label>
            <input type="number" min={1} max={100} value={greenMin} onChange={(e) => setGreenMin(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Warning (Orange) Minimum %</label>
            <input type="number" min={0} max={99} value={orangeMin} onChange={(e) => setOrangeMin(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold">
            Save Thresholds
          </button>
        </form>

        <form onSubmit={handleSaveCollege} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#0F294A]">College &amp; Academic Year</h3>
          <div>
            <label className="block text-xs font-semibold mb-1">College Name</label>
            <input required value={collegeName} onChange={(e) => setCollegeName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Department</label>
            <input required value={departmentName} onChange={(e) => setDepartmentName(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Academic Year</label>
            <input required value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold">
            Save College Info
          </button>
        </form>
      </div>

      {/* Read-only WhatsApp Status */}
      {waConfig ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2 text-sm">
          <h3 className="text-sm font-bold text-[#0F294A]">WhatsApp Cloud API Configuration Status</h3>
          <p><span className="font-semibold">Mode:</span> <span className="uppercase font-bold text-blue-700">{waConfig.mode}</span></p>
          <p><span className="font-semibold">API Version:</span> {waConfig.apiVersion}</p>
          <p><span className="font-semibold">Template Name:</span> {waConfig.templateName}</p>
          <p><span className="font-semibold">Credentials Configured:</span> {waConfig.configured ? 'Yes' : `No (missing: ${waConfig.missingVars.join(', ')})`}</p>
          <p className="text-xs text-slate-500 pt-1">
            Secret tokens are stored exclusively in backend environment variables and are never exposed to the browser.
          </p>
        </div>
      ) : null}
    </div>
  );
}
