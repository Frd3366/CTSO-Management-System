import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopRightNotification } from './TopRightNotification';
import { ToastContainer } from '../common/ToastContainer';
import { useAuth } from '../../context/AuthContext';
import { Megaphone, X, Menu } from 'lucide-react';
import cmsLogo from '../../assets/cms-logo.jpeg';

export const AppLayout: React.FC = () => {
  const { announcements } = useAuth();
  const location = useLocation();
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);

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
    return 'Operations';
  };

  return (
    <div className="min-h-screen bg-[#F5F5F2] dark:bg-[#111111] flex font-sans antialiased text-[#111111] dark:text-[#F5F5F2] transition-colors duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] relative">
      <ToastContainer />

      <TopRightNotification
        isOpen={isNotificationOpen}
        onToggle={() => setIsNotificationOpen((prev) => !prev)}
        onClose={() => setIsNotificationOpen(false)}
      />

      <Sidebar
        isMobileOpen={isMobileOpen}
        setIsMobileOpen={setIsMobileOpen}
        onOpenNotification={() => setIsNotificationOpen(true)}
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
        </header>

        <header className="h-16 flex items-center justify-between px-4 bg-white dark:bg-[#1D1C1A] border-b border-[#E7E6E0] dark:border-white/10 lg:hidden sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            className="p-2.5 rounded-[10px] text-[#44433F] dark:text-[#C9C8C3] hover:text-[#111111] dark:hover:text-white hover:bg-[#EEEDE8] dark:hover:bg-white/10 transition-colors duration-[120ms]"
            aria-label="Buka menu navigasi"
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
          <div className="w-8" aria-hidden="true" />
        </header>

        {publishedAnnouncements.length > 0 && !dismissedBanner && (
          <div className="px-4 sm:px-6 lg:px-8 xl:px-10 pt-2 pb-0 animate-fade-in" role="region" aria-label="Pengumuman Operasional">
            <div className="group/marquee bg-[#FFF8D9] dark:bg-[#2B2715] rounded-[14px] border border-[#F0DD8C] dark:border-[#F9C900]/30 shadow-gx-sm px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
                <div className="w-7 h-7 rounded-[10px] bg-[#F9C900] text-[#111111] flex items-center justify-center shrink-0 shadow-gx-sm animate-pulse">
                  <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-[0.06em] bg-[#F9C900]/25 dark:bg-[#F9C900]/20 text-[#7A5E00] dark:text-[#F9C900] border border-[#F0DD8C] dark:border-[#F9C900]/30 shrink-0 font-mono">
                  Pengumuman
                </span>
                <div className="flex-1 min-w-0 overflow-hidden relative" title="Arahkan kursor untuk menjeda teks berjalan">
                  <div
                    className="animate-announcement-marquee text-xs"
                    style={{ ['--marquee-duration' as any]: `${marqueeDurationSec}s` }}
                  >
                    {publishedAnnouncements.map((ann, idx) => (
                      <span key={ann.id} className="inline-flex items-center gap-2">
                        {idx > 0 && (
                          <span className="mx-14 inline-flex items-center text-[#7A5E00]/60 dark:text-[#F9C900]/50 font-semibold">
                            •••
                          </span>
                        )}
                        <span className="font-semibold text-[#4A3C00] dark:text-[#FFF8D9]">
                          📢 {ann.title}:
                        </span>
                        <span className="text-[#5E4800] dark:text-[#F0DD8C] font-medium">
                          {ann.content}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setDismissedBanner(true)}
                  className="p-1.5 text-[#7A5E00] hover:text-[#4A3C00] dark:text-[#F0DD8C] dark:hover:text-white rounded-lg transition-colors duration-[120ms] hover:bg-[#F0DD8C]/40 dark:hover:bg-[#F9C900]/20"
                  aria-label="Tutup pengumuman"
                  title="Tutup pengumuman"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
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
