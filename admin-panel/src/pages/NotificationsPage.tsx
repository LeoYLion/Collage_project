import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Eye, X, AlertTriangle } from 'lucide-react';
import {
  apiClient,
  type NotificationRow,
  type NotificationStatsResponse,
} from '../services/api';
import { EmptyState, LoadingState, StatusBadge } from '../components/Badges';

export default function NotificationsPage() {
  const [stats, setStats] = useState<NotificationStatsResponse | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<NotificationRow | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (statusFilter) qs.set('status', statusFilter);
      if (dateFilter) qs.set('date', dateFilter);

      const [statsRes, listRes] = await Promise.all([
        apiClient.get<NotificationStatsResponse>('/admin/notifications/stats'),
        apiClient.get<{ total: number; notifications: NotificationRow[] }>(`/admin/notifications?${qs.toString()}`),
      ]);
      setStats(statsRes.data);
      setNotifications(listRes.data.notifications);
      setTotal(listRes.data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, dateFilter, offset]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleRetry = async (notificationId?: number) => {
    const confirmed = window.confirm(
      notificationId
        ? 'Retry this failed WhatsApp notification?'
        : 'Retry all failed WhatsApp notifications?'
    );
    if (!confirmed) return;

    setRetrying(true);
    try {
      await apiClient.post('/admin/notifications/retry', notificationId ? { notificationId } : {});
      await loadNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRetrying(false);
    }
  };

  const openDetails = async (id: number) => {
    try {
      const res = await apiClient.get<{ notification: NotificationRow }>(`/admin/notifications/${id}`);
      setDetail(res.data.notification);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notification details');
    }
  };

  const cfg = stats?.configStatus;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F294A]">WhatsApp Notification Center</h2>
          <p className="text-sm text-slate-500">Monitor parent absence alerts, delivery statuses, and retry failures</p>
        </div>
        {(stats?.stats.failed ?? 0) > 0 ? (
          <button
            onClick={() => void handleRetry()}
            disabled={retrying}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
            Retry All Failed ({stats?.stats.failed})
          </button>
        ) : null}
      </div>

      {/* Config Status Banner */}
      {cfg ? (
        <div
          className={`p-4 rounded-xl border text-sm flex items-start gap-3 ${
            cfg.mode === 'live'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : cfg.mode === 'mock'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-slate-100 border-slate-300 text-slate-700'
          }`}
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              WhatsApp Mode: {cfg.mode.toUpperCase()} ({cfg.apiVersion} • Template: {cfg.templateName})
            </p>
            {cfg.mode === 'mock' ? (
              <p className="text-xs mt-0.5">
                Local Mock Mode is enabled. Simulated sends are marked as MOCK and are not delivered to real WhatsApp numbers.
              </p>
            ) : cfg.mode === 'unconfigured' ? (
              <p className="text-xs mt-0.5">
                Meta credentials missing ({cfg.missingVars.join(', ')}). Notifications remain safely queued until configured.
              </p>
            ) : (
              <p className="text-xs mt-0.5">Connected to Meta WhatsApp Cloud API.</p>
            )}
          </div>
        </div>
      ) : null}

      {/* Stats */}
      {stats ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            ['Total', stats.stats.total],
            ['Queued', stats.stats.queued],
            ['Sent', stats.stats.sent],
            ['Delivered', stats.stats.delivered],
            ['Read', stats.stats.read],
            ['Failed', stats.stats.failed],
            ['Mock', stats.stats.mockCount],
          ].map(([lbl, val]) => (
            <div key={String(lbl)} className="bg-white border border-slate-200 rounded-xl p-3.5 text-center">
              <p className="text-xs text-slate-500">{lbl}</p>
              <p className="text-xl font-bold text-[#0F294A] mt-1">{val}</p>
            </div>
          ))}
        </div>
      ) : null}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <select
          value={statusFilter}
          onChange={(e) => {
            setOffset(0);
            setStatusFilter(e.target.value);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="queued">Queued</option>
          <option value="sent">Sent</option>
          <option value="delivered">Delivered</option>
          <option value="read">Read</option>
          <option value="failed">Failed</option>
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => {
            setOffset(0);
            setDateFilter(e.target.value);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        />
      </div>

      {error ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div> : null}

      {loading ? (
        <LoadingState />
      ) : notifications.length === 0 ? (
        <EmptyState title="No notifications found" />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Parent Phone</th>
                  <th className="px-5 py-3">Subject</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {notifications.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3">{n.sessionDate}</td>
                    <td className="px-5 py-3">
                      <p className="font-semibold">{n.studentName}</p>
                      <p className="text-xs text-slate-500">{n.rollNumber} • {n.className} {n.section}</p>
                    </td>
                    <td className="px-5 py-3">{n.recipientPhone}</td>
                    <td className="px-5 py-3">{n.subjectName}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={n.status} />
                        {n.isMock === 1 ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold">
                            MOCK
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right space-x-2">
                      <button
                        onClick={() => void openDetails(n.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100"
                      >
                        <Eye className="w-3.5 h-3.5" /> Details
                      </button>
                      {n.status === 'failed' ? (
                        <button
                          onClick={() => void handleRetry(n.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100"
                        >
                          Retry
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>Showing {offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
            <div className="space-x-2">
              <button
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - limit))}
                className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={offset + limit >= total}
                onClick={() => setOffset(offset + limit)}
                className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {detail ? (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-3 text-sm">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-[#0F294A]">Notification #{detail.id}</h3>
              <button onClick={() => setDetail(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p><span className="font-semibold">Student:</span> {detail.studentName} ({detail.rollNumber})</p>
            <p><span className="font-semibold">Parent:</span> {detail.parentName} ({detail.recipientPhone})</p>
            <p><span className="font-semibold">Status:</span> {detail.status} {detail.isMock === 1 ? '(MOCK - Not delivered via Meta)' : ''}</p>
            <p><span className="font-semibold">Retries:</span> {detail.retryCount}</p>
            <p><span className="font-semibold">Provider ID:</span> {detail.providerMessageId || '—'}</p>
            {detail.errorMessage ? (
              <p className="text-red-700"><span className="font-semibold">Error/Note:</span> {detail.errorMessage}</p>
            ) : null}
            {detail.messageText ? (
              <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs whitespace-pre-wrap font-sans">
                {detail.messageText}
              </pre>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
