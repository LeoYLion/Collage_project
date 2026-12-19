import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import { api, type AttendanceColor, type SessionDetailResponse } from '../src/services/api';
import { Card, PrimaryButton } from '../src/components/ui';
import { Colors } from '../src/theme/colors';

function getTierColors(color: AttendanceColor) {
  if (color === 'green') return { bg: Colors.successBg, fg: Colors.success };
  if (color === 'orange') return { bg: Colors.warningBg, fg: Colors.warning };
  return { bg: Colors.dangerBg, fg: Colors.danger };
}

export default function SessionDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const sessionId = Number(params.sessionId || 0);

  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalStudent, setModalStudent] = useState<SessionDetailResponse['students'][0] | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    try {
      const data = await api.getSessionDetail(sessionId);
      setDetail(data);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to load session details');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const submitCorrection = async () => {
    if (!modalStudent || reason.trim().length < 3) {
      Alert.alert('Reason Required', 'Please enter a short reason (at least 3 characters).');
      return;
    }
    const targetStatus = modalStudent.status === 'present' ? 'absent' : 'present';
    setSubmitting(true);
    try {
      await api.createCorrectionRequest({
        sessionId,
        studentId: modalStudent.studentId,
        requestedStatus: targetStatus,
        reason: reason.trim(),
      });
      setModalStudent(null);
      setReason('');
      Alert.alert('Request Sent', 'Correction request submitted for Admin/HOD approval.');
      await loadDetail();
    } catch (err) {
      Alert.alert('Notice', err instanceof Error ? err.message : 'Could not submit correction');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={Colors.navy} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Session Details</Text>
        <View style={{ width: 60 }} />
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 48 }} />
      ) : !detail ? (
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>Session not found.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          <Card style={styles.summaryCard}>
            <Text style={styles.subjectTitle}>
              {detail.session.subjectName} ({detail.session.subjectCode})
            </Text>
            <Text style={styles.metaText}>
              {detail.session.className} {detail.session.section} • {detail.session.date}
            </Text>

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statNum}>{detail.session.totalStudents}</Text>
                <Text style={styles.statLbl}>Total</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNum, { color: Colors.success }]}>{detail.session.presentCount}</Text>
                <Text style={styles.statLbl}>Present</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNum, { color: Colors.danger }]}>{detail.session.absentCount}</Text>
                <Text style={styles.statLbl}>Absent</Text>
              </View>
              <View style={[styles.statBox, { backgroundColor: getTierColors(detail.session.color).bg }]}>
                <Text style={[styles.statNum, { color: getTierColors(detail.session.color).fg }]}>
                  {detail.session.attendancePercentage}%
                </Text>
                <Text style={styles.statLbl}>Rate</Text>
              </View>
            </View>
          </Card>

          <Text style={styles.sectionTitle}>Students & Overall Attendance</Text>
          {detail.students.map((st) => {
            const tier = getTierColors(st.color);
            const isPending = st.pendingCorrectionStatus === 'pending';
            return (
              <Card key={st.studentId} style={styles.studentCard}>
                <View style={styles.studentTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rollText}>{st.rollNumber}</Text>
                    <Text style={styles.studentName}>{st.fullName}</Text>
                  </View>
                  <View style={[styles.pctPill, { backgroundColor: tier.bg }]}>
                    <Text style={[styles.pctText, { color: tier.fg }]}>
                      {st.overallPercentage}% ({st.overallPresent}/{st.overallTotal})
                    </Text>
                  </View>
                </View>

                <View style={styles.studentBottom}>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: st.status === 'present' ? Colors.successBg : Colors.dangerBg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        { color: st.status === 'present' ? Colors.success : Colors.danger },
                      ]}
                    >
                      Marked: {st.status.toUpperCase()}
                    </Text>
                  </View>

                  {isPending ? (
                    <View style={styles.pendingChip}>
                      <Text style={styles.pendingChipText}>Correction Pending</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.correctBtn}
                      onPress={() => {
                        setReason('');
                        setModalStudent(st);
                      }}
                    >
                      <Text style={styles.correctBtnText}>Request Correction</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </Card>
            );
          })}
        </ScrollView>
      )}

      <Modal visible={Boolean(modalStudent)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <Text style={styles.modalTitle}>Request Attendance Correction</Text>
            {modalStudent ? (
              <Text style={styles.modalDesc}>
                {modalStudent.fullName} ({modalStudent.rollNumber}){'\n'}
                Change from <Text style={{ fontWeight: '800' }}>{modalStudent.status.toUpperCase()}</Text> to{' '}
                <Text style={{ fontWeight: '800', color: Colors.royalBlue }}>
                  {modalStudent.status === 'present' ? 'ABSENT' : 'PRESENT'}
                </Text>
              </Text>
            ) : null}

            <TextInput
              style={styles.reasonInput}
              placeholder="Enter reason (e.g., Lab viva, medical leave)..."
              placeholderTextColor={Colors.textMuted}
              multiline
              value={reason}
              onChangeText={setReason}
            />

            <View style={styles.modalActions}>
              <PrimaryButton
                title="Cancel"
                variant="secondary"
                onPress={() => setModalStudent(null)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                title="Submit"
                onPress={submitCorrection}
                loading={submitting}
                style={{ flex: 1 }}
              />
            </View>
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 60 },
  backText: { fontSize: 15, fontWeight: '700', color: Colors.navy },
  headerTitle: { fontSize: 17, fontWeight: '800', color: Colors.navy },
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { color: Colors.textMuted, fontSize: 15 },
  container: { padding: 16, paddingBottom: 32 },
  summaryCard: { marginBottom: 18 },
  subjectTitle: { fontSize: 17, fontWeight: '800', color: Colors.navy },
  metaText: { fontSize: 13, color: Colors.textSecondary, marginTop: 4, marginBottom: 14 },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: Colors.softBlue,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statNum: { fontSize: 17, fontWeight: '800', color: Colors.navy },
  statLbl: { fontSize: 11, fontWeight: '600', color: Colors.textSecondary, marginTop: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: Colors.navy, marginBottom: 10 },
  studentCard: { marginBottom: 10, padding: 14 },
  studentTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rollText: { fontSize: 12, fontWeight: '700', color: Colors.royalBlue },
  studentName: { fontSize: 15, fontWeight: '700', color: Colors.navy },
  pctPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  pctText: { fontSize: 12, fontWeight: '800' },
  studentBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  statusText: { fontSize: 12, fontWeight: '700' },
  pendingChip: {
    backgroundColor: Colors.warningBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  pendingChipText: { color: Colors.warning, fontSize: 12, fontWeight: '700' },
  correctBtn: {
    backgroundColor: Colors.softBlue,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.softBlueBorder,
  },
  correctBtnText: { color: Colors.royalBlue, fontSize: 12, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 41, 74, 0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Colors.navy, marginBottom: 8 },
  modalDesc: { fontSize: 14, color: Colors.textSecondary, marginBottom: 14, lineHeight: 20 },
  reasonInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 12,
    minHeight: 84,
    textAlignVertical: 'top',
    fontSize: 14,
    color: Colors.navy,
    backgroundColor: Colors.surface,
    marginBottom: 16,
  },
  modalActions: { flexDirection: 'row', gap: 10 },
});
