import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError, type ScheduleItem, type StudentItem } from '../../src/services/api';
import {
  enqueueOfflineAttendance,
  getCacheData,
  setCacheData,
} from '../../src/services/storage';
import { useAuth } from '../../src/context/AuthContext';
import { PrimaryButton } from '../../src/components/ui';
import { Colors } from '../../src/theme/colors';

const SCHEDULE_CACHE_KEY = 'teacher_schedule';

export default function TakeAttendanceScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    classId?: string;
    subjectId?: string;
    lectureId?: string;
  }>();
  const { isOnline, refreshPendingCount } = useAuth();

  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<number | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);
  const [selectedLectureId, setSelectedLectureId] = useState<number | null>(null);

  const [students, setStudents] = useState<StudentItem[]>([]);
  const [attendanceMap, setAttendanceMap] = useState<Record<number, 'present' | 'absent'>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const lastAppliedParamsRef = useRef<string>('');

  const loadSchedule = useCallback(async () => {
    setLoadingInit(true);
    try {
      const res = await api.getTeacherSchedule();
      setSchedule(res.schedule);
      await setCacheData(SCHEDULE_CACHE_KEY, res.schedule);
    } catch {
      const cached = await getCacheData<ScheduleItem[]>(SCHEDULE_CACHE_KEY);
      if (cached) setSchedule(cached);
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  // Unique classes from schedule
  const classes = useMemo(() => {
    const map = new Map<number, { classId: number; label: string }>();
    for (const item of schedule) {
      if (!map.has(item.classId)) {
        map.set(item.classId, {
          classId: item.classId,
          label: `${item.className} ${item.section}`,
        });
      }
    }
    return Array.from(map.values());
  }, [schedule]);

  // Subjects available for selectedClassId
  const subjects = useMemo(() => {
    if (!selectedClassId) return [];
    const map = new Map<number, { subjectId: number; label: string }>();
    for (const item of schedule) {
      if (item.classId === selectedClassId && !map.has(item.subjectId)) {
        map.set(item.subjectId, {
          subjectId: item.subjectId,
          label: `${item.subjectName} (${item.subjectCode})`,
        });
      }
    }
    return Array.from(map.values());
  }, [schedule, selectedClassId]);

  // Lectures available for selectedClassId + selectedSubjectId
  const lectures = useMemo(() => {
    if (!selectedClassId || !selectedSubjectId) return [];
    return schedule.filter(
      (item) => item.classId === selectedClassId && item.subjectId === selectedSubjectId
    );
  }, [schedule, selectedClassId, selectedSubjectId]);

  // Auto-select from navigation params (Home or Classes) or default to first class
  useEffect(() => {
    if (schedule.length === 0) return;
    const paramKey = `${params.classId || ''}:${params.subjectId || ''}:${params.lectureId || ''}`;
    if ((params.classId || params.subjectId || params.lectureId) && lastAppliedParamsRef.current !== paramKey) {
      lastAppliedParamsRef.current = paramKey;
      if (params.classId) setSelectedClassId(Number(params.classId));
      if (params.subjectId) setSelectedSubjectId(Number(params.subjectId));
      if (params.lectureId) setSelectedLectureId(Number(params.lectureId));
      return;
    }
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].classId);
    }
  }, [schedule, params.classId, params.subjectId, params.lectureId, classes, selectedClassId]);

  useEffect(() => {
    if (subjects.length > 0 && !subjects.some((s) => s.subjectId === selectedSubjectId)) {
      setSelectedSubjectId(subjects[0].subjectId);
    }
  }, [subjects, selectedSubjectId]);

  useEffect(() => {
    if (lectures.length > 0 && !lectures.some((l) => l.lectureId === selectedLectureId)) {
      setSelectedLectureId(lectures[0].lectureId);
    }
  }, [lectures, selectedLectureId]);

  // Load students when class changes
  useEffect(() => {
    if (!selectedClassId) {
      setStudents([]);
      return;
    }
    let active = true;
    (async () => {
      setLoadingStudents(true);
      const cacheKey = `class_students_${selectedClassId}`;
      try {
        const res = await api.getClassStudents(selectedClassId);
        if (!active) return;
        setStudents(res.students);
        await setCacheData(cacheKey, res.students);
        const initial: Record<number, 'present' | 'absent'> = {};
        for (const st of res.students) initial[st.id] = 'present';
        setAttendanceMap(initial);
      } catch {
        const cached = await getCacheData<StudentItem[]>(cacheKey);
        if (cached && active) {
          setStudents(cached);
          const initial: Record<number, 'present' | 'absent'> = {};
          for (const st of cached) initial[st.id] = 'present';
          setAttendanceMap(initial);
        }
      } finally {
        if (active) setLoadingStudents(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedClassId]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) || s.rollNumber.toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const summary = useMemo(() => {
    let present = 0;
    let absent = 0;
    for (const s of students) {
      if (attendanceMap[s.id] === 'absent') absent++;
      else present++;
    }
    return { total: students.length, present, absent };
  }, [students, attendanceMap]);

  const markAllPresent = () => {
    const next: Record<number, 'present' | 'absent'> = {};
    for (const s of students) next[s.id] = 'present';
    setAttendanceMap(next);
  };

  const setStatus = (studentId: number, status: 'present' | 'absent') => {
    setAttendanceMap((prev) => ({ ...prev, [studentId]: status }));
  };

  const handleSubmit = async () => {
    if (!selectedLectureId || students.length === 0) {
      Alert.alert('Select Lecture', 'Please select a class, subject, and lecture first.');
      return;
    }

    const activeLecture = lectures.find((l) => l.lectureId === selectedLectureId);
    const sessionDate = new Date().toISOString().slice(0, 10);
    const clientSyncId = `sync-${selectedLectureId}-${sessionDate}-${Date.now()}`;
    const records = students.map((s) => ({
      studentId: s.id,
      status: attendanceMap[s.id] || 'present',
    }));

    setSubmitting(true);
    try {
      if (!isOnline) {
        await enqueueOfflineAttendance({
          clientSyncId,
          lectureId: selectedLectureId,
          className: activeLecture ? `${activeLecture.className} ${activeLecture.section}` : 'Class',
          subjectName: activeLecture?.subjectName || 'Subject',
          sessionDate,
          records,
          totalStudents: summary.total,
          presentCount: summary.present,
          absentCount: summary.absent,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingCount();
        router.replace({
          pathname: '/attendance-success',
          params: {
            className: activeLecture ? `${activeLecture.className} ${activeLecture.section}` : 'Class',
            subjectName: activeLecture?.subjectName || 'Subject',
            total: String(summary.total),
            present: String(summary.present),
            absent: String(summary.absent),
            offline: 'true',
          },
        });
        return;
      }

      const res = await api.submitAttendance({
        lectureId: selectedLectureId,
        sessionDate,
        clientSyncId,
        records,
      });

      router.replace({
        pathname: '/attendance-success',
        params: {
          className: res.session.className || activeLecture?.className || 'Class',
          subjectName: res.session.subjectName || activeLecture?.subjectName || 'Subject',
          total: String(res.session.totalStudents),
          present: String(res.session.presentCount),
          absent: String(res.session.absentCount),
          whatsappStatus: res.whatsappStatus.status,
          queuedCount: String(res.whatsappStatus.queuedCount),
          offline: 'false',
        },
      });
    } catch (err) {
      // If network/timeout error (not a server validation/conflict ApiError), save offline automatically
      if (!(err instanceof ApiError)) {
        try {
          await enqueueOfflineAttendance({
            clientSyncId,
            lectureId: selectedLectureId,
            className: activeLecture ? `${activeLecture.className} ${activeLecture.section}` : 'Class',
            subjectName: activeLecture?.subjectName || 'Subject',
            sessionDate,
            records,
            totalStudents: summary.total,
            presentCount: summary.present,
            absentCount: summary.absent,
            createdAt: new Date().toISOString(),
          });
          await refreshPendingCount();
          router.replace({
            pathname: '/attendance-success',
            params: {
              className: activeLecture ? `${activeLecture.className} ${activeLecture.section}` : 'Class',
              subjectName: activeLecture?.subjectName || 'Subject',
              total: String(summary.total),
              present: String(summary.present),
              absent: String(summary.absent),
              offline: 'true',
            },
          });
          return;
        } catch (queueErr) {
          const qMsg = queueErr instanceof Error ? queueErr.message : 'Unable to save offline.';
          Alert.alert('Offline Save Notice', qMsg);
          return;
        }
      }
      const msg = err instanceof Error ? err.message : 'Failed to submit attendance.';
      Alert.alert('Submission Notice', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.screenTitle}>Take Attendance</Text>

        {loadingInit ? (
          <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Selectors */}
            <View style={styles.selectorGroup}>
              <Text style={styles.selectorLabel}>1. Class</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {classes.map((c) => {
                  const active = c.classId === selectedClassId;
                  return (
                    <TouchableOpacity
                      key={c.classId}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedClassId(c.classId)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {c.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.selectorLabel}>2. Subject</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {subjects.map((s) => {
                  const active = s.subjectId === selectedSubjectId;
                  return (
                    <TouchableOpacity
                      key={s.subjectId}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedSubjectId(s.subjectId)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {s.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.selectorLabel}>3. Lecture</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {lectures.map((l) => {
                  const active = l.lectureId === selectedLectureId;
                  const dayLabel = l.dayOfWeek !== undefined ? dayNames[l.dayOfWeek] : '';
                  return (
                    <TouchableOpacity
                      key={l.lectureId}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedLectureId(l.lectureId)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {dayLabel} {l.startTime}-{l.endTime}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Search & Mark All Present */}
            <View style={styles.toolsRow}>
              <View style={styles.searchWrap}>
                <Ionicons name="search" size={18} color={Colors.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search name or roll no..."
                  placeholderTextColor={Colors.textMuted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
              </View>
              <TouchableOpacity style={styles.markAllBtn} onPress={markAllPresent}>
                <Text style={styles.markAllText}>All Present</Text>
              </TouchableOpacity>
            </View>

            {/* Student List */}
            {loadingStudents ? (
              <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 24 }} />
            ) : (
              <FlatList
                data={filteredStudents}
                keyExtractor={(item) => String(item.id)}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => {
                  const status = attendanceMap[item.id] || 'present';
                  return (
                    <View style={styles.studentRow}>
                      <View style={styles.studentInfo}>
                        <Text style={styles.rollText}>{item.rollNumber}</Text>
                        <Text style={styles.studentName}>{item.fullName}</Text>
                      </View>
                      <View style={styles.toggleGroup}>
                        <TouchableOpacity
                          style={[
                            styles.toggleBtn,
                            status === 'present' ? styles.presentActive : styles.inactiveBtn,
                          ]}
                          onPress={() => setStatus(item.id, 'present')}
                        >
                          <Text
                            style={[
                              styles.toggleText,
                              status === 'present' ? styles.activeText : styles.inactiveText,
                            ]}
                          >
                            P
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.toggleBtn,
                            status === 'absent' ? styles.absentActive : styles.inactiveBtn,
                          ]}
                          onPress={() => setStatus(item.id, 'absent')}
                        >
                          <Text
                            style={[
                              styles.toggleText,
                              status === 'absent' ? styles.activeText : styles.inactiveText,
                            ]}
                          >
                            A
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                }}
              />
            )}

            {/* Bottom Summary + Submit */}
            <View style={styles.footerBar}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryText}>Total: {summary.total}</Text>
                <Text style={[styles.summaryText, { color: Colors.success }]}>
                  Present: {summary.present}
                </Text>
                <Text style={[styles.summaryText, { color: Colors.danger }]}>
                  Absent: {summary.absent}
                </Text>
              </View>
              <PrimaryButton
                title={isOnline ? 'Submit Attendance' : 'Save Attendance Offline'}
                onPress={handleSubmit}
                loading={submitting}
                disabled={students.length === 0}
              />
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 12 },
  screenTitle: { fontSize: 22, fontWeight: '800', color: Colors.navy, marginBottom: 10 },
  selectorGroup: { marginBottom: 10 },
  selectorLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: 6,
    marginBottom: 4,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 8,
  },
  chipActive: {
    backgroundColor: Colors.royalBlue,
    borderColor: Colors.royalBlue,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: Colors.navy },
  chipTextActive: { color: '#FFFFFF' },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    height: 44,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.navy },
  markAllBtn: {
    height: 44,
    paddingHorizontal: 14,
    backgroundColor: Colors.softBlue,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.softBlueBorder,
    justifyContent: 'center',
  },
  markAllText: { color: Colors.royalBlue, fontWeight: '700', fontSize: 13 },
  listContent: { paddingBottom: 16 },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    marginBottom: 8,
  },
  studentInfo: { flex: 1, paddingRight: 10 },
  rollText: { fontSize: 12, fontWeight: '700', color: Colors.royalBlue },
  studentName: { fontSize: 15, fontWeight: '700', color: Colors.navy, marginTop: 1 },
  toggleGroup: { flexDirection: 'row', gap: 8 },
  toggleBtn: {
    width: 48,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presentActive: { backgroundColor: Colors.success },
  absentActive: { backgroundColor: Colors.danger },
  inactiveBtn: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  toggleText: { fontSize: 15, fontWeight: '800' },
  activeText: { color: '#FFFFFF' },
  inactiveText: { color: Colors.textSecondary },
  footerBar: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: Colors.background,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  summaryText: { fontSize: 14, fontWeight: '700', color: Colors.navy },
});
