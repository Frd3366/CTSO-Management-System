import { ActivityLogItem } from '../types';

const SCHEDULE_ROSTER_ACTIONS = new Set([
  'CREATE_ROSTER',
  'UPDATE_ROSTER',
  'DELETE_ROSTER',
  'UNDO_ROSTER',
  'PUBLISH_SCHEDULE',
  'COPY_SCHEDULE',
  'AUTO_GENERATE_SCHEDULE',
  'BULK_ASSIGN_SCHEDULE'
]);

const REQUEST_AND_LEAVE_ACTIONS = new Set([
  'CREATE_REQUEST',
  'REPLACEMENT_CONSENT',
  'APPROVE_REQUEST',
  'REJECT_REQUEST',
  'CANCEL_REQUEST',
  'DELETE_REQUEST',
  'CREATE_LEAVE',
  'APPROVE_LEAVE',
  'REJECT_LEAVE',
  'CANCEL_LEAVE',
  'DELETE_LEAVE'
]);

const MASTER_DATA_ACTIONS = new Set([
  'CREATE_SHIFT_MASTER',
  'UPDATE_SHIFT_MASTER',
  'DELETE_SHIFT_MASTER',
  'CREATE_JOBDESK_MASTER',
  'UPDATE_JOBDESK_MASTER',
  'DELETE_JOBDESK_MASTER'
]);

export const isScheduleLogAction = (action: string): boolean => {
  const act = (action || '').toUpperCase();
  return SCHEDULE_ROSTER_ACTIONS.has(act) || REQUEST_AND_LEAVE_ACTIONS.has(act);
};

export const isRequestOrLeaveAction = (action: string): boolean => {
  return REQUEST_AND_LEAVE_ACTIONS.has((action || '').toUpperCase());
};

export const isMasterManagementAction = (action: string): boolean => {
  return MASTER_DATA_ACTIONS.has((action || '').toUpperCase());
};

export const isScheduleActivityLog = (log: ActivityLogItem): boolean => {
  const act = (log.action || '').toUpperCase();
  if (MASTER_DATA_ACTIONS.has(act)) return false;
  if (isScheduleLogAction(act)) return true;
  if (log.entityType === 'request' || log.entityType === 'leave') return true;
  if (log.entityType === 'schedule') return true;
  return false;
};

export type ActivityCategory =
  | 'auth'
  | 'employee'
  | 'master'
  | 'permission'
  | 'announcement'
  | 'history';

export const getActivityLogCategory = (log: ActivityLogItem): ActivityCategory => {
  const act = (log.action || '').toUpperCase();
  if (MASTER_DATA_ACTIONS.has(act)) return 'master';
  if (act.includes('EMPLOYEE') || log.entityType === 'employee') return 'employee';
  if (act.includes('PERMISSION') || log.entityType === 'permission') return 'permission';
  if (act.includes('ANNOUNCEMENT') || log.entityType === 'announcement') return 'announcement';
  if (act.includes('HISTORY') || log.entityType === 'history') return 'history';
  return 'auth';
};

export const getActivityCategoryLabel = (cat: ActivityCategory): string => {
  switch (cat) {
    case 'auth':
      return 'Akun & Profil';
    case 'employee':
      return 'Employees';
    case 'master':
      return 'Schedule & Jobdesk Master';
    case 'permission':
      return 'Role & Permissions';
    case 'announcement':
      return 'Announcements';
    case 'history':
      return 'Penghapusan Histori';
  }
};
