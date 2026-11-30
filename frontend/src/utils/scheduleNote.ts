export interface ScheduleNoteBadge {
  label: string;
  kind: 'swap' | 'request' | 'leave' | 'note';
  isFromRequest: boolean;
  cleanText: string;
}

/**
 * Derive a short visual label + type for a schedule/jobdesk note so staff & supervisors
 * can immediately see whether a block has a manual note or came from an approved Request/Leave.
 */
export function getScheduleNoteBadge(note?: string): ScheduleNoteBadge | null {
  if (!note) return null;
  const trimmed = note.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('[shift exchange]')) {
    return { label: 'Swap', kind: 'swap', isFromRequest: true, cleanText: trimmed };
  }
  if (lower.startsWith('[request shift]') || lower.startsWith('[jobdesk change]')) {
    return { label: 'Req', kind: 'request', isFromRequest: true, cleanText: trimmed };
  }
  if (lower.startsWith('[cuti]')) {
    return { label: 'Cuti', kind: 'leave', isFromRequest: true, cleanText: trimmed };
  }
  if (lower.startsWith('[sakit]')) {
    return { label: 'Sakit', kind: 'leave', isFromRequest: true, cleanText: trimmed };
  }
  if (lower.startsWith('[ijin]') || lower.startsWith('[izin]')) {
    return { label: 'Ijin', kind: 'leave', isFromRequest: true, cleanText: trimmed };
  }
  if (lower.startsWith('cuti/izin disetujui')) {
    return { label: 'Leave', kind: 'leave', isFromRequest: true, cleanText: trimmed };
  }

  return { label: 'Note', kind: 'note', isFromRequest: false, cleanText: trimmed };
}
