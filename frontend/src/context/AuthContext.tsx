import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { apiClient } from '../api/client';
import {
  User,
  EmployeeItem,
  ShiftMasterItem,
  JobdeskItem,
  ScheduleAssignment,
  ScheduleHistoryItem,
  ActivityLogItem,
  RosterChangeRequest,
  LeaveRecord,
  NotificationItem,
  AnnouncementItem,
  SpvPermissionConfig,
  EmployeePermissionConfig,
  PageAccessLevel,
  RolePagePermissions,
  RoleAccessMatrix,
  Team,
  LocationItem,
  WorkLocation
} from '../types';
import {
  DEFAULT_ROLE_ACCESS_MATRIX,
  mergeRoleAccessMatrix
} from '../data/pagePermissions';
import {
  INITIAL_USERS,
  LOCAL_DEV_ADMIN_USER,
  INITIAL_EMPLOYEES,
  INITIAL_SHIFTS,
  INITIAL_JOBDESKS,
  INITIAL_LOCATIONS,
  INITIAL_TEAMS,
  INITIAL_SCHEDULES,
  INITIAL_REQUESTS,
  INITIAL_LEAVES,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_NOTIFICATIONS,
  INITIAL_SCHEDULE_HISTORIES,
  INITIAL_ACTIVITY_LOGS,
  INITIAL_SPV_PERMISSION,
  INITIAL_EMPLOYEE_PERMISSION
} from '../data/mockData';
import { syncDynamicStyles, isOffShiftCode } from '../utils/codeStyles';
import { getGoogleSheetsConfig, executeGoogleSheetsBackup } from '../utils/googleSheetsBackup';
import { parseLocalDate, formatLocalDateIso, expandDateRangeIso } from '../utils/dateUtils';
import { syncServerSpecialDays, getStoredHolidays, getStoredImportantDays } from '../utils/holidayUtils';
import { syncServerAgents, getStoredAgents } from '../utils/agentStorage';
import { pickUnusedAvatarColor } from '../utils/avatarColors';

export type ScheduleUndoScope = 'schedule' | 'jobdesk' | 'agent';

export interface ScheduleUndoChange {
  id: string;
  before: ScheduleAssignment | null;
  after: ScheduleAssignment | null;
}

export interface ScheduleUndoEntry {
  id: string;
  scope: ScheduleUndoScope;
  label: string;
  changes: ScheduleUndoChange[];
  createdAt: number;
}

export interface ScheduleMutationOptions {
  skipUndo?: boolean;
  undoScope?: ScheduleUndoScope;
  undoLabel?: string;
}

