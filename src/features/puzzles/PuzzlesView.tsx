import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Chess } from 'chess.js';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Eye,
  Lightbulb,
  Loader2,
  Puzzle,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChessBoard } from '../../components/ChessBoard';
import { StockfishWorkerEngine } from '../../core/engine/stockfishWorker';
import { makePuzzleCardKey } from '../../core/puzzles/puzzlePack';
import {
  checkAlternateMoveWithEngine,
  evaluatePuzzleMove,
  type EngineAlternateResult,
} from '../../core/puzzles/puzzleSession';
import { isCardDue } from '../../core/scheduler/fsrs';
import { playSound } from '../../core/sound';
import type {
  Arrow,
  CardRecord,
  PuzzleRecord,
  PuzzleStatus,
  ReviewRating,
} from '../../core/validation/schemas';
import {
  db,
  deletePuzzlePack,
  importPuzzlePackJson,
  recordPuzzleOutcome,
} from '../../data/local/db';

type PuzzleViewMode = 'book' | 'due';
type StatusFilter = 'all' | PuzzleStatus;

interface CheckingAlternateState {
  playedUci: string;
  playedSan: string;
  beforeFen: string;
  afterFen: string;
  lastMove: [string, string];
  plyIndex: number;
}

interface ValidAlternateState {
  playedUci: string;
  playedSan: string;
  afterFen: string;
  lastMove: [string, string];
  plyIndex: number;
  result: EngineAlternateResult;
}

interface PostSolveState {
  puzzle: PuzzleRecord;
  failed: boolean;
  durationMs: number;
  selectedRating: ReviewRating;
  committed: boolean;
  alternateResult?: { playedSan: string; fen: string; lastMove: [string, string] };
}

function applyUciMove(
  fen: string,
  uci: string,
): { fen: string; lastMove: [string, string] } | null {
  const normalized = uci.trim().toLowerCase();
  const from = normalized.slice(0, 2);
  const to = normalized.slice(2, 4);
  const promotion = normalized.slice(4, 5) || undefined;
  try {
    const chess = new Chess(fen);
    const mv = chess.move({ from, to, promotion });
    if (!mv) return null;
    return { fen: chess.fen(), lastMove: [mv.from, mv.to] };
  } catch {
    return null;
  }
}

function buildSolutionPositions(
  startFen: string,
  solutionUcis: string[],
): Array<{ fen: string; lastMove?: [string, string] }> {
  const positions: Array<{ fen: string; lastMove?: [string, string] }> = [{ fen: startFen }];
  let currentFen = startFen;
  for (const uci of solutionUcis) {
    const next = applyUciMove(currentFen, uci);
    if (!next) break;
    positions.push({ fen: next.fen, lastMove: next.lastMove });
    currentFen = next.fen;
  }
  return positions;
}

function buildMoveLabels(startFen: string, solutionSans: string[]): string[] {
  let moveNumber = 1;
  let turn: 'w' | 'b' = 'w';
  try {
    const chess = new Chess(startFen);
    moveNumber = chess.moveNumber();
    turn = chess.turn();
  } catch {
    // Fallback to default move 1 White.
  }

  return solutionSans.map((san, idx) => {
    const isWhite = turn === 'w';
    const label = isWhite
      ? `${moveNumber}. ${san}`
      : idx === 0
        ? `${moveNumber}... ${san}`
        : san;
    if (!isWhite) moveNumber += 1;
    turn = isWhite ? 'b' : 'w';
    return label;
  });
}

