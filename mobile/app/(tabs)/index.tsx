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
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api, type TeacherDashboardResponse } from '../../src/services/api';
import { getCacheData, setCacheData } from '../../src/services/storage';
import { useAuth } from '../../src/context/AuthContext';
import { Card, PrimaryButton, StatCard } from '../../src/components/ui';
import { Colors } from '../../src/theme/colors';

const DASHBOARD_CACHE_KEY = 'teacher_dashboard';

export default function TeacherHomeScreen() {
  const { user, isOnline, pendingSyncCount, isSyncing, syncOfflineQueue } = useAuth();
  const router = useRouter();
  const [dashboard, setDashboard] = useState<TeacherDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await api.getTeacherDashboard();
      setDashboard(data);
      await setCacheData(DASHBOARD_CACHE_KEY, data);
    } catch {
      const cached = await getCacheData<TeacherDashboardResponse>(DASHBOARD_CACHE_KEY);
      if (cached) setDashboard(cached);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadDashboard();
    }, [loadDashboard])
  );

  const onRefresh = () => {
    setRefreshing(true);
    void loadDashboard();
  };

  const teacherName = dashboard?.teacher.fullName || user?.fullName || 'Teacher';
  const department = dashboard?.teacher.department || user?.profile?.department || '';
  const completedToday =
    (dashboard?.stats.todayLecturesCount ?? 0) - (dashboard?.stats.pendingAttendanceCount ?? 0);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.greeting}>{dashboard?.greeting || 'Good morning'},</Text>
            <Text style={styles.teacherName}>{teacherName}</Text>
            {department ? <Text style={styles.department}>{department} Department</Text> : null}
          </View>
          <View style={[styles.statusPill, { backgroundColor: isOnline ? Colors.successBg : Colors.warningBg }]}>
            <Ionicons
              name={isOnline ? 'wifi' : 'cloud-offline'}
              size={14}
              color={isOnline ? Colors.success : Colors.warning}
            />
            <Text style={[styles.statusText, { color: isOnline ? Colors.success : Colors.warning }]}>
              {isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
        </View>

        {/* Pending Offline Sync Banner */}
        {pendingSyncCount > 0 ? (
          <Card style={styles.syncBanner}>
            <View style={styles.syncRow}>
              <Ionicons name="cloud-upload" size={20} color={Colors.royalBlue} />
              <Text style={styles.syncText}>
                {pendingSyncCount} attendance session(s) pending sync
              </Text>
              <TouchableOpacity
                onPress={() => void syncOfflineQueue()}
                disabled={!isOnline || isSyncing}
                style={styles.syncBtn}
              >
                <Text style={styles.syncBtnText}>{isSyncing ? 'Syncing...' : 'Sync'}</Text>
              </TouchableOpacity>
            </View>
          </Card>
        ) : null}

        {/* Primary CTA: Large Take Attendance Button */}
        <PrimaryButton
          title="Take Attendance"
          onPress={() => router.push('/(tabs)/attendance')}
          style={styles.takeAttendanceBtn}
        />

        {/* Stats Row */}
        {loading && !dashboard ? (
          <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginVertical: 24 }} />
        ) : (
          <>
            <View style={styles.statsRow}>
              <StatCard
                label="Today's Classes"
                value={dashboard?.stats.todayLecturesCount ?? 0}
                accentColor={Colors.navy}
              />
              <StatCard
                label="Pending"
                value={dashboard?.stats.pendingAttendanceCount ?? 0}
                accentColor={Colors.warning}
              />
              <StatCard
                label="Completed"
                value={Math.max(completedToday, 0)}
                accentColor={Colors.success}
              />
            </View>

            {/* Today's Lecture Schedule */}
            <Text style={styles.sectionTitle}>Today&apos;s Lecture Schedule</Text>
            {dashboard?.todaySchedule.length ? (
              dashboard.todaySchedule.map((lec) => {
                const isDone = lec.sessionId !== null && lec.sessionId !== undefined;
                return (
                  <Card key={lec.lectureId} style={styles.scheduleCard}>
                    <View style={styles.scheduleRow}>
                      <View style={styles.scheduleInfo}>
                        <Text style={styles.subjectTitle}>
                          {lec.subjectName} ({lec.subjectCode})
                        </Text>
                        <Text style={styles.classMeta}>
                          {lec.className} {lec.section} • {lec.startTime} - {lec.endTime}
                          {lec.room ? ` • ${lec.room}` : ''}
                        </Text>
                      </View>
                      {isDone ? (
                        <View style={styles.doneBadge}>
                          <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
                          <Text style={styles.doneText}>Done</Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={styles.markNowBtn}
                          onPress={() =>
                            router.push({
                              pathname: '/(tabs)/attendance',
                              params: {
                                classId: String(lec.classId),
                                subjectId: String(lec.subjectId),
                                lectureId: String(lec.lectureId),
                              },
                            })
                          }
                        >
                          <Text style={styles.markNowText}>Mark</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </Card>
                );
              })
            ) : (
              <Card>
                <Text style={styles.emptyText}>No lectures scheduled for today.</Text>
              </Card>
            )}

            {/* Recently Completed */}
            <Text style={styles.sectionTitle}>Recently Completed</Text>
            {dashboard?.recentlyCompleted.length ? (
              dashboard.recentlyCompleted.map((item) => (
                <Card key={item.sessionId} style={styles.recentCard}>
                  <View style={styles.scheduleRow}>
                    <View style={styles.scheduleInfo}>
                      <Text style={styles.subjectTitle}>{item.subjectName}</Text>
                      <Text style={styles.classMeta}>
                        {item.className} {item.section} • {item.sessionDate}
                      </Text>
                    </View>
                    <View style={styles.countsPill}>
                      <Text style={styles.countsText}>
                        {item.presentCount}/{item.totalStudents} P
                      </Text>
                    </View>
                  </View>
                </Card>
              ))
            ) : (
              <Card>
                <Text style={styles.emptyText}>No attendance submitted yet.</Text>
              </Card>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: { padding: 20, paddingBottom: 32 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 18,
  },
  headerLeft: { flex: 1, paddingRight: 12 },
  greeting: { fontSize: 15, color: Colors.textSecondary, fontWeight: '600' },
  teacherName: { fontSize: 22, fontWeight: '800', color: Colors.navy, marginTop: 2 },
  department: { fontSize: 13, color: Colors.royalBlue, fontWeight: '600', marginTop: 2 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  statusText: { fontSize: 12, fontWeight: '700' },
  syncBanner: {
    backgroundColor: Colors.softBlue,
    borderColor: Colors.softBlueBorder,
    marginBottom: 14,
    padding: 12,
  },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  syncText: { flex: 1, fontSize: 13, fontWeight: '600', color: Colors.navy },
  syncBtn: {
    backgroundColor: Colors.royalBlue,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  syncBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  takeAttendanceBtn: {
    height: 58,
    marginBottom: 18,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.navy,
    marginBottom: 10,
    marginTop: 6,
  },
  scheduleCard: { marginBottom: 10, padding: 14 },
  recentCard: { marginBottom: 10, padding: 14 },
  scheduleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  scheduleInfo: { flex: 1 },
  subjectTitle: { fontSize: 15, fontWeight: '700', color: Colors.navy },
  classMeta: { fontSize: 13, color: Colors.textSecondary, marginTop: 3 },
  doneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.successBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  doneText: { fontSize: 12, fontWeight: '700', color: Colors.success },
  markNowBtn: {
    backgroundColor: Colors.royalBlue,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  markNowText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  countsPill: {
    backgroundColor: Colors.softBlue,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  countsText: { color: Colors.royalBlue, fontWeight: '700', fontSize: 13 },
  emptyText: { color: Colors.textMuted, fontSize: 14, textAlign: 'center' },
});
