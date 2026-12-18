import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api, type AttendanceHistoryItem } from '../../src/services/api';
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

export default function AttendanceHistoryScreen() {
  const { isOnline, isSyncing, syncOfflineQueue } = useAuth();
  const [history, setHistory] = useState<AttendanceHistoryItem[]>([]);
  const [pendingQueue, setPendingQueue] = useState<OfflineAttendanceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadHistory = useCallback(async () => {
    const queue = await getOfflineQueue();
    setPendingQueue(queue);
    try {
      const res = await api.getAttendanceHistory(30, 0);
      setHistory(res.history);
      await setCacheData(HISTORY_CACHE_KEY, res.history);
    } catch {
      const cached = await getCacheData<AttendanceHistoryItem[]>(HISTORY_CACHE_KEY);
      if (cached) setHistory(cached);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory])
  );

  const handleManualSync = async () => {
    await syncOfflineQueue();
    await loadHistory();
  };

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

        {loading && history.length === 0 ? (
          <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 40 }} />
        ) : history.length === 0 ? (
          <Card>
            <Text style={styles.empty}>No attendance records found.</Text>
          </Card>
        ) : (
          history.map((item) => (
            <Card key={item.sessionId} style={styles.card}>
              <View style={styles.topRow}>
                <Text style={styles.subject}>
                  {item.subjectName} ({item.subjectCode})
                </Text>
                <Text style={styles.date}>{item.date}</Text>
              </View>
              <Text style={styles.classLabel}>
                {item.className} {item.section}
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
              </View>
            </Card>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: { padding: 20, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.navy, marginBottom: 16 },
  offlineCard: {
    backgroundColor: Colors.warningBg,
    borderColor: '#FDE68A',
    marginBottom: 16,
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
