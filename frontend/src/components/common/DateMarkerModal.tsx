import React from 'react';
import { Bookmark, Calendar } from 'lucide-react';
import { Modal } from './Modal';
import { formatDateFullIndo } from '../../utils/dateUtils';

export interface DateMarkerInfo {
  date: string;
  kind: 'holiday' | 'important';
  name: string;
}

interface DateMarkerModalProps {
  marker: DateMarkerInfo | null;
  onClose: () => void;
}

export const DateMarkerModal: React.FC<DateMarkerModalProps> = ({ marker, onClose }) => {
  const isHoliday = marker?.kind === 'holiday';

  return (
    <Modal
      isOpen={Boolean(marker)}
      onClose={onClose}
      title={isHoliday ? 'Hari Libur Nasional / Hari Besar' : 'Catatan Hari Penting'}
      size="sm"
    >
      {marker && (
        <div className="space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                isHoliday
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{isHoliday ? 'Hari Besar / Libur Nasional' : 'Hari Penting'}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-slate-600 dark:text-gray-300">
              <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>{formatDateFullIndo(marker.date)}</span>
            </span>
          </div>

          <div
            className={`p-3.5 rounded-xl border text-sm font-bold leading-relaxed ${
              isHoliday
                ? 'bg-rose-50/80 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/50 text-rose-950 dark:text-rose-100'
                : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-300/80 dark:border-amber-700/50 text-amber-950 dark:text-amber-100'
            }`}
          >
            {marker.name}
          </div>

          <p className="text-[11px] text-slate-500 dark:text-gray-400 leading-relaxed">
            {isHoliday
              ? 'Tanggal merah / hari libur nasional (otomatis Weekly Day Off kecuali terdapat penugasan shift).'
              : 'Penanda informasi tanggal penting untuk seluruh tim CTSO (jadwal kerja tetap berjalan normal).'}
          </p>
        </div>
      )}
    </Modal>
  );
};
