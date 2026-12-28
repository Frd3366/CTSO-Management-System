import React, { useState, useEffect, useRef } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useTheme } from '../../context/ThemeContext';
import { GlobalSearchModal } from './GlobalSearchModal';
import { APP_VERSION } from '../../data/changelog';
import { getDeviceNotifState, toggleDeviceNotifications } from '../../hooks/useDeviceNotifications';
import { getEmployeeAvatarColor, getAvatarInitials } from '../../utils/avatarColors';
import cmsLogo from '../../assets/cms-logo.jpeg';
import themeLightIcon from '../../assets/theme-light.png';
import themeDarkIcon from '../../assets/theme-dark.png';
import {
  LayoutDashboard,
  CalendarDays,
  Layers,
  ChevronDown,
  Search,
  Users,
  UserCog,
  Clock,
  ShieldCheck,
  ArrowLeftRight,
  Megaphone,
  History,
  FileSpreadsheet,
  LogOut,
  User as UserIcon,
  X,
  FileText,
  Sun,
  Moon,
  ChevronsLeft,
  ChevronsRight,
  BarChart3,
  Tag,
  UserCheck,
  Gift,
  Bell,
  BellOff,
  KeyRound,
  Database,
  RefreshCw
} from 'lucide-react';

interface SidebarProps {
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isMobileOpen,
  setIsMobileOpen
}) => {
  const {
    currentUser,
    notifications,
    markNotificationAsRead,
    requests,
    leaves,
    users,
    logout,
    employees,
    getPageAccess,
    refreshFromServer
  } = useAuth();
  const [isRefreshingAccess, setIsRefreshingAccess] = useState(false);
  const { showToast } = useToast();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const userEmployee = employees?.find(
    (e) => e.id === currentUser?.employeeId || e.name === currentUser?.name
  );
  const userJabatan =
    userEmployee?.level ||
    (currentUser?.role === 'Admin'
      ? 'Lead Operations'
      : currentUser?.role === 'SPV'
      ? 'Operations Supervisor'
      : 'NOC Engineer');

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('cms_sidebar_collapsed') === 'true';
  });

  const [isManagementExpanded, setIsManagementExpanded] = useState(true);
  const [isSystemExpanded, setIsSystemExpanded] = useState(true);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [hasUnseenVersion, setHasUnseenVersion] = useState<boolean>(() => {
    return localStorage.getItem('cms_last_seen_version') !== APP_VERSION;
  });
  const [deviceNotifEnabled, setDeviceNotifEnabled] = useState<boolean>(() => {
    return getDeviceNotifState().enabled;
  });

  useEffect(() => {
    const syncSeen = () => {
      setHasUnseenVersion(localStorage.getItem('cms_last_seen_version') !== APP_VERSION);
    };
    const syncDeviceNotif = () => {
      setDeviceNotifEnabled(getDeviceNotifState().enabled);
    };
    window.addEventListener('cms_version_seen', syncSeen);
    window.addEventListener('cms_device_notif_changed', syncDeviceNotif);
    return () => {
      window.removeEventListener('cms_version_seen', syncSeen);
      window.removeEventListener('cms_device_notif_changed', syncDeviceNotif);
    };
  }, []);

  const handleToggleDeviceNotif = async () => {
    const res = await toggleDeviceNotifications();
    setDeviceNotifEnabled(res.enabled);
    showToast(res.message, res.type);
  };

  const profileRef = useRef<HTMLDivElement>(null);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('cms_sidebar_collapsed', String(next));
      window.dispatchEvent(new Event('cms_sidebar_toggle'));
      return next;
    });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        if (isMobileOpen) setIsMobileOpen(false);
        if (isProfileOpen) setIsProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileOpen, isProfileOpen, setIsMobileOpen]);

  useEffect(() => {
    setIsMobileOpen(false);
  }, [location.pathname, setIsMobileOpen]);

  const isAdminOrSpv =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'SPV' ||
    (currentUser?.role as string) === 'Administrator';

  const isUnreadForCurrentUser = (n: (typeof notifications)[number]) => {
    if (n.isRead) return false;
    // Broadcast notifications (announcements, published schedules) go to everyone
    if (n.targetRole === 'all' && !n.targetUserId) return true;
    // User-targeted notifications ONLY go to the matching user (Employee, SPV, or Admin)
    if (n.targetUserId) {
      const target = n.targetUserId.trim().toLowerCase();
      return (
        (currentUser?.id || '').trim().toLowerCase() === target ||
        (currentUser?.employeeId || '').trim().toLowerCase() === target ||
        (currentUser?.userId || '').trim().toLowerCase() === target ||
        (userEmployee?.id || '').trim().toLowerCase() === target ||
        (userEmployee?.employeeNo || '').trim().toLowerCase() === target
      );
    }
    if (n.targetRole && n.targetRole === currentUser?.role) return true;
    return false;
  };

  const unreadNotificationsForUser = notifications.filter(isUnreadForCurrentUser);

  const scheduleNotifCount = unreadNotificationsForUser.filter(
    (n) => n.type === 'schedule_change'
  ).length;

  const jobdeskNotifCount = unreadNotificationsForUser.filter(
    (n) => n.type === 'jobdesk_change'
  ).length;

  const announcementNotifCount = unreadNotificationsForUser.filter(
    (n) => n.type === 'announcement' || n.linkPath === '/management/announcements'
  ).length;

  const pendingUsersCount =
    currentUser?.role === 'Admin'
      ? users.filter((u) => u.status === 'pending').length
      : 0;

  const requestsBadgeCount = (() => {
    if (isAdminOrSpv) {
      const pendingShiftReqs = requests.filter(
        (r) =>
          r.status === 'Pending Approval' ||
          r.status === 'Pending Replacement' ||
          (r.status as string) === 'Pending'
      ).length;
      const pendingLeaves = leaves.filter((l) => l.status === 'Pending').length;
      return pendingShiftReqs + pendingLeaves;
    }
    // Employee: own pending shift requests + pending replacement consents + own pending leaves
    const empIds = new Set<string>();
    const addEmpId = (v?: string | null) => {
      const clean = (v || '').trim().toLowerCase();
      if (clean) empIds.add(clean);
    };
    addEmpId(currentUser?.id);
    addEmpId(currentUser?.employeeId);
    addEmpId(currentUser?.userId);
    addEmpId(userEmployee?.id);
    addEmpId(userEmployee?.employeeNo);
    const myName = (userEmployee?.name || currentUser?.name || '').trim().toLowerCase();
    const matchesEmp = (id?: string | null, name?: string | null) => {
      const cleanId = (id || '').trim().toLowerCase();
      if (cleanId && empIds.has(cleanId)) return true;
      const cleanName = (name || '').trim().toLowerCase();
      return Boolean(cleanName && myName && cleanName === myName);
    };

    const pendingEmployeeShiftReqs = requests.filter((r) => {
      const st = (r.status || '').toLowerCase();
      const isPending =
        st === 'pending approval' || st === 'pending replacement' || st === 'pending';
      if (!isPending) return false;
      return (
        matchesEmp(r.requesterEmployeeId, r.requesterName) ||
        matchesEmp(r.replacementEmployeeId, r.replacementName)
      );
    }).length;

    const pendingEmployeeLeaves = leaves.filter(
      (l) => l.status === 'Pending' && matchesEmp(l.employeeId, l.employeeName)
    ).length;

    return pendingEmployeeShiftReqs + pendingEmployeeLeaves;
  })();

  const menuBadgeCounts: Record<string, number> = {
    '/schedule': scheduleNotifCount,
    '/jobdesk': jobdeskNotifCount,
    '/requests': requestsBadgeCount,
    '/management/announcements': announcementNotifCount,
    '/management/users': pendingUsersCount
  };

  const managementTotalBadgeCount =
    (currentUser?.role === 'Admin' ? pendingUsersCount : 0) + announcementNotifCount;

  // Auto-clear informational unread notifications when user opens the corresponding menu
  useEffect(() => {
    const p = location.pathname;
    unreadNotificationsForUser.forEach((n) => {
      if (p.startsWith('/schedule') && n.type === 'schedule_change') {
        markNotificationAsRead(n.id);
      } else if (p.startsWith('/jobdesk') && n.type === 'jobdesk_change') {
        markNotificationAsRead(n.id);
      } else if (
        p.startsWith('/requests') &&
        (n.type === 'swap_request' ||
          n.type === 'swap_consent' ||
          n.type === 'swap_approved' ||
          n.type === 'leave_status' ||
          n.linkPath === '/requests' ||
          n.linkPath === '/management/requests' ||
          n.linkPath === '/management/leave')
      ) {
        markNotificationAsRead(n.id);
      } else if (
        p.startsWith('/management/announcements') &&
        (n.type === 'announcement' || n.linkPath === '/management/announcements')
      ) {
        markNotificationAsRead(n.id);
      } else if (
        p.startsWith('/management/users') &&
        (n.linkPath === '/users' || n.linkPath === '/management/users')
      ) {
        markNotificationAsRead(n.id);
      }
    });
  }, [location.pathname, unreadNotificationsForUser, markNotificationAsRead]);

  const renderMenuBadge = (count: number) => {
    if (!count || count <= 0) return null;
    const label = count > 99 ? '99+' : String(count);
    if (isCollapsed) {
      return (
        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold font-mono flex items-center justify-center ring-2 ring-[#111111]">
          {label}
        </span>
      );
    }
    return (
      <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
        {label}
      </span>
    );
  };

  const handleLogout = async () => {
    setIsProfileOpen(false);
    await logout();
    navigate('/login');
    showToast('You have been logged out safely.', 'info');
  };

  const handleRefreshAccess = async () => {
    if (isRefreshingAccess) return;
    setIsRefreshingAccess(true);
    try {
      await refreshFromServer();
      showToast('Access & data synced. Reloading page...', 'success');
      setIsProfileOpen(false);
      window.setTimeout(() => {
        window.location.reload();
      }, 300);
    } catch {
      window.location.reload();
    }
  };

  const navItemClass = (path: string) => {
    const isActive = location.pathname === path || (path !== '/dashboard' && location.pathname.startsWith(path));
    return `relative flex items-center gap-3 px-3.5 py-2.5 rounded-[10px] text-[13px] font-medium transition-all duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] group ${
      isActive
        ? 'bg-[#F9C900] text-[#111111] font-semibold shadow-gx-sm'
        : 'text-[#C9C8C3] hover:text-white hover:bg-[#1F1F1D]'
    } ${isCollapsed ? 'justify-center px-2' : ''}`;
  };

  const allManagementItems = [
    { key: 'announcements', label: 'Announcements', path: '/management/announcements', icon: Megaphone },
    { key: 'shift-master', label: 'Schedule & Jobdesk Master', path: '/management/shift-master', icon: Clock },
    { key: 'employees', label: 'Employees', path: '/management/employees', icon: Users },
    { key: 'users', label: 'User & Role Accounts', path: '/management/users', icon: UserCog },
    { key: 'logging', label: 'Logging', path: '/management/logging', icon: History },
  ];

  const visibleManagementItems = allManagementItems.filter(
    (item) => getPageAccess(item.key) !== 'no_access'
  );

  const allSystemItems = [
    { key: 'backup-restore', label: 'Backup & Restore', path: '/system/backup-restore', icon: Database },
    { key: 'api-keys', label: 'API Manager', path: '/system/api-keys', icon: KeyRound },
  ];

  const visibleSystemItems = allSystemItems.filter(
    (item) => getPageAccess(item.key) !== 'no_access'
  );

  const showMyStatus = getPageAccess('my-status') !== 'no_access';
  const showSchedule = getPageAccess('schedule') !== 'no_access';
  const showJobdesk = getPageAccess('jobdesk') !== 'no_access';
  const showAgents = getPageAccess('agents') !== 'no_access';
  const showRequests = getPageAccess('requests') !== 'no_access';
  const showReports = getPageAccess('reports') !== 'no_access';
  const showAnalytics = getPageAccess('analytics') !== 'no_access';
  const showManagement = visibleManagementItems.length > 0;
  const showSystem = visibleSystemItems.length > 0;

  return (
    <>
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden animate-fade-in"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside
        aria-label="Main Navigation"
        className={`fixed top-0 bottom-0 left-0 z-40 flex flex-col bg-[#111111] text-[#C9C8C3] border-r border-white/10 lg:border lg:border-white/10 lg:top-3 lg:bottom-3 lg:left-3 lg:rounded-[14px] lg:shadow-gx-lg transition-all duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
          isCollapsed ? 'w-20' : 'w-64'
        } ${isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className={`h-16 flex items-center ${isCollapsed ? 'justify-center px-2' : 'justify-between px-4'} border-b border-white/10 shrink-0`}>
          <NavLink to="/dashboard" aria-label="Dashboard CMS" className="flex items-center gap-2.5 overflow-hidden group">
            <img
              src={cmsLogo}
              alt="CMS Logo"
              className="w-9 h-9 rounded-xl object-cover shrink-0 shadow-2xs border border-white/15 transition-transform group-hover:scale-105"
            />
            {!isCollapsed && (
              <div className="flex flex-col truncate">
                <span className="font-semibold text-sm tracking-[-0.015em] text-white leading-none">
                  CMS
                </span>
                <span className="text-[10px] font-medium text-[#8E8D88] tracking-tight leading-tight mt-0.5 truncate">
                  CTSO Management System
                </span>
              </div>
            )}
          </NavLink>

          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            aria-label="Close navigation menu"
            className="flex lg:hidden p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-3 pt-4 pb-2">
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            aria-label="Quick search (Command K)"
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-[10px] border border-white/10 bg-[#1F1F1D] hover:bg-[#2A2926] text-[#C9C8C3] hover:text-white text-xs transition-colors duration-[120ms] ${
              isCollapsed ? 'justify-center px-2' : 'justify-between'
            }`}
            title="Search (⌘K)"
          >
            <div className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[#F9C900] shrink-0" aria-hidden="true" />
              {!isCollapsed && <span className="font-medium text-[11px]">Quick search...</span>}
            </div>
            {!isCollapsed && (
              <kbd className="text-[9px] font-mono font-bold text-zinc-300 bg-white/10 px-1.5 py-0.5 rounded-md border border-white/10">
                ⌘K
              </kbd>
            )}
          </button>
        </div>

        <nav aria-label="Operations Menu" className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          <div className="space-y-1">
            <NavLink to="/dashboard" aria-label="Dashboard" className={() => navItemClass('/dashboard')} title={isCollapsed ? 'Dashboard' : undefined}>
              <LayoutDashboard className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!isCollapsed && <span>Dashboard</span>}
            </NavLink>

            {showMyStatus && (
              <NavLink to="/my-status" aria-label="My Status" className={() => navItemClass('/my-status')} title={isCollapsed ? 'My Status' : undefined}>
                <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>My Status</span>}
              </NavLink>
            )}

            {showSchedule && (
              <NavLink to="/schedule" aria-label="Schedule" className={() => navItemClass('/schedule')} title={isCollapsed ? 'Schedule' : undefined}>
                <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Schedule</span>}
                {renderMenuBadge(menuBadgeCounts['/schedule'])}
              </NavLink>
            )}

            {showJobdesk && (
              <NavLink to="/jobdesk" aria-label="Jobdesk" className={() => navItemClass('/jobdesk')} title={isCollapsed ? 'Jobdesk' : undefined}>
                <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Jobdesk</span>}
                {renderMenuBadge(menuBadgeCounts['/jobdesk'])}
              </NavLink>
            )}

            {showAgents && (
              <NavLink to="/agents" aria-label="Agents" className={() => navItemClass('/agents')} title={isCollapsed ? 'Agents' : undefined}>
                <Tag className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Agents</span>}
              </NavLink>
            )}

            {showRequests && (
              <NavLink to="/requests" aria-label="Requests & Leaves" className={() => navItemClass('/requests')} title={isCollapsed ? 'Requests & Leaves' : undefined}>
                <ArrowLeftRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Requests & Leaves</span>}
                {renderMenuBadge(menuBadgeCounts['/requests'])}
              </NavLink>
            )}

            {showAnalytics && (
              <NavLink to="/analytics" aria-label="Analytics" className={() => navItemClass('/analytics')} title={isCollapsed ? 'Analytics' : undefined}>
                <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Analytics</span>}
              </NavLink>
            )}

            {showReports && (
              <NavLink to="/reports" aria-label="Reports" className={() => navItemClass('/reports')} title={isCollapsed ? 'Reports' : undefined}>
                <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!isCollapsed && <span>Reports</span>}
              </NavLink>
            )}
          </div>

          {showManagement && (
            <div className="pt-4 mt-3 border-t border-white/10">
              {!isCollapsed && (
                <button
                  type="button"
                  aria-expanded={isManagementExpanded}
                  onClick={() => setIsManagementExpanded(!isManagementExpanded)}
                  className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[10px] font-semibold text-[#8E8D88] uppercase tracking-[0.06em] hover:text-white transition-colors duration-[120ms]"
                >
                  <span className="flex items-center gap-2">
                    <span>Management</span>
                    {!isManagementExpanded && managementTotalBadgeCount > 0 && (
                      <span className="min-w-[18px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold font-mono inline-flex items-center justify-center">
                        {managementTotalBadgeCount > 99 ? '99+' : managementTotalBadgeCount}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-3 h-3 transition-transform duration-200 ${
                      isManagementExpanded ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </button>
              )}

              {(isManagementExpanded || isCollapsed) && (
                <div className="space-y-1 mt-1">
                  {visibleManagementItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        aria-label={item.label}
                        className={() => navItemClass(item.path)}
                        title={isCollapsed ? item.label : undefined}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!isCollapsed && (
                          item.path === '/management/shift-master' ? (
                            <span className="leading-snug">
                              Schedule &amp;
                              <br />
                              Jobdesk Master
                            </span>
                          ) : (
                            <span className="leading-snug">{item.label}</span>
                          )
                        )}
                        {renderMenuBadge(menuBadgeCounts[item.path] || 0)}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {showSystem && (
            <div className="pt-4 mt-3 border-t border-white/10">
              {!isCollapsed && (
                <button
                  type="button"
                  aria-expanded={isSystemExpanded}
                  onClick={() => setIsSystemExpanded(!isSystemExpanded)}
                  className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[10px] font-semibold text-[#8E8D88] uppercase tracking-[0.06em] hover:text-white transition-colors duration-[120ms]"
                >
                  <span>System</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`w-3 h-3 transition-transform duration-200 ${
                      isSystemExpanded ? 'rotate-0' : '-rotate-90'
                    }`}
                  />
                </button>
              )}

              {(isSystemExpanded || isCollapsed) && (
                <div className="space-y-1 mt-1">
                  {visibleSystemItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        aria-label={item.label}
                        className={() => navItemClass(item.path)}
                        title={isCollapsed ? item.label : undefined}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!isCollapsed && <span className="leading-snug">{item.label}</span>}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-white/10 shrink-0 space-y-2 bg-white/[0.03]">
          <div className={`flex items-center ${isCollapsed ? 'flex-col gap-2' : 'justify-between px-2'}`}>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2.5 rounded-xl text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              <img
                src={theme === 'dark' ? themeLightIcon : themeDarkIcon}
                alt=""
                aria-hidden="true"
                className="w-4 h-4 object-contain brightness-0 invert"
              />
            </button>

            <NavLink
              to="/whats-new"
              aria-label={`What's New ${APP_VERSION}`}
              title={`What's New (${APP_VERSION})`}
              className="relative p-2.5 rounded-xl text-zinc-300 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center"
            >
              {({ isActive }) => (
                <>
                  <Gift className="w-4 h-4" aria-hidden="true" />
                  {hasUnseenVersion && !isActive && (
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-zinc-300" aria-hidden="true" />
                  )}
                </>
              )}
            </NavLink>

            <button
              type="button"
              onClick={toggleCollapse}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:flex p-2.5 rounded-xl text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
              title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {isCollapsed ? <ChevronsRight className="w-4 h-4" aria-hidden="true" /> : <ChevronsLeft className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>

          <div className="relative" ref={profileRef}>
            <button
              type="button"
              aria-expanded={isProfileOpen}
              aria-label="User Profile Menu"
              onClick={() => setIsProfileOpen(!isProfileOpen)}
              className={`w-full flex items-center gap-2.5 p-2 rounded-xl border border-white/10 hover:border-white/25 bg-white/[0.05] hover:bg-white/10 transition-all shadow-2xs ${
                isCollapsed ? 'justify-center px-1' : 'justify-between'
              }`}
            >
              <div className="flex items-center gap-2 overflow-hidden">
                {(() => {
                  const av = getEmployeeAvatarColor([currentUser?.employeeId, currentUser?.userId, currentUser?.email, currentUser?.name], employees);
                  return (
                    <div
                      style={{ backgroundColor: av.bg, color: av.text }}
                      className="w-7 h-7 rounded-full font-black text-[10px] flex items-center justify-center shrink-0 ring-1 ring-white/25"
                    >
                      {getAvatarInitials(currentUser?.name, currentUser?.avatarText || 'US')}
                    </div>
                  );
                })()}
                {!isCollapsed && (
                  <div className="flex flex-col text-left truncate">
                    <span className="text-xs font-bold text-white truncate">
                      {currentUser?.name?.trim().split(/\s+/).slice(0, 3).join(' ')}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono">
                      {currentUser?.role}
                    </span>
                  </div>
                )}
              </div>
              {!isCollapsed && <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />}
            </button>

            {isProfileOpen && (
              <div className={`absolute bottom-full mb-2 ${isCollapsed ? 'left-full ml-2 w-64' : 'left-0 right-0 w-64'} bg-[#18181B] rounded-2xl shadow-xl border border-white/10 py-2.5 z-50 animate-fade-in text-xs`}>
                <div className="px-4 py-2 border-b border-white/10">
                  <p className="font-extrabold text-white">{currentUser?.name}</p>
                  <p className="text-[11px] text-zinc-400 font-normal">{currentUser?.email}</p>
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F9C900] text-[#111111]">
                      {currentUser?.role}
                    </span>
                    <span className="text-[10px] font-semibold text-zinc-200 bg-white/10 px-2 py-0.5 rounded-md">
                      {userJabatan}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono">{currentUser?.userId}</span>
                  </div>
                </div>

                <div className="px-1 pt-1">
                  <NavLink
                    to="/settings/profile"
                    onClick={() => setIsProfileOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl text-zinc-200 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <UserIcon className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                    <span>Account Profile</span>
                  </NavLink>

                  <button
                    type="button"
                    onClick={handleToggleDeviceNotif}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-zinc-200 hover:text-white hover:bg-white/10 transition-colors text-left"
                  >
                    <span className="flex items-center gap-2">
                      {deviceNotifEnabled ? (
                        <Bell className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <BellOff className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                      )}
                      <span>Notification Device</span>
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                        deviceNotifEnabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 text-zinc-400'
                      }`}
                    >
                      {deviceNotifEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRefreshAccess}
                    disabled={isRefreshingAccess}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-zinc-200 hover:text-white hover:bg-white/10 transition-colors text-left disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-4 h-4 text-zinc-400 ${isRefreshingAccess ? 'animate-spin text-[#F9C900]' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isRefreshingAccess ? 'Refreshing...' : 'Refresh Access'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-rose-400 hover:bg-rose-500/15 transition-colors text-left"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span className="font-semibold">Log Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

      <GlobalSearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  );
};
