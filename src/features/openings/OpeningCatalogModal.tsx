import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  BookMarked,
  Check,
  ChevronDown,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { MiniBoard } from '../../components/MiniBoard';
import {
  OPENING_CATALOG,
  OPENING_TAGS,
  type CatalogOpening,
  type OpeningCategory,
  type OpeningTag,
} from '../../data/catalog';
import {
  addCatalogOpeningsToRepertoire,
  addCatalogOpeningToRepertoire,
  deleteRepertoire,
  syncCatalogOpeningInRepertoire,
  type ImportRepertoireOutput,
} from '../../data/local/db';

type SideFilter = 'all' | 'w' | 'b';
type CategoryFilter = 'all' | OpeningCategory;
type StatusFilter = 'all' | 'added' | 'not-added';

interface OpeningCatalogModalProps {
  inRepertoireIds: Set<string>;
  onClose: () => void;
  onAdded: (result: ImportRepertoireOutput) => void;
  onBulkAdded?: (results: ImportRepertoireOutput[]) => void;
  onSynced?: (result: ImportRepertoireOutput) => void;
  onRemoved: (repertoireId: string) => void;
  onOpenOpening: (repertoireId: string) => void;
}

const SIDE_OPTIONS: { value: SideFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'w', label: 'White' },
  { value: 'b', label: 'Black' },
];

const CATEGORY_OPTIONS: { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: '1.e4', label: '1.e4' },
  { value: '1.d4', label: '1.d4' },
  { value: 'Flank', label: 'Flank' },
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'added', label: 'In Repertoire' },
  { value: 'not-added', label: 'Not Added' },
];

const TABIYA_FEN_CACHE = new Map<string, string>();

function getTabiyaFen(opening: CatalogOpening): string {
  const cached = TABIYA_FEN_CACHE.get(opening.id);
  if (cached) return cached;

  const firstSegment = opening.pgn.split(/\n\[Event\s/)[0] ?? opening.pgn;
  let cleaned = '';
  let inBrace = false;
  let inBracket = false;
  let parenDepth = 0;

  for (let i = 0; i < firstSegment.length; i++) {
    const ch = firstSegment[i];
    if (inBrace) {
      if (ch === '}') inBrace = false;
      continue;
    }
    if (inBracket) {
      if (ch === ']') inBracket = false;
      continue;
    }
    if (ch === '{') {
      inBrace = true;
      continue;
    }
    if (ch === '[') {
      inBracket = true;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      continue;
    }
    if (parenDepth === 0) cleaned += ch;
  }

  const chess = new Chess();
  let plies = 0;
  for (const raw of cleaned.trim().split(/\s+/)) {
    if (!raw || /^\d+\.*$/.test(raw) || /^\$\d+$/.test(raw)) continue;
    if (raw === '*' || raw === '1-0' || raw === '0-1' || raw === '1/2-1/2') break;
    const san = raw.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!san) continue;
    try {
      chess.move(san);
      plies++;
      if (plies >= 10) break;
    } catch {
      break;
    }
  }

  const fen = chess.fen();
  TABIYA_FEN_CACHE.set(opening.id, fen);
  return fen;
}

