import { useCallback } from 'react';
import type { BoatId } from '@/stores/logbookStore';
import { BOATS } from '@/stores/logbookStore';
import type { IncompleteLog } from '@/hooks/useCaptainLogReminders';

interface EndOfDayBlockingAlertProps {
  incompleteLogs: IncompleteLog[];
  onNavigateToLog: (boatId: BoatId) => void;
  onDismiss: () => void;
}

/** Emergency features that remain accessible even during the blocking alert. */
const EMERGENCY_FEATURES = [
  { label: 'Safety Card', icon: '⚠' },
  { label: 'Incident Report', icon: '📋' },
  { label: 'Emergency Contacts', icon: '📞' },
];

export function EndOfDayBlockingAlert({
  incompleteLogs,
  onNavigateToLog,
  onDismiss,
}: EndOfDayBlockingAlertProps) {
  if (incompleteLogs.length === 0) return null;

  const boatNames = incompleteLogs
    .map((l) => BOATS.find((b) => b.id === l.boatId)?.name ?? l.boatName)
    .join(', ');

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md animate-in fade-in duration-300">
      <div className="mx-4 w-full max-w-md rounded-2xl border border-red-500/40 bg-gradient-to-b from-gray-900 to-gray-950 p-6 shadow-2xl shadow-red-500/20">
        {/* Icon */}
        <div className="mb-4 flex justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500/10 border-2 border-red-500/40">
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ef4444"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
        </div>

        {/* Heading */}
        <h2 className="mb-1 text-center text-lg font-black tracking-tight text-white">
          Captain's Log Overdue
        </h2>
        <p className="mb-4 text-center text-sm text-red-400 font-semibold">
          {incompleteLogs.length === 1
            ? `${incompleteLogs[0].boatName} — OVERDUE – INCOMPLETE`
            : 'All vessels — OVERDUE – INCOMPLETE'}
        </p>

        <p className="mb-2 text-center text-xs text-gray-400">
          It is past 8:00 PM HST and the following Captain's Log{incompleteLogs.length > 1 ? 's are' : ' is'} still
          incomplete:
        </p>

        {/* Log list */}
        <div className="mb-5 space-y-2">
          {incompleteLogs.map((log) => {
            const boat = BOATS.find((b) => b.id === log.boatId);
            const pctColor =
              log.percentage >= 70
                ? 'text-amber-400'
                : log.percentage >= 40
                  ? 'text-orange-400'
                  : 'text-red-400';
            return (
              <button
                key={log.boatId}
                onClick={() => onNavigateToLog(log.boatId)}
                className="flex w-full items-center gap-3 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-left transition-colors hover:bg-red-500/10 hover:border-red-500/40"
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-black"
                  style={{
                    background: `${boat?.hexColor ?? '#ef4444'}20`,
                    color: boat?.hexColor ?? '#ef4444',
                  }}
                >
                  {(boat?.name ?? log.boatId).slice(0, 3).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {boat?.name ?? log.boatName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <div className="h-1.5 flex-1 rounded-full bg-gray-800 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(log.percentage, 2)}%`,
                          background:
                            log.percentage >= 70
                              ? '#f59e0b'
                              : log.percentage >= 40
                                ? '#f97316'
                                : '#ef4444',
                        }}
                      />
                    </div>
                    <span className={`text-xs font-bold tabular-nums ${pctColor}`}>
                      {log.percentage}%
                    </span>
                  </div>
                </div>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-gray-500 shrink-0"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            );
          })}
        </div>

        {/* Action: Complete Log button */}
        <button
          onClick={() => {
            if (incompleteLogs[0]) onNavigateToLog(incompleteLogs[0].boatId);
          }}
          className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-3 text-sm font-bold text-white shadow-lg shadow-red-500/25 transition-all hover:bg-red-500 active:scale-[0.98]"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20 6L9 17l-5-5" />
          </svg>
          Complete {incompleteLogs.length === 1 ? incompleteLogs[0].boatName : 'All'} Logs
        </button>

        {/* Dismiss */}
        <button
          onClick={onDismiss}
          className="mb-4 w-full rounded-xl border border-gray-700 py-2 text-xs font-semibold text-gray-500 transition-colors hover:border-gray-600 hover:text-gray-300"
        >
          Dismiss (Emergency Access Only)
        </button>

        {/* Emergency features */}
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
          <p className="mb-2 text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            Emergency Features Still Accessible
          </p>
          <div className="flex flex-wrap gap-2">
            {EMERGENCY_FEATURES.map((feature) => (
              <span
                key={feature.label}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
              >
                {feature.icon} {feature.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
