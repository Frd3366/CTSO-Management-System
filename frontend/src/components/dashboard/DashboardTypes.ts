import { EmployeeItem, ShiftMasterItem, WorkLocation } from '../../types';

export interface DashboardRosterItem {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  date: string;
  shiftCode: string;
  jobdeskCode?: string;
  agent?: string;
  location?: WorkLocation | string;
  publicationStatus?: 'Draft' | 'Published' | string;
  note?: string;
  role?: string;
  teamName?: string;
  isAutoOff?: boolean;
}

export interface DashboardKpis {
  totalEmployees: number;
  workingToday: number;
  offDay: number;
  unscheduledCount: number;
  badungShift: number;
  denpasarShift: number;
  workingAssignments: DashboardRosterItem[];
  offAssignments: DashboardRosterItem[];
  additionalLeaves: DashboardRosterItem[];
  unscheduledEmployees: EmployeeItem[];
}

export interface DashboardKanbanColumn {
  code: string;
  name: string;
  color: string;
  textColor?: string;
  items: DashboardRosterItem[];
}

export interface DashboardShiftGroup {
  shift: ShiftMasterItem;
  count: number;
  items: DashboardRosterItem[];
  isOff: boolean;
}

export interface DashboardServerSummary {
  date: string;
  hub: string;
  totalEmployees: number;
  workingToday: number;
  offDay: number;
  unscheduled: number;
  badungWorking: number;
  denpasarWorking: number;
  pendingRequests: number;
  pendingLeaves: number;
  generatedAt: string;
}
