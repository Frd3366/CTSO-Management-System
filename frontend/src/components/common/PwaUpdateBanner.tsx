import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

export const PwaUpdateBanner: React.FC = () => {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let mounted = true;
    const onControllerChange = () => {
      if (mounted) setUpdateReady(true);
    };

    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg || !mounted) return;
      if (reg.waiting) {
        setUpdateReady(true);
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller && mounted) {
            setUpdateReady(true);
          }
        });
      });
    }).catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    return () => {
      mounted = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  if (!updateReady || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#111111] dark:bg-[#1E1E22] text-white border border-white/15 shadow-2xl text-xs animate-fade-in"
    >
      <span className="font-semibold">New CMS version available</span>
      <button
        type="button"
        onClick={() => {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.set('_r', String(Date.now()));
          window.location.replace(nextUrl.toString());
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] font-bold cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Refresh</span>
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
