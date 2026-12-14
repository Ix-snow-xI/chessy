import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Flame,
  Plus,
  Download,
  Upload,
  Trash2,
  BookOpen,
  BookMarked,
  Swords,
  AlertTriangle,
  Volume2,
  VolumeX,
  Crosshair,
  Keyboard,
  Menu,
  Puzzle,
  Sparkles,
  X,
} from 'lucide-react';
import { DEFAULT_STARTER_IDS } from './data/catalog';
import {
  db,
  deleteRepertoire,
  ensureSeeded,
  ensureStarterPuzzlesSeeded,
  exportBackupJson,
  importBackupJson,
  type ImportRepertoireOutput,
} from './data/local/db';
import { getRepertoireStats } from './core/chess/drillPlanner';
import { makePuzzleCardKey } from './core/puzzles/puzzlePack';
import { isCardDue } from './core/scheduler/fsrs';
import { isSoundMuted, setSoundMuted } from './core/sound';
import type { CardRecord, RepertoireNode } from './core/validation/schemas';
import { DrillView } from './features/openings/DrillView';
import { LessonView } from './features/openings/LessonView';
import { ImportPgnModal } from './features/openings/ImportPgnModal';
import { OpeningCatalogModal } from './features/openings/OpeningCatalogModal';
import { MistakesView } from './features/mistakes/MistakesView';
import { PuzzlesView } from './features/puzzles/PuzzlesView';

type Mode = 'drill' | 'lesson';
type Section = 'openings' | 'mistakes' | 'puzzles';

const WELCOME_DISMISSED_KEY = 'chess-lab:welcome-dismissed';

