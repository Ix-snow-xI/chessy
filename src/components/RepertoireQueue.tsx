import type { ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { RepertoireStats } from '../core/chess/drillPlanner';
import type { Repertoire } from '../core/validation/schemas';

interface RepertoireQueueProps {
  title?: string;
  repertoires: Repertoire[];
  statsByRepertoire?: Map<string, RepertoireStats>;
  selectedId: string | null;
  highlightSelected?: boolean;
  onSelect?: (repId: string) => void;
  onDelete?: (repId: string) => void;
  onImport?: () => void;
  emptyText?: string;
  showEmpty?: boolean;
  compact?: boolean;
  footer?: ReactNode;
}

/** Shared sidebar / drawer list of openings repertoires with due-card progress bars. */
export function RepertoireQueue({
  title = 'Repertoire Queue',
  repertoires,
  statsByRepertoire,
  selectedId,
  highlightSelected = true,
  onSelect,
  onDelete,
  onImport,
  emptyText = 'No openings yet.',
  showEmpty = repertoires.length === 0,
  compact = false,
  footer,
}: RepertoireQueueProps) {
  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="font-display text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {title}
        </span>
        {onImport && (
          <button
            type="button"
            onClick={onImport}
            className="inline-flex items-center gap-1 rounded border border-[#1E2633] bg-[#0D1118] px-1.5 py-0.5 text-[11px] font-medium text-teal-400 hover:border-teal-500/50 hover:bg-[#151B26]"
          >
            <Plus className="h-3 w-3" />
            Import
          </button>
        )}
      </div>

      {showEmpty ? (
        <div className="rounded-lg border border-dashed border-[#1E2633] bg-[#0D1118] px-3 py-4 text-center text-xs text-slate-500">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-1.5">
          {repertoires.map((rep) => {
            const stats = statsByRepertoire?.get(rep.id);
            const upToDate = stats ? stats.totalCards - stats.dueCards : 0;
            const pct =
              stats && stats.totalCards > 0
                ? Math.round((upToDate / stats.totalCards) * 100)
                : 0;
            const active = highlightSelected && rep.id === selectedId;

            return (
              <div
                key={rep.id}
                onClick={() => onSelect?.(rep.id)}
                className={`group cursor-pointer rounded-lg border transition ${
                  compact ? 'p-2.5' : 'p-3'
                } ${
                  active
                    ? 'border-teal-500/60 bg-[#151B26]'
                    : 'border-[#1E2633] bg-[#0D1118] hover:border-slate-700 hover:bg-[#151B26]/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full border ${
                        rep.color === 'w'
                          ? 'border-slate-300 bg-slate-100'
                          : 'border-slate-600 bg-slate-950'
                      }`}
                    />
                    <span className="truncate text-xs font-semibold text-slate-100">
                      {rep.title}
                    </span>
                  </div>
                  {onDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(rep.id);
                      }}
                      className="rounded p-0.5 text-slate-600 opacity-0 hover:bg-[#1E2633] hover:text-rose-400 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100"
                      title="Delete opening"
                      aria-label="Delete opening"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {stats && (
                  <div className="mt-2">
                    <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums">
                      <span className="text-slate-400">
                        {upToDate}/{stats.totalCards} up to date
                      </span>
                      <span className={stats.dueCards > 0 ? 'font-semibold text-teal-400' : 'text-slate-500'}>
                        {stats.dueCards} due
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[#1E2633]">
                      <div
                        className="h-full rounded-full bg-teal-400 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {footer}
    </div>
  );
}
