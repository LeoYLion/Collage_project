import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'smartattend_auth_token';
const USER_KEY = 'smartattend_user_profile';
const OFFLINE_QUEUE_KEY = 'smartattend_offline_attendance_queue';
const CACHE_PREFIX = 'smartattend_cache_';

export interface OfflineAttendanceItem {
  clientSyncId: string;
  lectureId: number;
  className: string;
  subjectName: string;
  sessionDate: string;
  records: { studentId: number; status: 'present' | 'absent' }[];
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  createdAt: string;
}

export async function saveToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function deleteToken(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function saveCachedUser(userJson: string): Promise<void> {
  await AsyncStorage.setItem(USER_KEY, userJson);
}

export async function getCachedUser(): Promise<string | null> {
  return AsyncStorage.getItem(USER_KEY);
}

export async function clearCachedUser(): Promise<void> {
  await AsyncStorage.removeItem(USER_KEY);
}

export async function setCacheData<T>(key: string, data: T): Promise<void> {
  await AsyncStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(data));
}

export async function getCacheData<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function getOfflineQueue(): Promise<OfflineAttendanceItem[]> {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as OfflineAttendanceItem[];
  } catch {
    return [];
  }
}

export async function enqueueOfflineAttendance(item: OfflineAttendanceItem): Promise<void> {
  const queue = await getOfflineQueue();
  const duplicate = queue.some(
    (q) => q.lectureId === item.lectureId && q.sessionDate === item.sessionDate
  );
  if (duplicate) {
    throw new Error('Attendance for this lecture and date is already queued offline.');
  }
  queue.push(item);
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export async function replaceOfflineQueue(queue: OfflineAttendanceItem[]): Promise<void> {
  await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}