export function App() {
  const [section, setSection] = useState<Section>('openings');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('lesson');
  const [showImport, setShowImport] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(() => {
    try {
      return localStorage.getItem(WELCOME_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [seeded, setSeeded] = useState(false);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [banner, setBanner] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSelectIdRef = useRef<string | null>(null);

  useEffect(() => {
    void ensureSeeded().finally(() => setSeeded(true));
    void ensureStarterPuzzlesSeeded();
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showShortcuts) {
          e.preventDefault();
          setShowShortcuts(false);
          return;
        }
        if (showImport) {
          e.preventDefault();
          setShowImport(false);
          return;
        }
        if (showCatalog) {
          e.preventDefault();
          setShowCatalog(false);
          return;
        }
        if (mobileMenuOpen) {
          e.preventDefault();
          setMobileMenuOpen(false);
          return;
        }
      }
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setMuted((prev) => {
          const next = !prev;
          setSoundMuted(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showShortcuts, showImport, showCatalog, mobileMenuOpen]);

  const dismissWelcome = () => {
    setShowWelcome(false);
    try {
      localStorage.setItem(WELCOME_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  };

  const rawRepertoires = useLiveQuery(() => db.repertoires.toArray(), [], []);
  const repertoires = useMemo(
    () =>
      [...rawRepertoires].sort((a, b) => {
        const byCreated = a.createdAt.localeCompare(b.createdAt);
        if (byCreated !== 0) return byCreated;
        if (a.id === DEFAULT_STARTER_IDS[0]) return -1;
        if (b.id === DEFAULT_STARTER_IDS[0]) return 1;
        return a.id.localeCompare(b.id);
      }),
    [rawRepertoires],
  );
  const allNodes = useLiveQuery(() => db.nodes.toArray(), [], []);
  const allCards = useLiveQuery(() => db.cards.toArray(), [], []);
  const allPuzzles = useLiveQuery(() => db.puzzles.toArray(), [], []);
  const streakMeta = useLiveQuery(() => db.meta.get('streak'), [], undefined);

  useEffect(() => {
    if (repertoires.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (pendingSelectIdRef.current) {
      if (repertoires.some((r) => r.id === pendingSelectIdRef.current)) {
        pendingSelectIdRef.current = null;
      } else {
        return;
      }
    }
    if (!selectedId || !repertoires.some((r) => r.id === selectedId)) {
      setSelectedId(repertoires[0].id);
    }
  }, [repertoires, selectedId]);

  const inRepertoireIds = useMemo(
    () => new Set(repertoires.map((r) => r.id)),
    [repertoires],
  );

  const cardsByKey = useMemo(() => {
    const map = new Map<string, CardRecord>();
    for (const c of allCards) map.set(c.cardKey, c);
    return map;
  }, [allCards]);

  const nodesByRepertoire = useMemo(() => {
    const map = new Map<string, RepertoireNode[]>();
    for (const n of allNodes) {
      const list = map.get(n.repertoireId) ?? [];
      list.push(n);
      map.set(n.repertoireId, list);
    }
    return map;
  }, [allNodes]);

  const statsByRepertoire = useMemo(() => {
    const now = new Date();
    const map = new Map<string, ReturnType<typeof getRepertoireStats>>();
    for (const rep of repertoires) {
      map.set(rep.id, getRepertoireStats(nodesByRepertoire.get(rep.id) ?? [], cardsByKey, now));
    }
    return map;
  }, [repertoires, nodesByRepertoire, cardsByKey]);

  const mistakeCards = useMemo(
    () => allCards.filter((c) => c.cardKind === 'mistake'),
    [allCards],
  );

  const dueMistakes = useMemo(() => {
    const now = new Date();
    return mistakeCards.filter((c) => isCardDue(c, now)).length;
  }, [mistakeCards]);

  const activePuzzleKeys = useMemo(
    () => new Set(allPuzzles.map((p) => makePuzzleCardKey(p))),
    [allPuzzles],
  );

  const duePuzzles = useMemo(() => {
    const now = new Date();
    return allCards.filter(
      (c) => c.cardKind === 'puzzle' && activePuzzleKeys.has(c.cardKey) && isCardDue(c, now),
    ).length;
  }, [allCards, activePuzzleKeys]);

  const totalDue = useMemo(() => {
    let sum = dueMistakes + duePuzzles;
    for (const s of statsByRepertoire.values()) sum += s.dueCards;
    return sum;
  }, [statsByRepertoire, dueMistakes, duePuzzles]);

  const selectedRepertoire = repertoires.find((r) => r.id === selectedId) ?? null;
  const selectedNodes = selectedId ? nodesByRepertoire.get(selectedId) ?? [] : [];
  const streak = Number(streakMeta?.value ?? '0');

  const handleImported = (result: ImportRepertoireOutput) => {
    setShowImport(false);
    pendingSelectIdRef.current = result.repertoire.id;
    setSelectedId(result.repertoire.id);
    setMode('lesson');
    const conflictNote =
      result.conflicts.length > 0
        ? ` (${result.conflicts.length} repertoire conflict${result.conflicts.length === 1 ? '' : 's'} detected)`
        : '';
    setBanner(
      `Imported "${result.repertoire.title}": ${result.nodeCount} moves, ${result.newCardCount} new FSRS cards${conflictNote}.`,
    );
  };

  const handleCatalogAdded = (result: ImportRepertoireOutput) => {
    if (!selectedId) {
      pendingSelectIdRef.current = result.repertoire.id;
      setSelectedId(result.repertoire.id);
    }
    setBanner(
      `Added "${result.repertoire.title}": ${result.nodeCount} moves, ${result.newCardCount} new FSRS cards.`,
    );
  };

  const handleCatalogBulkAdded = (results: ImportRepertoireOutput[]) => {
    if (results.length === 0) return;
    if (!selectedId) {
      pendingSelectIdRef.current = results[0].repertoire.id;
      setSelectedId(results[0].repertoire.id);
    }
    const totalMoves = results.reduce((sum, r) => sum + r.nodeCount, 0);
    const totalCards = results.reduce((sum, r) => sum + r.newCardCount, 0);
    setBanner(
      `Added ${results.length} opening${results.length === 1 ? '' : 's'}: ${totalMoves} moves, ${totalCards} new FSRS cards.`,
    );
  };

  const handleCatalogSynced = (result: ImportRepertoireOutput) => {
    setBanner(
      `Synced "${result.repertoire.title}": ${result.nodeCount} moves, ${result.newCardCount} new FSRS cards (existing progress preserved).`,
    );
  };

  const handleCatalogRemoved = (repertoireId: string) => {
    if (repertoireId === selectedId) {
      const fallback = repertoires.find((r) => r.id !== repertoireId);
      setSelectedId(fallback?.id ?? null);
    }
  };

  const handleOpenFromCatalog = (repertoireId: string) => {
    setShowCatalog(false);
    setSection('openings');
    setSelectedId(repertoireId);
  };

  const handleExportBackup = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-lab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importBackupJson(text);
      pendingSelectIdRef.current = null;
      setSelectedId(null);
      setBanner('Backup restored successfully.');
    } catch (err) {
      setBanner(err instanceof Error ? `Restore failed: ${err.message}` : 'Restore failed.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 md:flex-row">
      {/* Mobile Header */}
      <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-200 hover:bg-zinc-800"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-zinc-100">Chess Lab</span>
              {!isOnline && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  Offline
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-zinc-400">
              {section === 'mistakes'
                ? 'My Mistakes (Stockfish)'
                : section === 'puzzles'
                  ? 'Puzzles'
                  : (selectedRepertoire?.title ?? 'Openings')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold text-emerald-400">
            {totalDue} due
          </span>
          <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-amber-400">
            <Flame className="h-3 w-3" />
            {streak}d
          </div>
        </div>
      </div>

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-900 transition-transform duration-200 md:static md:z-auto md:translate-x-0 md:bg-zinc-900/50 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-zinc-100">Chess Lab</h1>
              {!isOnline && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Offline
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">Local-first FSRS trainer</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-100 md:hidden"
              aria-label="Close menu"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowShortcuts(true)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-100"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                setSoundMuted(next);
              }}
              className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-100"
              title={muted ? 'Unmute sounds (M)' : 'Mute sounds (M)'}
              aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <div className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-amber-400">
              <Flame className="h-3.5 w-3.5" />
              {streak}d
            </div>
          </div>
        </div>

        {/* Daily Due Summary & Mistakes Shortcut */}
        <div className="space-y-2 border-b border-zinc-800/80 px-3 py-3">
          <div className="flex items-center justify-between px-2 text-xs">
            <span className="text-zinc-400">Due today</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono font-bold text-emerald-400">
              {totalDue}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSection('mistakes');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              section === 'mistakes'
                ? 'border-emerald-500/60 bg-zinc-900 text-emerald-300'
                : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700'
            }`}
          >
            <span className="flex items-center gap-2">
              <Crosshair className="h-3.5 w-3.5 text-rose-400" />
              My Mistakes (Stockfish)
            </span>
            <span className="rounded-full bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] text-rose-300">
              {dueMistakes}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('puzzles');
              setMobileMenuOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              section === 'puzzles'
                ? 'border-emerald-500/60 bg-zinc-900 text-emerald-300'
                : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700'
            }`}
          >
            <span className="flex items-center gap-2">
              <Puzzle className="h-3.5 w-3.5 text-amber-400" />
              Puzzles
            </span>
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] text-amber-300">
              {duePuzzles}
            </span>
          </button>
        </div>

        {/* Openings List */}
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          <div className="flex items-center justify-between gap-1 px-1 py-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Openings
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setShowCatalog(true);
                  setMobileMenuOpen(false);
                }}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-700/80 bg-zinc-800/80 px-1.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700"
                title="Browse Opening Library"
              >
                <BookMarked className="h-3 w-3 text-emerald-400" />
                Library
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImport(true);
                  setMobileMenuOpen(false);
                }}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-emerald-500/15 px-1.5 py-1 text-[11px] font-semibold text-emerald-400 hover:bg-emerald-500/25"
              >
                <Plus className="h-3 w-3" />
                Import PGN
              </button>
            </div>
          </div>

          {seeded && repertoires.length === 0 && (
            <div className="rounded-xl border border-dashed border-zinc-800 px-3 py-4 text-center text-xs text-zinc-500">
              No openings in your repertoire yet.
            </div>
          )}

          {repertoires.map((rep) => {
            const stats = statsByRepertoire.get(rep.id);
            const pct =
              stats && stats.totalCards > 0
                ? Math.round(((stats.totalCards - stats.dueCards) / stats.totalCards) * 100)
                : 0;
            const active = section === 'openings' && rep.id === selectedId;

            return (
              <div
                key={rep.id}
                onClick={() => {
                  setSection('openings');
                  setSelectedId(rep.id);
                  setMobileMenuOpen(false);
                }}
                className={`group cursor-pointer rounded-xl border p-3 transition ${
                  active
                    ? 'border-emerald-500/60 bg-zinc-900 shadow-sm'
                    : 'border-zinc-800/80 bg-zinc-900/30 hover:border-zinc-700 hover:bg-zinc-900/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full border ${
                          rep.color === 'w'
                            ? 'border-zinc-400 bg-zinc-100'
                            : 'border-zinc-600 bg-zinc-950'
                        }`}
                      />
                      <span className="truncate text-sm font-semibold text-zinc-100">
                        {rep.title}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (rep.id === selectedId) {
                        const fallback = repertoires.find((r) => r.id !== rep.id);
                        setSelectedId(fallback?.id ?? null);
                      }
                      void deleteRepertoire(rep.id);
                    }}
                    className="rounded p-1 text-zinc-600 opacity-0 hover:bg-zinc-800 hover:text-rose-400 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100"
                    title="Delete opening"
                    aria-label="Delete opening"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {stats && (
                  <div className="mt-2.5">
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">
                        {stats.totalCards - stats.dueCards}/{stats.totalCards} up to date
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          stats.dueCards > 0 ? 'text-emerald-400' : 'text-zinc-500'
                        }`}
                      >
                        {stats.dueCards} due
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Local Backup Footer */}
        <div className="flex items-center gap-2 border-t border-zinc-800/80 p-3">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5" />
            Backup
          </button>
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Restore
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleRestoreBackup(e)}
            className="hidden"
          />
        </div>
      </aside>

      {/* Main Stage */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-5 lg:p-8">
        {showWelcome && (
          <div className="mx-auto mb-4 flex max-w-6xl flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-zinc-900/80 px-3.5 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-zinc-300">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                <strong className="text-zinc-100">Welcome!</strong> Everything runs locally — learn
                lines below, drill with FSRS, or scan games with Stockfish.
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  dismissWelcome();
                  setShowCatalog(true);
                }}
                className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-300"
              >
                50 Openings
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissWelcome();
                  setSection('openings');
                  setMode('drill');
                }}
                className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-300"
              >
                Try Drill
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissWelcome();
                  setSection('mistakes');
                }}
                className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-rose-500/60 hover:text-rose-300"
              >
                Scan Games
              </button>
              <button
                type="button"
                onClick={dismissWelcome}
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                aria-label="Dismiss welcome"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {banner && (
          <div className="mb-5 flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-950/25 px-4 py-2.5 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-emerald-400" />
              <span>{banner}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-emerald-400 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {section === 'mistakes' ? (
          <div className="mx-auto max-w-6xl">
            <MistakesView
              mistakeCards={mistakeCards}
              repertoires={repertoires}
              allNodes={allNodes}
            />
          </div>
        ) : section === 'puzzles' ? (
          <div className="mx-auto max-w-6xl">
            <PuzzlesView />
          </div>
        ) : selectedRepertoire ? (
          <div className="mx-auto max-w-6xl space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4 sm:flex-nowrap">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-bold text-zinc-100">
                  {selectedRepertoire.title}
                </h2>
                {selectedRepertoire.description && (
                  <p
                    className="mt-0.5 truncate text-xs text-zinc-400"
                    title={selectedRepertoire.description}
                  >
                    {selectedRepertoire.description}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
                <button
                  type="button"
                  onClick={() => setMode('drill')}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    mode === 'drill'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <Swords className="h-3.5 w-3.5" />
                  Drill (FSRS)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('lesson')}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    mode === 'lesson'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Learn
                </button>
              </div>
            </header>

            {mode === 'drill' ? (
              <DrillView
                repertoire={selectedRepertoire}
                nodes={selectedNodes}
                cardsByKey={cardsByKey}
                onSwitchToLesson={() => setMode('lesson')}
              />
            ) : (
              <LessonView repertoire={selectedRepertoire} nodes={selectedNodes} />
            )}
          </div>
        ) : seeded && repertoires.length === 0 ? (
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <BookMarked className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-semibold text-zinc-100">Your repertoire is empty</h2>
            <p className="mt-1.5 text-sm text-zinc-400">
              Add popular openings from the curated library or import your own PGN to start
              drilling.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setShowCatalog(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <BookMarked className="h-4 w-4" />
                Browse Opening Library
              </button>
              <button
                type="button"
                onClick={() => setShowImport(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4" />
                Import PGN
              </button>
            </div>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-zinc-500">
            Loading openings...
          </div>
        )}
      </main>

      {showImport && (
        <ImportPgnModal onClose={() => setShowImport(false)} onImported={handleImported} />
      )}

      {showCatalog && (
        <OpeningCatalogModal
          inRepertoireIds={inRepertoireIds}
          onClose={() => setShowCatalog(false)}
          onAdded={handleCatalogAdded}
          onBulkAdded={handleCatalogBulkAdded}
          onSynced={handleCatalogSynced}
          onRemoved={handleCatalogRemoved}
          onOpenOpening={handleOpenFromCatalog}
        />
      )}

      {showShortcuts && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setShowShortcuts(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard Shortcuts"
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-zinc-100">Keyboard Shortcuts</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Close shortcuts"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              {[
                ['Global', [
                  ['?', 'Toggle shortcuts help'],
                  ['M', 'Mute / unmute sounds'],
                  ['Esc', 'Close modal / cancel edit'],
                ]],
                ['Drill & Mistakes', [
                  ['H', 'Show hint arrow'],
                  ['Space / Enter', 'Continue to next card'],
                  ['2 / 3 / 4', 'Rate Hard / Good / Easy'],
                ]],
                ['Learn Mode', [
                  ['← / →', 'Previous / next move'],
                  ['Home', 'Jump to start position'],
                  ['E', 'Edit current move note'],
                ]],
              ].map(([group, rows]) => (
                <div key={group as string}>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {group as string}
                  </div>
                  <div className="space-y-1">
                    {(rows as [string, string][]).map(([key, label]) => (
                      <div key={key} className="flex items-center justify-between py-0.5">
                        <span className="text-zinc-300">{label}</span>
                        <kbd className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
                          {key}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
