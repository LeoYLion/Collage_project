import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { api, type AuthUser } from '../services/api';
import {
  clearCachedUser,
  deleteToken,
  getCachedUser,
  getOfflineQueue,
  getToken,
  replaceOfflineQueue,
  saveCachedUser,
  saveToken,
} from '../services/storage';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  isSyncing: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  syncOfflineQueue: () => Promise<number>;
  refreshPendingCount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncInProgressRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    const queue = await getOfflineQueue();
    setPendingSyncCount(queue.length);
  }, []);

  const syncOfflineQueue = useCallback(async (): Promise<number> => {
    if (syncInProgressRef.current) {
      return 0;
    }
    const queue = await getOfflineQueue();
    if (queue.length === 0) {
      setPendingSyncCount(0);
      return 0;
    }

    syncInProgressRef.current = true;
    setIsSyncing(true);
    let syncedCount = 0;
    const remaining = [];

    try {
      for (const item of queue) {
        try {
          await api.submitAttendance({
            lectureId: item.lectureId,
            sessionDate: item.sessionDate,
            clientSyncId: item.clientSyncId,
            records: item.records,
          });
          syncedCount++;
        } catch (err) {
          // Keep in queue only if network/server error; drop if 409 conflict (already submitted)
          const status = (err as { status?: number })?.status;
          if (status !== 409) {
            remaining.push(item);
          }
        }
      }

      await replaceOfflineQueue(remaining);
      setPendingSyncCount(remaining.length);
      return syncedCount;
    } finally {
      setIsSyncing(false);
      syncInProgressRef.current = false;
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const token = await getToken();
        if (token) {
          try {
            const { user: me } = await api.getMe();
            if (mounted) {
              setUser(me);
              await saveCachedUser(JSON.stringify(me));
            }
          } catch {
            // Fallback to cached user if offline
            const cached = await getCachedUser();
            if (cached && mounted) {
              setUser(JSON.parse(cached) as AuthUser);
            }
          }
        }
      } finally {
        if (mounted) {
          await refreshPendingCount();
          setLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [refreshPendingCount]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(online);
      if (online && user) {
        void syncOfflineQueue();
      }
    });
    return () => unsubscribe();
  }, [user, syncOfflineQueue]);

  const signIn = async (email: string, password: string) => {
    const res = await api.login(email.trim(), password);
    if (res.user.role !== 'teacher') {
      throw new Error('This mobile app is for Teachers. Please use a Teacher account.');
    }
    await saveToken(res.token);
    const { user: me } = await api.getMe();
    await saveCachedUser(JSON.stringify(me));
    setUser(me);
    await refreshPendingCount();
  };

  const signOut = async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors on logout
    }
    await deleteToken();
    await clearCachedUser();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isOnline,
        pendingSyncCount,
        isSyncing,
        signIn,
        signOut,
        syncOfflineQueue,
        refreshPendingCount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
