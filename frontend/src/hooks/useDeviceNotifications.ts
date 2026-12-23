import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient } from '../api/client';
import cmsLogo from '../assets/cms-logo.jpeg';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export async function syncWebPushSubscription(enable: boolean): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.register('/cms/sw.js', { scope: '/cms/' });
    await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();

    if (!enable) {
      if (existing) {
        const endpoint = existing.endpoint;
        await existing.unsubscribe().catch(() => {});
        await apiClient.post('/push/unsubscribe', { endpoint }).catch(() => {});
      }
      return true;
    }

    if (Notification.permission !== 'granted') return false;

    let sub = existing;
    if (!sub) {
      const keyRes = await apiClient.get<{ success?: boolean; publicKey?: string } | null>(
        '/push/vapid-public-key',
        null
      );
      const publicKey = keyRes?.publicKey;
      if (!publicKey) return false;
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource
      });
    }

    const subJson = sub.toJSON();
    await apiClient.post('/push/subscribe', { subscription: subJson });
    return true;
  } catch {
    return false;
  }
}

const PREF_KEY = 'cms_device_notif_enabled';
const AUTO_PROMPT_KEY = 'cms_device_notif_auto_prompted';
const SEEN_KEY_PREFIX = 'cms_device_notif_seen_v1_';
const MAX_SEEN_KEYS = 300;

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function unlockNotificationAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio unlock errors in restricted browsers
  }
}

function playNotificationSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.18 },
      { freq: 1174.66, start: 0.14, dur: 0.26 },
    ];
    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.9, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    });
  } catch {
    // Ignore playback errors in restricted browsers
  }
}

export function isDeviceNotifSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getDeviceNotifState(): {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  enabled: boolean;
} {
  const pref = typeof window !== 'undefined' ? localStorage.getItem(PREF_KEY) : null;
  if (!isDeviceNotifSupported()) {
    return { supported: false, permission: 'unsupported', enabled: pref !== 'false' };
  }
  const permission = Notification.permission;
  const enabled = pref !== 'false' && permission !== 'denied';
  return { supported: true, permission, enabled };
}

export async function toggleDeviceNotifications(): Promise<{
  enabled: boolean;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}> {
  const current = getDeviceNotifState();
  if (current.enabled) {
    localStorage.setItem(PREF_KEY, 'false');
    syncWebPushSubscription(false).catch(() => {});
    window.dispatchEvent(new Event('cms_device_notif_changed'));
    return {
      enabled: false,
      message: 'Notification Device dinonaktifkan.',
      type: 'info',
    };
  }

  if (!isDeviceNotifSupported()) {
    localStorage.setItem(PREF_KEY, 'true');
    window.dispatchEvent(new Event('cms_device_notif_changed'));
    playNotificationSound();
    return {
      enabled: true,
      message: 'Notifikasi in-app aktif (browser ini tidak mendukung popup OS).',
      type: 'info',
    };
  }

  if (Notification.permission === 'denied') {
    return {
      enabled: false,
      message: 'Izin notifikasi diblokir browser. Aktifkan lewat pengaturan situs di browser Anda.',
      type: 'error',
    };
  }

  let perm: NotificationPermission = Notification.permission;
  if (perm === 'default') {
    perm = await Notification.requestPermission();
  }

  if (perm === 'granted') {
    localStorage.setItem(PREF_KEY, 'true');
    syncWebPushSubscription(true).catch(() => {});
    window.dispatchEvent(new Event('cms_device_notif_changed'));
    playNotificationSound();
    return {
      enabled: true,
      message: 'Notification Device & Background Push aktif.',
      type: 'success',
    };
  }

  if (perm === 'default') {
    localStorage.setItem(PREF_KEY, 'true');
    window.dispatchEvent(new Event('cms_device_notif_changed'));
    return {
      enabled: true,
      message: 'Notifikasi in-app aktif. Izinkan popup browser jika ingin notifikasi OS.',
      type: 'info',
    };
  }

  window.dispatchEvent(new Event('cms_device_notif_changed'));
  return {
    enabled: false,
    message: 'Izin notifikasi diblokir browser. Aktifkan lewat pengaturan situs di browser Anda.',
    type: 'warning',
  };
}

