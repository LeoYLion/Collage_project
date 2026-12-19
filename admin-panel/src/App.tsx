import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import StudentsPage from './pages/StudentsPage';
import TeachersPage from './pages/TeachersPage';
import ClassesSubjectsPage from './pages/ClassesSubjectsPage';
import ReportsPage from './pages/ReportsPage';
import DefaultersPage from './pages/DefaultersPage';
import NotificationsPage from './pages/NotificationsPage';
import CorrectionsPage from './pages/CorrectionsPage';
import SettingsPage from './pages/SettingsPage';
import { LoadingState } from './components/Badges';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState message="Verifying session..." />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="students" element={<StudentsPage />} />
            <Route path="teachers" element={<TeachersPage />} />
            <Route path="classes" element={<ClassesSubjectsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="defaulters" element={<DefaultersPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="corrections" element={<CorrectionsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
