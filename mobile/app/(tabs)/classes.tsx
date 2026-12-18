import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { api, type TeacherClassItem } from '../../src/services/api';
import { getCacheData, setCacheData } from '../../src/services/storage';
import { Card, PrimaryButton } from '../../src/components/ui';
import { Colors } from '../../src/theme/colors';

const CLASSES_CACHE_KEY = 'teacher_classes';

export default function ClassesScreen() {
  const router = useRouter();
  const [classes, setClasses] = useState<TeacherClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadClasses = useCallback(async () => {
    try {
      const res = await api.getTeacherClasses();
      setClasses(res.classes);
      await setCacheData(CLASSES_CACHE_KEY, res.classes);
    } catch {
      const cached = await getCacheData<TeacherClassItem[]>(CLASSES_CACHE_KEY);
      if (cached) setClasses(cached);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadClasses();
    }, [loadClasses])
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadClasses();
            }}
          />
        }
      >
        <Text style={styles.title}>Assigned Classes</Text>
        {loading && classes.length === 0 ? (
          <ActivityIndicator size="large" color={Colors.royalBlue} style={{ marginTop: 40 }} />
        ) : classes.length === 0 ? (
          <Card>
            <Text style={styles.empty}>No classes assigned yet.</Text>
          </Card>
        ) : (
          classes.map((item) => (
            <Card key={item.assignmentId} style={styles.card}>
              <View style={styles.row}>
                <View style={styles.info}>
                  <Text style={styles.subjectName}>
                    {item.subjectName} ({item.subjectCode})
                  </Text>
                  <Text style={styles.meta}>
                    {item.className} {item.section} • {item.academicYear}
                  </Text>
                  <Text style={styles.studentCount}>{item.studentCount} Students</Text>
                </View>
              </View>
              <PrimaryButton
                title="Take Attendance"
                variant="secondary"
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/attendance',
                    params: {
                      classId: String(item.classId),
                      subjectId: String(item.subjectId),
                    },
                  })
                }
                style={styles.btn}
              />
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
  card: { marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  info: { flex: 1 },
  subjectName: { fontSize: 16, fontWeight: '700', color: Colors.navy },
  meta: { fontSize: 13, color: Colors.textSecondary, marginTop: 3 },
  studentCount: { fontSize: 13, fontWeight: '700', color: Colors.royalBlue, marginTop: 6 },
  btn: { height: 44, marginTop: 12 },
  empty: { textAlign: 'center', color: Colors.textMuted, fontSize: 14 },
});
