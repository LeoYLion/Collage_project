import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  api,
  type AttendanceHistoryItem,
  type CorrectionRequestItem,
} from '../../src/services/api';
import {
  getCacheData,
  getOfflineQueue,
  setCacheData,
  type OfflineAttendanceItem,
} from '../../src/services/storage';
import { useAuth } from '../../src/context/AuthContext';
import { Card } from '../../src/components/ui';
import { Colors } from '../../src/theme/colors';

const HISTORY_CACHE_KEY = 'teacher_history';

type PeriodFilter = 'all' | 'today' | 'week' | 'month';

function getDateRangeForPeriod(period: PeriodFilter): { startDate?: string; endDate?: string } {
  if (period === 'all') return {};
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (period === 'today') return { startDate: today, endDate: today };
  if (period === 'week') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    return { startDate: start.toISOString().slice(0, 10), endDate: today };
  }
  const monthStart = `${today.slice(0, 7)}-01`;
  return { startDate: monthStart, endDate: today };
}

export default function AttendanceHistoryScreen() {
  const router = useRouter();
  const { isOnline, isSyncing, syncOfflineQueue } = useAuth();
  const [history, setHistory] = useState<AttendanceHistoryItem[]>([]);
  const [pendingQueue, setPendingQueue] = useState<OfflineAttendanceItem[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequestItem[]>([]);
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [customDate, setCustomDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadHistory = useCallback(async () => {
    const queue = await getOfflineQueue();
    setPendingQueue(queue);
    const trimmedDate = customDate.trim();
    const dateFilters =
      /^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)
        ? { startDate: trimmedDate, endDate: trimmedDate }
        : getDateRangeForPeriod(period);

    try {
      const [histRes, corrRes] = await Promise.all([
        api.getAttendanceHistory(40, 0, dateFilters),
        api.getCorrectionRequests().catch(() => ({ requests: [] })),
      ]);
      setHistory(histRes.history);
      setCorrections(corrRes.requests);
      if (period === 'all' && !trimmedDate) {
        await setCacheData(HISTORY_CACHE_KEY, histRes.history);
      }
    } catch {
      const cached = await getCacheData<AttendanceHistoryItem[]>(HISTORY_CACHE_KEY);
      if (cached) setHistory(cached);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [period, customDate]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory])
  );

  const handleManualSync = async () => {
    await syncOfflineQueue();
    await loadHistory();
  };

  const pendingCorrections = corrections.filter((c) => c.status === 'pending');

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadHistory();
            }}
          />
        }
      >
        <Text style={styles.title}>Attendance History</Text>

        {/* Period & Date Filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
          {(['all', 'today', 'week', 'month'] as PeriodFilter[]).map((p) => {
            const active = period === p && !customDate.trim();
            return (
              <TouchableOpacity
                key={p}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => {
                  setCustomDate('');
                  setPeriod(p);
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {p === 'all' ? 'All' : p === 'today' ? 'Today' : p === 'week' ? '7 Days' : 'This Month'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.dateInputRow}>
          <Ionicons name="calendar-outline" size={18} color={Colors.textMuted} />
          <TextInput
            style={styles.dateInput}
            placeholder="Filter by date (YYYY-MM-DD)"
            placeholderTextColor={Colors.textMuted}
            value={customDate}
            onChangeText={setCustomDate}
          />
          {customDate ? (
            <TouchableOpacity onPress={() => setCustomDate('')}>
              <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {pendingQueue.length > 0 ? (
          <Card style={styles.offlineCard}>
            <View style={styles.offlineHeader}>
              <Ionicons name="cloud-upload" size={20} color={Colors.warning} />
              <Text style={styles.offlineTitle}>
                Pending Offline Submissions ({pendingQueue.length})
              </Text>
              <TouchableOpacity
                onPress={handleManualSync}
                disabled={!isOnline || isSyncing}
                style={styles.syncBtn}
              >
                <Text style={styles.syncBtnText}>{isSyncing ? 'Syncing...' : 'Sync Now'}</Text>
              </TouchableOpacity>
            </View>
            {pendingQueue.map((q) => (
              <Text key={q.clientSyncId} style={styles.offlineItem}>
                • {q.sessionDate} — {q.className} ({q.subjectName}) • {q.presentCount}/{q.totalStudents} P
              </Text>
            ))}
          </Card>
        ) : null}

        {pendingCorrections.length > 0 ? (
          <Card style={styles.corrCard}>
            <Text style={styles.corrTitle}>
              Pending Correction Requests ({pendingCorrections.length})
            </Text>
            {pendingCorrections.slice(0, 3).map((c) => (
              <Text key={c.id} style={styles.corrItem}>
                • {c.studentName} ({c.rollNumber}) • {c.previousStatus.toUpperCase()} →{' '}
                {c.requestedStatus.toUpperCase()} ({c.sessionDate})
              </Text>
            ))}
          </Card>
        ) : null}

        {loading && history.length === 0 ? (
          <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 40 }} />
        ) : history.length === 0 ? (
          <Card>
            <Text style={styles.empty}>No attendance records found for this filter.</Text>
          </Card>
        ) : (
          history.map((item) => {
            const pct =
              item.totalStudents > 0
                ? Math.round((item.presentCount / item.totalStudents) * 100)
                : 0;
            return (
              <TouchableOpacity
                key={item.sessionId}
                activeOpacity={0.8}
                onPress={() =>
                  router.push({
                    pathname: '/session-detail',
                    params: { sessionId: String(item.sessionId) },
                  })
                }
              >
                <Card style={styles.card}>
                  <View style={styles.topRow}>
                    <Text style={styles.subject}>
                      {item.subjectName} ({item.subjectCode})
                    </Text>
                    <Text style={styles.date}>{item.date}</Text>
                  </View>
                  <Text style={styles.classLabel}>
                    {item.className} {item.section} • {pct}% Present
                    {item.status === 'edited' ? ' • Edited' : ''}
                  </Text>

                  <View style={styles.metricsRow}>
                    <View style={styles.metricBadge}>
                      <Text style={styles.metricText}>Total: {item.totalStudents}</Text>
                    </View>
                    <View style={[styles.metricBadge, { backgroundColor: Colors.successBg }]}>
                      <Text style={[styles.metricText, { color: Colors.success }]}>
                        Present: {item.presentCount}
                      </Text>
                    </View>
                    <View style={[styles.metricBadge, { backgroundColor: Colors.dangerBg }]}>
                      <Text style={[styles.metricText, { color: Colors.danger }]}>
                        Absent: {item.absentCount}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={Colors.textMuted}
                      style={{ marginLeft: 'auto', alignSelf: 'center' }}
                    />
                  </View>
                </Card>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: { padding: 20, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.navy, marginBottom: 12 },
  filterRow: { marginBottom: 10 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 8,
  },
  chipActive: { backgroundColor: Colors.royalBlue, borderColor: Colors.royalBlue },
  chipText: { fontSize: 13, fontWeight: '600', color: Colors.navy },
  chipTextActive: { color: '#FFFFFF' },
  dateInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
    marginBottom: 14,
  },
  dateInput: { flex: 1, fontSize: 13, color: Colors.navy },
  offlineCard: {
    backgroundColor: Colors.warningBg,
    borderColor: '#FDE68A',
    marginBottom: 14,
  },
  offlineHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  offlineTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: Colors.navy },
  syncBtn: {
    backgroundColor: Colors.royalBlue,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  syncBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  offlineItem: { fontSize: 13, color: Colors.navy, marginTop: 3 },
  corrCard: {
    backgroundColor: Colors.softBlue,
    borderColor: Colors.softBlueBorder,
    marginBottom: 14,
  },
  corrTitle: { fontSize: 14, fontWeight: '700', color: Colors.navy, marginBottom: 4 },
  corrItem: { fontSize: 12, color: Colors.textSecondary, marginTop: 3 },
  card: { marginBottom: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  subject: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.navy, paddingRight: 8 },
  date: { fontSize: 12, fontWeight: '700', color: Colors.royalBlue },
  classLabel: { fontSize: 13, color: Colors.textSecondary, marginTop: 4 },
  metricsRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  metricBadge: {
    backgroundColor: Colors.softBlue,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  metricText: { fontSize: 12, fontWeight: '700', color: Colors.navy },
  empty: { textAlign: 'center', color: Colors.textMuted, fontSize: 14 },
});