export function OpeningCatalogModal({
  inRepertoireIds,
  onClose,
  onAdded,
  onBulkAdded,
  onSynced,
  onRemoved,
  onOpenOpening,
}: OpeningCatalogModalProps) {
  const [query, setQuery] = useState('');
  const [sideFilter, setSideFilter] = useState<SideFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedTags, setSelectedTags] = useState<OpeningTag[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'add' | 'remove' | 'sync' | null>(null);
  const [isBulkAdding, setIsBulkAdding] = useState(false);
  const [syncedId, setSyncedId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const syncedTimerRef = useRef<number | null>(null);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (syncedTimerRef.current !== null) {
        window.clearTimeout(syncedTimerRef.current);
      }
    };
  }, [onClose]);

  const toggleTag = (tag: OpeningTag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const inCatalogCount = useMemo(
    () => OPENING_CATALOG.filter((o) => inRepertoireIds.has(o.id)).length,
    [inRepertoireIds],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return OPENING_CATALOG.filter((opening) => {
      if (sideFilter !== 'all' && opening.color !== sideFilter) return false;
      if (categoryFilter !== 'all' && opening.category !== categoryFilter) return false;
      const isAdded = inRepertoireIds.has(opening.id);
      if (statusFilter === 'added' && !isAdded) return false;
      if (statusFilter === 'not-added' && isAdded) return false;
      if (selectedTags.length > 0 && !selectedTags.every((tag) => opening.tags.includes(tag))) {
        return false;
      }
      if (q) {
        const haystack = [
          opening.title,
          opening.eco,
          opening.description,
          opening.category,
          ...opening.tags,
          ...opening.variations,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [query, sideFilter, categoryFilter, statusFilter, selectedTags, inRepertoireIds]);

  const unaddedFiltered = useMemo(
    () => filtered.filter((opening) => !inRepertoireIds.has(opening.id)),
    [filtered, inRepertoireIds],
  );

  const handleAdd = async (opening: CatalogOpening) => {
    setError(null);
    setBusyId(opening.id);
    setBusyAction('add');
    try {
      const result = await addCatalogOpeningToRepertoire(opening);
      onAdded(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to add ${opening.title}.`);
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  };

  const handleAddAllFiltered = async () => {
    if (unaddedFiltered.length === 0) return;
    setError(null);
    setIsBulkAdding(true);
    try {
      const { added } = await addCatalogOpeningsToRepertoire(unaddedFiltered);
      if (added.length > 0) {
        if (onBulkAdded) {
          onBulkAdded(added);
        } else {
          for (const result of added) {
            onAdded(result);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add filtered openings.');
    } finally {
      setIsBulkAdding(false);
    }
  };

  const handleSync = async (opening: CatalogOpening) => {
    setError(null);
    setBusyId(opening.id);
    setBusyAction('sync');
    try {
      const result = await syncCatalogOpeningInRepertoire(opening);
      onSynced?.(result);
      setSyncedId(opening.id);
      if (syncedTimerRef.current !== null) {
        window.clearTimeout(syncedTimerRef.current);
      }
      syncedTimerRef.current = window.setTimeout(() => {
        setSyncedId((prev) => (prev === opening.id ? null : prev));
        syncedTimerRef.current = null;
      }, 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to sync ${opening.title}.`);
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  };

  const handleRemove = async (opening: CatalogOpening) => {
    setError(null);
    setBusyId(opening.id);
    setBusyAction('remove');
    try {
      await deleteRepertoire(opening.id);
      onRemoved(opening.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to remove ${opening.title}.`);
    } finally {
      setBusyId(null);
      setBusyAction(null);
    }
  };

  const hasActiveFilters =
    query.trim() !== '' ||
    sideFilter !== 'all' ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    selectedTags.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A0D12]/80 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Opening Library"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#1E2633] bg-[#11161F] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1E2633] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-400">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">Opening Library</h2>
              <p className="text-xs text-slate-400">
                <span className="font-mono font-semibold tabular-nums text-teal-400">
                  {inCatalogCount} of {OPENING_CATALOG.length}
                </span>{' '}
                in repertoire · FSRS review progress is preserved if you remove and re-add an
                opening
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close opening library"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E2633] bg-[#0D1118] text-slate-400 transition hover:border-slate-700 hover:bg-[#151B26] hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Filters */}
        <div className="space-y-3 border-b border-[#1E2633] bg-[#0D1118]/70 px-6 py-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search openings, ECO codes (e.g. B20, C60), or variations..."
              className="w-full rounded-xl border border-[#1E2633] bg-[#0A0D12] py-2 pr-9 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-teal-500/60 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Side:</span>
              <div className="inline-flex items-center rounded-lg border border-[#1E2633] bg-[#0A0D12] p-0.5">
                {SIDE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSideFilter(opt.value)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      sideFilter === opt.value
                        ? 'bg-teal-400 font-semibold text-[#0A0D12]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Category:</span>
              <div className="inline-flex items-center rounded-lg border border-[#1E2633] bg-[#0A0D12] p-0.5">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCategoryFilter(opt.value)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      categoryFilter === opt.value
                        ? 'bg-teal-400 font-semibold text-[#0A0D12]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Status:</span>
              <div className="inline-flex items-center rounded-lg border border-[#1E2633] bg-[#0A0D12] p-0.5">
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatusFilter(opt.value)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      statusFilter === opt.value
                        ? 'bg-teal-400 font-semibold text-[#0A0D12]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {unaddedFiltered.length > 0 && (
              <button
                type="button"
                disabled={isBulkAdding || busyId !== null}
                onClick={() => void handleAddAllFiltered()}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-teal-400 px-3 py-1.5 font-semibold text-[#0A0D12] transition hover:bg-teal-300 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {isBulkAdding
                  ? `Adding ${unaddedFiltered.length}...`
                  : `Add All (${unaddedFiltered.length})`}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] font-medium text-slate-500">Tags:</span>
            {OPENING_TAGS.map((tag) => {
              const active = selectedTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  aria-pressed={active}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? 'border-teal-400/60 bg-teal-500/15 text-teal-300'
                      : 'border-[#1E2633] bg-[#0A0D12] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
            {selectedTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-[#151B26] hover:text-slate-200"
              >
                <X className="h-3 w-3" />
                Clear tags
              </button>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        {/* Catalog Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-slate-300">No openings match your filters.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSideFilter('all');
                    setCategoryFilter('all');
                    setStatusFilter('all');
                    setSelectedTags([]);
                  }}
                  className="mt-3 rounded-lg border border-[#1E2633] bg-[#0D1118] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 hover:bg-[#151B26]"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filtered.map((opening) => {
                const isAdded = inRepertoireIds.has(opening.id);
                const isBusy = busyId === opening.id;
                const isExpanded = expandedIds.has(opening.id);
                const chapterCount = opening.variations.length;
                const trapCount = opening.traps.length;

                return (
                  <div
                    key={opening.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                      isAdded
                        ? 'border-teal-400/40 bg-[#151B26]'
                        : 'border-[#1E2633] bg-[#0D1118] hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-start gap-3">
                        <MiniBoard
                          fen={getTabiyaFen(opening)}
                          orientation={opening.color}
                          size={84}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-3 w-3 shrink-0 rounded-full border ${
                                opening.color === 'w'
                                  ? 'border-slate-300 bg-slate-100'
                                  : 'border-slate-600 bg-[#0A0D12]'
                              }`}
                              title={opening.color === 'w' ? 'White opening' : 'Black defense'}
                            />
                            <h3 className="truncate font-display text-sm font-semibold text-slate-100">
                              {opening.title}
                            </h3>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-teal-500/25 bg-teal-500/10 px-2 py-0.5 text-[11px] font-medium text-teal-300">
                              {opening.vibe}
                            </span>
                            <span className="rounded-full border border-[#1E2633] bg-[#0A0D12] px-2 py-0.5 font-mono text-[11px] text-slate-300">
                              {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}
                            </span>
                            <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300">
                              {trapCount} {trapCount === 1 ? 'trap' : 'traps'}
                            </span>
                          </div>

                          <p
                            className="mt-2 truncate text-xs text-slate-300"
                            title={opening.summary}
                          >
                            {opening.summary}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(opening.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition hover:text-teal-300"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                          Details &amp; chapters
                        </button>

                        {isExpanded && (
                          <div className="mt-2.5 space-y-2.5 rounded-lg border border-[#1E2633] bg-[#0A0D12]/60 p-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded border border-[#1E2633] bg-[#0A0D12] px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-300">
                                {opening.eco}
                              </span>
                              <span className="rounded border border-[#1E2633] bg-[#0A0D12]/70 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-400">
                                {opening.category}
                              </span>
                              {opening.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full border border-teal-500/25 bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-300"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>

                            <p className="text-xs leading-relaxed text-slate-400">
                              {opening.description}
                            </p>

                            {opening.variations.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {opening.variations.map((variation) => (
                                  <span
                                    key={variation}
                                    className="rounded-md border border-[#1E2633] bg-[#0A0D12] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                                  >
                                    {variation}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#1E2633] pt-3">
                      {isAdded ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-400">
                            <Check className="h-3.5 w-3.5" />
                            In Repertoire
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy || isBulkAdding}
                              onClick={() => void handleSync(opening)}
                              title="Pull latest catalog variations & exercises (preserves FSRS progress)"
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                                syncedId === opening.id
                                  ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                                  : 'border-[#1E2633] bg-[#0D1118] text-slate-200 hover:border-slate-700 hover:bg-[#1E2633]'
                              }`}
                            >
                              {syncedId === opening.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  Synced
                                </>
                              ) : (
                                <>
                                  <RefreshCw
                                    className={`h-3.5 w-3.5 ${
                                      isBusy && busyAction === 'sync' ? 'animate-spin' : ''
                                    }`}
                                  />
                                  {isBusy && busyAction === 'sync' ? 'Syncing...' : 'Sync'}
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenOpening(opening.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#1E2633] bg-[#0D1118] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-700 hover:bg-[#1E2633]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || isBulkAdding}
                              onClick={() => void handleRemove(opening)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:border-rose-500/60 hover:bg-rose-950/60 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {isBusy && busyAction === 'remove' ? 'Removing...' : 'Remove'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy || isBulkAdding}
                          onClick={() => void handleAdd(opening)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-400 px-3 py-1.5 text-xs font-semibold text-[#0A0D12] transition hover:bg-teal-300 disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {isBusy && busyAction === 'add' ? 'Adding...' : 'Add to Repertoire'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
