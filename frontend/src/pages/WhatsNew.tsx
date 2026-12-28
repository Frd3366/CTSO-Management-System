import React, { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { APP_RELEASES, APP_VERSION, ReleaseChange } from '../data/changelog';

const BADGE_MAP: Record<ReleaseChange['type'], { label: string; cls: string }> = {
  feat: {
    label: 'New Feature',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  improve: {
    label: 'Improvement',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  fix: {
    label: 'Bug Fix',
    cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
};

export const WhatsNew: React.FC = () => {
  useEffect(() => {
    localStorage.setItem('cms_last_seen_version', APP_VERSION);
    window.dispatchEvent(new Event('cms_version_seen'));
  }, []);

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              What&apos;s New
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-[#F9C900] text-[#111111]">
              {APP_VERSION}
            </span>
          </div>
          <p className="text-xs text-[#647084] dark:text-gray-400">
            Release notes and update history for CTSO Management System across each version series.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.05] text-xs font-semibold text-slate-600 dark:text-neutral-300 self-start sm:self-center">
          <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
          <span>Latest Version Active</span>
        </div>
      </div>

      {/* Release Timeline */}
      <div className="space-y-4">
        {APP_RELEASES.map((release, idx) => {
          const isLatest = idx === 0;
          return (
            <section
              key={release.version}
              className={`bg-white dark:bg-[#18181A] rounded-2xl border shadow-xs overflow-hidden ${
                isLatest
                  ? 'border-[#F9C900]/60 dark:border-[#F9C900]/40'
                  : 'border-slate-200/90 dark:border-white/10'
              }`}
            >
              <div className="px-5 py-4 border-b border-slate-100 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold ${
                      isLatest
                        ? 'bg-[#F9C900] text-[#111111]'
                        : 'bg-slate-200/80 dark:bg-white/10 text-slate-800 dark:text-neutral-200'
                    }`}
                  >
                    {release.version}
                  </span>
                  <h2 className="text-sm font-bold text-[#111111] dark:text-white">
                    {release.title}
                  </h2>
                  {isLatest && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      Latest
                    </span>
                  )}
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-neutral-400">
                  {release.date}
                </span>
              </div>

              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {release.changes.map((item, cIdx) => {
                  const meta = BADGE_MAP[item.type];
                  return (
                    <li
                      key={cIdx}
                      className="px-5 py-3.5 flex items-start gap-5 text-xs text-slate-700 dark:text-neutral-200 leading-relaxed"
                    >
                      <span
                        className={`inline-flex items-center justify-center w-24 py-0.5 rounded-md text-[10px] font-bold shrink-0 mt-0.5 ${meta.cls}`}
                      >
                        {meta.label}
                      </span>
                      <span className="flex-1">{item.text}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
};