interface AuthContextType {
  currentUser: User | null;
  sessionId: string | null;
  isAuthenticated: boolean;
  switchUserRole: (role: 'Admin' | 'SPV' | 'Employee') => void;
  login: (emailOrUserNo: string, password?: string) => Promise<{ success: boolean; error?: string }>;
  loginWithSsoCode: (code: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<boolean>;

  // Master Data
  employees: EmployeeItem[];
  shifts: ShiftMasterItem[];
  jobdesks: JobdeskItem[];
  teams: Team[];
  locations: LocationItem[];
  spvPermissions: SpvPermissionConfig;
  employeePermissions: EmployeePermissionConfig;
  roleAccessMatrix: RoleAccessMatrix;
  getPageAccess: (pageKey: string) => PageAccessLevel;

  // Single Source of Truth Roster
  schedules: ScheduleAssignment[];
  scheduleHistories: ScheduleHistoryItem[];
  activityLogs: ActivityLogItem[];
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
  notifications: NotificationItem[];
  announcements: AnnouncementItem[];

  // Mutators & Operations
  addSchedule: (
    assignment: Omit<ScheduleAssignment, 'id'>,
    options?: ScheduleMutationOptions
  ) => { success: boolean; error?: string; record?: ScheduleAssignment };
  updateSchedule: (
    id: string,
    assignment: Partial<ScheduleAssignment>,
    options?: ScheduleMutationOptions
  ) => { success: boolean; error?: string; before?: ScheduleAssignment; after?: ScheduleAssignment };
  deleteSchedule: (id: string, options?: ScheduleMutationOptions) => boolean;
  scheduleUndoStacks: Record<ScheduleUndoScope, ScheduleUndoEntry[]>;
  undoScheduleAction: (scope: ScheduleUndoScope) => {
    success: boolean;
    label?: string;
    count?: number;
    error?: string;
  };
  publishSchedule: (targetDate?: string, targetId?: string) => { count: number };
  bulkAssignSchedule: (
    employeeIds: string[],
    dates: string[],
    shiftCode: string,
    jobdeskCode?: string,
    location?: WorkLocation
  ) => {
    success: boolean;
    count: number;
    createdCount: number;
    overwrittenCount: number;
    overwrittenEmployees: string[];
    errors: string[];
  };
  copyPreviousSchedule: (sourceRange: 'yesterday' | 'last_week', targetDate: string) => { count: number };
  autoGenerateSchedule: (startDate: string, daysCount: number) => { count: number };

  // Schedule History Deletion (Admin Only - PRD 11.3)
  deleteScheduleHistories: (filter: { dateRange?: { start: string; end: string }; employeeId?: string; all?: boolean }) => number;

  // Audit Logs (Immutable)
  addActivityLog: (action: string, entityType: ActivityLogItem['entityType'], description: string, entityId?: string) => void;

  // Shift & Jobdesk Masters
  addShift: (shift: Omit<ShiftMasterItem, 'id'>) => void;
  updateShift: (id: string, shift: Partial<ShiftMasterItem>) => void;
  deleteShift: (id: string) => { success: boolean; error?: string };
  addJobdesk: (jobdesk: Omit<JobdeskItem, 'id'>) => void;
  updateJobdesk: (id: string, jobdesk: Partial<JobdeskItem>) => void;
  deleteJobdesk: (id: string) => { success: boolean; error?: string };

  // Employee Master
  addEmployee: (employee: Omit<EmployeeItem, 'id'>) => void;
  updateEmployee: (id: string, employee: Partial<EmployeeItem>) => void;
  deleteEmployee: (id: string) => { success: boolean; error?: string };

  // Workflow: Requests & Shift Exchange
  createRequest: (req: Omit<RosterChangeRequest, 'id' | 'createdAt' | 'status' | 'replacementConsentStatus'>) => void;
  respondReplacementConsent: (requestId: string, consent: 'Accepted' | 'Rejected') => void;
  approveRequest: (requestId: string) => { success: boolean; message: string };
  cancelApproveRequest: (requestId: string, needReviewReason?: string) => { success: boolean; message: string };
  rejectRequest: (requestId: string, rejectionReason: string) => void;
  cancelRequest: (requestId: string) => void;
  deleteRequest: (requestId: string) => void;

  // Workflow: Leaves
  createLeave: (leave: Omit<LeaveRecord, 'id' | 'createdAt' | 'status'>) => void;
  approveLeave: (leaveId: string) => void;
  cancelApproveLeave: (leaveId: string, needReviewReason?: string) => { success: boolean; message: string };
  rejectLeave: (leaveId: string, rejectionReason?: string) => void;
  cancelLeave: (leaveId: string) => void;
  deleteLeave: (leaveId: string) => void;

  // Notifications & Announcements
  markNotificationAsRead: (id: string) => void;
  markAllNotificationsAsRead: () => void;
  clearNotifications: () => void;
  addAnnouncement: (ann: Omit<AnnouncementItem, 'id' | 'createdAt' | 'authorName'>) => void;
  updateAnnouncement: (id: string, ann: Partial<AnnouncementItem>) => void;
  deleteAnnouncement: (id: string) => void;
  updateSpvPermissions: (perms: Partial<SpvPermissionConfig>) => void;
  updateEmployeePermissions: (perms: Partial<EmployeePermissionConfig>) => void;
  updateRoleAccessMatrix: (role: 'Employee' | 'SPV', perms: RolePagePermissions) => void;

  // Central Database Sync
  syncToServer: () => Promise<{ success: boolean; message: string }>;
  refreshFromServer: () => Promise<void>;

  // User Management & Registration
  users: User[];
  addUser: (user: Partial<User> & { password?: string }) => User;
  updateUser: (id: string, user: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  changeOwnPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string; message?: string }>;
  updateOwnProfile: (
    data: { name: string; email: string }
  ) => Promise<{ success: boolean; error?: string; message?: string }>;
  deleteUser: (id: string) => boolean;
  register: (
    name: string,
    email: string,
    password: string,
    role?: 'Admin' | 'SPV' | 'Employee',
    employeeNo?: string,
    extra?: { nickname?: string; gender?: 'male' | 'female'; religion?: string }
  ) => Promise<{ success: boolean; error?: string; user?: User }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY_PREFIX = 'ctso_cms_clean_v1_';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 Hari / 1 Minggu (604,800,000 ms)

// Purge any legacy demo cached state from browser localStorage
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('ctso_cms_v1_') || key.startsWith('ctso_cms_demo_'))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    console.warn('Storage purge error:', e);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Local storage helper
  const loadState = <T,>(key: string, fallback: T): T => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PREFIX + key);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn(`Failed to parse storage for ${key}`, e);
    }
    return fallback;
  };

  // Debounced localStorage writer to prevent main-thread UI stutters on low-end devices
  const pendingSavesRef = useRef<Map<string, { data: any; timer: ReturnType<typeof setTimeout> }>>(new Map());

  const flushPendingSaves = useCallback(() => {
    pendingSavesRef.current.forEach((entry, key) => {
      clearTimeout(entry.timer);
      try {
        localStorage.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(entry.data));
      } catch (e) {
        console.warn(`Failed to flush storage for ${key}`, e);
      }
    });
    pendingSavesRef.current.clear();
  }, []);

  useEffect(() => {
    window.addEventListener('beforeunload', flushPendingSaves);
    return () => {
      window.removeEventListener('beforeunload', flushPendingSaves);
      flushPendingSaves();
    };
  }, [flushPendingSaves]);

  const saveState = useCallback((key: string, data: any) => {
    const existing = pendingSavesRef.current.get(key);
    if (existing) {
      clearTimeout(existing.timer);
    }
    const timer = setTimeout(() => {
      pendingSavesRef.current.delete(key);
      try {
        localStorage.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(data));
      } catch (e) {
        console.warn(`Failed to save storage for ${key}`, e);
      }
    }, 350);
    pendingSavesRef.current.set(key, { data, timer });
  }, []);

  // State initialization: Check if active session exists and is still within 12 hours
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const savedUserStr = localStorage.getItem(STORAGE_KEY_PREFIX + 'user');
      const sessionExpiryStr = localStorage.getItem(STORAGE_KEY_PREFIX + 'session_expires_at');
      if (savedUserStr && sessionExpiryStr) {
        const expiresAt = parseInt(sessionExpiryStr, 10);
        if (!isNaN(expiresAt) && Date.now() < expiresAt) {
          return JSON.parse(savedUserStr);
        }
      }
    } catch (e) {
      console.warn('Session check failed', e);
    }
    // Default null: User must log in first!
    return null;
  });
  // Deduplicate employees that share the same id, employeeNo, or name (merging non-empty fields)
  const dedupeEmployees = useCallback((list: EmployeeItem[]): EmployeeItem[] => {
    const result: EmployeeItem[] = [];
    for (const emp of list) {
      const cleanNo = (emp.employeeNo || '').trim().toLowerCase();
      const cleanName = (emp.name || '').trim().toLowerCase();
      const existingIdx = result.findIndex(
        (e) =>
          (emp.id && e.id === emp.id) ||
          (cleanNo && (e.employeeNo || '').trim().toLowerCase() === cleanNo) ||
          (cleanName && (e.name || '').trim().toLowerCase() === cleanName)
      );
      if (existingIdx >= 0) {
        const prev = result[existingIdx];
        result[existingIdx] = {
          ...prev,
          ...emp,
          email: emp.email || prev.email,
          nickname: emp.nickname || prev.nickname || '',
          gender: emp.gender || prev.gender || 'male',
          religion: emp.religion ?? prev.religion ?? '',
          level: emp.level || prev.level || 'Junior'
        };
      } else {
        result.push(emp);
      }
    }
    return result;
  }, []);

  // Deduplicate users that share the same id, email, employeeId, or (userId + name)
  const dedupeUsers = useCallback((list: User[], empList: EmployeeItem[] = []): User[] => {
    const result: User[] = [];
    const empEmails = new Set(
      empList.map((e) => (e.email || '').trim().toLowerCase()).filter(Boolean)
    );
    for (const u of list) {
      const cleanEmail = (u.email || '').trim().toLowerCase();
      const cleanName = (u.name || '').trim().toLowerCase();
      const cleanUid = (u.userId || '').trim().toLowerCase();
      const existingIdx = result.findIndex(
        (x) =>
          (u.id && x.id === u.id) ||
          (cleanEmail && (x.email || '').trim().toLowerCase() === cleanEmail) ||
          (u.employeeId && x.employeeId && x.employeeId === u.employeeId) ||
          (cleanName && cleanUid && (x.name || '').trim().toLowerCase() === cleanName && (x.userId || '').trim().toLowerCase() === cleanUid)
      );
      if (existingIdx >= 0) {
        const prev = result[existingIdx];
        const prevEmail = (prev.email || '').trim().toLowerCase();
        const preferNewEmail =
          (cleanEmail && empEmails.has(cleanEmail) && !empEmails.has(prevEmail)) ||
          (!prevEmail && Boolean(cleanEmail));
        result[existingIdx] = {
          ...prev,
          ...u,
          email: preferNewEmail ? u.email : prev.email || u.email,
          password: u.password || prev.password,
          lastLogin: u.lastLogin || prev.lastLogin || ''
        };
      } else {
        result.push(u);
      }
    }
    return result;
  }, []);

  const [employees, setEmployees] = useState<EmployeeItem[]>(() =>
    dedupeEmployees(loadState<EmployeeItem[]>('employees', INITIAL_EMPLOYEES))
  );
  const [users, setUsers] = useState<User[]>(() => {
    const cleaned = loadState<User[]>('users', INITIAL_USERS).filter(
      (u) => !(u.email || '').trim().toLowerCase().endsWith('@ctso.net')
    );
    if (import.meta.env.DEV) {
      const idx = cleaned.findIndex(
        (u) => (u.email || '').trim().toLowerCase() === LOCAL_DEV_ADMIN_USER.email
      );
      if (idx === -1) {
        cleaned.unshift(LOCAL_DEV_ADMIN_USER);
      } else if (!(cleaned[idx] as any).password) {
        cleaned[idx] = {
          ...cleaned[idx],
          role: 'Admin',
          status: 'active',
          password: LOCAL_DEV_ADMIN_USER.password
        };
      }
    }
    return dedupeUsers(cleaned);
  });
  const [sessionId] = useState<string>(() => 'sess_wita_' + Math.random().toString(36).substring(2, 10));
  const [shifts, setShifts] = useState<ShiftMasterItem[]>(() =>
    loadState<ShiftMasterItem[]>('shifts', INITIAL_SHIFTS).filter(
      (s) => s.code !== 'Middle' && s.name !== 'Mid-Day Flex'
    )
  );
  const sortJobdesksByCode = (list: JobdeskItem[]): JobdeskItem[] =>
    [...list].sort((a, b) =>
      (a.code || '').localeCompare(b.code || '', undefined, { numeric: true, sensitivity: 'base' })
    );

  const [jobdesks, setJobdesks] = useState<JobdeskItem[]>(() =>
    sortJobdesksByCode(loadState<JobdeskItem[]>('jobdesks', INITIAL_JOBDESKS))
  );
  const [teams] = useState<Team[]>(INITIAL_TEAMS);
  const [locations] = useState<LocationItem[]>(INITIAL_LOCATIONS);
  const [spvPermissions, setSpvPermissions] = useState<SpvPermissionConfig>(() =>
    loadState<SpvPermissionConfig>('spv_permissions', INITIAL_SPV_PERMISSION)
  );
  const [employeePermissions, setEmployeePermissions] = useState<EmployeePermissionConfig>(() =>
    loadState<EmployeePermissionConfig>('employee_permissions', INITIAL_EMPLOYEE_PERMISSION)
  );
  const [roleAccessMatrix, setRoleAccessMatrix] = useState<RoleAccessMatrix>(() =>
    mergeRoleAccessMatrix(loadState<Partial<RoleAccessMatrix>>('role_access_matrix', DEFAULT_ROLE_ACCESS_MATRIX))
  );

  const [schedules, setSchedules] = useState<ScheduleAssignment[]>(() => {
    const loaded = loadState<ScheduleAssignment[]>('schedules', INITIAL_SCHEDULES);
    return loaded.map((s) => ({
      ...s,
      publicationStatus: 'Published' as const
    }));
  });
  const [scheduleUndoStacks, setScheduleUndoStacks] = useState<
    Record<ScheduleUndoScope, ScheduleUndoEntry[]>
  >({
    schedule: [],
    jobdesk: [],
    agent: []
  });
  const pushScheduleUndo = useCallback(
    (scope: ScheduleUndoScope, label: string, changes: ScheduleUndoChange[]) => {
      if (changes.length === 0) return;
      const entry: ScheduleUndoEntry = {
        id: `undo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        scope,
        label,
        changes,
        createdAt: Date.now()
      };
      setScheduleUndoStacks((prev) => ({
        ...prev,
        [scope]: [entry, ...prev[scope]].slice(0, 20)
      }));
    },
    []
  );
  const [scheduleHistories, setScheduleHistories] = useState<ScheduleHistoryItem[]>(() =>
    loadState<ScheduleHistoryItem[]>('schedule_histories', INITIAL_SCHEDULE_HISTORIES)
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>(() =>
    loadState<ActivityLogItem[]>('activity_logs', INITIAL_ACTIVITY_LOGS)
  );
  const [requests, setRequests] = useState<RosterChangeRequest[]>(() =>
    loadState<RosterChangeRequest[]>('requests', INITIAL_REQUESTS)
  );
  const [leaves, setLeaves] = useState<LeaveRecord[]>(() =>
    loadState<LeaveRecord[]>('leaves', INITIAL_LEAVES)
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    loadState<NotificationItem[]>('notifications', INITIAL_NOTIFICATIONS)
  );
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(() =>
    loadState<AnnouncementItem[]>('announcements', INITIAL_ANNOUNCEMENTS)
  );

  // Auto-sync back to localStorage on change (Secure: Plaintext passwords are never saved to localStorage)
  useEffect(() => {
    if (currentUser) {
      const { password, ...sanitizedUser } = currentUser as any;
      saveState('user', sanitizedUser);
    } else {
      try {
        localStorage.removeItem(STORAGE_KEY_PREFIX + 'user');
        localStorage.removeItem(STORAGE_KEY_PREFIX + 'session_expires_at');
        localStorage.removeItem('ctso_cms_token');
        localStorage.removeItem('ctso_cms_sso');
      } catch (e) {}
    }
  }, [currentUser]);

  useEffect(() => {
    const sanitizedUsers = users.map((u: any) => {
      const { password, ...safeUser } = u;
      return safeUser;
    });
    saveState('users', sanitizedUsers);
  }, [users]);
  useEffect(() => saveState('employees', employees), [employees]);
  useEffect(() => {
    saveState('shifts', shifts);
    syncDynamicStyles(shifts, jobdesks);
  }, [shifts, jobdesks]);
  useEffect(() => {
    saveState('jobdesks', jobdesks);
    syncDynamicStyles(shifts, jobdesks);
  }, [shifts, jobdesks]);
  useEffect(() => saveState('schedules', schedules), [schedules]);
  useEffect(() => saveState('schedule_histories', scheduleHistories), [scheduleHistories]);
  useEffect(() => saveState('activity_logs', activityLogs), [activityLogs]);
  useEffect(() => saveState('requests', requests), [requests]);
  useEffect(() => saveState('leaves', leaves), [leaves]);
  useEffect(() => saveState('notifications', notifications), [notifications]);
  useEffect(() => saveState('announcements', announcements), [announcements]);
  useEffect(() => saveState('spv_permissions', spvPermissions), [spvPermissions]);
  useEffect(() => saveState('employee_permissions', employeePermissions), [employeePermissions]);
  useEffect(() => saveState('role_access_matrix', roleAccessMatrix), [roleAccessMatrix]);

  // Auto-purge orphaned schedule assignments (assignments belonging to deleted or non-existent employees)
  useEffect(() => {
    if (employees.length === 0) return;
    const validIds = new Set<string>();
    employees.forEach((e) => {
      if (e.id) validIds.add(e.id);
      if (e.employeeNo) validIds.add(e.employeeNo);
    });
    setSchedules((prev) => {
      const filtered = prev.filter(
        (s) => validIds.has(s.employeeId) || (s.employeeCode && validIds.has(s.employeeCode))
      );
      if (filtered.length !== prev.length) {
        return filtered;
      }
      return prev;
    });
  }, [employees]);

  // Central Database Sync Function (Upload local to PostgreSQL)
  const syncToServer = useCallback(async (): Promise<{ success: boolean; message: string }> => {
    try {
      const isUp = await apiClient.isBackendAvailable();
      if (!isUp) {
        return { success: false, message: 'Server backend tidak dapat dihubungi.' };
      }
      const res = await apiClient.post<any>('/sync/push', {
        employees,
        shifts,
        jobdesks,
        schedules,
        announcements
      });
      if (res.success) {
        return { success: true, message: 'Data berhasil disinkronkan ke PostgreSQL database server!' };
      }
      return { success: false, message: res.error || 'Gagal sinkronisasi data.' };
    } catch (e: any) {
      return { success: false, message: e.message || 'Terjadi kesalahan sinkronisasi.' };
    }
  }, [employees, shifts, jobdesks, schedules, announcements]);

  // Throttled Central Database Synchronization (prevents thundering herd while keeping data fresh)
  const lastSyncTsRef = useRef<number>(0);
  const lastSyncEtagRef = useRef<string | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const syncWithServer = useCallback(async (force = false) => {
    if (isSyncingRef.current) return;
    try {
      const token = localStorage.getItem('ctso_cms_token');
      const savedUser = localStorage.getItem(STORAGE_KEY_PREFIX + 'user');
      if (!token && !savedUser) return;

      const now = Date.now();
      if (!force && now - lastSyncTsRef.current < 8000) {
        return;
      }

      isSyncingRef.current = true;
      const pulled = await apiClient.getWithEtag<any>(
        '/sync/pull',
        force ? null : lastSyncEtagRef.current,
        null
      );
      if (pulled.status === 304) {
        lastSyncTsRef.current = Date.now();
        return;
      }
      if (pulled.etag) {
        lastSyncEtagRef.current = pulled.etag;
      }
      const res = pulled.data;
      if (res && res.success) {
        lastSyncTsRef.current = Date.now();
        const serverEmps = Array.isArray(res.employees) ? res.employees : [];
        const serverSchedules = Array.isArray(res.schedules) ? res.schedules : null;
        const localEmps = loadState<EmployeeItem[]>('employees', []);

        // Sync server central records into local state
        const mergedEmps: EmployeeItem[] =
          serverEmps.length > 0
            ? dedupeEmployees(
                serverEmps.map((se: any) => {
                  const localEmpMap = new Map(localEmps.map((le) => [le.id, le]));
                  const localMatch =
                    localEmpMap.get(se.id) ||
                    localEmps.find((le) => le.employeeNo === se.employeeNo);
                  return {
                    ...localMatch,
                    ...se,
                    teamId: undefined,
                    teamName: undefined,
                    nickname: se.nickname ?? localMatch?.nickname ?? '',
                    gender: se.gender || localMatch?.gender || 'male',
                    religion: se.religion ?? localMatch?.religion ?? '',
                    level: se.level || localMatch?.level || 'Junior',
                    avatarColor: se.avatarColor || localMatch?.avatarColor || undefined
                  };
                })
              )
            : dedupeEmployees(localEmps);

        // Sync users from backend authoritatively (prevent stale local emails from duplicating active users)
        if (res.users && Array.isArray(res.users) && res.users.length > 0) {
          setUsers((prev) => {
            const nextUsers: User[] = res.users
              .filter((su: any) => Boolean((su.email || '').trim()))
              .map((su: any) => {
                const email = (su.email || '').trim().toLowerCase();
                const empIdVal = (su.employeeId || '').trim().toLowerCase();
                const existing = prev.find(
                  (u) =>
                    (su.id && u.id === su.id) ||
                    (u.email || '').trim().toLowerCase() === email ||
                    (empIdVal && (u.userId || '').trim().toLowerCase() === empIdVal)
                );
                return {
                  id: su.id || existing?.id || 'usr_' + Date.now(),
                  userId: su.employeeId || existing?.userId || 'CTSO-ADMIN',
                  employeeId: su.employeeId || existing?.employeeId,
                  name: su.name || existing?.name || 'User',
                  email: su.email,
                  role: su.role || existing?.role || 'Employee',
                  status: su.status || existing?.status || 'active',
                  avatarText: (su.name || 'U').substring(0, 2).toUpperCase(),
                  password: existing?.password,
                  createdAt: su.createdAt || existing?.createdAt || new Date().toISOString(),
                  lastLogin: su.lastLogin || existing?.lastLogin || ''
                };
              });
            const cleaned = dedupeUsers(nextUsers, mergedEmps);
            saveState('users', cleaned);
            return cleaned;
          });
        }

        if (serverEmps.length > 0) {
          setEmployees(mergedEmps);
          saveState('employees', mergedEmps);
        }
        if (serverSchedules !== null) {
          setSchedules(serverSchedules);
          saveState('schedules', serverSchedules);
        }
        if (Array.isArray(res.shifts) && res.shifts.length > 0) {
          const cleanShifts = res.shifts.filter(
            (s: any) => s.code !== 'Middle' && s.name !== 'Mid-Day Flex'
          );
          setShifts(cleanShifts);
          saveState('shifts', cleanShifts);
        }
        if (Array.isArray(res.jobdesks) && res.jobdesks.length > 0) {
          const sortedJds = sortJobdesksByCode(res.jobdesks);
          setJobdesks(sortedJds);
          saveState('jobdesks', sortedJds);
        }
        if (Array.isArray(res.announcements)) {
          const normalizedAnns: AnnouncementItem[] = res.announcements.map((a: any) => ({
            ...a,
            publishDate:
              a.publishDate ||
              (a.createdAt ? String(a.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10)),
            targetType: a.targetType || 'all',
            targetTeamIds: a.targetTeamIds || []
          }));
          setAnnouncements(normalizedAnns);
          saveState('announcements', normalizedAnns);
        }
        if (Array.isArray(res.requests)) {
          setRequests(res.requests);
          saveState('requests', res.requests);
        }
        if (Array.isArray(res.leaves)) {
          setLeaves(res.leaves);
          saveState('leaves', res.leaves);
        }
        if (Array.isArray(res.activityLogs)) {
          const cappedActivityLogs = res.activityLogs.slice(0, 1000);
          setActivityLogs(cappedActivityLogs);
          saveState('activity_logs', cappedActivityLogs);
        }
        if (Array.isArray(res.scheduleHistories)) {
          const cappedHistories = res.scheduleHistories.slice(0, 1000);
          setScheduleHistories(cappedHistories);
          saveState('schedule_histories', cappedHistories);
        }
        if (res.holidays || res.importantDays) {
          syncServerSpecialDays(
            res.holidays && typeof res.holidays === 'object' ? res.holidays : {},
            res.importantDays && typeof res.importantDays === 'object' ? res.importantDays : {}
          );
        }
        if (Array.isArray(res.customAgents)) {
          syncServerAgents(res.customAgents);
        }
      }
    } catch (err) {
      console.warn('Auto sync failed:', err);
    } finally {
      isSyncingRef.current = false;
    }
  }, []);

  // Initial Sync on mount/session restore + focus/visibility/online + lightweight 20s polling while visible
  useEffect(() => {
    if (!currentUser) return;

    syncWithServer(true);

    const handleFocus = () => {
      syncWithServer(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncWithServer(false);
      }
    };
    const handleOnline = () => {
      syncWithServer(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncWithServer(false);
      }
    }, 20000);

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [currentUser?.id, syncWithServer]);

  // Note: Automatic full-table /sync/push on state change was intentionally removed
  // to prevent lost-update race conditions and DB lock contention when multiple users
  // access the system simultaneously. Granular REST endpoints handle persistence,
  // while manual syncToServer() remains available for Admin/SPV.

  // Automated Google Sheets Backup Scheduler (Default every 1 hour / 60 mins)
  useEffect(() => {
    const checkAndRunBackup = () => {
      const cfg = getGoogleSheetsConfig();
      if (!cfg.enabled || !cfg.sheetUrl.trim()) return;
      const intervalMs = (cfg.intervalMinutes || 60) * 60 * 1000;
      const lastTs = cfg.lastBackupTimestamp || 0;
      if (Date.now() - lastTs >= intervalMs) {
        executeGoogleSheetsBackup({
          schedules,
          employees,
          shifts,
          jobdesks,
          requests,
          leaves,
          announcements,
          holidays: getStoredHolidays(),
          importantDays: getStoredImportantDays(),
          customAgents: getStoredAgents()
        });
      }
    };

    const timer = setInterval(checkAndRunBackup, 60 * 1000); // check every 1 minute
    window.addEventListener('cms_gsheets_config_updated', checkAndRunBackup);
    return () => {
      clearInterval(timer);
      window.removeEventListener('cms_gsheets_config_updated', checkAndRunBackup);
    };
  }, [schedules, employees, shifts, jobdesks, requests, leaves, announcements]);

  // WITA Formatted Date Helper
  const getNowWITAString = useCallback(() => {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Makassar'
    }).format(new Date()) + ' WITA';
  }, []);

  // Immutable Activity Logger (PRD Section 11.1)
  const addActivityLog = useCallback(
    (action: string, entityType: ActivityLogItem['entityType'], description: string, entityId?: string) => {
      const now = Date.now();
      const newLog: ActivityLogItem = {
        id: `act_${now}_${Math.random().toString(36).substring(2, 6)}`,
        actorUserId: currentUser?.id || 'sys',
        actorName: currentUser?.name || 'Sistem',
        actorRole: currentUser?.role || 'Admin',
        teamId: currentUser?.teamId,
        teamName: currentUser?.teamName,
        action,
        entityType,
        entityId,
        description,
        ipAddress: '192.168.10.45',
        status: 'Success',
        createdAt: getNowWITAString(),
        timestamp: now
      };
      setActivityLogs((prev) => [newLog, ...prev].slice(0, 1000));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/activity-logs', {
            id: newLog.id,
            user_name: newLog.actorName,
            user_role: newLog.actorRole,
            action: newLog.action,
            details: newLog.description,
            ip_address: newLog.ipAddress
          }).catch((e) => console.warn('Failed to persist activity log', e));
        }
      });
    },
    [currentUser, getNowWITAString]
  );

  // Push Notification helper (PRD Section 10.2)
  const pushNotification = useCallback(
    (
      title: string,
      message: string,
      type: NotificationItem['type'] = 'system',
      targetRole: NotificationItem['targetRole'] = 'all',
      targetUserId?: string,
      linkPath?: string
    ) => {
      const newNotif: NotificationItem = {
        id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title,
        message,
        type,
        targetRole,
        targetUserId,
        linkPath,
        isRead: false,
        createdAt: getNowWITAString(),
        timestamp: Date.now()
      };
      setNotifications((prev) => [newNotif, ...prev]);
    },
    [getNowWITAString]
  );

  // Role Switcher for persona testing
  const switchUserRole = useCallback(
    (role: 'Admin' | 'SPV' | 'Employee') => {
      if (role === 'Admin') {
        const adminUser = INITIAL_USERS[0];
        setCurrentUser(adminUser);
        addActivityLog('SWITCH_ROLE', 'auth', `Pengguna beralih mode profil ke Admin (${adminUser.name})`);
        return;
      }
      const emp = employees.find((e) => e.role === role);
      if (emp) {
        const userObj: User = {
          id: 'usr_' + emp.id,
          userId: emp.employeeNo,
          employeeId: emp.id,
          name: emp.name,
          email: emp.email,
          role: emp.role,
          status: emp.status,
          teamId: emp.teamId,
          teamName: emp.teamName,
          department: 'Operations',
          avatarText: emp.avatarText,
          createdAt: new Date().toISOString(),
          lastLogin: 'Active Now'
        };
        setCurrentUser(userObj);
        addActivityLog('SWITCH_ROLE', 'auth', `Pengguna beralih mode profil ke ${role} (${userObj.name})`);
      } else {
        const fallbackUser: User = {
          id: 'usr_' + role.toLowerCase(),
          userId: `CTSO-${role.toUpperCase()}`,
          name: `${role} User`,
          email: `${role.toLowerCase()}@local.invalid`,
          role: role,
          status: 'active',
          avatarText: role.substring(0, 2).toUpperCase(),
          createdAt: new Date().toISOString(),
          lastLogin: 'Active Now'
        };
        setCurrentUser(fallbackUser);
        addActivityLog('SWITCH_ROLE', 'auth', `Pengguna beralih mode profil ke ${role}`);
      }
    },
    [employees, addActivityLog]
  );

  // User Management & Registration Functions
  const addUser = useCallback(
    (userData: Partial<User> & { password?: string }) => {
      const newId = userData.id || `usr_${Date.now()}`;
      const initials = (userData.name || 'User')
        .trim()
        .split(' ')
        .map((w) => w[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();

      const resolvedPassword =
        userData.password && userData.password.length >= 8 ? userData.password : 'admin123';

      const newUser: User = {
        id: newId,
        userId: userData.userId || `CTSO-${Math.floor(1000 + Math.random() * 9000)}`,
        employeeId: userData.employeeId,
        name: userData.name || 'User',
        email: userData.email?.trim().toLowerCase() || '',
        role: userData.role || 'Employee',
        status: userData.status || 'active',
        avatarText: initials,
        createdAt: new Date().toISOString(),
        lastLogin: 'Belum pernah login',
        password: resolvedPassword
      };

      setUsers((prev) => [newUser, ...prev.filter((u) => u.id !== newUser.id && u.email.toLowerCase() !== newUser.email.toLowerCase())]);

      // Asynchronously persist to backend PostgreSQL and reconcile server UUID
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp && newUser.email) {
          apiClient.post<{ success: boolean; user?: { id: string } }>('/auth/users', {
            name: newUser.name,
            email: newUser.email,
            password: resolvedPassword,
            role: newUser.role,
            status: newUser.status,
            employee_id: newUser.userId || newUser.employeeId
          }).then((res) => {
            const backendId = res.data?.user?.id;
            if (res.success && backendId && backendId !== newId) {
              setUsers((prev) =>
                prev.map((u) => (u.id === newId ? { ...u, id: backendId } : u))
              );
            }
          }).catch((e) => console.warn('Failed to sync user to backend', e));
        }
      });

      addActivityLog('CREATE_USER', 'auth', `Akun baru ${newUser.name} (${newUser.email}) dibuat dengan role ${newUser.role}`);
      return newUser;
    },
    [addActivityLog]
  );

  const updateUser = useCallback(
    async (id: string, updatedData: Partial<User>): Promise<{ success: boolean; error?: string }> => {
      const prevUser = users.find((u) => u.id === id);
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, ...updatedData } : u))
      );

      // Keep logged-in session user in sync
      setCurrentUser((prev) =>
        prev && prev.id === id ? { ...prev, ...updatedData } : prev
      );

      // Bidirectional sync: if any shared field (userId/Employee ID, name, email, role, status) changed, sync linked Employee & Schedules
      const targetEmpId = updatedData.employeeId || prevUser?.employeeId;
      const prevEmailLower = (prevUser?.email || '').trim().toLowerCase();
      const prevNameLower = (prevUser?.name || '').trim().toLowerCase();
      const linkedEmp = employees.find(
        (e) =>
          (targetEmpId && (e.id === targetEmpId || e.employeeNo === targetEmpId)) ||
          (prevEmailLower && (e.email || '').trim().toLowerCase() === prevEmailLower) ||
          (prevNameLower && (e.name || '').trim().toLowerCase() === prevNameLower)
      );

      if (
        linkedEmp &&
        (updatedData.userId ||
          updatedData.name ||
          updatedData.email ||
          updatedData.role ||
          updatedData.status)
      ) {
        const nextEmpNo = updatedData.userId?.trim() || linkedEmp.employeeNo;
        const nextEmpName = updatedData.name?.trim() || linkedEmp.name;
        const nextEmpEmail = updatedData.email?.trim().toLowerCase() || linkedEmp.email;
        const nextEmpRole = (updatedData.role || linkedEmp.role) as EmployeeItem['role'];
        const nextEmpStatus =
          updatedData.status === 'active'
            ? 'active'
            : updatedData.status === 'inactive' || updatedData.status === 'pending'
              ? 'inactive'
              : linkedEmp.status;
        const nextAvatar = nextEmpName
          .split(' ')
          .map((w) => w[0])
          .join('')
          .substring(0, 2)
          .toUpperCase();

        const empChanged =
          nextEmpNo !== linkedEmp.employeeNo ||
          nextEmpName !== linkedEmp.name ||
          nextEmpEmail !== linkedEmp.email ||
          nextEmpRole !== linkedEmp.role ||
          nextEmpStatus !== linkedEmp.status;

        if (empChanged) {
          setEmployees((prev) =>
            prev.map((e) =>
              e.id === linkedEmp.id
                ? {
                    ...e,
                    employeeNo: nextEmpNo,
                    name: nextEmpName,
                    email: nextEmpEmail,
                    role: nextEmpRole,
                    status: nextEmpStatus,
                    avatarText: nextAvatar
                  }
                : e
            )
          );
          if (nextEmpNo !== linkedEmp.employeeNo || nextEmpName !== linkedEmp.name) {
            setSchedules((prev) =>
              prev.map((s) =>
                s.employeeId === linkedEmp.id ||
                s.employeeCode === linkedEmp.employeeNo ||
                s.employeeId === linkedEmp.employeeNo
                  ? { ...s, employeeCode: nextEmpNo, employeeName: nextEmpName }
                  : s
              )
            );
          }
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.put(`/employees/${linkedEmp.id}`, {
                employee_no: nextEmpNo,
                name: nextEmpName,
                email: nextEmpEmail,
                role: nextEmpRole,
                status: nextEmpStatus
              }).catch((e) => console.warn('Failed to sync employee from user update', e));
            }
          });
        }
      }

      if (
        updatedData.name ||
        updatedData.email ||
        updatedData.role ||
        updatedData.userId ||
        updatedData.status
      ) {
        apiClient.isBackendAvailable().then((isUp) => {
          if (isUp) {
            apiClient.put(`/auth/users/${id}`, {
              name: updatedData.name?.trim(),
              email: updatedData.email?.trim().toLowerCase(),
              role: updatedData.role,
              employee_id: updatedData.userId?.trim(),
              status: updatedData.status
            }).catch((e) => console.warn('Failed to update user profile on backend', e));
          }
        });
      }

      if (updatedData.password) {
        const isUp = await apiClient.isBackendAvailable(true);
        if (isUp) {
          const token = localStorage.getItem('ctso_cms_token');
          if (!token) {
            return {
              success: false,
              error: 'Sesi login Admin tidak memiliki token server. Silakan Logout lalu Login ulang sebagai Admin.'
            };
          }
          const res = await apiClient.put<{ success: boolean; user?: { id: string; email: string } }>(
            `/auth/users/${id}/password`,
            {
              new_password: updatedData.password,
              email: (updatedData.email || prevUser?.email || '').trim().toLowerCase() || undefined,
              name: (updatedData.name || prevUser?.name || '').trim() || undefined,
              role: updatedData.role || prevUser?.role || 'Employee',
              employee_id: updatedData.userId || prevUser?.userId || linkedEmp?.employeeNo || undefined
            }
          );
          if (!res.success) {
            return {
              success: false,
              error: res.error || 'Gagal memperbarui password di server.'
            };
          }
          const backendId = res.data?.user?.id;
          if (backendId && backendId !== id) {
            setUsers((prev) =>
              prev.map((u) => (u.id === id ? { ...u, id: backendId } : u))
            );
          }
        }
      }
      if (prevUser?.status === 'pending' && updatedData.status === 'active') {
        addActivityLog(
          'APPROVE_USER',
          'auth',
          `Akun ${prevUser.name} (${prevUser.email}) disetujui (ACC) oleh Admin dan kini aktif`
        );
      } else {
      addActivityLog('UPDATE_USER', 'auth', `Data akun ID ${id} diperbarui`);
      }
      return { success: true };
    },
    [users, employees, addActivityLog]
  );

  const changeOwnPassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ success: boolean; error?: string; message?: string }> => {
      if (!currentUser) {
        return { success: false, error: 'Sesi pengguna tidak ditemukan. Silakan login ulang.' };
      }
      if (!currentPassword) {
        return { success: false, error: 'Masukkan password saat ini.' };
      }
      if (!newPassword || newPassword.length < 8) {
        return { success: false, error: 'Password baru minimal 8 karakter.' };
      }

      const isUp = await apiClient.isBackendAvailable(true);
      if (isUp) {
        const token = localStorage.getItem('ctso_cms_token');
        if (!token) {
          return {
            success: false,
            error: 'Sesi login tidak memiliki token server. Silakan Logout lalu Login ulang.'
          };
        }
        const res = await apiClient.put<{ success: boolean; access_token?: string; message?: string }>(
          '/auth/change-password',
          {
            current_password: currentPassword,
            new_password: newPassword
          }
        );
        if (!res.success) {
          return {
            success: false,
            error: res.error || 'Gagal mengubah password di server.'
          };
        }
        if (res.data?.access_token) {
          try {
            localStorage.setItem('ctso_cms_token', res.data.access_token);
          } catch {}
        }
      } else {
        // Offline / local fallback verification
        const localUser = users.find(
          (u) =>
            u.id === currentUser.id ||
            (u.email && currentUser.email && u.email.toLowerCase() === currentUser.email.toLowerCase())
        );
        if (localUser?.password && localUser.password !== currentPassword) {
          return { success: false, error: 'Password saat ini tidak sesuai.' };
        }
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.id === currentUser.id ||
          (u.email && currentUser.email && u.email.toLowerCase() === currentUser.email.toLowerCase())
            ? { ...u, password: newPassword }
            : u
        )
      );
      addActivityLog('CHANGE_PASSWORD', 'auth', `Pengguna ${currentUser.name} mengubah password akun sendiri`);
      return {
        success: true,
        message: 'Password berhasil diubah. Silakan gunakan password baru saat login berikutnya.'
      };
    },
    [currentUser, users, addActivityLog]
  );

  const updateOwnProfile = useCallback(
    async (data: {
      name: string;
      email: string;
    }): Promise<{ success: boolean; error?: string; message?: string }> => {
      if (!currentUser) {
        return { success: false, error: 'Sesi pengguna tidak ditemukan.' };
      }
      if (currentUser.role !== 'Admin' && (currentUser.role as string) !== 'Administrator') {
        return {
          success: false,
          error: 'Akses ditolak: Hanya Admin yang dapat mengubah informasi profil melalui halaman Employees.'
        };
      }
      const cleanName = data.name.trim();
      const cleanEmail = data.email.trim().toLowerCase();
      if (!cleanName || !cleanEmail) {
        return { success: false, error: 'Nama dan email wajib diisi.' };
      }

      const isUp = await apiClient.isBackendAvailable(true);
      if (isUp) {
        const res = await apiClient.put<{ success: boolean; message?: string }>('/auth/profile', {
          name: cleanName,
          email: cleanEmail
        });
        if (!res.success) {
          return { success: false, error: res.error || 'Gagal memperbarui profil di server.' };
        }
      }

      const initials = cleanName
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('');

      setCurrentUser((prev) =>
        prev
          ? { ...prev, name: cleanName, email: cleanEmail, avatarText: initials || prev.avatarText }
          : prev
      );
      setUsers((prev) =>
        prev.map((u) =>
          u.id === currentUser.id
            ? { ...u, name: cleanName, email: cleanEmail, avatarText: initials || u.avatarText }
            : u
        )
      );
      if (currentUser.employeeId) {
        setEmployees((prev) =>
          prev.map((e) =>
            e.id === currentUser.employeeId || e.employeeNo === currentUser.employeeId
              ? { ...e, name: cleanName, email: cleanEmail }
              : e
          )
        );
      }
      addActivityLog('UPDATE_PROFILE', 'auth', `Pengguna ${cleanName} memperbarui informasi profil mandiri`);
      return { success: true, message: 'Profil Anda berhasil diperbarui.' };
    },
    [currentUser, addActivityLog]
  );

  // Shared identity matcher for bidirectional User <-> Employee sync & deletion
  const userMatchesEmployee = useCallback((u: User, emp: EmployeeItem): boolean => {
    const uEmpId = (u.employeeId || '').trim().toLowerCase();
    const uUid = (u.userId || '').trim().toLowerCase();
    const uEmail = (u.email || '').trim().toLowerCase();
    const uName = (u.name || '').trim().toLowerCase();
    const eId = (emp.id || '').trim().toLowerCase();
    const eNo = (emp.employeeNo || '').trim().toLowerCase();
    const eEmail = (emp.email || '').trim().toLowerCase();
    const eName = (emp.name || '').trim().toLowerCase();
    return Boolean(
      (uEmpId && (uEmpId === eId || (eNo && uEmpId === eNo))) ||
      (uUid && eNo && uUid === eNo) ||
      (uEmail && eEmail && uEmail === eEmail) ||
      (uName && eName && uName === eName)
    );
  }, []);

  const deleteUser = useCallback(
    (id: string) => {
      const userToDelete = users.find((u) => u.id === id);
      if (userToDelete && currentUser && userToDelete.id === currentUser.id) {
        return false;
      }
      const linkedEmps = userToDelete
        ? employees.filter((e) => userMatchesEmployee(userToDelete, e))
        : [];
      const linkedEmpIds = new Set(linkedEmps.map((e) => e.id));
      const linkedEmpNos = new Set(linkedEmps.map((e) => e.employeeNo));

      setUsers((prev) => prev.filter((u) => u.id !== id));
      if (linkedEmps.length > 0) {
        setEmployees((prev) => prev.filter((e) => !linkedEmpIds.has(e.id)));
        setSchedules((prev) =>
          prev.filter(
            (s) =>
              !linkedEmpIds.has(s.employeeId) &&
              !linkedEmpNos.has(s.employeeId) &&
              !linkedEmpNos.has(s.employeeCode)
          )
        );
      }

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/auth/users/${id}`).catch((e) => console.warn('Failed to delete user on backend', e));
        }
      });
      if (userToDelete) {
        const linkedSummary =
          linkedEmps.length > 0
            ? ` beserta data karyawan ${linkedEmps.map((e) => e.name).join(', ')}`
            : '';
        addActivityLog(
          'DELETE_USER',
          'auth',
          `Akun ${userToDelete.name} (${userToDelete.email})${linkedSummary} dihapus`
        );
      }
      return true;
    },
    [users, employees, userMatchesEmployee, addActivityLog]
  );

  const register = useCallback(
    async (
      name: string,
      email: string,
      password: string,
      role: 'Admin' | 'SPV' | 'Employee' = 'Employee',
      employeeNo?: string,
      extra?: { nickname?: string; gender?: 'male' | 'female'; religion?: string }
    ) => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = name.trim();
      const cleanNameLower = cleanName.toLowerCase();
      const cleanNickname = (extra?.nickname || '').trim();
      const cleanGender: 'male' | 'female' = extra?.gender === 'female' ? 'female' : 'male';
      const cleanReligion = (extra?.religion || '').trim();

      if (!cleanName || !cleanEmail) {
        return { success: false, error: 'Nama lengkap dan email wajib diisi.' };
      }

      if (
        users.some((u) => (u.email || '').trim().toLowerCase() === cleanEmail) ||
        INITIAL_USERS.some((u) => (u.email || '').trim().toLowerCase() === cleanEmail) ||
        employees.some((e) => (e.email || '').trim().toLowerCase() === cleanEmail)
      ) {
        return { success: false, error: 'Email sudah terdaftar. Tidak boleh menggunakan email yang sama.' };
      }

      if (
        users.some((u) => (u.name || '').trim().toLowerCase() === cleanNameLower) ||
        INITIAL_USERS.some((u) => (u.name || '').trim().toLowerCase() === cleanNameLower) ||
        employees.some((e) => (e.name || '').trim().toLowerCase() === cleanNameLower)
      ) {
        return { success: false, error: 'Nama employee sudah terdaftar. Tidak boleh menggunakan nama yang sama.' };
      }

      const generatedEmpNo = employeeNo?.trim() || `CTSO-${Math.floor(1000 + Math.random() * 9000)}`;
      if (
        employees.some((e) => (e.employeeNo || '').trim().toLowerCase() === generatedEmpNo.toLowerCase()) ||
        users.some((u) => (u.userId || '').trim().toLowerCase() === generatedEmpNo.toLowerCase())
      ) {
        return { success: false, error: 'ID Employee sudah terdaftar. Gunakan ID Employee lain.' };
      }
      const newEmpId = `emp_${Date.now()}`;
      const initials = cleanName
        .split(' ')
        .map((w) => w[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();

      let backendUserId: string | undefined;

      // Validate & persist to backend PostgreSQL first when available
      try {
        const isUp = await apiClient.isBackendAvailable();
        if (isUp) {
          const res = await apiClient.post<any>('/auth/register', {
            name: cleanName,
            email: cleanEmail,
            password: password,
            role: 'Employee',
            employee_id: generatedEmpNo,
            nickname: cleanNickname || null,
            gender: cleanGender,
            religion: cleanReligion || null
          });
          if (!res.success) {
            return {
              success: false,
              error: res.error || 'Pendaftaran gagal. Email, ID Employee, atau nama sudah terdaftar.'
            };
          }
          if (res.data?.user?.id) {
            backendUserId = res.data.user.id;
          }
        }
      } catch (err) {
        console.warn('Backend register sync warning:', err);
      }

      // Create employee item (default level: Training, role: Employee, inactive until Admin ACC)
      const newEmp: EmployeeItem = {
        id: newEmpId,
        employeeNo: generatedEmpNo,
        name: cleanName,
        nickname: cleanNickname || undefined,
        gender: cleanGender,
        religion: cleanReligion || undefined,
        level: 'Training',
        email: cleanEmail,
        defaultLocation: 'Badung',
        defaultJobdesk: undefined,
        status: 'inactive',
        role: 'Employee',
        joinDate: new Date().toISOString().split('T')[0],
        avatarText: initials,
        avatarColor: pickUnusedAvatarColor(employees)
      };
      setEmployees((prev) => [newEmp, ...prev]);

      // Create user (default role: Employee, pending Admin ACC before login is allowed)
      const newUser: User = {
        id: backendUserId || `usr_${Date.now()}`,
        userId: generatedEmpNo,
        employeeId: newEmpId,
        name: cleanName,
        email: cleanEmail,
        role: 'Employee',
        status: 'pending',
        avatarText: initials,
        createdAt: new Date().toISOString(),
        lastLogin: '',
        password: password
      };

      setUsers((prev) => [newUser, ...prev]);

      pushNotification(
        'Pendaftaran Akun Baru (Menunggu ACC)',
        `${newUser.name} (${cleanEmail}) telah mendaftar dan menunggu persetujuan Admin untuk aktivasi login.`,
        'system',
        'Admin',
        undefined,
        '/users'
      );

      addActivityLog(
        'REGISTER_USER',
        'auth',
        `Pendaftaran mandiri: ${newUser.name} (${cleanEmail}) terdaftar sebagai ${role} (menunggu ACC Admin)`
      );
      return { success: true, user: newUser };
    },
    [users, employees, addActivityLog, pushNotification]
  );

  const logout = useCallback(async () => {
    if (currentUser) {
      addActivityLog('LOGOUT', 'auth', `Pengguna ${currentUser.name} keluar dari sistem`);
    }
    try {
      const isSso = localStorage.getItem('ctso_cms_sso') === '1';
      const hasToken = Boolean(localStorage.getItem('ctso_cms_token'));
      if (hasToken) {
        await Promise.race([
          apiClient.post(isSso ? '/auth/sso/logout' : '/auth/logout', {}),
          new Promise((resolve) => setTimeout(resolve, 1200))
        ]).catch(() => {});
      }
      lastSyncEtagRef.current = null;
      localStorage.removeItem(STORAGE_KEY_PREFIX + 'user');
      localStorage.removeItem(STORAGE_KEY_PREFIX + 'session_expires_at');
      localStorage.removeItem('ctso_cms_token');
      localStorage.removeItem('ctso_cms_sso');
    } catch (e) {}
    setCurrentUser(null);
    return true;
  }, [currentUser, addActivityLog]);

  // Session 12-Hour Timeout Monitor (PRD Security Policy)
  useEffect(() => {
    if (!currentUser) return;

    const checkSession = () => {
      try {
        const sessionExpiryStr = localStorage.getItem(STORAGE_KEY_PREFIX + 'session_expires_at');
        if (sessionExpiryStr) {
          const expiresAt = parseInt(sessionExpiryStr, 10);
          if (isNaN(expiresAt) || Date.now() >= expiresAt) {
            logout();
          }
        } else {
          logout();
        }
      } catch (e) {
        logout();
      }
    };

    // Check every 60 seconds and on browser focus
    const interval = setInterval(checkSession, 60000);
    window.addEventListener('focus', checkSession);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', checkSession);
    };
  }, [currentUser, logout]);

  // CTSO WorkSpace SSO Grant Monitor (v5.1: sign out in WorkSpace logs out CMS <= 2 minutes)
  const lastSsoVerifyRef = useRef<number>(0);
  useEffect(() => {
    if (!currentUser) return;
    let isSso = false;
    try {
      isSso = localStorage.getItem('ctso_cms_sso') === '1';
    } catch {}
    if (!isSso) return;

    const verifySso = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSsoVerifyRef.current < 30000) return;
      lastSsoVerifyRef.current = now;

      const res = await apiClient.post<{ ok?: boolean; sso?: boolean; role?: User['role'] }>('/auth/sso/verify', {});
      if (!res.success && res.status === 401) {
        await logout();
        return;
      }
      if (res.success && res.data?.role && res.data.role !== currentUser.role) {
        const nextRole = res.data.role;
        setCurrentUser((prev) => {
          if (!prev || prev.role === nextRole) return prev;
          const updated = { ...prev, role: nextRole };
          try {
            localStorage.setItem(STORAGE_KEY_PREFIX + 'user', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      }
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        verifySso(true);
      }
    }, 120000);
    const onFocus = () => verifySso(false);
    const onVis = () => {
      if (document.visibilityState === 'visible') verifySso(false);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [currentUser, logout]);

  const startBackendSession = useCallback(
    (backendUser: any, token: string, isSso: boolean) => {
      const expiresAt = Date.now() + SESSION_DURATION_MS;
      const loginTimeIso = backendUser.lastLogin || new Date().toISOString();
      const emailLower = (backendUser.email || '').trim().toLowerCase();
      const empIdLower = (backendUser.employeeId || '').trim().toLowerCase();
      const existingLocal = users.find(
        (u) =>
          u.id === backendUser.id ||
          (emailLower && u.email.toLowerCase() === emailLower) ||
          (empIdLower && u.userId.toLowerCase() === empIdLower)
      );
      const userToSet: User = existingLocal
        ? {
            ...existingLocal,
            id: backendUser.id || existingLocal.id,
            name: backendUser.name || existingLocal.name,
            email: backendUser.email || existingLocal.email,
            employeeId: backendUser.employeeId ?? existingLocal.employeeId,
            userId: backendUser.employeeId || existingLocal.userId,
            role: backendUser.role || existingLocal.role,
            status: 'active',
            lastLogin: loginTimeIso
          }
        : {
            id: backendUser.id || 'usr_' + Date.now(),
            userId: backendUser.employeeId || backendUser.email || 'CTSO-USER',
            employeeId: backendUser.employeeId,
            name: backendUser.name || 'User',
            email: backendUser.email || '',
            role: backendUser.role || 'Employee',
            status: 'active',
            avatarText: (backendUser.name || 'U').substring(0, 2).toUpperCase(),
            createdAt: new Date().toISOString(),
            lastLogin: loginTimeIso
          };

      setUsers((prev) => {
        const idx = prev.findIndex(
          (u) => u.id === userToSet.id || u.email.toLowerCase() === userToSet.email.toLowerCase()
        );
        if (idx >= 0) {
          return prev.map((u, i) => (i === idx ? { ...u, ...userToSet, lastLogin: loginTimeIso } : u));
        }
        return [userToSet, ...prev];
      });

      const { password: _pw, ...sanitized } = userToSet as any;
      try {
        localStorage.setItem(STORAGE_KEY_PREFIX + 'user', JSON.stringify(sanitized));
        localStorage.setItem(STORAGE_KEY_PREFIX + 'session_expires_at', String(expiresAt));
        localStorage.setItem('ctso_cms_token', token);
        localStorage.setItem('ctso_cms_sso', isSso ? '1' : '0');
      } catch (e) {
        console.warn('Failed to save session', e);
      }
      setCurrentUser(sanitized as User);
      return userToSet;
    },
    [users]
  );

  const fetchClientPublicIp = useCallback(async (): Promise<string | undefined> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch('https://api.ipify.org?format=json', {
        signal: controller.signal,
        cache: 'no-store'
      });
      if (!res.ok) return undefined;
      const data = await res.json();
      return typeof data?.ip === 'string' && data.ip.trim() ? data.ip.trim() : undefined;
    } catch {
      return undefined;
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  const loginWithSsoCode = useCallback(
    async (code: string): Promise<{ success: boolean; error?: string }> => {
      const cleanCode = code.trim();
      if (!cleanCode) {
        return { success: false, error: 'Kode otorisasi SSO tidak ditemukan.' };
      }
      const clientIp = await fetchClientPublicIp();
      const res = await apiClient.post<{ access_token: string; user: any }>('/auth/sso/callback', {
        code: cleanCode,
        ...(clientIp ? { client_ip: clientIp } : {})
      });
      if (!res.success || !res.data?.access_token) {
        return {
          success: false,
          error: res.error || 'Gagal menyelesaikan login SSO dengan CTSO WorkSpace.'
        };
      }
      const userToSet = startBackendSession(res.data.user, res.data.access_token, true);
      syncWithServer(true);
      addActivityLog(
        'LOGIN_SSO',
        'auth',
        `Pengguna ${userToSet.name} (${userToSet.email}) login via CTSO WorkSpace SSO sebagai ${userToSet.role}`
      );
      return { success: true };
    },
    [fetchClientPublicIp, startBackendSession, syncWithServer, addActivityLog]
  );

  const login = useCallback(
    async (emailOrUserNo: string, password?: string): Promise<{ success: boolean; error?: string }> => {
      const cleanInput = emailOrUserNo?.trim().toLowerCase();
      if (!cleanInput) {
        return { success: false, error: 'Silakan masukkan email atau User ID Anda.' };
      }
      if (!password) {
        return { success: false, error: 'Silakan masukkan kata sandi Anda.' };
      }

      const startSession = (user: User, token?: string) => {
        const expiresAt = Date.now() + SESSION_DURATION_MS;
        const { password, ...sanitized } = user as any;
        try {
          localStorage.setItem(STORAGE_KEY_PREFIX + 'user', JSON.stringify(sanitized));
          localStorage.setItem(STORAGE_KEY_PREFIX + 'session_expires_at', String(expiresAt));
          if (token) {
            localStorage.setItem('ctso_cms_token', token);
          }
          localStorage.setItem('ctso_cms_sso', '0');
        } catch (e) {
          console.warn('Failed to save session', e);
        }
        setCurrentUser(sanitized as User);
      };

      // 1. Production Backend Authentication (PostgreSQL + JWT Token)
      try {
        const [isBackendUp, clientIp] = await Promise.all([
          apiClient.isBackendAvailable(),
          fetchClientPublicIp()
        ]);
        if (isBackendUp) {
          const res = await apiClient.post<{ access_token: string; user: any }>('/auth/login', {
            email: cleanInput,
            password: password,
            ...(clientIp ? { client_ip: clientIp } : {})
          });

          if (res.success && res.data?.access_token) {
            lastSyncEtagRef.current = null;
            const userToSet = startBackendSession(res.data.user, res.data.access_token, false);
            syncWithServer(true);
            addActivityLog('LOGIN', 'auth', `Pengguna ${userToSet.name} (${userToSet.email}) login berhasil sebagai ${userToSet.role}`);
            return { success: true };
          } else if (res.error) {
            return {
              success: false,
              error: res.error || 'Username / Email atau Kata Sandi salah.'
            };
          }
        }
      } catch (err) {
        console.warn('Backend login error, attempting offline check', err);
      }

      // 2. Standalone / Offline Fallback Check
      const isDevAdminMatch =
        import.meta.env.DEV &&
        (cleanInput === LOCAL_DEV_ADMIN_USER.email || cleanInput === 'ctso-admin') &&
        password === LOCAL_DEV_ADMIN_USER.password;

      let matchedUser = users.find(
        (u) =>
          !(u.email || '').trim().toLowerCase().endsWith('@ctso.net') &&
          (u.email.toLowerCase() === cleanInput || u.userId.toLowerCase() === cleanInput)
      );

      if (!matchedUser && isDevAdminMatch) {
        matchedUser = LOCAL_DEV_ADMIN_USER;
      }

      if (!matchedUser) {
        return {
          success: false,
          error: 'Username / Email atau Kata Sandi salah. Akun tidak ditemukan.'
        };
      }

      if (matchedUser.status === 'pending') {
        return {
          success: false,
          error: 'Akun Anda sedang menunggu persetujuan (ACC) dari Admin. Silakan hubungi Admin untuk aktivasi.'
        };
      }

      if (matchedUser.status && matchedUser.status !== 'active') {
        return {
          success: false,
          error: 'Akun berstatus Inactive. Silakan hubungi Administrator.'
        };
      }

      const expectedPassword = (matchedUser as any).password;
      if (!isDevAdminMatch && (!expectedPassword || password !== expectedPassword)) {
        return {
          success: false,
          error: 'Username / Email atau Kata Sandi salah. Silakan periksa kembali.'
        };
      }

      const offlineLoginIso = new Date().toISOString();
      const updatedOfflineUser = { ...matchedUser, lastLogin: offlineLoginIso };
      setUsers((prev) =>
        prev.map((u) =>
          u.email.toLowerCase() === updatedOfflineUser.email.toLowerCase() || u.id === updatedOfflineUser.id
            ? { ...u, lastLogin: offlineLoginIso }
            : u
        )
      );
      startSession(updatedOfflineUser);
      addActivityLog('LOGIN', 'auth', `Pengguna ${updatedOfflineUser.name} (${updatedOfflineUser.email}) login berhasil (Offline Mode)`);
      return { success: true };
    },
    [users, addActivityLog, syncWithServer, startBackendSession]
  );

  // Validation Engine (PRD Section 5.7)
  const validateAssignment = useCallback(
    (
      empId: string,
      date: string,
      shiftCode: string,
      jobdeskCode?: string,
      location?: WorkLocation,
      publicationStatus: 'Draft' | 'Published' = 'Published',
      ignoreId?: string
    ): { valid: boolean; error?: string } => {
      // 1. Employee Active Check
      const emp = employees.find((e) => e.id === empId);
      if (!emp) return { valid: false, error: 'Data karyawan tidak ditemukan.' };
      if (emp.status === 'inactive') return { valid: false, error: 'Karyawan nonaktif tidak dapat diberi roster baru.' };

      // 2. Duplicate Assignment Check on same date
      const existing = schedules.find(
        (s) =>
          (s.employeeId === empId || s.employeeId === emp.employeeNo || s.employeeCode === emp.employeeNo) &&
          s.date === date &&
          s.id !== ignoreId
      );
      if (existing) {
        return { valid: false, error: `Karyawan ${emp.name} sudah memiliki assignment pada ${date} (${existing.shiftCode}).` };
      }

      // 3. Approved Leave Conflict Check
      const hasConflictLeave = leaves.some(
        (l) =>
          l.employeeId === empId &&
          l.status === 'Approved' &&
          date >= l.startDate &&
          date <= l.endDate
      );
      if (hasConflictLeave && !isOffShiftCode(shiftCode, shifts)) {
        return {
          valid: false,
          error: `Karyawan ${emp.name} memiliki Cuti/Izin yang telah disetujui pada tanggal ${date}.`
        };
      }

      // 4. OFF / Leave Rules
      if (isOffShiftCode(shiftCode, shifts)) {
        if (jobdeskCode && jobdeskCode.trim() !== '') {
          return { valid: false, error: 'Karyawan dengan shift libur/cuti/ijin/sakit tidak boleh memiliki jobdesk.' };
        }
      }

      return { valid: true };
    },
    [employees, schedules, leaves, shifts]
  );

  // Add Schedule Assignment
  const addSchedule = useCallback(
    (assignment: Omit<ScheduleAssignment, 'id'>, options?: ScheduleMutationOptions) => {
      const isOff = isOffShiftCode(assignment.shiftCode, shifts);
      const normalizedJobdesk = isOff ? undefined : assignment.jobdeskCode;
      const normalizedLocation = isOff ? undefined : assignment.location;

      const validation = validateAssignment(
        assignment.employeeId,
        assignment.date,
        assignment.shiftCode,
        normalizedJobdesk,
        normalizedLocation,
        assignment.publicationStatus
      );

      if (!validation.valid) {
        return { success: false, error: validation.error };
      }

      const isCt1Jobdesk = (normalizedJobdesk || '').trim().toUpperCase() === 'CT1';
      if (isCt1Jobdesk && (assignment.agent || '').trim()) {
        return {
          success: false,
          error: 'Aturan operasional: Jobdesk CT1 tidak dapat diberikan Agent.'
        };
      }

      const emp = employees.find((e) => e.id === assignment.employeeId);
      const newId = `sch_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const newRecord: ScheduleAssignment = {
        ...assignment,
        jobdeskCode: normalizedJobdesk,
        location: normalizedLocation,
        agent: isCt1Jobdesk ? undefined : assignment.agent,
        publicationStatus: 'Published',
        id: newId,
        employeeName: emp?.name || assignment.employeeName,
        employeeCode: emp?.employeeNo || assignment.employeeCode,
        teamId: emp?.teamId,
        teamName: emp?.teamName,
        updatedAt: getNowWITAString(),
        updatedBy: currentUser?.name
      };

      setSchedules((prev) => [...prev, newRecord]);

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post<{ success: boolean; data?: { id?: string } }>('/schedules', {
            id: newRecord.id,
            employee_id: newRecord.employeeId,
            employee_name: newRecord.employeeName,
            employee_code: newRecord.employeeCode,
            date: newRecord.date,
            shift_code: newRecord.shiftCode,
            jobdesk_code: newRecord.jobdeskCode || null,
            location: newRecord.location || null,
            agent: newRecord.agent || null,
            publication_status: newRecord.publicationStatus || 'Published',
            note: newRecord.note || null
          }).then((res) => {
            const backendId = res.data?.data?.id;
            if (res.success && backendId && backendId !== newRecord.id) {
              setSchedules((prev) =>
                prev.map((s) => (s.id === newRecord.id ? { ...s, id: backendId } : s))
              );
            } else if (!res.success) {
              console.warn('Backend schedule create failed:', res.error);
            }
          }).catch((e) => console.warn('Failed to persist new schedule to backend', e));
        }
      });

      // Schedule History snapshot (PRD 11.2)
      const histItem: ScheduleHistoryItem = {
        id: `hist_${Date.now()}`,
        assignmentId: newId,
        employeeId: newRecord.employeeId,
        employeeName: newRecord.employeeName,
        workDate: newRecord.date,
        action: 'CREATE',
        beforeData: null,
        afterData: {
          shiftCode: newRecord.shiftCode,
          jobdeskCode: newRecord.jobdeskCode,
          agent: newRecord.agent,
          location: newRecord.location,
          publicationStatus: newRecord.publicationStatus
        },
        changedByUserId: currentUser?.id || 'sys',
        changedByName: currentUser?.name || 'Administrator',
        changedAt: getNowWITAString(),
        timestamp: Date.now()
      };
      setScheduleHistories((prev) => [histItem, ...prev].slice(0, 1000));
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/schedule-histories', { items: [histItem] }).catch((e) => console.warn('Failed to persist schedule history', e));
        }
      });

      addActivityLog(
        'CREATE_ROSTER',
        'schedule',
        `Menambah jadwal ${newRecord.employeeName} (${newRecord.date}) sebagai ${newRecord.shiftCode}${newRecord.jobdeskCode ? ` / ${newRecord.jobdeskCode}` : ''}${newRecord.agent ? ` / ${newRecord.agent}` : ''} [${newRecord.publicationStatus}]`,
        newId
      );

      if (!options?.skipUndo && options?.undoScope) {
        pushScheduleUndo(
          options.undoScope,
          options.undoLabel || `Tambah ${newRecord.employeeName} (${newRecord.shiftCode}, ${newRecord.date})`,
          [{ id: newRecord.id, before: null, after: { ...newRecord } }]
        );
      }

      return { success: true, record: newRecord };
    },
    [validateAssignment, employees, shifts, getNowWITAString, currentUser, addActivityLog, pushScheduleUndo]
  );

  // Update Schedule Assignment
  const updateSchedule = useCallback(
    (id: string, updates: Partial<ScheduleAssignment>, options?: ScheduleMutationOptions) => {
      const current = schedules.find((s) => s.id === id);
      if (!current) return { success: false, error: 'Assignment tidak ditemukan.' };

      const empId = updates.employeeId || current.employeeId;
      const date = updates.date || current.date;
      const shiftCode = updates.shiftCode || current.shiftCode;
      const isOff = isOffShiftCode(shiftCode, shifts);
      
      // Accurately detect if jobdeskCode is being updated (including clearing it to undefined/null)
      const hasJobdeskUpdate = 'jobdeskCode' in updates;
      const jobdeskCode = isOff ? undefined : (hasJobdeskUpdate ? (updates.jobdeskCode || undefined) : current.jobdeskCode);
      
      const location = isOff ? undefined : (updates.location !== undefined ? updates.location : current.location);
      const publicationStatus = updates.publicationStatus || current.publicationStatus;
      const isCt1Jobdesk = (jobdeskCode || '').trim().toUpperCase() === 'CT1';

      if (isCt1Jobdesk && 'agent' in updates && (updates.agent || '').trim()) {
        return {
          success: false,
          error: 'Aturan operasional: Jobdesk CT1 tidak dapat diberikan Agent.'
        };
      }

      const resolvedAgent =
        isOff || isCt1Jobdesk
          ? undefined
          : 'agent' in updates
            ? (updates.agent || undefined)
            : current.agent;

      const validation = validateAssignment(empId, date, shiftCode, jobdeskCode, location, publicationStatus, id);
      if (!validation.valid) {
        return { success: false, error: validation.error };
      }

      const beforeSnapshot = {
        shiftCode: current.shiftCode,
        jobdeskCode: current.jobdeskCode,
        agent: current.agent,
        location: current.location,
        publicationStatus: current.publicationStatus
      };

      const afterSnapshot = {
        shiftCode,
        jobdeskCode: isOff ? undefined : jobdeskCode,
        agent: resolvedAgent,
        location: isOff ? undefined : location,
        publicationStatus
      };

      const beforeRecord: ScheduleAssignment = { ...current };
      const nextRecord: ScheduleAssignment = {
        ...current,
        ...updates,
        shiftCode,
        jobdeskCode: afterSnapshot.jobdeskCode,
        location: afterSnapshot.location,
        agent: resolvedAgent,
        publicationStatus,
        updatedAt: getNowWITAString(),
        updatedBy: currentUser?.name
      };
      if (!afterSnapshot.jobdeskCode) {
        delete nextRecord.jobdeskCode;
      }
      if (!afterSnapshot.location) {
        delete nextRecord.location;
      }
      if (!nextRecord.agent) {
        delete nextRecord.agent;
      }

      setSchedules((prev) =>
        prev.map((s) => (s.id !== id ? s : nextRecord))
      );

      // Asynchronously update on server (with identity fallback & POST upsert fallback)
      const scheduleSyncPayload = {
        id,
        employee_id: empId,
        employee_name: updates.employeeName || current.employeeName,
        employee_code: updates.employeeCode || current.employeeCode,
        date,
        shift_code: shiftCode,
        jobdesk_code: afterSnapshot.jobdeskCode || null,
        location: afterSnapshot.location || null,
        agent: resolvedAgent || null,
        publication_status: publicationStatus,
        note: updates.note !== undefined ? (updates.note || null) : (current.note || null)
      };

      apiClient.put<{ success: boolean; data?: { id?: string } }>(`/schedules/${id}`, scheduleSyncPayload)
        .then(async (res) => {
          if (res.success) {
            const backendId = res.data?.data?.id;
            if (backendId && backendId !== id) {
              setSchedules((prev) =>
                prev.map((s) => (s.id === id ? { ...s, id: backendId } : s))
              );
            }
            return;
          }
          // Fallback to POST /schedules upsert when PUT fails (e.g. ID mismatch or missing row)
          const postRes = await apiClient.post<{ success: boolean; data?: { id?: string } }>(
            '/schedules',
            scheduleSyncPayload
          );
          if (postRes.success) {
            const backendId = postRes.data?.data?.id;
            if (backendId && backendId !== id) {
              setSchedules((prev) =>
                prev.map((s) => (s.id === id ? { ...s, id: backendId } : s))
              );
            }
          } else {
            console.error('Backend schedule update & upsert fallback failed:', res.error, postRes.error);
          }
        })
        .catch((err) => {
          console.warn('Backend schedule update error:', err);
        });

      // Record snapshot to Schedule History
      const histItem: ScheduleHistoryItem = {
        id: `hist_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        assignmentId: id,
        employeeId: current.employeeId,
        employeeName: current.employeeName,
        workDate: date,
        action: updates.publicationStatus === 'Published' && current.publicationStatus === 'Draft' ? 'PUBLISH' : 'UPDATE',
        beforeData: beforeSnapshot,
        afterData: afterSnapshot,
        changedByUserId: currentUser?.id || 'sys',
        changedByName: currentUser?.name || 'Administrator',
        changedAt: getNowWITAString(),
        timestamp: Date.now()
      };
      setScheduleHistories((prev) => [histItem, ...prev].slice(0, 1000));
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/schedule-histories', { items: [histItem] }).catch((e) => console.warn('Failed to persist schedule history', e));
        }
      });

      const changeParts: string[] = [];
      if (beforeSnapshot.shiftCode !== shiftCode) {
        changeParts.push(`Shift: ${beforeSnapshot.shiftCode} -> ${shiftCode}`);
      }
      if ((beforeSnapshot.jobdeskCode || '') !== (afterSnapshot.jobdeskCode || '')) {
        changeParts.push(`Jobdesk: ${beforeSnapshot.jobdeskCode || '-'} -> ${afterSnapshot.jobdeskCode || '-'}`);
      }
      if ((beforeSnapshot.agent || '') !== (afterSnapshot.agent || '')) {
        changeParts.push(`Agent: ${beforeSnapshot.agent || '-'} -> ${afterSnapshot.agent || '-'}`);
      }
      if ((beforeSnapshot.location || '') !== (afterSnapshot.location || '')) {
        changeParts.push(`Hub: ${beforeSnapshot.location || '-'} -> ${afterSnapshot.location || '-'}`);
      }
      const changeSummary = changeParts.length > 0 ? changeParts.join(', ') : `${beforeSnapshot.shiftCode} -> ${shiftCode}`;

      addActivityLog(
        'UPDATE_ROSTER',
        'schedule',
        `Memperbarui jadwal ${current.employeeName} (${date}): ${changeSummary}`,
        id
      );

      if (!options?.skipUndo && options?.undoScope) {
        pushScheduleUndo(
          options.undoScope,
          options.undoLabel || `Ubah ${current.employeeName} (${date})`,
          [{ id: current.id, before: beforeRecord, after: { ...nextRecord } }]
        );
      }

      return { success: true, before: beforeRecord, after: nextRecord };
    },
    [schedules, validateAssignment, getNowWITAString, currentUser, addActivityLog, pushScheduleUndo]
  );

  // Delete Schedule Assignment
  const deleteSchedule = useCallback(
    (id: string, options?: ScheduleMutationOptions) => {
      const current = schedules.find((s) => s.id === id);
      if (!current) return false;

      // 1. Remove from local state immediately
      setSchedules((prev) => prev.filter((s) => s.id !== id));

      // 2. Remove from backend database immediately if online
      apiClient.delete(`/schedules/${id}`).catch((err) => {
        console.warn('Backend schedule delete error:', err);
      });

      // 3. Record snapshot to Schedule History
      const histItem: ScheduleHistoryItem = {
        id: `hist_${Date.now()}`,
        assignmentId: id,
        employeeId: current.employeeId,
        employeeName: current.employeeName,
        workDate: current.date,
        action: 'DELETE',
        beforeData: {
          shiftCode: current.shiftCode,
          jobdeskCode: current.jobdeskCode,
          agent: current.agent,
          location: current.location,
          publicationStatus: current.publicationStatus
        },
        afterData: null,
        changedByUserId: currentUser?.id || 'sys',
        changedByName: currentUser?.name || 'Administrator',
        changedAt: getNowWITAString(),
        timestamp: Date.now()
      };
      setScheduleHistories((prev) => [histItem, ...prev].slice(0, 1000));
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/schedule-histories', { items: [histItem] }).catch((e) => console.warn('Failed to persist schedule history', e));
        }
      });

      addActivityLog(
        'DELETE_ROSTER',
        'schedule',
        `Menghapus jadwal ${current.employeeName} pada tanggal ${current.date}`,
        id
      );

      if (!options?.skipUndo && options?.undoScope) {
        pushScheduleUndo(
          options.undoScope,
          options.undoLabel || `Hapus ${current.employeeName} (${current.date})`,
          [{ id: current.id, before: { ...current }, after: null }]
        );
      }

      return true;
    },
    [schedules, getNowWITAString, currentUser, addActivityLog, pushScheduleUndo]
  );

  // Undo last schedule/jobdesk/agent deployment action for a given scope
  const undoScheduleAction = useCallback(
    (scope: ScheduleUndoScope) => {
      const stack = scheduleUndoStacks[scope];
      if (!stack || stack.length === 0) {
        return { success: false, error: 'Tidak ada perubahan yang dapat di-undo.' };
      }

      const [entry, ...rest] = stack;
      setScheduleUndoStacks((prev) => ({
        ...prev,
        [scope]: rest
      }));

      const nowWita = getNowWITAString();
      const nowTs = Date.now();
      const newHistItems: ScheduleHistoryItem[] = [];

      const findLiveMatch = (list: ScheduleAssignment[], change: ScheduleUndoChange) => {
        const ref = change.after || change.before;
        return list.find(
          (s) =>
            s.id === change.id ||
            (ref &&
              s.date === ref.date &&
              (s.employeeId === ref.employeeId ||
                (ref.employeeCode && s.employeeCode === ref.employeeCode)))
        );
      };

      const toSyncPayload = (rec: ScheduleAssignment, targetId: string) => ({
        id: targetId,
        employee_id: rec.employeeId,
        employee_name: rec.employeeName,
        employee_code: rec.employeeCode,
        date: rec.date,
        shift_code: rec.shiftCode,
        jobdesk_code: rec.jobdeskCode || null,
        location: rec.location || null,
        agent: rec.agent || null,
        publication_status: rec.publicationStatus || 'Published',
        note: rec.note || null
      });

      const reversedChanges = [...entry.changes].reverse();

      reversedChanges.forEach((change, idx) => {
        const live = findLiveMatch(schedules, change);
        const liveId = live?.id || change.id;

        if (!change.before && change.after) {
          // Undo CREATE -> delete the created record
          const created = change.after;
          setSchedules((prev) =>
            prev.filter(
              (s) =>
                s.id !== liveId &&
                !(
                  s.date === created.date &&
                  (s.employeeId === created.employeeId ||
                    (created.employeeCode && s.employeeCode === created.employeeCode))
                )
            )
          );
          apiClient.delete(`/schedules/${liveId}`).catch((err) => {
            console.warn('Backend undo delete error:', err);
          });
          newHistItems.push({
            id: `hist_${nowTs}_u${idx}_${Math.random().toString(36).substring(2, 5)}`,
            assignmentId: liveId,
            employeeId: created.employeeId,
            employeeName: created.employeeName,
            workDate: created.date,
            action: 'DELETE',
            beforeData: {
              shiftCode: created.shiftCode,
              jobdeskCode: created.jobdeskCode,
              agent: created.agent,
              location: created.location,
              publicationStatus: created.publicationStatus
            },
            afterData: null,
            changedByUserId: currentUser?.id || 'sys',
            changedByName: `${currentUser?.name || 'Administrator'} (Undo)`,
            changedAt: nowWita,
            timestamp: nowTs
          });
        } else if (change.before && !change.after) {
          // Undo DELETE -> restore deleted record
          const restored: ScheduleAssignment = {
            ...change.before,
            updatedAt: nowWita,
            updatedBy: currentUser?.name
          };
          setSchedules((prev) => {
            const exists = prev.some(
              (s) =>
                s.id === restored.id ||
                (s.date === restored.date &&
                  (s.employeeId === restored.employeeId ||
                    (restored.employeeCode && s.employeeCode === restored.employeeCode)))
            );
            if (exists) {
              return prev.map((s) =>
                s.id === restored.id ||
                (s.date === restored.date &&
                  (s.employeeId === restored.employeeId ||
                    (restored.employeeCode && s.employeeCode === restored.employeeCode)))
                  ? restored
                  : s
              );
            }
            return [...prev, restored];
          });
          apiClient.isBackendAvailable().then((isUp) => {
            if (!isUp) return;
            apiClient
              .post<{ success: boolean; data?: { id?: string } }>(
                '/schedules',
                toSyncPayload(restored, restored.id)
              )
              .then((res) => {
                const backendId = res.data?.data?.id;
                if (res.success && backendId && backendId !== restored.id) {
                  setSchedules((prev) =>
                    prev.map((s) => (s.id === restored.id ? { ...s, id: backendId } : s))
                  );
                }
              })
              .catch((err) => console.warn('Backend undo restore error:', err));
          });
          newHistItems.push({
            id: `hist_${nowTs}_u${idx}_${Math.random().toString(36).substring(2, 5)}`,
            assignmentId: restored.id,
            employeeId: restored.employeeId,
            employeeName: restored.employeeName,
            workDate: restored.date,
            action: 'CREATE',
            beforeData: null,
            afterData: {
              shiftCode: restored.shiftCode,
              jobdeskCode: restored.jobdeskCode,
              agent: restored.agent,
              location: restored.location,
              publicationStatus: restored.publicationStatus
            },
            changedByUserId: currentUser?.id || 'sys',
            changedByName: `${currentUser?.name || 'Administrator'} (Undo)`,
            changedAt: nowWita,
            timestamp: nowTs
          });
        } else if (change.before && change.after) {
          // Undo UPDATE -> revert record to before snapshot
          const reverted: ScheduleAssignment = {
            ...change.before,
            id: liveId,
            updatedAt: nowWita,
            updatedBy: currentUser?.name
          };
          setSchedules((prev) => {
            const exists = prev.some(
              (s) =>
                s.id === liveId ||
                (s.date === reverted.date &&
                  (s.employeeId === reverted.employeeId ||
                    (reverted.employeeCode && s.employeeCode === reverted.employeeCode)))
            );
            if (!exists) return [...prev, reverted];
            return prev.map((s) =>
              s.id === liveId ||
              (s.date === reverted.date &&
                (s.employeeId === reverted.employeeId ||
                  (reverted.employeeCode && s.employeeCode === reverted.employeeCode)))
                ? reverted
                : s
            );
          });
          const payload = toSyncPayload(reverted, liveId);
          apiClient
            .put<{ success: boolean; data?: { id?: string } }>(`/schedules/${liveId}`, payload)
            .then(async (res) => {
              if (res.success) return;
              const postRes = await apiClient.post<{ success: boolean; data?: { id?: string } }>(
                '/schedules',
                payload
              );
              const backendId = postRes.data?.data?.id;
              if (postRes.success && backendId && backendId !== liveId) {
                setSchedules((prev) =>
                  prev.map((s) => (s.id === liveId ? { ...s, id: backendId } : s))
                );
              }
            })
            .catch((err) => console.warn('Backend undo update error:', err));
          newHistItems.push({
            id: `hist_${nowTs}_u${idx}_${Math.random().toString(36).substring(2, 5)}`,
            assignmentId: liveId,
            employeeId: reverted.employeeId,
            employeeName: reverted.employeeName,
            workDate: reverted.date,
            action: 'UPDATE',
            beforeData: {
              shiftCode: change.after.shiftCode,
              jobdeskCode: change.after.jobdeskCode,
              agent: change.after.agent,
              location: change.after.location,
              publicationStatus: change.after.publicationStatus
            },
            afterData: {
              shiftCode: reverted.shiftCode,
              jobdeskCode: reverted.jobdeskCode,
              agent: reverted.agent,
              location: reverted.location,
              publicationStatus: reverted.publicationStatus
            },
            changedByUserId: currentUser?.id || 'sys',
            changedByName: `${currentUser?.name || 'Administrator'} (Undo)`,
            changedAt: nowWita,
            timestamp: nowTs
          });
        }
      });

      if (newHistItems.length > 0) {
        setScheduleHistories((prev) => [...newHistItems, ...prev].slice(0, 1000));
        apiClient.isBackendAvailable().then((isUp) => {
          if (isUp) {
            apiClient
              .post('/schedule-histories', { items: newHistItems })
              .catch((e) => console.warn('Failed to persist undo schedule history', e));
          }
        });
      }

      addActivityLog(
        'UNDO_ROSTER',
        'schedule',
        `Undo [${scope}]: ${entry.label} (${entry.changes.length} slot dikembalikan)`,
        entry.id
      );

      return { success: true, label: entry.label, count: entry.changes.length };
    },
    [scheduleUndoStacks, schedules, getNowWITAString, currentUser, addActivityLog]
  );

  // Publish Schedule (PRD Section 5.8)
  const publishSchedule = useCallback(
    (targetDate?: string, targetId?: string) => {
      let publishedCount = 0;
      setSchedules((prev) =>
        prev.map((s) => {
          const matchDate = !targetDate || s.date === targetDate;
          const matchId = !targetId || s.id === targetId;
          if (matchDate && matchId && s.publicationStatus === 'Draft') {
            publishedCount++;
            return {
              ...s,
              publicationStatus: 'Published',
              updatedAt: getNowWITAString(),
              updatedBy: currentUser?.name
            };
          }
          return s;
        })
      );

      if (publishedCount > 0) {
        addActivityLog(
          'PUBLISH_SCHEDULE',
          'schedule',
          `Mempublikasikan ${publishedCount} jadwal resmi ${targetDate ? `tanggal ${targetDate}` : ''}`,
          targetDate
        );
        pushNotification(
          'Jadwal Baru Dipublikasikan',
          `Roster kerja resmi ${targetDate ? `untuk ${targetDate}` : ''} telah dipublikasikan dan dapat diakses seluruh tim.`,
          'schedule_change',
          'all'
        );
      }
      return { count: publishedCount };
    },
    [getNowWITAString, currentUser, addActivityLog, pushNotification]
  );

  // Bulk Assignment (PRD Section 5.6)
  const bulkAssignSchedule = useCallback(
    (
      employeeIds: string[],
      dates: string[],
      shiftCode: string,
      jobdeskCode?: string,
      location?: WorkLocation
    ) => {
      const errors: string[] = [];
      let createdCount = 0;
      let overwrittenCount = 0;
      const overwrittenEmployeeSet = new Set<string>();
      const undoChanges: ScheduleUndoChange[] = [];

      const isOff = isOffShiftCode(shiftCode, shifts);

      employeeIds.forEach((empId) => {
        const emp = employees.find((e) => e.id === empId);
        const empName = emp?.name || 'Karyawan';
        const empCode = emp?.employeeNo || 'CTSO';
        const empIdLower = empId.trim().toLowerCase();
        const empCodeLower = empCode.trim().toLowerCase();
        const empNameLower = empName.trim().toLowerCase();

        dates.forEach((date) => {
          const existing = schedules.find(
            (s) =>
              s.date === date &&
              ((s.employeeId || '').trim().toLowerCase() === empIdLower ||
                (emp?.employeeNo &&
                  ((s.employeeId || '').trim().toLowerCase() === empCodeLower ||
                    (s.employeeCode || '').trim().toLowerCase() === empCodeLower)) ||
                (s.employeeName || '').trim().toLowerCase() === empNameLower)
          );

          if (existing) {
            const res = updateSchedule(
              existing.id,
              {
                employeeId: empId,
                employeeName: empName,
                employeeCode: empCode,
                date,
                shiftCode,
                jobdeskCode: isOff
                  ? undefined
                  : jobdeskCode !== undefined
                  ? jobdeskCode
                  : existing.jobdeskCode,
                location: isOff ? undefined : location,
                publicationStatus: 'Published'
              },
              { skipUndo: true }
            );
            if (res.success) {
              overwrittenCount++;
              overwrittenEmployeeSet.add(empName);
              if (res.before && res.after) {
                undoChanges.push({ id: existing.id, before: res.before, after: res.after });
              }
            } else if (res.error) {
              errors.push(res.error);
            }
          } else {
            const res = addSchedule(
              {
                employeeId: empId,
                employeeName: empName,
                employeeCode: empCode,
                date,
                shiftCode,
                jobdeskCode: isOff ? undefined : jobdeskCode,
                location: isOff ? undefined : location,
                publicationStatus: 'Published'
              },
              { skipUndo: true }
            );

            if (res.success) {
              createdCount++;
              if (res.record) {
                undoChanges.push({ id: res.record.id, before: null, after: res.record });
              }
            } else if (res.error) {
              errors.push(res.error);
            }
          }
        });
      });

      const totalCount = createdCount + overwrittenCount;
      if (undoChanges.length > 0) {
        pushScheduleUndo('schedule', `Bulk Deploy ${shiftCode} (${totalCount} slot)`, undoChanges);
      }
      return {
        success: totalCount > 0,
        count: totalCount,
        createdCount,
        overwrittenCount,
        overwrittenEmployees: Array.from(overwrittenEmployeeSet),
        errors
      };
    },
    [addSchedule, updateSchedule, schedules, employees, shifts, pushScheduleUndo]
  );

  // Copy Previous Schedule (PRD Section 5.6)
  const copyPreviousSchedule = useCallback(
    (sourceRange: 'yesterday' | 'last_week', targetDate: string) => {
      // Calculate source date
      const targetObj = parseLocalDate(targetDate);
      const daysBack = sourceRange === 'yesterday' ? 1 : 7;
      targetObj.setDate(targetObj.getDate() - daysBack);
      const sourceDateStr = formatLocalDateIso(targetObj);

      const sourceItems = schedules.filter((s) => s.date === sourceDateStr);
      let count = 0;
      const undoChanges: ScheduleUndoChange[] = [];

      sourceItems.forEach((src) => {
        const res = addSchedule(
          {
            employeeId: src.employeeId,
            employeeName: src.employeeName,
            employeeCode: src.employeeCode,
            date: targetDate,
            shiftCode: src.shiftCode,
            jobdeskCode: src.jobdeskCode,
            location: src.location,
            publicationStatus: 'Published'
          },
          { skipUndo: true }
        );
        if (res.success) {
          count++;
          if (res.record) {
            undoChanges.push({ id: res.record.id, before: null, after: res.record });
          }
        }
      });

      if (undoChanges.length > 0) {
        pushScheduleUndo('schedule', `Copy Schedule (${count} slot)`, undoChanges);
      }

      addActivityLog(
        'COPY_SCHEDULE',
        'schedule',
        `Menyalin ${count} assignment dari ${sourceDateStr} ke ${targetDate} sebagai Draft.`
      );
      return { count };
    },
    [schedules, addSchedule, addActivityLog, pushScheduleUndo]
  );

  // Auto Generate Schedule (PRD Section 5.6 & 18.5)
  const autoGenerateSchedule = useCallback(
    (startDate: string, daysCount: number = 7) => {
      const activeEmps = employees.filter((e) => e.status === 'active');
      const standardShifts = ['Pagi 7', 'Pagi 8', 'Siang', 'Sore', 'Malam', 'OFF'];
      const standardJobdesks = ['CT1', 'CT2', 'CT4'];
      let count = 0;

      for (let day = 0; day < daysCount; day++) {
        const curDate = parseLocalDate(startDate);
        curDate.setDate(curDate.getDate() + day);
        const dateStr = formatLocalDateIso(curDate);

        activeEmps.forEach((emp, empIdx) => {
          // Check if already assigned
          const exists = schedules.some((s) => (s.employeeId === emp.id || s.employeeCode === emp.employeeNo) && s.date === dateStr);
          if (!exists) {
            // Predictable balanced rotation formula
            const shiftIdx = (empIdx + day) % standardShifts.length;
            const chosenShift = standardShifts[shiftIdx];
            const isOff = chosenShift === 'OFF';
            const chosenJobdesk = isOff ? undefined : standardJobdesks[(empIdx + day) % standardJobdesks.length];
            const chosenLoc: WorkLocation = empIdx % 2 === 0 ? 'Badung' : 'Denpasar';

            const res = addSchedule({
              employeeId: emp.id,
              employeeName: emp.name,
              employeeCode: emp.employeeNo,
              date: dateStr,
              shiftCode: chosenShift,
              jobdeskCode: chosenJobdesk,
              location: isOff ? undefined : chosenLoc,
              publicationStatus: 'Published'
            });
            if (res.success) count++;
          }
        });
      }

      addActivityLog(
        'AUTO_GENERATE_SCHEDULE',
        'schedule',
        `Automatic Generator menghasilkan ${count} assignment Draft untuk ${daysCount} hari dari ${startDate}`
      );
      return { count };
    },
    [employees, schedules, addSchedule, addActivityLog]
  );

  // Delete Schedule History (PRD Section 11.3 - ADMIN ONLY)
  const deleteScheduleHistories = useCallback(
    (filter: { dateRange?: { start: string; end: string }; employeeId?: string; all?: boolean }) => {
      if (currentUser?.role !== 'Admin') {
        throw new Error('Hanya Admin yang berwenang menghapus Schedule History.');
      }

      let removedCount = 0;
      setScheduleHistories((prev) => {
        const remaining = prev.filter((item) => {
          if (filter.all) {
            removedCount++;
            return false;
          }
          if (filter.employeeId && item.employeeId === filter.employeeId) {
            removedCount++;
            return false;
          }
          if (
            filter.dateRange &&
            item.workDate >= filter.dateRange.start &&
            item.workDate <= filter.dateRange.end
          ) {
            removedCount++;
            return false;
          }
          return true;
        });
        return remaining;
      });

      // Sync permanent deletion with backend so mobile & desktop stay in sync
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/schedule-histories/delete', filter).catch((e) => console.warn('Failed to delete schedule histories on backend', e));
        }
      });

      // IMMUTABLE Activity Log MUST record this deletion (PRD 11.3)
      addActivityLog(
        'DELETE_SCHEDULE_HISTORY',
        'history',
        `Admin ${currentUser.name} menghapus permanen ${removedCount} catatan Schedule History (${filter.all ? 'Semua' : filter.employeeId || 'Rentang Tanggal'})`
      );

      return removedCount;
    },
    [currentUser, addActivityLog]
  );

  // Workflows: Requests & Shift Exchange (PRD Section 8)
  const createRequest = useCallback(
    (req: Omit<RosterChangeRequest, 'id' | 'createdAt' | 'status' | 'replacementConsentStatus'>) => {
      const isExchange = req.requestType === 'Shift Exchange';
      const newReq: RosterChangeRequest = {
        ...req,
        id: `req_${Date.now()}`,
        status: 'Pending Approval',
        replacementConsentStatus: isExchange ? 'Accepted' : 'None',
        createdAt: getNowWITAString()
      };
      setRequests((prev) => [newReq, ...prev]);

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/requests', {
            id: newReq.id,
            request_type: newReq.requestType,
            requester_employee_id: newReq.requesterEmployeeId,
            requester_name: newReq.requesterName,
            replacement_employee_id: newReq.replacementEmployeeId || null,
            replacement_name: newReq.replacementName || null,
            work_date: newReq.workDate,
            end_date: newReq.endDate || null,
            days_of_week:
              newReq.daysOfWeek && newReq.daysOfWeek.length > 0 && newReq.daysOfWeek.length < 7
                ? newReq.daysOfWeek
                : null,
            swap_date: newReq.swapDate || null,
            current_shift: newReq.currentShift || null,
            replacement_current_shift: newReq.replacementCurrentShift || null,
            swap_current_shift: newReq.swapCurrentShift || null,
            swap_replacement_current_shift: newReq.swapReplacementCurrentShift || null,
            requested_shift: newReq.requestedShift || null,
            requested_jobdesk: newReq.requestedJobdesk || null,
            reason: newReq.reason,
            status: newReq.status
          }).catch((e) => console.warn('Failed to persist request to backend', e));
        }
      });

      const reqDateLabel =
        req.endDate && req.endDate !== req.workDate
          ? `${req.workDate} s/d ${req.endDate}`
          : req.workDate;

      addActivityLog(
        'CREATE_REQUEST',
        'request',
        `${req.requesterName} mengajukan ${req.requestType} untuk tanggal ${reqDateLabel}`,
        newReq.id
      );

      if (isExchange && req.replacementEmployeeId) {
        pushNotification(
          'Permintaan Tukar Shift Masuk',
          `${req.requesterName} mengajukan pertukaran shift tanggal ${req.workDate} dengan Anda.`,
          'swap_request',
          'Employee',
          req.replacementEmployeeId,
          '/management/requests'
        );
      } else {
        pushNotification(
          'Pengajuan Request Baru',
          `${req.requesterName} mengajukan ${req.requestType} (${req.workDate}).`,
          'swap_request',
          'SPV',
          undefined,
          '/management/requests'
        );
      }
    },
    [getNowWITAString, addActivityLog, pushNotification]
  );

  const respondReplacementConsent = useCallback(
    (requestId: string, consent: 'Accepted' | 'Rejected') => {
      setRequests((prev) =>
        prev.map((r) => {
          if (r.id === requestId) {
            const nextStatus: RosterChangeRequest['status'] =
              consent === 'Accepted' ? 'Pending Approval' : 'Rejected';
            return {
              ...r,
              replacementConsentStatus: consent,
              status: nextStatus
            };
          }
          return r;
        })
      );

      const nextConsentStatus = consent === 'Accepted' ? 'Pending Approval' : 'Rejected';
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/requests/${requestId}/status`, { status: nextConsentStatus })
            .catch((e) => console.warn('Failed to update request consent on backend', e));
        }
      });

      const target = requests.find((r) => r.id === requestId);
      addActivityLog(
        'REPLACEMENT_CONSENT',
        'request',
        `Rekan pengganti ${consent === 'Accepted' ? 'menyetujui' : 'menolak'} request tukar shift #${requestId}`,
        requestId
      );

      if (target) {
        pushNotification(
          consent === 'Accepted' ? 'Persetujuan Rekan Diterima' : 'Persetujuan Rekan Ditolak',
          `Rekan kerja Anda ${consent === 'Accepted' ? 'telah menyetujui' : 'menolak'} permintaan tukar shift tanggal ${target.workDate}.`,
          'swap_consent',
          'Employee',
          target.requesterEmployeeId,
          '/management/requests'
        );
      }
    },
    [requests, addActivityLog, pushNotification]
  );

  // Helper to immediately upsert schedule record to PostgreSQL on critical mutations (approve request/leave, manual create)
  const persistScheduleToBackend = useCallback((record: ScheduleAssignment) => {
    apiClient.isBackendAvailable().then((isUp) => {
      if (!isUp) return;
      apiClient.post('/schedules', {
        id: record.id,
        employee_id: record.employeeId,
        employee_name: record.employeeName,
        employee_code: record.employeeCode,
        date: record.date,
        shift_code: record.shiftCode,
        jobdesk_code: record.jobdeskCode || null,
        location: record.location || null,
        agent: record.agent || null,
        publication_status: record.publicationStatus || 'Published',
        note: record.note || null
      }).catch((e) => console.warn('Failed to persist schedule to backend', e));
    });
  }, []);

  // Shared employee & assignment identity helpers for request/leave approval & rollback
  const findEmployeeByIdentity = useCallback(
    (idOrCode?: string, name?: string) =>
      employees.find(
        (e) =>
          (idOrCode && (e.id === idOrCode || e.employeeNo === idOrCode)) ||
          (name && e.name.trim().toLowerCase() === name.trim().toLowerCase())
      ),
    [employees]
  );

  const matchesEmployeeSchedule = useCallback(
    (s: ScheduleAssignment, emp: EmployeeItem | undefined, idOrCode?: string) =>
      (idOrCode && (s.employeeId === idOrCode || s.employeeCode === idOrCode)) ||
      Boolean(emp && (s.employeeId === emp.id || s.employeeId === emp.employeeNo || s.employeeCode === emp.employeeNo)),
    []
  );

  // Approve Request with ATOMIC SWAP for Shift Exchange (PRD Section 8.2 & 18.3)
  const approveRequest = useCallback(
    (requestId: string) => {
      const req = requests.find((r) => r.id === requestId);
      if (!req) return { success: false, message: 'Request tidak ditemukan.' };

      const nowStr = getNowWITAString();
      const findEmployee = findEmployeeByIdentity;

      if (req.requestType === 'Shift Exchange') {
        const empA = findEmployee(req.requesterEmployeeId, req.requesterName);
        const empB = findEmployee(req.replacementEmployeeId, req.replacementName);
        const isCrossDay = Boolean(req.swapDate && req.swapDate !== req.workDate);
        const datesToSwap = isCrossDay ? [req.workDate, req.swapDate!] : [req.workDate];

        let workingSchedules = [...schedules];
        const persistedUpdates: ScheduleAssignment[] = [];
        const newHistories: ScheduleHistoryItem[] = [];
        const histBase = Date.now();

        datesToSwap.forEach((dateIso, dateIdx) => {
          let assignA = workingSchedules.find(
            (s) => s.date === dateIso && matchesEmployeeSchedule(s, empA, req.requesterEmployeeId)
          );
          let assignB = workingSchedules.find(
            (s) => s.date === dateIso && matchesEmployeeSchedule(s, empB, req.replacementEmployeeId)
          );

          const fallbackShiftA =
            dateIdx === 0
              ? req.currentShift && req.currentShift !== '-' ? req.currentShift : 'OFF'
              : req.swapCurrentShift && req.swapCurrentShift !== '-' ? req.swapCurrentShift : 'OFF';
          const fallbackShiftB =
            dateIdx === 0
              ? req.replacementCurrentShift && req.replacementCurrentShift !== '-'
                ? req.replacementCurrentShift
                : req.requestedShift || 'OFF'
              : req.swapReplacementCurrentShift && req.swapReplacementCurrentShift !== '-'
              ? req.swapReplacementCurrentShift
              : 'OFF';

          if (!assignA) {
            assignA = {
              id: `sched_swap_${histBase}_${dateIdx}_a`,
              employeeId: empA?.id || req.requesterEmployeeId,
              employeeName: empA?.name || req.requesterName,
              employeeCode: empA?.employeeNo || 'CTSO-0000',
              date: dateIso,
              shiftCode: fallbackShiftA,
              jobdeskCode: isOffShiftCode(fallbackShiftA, shifts) ? undefined : empA?.defaultJobdesk,
              location: empA?.defaultLocation || 'Badung',
              publicationStatus: 'Published',
              updatedAt: nowStr,
              updatedBy: currentUser?.name || 'Approver'
            };
            workingSchedules.push(assignA);
          }

          if (!assignB) {
            assignB = {
              id: `sched_swap_${histBase}_${dateIdx}_b`,
              employeeId: empB?.id || req.replacementEmployeeId || '',
              employeeName: req.replacementName || empB?.name || 'Staff',
              employeeCode: empB?.employeeNo || 'CTSO-0000',
              date: dateIso,
              shiftCode: fallbackShiftB,
              jobdeskCode: isOffShiftCode(fallbackShiftB, shifts) ? undefined : empB?.defaultJobdesk,
              location: empB?.defaultLocation || 'Badung',
              publicationStatus: 'Published',
              updatedAt: nowStr,
              updatedBy: currentUser?.name || 'Approver'
            };
            workingSchedules.push(assignB);
          }

          const shiftA = assignA.shiftCode;
          const shiftB = assignB.shiftCode;
          const jobA = assignA.jobdeskCode;
          const jobB = assignB.jobdeskCode;
          const agentA = assignA.agent;
          const agentB = assignB.agent;
          const locA = assignA.location;
          const locB = assignB.location;
          const nextAIsOff = isOffShiftCode(shiftB, shifts);
          const nextBIsOff = isOffShiftCode(shiftA, shifts);

          const reasonSuffix = req.reason ? ` • ${req.reason}` : '';
          const noteA = `[Shift Exchange] Tukar jadwal dengan ${assignB.employeeName} (${shiftA} → ${shiftB})${reasonSuffix}`;
          const noteB = `[Shift Exchange] Tukar jadwal dengan ${assignA.employeeName} (${shiftB} → ${shiftA})${reasonSuffix}`;

          const updatedA: ScheduleAssignment = {
            ...assignA,
            shiftCode: shiftB,
            jobdeskCode: nextAIsOff ? undefined : (jobB || assignA.jobdeskCode),
            agent: nextAIsOff ? undefined : (agentB || assignA.agent),
            location: nextAIsOff ? assignA.location : (locB || assignA.location),
            publicationStatus: 'Published',
            note: noteA,
            updatedAt: nowStr,
            updatedBy: currentUser?.name
          };

          const updatedB: ScheduleAssignment = {
            ...assignB,
            shiftCode: shiftA,
            jobdeskCode: nextBIsOff ? undefined : (jobA || assignB.jobdeskCode),
            agent: nextBIsOff ? undefined : (agentA || assignB.agent),
            location: nextBIsOff ? assignB.location : (locA || assignB.location),
            publicationStatus: 'Published',
            note: noteB,
            updatedAt: nowStr,
            updatedBy: currentUser?.name
          };

          workingSchedules = workingSchedules.map((s) => {
            if (s.id === updatedA.id) return updatedA;
            if (s.id === updatedB.id) return updatedB;
            return s;
          });

          persistedUpdates.push(updatedA, updatedB);

          newHistories.push(
            {
              id: `hist_swap_${histBase}_${dateIdx}_1`,
              assignmentId: updatedA.id,
              employeeId: updatedA.employeeId,
              employeeName: updatedA.employeeName,
              workDate: dateIso,
              action: 'SWAP',
              beforeData: { shiftCode: shiftA, jobdeskCode: assignA.jobdeskCode, agent: assignA.agent, location: assignA.location },
              afterData: { shiftCode: shiftB, jobdeskCode: updatedA.jobdeskCode, agent: updatedA.agent, location: updatedA.location },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + dateIdx * 2
            },
            {
              id: `hist_swap_${histBase}_${dateIdx}_2`,
              assignmentId: updatedB.id,
              employeeId: updatedB.employeeId,
              employeeName: updatedB.employeeName,
              workDate: dateIso,
              action: 'SWAP',
              beforeData: { shiftCode: shiftB, jobdeskCode: assignB.jobdeskCode, agent: assignB.agent, location: assignB.location },
              afterData: { shiftCode: shiftA, jobdeskCode: updatedB.jobdeskCode, agent: updatedB.agent, location: updatedB.location },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + dateIdx * 2 + 1
            }
          );
        });

        setSchedules(workingSchedules);
        persistedUpdates.forEach((item) => persistScheduleToBackend(item));
        setScheduleHistories((prev) => [...newHistories, ...prev].slice(0, 1000));
        if (newHistories.length > 0) {
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.post('/schedule-histories', { items: newHistories }).catch((e) => console.warn('Failed to persist swap schedule histories', e));
            }
          });
        }
      } else if (req.requestType === 'Change Shift' && req.requestedShift) {
        const emp = findEmployee(req.requesterEmployeeId, req.requesterName);
        const targetDates = expandDateRangeIso(req.workDate, req.endDate, 62, req.daysOfWeek);
        const dateRangeLabel =
          req.endDate && req.endDate !== req.workDate
            ? `${req.workDate} s/d ${req.endDate}`
            : req.workDate;
        const reasonSuffix = req.reason ? ` • ${req.reason}` : '';
        const nextIsOff = isOffShiftCode(req.requestedShift, shifts);
        const histBase = Date.now();
        const affectedRecords: ScheduleAssignment[] = [];
        const reqHistories: ScheduleHistoryItem[] = [];

        const updatedSchedules = schedules.map((s) => {
          if (targetDates.includes(s.date) && matchesEmployeeSchedule(s, emp, req.requesterEmployeeId)) {
            const prevShiftLabel = s.shiftCode || req.currentShift;
            const reqNote = `[Request Shift] Perubahan shift ${prevShiftLabel ? `${prevShiftLabel} → ` : ''}${req.requestedShift}${
              targetDates.length > 1 ? ` (${dateRangeLabel})` : ''
            }${reasonSuffix}`;
            const rec: ScheduleAssignment = {
              ...s,
              shiftCode: req.requestedShift!,
              jobdeskCode: nextIsOff
                ? undefined
                : req.requestedJobdesk || s.jobdeskCode || undefined,
              agent: nextIsOff ? undefined : s.agent,
              location: nextIsOff ? undefined : s.location || emp?.defaultLocation || 'Badung',
              publicationStatus: 'Published',
              note: reqNote,
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            affectedRecords.push(rec);
            reqHistories.push({
              id: `hist_req_${histBase}_${reqHistories.length}`,
              assignmentId: s.id,
              employeeId: s.employeeId,
              employeeName: s.employeeName,
              workDate: s.date,
              action: 'UPDATE',
              beforeData: {
                shiftCode: s.shiftCode,
                jobdeskCode: s.jobdeskCode,
                agent: s.agent,
                location: s.location,
                publicationStatus: s.publicationStatus
              },
              afterData: {
                shiftCode: rec.shiftCode,
                jobdeskCode: rec.jobdeskCode,
                agent: rec.agent,
                location: rec.location,
                publicationStatus: 'Published'
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + reqHistories.length
            });
            return rec;
          }
          return s;
        });

        targetDates.forEach((dateStr) => {
          const exists = updatedSchedules.some(
            (s) => s.date === dateStr && matchesEmployeeSchedule(s, emp, req.requesterEmployeeId)
          );
          if (!exists) {
            const reqNote = `[Request Shift] Perubahan shift ${
              req.currentShift && req.currentShift !== '-' ? `${req.currentShift} → ` : ''
            }${req.requestedShift}${targetDates.length > 1 ? ` (${dateRangeLabel})` : ''}${reasonSuffix}`;
            const newRec: ScheduleAssignment = {
              id: `sched_req_${histBase}_${dateStr}`,
              employeeId: emp?.id || req.requesterEmployeeId,
              employeeName: emp?.name || req.requesterName,
              employeeCode: emp?.employeeNo || 'CTSO-0000',
              date: dateStr,
              shiftCode: req.requestedShift!,
              jobdeskCode: nextIsOff ? undefined : req.requestedJobdesk || undefined,
              location: nextIsOff ? undefined : emp?.defaultLocation || 'Badung',
              publicationStatus: 'Published',
              note: reqNote,
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            affectedRecords.push(newRec);
            updatedSchedules.push(newRec);
            reqHistories.push({
              id: `hist_req_${histBase}_${reqHistories.length}`,
              assignmentId: newRec.id,
              employeeId: newRec.employeeId,
              employeeName: newRec.employeeName,
              workDate: dateStr,
              action: 'CREATE',
              beforeData: null,
              afterData: {
                shiftCode: newRec.shiftCode,
                jobdeskCode: newRec.jobdeskCode,
                location: newRec.location,
                publicationStatus: 'Published'
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + reqHistories.length
            });
          }
        });

        setSchedules(updatedSchedules);
        affectedRecords.forEach((rec) => persistScheduleToBackend(rec));
        if (reqHistories.length > 0) {
          setScheduleHistories((prev) => [...reqHistories, ...prev].slice(0, 1000));
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.post('/schedule-histories', { items: reqHistories }).catch((e) => console.warn('Failed to persist shift request histories', e));
            }
          });
        }
      } else if (req.requestType === 'Jobdesk Change' && req.requestedJobdesk) {
        const emp = findEmployee(req.requesterEmployeeId, req.requesterName);
        const targetDates = expandDateRangeIso(req.workDate, req.endDate, 62, req.daysOfWeek);
        const dateRangeLabel =
          req.endDate && req.endDate !== req.workDate
            ? `${req.workDate} s/d ${req.endDate}`
            : req.workDate;
        const reasonSuffix = req.reason ? ` • ${req.reason}` : '';
        const jdNote = `[Jobdesk Change] Perubahan jobdesk ke ${req.requestedJobdesk}${
          targetDates.length > 1 ? ` (${dateRangeLabel})` : ''
        }${reasonSuffix}`;
        const histBase = Date.now();
        const affectedRecords: ScheduleAssignment[] = [];
        const reqHistories: ScheduleHistoryItem[] = [];

        const updatedSchedules = schedules.map((s) => {
          if (targetDates.includes(s.date) && matchesEmployeeSchedule(s, emp, req.requesterEmployeeId)) {
            const rec: ScheduleAssignment = {
              ...s,
              jobdeskCode: req.requestedJobdesk,
              publicationStatus: 'Published',
              note: jdNote,
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            affectedRecords.push(rec);
            reqHistories.push({
              id: `hist_req_${histBase}_${reqHistories.length}`,
              assignmentId: s.id,
              employeeId: s.employeeId,
              employeeName: s.employeeName,
              workDate: s.date,
              action: 'UPDATE',
              beforeData: {
                shiftCode: s.shiftCode,
                jobdeskCode: s.jobdeskCode,
                agent: s.agent,
                location: s.location,
                publicationStatus: s.publicationStatus
              },
              afterData: {
                shiftCode: rec.shiftCode,
                jobdeskCode: rec.jobdeskCode,
                agent: rec.agent,
                location: rec.location,
                publicationStatus: 'Published'
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + reqHistories.length
            });
            return rec;
          }
          return s;
        });

        targetDates.forEach((dateStr) => {
          const exists = updatedSchedules.some(
            (s) => s.date === dateStr && matchesEmployeeSchedule(s, emp, req.requesterEmployeeId)
          );
          if (!exists) {
            const newRec: ScheduleAssignment = {
              id: `sched_req_${histBase}_${dateStr}`,
              employeeId: emp?.id || req.requesterEmployeeId,
              employeeName: emp?.name || req.requesterName,
              employeeCode: emp?.employeeNo || 'CTSO-0000',
              date: dateStr,
              shiftCode: req.currentShift && req.currentShift !== '-' ? req.currentShift : 'Pagi 7',
              jobdeskCode: req.requestedJobdesk,
              location: emp?.defaultLocation || 'Badung',
              publicationStatus: 'Published',
              note: jdNote,
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            affectedRecords.push(newRec);
            updatedSchedules.push(newRec);
            reqHistories.push({
              id: `hist_req_${histBase}_${reqHistories.length}`,
              assignmentId: newRec.id,
              employeeId: newRec.employeeId,
              employeeName: newRec.employeeName,
              workDate: dateStr,
              action: 'CREATE',
              beforeData: null,
              afterData: {
                shiftCode: newRec.shiftCode,
                jobdeskCode: newRec.jobdeskCode,
                location: newRec.location,
                publicationStatus: 'Published'
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + reqHistories.length
            });
          }
        });

        setSchedules(updatedSchedules);
        affectedRecords.forEach((rec) => persistScheduleToBackend(rec));
        if (reqHistories.length > 0) {
          setScheduleHistories((prev) => [...reqHistories, ...prev].slice(0, 1000));
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.post('/schedule-histories', { items: reqHistories }).catch((e) => console.warn('Failed to persist jobdesk request histories', e));
            }
          });
        }
      }

      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'Approved',
                rejectionReason: undefined,
                needReviewReason: undefined,
                reviewedBy: currentUser?.name,
                reviewedAt: nowStr
              }
            : r
        )
      );

      const approveDateLabel =
        req.endDate && req.endDate !== req.workDate
          ? `${req.workDate} s/d ${req.endDate}`
          : req.workDate;

      addActivityLog(
        'APPROVE_REQUEST',
        'request',
        `Menyetujui ${req.requestType} #${req.id} untuk ${req.requesterName} (${approveDateLabel}) & langsung terapkan ke jadwal`,
        requestId
      );

      pushNotification(
        'Permintaan Perubahan Disetujui & Diterapkan',
        `Permintaan ${req.requestType} Anda untuk tanggal ${approveDateLabel} telah disetujui dan langsung di-deploy ke jadwal & jobdesk.`,
        'swap_approved',
        'Employee',
        req.requesterEmployeeId,
        '/schedule'
      );

      if (req.replacementEmployeeId) {
        pushNotification(
          'Tukar Shift Disetujui & Diterapkan',
          `Tukar shift bersama ${req.requesterName} untuk tanggal ${req.workDate} telah disetujui dan diterapkan ke jadwal.`,
          'swap_approved',
          'Employee',
          req.replacementEmployeeId,
          '/schedule'
        );
      }

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/requests/${requestId}/status`, { status: 'Approved' })
            .catch((e) => console.warn('Failed to approve request on backend', e));
        }
      });

      return { success: true, message: 'Request berhasil disetujui dan langsung diterapkan pada halaman schedule & jobdesk.' };
    },
    [requests, schedules, shifts, findEmployeeByIdentity, matchesEmployeeSchedule, getNowWITAString, currentUser, updateSchedule, addSchedule, persistScheduleToBackend, addActivityLog, pushNotification]
  );

  // Cancel Approve (Need Review): revert Approved shift/jobdesk/exchange request back to Pending Approval & rollback schedule
  const cancelApproveRequest = useCallback(
    (requestId: string, needReviewReason?: string) => {
      const req = requests.find((r) => r.id === requestId);
      if (!req) return { success: false, message: 'Request tidak ditemukan.' };
      if (req.status !== 'Approved') {
        return { success: false, message: 'Hanya request berstatus Approved yang dapat dikembalikan ke Need Review.' };
      }
      const cleanReason = (needReviewReason || '').trim();

      const nowStr = getNowWITAString();
      const histBase = Date.now();
      const stripAutoNote = (note?: string, prefixes: string[] = []) =>
        note && prefixes.some((p) => note.startsWith(p)) ? undefined : note;

      if (req.requestType === 'Shift Exchange') {
        const empA = findEmployeeByIdentity(req.requesterEmployeeId, req.requesterName);
        const empB = findEmployeeByIdentity(req.replacementEmployeeId, req.replacementName);
        const isCrossDay = Boolean(req.swapDate && req.swapDate !== req.workDate);
        const datesToSwap = isCrossDay ? [req.workDate, req.swapDate!] : [req.workDate];

        let workingSchedules = [...schedules];
        const persistedUpdates: ScheduleAssignment[] = [];
        const deletedIds: string[] = [];
        const rollbackHistories: ScheduleHistoryItem[] = [];

        datesToSwap.forEach((dateIso, dateIdx) => {
          const assignA = workingSchedules.find(
            (s) => s.date === dateIso && matchesEmployeeSchedule(s, empA, req.requesterEmployeeId)
          );
          const assignB = workingSchedules.find(
            (s) => s.date === dateIso && matchesEmployeeSchedule(s, empB, req.replacementEmployeeId)
          );

          const findSwapHist = (assign: ScheduleAssignment | undefined, emp: EmployeeItem | undefined, idOrCode?: string) =>
            scheduleHistories.find(
              (h) =>
                h.action === 'SWAP' &&
                h.workDate === dateIso &&
                ((assign && h.assignmentId === assign.id) ||
                  (idOrCode && h.employeeId === idOrCode) ||
                  (emp && (h.employeeId === emp.id || h.employeeId === emp.employeeNo)))
            );

          const histA = findSwapHist(assignA, empA, req.requesterEmployeeId);
          const histB = findSwapHist(assignB, empB, req.replacementEmployeeId);

          const revertSide = (
            assign: ScheduleAssignment | undefined,
            counterAssign: ScheduleAssignment | undefined,
            hist: ScheduleHistoryItem | undefined,
            fallbackShift: string | undefined,
            seq: number
          ) => {
            if (!assign) return;
            if (assign.id.startsWith('sched_swap_')) {
              workingSchedules = workingSchedules.filter((s) => s.id !== assign.id);
              deletedIds.push(assign.id);
              rollbackHistories.push({
                id: `hist_unswap_${histBase}_${dateIdx}_${seq}`,
                assignmentId: assign.id,
                employeeId: assign.employeeId,
                employeeName: assign.employeeName,
                workDate: dateIso,
                action: 'DELETE',
                beforeData: {
                  shiftCode: assign.shiftCode,
                  jobdeskCode: assign.jobdeskCode,
                  agent: assign.agent,
                  location: assign.location,
                  publicationStatus: assign.publicationStatus
                },
                afterData: null,
                changedByUserId: currentUser?.id || 'sys',
                changedByName: currentUser?.name || 'Approver',
                changedAt: nowStr,
                timestamp: histBase + dateIdx * 2 + seq
              });
              return;
            }

            const prevShift =
              hist?.beforeData?.shiftCode ||
              counterAssign?.shiftCode ||
              (fallbackShift && fallbackShift !== '-' ? fallbackShift : assign.shiftCode);
            const prevIsOff = isOffShiftCode(prevShift, shifts);
            const prevJob = prevIsOff ? undefined : hist ? hist.beforeData?.jobdeskCode : counterAssign?.jobdeskCode;
            const prevAgent = prevIsOff ? undefined : hist ? hist.beforeData?.agent : counterAssign?.agent;
            const prevLoc = (
              prevIsOff
                ? hist?.beforeData?.location
                : hist?.beforeData?.location || counterAssign?.location || assign.location
            ) as ScheduleAssignment['location'];

            const restored: ScheduleAssignment = {
              ...assign,
              shiftCode: prevShift,
              jobdeskCode: prevJob,
              agent: prevAgent,
              location: prevLoc,
              note: stripAutoNote(assign.note, ['[Shift Exchange]']),
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            workingSchedules = workingSchedules.map((s) => (s.id === restored.id ? restored : s));
            persistedUpdates.push(restored);
            rollbackHistories.push({
              id: `hist_unswap_${histBase}_${dateIdx}_${seq}`,
              assignmentId: restored.id,
              employeeId: restored.employeeId,
              employeeName: restored.employeeName,
              workDate: dateIso,
              action: 'SWAP',
              beforeData: {
                shiftCode: assign.shiftCode,
                jobdeskCode: assign.jobdeskCode,
                agent: assign.agent,
                location: assign.location
              },
              afterData: {
                shiftCode: restored.shiftCode,
                jobdeskCode: restored.jobdeskCode,
                agent: restored.agent,
                location: restored.location
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + dateIdx * 2 + seq
            });
          };

          revertSide(assignA, assignB, histA, dateIdx === 0 ? req.currentShift : req.swapCurrentShift, 0);
          revertSide(assignB, assignA, histB, dateIdx === 0 ? req.replacementCurrentShift : req.swapReplacementCurrentShift, 1);
        });

        setSchedules(workingSchedules);
        persistedUpdates.forEach((item) => persistScheduleToBackend(item));
        deletedIds.forEach((id) => {
          apiClient.delete(`/schedules/${id}`).catch((e) => console.warn('Failed to delete swap schedule on rollback', e));
        });
        if (rollbackHistories.length > 0) {
          setScheduleHistories((prev) => [...rollbackHistories, ...prev].slice(0, 1000));
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.post('/schedule-histories', { items: rollbackHistories }).catch((e) => console.warn('Failed to persist rollback schedule histories', e));
            }
          });
        }
      } else {
        const emp = findEmployeeByIdentity(req.requesterEmployeeId, req.requesterName);
        const targetDates = expandDateRangeIso(req.workDate, req.endDate, 62, req.daysOfWeek);
        const histBase = Date.now();
        const deletedIds: string[] = [];
        const restoredRecords: ScheduleAssignment[] = [];
        const rollbackHistories: ScheduleHistoryItem[] = [];
        const nextSchedules: ScheduleAssignment[] = [];

        schedules.forEach((assign) => {
          if (targetDates.includes(assign.date) && matchesEmployeeSchedule(assign, emp, req.requesterEmployeeId)) {
            const matchedHist = scheduleHistories.find(
              (h) =>
                h.workDate === assign.date &&
                (h.assignmentId === assign.id ||
                  h.employeeId === assign.employeeId ||
                  (emp && (h.employeeId === emp.id || h.employeeId === emp.employeeNo)))
            );
            const wasCreatedByReq =
              assign.id.startsWith('sched_req_') ||
              matchedHist?.action === 'CREATE' ||
              (req.currentShift === '-' &&
                Boolean(assign.note?.startsWith('[Request Shift]') || assign.note?.startsWith('[Jobdesk Change]')));

            if (wasCreatedByReq) {
              deletedIds.push(assign.id);
              rollbackHistories.push({
                id: `hist_unreq_${histBase}_${rollbackHistories.length}`,
                assignmentId: assign.id,
                employeeId: assign.employeeId,
                employeeName: assign.employeeName,
                workDate: assign.date,
                action: 'DELETE',
                beforeData: {
                  shiftCode: assign.shiftCode,
                  jobdeskCode: assign.jobdeskCode,
                  agent: assign.agent,
                  location: assign.location,
                  publicationStatus: assign.publicationStatus
                },
                afterData: null,
                changedByUserId: currentUser?.id || 'sys',
                changedByName: currentUser?.name || 'Approver',
                changedAt: nowStr,
                timestamp: histBase + rollbackHistories.length
              });
              return;
            }

            const prevShift =
              matchedHist?.beforeData?.shiftCode ||
              (req.currentShift && req.currentShift !== '-' ? req.currentShift : assign.shiftCode);
            const prevIsOff = isOffShiftCode(prevShift, shifts);
            const prevJob = prevIsOff
              ? undefined
              : matchedHist
              ? matchedHist.beforeData?.jobdeskCode
              : req.currentJobdesk ?? assign.jobdeskCode;
            const prevAgent = prevIsOff
              ? undefined
              : matchedHist
              ? matchedHist.beforeData?.agent
              : assign.agent;
            const prevLoc = (
              prevIsOff
                ? undefined
                : matchedHist?.beforeData?.location || req.currentLocation || assign.location
            ) as ScheduleAssignment['location'];

            const restored: ScheduleAssignment = {
              ...assign,
              shiftCode: prevShift,
              jobdeskCode: prevJob,
              agent: prevAgent,
              location: prevLoc,
              note: stripAutoNote(assign.note, ['[Request Shift]', '[Jobdesk Change]']),
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            restoredRecords.push(restored);
            nextSchedules.push(restored);
            rollbackHistories.push({
              id: `hist_unreq_${histBase}_${rollbackHistories.length}`,
              assignmentId: assign.id,
              employeeId: assign.employeeId,
              employeeName: assign.employeeName,
              workDate: assign.date,
              action: 'UPDATE',
              beforeData: {
                shiftCode: assign.shiftCode,
                jobdeskCode: assign.jobdeskCode,
                agent: assign.agent,
                location: assign.location,
                publicationStatus: assign.publicationStatus
              },
              afterData: {
                shiftCode: restored.shiftCode,
                jobdeskCode: restored.jobdeskCode,
                agent: restored.agent,
                location: restored.location,
                publicationStatus: restored.publicationStatus
              },
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + rollbackHistories.length
            });
            return;
          }
          nextSchedules.push(assign);
        });

        setSchedules(nextSchedules);
        restoredRecords.forEach((item) => persistScheduleToBackend(item));
        deletedIds.forEach((id) => {
          apiClient.delete(`/schedules/${id}`).catch((e) => console.warn('Failed to delete shift request schedule on rollback', e));
        });
        if (rollbackHistories.length > 0) {
          setScheduleHistories((prev) => [...rollbackHistories, ...prev].slice(0, 1000));
          apiClient.isBackendAvailable().then((isUp) => {
            if (isUp) {
              apiClient.post('/schedule-histories', { items: rollbackHistories }).catch((e) => console.warn('Failed to persist rollback shift request histories', e));
            }
          });
        }
      }

      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'Pending Approval',
                reviewedBy: undefined,
                reviewedAt: undefined,
                rejectionReason: undefined,
                needReviewReason: cleanReason || undefined
              }
            : r
        )
      );

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/requests/${requestId}/status`, {
            status: 'Pending Approval',
            needReviewReason: cleanReason || undefined
          })
            .catch((e) => console.warn('Failed to revert request status on backend', e));
        }
      });

      const reqDateLabel =
        req.endDate && req.endDate !== req.workDate
          ? `${req.workDate} s/d ${req.endDate}`
          : req.workDate;

      addActivityLog(
        'CANCEL_APPROVE_REQUEST',
        'request',
        `Membatalkan approve (Need Review) ${req.requestType} #${req.id} untuk ${req.requesterName} (${reqDateLabel}), status kembali Pending Approval${cleanReason ? ` — Alasan: ${cleanReason}` : ''}`,
        requestId
      );

      pushNotification(
        'Permintaan Perlu Review Ulang (Need Review)',
        `Persetujuan ${req.requestType} tanggal ${reqDateLabel} dibatalkan dan dikembalikan ke Need Review.${cleanReason ? ` Alasan: ${cleanReason}` : ''}`,
        'system',
        'Employee',
        req.requesterEmployeeId,
        '/requests'
      );

      if (req.replacementEmployeeId) {
        pushNotification(
          'Tukar Shift Perlu Review Ulang (Need Review)',
          `Persetujuan tukar shift bersama ${req.requesterName} tanggal ${reqDateLabel} dikembalikan ke Need Review.${cleanReason ? ` Alasan: ${cleanReason}` : ''}`,
          'system',
          'Employee',
          req.replacementEmployeeId,
          '/requests'
        );
      }

      return { success: true, message: 'Approve dibatalkan. Status dikembalikan ke Pending Approval (Need Review).' };
    },
    [requests, schedules, scheduleHistories, shifts, findEmployeeByIdentity, matchesEmployeeSchedule, getNowWITAString, currentUser, updateSchedule, deleteSchedule, persistScheduleToBackend, addActivityLog, pushNotification]
  );

  const rejectRequest = useCallback(
    (requestId: string, rejectionReason: string) => {
      const cleanReason = (rejectionReason || '').trim();
      setRequests((prev) =>
        prev.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: 'Rejected',
                rejectionReason: cleanReason,
                needReviewReason: undefined,
                reviewedBy: currentUser?.name,
                reviewedAt: getNowWITAString()
              }
            : r
        )
      );

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/requests/${requestId}/status`, {
            status: 'Rejected',
            rejectionReason: cleanReason
          })
            .catch((e) => console.warn('Failed to reject request on backend', e));
        }
      });

      const target = requests.find((r) => r.id === requestId);
      addActivityLog(
        'REJECT_REQUEST',
        'request',
        `Menolak request #${requestId}: ${cleanReason}`,
        requestId
      );

      if (target) {
        const rejectDateLabel =
          target.endDate && target.endDate !== target.workDate
            ? `${target.workDate} s/d ${target.endDate}`
            : target.workDate;
        pushNotification(
          'Permintaan Ditolak',
          `Pengajuan ${target.requestType} tanggal ${rejectDateLabel} ditolak. Alasan: ${cleanReason}`,
          'system',
          'Employee',
          target.requesterEmployeeId,
          '/requests'
        );
        if (target.replacementEmployeeId) {
          pushNotification(
            'Tukar Shift Ditolak',
            `Pengajuan tukar shift bersama ${target.requesterName} tanggal ${target.workDate} ditolak. Alasan: ${cleanReason}`,
            'system',
            'Employee',
            target.replacementEmployeeId,
            '/requests'
          );
        }
      }
    },
    [requests, currentUser, getNowWITAString, addActivityLog, pushNotification]
  );

  const cancelRequest = useCallback(
    (requestId: string) => {
      setRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: 'Cancelled' } : r))
      );
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/requests/${requestId}/status`, { status: 'Cancelled' })
            .catch((e) => console.warn('Failed to cancel request on backend', e));
        }
      });
      addActivityLog('CANCEL_REQUEST', 'request', `Membatalkan permohonan request #${requestId}`, requestId);
    },
    [addActivityLog]
  );

  const deleteRequest = useCallback(
    (requestId: string) => {
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/requests/${requestId}`)
            .catch((e) => console.warn('Failed to delete request on backend', e));
        }
      });
      addActivityLog('DELETE_REQUEST', 'request', `Menghapus permohonan request #${requestId}`, requestId);
    },
    [addActivityLog]
  );

  // Workflow: Leaves (Cuti & Izin)
  const createLeave = useCallback(
    (leave: Omit<LeaveRecord, 'id' | 'createdAt' | 'status'>) => {
      const newLeave: LeaveRecord = {
        ...leave,
        id: `leave_${Date.now()}`,
        status: 'Pending',
        createdAt: getNowWITAString()
      };
      setLeaves((prev) => [newLeave, ...prev]);

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/leaves', {
            id: newLeave.id,
            employee_id: newLeave.employeeId,
            employee_name: newLeave.employeeName,
            type: newLeave.type,
            start_date: newLeave.startDate,
            end_date: newLeave.endDate,
            reason: newLeave.reason,
            status: newLeave.status
          }).catch((e) => console.warn('Failed to persist leave to backend', e));
        }
      });

      addActivityLog(
        'CREATE_LEAVE',
        'leave',
        `${leave.employeeName} mengajukan ${leave.type} (${leave.startDate} s.d ${leave.endDate})`,
        newLeave.id
      );

      pushNotification(
        'Pengajuan Cuti / Izin Baru',
        `${leave.employeeName} mengajukan ${leave.type} periode ${leave.startDate} s.d ${leave.endDate}.`,
        'leave_status',
        'SPV',
        undefined,
        '/management/leave'
      );
    },
    [getNowWITAString, addActivityLog, pushNotification]
  );

  const approveLeave = useCallback(
    (leaveId: string) => {
      const target = leaves.find((l) => l.id === leaveId);
      if (!target) return;

      const nowStr = getNowWITAString();
      setLeaves((prev) =>
        prev.map((l) =>
          l.id === leaveId
            ? {
                ...l,
                status: 'Approved',
                rejectionReason: undefined,
                needReviewReason: undefined,
                reviewedBy: currentUser?.name,
                reviewedAt: nowStr
              }
            : l
        )
      );
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/leaves/${leaveId}/status`, { status: 'Approved' })
            .catch((e) => console.warn('Failed to approve leave on backend', e));
        }
      });

      // Generate all dates in the range [startDate, endDate]
      const leaveDates: string[] = [];
      const curr = parseLocalDate(target.startDate);
      const end = parseLocalDate(target.endDate);
      while (curr <= end) {
        leaveDates.push(formatLocalDateIso(curr));
        curr.setDate(curr.getDate() + 1);
      }

      const emp = employees.find(
        (e) =>
          e.id === target.employeeId ||
          e.employeeNo === target.employeeId ||
          (target.employeeName && e.name.trim().toLowerCase() === target.employeeName.trim().toLowerCase())
      );

      // Determine shift code based on leave type: Cuti, Sakit, or Ijin
      const getLeaveShiftCode = (typeStr: string): string => {
        const t = (typeStr || '').toLowerCase();
        if (t.includes('sakit')) return 'Sakit';
        if (t.includes('khusus') || t.includes('ijin') || t.includes('izin')) return 'Ijin';
        return 'Cuti';
      };
      const targetShiftCode = getLeaveShiftCode(target.type);
      const dateRangeLabel =
        target.startDate === target.endDate ? target.startDate : `${target.startDate} s/d ${target.endDate}`;
      const reasonSuffix = target.reason ? ` • ${target.reason}` : '';
      const leaveNote = `[${targetShiftCode}] ${target.type} (${dateRangeLabel})${reasonSuffix}`;

      // Auto update active work shift on roster to Cuti/Sakit/Ijin during approved leave dates and deploy immediately to PostgreSQL!
      const matchesEmp = (s: ScheduleAssignment) =>
        s.employeeId === target.employeeId ||
        s.employeeCode === target.employeeId ||
        (emp && s.employeeId === emp.id) ||
        (emp && s.employeeId === emp.employeeNo) ||
        (emp && s.employeeCode === emp.employeeNo);

      const affectedRecords: ScheduleAssignment[] = [];
      const leaveHistories: ScheduleHistoryItem[] = [];
      const histBase = Date.now();
      const updatedSchedules = schedules.map((s) => {
        if (matchesEmp(s) && leaveDates.includes(s.date)) {
          const rec: ScheduleAssignment = {
            ...s,
            shiftCode: targetShiftCode,
            jobdeskCode: undefined,
            location: undefined,
            publicationStatus: 'Published' as const,
            note: leaveNote,
            updatedAt: nowStr,
            updatedBy: currentUser?.name
          };
          affectedRecords.push(rec);
          leaveHistories.push({
            id: `hist_leave_${histBase}_${s.date}_${leaveHistories.length}`,
            assignmentId: s.id,
            employeeId: s.employeeId,
            employeeName: s.employeeName,
            workDate: s.date,
            action: 'UPDATE',
            beforeData: {
              shiftCode: s.shiftCode,
              jobdeskCode: s.jobdeskCode,
              agent: s.agent,
              location: s.location,
              publicationStatus: s.publicationStatus
            },
            afterData: {
              shiftCode: targetShiftCode,
              publicationStatus: 'Published'
            },
            changedByUserId: currentUser?.id || 'sys',
            changedByName: currentUser?.name || 'Approver',
            changedAt: nowStr,
            timestamp: histBase + leaveHistories.length
          });
          return rec;
        }
        return s;
      });

      leaveDates.forEach((dateStr, idx) => {
        const exists = updatedSchedules.some((s) => matchesEmp(s) && s.date === dateStr);
        if (!exists) {
          const newRec: ScheduleAssignment = {
            id: `sched_leave_${histBase}_${dateStr}`,
            employeeId: emp?.id || target.employeeId,
            employeeName: emp?.name || target.employeeName,
            employeeCode: emp?.employeeNo || 'CTSO-0000',
            date: dateStr,
            shiftCode: targetShiftCode,
            jobdeskCode: undefined,
            location: undefined,
            publicationStatus: 'Published' as const,
            note: leaveNote,
            createdAt: nowStr,
            createdBy: currentUser?.name || 'Approver',
            updatedAt: nowStr
          };
          affectedRecords.push(newRec);
          updatedSchedules.push(newRec);
          leaveHistories.push({
            id: `hist_leave_${histBase}_new_${idx}`,
            assignmentId: newRec.id,
            employeeId: newRec.employeeId,
            employeeName: newRec.employeeName,
            workDate: dateStr,
            action: 'CREATE',
            beforeData: null,
            afterData: {
              shiftCode: targetShiftCode,
              publicationStatus: 'Published'
            },
            changedByUserId: currentUser?.id || 'sys',
            changedByName: currentUser?.name || 'Approver',
            changedAt: nowStr,
            timestamp: histBase + leaveHistories.length
          });
        }
      });

      setSchedules(updatedSchedules);
      affectedRecords.forEach((rec) => persistScheduleToBackend(rec));
      if (leaveHistories.length > 0) {
        setScheduleHistories((prev) => [...leaveHistories, ...prev].slice(0, 1000));
        apiClient.isBackendAvailable().then((isUp) => {
          if (isUp) {
            apiClient.post('/schedule-histories', { items: leaveHistories }).catch((e) => console.warn('Failed to persist leave schedule histories', e));
          }
        });
      }

      addActivityLog(
        'APPROVE_LEAVE',
        'leave',
        `Menyetujui ${target.type} untuk ${target.employeeName} (${target.startDate} s.d ${target.endDate}) & deploy ke roster schedule & jobdesk`,
        leaveId
      );

      pushNotification(
        'Pengajuan Cuti Disetujui & Diterapkan',
        `${target.type} Anda tanggal ${target.startDate} s.d ${target.endDate} telah disetujui dan langsung di-deploy ke jadwal & jobdesk sebagai status OFF.`,
        'leave_status',
        'Employee',
        target.employeeId,
        '/schedule'
      );
    },
    [leaves, schedules, employees, getNowWITAString, currentUser, persistScheduleToBackend, addActivityLog, pushNotification]
  );

  // Cancel Approve (Need Review): revert Approved leave back to Pending & rollback leave roster changes
  const cancelApproveLeave = useCallback(
    (leaveId: string, needReviewReason?: string) => {
      const target = leaves.find((l) => l.id === leaveId);
      if (!target) return { success: false, message: 'Pengajuan cuti/izin tidak ditemukan.' };
      if (target.status !== 'Approved') {
        return { success: false, message: 'Hanya pengajuan berstatus Approved yang dapat dikembalikan ke Need Review.' };
      }
      const cleanReason = (needReviewReason || '').trim();

      const nowStr = getNowWITAString();
      const histBase = Date.now();
      const leaveDates: string[] = [];
      const curr = parseLocalDate(target.startDate);
      const end = parseLocalDate(target.endDate);
      while (curr <= end) {
        leaveDates.push(formatLocalDateIso(curr));
        curr.setDate(curr.getDate() + 1);
      }

      const emp = findEmployeeByIdentity(target.employeeId, target.employeeName);
      const deletedIds: string[] = [];
      const restoredRecords: ScheduleAssignment[] = [];
      const rollbackHistories: ScheduleHistoryItem[] = [];

      const nextSchedules: ScheduleAssignment[] = [];
      schedules.forEach((s) => {
        if (matchesEmployeeSchedule(s, emp, target.employeeId) && leaveDates.includes(s.date)) {
          const hist = scheduleHistories.find(
            (h) =>
              h.workDate === s.date &&
              (h.assignmentId === s.id ||
                h.employeeId === s.employeeId ||
                (emp && (h.employeeId === emp.id || h.employeeId === emp.employeeNo))) &&
              ['Cuti', 'Sakit', 'Ijin'].includes(h.afterData?.shiftCode || '')
          );

          if (s.id.startsWith('sched_leave_') || hist?.action === 'CREATE') {
            deletedIds.push(s.id);
            rollbackHistories.push({
              id: `hist_unleave_${histBase}_${s.date}`,
              assignmentId: s.id,
              employeeId: s.employeeId,
              employeeName: s.employeeName,
              workDate: s.date,
              action: 'DELETE',
              beforeData: {
                shiftCode: s.shiftCode,
                jobdeskCode: s.jobdeskCode,
                agent: s.agent,
                location: s.location,
                publicationStatus: s.publicationStatus
              },
              afterData: null,
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + rollbackHistories.length
            });
            return;
          }

          if (hist?.beforeData?.shiftCode) {
            const restored: ScheduleAssignment = {
              ...s,
              shiftCode: hist.beforeData.shiftCode,
              jobdeskCode: hist.beforeData.jobdeskCode,
              agent: hist.beforeData.agent,
              location: hist.beforeData.location as ScheduleAssignment['location'],
              publicationStatus: (hist.beforeData.publicationStatus as 'Draft' | 'Published') || 'Published',
              note:
                s.note && (s.note.startsWith('[Cuti]') || s.note.startsWith('[Sakit]') || s.note.startsWith('[Ijin]'))
                  ? undefined
                  : s.note,
              updatedAt: nowStr,
              updatedBy: currentUser?.name
            };
            restoredRecords.push(restored);
            nextSchedules.push(restored);
            rollbackHistories.push({
              id: `hist_unleave_${histBase}_${s.date}`,
              assignmentId: restored.id,
              employeeId: restored.employeeId,
              employeeName: restored.employeeName,
              workDate: s.date,
              action: 'UPDATE',
              beforeData: {
                shiftCode: s.shiftCode,
                jobdeskCode: s.jobdeskCode,
                agent: s.agent,
                location: s.location,
                publicationStatus: s.publicationStatus
              },
              afterData: hist.beforeData,
              changedByUserId: currentUser?.id || 'sys',
              changedByName: currentUser?.name || 'Approver',
              changedAt: nowStr,
              timestamp: histBase + rollbackHistories.length
            });
            return;
          }

          if (['Sakit', 'Cuti', 'Ijin'].includes(s.shiftCode)) {
            deletedIds.push(s.id);
            return;
          }
        }
        nextSchedules.push(s);
      });

      setSchedules(nextSchedules);
      restoredRecords.forEach((rec) => persistScheduleToBackend(rec));
      deletedIds.forEach((id) => {
        apiClient.delete(`/schedules/${id}`).catch((e) => console.warn('Failed to delete leave schedule on rollback', e));
      });
      if (rollbackHistories.length > 0) {
        setScheduleHistories((prev) => [...rollbackHistories, ...prev].slice(0, 1000));
        apiClient.isBackendAvailable().then((isUp) => {
          if (isUp) {
            apiClient.post('/schedule-histories', { items: rollbackHistories }).catch((e) => console.warn('Failed to persist rollback leave histories', e));
          }
        });
      }

      setLeaves((prev) =>
        prev.map((l) =>
          l.id === leaveId
            ? {
                ...l,
                status: 'Pending',
                reviewedBy: undefined,
                reviewedAt: undefined,
                rejectionReason: undefined,
                needReviewReason: cleanReason || undefined
              }
            : l
        )
      );

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/leaves/${leaveId}/status`, {
            status: 'Pending',
            needReviewReason: cleanReason || undefined
          })
            .catch((e) => console.warn('Failed to revert leave status on backend', e));
        }
      });

      addActivityLog(
        'CANCEL_APPROVE_LEAVE',
        'leave',
        `Membatalkan approve (Need Review) ${target.type} untuk ${target.employeeName} (${target.startDate} s.d ${target.endDate}), status kembali Pending${cleanReason ? ` — Alasan: ${cleanReason}` : ''}`,
        leaveId
      );

      pushNotification(
        'Pengajuan Cuti / Izin Perlu Review Ulang',
        `Persetujuan ${target.type} (${target.startDate} s.d ${target.endDate}) dibatalkan dan dikembalikan ke Need Review.${cleanReason ? ` Alasan: ${cleanReason}` : ''}`,
        'leave_status',
        'Employee',
        target.employeeId,
        '/requests'
      );

      return { success: true, message: 'Approve cuti/izin dibatalkan. Status dikembalikan ke Pending (Need Review).' };
    },
    [leaves, schedules, scheduleHistories, findEmployeeByIdentity, matchesEmployeeSchedule, getNowWITAString, currentUser, persistScheduleToBackend, addActivityLog, pushNotification]
  );

  const rejectLeave = useCallback(
    (leaveId: string, rejectionReason?: string) => {
      const cleanReason = (rejectionReason || '').trim();
      const target = leaves.find((l) => l.id === leaveId);
      if (target) {
        // Rollback any automated leave assignments created for this leave
        const emp = employees.find((e) => e.id === target.employeeId || e.employeeNo === target.employeeId);
        setSchedules((prev) =>
          prev.filter(
            (s) =>
              !(
                (s.employeeId === target.employeeId || (emp && s.employeeId === emp.id) || (emp && s.employeeCode === emp.employeeNo)) &&
                s.date >= target.startDate &&
                s.date <= target.endDate &&
                (s.id.startsWith('sched_leave_') || ['Sakit', 'Cuti', 'Ijin'].includes(s.shiftCode))
              )
          )
        );
      }
      setLeaves((prev) =>
        prev.map((l) =>
          l.id === leaveId
            ? {
                ...l,
                status: 'Rejected',
                rejectionReason: cleanReason || undefined,
                needReviewReason: undefined,
                reviewedBy: currentUser?.name,
                reviewedAt: getNowWITAString()
              }
            : l
        )
      );
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/leaves/${leaveId}/status`, {
            status: 'Rejected',
            rejectionReason: cleanReason || undefined
          })
            .catch((e) => console.warn('Failed to reject leave on backend', e));
        }
      });
      addActivityLog(
        'REJECT_LEAVE',
        'leave',
        `Menolak ${target?.type || 'cuti'} #${leaveId}${cleanReason ? `: ${cleanReason}` : ''}`,
        leaveId
      );
      if (target) {
        pushNotification(
          'Pengajuan Cuti / Izin Ditolak',
          `${target.type} Anda (${target.startDate} s.d ${target.endDate}) ditolak.${cleanReason ? ` Alasan: ${cleanReason}` : ''}`,
          'leave_status',
          'Employee',
          target.employeeId,
          '/requests'
        );
      }
    },
    [leaves, employees, currentUser, getNowWITAString, addActivityLog, pushNotification]
  );

  const cancelLeave = useCallback(
    (leaveId: string) => {
      const target = leaves.find((l) => l.id === leaveId);
      if (target) {
        // Rollback any automated leave assignments created for this leave
        const emp = employees.find((e) => e.id === target.employeeId || e.employeeNo === target.employeeId);
        setSchedules((prev) =>
          prev.filter(
            (s) =>
              !(
                (s.employeeId === target.employeeId || (emp && s.employeeId === emp.id) || (emp && s.employeeCode === emp.employeeNo)) &&
                s.date >= target.startDate &&
                s.date <= target.endDate &&
                (s.id.startsWith('sched_leave_') || ['Sakit', 'Cuti', 'Ijin'].includes(s.shiftCode))
              )
          )
        );
      }
      setLeaves((prev) =>
        prev.map((l) => (l.id === leaveId ? { ...l, status: 'Cancelled' } : l))
      );
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/leaves/${leaveId}/status`, { status: 'Cancelled' })
            .catch((e) => console.warn('Failed to cancel leave on backend', e));
        }
      });
      addActivityLog('CANCEL_LEAVE', 'leave', `Membatalkan pengajuan cuti #${leaveId}`, leaveId);
    },
    [leaves, employees, addActivityLog]
  );

  const deleteLeave = useCallback(
    (leaveId: string) => {
      setLeaves((prev) => prev.filter((l) => l.id !== leaveId));
      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/leaves/${leaveId}`)
            .catch((e) => console.warn('Failed to delete leave on backend', e));
        }
      });
      addActivityLog('DELETE_LEAVE', 'leave', `Menghapus pengajuan cuti #${leaveId}`, leaveId);
    },
    [addActivityLog]
  );

  // Master Data Add/Update
  const addShift = useCallback(
    (shift: Omit<ShiftMasterItem, 'id'>) => {
      const tempId = `sh_${Date.now()}`;
      const newShift: ShiftMasterItem = { ...shift, id: tempId };
      setShifts((prev) => {
        const next = [...prev, newShift];
        syncDynamicStyles(next, jobdesks);
        return next;
      });

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient
            .post<any>('/shifts', {
              code: shift.code,
              name: shift.name,
              start_time: shift.startTime,
              end_time: shift.endTime,
              end_day_offset: shift.endDayOffset || 0,
              color: shift.color || '#0284C7',
              is_off: shift.isOff || false,
              is_active: shift.status === 'active'
            })
            .then((res) => {
              const serverId = res.data?.data?.id;
              if (serverId && serverId !== tempId) {
                setShifts((prev) => prev.map((s) => (s.id === tempId ? { ...s, id: serverId } : s)));
              }
            })
            .catch((e) => console.warn('Failed to add shift on backend', e));
        }
      });

      addActivityLog('CREATE_SHIFT_MASTER', 'schedule', `Menambah master schedule ${shift.name} (${shift.code})`);
    },
    [addActivityLog, jobdesks]
  );

  const updateShift = useCallback(
    (id: string, shift: Partial<ShiftMasterItem>) => {
      let oldCode: string | undefined;
      let currentCode: string | undefined;
      setShifts((prev) => {
        const found = prev.find((s) => s.id === id);
        if (found) {
          currentCode = found.code;
          if (shift.code && shift.code !== found.code) {
            oldCode = found.code;
          }
        }
        const next = prev.map((s) => (s.id === id ? { ...s, ...shift } : s));
        syncDynamicStyles(next, jobdesks);
        return next;
      });
      if (oldCode && shift.code) {
        const newCode = shift.code;
        setSchedules((prev) =>
          prev.map((sc) => (sc.shiftCode === oldCode ? { ...sc, shiftCode: newCode } : sc))
        );
      }

      apiClient.isBackendAvailable().then(async (isUp) => {
        if (isUp) {
          const payload = {
            code: shift.code,
            name: shift.name,
            start_time: shift.startTime,
            end_time: shift.endTime,
            end_day_offset: shift.endDayOffset,
            color: shift.color,
            is_off: shift.isOff,
            is_active: shift.status ? shift.status === 'active' : undefined
          };
          const res = await apiClient.put(`/shifts/${encodeURIComponent(id)}`, payload);
          if (!res.success && (currentCode || shift.code)) {
            const fallbackCode = currentCode || shift.code || '';
            await apiClient.put(`/shifts/${encodeURIComponent(fallbackCode)}`, payload);
          }
        }
      });

      addActivityLog('UPDATE_SHIFT_MASTER', 'schedule', `Memperbarui master schedule #${id}`);
    },
    [addActivityLog, jobdesks]
  );

  const deleteShift = useCallback(
    (id: string) => {
      const target = shifts.find((s) => s.id === id || s.code === id);
      if (!target) return { success: false, error: 'Shift tidak ditemukan.' };

      const usedCount = schedules.filter((s) => s.shiftCode === target.code).length;
      if (usedCount > 0) {
        return {
          success: false,
          error: `Shift ${target.code} sedang digunakan oleh ${usedCount} assignment jadwal aktif. Hapus atau pindahkan jadwal terkait terlebih dahulu.`
        };
      }

      setShifts((prev) => prev.filter((s) => s.id !== target.id && s.code !== target.code));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/shifts/${target.id}`).catch(() => {
            // Fallback delete by code
            apiClient.delete(`/shifts/${encodeURIComponent(target.code)}`).catch((e) =>
              console.warn('Failed to delete shift on backend', e)
            );
          });
        }
      });

      addActivityLog('DELETE_SHIFT_MASTER', 'schedule', `Menghapus master shift ${target.name} (${target.code})`);
      return { success: true };
    },
    [shifts, schedules, addActivityLog]
  );

  const addJobdesk = useCallback(
    (jobdesk: Omit<JobdeskItem, 'id'>) => {
      const newJd: JobdeskItem = { ...jobdesk, id: `jd_${Date.now()}` };
      setJobdesks((prev) => sortJobdesksByCode([...prev, newJd]));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/jobdesks', {
            code: jobdesk.code,
            name: jobdesk.name,
            description: jobdesk.description || '',
            color: jobdesk.color || '#38BDF8',
            is_active: jobdesk.status === 'active'
          }).catch((e) => console.warn('Failed to add jobdesk on backend', e));
        }
      });

      addActivityLog('CREATE_JOBDESK_MASTER', 'schedule', `Menambah kode jobdesk ${jobdesk.code}`);
    },
    [addActivityLog]
  );

  const updateJobdesk = useCallback(
    (id: string, jobdesk: Partial<JobdeskItem>) => {
      let oldCode: string | undefined;
      setJobdesks((prev) => {
        const found = prev.find((j) => j.id === id);
        if (found && jobdesk.code && jobdesk.code !== found.code) {
          oldCode = found.code;
        }
        return sortJobdesksByCode(prev.map((j) => (j.id === id ? { ...j, ...jobdesk } : j)));
      });
      if (oldCode && jobdesk.code) {
        const newCode = jobdesk.code;
        setSchedules((prev) =>
          prev.map((sc) => (sc.jobdeskCode === oldCode ? { ...sc, jobdeskCode: newCode } : sc))
        );
      }

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/jobdesks/${id}`, {
            code: jobdesk.code,
            name: jobdesk.name,
            description: jobdesk.description,
            color: jobdesk.color,
            is_active: jobdesk.status ? jobdesk.status === 'active' : undefined
          }).catch((e) => console.warn('Failed to update jobdesk on backend', e));
        }
      });

      addActivityLog('UPDATE_JOBDESK_MASTER', 'schedule', `Memperbarui master jobdesk #${id}`);
    },
    [addActivityLog]
  );

  const deleteJobdesk = useCallback(
    (id: string) => {
      const target = jobdesks.find((j) => j.id === id || j.code === id);
      if (!target) return { success: false, error: 'Jobdesk tidak ditemukan.' };

      const usedCount = schedules.filter((s) => s.jobdeskCode === target.code).length;
      if (usedCount > 0) {
        return {
          success: false,
          error: `Jobdesk ${target.code} sedang dialokasikan pada ${usedCount} assignment jadwal aktif. Ubah alokasi tugas terlebih dahulu.`
        };
      }

      setJobdesks((prev) => prev.filter((j) => j.id !== target.id && j.code !== target.code));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/jobdesks/${target.id}`).catch(() => {
            apiClient.delete(`/jobdesks/${encodeURIComponent(target.code)}`).catch((e) =>
              console.warn('Failed to delete jobdesk on backend', e)
            );
          });
        }
      });

      addActivityLog('DELETE_JOBDESK_MASTER', 'schedule', `Menghapus master jobdesk ${target.name} (${target.code})`);
      return { success: true };
    },
    [jobdesks, schedules, addActivityLog]
  );

  const addEmployee = useCallback(
    (employee: Omit<EmployeeItem, 'id'>) => {
      const assignedColor = employee.avatarColor || pickUnusedAvatarColor(employees);
      const newEmp: EmployeeItem = { ...employee, avatarColor: assignedColor, id: `emp_${Date.now()}` };
      setEmployees((prev) => dedupeEmployees([...prev, newEmp]));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/employees', {
            employee_no: employee.employeeNo,
            name: employee.name,
            nickname: employee.nickname?.trim() || null,
            gender: employee.gender || 'male',
            religion: employee.religion?.trim() || null,
            role: employee.role,
            level: employee.level || 'Junior',
            status: employee.status || 'active',
            default_location: employee.defaultLocation || 'Badung',
            email: employee.email || null,
            avatar_color: assignedColor
          }).catch((e) => console.warn('Failed to persist employee to backend', e));
        }
      });

      addActivityLog('CREATE_EMPLOYEE', 'employee', `Menambah karyawan baru ${employee.name} (${employee.employeeNo})`);
    },
    [employees, addActivityLog]
  );

  const updateEmployee = useCallback(
    (id: string, employee: Partial<EmployeeItem>) => {
      const prevEmp = employees.find((e) => e.id === id);
      setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...employee } : e)));

      const nextEmpNo = employee.employeeNo?.trim() || prevEmp?.employeeNo;
      const nextEmpName = employee.name?.trim() || prevEmp?.name;
      const nextEmpEmail = employee.email?.trim().toLowerCase() || prevEmp?.email;
      const nextEmpRole = employee.role || prevEmp?.role;
      const nextEmpStatus = employee.status || prevEmp?.status;
      const nextAvatar = nextEmpName
        ? nextEmpName
            .split(' ')
            .map((w) => w[0])
            .join('')
            .substring(0, 2)
            .toUpperCase()
        : undefined;

      // Cascade ALL shared Employee fields (ID, Name, Email, Role, Status) to Schedules, linked User Account, and Current Session
      if (
        prevEmp &&
        (employee.employeeNo ||
          employee.name ||
          employee.email ||
          employee.role ||
          employee.status)
      ) {
        if (nextEmpNo && nextEmpName && (nextEmpNo !== prevEmp.employeeNo || nextEmpName !== prevEmp.name)) {
          setSchedules((prev) =>
            prev.map((s) =>
              s.employeeId === id ||
              s.employeeCode === prevEmp.employeeNo ||
              s.employeeId === prevEmp.employeeNo
                ? { ...s, employeeCode: nextEmpNo, employeeName: nextEmpName }
                : s
            )
          );
        }

        const prevEmailLower = (prevEmp.email || '').trim().toLowerCase();
        const prevNameLower = (prevEmp.name || '').trim().toLowerCase();
        setUsers((prev) =>
          prev.map((u) => {
            const matches =
              u.employeeId === id ||
              (prevEmailLower && (u.email || '').trim().toLowerCase() === prevEmailLower) ||
              (prevEmp.employeeNo && (u.userId || '').trim().toLowerCase() === prevEmp.employeeNo.trim().toLowerCase()) ||
              (prevNameLower && (u.name || '').trim().toLowerCase() === prevNameLower);
            if (!matches) return u;
            return {
              ...u,
              employeeId: id,
              userId: nextEmpNo || u.userId,
              name: nextEmpName || u.name,
              email: nextEmpEmail || u.email,
              role: (nextEmpRole as User['role']) || u.role,
              status:
                u.status === 'pending' && nextEmpStatus === 'inactive'
                  ? 'pending'
                  : (nextEmpStatus as User['status']) || u.status,
              avatarText: nextAvatar || u.avatarText
            };
          })
        );

        setCurrentUser((prev) => {
          if (!prev) return prev;
          const matches =
            prev.employeeId === id ||
            (prevEmailLower && (prev.email || '').trim().toLowerCase() === prevEmailLower) ||
            (prevEmp.employeeNo && (prev.userId || '').trim().toLowerCase() === prevEmp.employeeNo.trim().toLowerCase()) ||
            (prevNameLower && (prev.name || '').trim().toLowerCase() === prevNameLower);
          if (!matches) return prev;
          return {
            ...prev,
            employeeId: id,
            userId: nextEmpNo || prev.userId,
            name: nextEmpName || prev.name,
            email: nextEmpEmail || prev.email,
            role: (nextEmpRole as User['role']) || prev.role,
            status:
              prev.status === 'pending' && nextEmpStatus === 'inactive'
                ? 'pending'
                : (nextEmpStatus as User['status']) || prev.status,
            avatarText: nextAvatar || prev.avatarText
          };
        });
      }

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/employees/${id}`, {
            employee_no: employee.employeeNo,
            name: employee.name,
            ...(employee.nickname !== undefined ? { nickname: employee.nickname.trim() || null } : {}),
            ...(employee.gender !== undefined ? { gender: employee.gender } : {}),
            ...(employee.religion !== undefined ? { religion: employee.religion.trim() || null } : {}),
            role: employee.role,
            level: employee.level,
            status: employee.status,
            default_location: employee.defaultLocation,
            email: employee.email,
            ...(employee.avatarColor !== undefined ? { avatar_color: employee.avatarColor } : {})
          }).catch((e) => console.warn('Failed to update employee on backend', e));
        }
      });

      addActivityLog('UPDATE_EMPLOYEE', 'employee', `Memperbarui data karyawan #${id}`);
    },
    [employees, addActivityLog]
  );

  const deleteEmployee = useCallback(
    (id: string) => {
      const target = employees.find((e) => e.id === id);
      if (!target) return { success: false, error: 'Data karyawan tidak ditemukan.' };

      const linkedUsers = users.filter((u) => userMatchesEmployee(u, target));
      if (currentUser && linkedUsers.some((u) => u.id === currentUser.id)) {
        return { success: false, error: 'Akun yang sedang aktif login tidak dapat dihapus.' };
      }
      const linkedUserIds = new Set(linkedUsers.map((u) => u.id));

      setEmployees((prev) => prev.filter((e) => e.id !== id));
      if (linkedUserIds.size > 0) {
        setUsers((prev) => prev.filter((u) => !linkedUserIds.has(u.id)));
      }
      setSchedules((prev) =>
        prev.filter(
          (s) =>
            s.employeeId !== id &&
            s.employeeCode !== target.employeeNo &&
            s.employeeId !== target.employeeNo
        )
      );

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/employees/${id}`).catch((e) => console.warn('Failed to delete employee on backend', e));
        }
      });

      const linkedNote =
        linkedUsers.length > 0
          ? ` beserta akun ${linkedUsers.map((u) => u.email).join(', ')}`
          : '';
      addActivityLog(
        'DELETE_EMPLOYEE',
        'employee',
        `Menghapus data karyawan ${target.name} (${target.employeeNo})${linkedNote}`
      );
      return { success: true };
    },
    [employees, users, userMatchesEmployee, addActivityLog]
  );

  const markNotificationAsRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  }, []);

  const markAllNotificationsAsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    saveState('notifications', []);
    addActivityLog('CLEAR_NOTIFICATIONS', 'auth', 'Membersihkan seluruh daftar notifikasi');
  }, [addActivityLog]);

  const addAnnouncement = useCallback(
    (ann: Omit<AnnouncementItem, 'id' | 'createdAt' | 'authorName'>) => {
      const newAnn: AnnouncementItem = {
        ...ann,
        id: `ann_${Date.now()}`,
        authorName: currentUser?.name || 'Administrator',
        createdAt: getNowWITAString()
      };
      setAnnouncements((prev) => [newAnn, ...prev]);

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.post('/announcements', {
            id: newAnn.id,
            title: newAnn.title,
            content: newAnn.content,
            priority: 'Normal',
            status: newAnn.status,
            author_name: newAnn.authorName
          });
        }
      });

      addActivityLog('CREATE_ANNOUNCEMENT', 'announcement', `Membuat pengumuman: ${ann.title}`);

      if (ann.status === 'Published') {
        pushNotification('Pengumuman Baru', ann.title, 'announcement', 'all', undefined, '/management/announcements');
      }
    },
    [currentUser, getNowWITAString, addActivityLog, pushNotification]
  );

  const updateAnnouncement = useCallback(
    (id: string, ann: Partial<AnnouncementItem>) => {
      setAnnouncements((prev) => prev.map((a) => (a.id === id ? { ...a, ...ann } : a)));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.put(`/announcements/${id}`, {
            ...(ann.title !== undefined ? { title: ann.title } : {}),
            ...(ann.content !== undefined ? { content: ann.content } : {}),
            ...(ann.status !== undefined ? { status: ann.status } : {})
          });
        }
      });

      addActivityLog('UPDATE_ANNOUNCEMENT', 'announcement', `Memperbarui pengumuman #${id}`);
    },
    [addActivityLog]
  );

  const deleteAnnouncement = useCallback(
    (id: string) => {
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));

      apiClient.isBackendAvailable().then((isUp) => {
        if (isUp) {
          apiClient.delete(`/announcements/${id}`);
        }
      });

      addActivityLog('DELETE_ANNOUNCEMENT', 'announcement', `Menghapus pengumuman #${id}`);
    },
    [addActivityLog]
  );

  const updateSpvPermissions = useCallback(
    (perms: Partial<SpvPermissionConfig>) => {
      setSpvPermissions((prev) => ({ ...prev, ...perms }));
      addActivityLog('UPDATE_PERMISSIONS', 'permission', 'Memperbarui matriks permission operasional SPV');
    },
    [addActivityLog]
  );

  const updateEmployeePermissions = useCallback(
    (perms: Partial<EmployeePermissionConfig>) => {
      setEmployeePermissions((prev) => ({ ...prev, ...perms }));
      addActivityLog('UPDATE_PERMISSIONS', 'permission', 'Memperbarui matriks permission operasional Employee');
    },
    [addActivityLog]
  );

  const updateRoleAccessMatrix = useCallback(
    (role: 'Employee' | 'SPV', perms: RolePagePermissions) => {
      setRoleAccessMatrix((prev) =>
        mergeRoleAccessMatrix({
          ...prev,
          [role]: { ...prev[role], ...perms },
        })
      );
      addActivityLog(
        'UPDATE_PERMISSIONS',
        'permission',
        `Memperbarui hak akses halaman untuk role ${role === 'Employee' ? 'Employee (Staff)' : 'Supervisor (SPV)'}`
      );
    },
    [addActivityLog]
  );

  const getPageAccess = useCallback(
    (pageKey: string): PageAccessLevel => {
      const role = currentUser?.role;
      if (!role || role === 'Admin' || (role as string) === 'Administrator') return 'edit';
      if (role === 'SPV') return roleAccessMatrix.SPV[pageKey] || 'no_access';
      return roleAccessMatrix.Employee[pageKey] || 'no_access';
    },
    [currentUser?.role, roleAccessMatrix]
  );

  // Unified Single-Source-of-Truth Employee ID across all pages (Employees <-> User Accounts <-> Schedules <-> Session)
  const resolvedEmployees = useMemo(() => {
    return dedupeEmployees(employees);
  }, [employees, dedupeEmployees]);

  const resolvedUsers = useMemo(() => {
    const mapped = users.map((u) => {
      const uEmpId = (u.employeeId || '').trim().toLowerCase();
      const uUserId = (u.userId || '').trim().toLowerCase();
      const uEmail = (u.email || '').trim().toLowerCase();
      const uName = (u.name || '').trim().toLowerCase();
      const linked = resolvedEmployees.find(
        (e) =>
          (uEmpId && (e.id.toLowerCase() === uEmpId || (e.employeeNo || '').trim().toLowerCase() === uEmpId)) ||
          (uUserId && (e.employeeNo || '').trim().toLowerCase() === uUserId) ||
          (e.email && uEmail && e.email.trim().toLowerCase() === uEmail) ||
          (e.name && uName && e.name.trim().toLowerCase() === uName)
      );
      if (!linked) return u;
      const syncedName = linked.name || u.name;
      const syncedEmail = linked.email || u.email;
      const syncedRole = (linked.role as User['role']) || u.role;
      const syncedStatus = (linked.status as User['status']) || u.status;
      const syncedAvatar =
        syncedName
          .split(' ')
          .map((w) => w[0])
          .join('')
          .substring(0, 2)
          .toUpperCase() || u.avatarText;
      if (
        u.employeeId === linked.id &&
        u.userId === linked.employeeNo &&
        u.name === syncedName &&
        u.email === syncedEmail &&
        u.role === syncedRole &&
        u.status === syncedStatus
      ) {
        return u;
      }
      return {
        ...u,
        employeeId: linked.id,
        userId: linked.employeeNo,
        name: syncedName,
        email: syncedEmail,
        role: syncedRole,
        status: syncedStatus,
        avatarText: syncedAvatar
      };
    });
    return dedupeUsers(mapped, resolvedEmployees);
  }, [users, resolvedEmployees, dedupeUsers]);

  const resolvedCurrentUser = useMemo(() => {
    if (!currentUser) return null;
    const cEmpId = (currentUser.employeeId || '').trim().toLowerCase();
    const cUserId = (currentUser.userId || '').trim().toLowerCase();
    const cEmail = (currentUser.email || '').trim().toLowerCase();
    const cName = (currentUser.name || '').trim().toLowerCase();
    const linked = resolvedEmployees.find(
      (e) =>
        (cEmpId && (e.id.toLowerCase() === cEmpId || (e.employeeNo || '').trim().toLowerCase() === cEmpId)) ||
        (cUserId && (e.employeeNo || '').trim().toLowerCase() === cUserId) ||
        (e.email && cEmail && e.email.trim().toLowerCase() === cEmail) ||
        (e.name && cName && e.name.trim().toLowerCase() === cName)
    );
    if (!linked) return currentUser;
    if (currentUser.employeeId === linked.id && currentUser.userId === linked.employeeNo) {
      return currentUser;
    }
    return {
      ...currentUser,
      employeeId: linked.id,
      userId: linked.employeeNo
    };
  }, [currentUser, resolvedEmployees]);

  const resolvedSchedules = useMemo(() => {
    if (resolvedEmployees.length === 0) return schedules;
    return schedules.map((s) => {
      const linked = resolvedEmployees.find(
        (e) =>
          s.employeeId === e.id ||
          s.employeeId === e.employeeNo ||
          (s.employeeCode && s.employeeCode === e.employeeNo) ||
          (s.employeeName && e.name && s.employeeName.trim().toLowerCase() === e.name.trim().toLowerCase())
      );
      if (!linked) return s;
      if (s.employeeCode === linked.employeeNo && s.employeeName === linked.name) return s;
      return {
        ...s,
        employeeCode: linked.employeeNo,
        employeeName: linked.name
      };
    });
  }, [schedules, resolvedEmployees]);

  return (
    <AuthContext.Provider
      value={{
        currentUser: resolvedCurrentUser,
        sessionId,
        isAuthenticated: !!resolvedCurrentUser,
        switchUserRole,
        login,
        loginWithSsoCode,
        logout,
        employees: resolvedEmployees,
        shifts,
        jobdesks,
        teams,
        locations,
        spvPermissions,
        employeePermissions,
        roleAccessMatrix,
        getPageAccess,
        schedules: resolvedSchedules,
        scheduleHistories,
        activityLogs,
        requests,
        leaves,
        notifications,
        announcements,
        addSchedule,
        updateSchedule,
        deleteSchedule,
        scheduleUndoStacks,
        undoScheduleAction,
        publishSchedule,
        bulkAssignSchedule,
        copyPreviousSchedule,
        autoGenerateSchedule,
        deleteScheduleHistories,
        addActivityLog,
        addShift,
        updateShift,
        deleteShift,
        addJobdesk,
        updateJobdesk,
        deleteJobdesk,
        addEmployee,
        updateEmployee,
        deleteEmployee,
        createRequest,
        respondReplacementConsent,
        approveRequest,
        cancelApproveRequest,
        rejectRequest,
        cancelRequest,
        deleteRequest,
        createLeave,
        approveLeave,
        cancelApproveLeave,
        rejectLeave,
        cancelLeave,
        deleteLeave,
        markNotificationAsRead,
        markAllNotificationsAsRead,
        clearNotifications,
        addAnnouncement,
        updateAnnouncement,
        deleteAnnouncement,
        updateSpvPermissions,
        updateEmployeePermissions,
        updateRoleAccessMatrix,
        users: resolvedUsers,
        addUser,
        updateUser,
        changeOwnPassword,
        updateOwnProfile,
        deleteUser,
        register,
        syncToServer,
        refreshFromServer: () => syncWithServer(true)
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
