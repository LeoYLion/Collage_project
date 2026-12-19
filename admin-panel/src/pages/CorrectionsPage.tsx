import React, { useCallback, useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  apiClient,
  type AuditLogRow,
  type CorrectionRequestRow,
} from '../services/api';
import { EmptyState, LoadingState, StatusBadge } from '../components/Badges';

export default function CorrectionsPage() {
  const [tab, setTab] = useState<'requests' | 'audit'>('requests');
  const [statusFilter, setStatusFilter] = useState('');
  const [requests, setRequests] = useState<CorrectionRequestRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : '';
      const [corrRes, auditRes] = await Promise.all([
        apiClient.get<{ requests: CorrectionRequestRow[] }>(`/attendance/corrections${qs}`),
        apiClient.get<{ logs: AuditLogRow[] }>('/attendance/audit-logs?limit=100'),
      ]);
      setRequests(corrRes.data.requests);
      setAuditLogs(auditRes.data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load correction requests');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAction = async (id: number, action: 'approve' | 'reject') => {
    const note = window.prompt(
      action === 'approve'
        ? 'Optional approval note (or leave blank):'
        : 'Reason for rejecting this correction request:'
    );
    if (note === null) return;

    try {
      await apiClient.patch(`/attendance/corrections/${id}/${action}`, {
        reviewNote: note.trim() || undefined,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} request`);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[#0F294A]">Attendance Correction Requests</h2>
        <p className="text-sm text-slate-500">Review teacher correction requests and inspect immutable audit logs</p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setTab('requests')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold ${
              tab === 'requests' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            Correction Requests ({requests.length})
          </button>
          <button
            onClick={() => setTab('audit')}
            className={`px-4 py-2 rounded-lg text-sm font-semibold ${
              tab === 'audit' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            Audit Logs ({auditLogs.length})
          </button>
        </div>

        {tab === 'requests' ? (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        ) : null}
      </div>

      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}

      {loading ? (
        <LoadingState />
      ) : tab === 'requests' ? (
        requests.length === 0 ? (
          <EmptyState title="No correction requests" />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-5 py-3">Date &amp; Session</th>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Teacher</th>
                  <th className="px-5 py-3">Change</th>
                  <th className="px-5 py-3">Reason</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <p className="font-semibold">{r.sessionDate}</p>
                      <p className="text-xs text-slate-500">{r.className} {r.section} • {r.subjectName}</p>
                    </td>
                    <td className="px-5 py-3">
                      <p className="font-medium">{r.studentName}</p>
                      <p className="text-xs text-slate-500">{r.rollNumber}</p>
                    </td>
                    <td className="px-5 py-3">{r.teacherName}</td>
                    <td className="px-5 py-3 font-semibold text-xs">
                      <span className="uppercase">{r.previousStatus}</span> →{' '}
                      <span className="uppercase text-blue-700">{r.requestedStatus}</span>
                    </td>
                    <td className="px-5 py-3 max-w-xs text-slate-600">{r.reason}</td>
                    <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-5 py-3 text-right">
                      {r.status === 'pending' ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => void handleAction(r.id, 'approve')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          >
                            <Check className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            onClick={() => void handleAction(r.id, 'reject')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">{r.reviewNote || 'Reviewed'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : auditLogs.length === 0 ? (
        <EmptyState title="No audit logs yet" />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Timestamp</th>
                <th className="px-5 py-3">Student</th>
                <th className="px-5 py-3">Change</th>
                <th className="px-5 py-3">Approved By</th>
                <th className="px-5 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-5 py-3 text-xs text-slate-600">{log.editedAt}</td>
                  <td className="px-5 py-3 font-medium">{log.studentName} ({log.rollNumber})</td>
                  <td className="px-5 py-3 text-xs font-semibold uppercase">
                    {log.previousStatus} → {log.newStatus}
                  </td>
                  <td className="px-5 py-3">{log.editedByName}</td>
                  <td className="px-5 py-3 text-slate-600">{log.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
