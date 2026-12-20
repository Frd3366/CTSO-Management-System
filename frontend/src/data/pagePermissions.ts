import { PageAccessLevel, RoleAccessMatrix } from '../types';

export interface PagePermissionMeta {
  key: string;
  label: string;
  path: string;
  description: string;
  group: 'Operasional' | 'Management & Pengaturan';
}

export const APP_PERMISSION_PAGES: PagePermissionMeta[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    path: '/dashboard',
    description: 'Monitoring operasional harian, alokasi jobdesk, dan distribusi shift.',
    group: 'Operasional',
  },
  {
    key: 'my-status',
    label: 'My Status',
    path: '/my-status',
    description: 'Ringkasan jadwal pribadi, data masuk, dan data libur karyawan.',
    group: 'Operasional',
  },
  {
    key: 'schedule',
    label: 'Schedule',
    path: '/schedule',
    description: 'Roster jadwal shift harian, mingguan, bulanan, dan penanda hari besar/penting.',
    group: 'Operasional',
  },
  {
    key: 'jobdesk',
    label: 'Jobdesk',
    path: '/jobdesk',
    description: 'Alokasi tugas operasional CT1, CT2, dan CT4 per tanggal.',
    group: 'Operasional',
  },
  {
    key: 'agents',
    label: 'Agents',
    path: '/agents',
    description: 'Penugasan dan distribusi agent operasional per shift.',
    group: 'Operasional',
  },
  {
    key: 'requests',
    label: 'Requests & Leaves',
    path: '/requests',
    description: 'Pengajuan tukar shift, izin, sakit, cuti, dan proses persetujuan.',
    group: 'Operasional',
  },
  {
    key: 'analytics',
    label: 'Analytics',
    path: '/analytics',
    description: 'Statistik beban kerja, kehadiran, dan tren distribusi shift.',
    group: 'Operasional',
  },
  {
    key: 'reports',
    label: 'Reports',
    path: '/reports',
    description: 'Rekapitulasi laporan jadwal dan ekspor dokumen.',
    group: 'Operasional',
  },
  {
    key: 'announcements',
    label: 'Announcements',
    path: '/management/announcements',
    description: 'Papan pengumuman dan buletin operasional tim.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'shift-master',
    label: 'Schedule & Jobdesk Master',
    path: '/management/shift-master',
    description: 'Master kode shift, jam kerja, warna, dan katalog jobdesk.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'employees',
    label: 'Employees',
    path: '/management/employees',
    description: 'Direktori data karyawan, level, posisi, dan lokasi hub.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'users',
    label: 'User & Role Accounts',
    path: '/management/users',
    description: 'Manajemen akun pengguna, ACC registrasi, dan matriks hak akses.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'logging',
    label: 'Logging',
    path: '/management/logging',
    description: 'Activity Log sistem dan riwayat perubahan jadwal.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'profile',
    label: 'Account Profile',
    path: '/settings/profile',
    description: 'Informasi profil akun dan pengaturan kata sandi.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'backup-restore',
    label: 'Backup & Restore',
    path: '/system/backup-restore',
    description: 'Backup otomatis & restore data penting dari/ke Google Sheets.',
    group: 'Management & Pengaturan',
  },
  {
    key: 'api-keys',
    label: 'API Manager',
    path: '/system/api-keys',
    description: 'Generate dan kelola API Key eksternal (Read Only / Read & Write).',
    group: 'Management & Pengaturan',
  },
];

const buildAdminFullAccess = (): Record<string, PageAccessLevel> =>
  Object.fromEntries(APP_PERMISSION_PAGES.map((p) => [p.key, 'edit' as PageAccessLevel]));

export const DEFAULT_ROLE_ACCESS_MATRIX: RoleAccessMatrix = {
  Employee: {
    dashboard: 'view',
    'my-status': 'view',
    schedule: 'view',
    jobdesk: 'view',
    agents: 'view',
    requests: 'edit',
    analytics: 'no_access',
    reports: 'no_access',
    announcements: 'no_access',
    'shift-master': 'no_access',
    employees: 'no_access',
    users: 'no_access',
    logging: 'no_access',
    profile: 'view',
    'backup-restore': 'no_access',
    'api-keys': 'no_access',
  },
  SPV: {
    dashboard: 'view',
    'my-status': 'view',
    schedule: 'edit',
    jobdesk: 'edit',
    agents: 'edit',
    requests: 'edit',
    analytics: 'view',
    reports: 'edit',
    announcements: 'edit',
    'shift-master': 'edit',
    employees: 'edit',
    users: 'no_access',
    logging: 'view',
    profile: 'view',
    'backup-restore': 'edit',
    'api-keys': 'no_access',
  },
  Admin: buildAdminFullAccess(),
};

export function mergeRoleAccessMatrix(saved?: Partial<RoleAccessMatrix> | null): RoleAccessMatrix {
  return {
    Employee: {
      ...DEFAULT_ROLE_ACCESS_MATRIX.Employee,
      ...(saved?.Employee || {}),
    },
    SPV: {
      ...DEFAULT_ROLE_ACCESS_MATRIX.SPV,
      ...(saved?.SPV || {}),
    },
    Admin: buildAdminFullAccess(),
  };
}
