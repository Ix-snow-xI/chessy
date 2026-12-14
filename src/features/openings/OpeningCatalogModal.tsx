import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Check,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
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
  const [error, setError] = useState<string | null>(null);
  const syncedTimerRef = useRef<number | null>(null);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Opening Library"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-zinc-100">Opening Library</h2>
              <p className="text-xs text-zinc-400">
                {inCatalogCount} of {OPENING_CATALOG.length} in repertoire · FSRS review progress is
                preserved if you remove and re-add an opening
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close opening library"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Filters */}
        <div className="space-y-3 border-b border-zinc-800/80 bg-zinc-950/40 px-6 py-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search openings, ECO codes (e.g. B20, C60), or variations..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2 pr-9 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-500">Side:</span>
              <div className="flex items-center gap-1">
                {SIDE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSideFilter(opt.value)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      sideFilter === opt.value
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-500">Category:</span>
              <div className="flex items-center gap-1">
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCategoryFilter(opt.value)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      categoryFilter === opt.value
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-500">Status:</span>
              <div className="flex items-center gap-1">
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatusFilter(opt.value)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      statusFilter === opt.value
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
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
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {isBulkAdding
                  ? `Adding ${unaddedFiltered.length}...`
                  : `Add All (${unaddedFiltered.length})`}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] font-medium text-zinc-500">Tags:</span>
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
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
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
                className="ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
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
              <p className="text-sm font-medium text-zinc-300">No openings match your filters.</p>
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
                  className="mt-3 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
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

                return (
                  <div
                    key={opening.id}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                      isAdded
                        ? 'border-emerald-500/40 bg-emerald-950/10'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-block h-3 w-3 shrink-0 rounded-full border ${
                              opening.color === 'w'
                                ? 'border-zinc-400 bg-zinc-100'
                                : 'border-zinc-600 bg-zinc-950'
                            }`}
                            title={opening.color === 'w' ? 'White opening' : 'Black defense'}
                          />
                          <h3 className="text-sm font-semibold text-zinc-100">{opening.title}</h3>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-300">
                            {opening.eco}
                          </span>
                          <span className="rounded bg-zinc-800/70 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400">
                            {opening.category}
                          </span>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                        {opening.description}
                      </p>

                      {opening.tags.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {opening.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {opening.variations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {opening.variations.map((variation) => (
                            <span
                              key={variation}
                              className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                            >
                              {variation}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800/70 pt-3">
                      {isAdded ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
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
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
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
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || isBulkAdding}
                              onClick={() => void handleRemove(opening)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-950/60 disabled:opacity-50"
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
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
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