export function PuzzlesView() {
  const rawPacks = useLiveQuery(() => db.puzzlePacks.toArray(), [], []);
  const packs = useMemo(
    () =>
      [...rawPacks].sort((a, b) => {
        if (a.source !== b.source) return a.source === 'bundled' ? -1 : 1;
        if (a.id === 'starter-tactics' && b.id !== 'starter-tactics') return -1;
        if (b.id === 'starter-tactics' && a.id !== 'starter-tactics') return 1;
        return a.createdAt.localeCompare(b.createdAt);
      }),
    [rawPacks],
  );
  const allPuzzles = useLiveQuery(() => db.puzzles.toArray(), [], []);
  const puzzleCards = useLiveQuery(
    () => db.cards.where('cardKind').equals('puzzle').toArray(),
    [],
    [],
  );

  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<PuzzleViewMode>('book');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [banner, setBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [activePuzzleId, setActivePuzzleId] = useState<string | null>(null);
  const [plyIndex, setPlyIndex] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const [wrongMoveSan, setWrongMoveSan] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [checkingAlternate, setCheckingAlternate] = useState<CheckingAlternateState | null>(null);
  const [validAlternate, setValidAlternate] = useState<ValidAlternateState | null>(null);
  const [postSolve, setPostSolve] = useState<PostSolveState | null>(null);
  const [inspectPly, setInspectPly] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<StockfishWorkerEngine | null>(null);
  const pendingPackIdRef = useRef<string | null>(null);
  const attemptGenRef = useRef(0);
  const puzzleStartedAtRef = useRef<number>(Date.now());
  const failureRecordedRef = useRef(false);
  const postSolveRef = useRef<PostSolveState | null>(null);
  postSolveRef.current = postSolve;

  useEffect(() => {
    return () => {
      attemptGenRef.current += 1;
      engineRef.current?.terminate();
      engineRef.current = null;
      const pending = postSolveRef.current;
      if (pending && !pending.committed && !pending.failed) {
        void recordPuzzleOutcome(pending.puzzle, {
          solvedCleanly: true,
          rating: pending.selectedRating,
          durationMs: pending.durationMs,
        });
      }
    };
  }, []);

  useEffect(() => {
    if (pendingPackIdRef.current) {
      if (packs.some((p) => p.id === pendingPackIdRef.current)) {
        pendingPackIdRef.current = null;
      } else {
        return;
      }
    }
    if (packs.length === 0) {
      if (selectedPackId !== null) setSelectedPackId(null);
      return;
    }
    if (!selectedPackId || !packs.some((p) => p.id === selectedPackId)) {
      setSelectedPackId(packs[0].id);
    }
  }, [packs, selectedPackId]);

  const selectedPack = packs.find((p) => p.id === selectedPackId) ?? null;

  const cardsByKey = useMemo(() => {
    const map = new Map<string, CardRecord>();
    for (const c of puzzleCards) map.set(c.cardKey, c);
    return map;
  }, [puzzleCards]);

  const packPuzzles = useMemo(() => {
    if (!selectedPackId) return [];
    return allPuzzles
      .filter((p) => p.packId === selectedPackId)
      .sort((a, b) => a.number - b.number);
  }, [allPuzzles, selectedPackId]);

  const chapters = useMemo(() => {
    const list = new Set<string>(selectedPack?.chapters ?? []);
    for (const p of packPuzzles) list.add(p.chapter);
    return Array.from(list);
  }, [selectedPack, packPuzzles]);

  const chapterScopedPuzzles = useMemo(() => {
    if (chapterFilter === 'all') return packPuzzles;
    return packPuzzles.filter((p) => p.chapter === chapterFilter);
  }, [packPuzzles, chapterFilter]);

  const dueCountInPack = useMemo(() => {
    const now = new Date();
    let count = 0;
    for (const p of chapterScopedPuzzles) {
      const card = cardsByKey.get(makePuzzleCardKey(p));
      if (card && isCardDue(card, now)) count += 1;
    }
    return count;
  }, [chapterScopedPuzzles, cardsByKey]);

  const solvedCountInScope = useMemo(
    () => chapterScopedPuzzles.filter((p) => p.status === 'solved').length,
    [chapterScopedPuzzles],
  );

  const filteredPuzzles = useMemo(() => {
    const now = new Date();
    const statusFiltered =
      statusFilter === 'all'
        ? chapterScopedPuzzles
        : chapterScopedPuzzles.filter((p) => p.status === statusFilter);

    if (viewMode === 'book') return statusFiltered;

    return statusFiltered
      .filter((p) => {
        const card = cardsByKey.get(makePuzzleCardKey(p));
        return Boolean(card && isCardDue(card, now));
      })
      .sort((a, b) => {
        const dueA = cardsByKey.get(makePuzzleCardKey(a))?.due ?? '';
        const dueB = cardsByKey.get(makePuzzleCardKey(b))?.due ?? '';
        const byDue = dueA.localeCompare(dueB);
        return byDue !== 0 ? byDue : a.number - b.number;
      });
  }, [chapterScopedPuzzles, statusFilter, viewMode, cardsByKey]);

  const flushPendingCleanSolve = useCallback(async () => {
    const pending = postSolveRef.current;
    if (!pending || pending.committed || pending.failed) return;
    postSolveRef.current = { ...pending, committed: true };
    await recordPuzzleOutcome(pending.puzzle, {
      solvedCleanly: true,
      rating: pending.selectedRating,
      durationMs: pending.durationMs,
    });
  }, []);

  const resetAttemptState = useCallback(() => {
    attemptGenRef.current += 1;
    setPlyIndex(0);
    setFailedAttempt(false);
    setHintShown(false);
    setWrongMoveSan(null);
    setCheckingAlternate(null);
    setValidAlternate(null);
    setPostSolve(null);
    setInspectPly(0);
    failureRecordedRef.current = false;
    puzzleStartedAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    if (postSolve && activePuzzleId === postSolve.puzzle.id) return;
    if (filteredPuzzles.length === 0) {
      if (activePuzzleId !== null) setActivePuzzleId(null);
      return;
    }
    if (!activePuzzleId || !filteredPuzzles.some((p) => p.id === activePuzzleId)) {
      resetAttemptState();
      setActivePuzzleId(filteredPuzzles[0].id);
    }
  }, [filteredPuzzles, activePuzzleId, postSolve, resetAttemptState]);

  const activePuzzle = useMemo(() => {
    if (postSolve) return postSolve.puzzle;
    if (!activePuzzleId) return null;
    return packPuzzles.find((p) => p.id === activePuzzleId) ?? null;
  }, [postSolve, activePuzzleId, packPuzzles]);

  const solutionPositions = useMemo(() => {
    if (!activePuzzle) return [];
    return buildSolutionPositions(activePuzzle.fen, activePuzzle.solutionUcis);
  }, [activePuzzle]);

  const moveLabels = useMemo(() => {
    if (!activePuzzle) return [];
    return buildMoveLabels(activePuzzle.fen, activePuzzle.solutionSans);
  }, [activePuzzle]);

  const recordFailureOnce = useCallback((puzzle: PuzzleRecord) => {
    if (failureRecordedRef.current) return;
    failureRecordedRef.current = true;
    const durationMs = Date.now() - puzzleStartedAtRef.current;
    void recordPuzzleOutcome(puzzle, {
      solvedCleanly: false,
      rating: 1,
      durationMs,
    });
  }, []);

  const enterPostSolve = useCallback(
    (
      puzzle: PuzzleRecord,
      opts: {
        failed: boolean;
        committed: boolean;
        inspectAtPly: number;
        alternateResult?: PostSolveState['alternateResult'];
      },
    ) => {
      const durationMs = Date.now() - puzzleStartedAtRef.current;
      setCheckingAlternate(null);
      setValidAlternate(null);
      setHintShown(false);
      setWrongMoveSan(null);
      setInspectPly(opts.inspectAtPly);
      setPostSolve({
        puzzle,
        failed: opts.failed,
        durationMs,
        selectedRating: opts.failed ? 1 : 3,
        committed: opts.committed,
        alternateResult: opts.alternateResult,
      });
    },
    [],
  );

  // Opponent auto-reply (~250ms) on odd plies
  const isOpponentAutoReply = Boolean(
    activePuzzle &&
      !postSolve &&
      !checkingAlternate &&
      !validAlternate &&
      plyIndex % 2 === 1 &&
      plyIndex < activePuzzle.solutionUcis.length,
  );

  useEffect(() => {
    if (!isOpponentAutoReply || !activePuzzle) return;
    const puzzle = activePuzzle;
    const gen = attemptGenRef.current;
    const timer = window.setTimeout(() => {
      if (attemptGenRef.current !== gen) return;
      const nextPly = plyIndex + 1;
      if (nextPly >= puzzle.solutionUcis.length) {
        playSound('correct');
        enterPostSolve(puzzle, {
          failed: failedAttempt,
          committed: failureRecordedRef.current,
          inspectAtPly: puzzle.solutionUcis.length,
        });
      } else {
        setPlyIndex(nextPly);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    isOpponentAutoReply,
    activePuzzle,
    plyIndex,
    failedAttempt,
    enterPostSolve,
  ]);

  const handleBoardMove = async (uci: string, san: string) => {
    if (
      !activePuzzle ||
      postSolve ||
      checkingAlternate ||
      validAlternate ||
      isOpponentAutoReply
    ) {
      return;
    }

    const currentPos = solutionPositions[plyIndex];
    if (!currentPos) return;

    const outcome = evaluatePuzzleMove(activePuzzle, plyIndex, uci);
    if (outcome === 'solved' || outcome === 'book-alternate-solved') {
      playSound('correct');
      const altPos =
        outcome === 'book-alternate-solved' ? applyUciMove(currentPos.fen, uci) : null;
      enterPostSolve(activePuzzle, {
        failed: failedAttempt,
        committed: failureRecordedRef.current,
        inspectAtPly: outcome === 'solved' ? activePuzzle.solutionUcis.length : plyIndex,
        alternateResult: altPos
          ? { playedSan: san, fen: altPos.fen, lastMove: altPos.lastMove }
          : undefined,
      });
      return;
    }

    if (outcome === 'advance') {
      playSound('correct');
      setHintShown(false);
      setWrongMoveSan(null);
      setPlyIndex(plyIndex + 1);
      return;
    }

    // Non-book move: lazily instantiate StockfishWorkerEngine to check alternate
    const nextPos = applyUciMove(currentPos.fen, uci);
    if (!nextPos) {
      setResetNonce((n) => n + 1);
      return;
    }

    const gen = attemptGenRef.current;
    setWrongMoveSan(null);
    setCheckingAlternate({
      playedUci: uci,
      playedSan: san,
      beforeFen: currentPos.fen,
      afterFen: nextPos.fen,
      lastMove: nextPos.lastMove,
      plyIndex,
    });

    try {
      if (!engineRef.current) {
        engineRef.current = new StockfishWorkerEngine();
      }
      const bookUci = activePuzzle.solutionUcis[plyIndex];
      const result = await checkAlternateMoveWithEngine(
        engineRef.current,
        currentPos.fen,
        bookUci,
        uci,
      );
      if (attemptGenRef.current !== gen) return;

      setCheckingAlternate(null);
      if (result.accepted) {
        playSound('correct');
        setValidAlternate({
          playedUci: uci,
          playedSan: san,
          afterFen: nextPos.fen,
          lastMove: nextPos.lastMove,
          plyIndex,
          result,
        });
      } else {
        playSound('wrong');
        setFailedAttempt(true);
        setWrongMoveSan(san);
        setResetNonce((n) => n + 1);
        recordFailureOnce(activePuzzle);
      }
    } catch {
      if (attemptGenRef.current !== gen) return;
      setCheckingAlternate(null);
      playSound('wrong');
      setFailedAttempt(true);
      setWrongMoveSan(san);
      setResetNonce((n) => n + 1);
      recordFailureOnce(activePuzzle);
    }
  };

  const handleCountAlternateAsSolved = () => {
    if (!activePuzzle || !validAlternate) return;
    enterPostSolve(activePuzzle, {
      failed: failedAttempt,
      committed: failureRecordedRef.current,
      inspectAtPly: validAlternate.plyIndex,
      alternateResult: {
        playedSan: validAlternate.playedSan,
        fen: validAlternate.afterFen,
        lastMove: validAlternate.lastMove,
      },
    });
  };

  const handleHint = () => {
    if (!activePuzzle || postSolve || checkingAlternate || validAlternate || isOpponentAutoReply) {
      return;
    }
    setFailedAttempt(true);
    setHintShown(true);
    setWrongMoveSan(null);
    recordFailureOnce(activePuzzle);
  };

  const handleShowSolution = () => {
    if (!activePuzzle || postSolve || checkingAlternate || validAlternate) return;
    setFailedAttempt(true);
    recordFailureOnce(activePuzzle);
    enterPostSolve(activePuzzle, {
      failed: true,
      committed: true,
      inspectAtPly: activePuzzle.solutionUcis.length,
    });
  };

  const handleNextPuzzle = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await flushPendingCleanSolve();
      const currentId = activePuzzle?.id ?? activePuzzleId;
      const idx = filteredPuzzles.findIndex((p) => p.id === currentId);
      const next =
        idx >= 0 && idx + 1 < filteredPuzzles.length
          ? filteredPuzzles[idx + 1]
          : filteredPuzzles.find((p) => p.id !== currentId) ?? filteredPuzzles[0] ?? null;

      resetAttemptState();
      setActivePuzzleId(next?.id ?? null);
    } finally {
      setSubmitting(false);
    }
  }, [submitting, flushPendingCleanSolve, activePuzzle, activePuzzleId, filteredPuzzles, resetAttemptState]);

  // Enter advances on post-solve panel
  useEffect(() => {
    if (!postSolve) return;
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleNextPuzzle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [postSolve, handleNextPuzzle]);

  const handleImportPack = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await flushPendingCleanSolve();
      const text = await file.text();
      const result = await importPuzzlePackJson(text, 'imported');
      pendingPackIdRef.current = result.pack.id;
      setSelectedPackId(result.pack.id);
      setChapterFilter('all');
      setStatusFilter('all');
      resetAttemptState();
      setActivePuzzleId(null);
      setBanner({
        kind: 'info',
        text: `Imported "${result.pack.title}" (${result.puzzleCount} puzzles).`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? `Import failed: ${err.message}` : 'Import failed.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleDeletePack = async () => {
    if (!selectedPack) return;
    const title = selectedPack.title;
    const id = selectedPack.id;
    pendingPackIdRef.current = null;
    await flushPendingCleanSolve();
    resetAttemptState();
    setActivePuzzleId(null);
    await deletePuzzlePack(id);
    setChapterFilter('all');
    setStatusFilter('all');
    setBanner({ kind: 'info', text: `Deleted pack "${title}".` });
  };

  const handleSelectMode = async (nextMode: PuzzleViewMode) => {
    if (nextMode === viewMode) return;
    await flushPendingCleanSolve();
    resetAttemptState();
    setActivePuzzleId(null);
    setViewMode(nextMode);
  };

  const handleSelectChapter = async (nextChapter: string) => {
    await flushPendingCleanSolve();
    resetAttemptState();
    setActivePuzzleId(null);
    setChapterFilter(nextChapter);
  };

  const handleSelectStatus = async (nextStatus: StatusFilter) => {
    await flushPendingCleanSolve();
    resetAttemptState();
    setActivePuzzleId(null);
    setStatusFilter(nextStatus);
  };

  const handleSelectPack = async (packId: string) => {
    pendingPackIdRef.current = null;
    await flushPendingCleanSolve();
    resetAttemptState();
    setActivePuzzleId(null);
    setChapterFilter('all');
    setStatusFilter('all');
    setSelectedPackId(packId);
  };

  const boardView = useMemo(() => {
    if (!activePuzzle) {
      return { fen: '', lastMove: undefined as [string, string] | undefined, arrows: [] as Arrow[], interactive: false };
    }

    if (checkingAlternate) {
      return {
        fen: checkingAlternate.afterFen,
        lastMove: checkingAlternate.lastMove,
        arrows: [] as Arrow[],
        interactive: false,
      };
    }

    if (validAlternate) {
      return {
        fen: validAlternate.afterFen,
        lastMove: validAlternate.lastMove,
        arrows: [] as Arrow[],
        interactive: false,
      };
    }

    if (postSolve) {
      if (postSolve.alternateResult && inspectPly === -1) {
        return {
          fen: postSolve.alternateResult.fen,
          lastMove: postSolve.alternateResult.lastMove,
          arrows: [] as Arrow[],
          interactive: false,
        };
      }
      const pos = solutionPositions[inspectPly] ?? solutionPositions[solutionPositions.length - 1];
      return {
        fen: pos?.fen ?? activePuzzle.fen,
        lastMove: pos?.lastMove,
        arrows: [] as Arrow[],
        interactive: false,
      };
    }

    const pos = solutionPositions[plyIndex] ?? solutionPositions[0];
    const expectedUci = activePuzzle.solutionUcis[plyIndex];
    const hintArrows: Arrow[] =
      hintShown && expectedUci
        ? [{ from: expectedUci.slice(0, 2), to: expectedUci.slice(2, 4), color: 'green' }]
        : [];

    return {
      fen: pos?.fen ?? activePuzzle.fen,
      lastMove: pos?.lastMove,
      arrows: hintArrows,
      interactive: !isOpponentAutoReply,
    };
  }, [
    activePuzzle,
    checkingAlternate,
    validAlternate,
    postSolve,
    inspectPly,
    solutionPositions,
    plyIndex,
    hintShown,
    isOpponentAutoReply,
  ]);

  const progressPct =
    chapterScopedPuzzles.length > 0
      ? Math.round((solvedCountInScope / chapterScopedPuzzles.length) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Header & Pack Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Puzzle className="h-5 w-5 text-amber-400" />
            <h2 className="text-xl font-bold text-zinc-100">Puzzles</h2>
          </div>

          {packs.length > 0 && (
            <select
              aria-label="Puzzle pack"
              value={selectedPackId ?? ''}
              onChange={(e) => void handleSelectPack(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 focus:border-emerald-500 focus:outline-none"
            >
              {packs.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.title} ({pack.puzzleCount})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-400" />
            Import JSON Pack
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleImportPack(e)}
            className="hidden"
          />

          {selectedPack && (
            <button
              type="button"
              onClick={() => void handleDeletePack()}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:border-rose-500/50 hover:text-rose-300"
              title="Delete Pack"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Pack
            </button>
          )}
        </div>

        {/* Mode Toggle */}
        <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => void handleSelectMode('book')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'book'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Book Order
          </button>
          <button
            type="button"
            onClick={() => void handleSelectMode('due')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'due'
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Due Reviews (FSRS)
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                viewMode === 'due'
                  ? 'bg-zinc-950/20 text-zinc-950'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {dueCountInPack}
            </span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            banner.kind === 'error'
              ? 'border-rose-500/40 bg-rose-950/25 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-950/25 text-emerald-200'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter & Progress Bar */}
      {selectedPack && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Chapter filter"
              value={chapterFilter}
              onChange={(e) => void handleSelectChapter(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">All Chapters</option>
              {chapters.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
              {(
                [
                  ['all', 'All'],
                  ['unsolved', 'Unsolved'],
                  ['failed', 'Failed'],
                  ['solved', 'Solved'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => void handleSelectStatus(value)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === value
                      ? 'bg-zinc-800 text-emerald-400'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-w-[180px] items-center gap-3">
            <div className="flex-1">
              <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
                <span>Progress</span>
                <span className="font-mono text-zinc-200">
                  {solvedCountInScope}/{chapterScopedPuzzles.length} ({progressPct}%)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      {!selectedPack ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-8 text-center">
          <Puzzle className="mx-auto mb-3 h-8 w-8 text-amber-400" />
          <h3 className="text-base font-semibold text-zinc-100">No puzzle packs loaded</h3>
          <p className="mt-1 text-xs text-zinc-400">
            Import a JSON puzzle pack to start solving tactics and scheduling reviews with FSRS.
          </p>
        </div>
      ) : !activePuzzle ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-emerald-500/30 bg-zinc-900 p-8 text-center">
          <Sparkles className="mx-auto mb-3 h-7 w-7 text-emerald-400" />
          <h3 className="text-lg font-bold text-zinc-100">
            {viewMode === 'due' ? 'No due puzzle reviews' : 'No matching puzzles'}
          </h3>
          <p className="mt-1.5 text-xs text-zinc-400">
            {viewMode === 'due'
              ? 'Solve puzzles in Book Order first or wait for scheduled FSRS reviews.'
              : 'Adjust the chapter or status filter to view more puzzles.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(320px,600px)_1fr]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-full max-w-[600px] rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-zinc-300">
                  #{activePuzzle.number} · {activePuzzle.chapter} · {activePuzzle.prompt}
                </div>
                {activePuzzle.pageRef && (
                  <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    {activePuzzle.pageRef}
                  </span>
                )}
              </div>
            </div>

            <ChessBoard
              fen={boardView.fen}
              orientation={activePuzzle.sideToMove}
              interactive={boardView.interactive}
              lastMove={boardView.lastMove}
              arrows={boardView.arrows}
              resetNonce={resetNonce}
              onMove={(uci, san) => void handleBoardMove(uci, san)}
            />

            {!postSolve && (
              <div className="flex w-full max-w-[600px] items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2">
                <span className="text-xs text-zinc-400">
                  {activePuzzle.sideToMove === 'w' ? 'White to move' : 'Black to move'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleHint}
                    disabled={
                      Boolean(checkingAlternate) ||
                      Boolean(validAlternate) ||
                      isOpponentAutoReply
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    Hint
                  </button>
                  <button
                    type="button"
                    onClick={handleShowSolution}
                    disabled={Boolean(checkingAlternate) || Boolean(validAlternate)}
                    className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Show Solution
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Panel */}
          <div className="space-y-4">
            {checkingAlternate && (
              <div className="flex items-center gap-2.5 rounded-xl border border-sky-500/40 bg-sky-950/25 p-4 text-xs font-medium text-sky-200">
                <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                <span>Checking alternate with Stockfish...</span>
              </div>
            )}

            {validAlternate && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-emerald-300">
                      Valid alternate: {validAlternate.playedSan}
                    </div>
                    <p className="mt-1 text-xs text-zinc-300">
                      {validAlternate.result.reason === 'forced-mate'
                        ? 'Stockfish found a forced mate with this move.'
                        : 'Stockfish confirms this move is within 50 cp of the book solution.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCountAlternateAsSolved}
                    className="shrink-0 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    Count as Solved
                  </button>
                </div>
              </div>
            )}

            {wrongMoveSan && !postSolve && !checkingAlternate && !validAlternate && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-4 text-xs text-rose-200">
                <span className="font-semibold">{wrongMoveSan}</span> is not the best move (rated
                Again in FSRS). Try again or use Hint / Show Solution.
              </div>
            )}

            {postSolve ? (
              <div
                className={`rounded-xl border p-5 ${
                  postSolve.failed
                    ? 'border-amber-500/40 bg-amber-950/20'
                    : 'border-emerald-500/40 bg-emerald-950/20'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`h-5 w-5 ${
                        postSolve.failed ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    />
                    <span className="text-sm font-bold text-zinc-100">
                      {postSolve.failed ? 'Puzzle Complete (Rated Again)' : 'Solved!'}
                    </span>
                    {!postSolve.failed && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        {postSolve.selectedRating === 2
                          ? 'Rated Hard'
                          : postSolve.selectedRating === 4
                            ? 'Rated Easy'
                            : 'Rated Good'}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-400">
                    {(postSolve.durationMs / 1000).toFixed(1)}s
                  </span>
                </div>

                {postSolve.puzzle.explanation && (
                  <p className="mb-4 text-sm leading-relaxed text-zinc-200">
                    {postSolve.puzzle.explanation}
                  </p>
                )}

                <div className="mb-4">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Solution Moves
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInspectPly(0)}
                      className={`rounded-md border px-2 py-1 text-xs font-medium ${
                        inspectPly === 0
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Start
                    </button>
                    {moveLabels.map((label, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setInspectPly(idx + 1)}
                        className={`rounded-md border px-2 py-1 font-mono text-xs ${
                          inspectPly === idx + 1
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-600'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    {postSolve.alternateResult && (
                      <button
                        type="button"
                        onClick={() => setInspectPly(-1)}
                        className={`rounded-md border px-2 py-1 font-mono text-xs ${
                          inspectPly === -1
                            ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                            : 'border-zinc-700 bg-zinc-900 text-sky-300 hover:border-zinc-600'
                        }`}
                      >
                        Alt: {postSolve.alternateResult.playedSan}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3">
                  {!postSolve.failed ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-zinc-500">FSRS:</span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          setPostSolve((prev) =>
                            prev ? { ...prev, selectedRating: 2 } : prev,
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          postSolve.selectedRating === 2
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-700 bg-zinc-900 text-amber-300 hover:border-amber-500'
                        }`}
                      >
                        Hard
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          setPostSolve((prev) =>
                            prev ? { ...prev, selectedRating: 4 } : prev,
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          postSolve.selectedRating === 4
                            ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                            : 'border-zinc-700 bg-zinc-900 text-sky-300 hover:border-sky-500'
                        }`}
                      >
                        Easy
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-amber-300/80">
                      Scheduled for review via FSRS
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleNextPuzzle()}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    Next Puzzle
                    <ArrowRight className="h-3.5 w-3.5" />
                    <kbd className="ml-1 rounded bg-emerald-600/40 px-1 text-[10px]">Enter</kbd>
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                    {isOpponentAutoReply ? 'Opponent replying...' : 'Find the Best Move'}
                  </span>
                  <span className="font-mono text-xs text-zinc-500">
                    Move {Math.floor(plyIndex / 2) + 1} of{' '}
                    {Math.ceil(activePuzzle.solutionUcis.length / 2)}
                  </span>
                </div>
                <p className="text-sm text-zinc-300">{activePuzzle.prompt}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
