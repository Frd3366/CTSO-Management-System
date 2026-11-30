export interface ScheduleNoteBadge {
  label: string;
  kind: 'swap' | 'request' | 'leave' | 'note';
  isFromRequest: boolean;
  cleanText: string;
  dotClass: string;
}

/**
 * Derive a short visual label + dot indicator style for a schedule/jobdesk note
 * so staff & supervisors can immediately spot approved Request/Leave or manual notes
 * in both Light and Dark mode.
 */
export function getScheduleNoteBadge(note?: string): ScheduleNoteBadge | null {
  if (!note) return null;
  const trimmed = note.trim();
  if (!trimmed) return null;

  const requestDot = 'bg-rose-500 dark:bg-rose-400 ring-2 ring-white/95 dark:ring-[#18181A] shadow-2xs';
  const leaveDot = 'bg-orange-500 dark:bg-orange-400 ring-2 ring-white/95 dark:ring-[#18181A] shadow-2xs';
  const manualDot = 'bg-slate-800 dark:bg-[#F9C900] ring-2 ring-white/95 dark:ring-[#18181A] shadow-2xs';

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('[shift exchange]')) {
    return { label: 'Swap', kind: 'swap', isFromRequest: true, cleanText: trimmed, dotClass: requestDot };
  }
  if (lower.startsWith('[request shift]') || lower.startsWith('[jobdesk change]')) {
    return { label: 'Req', kind: 'request', isFromRequest: true, cleanText: trimmed, dotClass: requestDot };
  }
  if (lower.startsWith('[cuti]')) {
    return { label: 'Cuti', kind: 'leave', isFromRequest: true, cleanText: trimmed, dotClass: leaveDot };
  }
  if (lower.startsWith('[sakit]')) {
    return { label: 'Sakit', kind: 'leave', isFromRequest: true, cleanText: trimmed, dotClass: leaveDot };
  }
  if (lower.startsWith('[ijin]') || lower.startsWith('[izin]')) {
    return { label: 'Ijin', kind: 'leave', isFromRequest: true, cleanText: trimmed, dotClass: leaveDot };
  }
  if (lower.startsWith('cuti/izin disetujui')) {
    return { label: 'Leave', kind: 'leave', isFromRequest: true, cleanText: trimmed, dotClass: leaveDot };
  }

  return { label: 'Note', kind: 'note', isFromRequest: false, cleanText: trimmed, dotClass: manualDot };
}
