import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  apiClient,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
  type AdminUser,
} from '../services/api';

interface AuthContextValue {
  user: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiClient
      .get<{ user: AdminUser }>('/auth/me')
      .then((res) => {
        if (res.data.user.role !== 'admin') {
          clearStoredToken();
          setUser(null);
        } else {
          setUser(res.data.user);
        }
      })
      .catch(() => {
        clearStoredToken();
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiClient.post<{ token: string; user: AdminUser }>('/auth/login', {
      email: email.trim(),
      password,
    });
    if (res.data.user.role !== 'admin') {
      throw new Error('Access denied. Administrator or HOD account required.');
    }
    setStoredToken(res.data.token);
    setUser(res.data.user);
  };

  const logout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // ignore
    }
    clearStoredToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
