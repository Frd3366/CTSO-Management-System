import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { UserProfileMenu } from './UserProfileMenu';
import { ToastContainer } from '../common/ToastContainer';
import { PwaUpdateBanner } from '../common/PwaUpdateBanner';
import { useAuth } from '../../context/AuthContext';
import { useDeviceNotifications } from '../../hooks/useDeviceNotifications';
import { Radio, X, Menu } from 'lucide-react';
import cmsLogo from '../../assets/cms-logo.jpeg';

export const AppLayout: React.FC = () => {
  const { announcements } = useAuth();
  useDeviceNotifications();
  const location = useLocation();
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('cms_sidebar_collapsed') === 'true';
  });

  useEffect(() => {
    const handleStorageChange = () => {
      setIsCollapsed(localStorage.getItem('cms_sidebar_collapsed') === 'true');
    };
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('cms_sidebar_toggle', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('cms_sidebar_toggle', handleStorageChange);
    };
  }, []);

  const publishedAnnouncements = announcements.filter((a) => a.status === 'Published');
  const marqueeDurationSec = Math.max(18, publishedAnnouncements.length * 16);

  const getPageTitle = () => {
    const p = location.pathname;
    if (p === '/dashboard' || p === '/') return 'Dashboard';
    if (p === '/my-status') return 'My Status';
    if (p === '/schedule') return 'Shift Schedule';
    if (p === '/jobdesk') return 'Jobdesk Matrix';
    if (p === '/agents') return 'Agents';
    if (p === '/requests') return 'Requests & Leaves';
    if (p === '/analytics') return 'Analytics & Shifting Insights';
    if (p === '/reports') return 'Operational Reports';
    if (p === '/history') return 'Schedule History';
    if (p.includes('/employees')) return 'Employee Directory';
    if (p.includes('/users') || p.includes('/permissions')) return 'User & Role Accounts';
    if (p.includes('/shift-master') || p.includes('/jobdesk-master')) return 'Schedule & Jobdesk Master';
    if (p.includes('/announcements')) return 'Announcements';
    if (p.includes('/logging') || p.includes('/activity-logs') || p.includes('/schedule-history')) return 'Logging';
    if (p.includes('/settings')) return 'Profile Settings';
    if (p.includes('/system/backup-restore')) return 'Backup & Restore';
    if (p.includes('/system/api-keys')) return 'API Manager';
    if (p === '/whats-new') return "What's New";
    return 'Operations';
  };

  return (
    <div className="min-h-screen bg-[#F5F5F2] dark:bg-[#111111] flex font-sans antialiased text-[#111111] dark:text-[#F5F5F2] transition-colors duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] relative">
      <ToastContainer />
      <PwaUpdateBanner />

      <Sidebar
        isMobileOpen={isMobileOpen}
        setIsMobileOpen={setIsMobileOpen}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ease-in-out ${
          isCollapsed ? 'lg:pl-28' : 'lg:pl-72'
        }`}
      >
        <header className="hidden lg:flex items-center justify-between h-14 px-6 lg:px-8 bg-transparent pt-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-[#62615C] dark:text-[#A8A6A0]">CTSO Operations</span>
            <span className="text-[#A8A6A0] dark:text-[#7C7A74]" aria-hidden="true">/</span>
            <span className="font-semibold text-[#111111] dark:text-[#F5F5F2]">
              {getPageTitle()}
            </span>
          </div>
          <UserProfileMenu />
        </header>

        <header className="h-16 flex items-center justify-between px-4 bg-white dark:bg-[#1D1C1A] border-b border-[#E7E6E0] dark:border-white/10 lg:hidden sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            className="p-2.5 rounded-[10px] text-[#44433F] dark:text-[#C9C8C3] hover:text-[#111111] dark:hover:text-white hover:bg-[#EEEDE8] dark:hover:bg-white/10 transition-colors duration-[120ms]"
            aria-label="Open navigation menu"
            aria-expanded={isMobileOpen}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2">
            <img
              src={cmsLogo}
              alt="CMS Logo"
              className="w-7 h-7 rounded-lg object-cover border border-[#E7E6E0] dark:border-white/10"
            />
            <span className="font-semibold text-xs text-[#111111] dark:text-[#F5F5F2]">CMS</span>
          </div>
          <UserProfileMenu compact />
        </header>

        {publishedAnnouncements.length > 0 && !dismissedBanner && (
          <div className="px-4 sm:px-6 lg:px-8 xl:px-10 pt-2 pb-0 animate-fade-in" role="region" aria-label="Operational Info">
            <div className="group/marquee bg-[#FFD416] text-[#111111] rounded-[10px] shadow-gx px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#111111] shrink-0">
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Info</span>
                </span>
                <span className="h-3.5 w-px bg-[#111111]/25 shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0 overflow-hidden relative" title="Hover to pause scrolling text">
                  <div
                    className="animate-announcement-marquee text-xs"
                    style={{ ['--marquee-duration' as any]: `${marqueeDurationSec}s` }}
                  >
                    {publishedAnnouncements.map((ann, idx) => (
                      <span key={ann.id} className="inline-flex items-center gap-2">
                        {idx > 0 && (
                          <span className="mx-12 inline-flex items-center text-[#111111]/45 font-bold">
                            •
                          </span>
                        )}
                        <span className="font-bold text-[#111111]">
                          {ann.title}
                        </span>
                        <span className="text-[#111111]/85 font-medium">
                          — {ann.content}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDismissedBanner(true)}
                className="p-1 text-[#111111]/75 hover:text-[#111111] hover:bg-[#111111]/10 rounded-md transition-colors duration-[120ms] shrink-0"
                aria-label="Close info"
                title="Close info"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 xl:px-10 py-6 sm:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
