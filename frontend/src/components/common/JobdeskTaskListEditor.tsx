import React, { useEffect, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { JobdeskTaskDetail } from '../../utils/codeStyles';

const AutoGrowTextarea: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}> = ({ value, onChange, placeholder }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={2}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-[11px] leading-relaxed text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-[#F9C900] resize-none overflow-hidden"
    />
  );
};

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
            Task List &amp; Job Description
          </label>
          <span className="text-[10px] text-slate-400">
            Each task can be clicked on the Jobdesk page to view its work description.
          </span>
        </div>
        <button
          type="button"
          onClick={handleAddTask}
          className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-opacity cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Task</span>
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/[0.02] text-center space-y-2">
          <p className="text-xs text-slate-500 dark:text-gray-400">
            No tasks yet. Click <strong>Add Task</strong> to add task items along with their descriptions.
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-1">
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
                  placeholder={`Task name #${idx + 1} (e.g. Whatsapp GX)`}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                  required
                />
                <button
                  type="button"
                  onClick={() => handleRemoveTask(idx)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  title="Delete this task"
                  aria-label="Delete task"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <AutoGrowTextarea
                value={task.detail}
                onChange={(val) => handleUpdateTask(idx, 'detail', val)}
                placeholder="Brief task description / SOP (optional)..."
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