function loadSeenSet(userKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY_PREFIX + userKey);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenSet(userKey: string, set: Set<string>) {
  try {
    const arr = Array.from(set);
    const trimmed = arr.length > MAX_SEEN_KEYS ? arr.slice(arr.length - MAX_SEEN_KEYS) : arr;
    localStorage.setItem(SEEN_KEY_PREFIX + userKey, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Fires native browser/device popup notifications based on synced server state:
 * - Announcements: broadcast to ALL roles (Employee, SPV, Admin).
 * - Shift requests, swaps & leaves: ONLY to the specific user (Employee, SPV, or Admin)
 *   who submitted the request or is invited to swap shift.
 */
export function useDeviceNotifications() {
  const { currentUser, employees, requests, leaves, announcements } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const seededForUserRef = useRef<string | null>(null);

  // Unlock Web Audio on first user interaction so browser autoplay policy allows chime playback
  useEffect(() => {
    window.addEventListener('pointerdown', unlockNotificationAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockNotificationAudio, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockNotificationAudio);
      window.removeEventListener('keydown', unlockNotificationAudio);
    };
  }, []);

  // Auto-request browser notification permission once per session on first user interaction (default ON)
  useEffect(() => {
    if (!currentUser || !isDeviceNotifSupported()) return;
    if (localStorage.getItem(PREF_KEY) === 'false') return;
    if (Notification.permission !== 'default') return;
    if (sessionStorage.getItem(AUTO_PROMPT_KEY) === '1') return;

    const cleanup = () => {
      window.removeEventListener('pointerdown', requestOnce);
      window.removeEventListener('keydown', requestOnce);
    };

    const requestOnce = () => {
      cleanup();
      if (sessionStorage.getItem(AUTO_PROMPT_KEY) === '1') return;
      sessionStorage.setItem(AUTO_PROMPT_KEY, '1');
      if (localStorage.getItem(PREF_KEY) === 'false' || Notification.permission !== 'default') return;
      Notification.requestPermission()
        .then((perm) => {
          if (perm === 'granted') {
            localStorage.setItem(PREF_KEY, 'true');
            syncWebPushSubscription(true).catch(() => {});
          }
          window.dispatchEvent(new Event('cms_device_notif_changed'));
        })
        .catch(() => {});
    };

    window.addEventListener('pointerdown', requestOnce, { once: true, passive: true });
    window.addEventListener('keydown', requestOnce, { once: true, passive: true });
    return cleanup;
  }, [currentUser?.id]);

  // Keep Web Push subscription registered in background when already granted & enabled
  useEffect(() => {
    if (!currentUser || !isDeviceNotifSupported()) return;
    if (localStorage.getItem(PREF_KEY) === 'false') return;
    if (Notification.permission !== 'granted') return;
    syncWebPushSubscription(true).catch(() => {});
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser) {
      seededForUserRef.current = null;
      return;
    }

    const userKey = currentUser.id || currentUser.email || 'anon';

    const userEmployee = employees.find(
      (e) =>
        (currentUser.employeeId && (e.id === currentUser.employeeId || e.employeeNo === currentUser.employeeId)) ||
        (currentUser.userId && e.employeeNo === currentUser.userId) ||
        (e.name && currentUser.name && e.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
    );

    const myIds = new Set<string>();
    const addId = (v?: string | null) => {
      const clean = (v || '').trim().toLowerCase();
      if (clean) myIds.add(clean);
    };
    addId(currentUser.id);
    addId(currentUser.employeeId);
    addId(currentUser.userId);
    addId(userEmployee?.id);
    addId(userEmployee?.employeeNo);

    const myName = (userEmployee?.name || currentUser.name || '').trim().toLowerCase();
    const matchesMe = (id?: string | null, name?: string | null): boolean => {
      const cleanId = (id || '').trim().toLowerCase();
      if (cleanId && myIds.has(cleanId)) return true;
      const cleanName = (name || '').trim().toLowerCase();
      return Boolean(cleanName && myName && cleanName === myName);
    };

    const events: { key: string; title: string; body: string; link: string }[] = [];

    // 1. Announcements -> broadcast to ALL users
    announcements
      .filter((a) => a.status === 'Published')
      .forEach((ann) => {
        const snippet = (ann.content || '').trim();
        events.push({
          key: `ann:${ann.id}`,
          title: `Pengumuman: ${ann.title}`,
          body: snippet ? snippet.slice(0, 140) : 'Ada pengumuman operasional baru.',
          link: '/dashboard',
        });
      });

    // 2. Requests, Swaps & Leaves -> ONLY the user who requested or is invited to swap
    requests.forEach((req) => {
      const isRequester = matchesMe(req.requesterEmployeeId, req.requesterName);
      const isReplacement = matchesMe(req.replacementEmployeeId, req.replacementName);
      if (!isRequester && !isReplacement) return;

      const key = `req:${req.id}:${req.status}`;
      const reqDateText =
        req.endDate && req.endDate !== req.workDate
          ? `${req.workDate} s.d. ${req.endDate}`
          : req.workDate;
      if (
        (req.status === 'Pending Approval' || req.status === 'Pending Replacement') &&
        req.needReviewReason
      ) {
        events.push({
          key: `req:${req.id}:need_review:${req.needReviewReason}`,
          title: 'Request Shift Perlu Review Ulang',
          body: `${
            isRequester
              ? `Pengajuan ${req.requestType} (${reqDateText}) dikembalikan ke Need Review.`
              : `Tukar shift dengan ${req.requesterName} (${reqDateText}) dikembalikan ke Need Review.`
          } Alasan: ${req.needReviewReason}`,
          link: '/requests',
        });
      } else if (req.status === 'Pending Replacement' && isReplacement) {
        events.push({
          key,
          title: 'Ajakan Tukar Shift Masuk',
          body: `${req.requesterName} mengajak Anda tukar shift tanggal ${req.workDate}.`,
          link: '/requests',
        });
      } else if (req.status === 'Pending Approval' && isRequester && req.replacementName) {
        events.push({
          key,
          title: 'Persetujuan Rekan Diterima',
          body: `${req.replacementName} menyetujui tukar shift tanggal ${req.workDate}. Menunggu persetujuan SPV/Admin.`,
          link: '/requests',
        });
      } else if (req.status === 'Approved') {
        events.push({
          key,
          title: 'Request Shift Disetujui',
          body: isRequester
            ? `Pengajuan ${req.requestType} (${reqDateText}) Anda telah disetujui.`
            : `Tukar shift dengan ${req.requesterName} (${reqDateText}) telah disetujui.`,
          link: '/requests',
        });
      } else if (req.status === 'Rejected') {
        events.push({
          key,
          title: 'Request Shift Ditolak',
          body: `Pengajuan ${req.requestType} (${reqDateText}) ditolak.${
            req.rejectionReason ? ` Alasan: ${req.rejectionReason}` : ''
          }`,
          link: '/requests',
        });
      }
    });

    leaves.forEach((leave) => {
      if (!matchesMe(leave.employeeId, leave.employeeName)) return;
      const key = `leave:${leave.id}:${leave.status}`;
      if (leave.status === 'Pending' && leave.needReviewReason) {
        events.push({
          key: `leave:${leave.id}:need_review:${leave.needReviewReason}`,
          title: `Pengajuan ${leave.type} Perlu Review Ulang`,
          body: `${leave.type} Anda (${leave.startDate} s.d. ${leave.endDate}) dikembalikan ke Need Review. Alasan: ${leave.needReviewReason}`,
          link: '/requests',
        });
      } else if (leave.status === 'Approved') {
        events.push({
          key,
          title: `Pengajuan ${leave.type} Disetujui`,
          body: `${leave.type} Anda (${leave.startDate} s.d. ${leave.endDate}) telah disetujui.`,
          link: '/requests',
        });
      } else if (leave.status === 'Rejected') {
        events.push({
          key,
          title: `Pengajuan ${leave.type} Ditolak`,
          body: `${leave.type} Anda (${leave.startDate} s.d. ${leave.endDate}) ditolak.${
            leave.rejectionReason ? ` Alasan: ${leave.rejectionReason}` : ''
          }`,
          link: '/requests',
        });
      }
    });

    const seen = loadSeenSet(userKey);

    // First sync after login/mount: seed existing events silently so no historical spam fires
    if (seededForUserRef.current !== userKey) {
      events.forEach((ev) => seen.add(ev.key));
      saveSeenSet(userKey, seen);
      seededForUserRef.current = userKey;
      return;
    }

    const unseen = events.filter((ev) => !seen.has(ev.key));
    if (unseen.length === 0) return;

    if (localStorage.getItem(PREF_KEY) === 'false') {
      unseen.forEach((ev) => seen.add(ev.key));
      saveSeenSet(userKey, seen);
      return;
    }

    const { enabled } = getDeviceNotifState();
    playNotificationSound();
    unseen.forEach((ev) => {
      seen.add(ev.key);
      if (enabled && isDeviceNotifSupported() && Notification.permission === 'granted') {
        try {
          const notif = new Notification(ev.title, {
            body: ev.body,
            icon: cmsLogo,
            tag: ev.key,
            silent: false,
          });
          notif.onclick = () => {
            window.focus();
            navigate(ev.link);
            notif.close();
          };
        } catch {
          showToast(`${ev.title}: ${ev.body}`, 'info');
        }
      } else {
        showToast(`${ev.title} — ${ev.body}`, 'info');
      }
    });

    saveSeenSet(userKey, seen);
  }, [currentUser, employees, requests, leaves, announcements, navigate, showToast]);
}
