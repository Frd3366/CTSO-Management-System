import React, { useState, useEffect, useRef } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getDeviceNotifState, toggleDeviceNotifications } from '../../hooks/useDeviceNotifications';
import { getEmployeeAvatarColor, getAvatarInitials } from '../../utils/avatarColors';
import {
  ChevronDown,
  User as UserIcon,
  Bell,
  BellOff,
  RefreshCw,
  LogOut,
} from 'lucide-react';

interface UserProfileMenuProps {
  compact?: boolean;
}

export const UserProfileMenu: React.FC<UserProfileMenuProps> = ({ compact = false }) => {
  const { currentUser, employees, logout, refreshFromServer } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isRefreshingAccess, setIsRefreshingAccess] = useState(false);
  const [deviceNotifEnabled, setDeviceNotifEnabled] = useState<boolean>(() => {
    return getDeviceNotifState().enabled;
  });

  const profileRef = useRef<HTMLDivElement>(null);

  const userEmployee = employees.find(
    (e) =>
      (currentUser?.email && e.email?.toLowerCase() === currentUser.email.toLowerCase()) ||
      (currentUser?.employeeId && e.employeeNo === currentUser.employeeId) ||
      (currentUser?.userId && e.employeeNo === currentUser.userId)
  );
  const userJabatan =
    userEmployee?.level ||
    (currentUser?.role === 'Admin'
      ? 'Lead Operations'
      : currentUser?.role === 'SPV'
      ? 'Operations Supervisor'
      : 'NOC Engineer');

  useEffect(() => {
    const syncDeviceNotif = () => {
      setDeviceNotifEnabled(getDeviceNotifState().enabled);
    };
    window.addEventListener('cms_device_notif_changed', syncDeviceNotif);
    return () => window.removeEventListener('cms_device_notif_changed', syncDeviceNotif);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsProfileOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleToggleDeviceNotif = async () => {
    const res = await toggleDeviceNotifications();
    setDeviceNotifEnabled(res.enabled);
    showToast(res.message, res.type);
  };

  const handleRefreshAccess = async () => {
    if (isRefreshingAccess) return;
    setIsRefreshingAccess(true);
    try {
      await refreshFromServer();
      // Clear CacheStorage & trigger Service Worker update so iOS/Android PWA never serves stale bundles
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update().catch(() => {});
      }
      showToast('Access & data synced. Reloading...', 'success');
      setIsProfileOpen(false);
    } catch {
      // Proceed with hard cache-busted reload even if one step fails
    } finally {
      // Use cache-busted location.replace so iOS standalone PWA bypasses HTTP/bfcache
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_r', String(Date.now()));
      window.location.replace(nextUrl.toString());
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
    showToast('You have been logged out safely.', 'info');
  };

  const av = getEmployeeAvatarColor(
    [currentUser?.employeeId, currentUser?.userId, currentUser?.email, currentUser?.name],
    employees
  );

  return (
    <div className="relative" ref={profileRef}>
      <button
        type="button"
        aria-expanded={isProfileOpen}
        aria-label="User Profile Menu"
        onClick={() => setIsProfileOpen(!isProfileOpen)}
        className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl bg-white/80 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/10 transition-colors cursor-pointer"
      >
        <div
          style={{ backgroundColor: av.bg, color: av.text }}
          className="w-7 h-7 rounded-full font-black text-[10px] flex items-center justify-center shrink-0"
        >
          {getAvatarInitials(currentUser?.name, currentUser?.avatarText || 'US')}
        </div>
        {!compact && (
          <div className="flex flex-col text-left leading-tight max-w-[160px]">
            <span className="text-xs font-bold text-[#111111] dark:text-white truncate">
              {currentUser?.name?.trim().split(/\s+/).slice(0, 3).join(' ')}
            </span>
            <span className="text-[10px] text-[#62615C] dark:text-zinc-400 font-mono">
              {currentUser?.role}
            </span>
          </div>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-[#62615C] dark:text-zinc-400 shrink-0" aria-hidden="true" />
      </button>

      {isProfileOpen && (
        <div className="absolute right-0 top-full mt-2 w-64 bg-white dark:bg-[#18181B] rounded-2xl shadow-xl border border-[#E7E6E0] dark:border-white/10 py-2.5 z-50 animate-fade-in text-xs">
          <div className="px-4 py-2 border-b border-[#E7E6E0] dark:border-white/10">
            <p className="font-extrabold text-[#111111] dark:text-white">{currentUser?.name}</p>
            <p className="text-[11px] text-[#62615C] dark:text-zinc-400 font-normal">{currentUser?.email}</p>
            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F9C900] text-[#111111]">
                {currentUser?.role}
              </span>
              <span className="text-[10px] font-semibold text-[#44433F] dark:text-zinc-200 bg-[#EEEDE8] dark:bg-white/10 px-2 py-0.5 rounded-md">
                {userJabatan}
              </span>
              <span className="text-[10px] text-[#62615C] dark:text-zinc-400 font-mono">{currentUser?.userId}</span>
            </div>
          </div>

          <div className="px-1 pt-1">
            <NavLink
              to="/settings/profile"
              onClick={() => setIsProfileOpen(false)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-[#44433F] dark:text-zinc-200 hover:text-[#111111] dark:hover:text-white hover:bg-[#EEEDE8] dark:hover:bg-white/10 transition-colors"
            >
              <UserIcon className="w-4 h-4 text-[#62615C] dark:text-zinc-400" aria-hidden="true" />
              <span>Account Profile</span>
            </NavLink>

            <button
              type="button"
              onClick={handleToggleDeviceNotif}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[#44433F] dark:text-zinc-200 hover:text-[#111111] dark:hover:text-white hover:bg-[#EEEDE8] dark:hover:bg-white/10 transition-colors text-left"
            >
              <span className="flex items-center gap-2">
                {deviceNotifEnabled ? (
                  <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <BellOff className="w-4 h-4 text-[#62615C] dark:text-zinc-400" aria-hidden="true" />
                )}
                <span>Notification Device</span>
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                  deviceNotifEnabled
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-[#EEEDE8] dark:bg-white/10 text-[#62615C] dark:text-zinc-400'
                }`}
              >
                {deviceNotifEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleRefreshAccess}
              disabled={isRefreshingAccess}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[#44433F] dark:text-zinc-200 hover:text-[#111111] dark:hover:text-white hover:bg-[#EEEDE8] dark:hover:bg-white/10 transition-colors text-left disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 text-[#62615C] dark:text-zinc-400 ${isRefreshingAccess ? 'animate-spin text-[#F9C900]' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshingAccess ? 'Refreshing...' : 'Refresh Access'}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors text-left"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span className="font-semibold">Log Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
