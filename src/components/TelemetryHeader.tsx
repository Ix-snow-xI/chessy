import type { ReactNode } from 'react';
import { Flame, Keyboard, Volume2, VolumeX } from 'lucide-react';

interface TelemetryHeaderProps {
  title: string;
  badge: string;
  isOnline?: boolean;
  streak?: number;
  dueCount: number;
  muted?: boolean;
  onToggleMute?: () => void;
  onOpenShortcuts?: () => void;
  leftExtra?: ReactNode;
  rightExtra?: ReactNode;
}

/** Shared top telemetry header bar across Openings, Puzzles, and Mistakes views. */
export function TelemetryHeader({
  title,
  badge,
  isOnline = true,
  streak = 0,
  dueCount,
  muted,
  onToggleMute,
  onOpenShortcuts,
  leftExtra,
  rightExtra,
}: TelemetryHeaderProps) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-[#1E2633] bg-[#0D1118] px-4 py-2 lg:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-sm font-bold uppercase tracking-wider text-slate-100">
            {title}
          </h1>
          <span className="rounded border border-teal-500/30 bg-teal-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-teal-400">
            {badge}
          </span>
          {!isOnline && (
            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              Offline
            </span>
          )}
        </div>
        {leftExtra}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="hidden items-center gap-1.5 font-mono text-xs tabular-nums md:flex">
          <div className="flex items-center gap-1.5 rounded border border-[#1E2633] bg-[#11161F] px-2 py-1 text-amber-400">
            <Flame className="h-3.5 w-3.5" />
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Streak</span>
            <span className="font-bold">{streak}d</span>
          </div>
          <div className="flex items-center gap-1.5 rounded border border-[#1E2633] bg-[#11161F] px-2 py-1 text-teal-400">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Due</span>
            <span className="font-bold">{dueCount}</span>
          </div>
        </div>

        {rightExtra}

        {onToggleMute && (
          <button
            type="button"
            onClick={onToggleMute}
            className="rounded-lg border border-[#1E2633] bg-[#11161F] p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
            title={muted ? 'Unmute sounds (M)' : 'Mute sounds (M)'}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        )}
        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="rounded-lg border border-[#1E2633] bg-[#11161F] p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </header>
  );
}
