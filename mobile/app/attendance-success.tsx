import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Card, PrimaryButton } from '../src/components/ui';
import { Colors } from '../src/theme/colors';

export default function AttendanceSuccessScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    className?: string;
    subjectName?: string;
    total?: string;
    present?: string;
    absent?: string;
    whatsappStatus?: string;
    queuedCount?: string;
    offline?: string;
  }>();

  const isOffline = params.offline === 'true';
  const total = Number(params.total || 0);
  const present = Number(params.present || 0);
  const absent = Number(params.absent || 0);
  const queuedCount = Number(params.queuedCount || 0);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <View style={[styles.iconWrap, { backgroundColor: isOffline ? Colors.warningBg : Colors.successBg }]}>
          <Ionicons
            name={isOffline ? 'cloud-offline' : 'checkmark-circle'}
            size={54}
            color={isOffline ? Colors.warning : Colors.success}
          />
        </View>

        <Text style={styles.title}>
          {isOffline ? 'Saved Offline' : 'Attendance Successfully Saved'}
        </Text>
        <Text style={styles.subtitle}>
          {params.className || 'Class'} • {params.subjectName || 'Subject'}
        </Text>

        <Card style={styles.summaryCard}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Total Students</Text>
            <Text style={styles.rowValue}>{total}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Present Students</Text>
            <Text style={[styles.rowValue, { color: Colors.success }]}>{present}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Absent Students</Text>
            <Text style={[styles.rowValue, { color: Colors.danger }]}>{absent}</Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.waBox}>
            <Ionicons name="logo-whatsapp" size={22} color="#16A34A" />
            <View style={styles.waTextWrap}>
              <Text style={styles.waTitle}>WhatsApp Notification Status</Text>
              <Text style={styles.waDesc}>
                {isOffline
                  ? 'Pending sync. Notifications will be triggered automatically when internet returns.'
                  : absent === 0
                    ? 'No absent students — no notifications required.'
                    : `${queuedCount} parent notification(s) queued for delivery (${params.whatsappStatus || 'queued'}).`}
              </Text>
            </View>
          </View>
        </Card>

        <PrimaryButton
          title="Back to Home"
          onPress={() => router.replace('/(tabs)')}
          style={styles.btn}
        />
        <PrimaryButton
          title="View Attendance History"
          variant="secondary"
          onPress={() => router.replace('/(tabs)/history')}
          style={styles.btn}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: { flex: 1, padding: 24, justifyContent: 'center' },
  iconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 18,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.navy,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 24,
  },
  summaryCard: {
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  rowLabel: {
    fontSize: 15,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  rowValue: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.navy,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
  },
  waBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.softBlue,
    padding: 12,
    borderRadius: 12,
  },
  waTextWrap: { flex: 1 },
  waTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.navy,
  },
  waDesc: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  btn: {
    marginBottom: 12,
  },
});
