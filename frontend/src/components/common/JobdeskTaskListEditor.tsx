import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { JobdeskTaskDetail } from '../../utils/codeStyles';

interface JobdeskTaskListEditorProps {
  tasks: JobdeskTaskDetail[];
  onChange: (next: JobdeskTaskDetail[]) => void;
  accentColor?: string;
}

export const JobdeskTaskListEditor: React.FC<JobdeskTaskListEditorProps> = ({
  tasks,
  onChange,
  accentColor = '#0284C7'
}) => {
  const handleAddTask = () => {
    onChange([...tasks, { title: '', detail: '' }]);
  };

  const handleUpdateTask = (idx: number, field: 'title' | 'detail', value: string) => {
    const next = tasks.map((item, i) => (i === idx ? { ...item, [field]: value } : item));
    onChange(next);
  };

  const handleRemoveTask = (idx: number) => {
    onChange(tasks.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
            Task List &amp; Deskripsi Kerja
          </label>
          <span className="text-[10px] text-slate-400">
            Setiap task dapat diklik di halaman Jobdesk untuk melihat deskripsi kerjanya.
          </span>
        </div>
        <button
          type="button"
          onClick={handleAddTask}
          className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-opacity cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tambah Task</span>
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/[0.02] text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-gray-400">
            Belum ada task list. Klik <strong>Tambah Task</strong> untuk menambahkan butir tugas beserta deskripsi kerjanya.
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {tasks.map((task, idx) => (
            <div
              key={idx}
              className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-2"
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: accentColor }}
                />
                <input
                  type="text"
                  value={task.title}
                  onChange={(e) => handleUpdateTask(idx, 'title', e.target.value)}
                  placeholder={`Nama task #${idx + 1} (cth: Whatsapp GX)`}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                  required
                />
                <button
                  type="button"
                  onClick={() => handleRemoveTask(idx)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  title="Hapus task ini"
                  aria-label="Hapus task"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={2}
                value={task.detail}
                onChange={(e) => handleUpdateTask(idx, 'detail', e.target.value)}
                placeholder="Deskripsi kerjaan / SOP singkat (opsional)..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-[11px] text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-[#F9C900] resize-none"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
