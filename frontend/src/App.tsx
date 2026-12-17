import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ModalProvider } from './context/ModalContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppLayout } from './components/layout/AppLayout';

// Helper for code-splitting named page exports cleanly
function lazyNamed<T extends Record<string, any>>(
  loader: () => Promise<T>,
  exportName: keyof T
) {
  return React.lazy(() =>
    loader().then((mod) => ({ default: mod[exportName] as React.ComponentType<any> }))
  );
}

const Landing = lazyNamed(() => import('./pages/Landing'), 'Landing');
const Login = lazyNamed(() => import('./pages/Login'), 'Login');
const SsoCallback = lazyNamed(() => import('./pages/SsoCallback'), 'SsoCallback');
const Dashboard = lazyNamed(() => import('./pages/Dashboard'), 'Dashboard');
const MyStatus = lazyNamed(() => import('./pages/MyStatus'), 'MyStatus');
const ShiftSchedule = lazyNamed(() => import('./pages/ShiftSchedule'), 'ShiftSchedule');
const JobdeskView = lazyNamed(() => import('./pages/JobdeskView'), 'JobdeskView');
const AgentDashboard = lazyNamed(() => import('./pages/AgentDashboard'), 'AgentDashboard');
const RequestsAndLeaves = lazyNamed(() => import('./pages/RequestsAndLeaves'), 'RequestsAndLeaves');
const ScheduleJobdeskMaster = lazyNamed(() => import('./pages/ScheduleJobdeskMaster'), 'ScheduleJobdeskMaster');
const EmployeeManagement = lazyNamed(() => import('./pages/EmployeeManagement'), 'EmployeeManagement');
const UserRoleAccounts = lazyNamed(() => import('./pages/UserRoleAccounts'), 'UserRoleAccounts');
const AnnouncementManagement = lazyNamed(() => import('./pages/AnnouncementManagement'), 'AnnouncementManagement');
const Logging = lazyNamed(() => import('./pages/Logging'), 'Logging');
const Reports = lazyNamed(() => import('./pages/Reports'), 'Reports');
const Analytics = lazyNamed(() => import('./pages/Analytics'), 'Analytics');
const SettingsProfile = lazyNamed(() => import('./pages/SettingsProfile'), 'SettingsProfile');

const PageLoader: React.FC = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-gray-400">
      <div className="w-7 h-7 rounded-full border-2 border-[#F9C900] border-t-transparent animate-spin" />
      <span className="text-xs font-medium">Memuat halaman...</span>
    </div>
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode; allowedRoles?: ('Admin' | 'SPV' | 'Employee')[] }> = ({
  children,
  allowedRoles
}) => {
  const { isAuthenticated, currentUser } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // Role gate checking
  if (allowedRoles && currentUser && !allowedRoles.includes(currentUser.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const getBasename = () => {
  return typeof window !== 'undefined' && window.location.pathname.startsWith('/cms')
    ? '/cms'
    : '';
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <BrowserRouter basename={getBasename()}>
        <ModalProvider>
          <AuthProvider>
            <ToastProvider>
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  {/* Default home redirects to Dashboard; Live Workspace available at /live-workspace */}
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/live-workspace" element={<Landing />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/auth/callback" element={<SsoCallback />} />

                {/* Protected App Routes */}
                <Route
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="my-status" element={<MyStatus />} />
                  <Route path="schedule" element={<ShiftSchedule />} />
                  <Route path="jobdesk" element={<JobdeskView />} />
                  <Route path="agents" element={<AgentDashboard />} />
                  
                  {/* Unified Requests & Leaves page (English title, combined workflow) */}
                  <Route path="requests" element={<RequestsAndLeaves />} />
                  <Route path="management/requests" element={<Navigate to="/requests" replace />} />
                  <Route path="management/leave" element={<Navigate to="/requests" replace />} />

                  {/* Management & Master Data with Role Gating */}
                  <Route path="management/employees" element={<EmployeeManagement />} />
                  
                  {/* Restricted for Employee: User & Role Accounts, Logging */}
                  <Route
                    path="management/users"
                    element={
                      <ProtectedRoute allowedRoles={['Admin']}>
                        <UserRoleAccounts />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/shift-master"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <ScheduleJobdeskMaster />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/jobdesk-master"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Navigate to="/management/shift-master?tab=jobdesk-master" replace />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/permissions"
                    element={
                      <ProtectedRoute allowedRoles={['Admin']}>
                        <Navigate to="/management/users?tab=permissions" replace />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/announcements"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <AnnouncementManagement />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/logging"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Logging />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/activity-logs"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Navigate to="/management/logging?tab=activity-logs" replace />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="management/schedule-history"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Navigate to="/management/logging?tab=schedule-history" replace />
                      </ProtectedRoute>
                    }
                  />

                  {/* Reports, Analytics & Profile */}
                  <Route
                    path="analytics"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Analytics />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="reports"
                    element={
                      <ProtectedRoute allowedRoles={['Admin', 'SPV']}>
                        <Reports />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="settings/profile" element={<SettingsProfile />} />
                </Route>

                {/* Catch all */}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
              </Suspense>
            </ToastProvider>
          </AuthProvider>
        </ModalProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
};

export default App;
