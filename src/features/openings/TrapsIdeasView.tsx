import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Eye,
  FastForward,
  Lightbulb,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import { ChessBoard } from '../../components/ChessBoard';
import { START_FEN, applyUciMove } from '../../core/chess/positionKey';
import type { Repertoire } from '../../core/validation/schemas';
import { getCatalogOpening, type OpeningTrap } from '../../data/catalog';
import { playSound } from '../../lib/sound';

export interface TrapFrame {
  fen: string;
  lastMove?: [string, string];
  san: string | null;
  ply: number;
}

export interface TrapSequence {
  setupFrames: TrapFrame[];
  answerFrame: TrapFrame | null;
}

/** Builds step-by-step FEN frames for a trap's setup moves and expected punishment move. */
export function buildTrapFrames(trap: OpeningTrap): TrapSequence {
  const setupFrames: TrapFrame[] = [{ fen: START_FEN, san: null, ply: 0 }];
  let currentFen = START_FEN;

  for (let i = 0; i < trap.setupUcis.length; i++) {
    const applied = applyUciMove(currentFen, trap.setupUcis[i]);
    if (!applied) break;
    currentFen = applied.fen;
    setupFrames.push({
      fen: applied.fen,
      lastMove: applied.lastMove,
      san: applied.san,
      ply: i + 1,
    });
  }

  const answerApplied = applyUciMove(currentFen, trap.expectedUci);
  const answerFrame: TrapFrame | null = answerApplied
    ? {
        fen: answerApplied.fen,
        lastMove: answerApplied.lastMove,
        san: answerApplied.san,
        ply: setupFrames.length,
      }
    : null;

  return { setupFrames, answerFrame };
}

type TrapStatus = 'prompt' | 'solved' | 'revealed';

interface TrapsIdeasViewProps {
  repertoire: Repertoire;
  onSwitchMode?: (mode: 'lesson' | 'drill') => void;
}

const SETUP_STEP_DELAY_MS = 280;

export function TrapsIdeasView({ repertoire, onSwitchMode }: TrapsIdeasViewProps) {
  const catalog = useMemo(() => {
    if (repertoire.source !== 'bundled') return undefined;
    return getCatalogOpening(repertoire.id);
  }, [repertoire.id, repertoire.source]);

  const [selectedTrapIdx, setSelectedTrapIdx] = useState(0);
  const [setupStep, setSetupStep] = useState(0);
  const [trapStatus, setTrapStatus] = useState<TrapStatus>('prompt');
  const [showHintArrows, setShowHintArrows] = useState(false);
  const [wrongMoveSan, setWrongMoveSan] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [solvedIndices, setSolvedIndices] = useState<Set<number>>(() => new Set());

  // Reset all interactive trap state when switching openings
  useEffect(() => {
    setSelectedTrapIdx(0);
    setSetupStep(0);
    setTrapStatus('prompt');
    setShowHintArrows(false);
    setWrongMoveSan(null);
    setResetNonce((n) => n + 1);
    setSolvedIndices(new Set());
  }, [repertoire.id]);

  const traps = catalog?.traps ?? [];
  const activeTrap = traps[selectedTrapIdx] ?? traps[0] ?? null;

  const sequence = useMemo(
    () => (activeTrap ? buildTrapFrames(activeTrap) : null),
    [activeTrap],
  );

  const maxSetupStep = sequence ? sequence.setupFrames.length - 1 : 0;
  const isAtPuzzlePly = setupStep >= maxSetupStep;

  // Auto-play setupUcis step by step up to puzzlePly
  useEffect(() => {
    if (!activeTrap || isAtPuzzlePly) return;
    const timer = window.setTimeout(() => {
      setSetupStep((s) => Math.min(s + 1, maxSetupStep));
    }, SETUP_STEP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeTrap, isAtPuzzlePly, setupStep, maxSetupStep]);

  const selectTrap = useCallback((idx: number) => {
    setSelectedTrapIdx(idx);
    setSetupStep(0);
    setTrapStatus('prompt');
    setShowHintArrows(false);
    setWrongMoveSan(null);
    setResetNonce((n) => n + 1);
  }, []);

  const handleReplay = useCallback(() => {
    setSetupStep(0);
    setTrapStatus('prompt');
    setShowHintArrows(false);
    setWrongMoveSan(null);
    setResetNonce((n) => n + 1);
  }, []);

  const handleBoardMove = useCallback(
    (uci: string, san: string) => {
      if (!activeTrap || !isAtPuzzlePly || trapStatus !== 'prompt') return;
      if (uci.toLowerCase() === activeTrap.expectedUci.toLowerCase()) {
        playSound('correct');
        setWrongMoveSan(null);
        setTrapStatus('solved');
        setSolvedIndices((prev) => {
          const next = new Set(prev);
          next.add(selectedTrapIdx);
          return next;
        });
      } else {
        playSound('wrong');
        setWrongMoveSan(san);
        setResetNonce((n) => n + 1);
      }
    },
    [activeTrap, isAtPuzzlePly, trapStatus, selectedTrapIdx],
  );

  if (!catalog) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-[#1E2633] bg-[#11161F] p-6 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <Sparkles className="h-5 w-5" />
        </div>
        <h3 className="font-display text-base font-semibold text-slate-100">
          Custom PGN — No Bundled Traps or Cheat Sheet
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          <strong className="text-slate-200">{repertoire.title}</strong> is a custom imported
          repertoire, so it isn&apos;t linked to one of the 50 bundled opening guides. You can still
          walk lines, annotate moves, and drill every position with FSRS.
        </p>
        {onSwitchMode && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onSwitchMode('lesson')}
              className="rounded-lg bg-teal-400 px-3.5 py-2 text-xs font-semibold text-[#0A0D12] hover:bg-teal-300"
            >
              Open Learn
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('drill')}
              className="rounded-lg border border-[#1E2633] bg-[#0D1118] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-600 hover:bg-[#151B26]"
            >
              Go to Practice
            </button>
          </div>
        )}
      </div>
    );
  }

  const displayFrame =
    trapStatus !== 'prompt' && sequence?.answerFrame
      ? sequence.answerFrame
      : sequence?.setupFrames[setupStep] ?? { fen: START_FEN, san: null, ply: 0 };

  const showArrows = showHintArrows || trapStatus !== 'prompt';
  const moveNumber = activeTrap ? Math.ceil(activeTrap.puzzlePly / 2) : 1;

  return (
    <div className="space-y-5">
      {/* Opening Idea & Vibe Banner */}
      <section className="rounded-xl border border-[#1E2633] bg-[#11161F] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-[#0D1118] px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-400">
              {catalog.eco}
            </span>
            {catalog.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[#1E2633] bg-[#0D1118] px-2 py-0.5 text-[11px] text-slate-300"
              >
                {tag}
              </span>
            ))}
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            {solvedIndices.size}/{traps.length} traps solved
          </span>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-slate-200">{catalog.summary}</p>
        <p className="mt-1.5 text-xs italic text-slate-400">{catalog.vibe}</p>
      </section>

      {/* Section 1: Interactive Watch & Punish Traps */}
      {activeTrap && sequence && (
        <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(340px,1fr)_340px] xl:grid-cols-[minmax(420px,560px)_1fr]">
          <div className="flex flex-col items-center gap-3">
            {/* Board Status Strip */}
            <div className="flex w-full max-w-[560px] items-center justify-between gap-2 rounded-lg border border-[#1E2633] bg-[#11161F] px-3.5 py-2">
              <div className="min-w-0 truncate text-xs font-semibold text-slate-200">
                {!isAtPuzzlePly ? (
                  <span className="text-amber-300">
                    Watching setup… ({setupStep}/{maxSetupStep})
                  </span>
                ) : trapStatus === 'solved' ? (
                  <span className="text-emerald-400">
                    Solved · {sequence.answerFrame?.san ?? activeTrap.expectedUci}
                  </span>
                ) : trapStatus === 'revealed' ? (
                  <span className="text-teal-300">
                    Solution · {sequence.answerFrame?.san ?? activeTrap.expectedUci}
                  </span>
                ) : (
                  <span className="text-teal-300">
                    Your Turn · Move {moveNumber}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {!isAtPuzzlePly && (
                  <button
                    type="button"
                    onClick={() => setSetupStep(maxSetupStep)}
                    className="flex items-center gap-1 rounded border border-[#1E2633] bg-[#0D1118] px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-slate-100"
                  >
                    <FastForward className="h-3 w-3" />
                    Skip
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReplay}
                  className="flex items-center gap-1 rounded border border-[#1E2633] bg-[#0D1118] px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-slate-100"
                  title="Replay setup moves"
                >
                  <RotateCcw className="h-3 w-3" />
                  Replay
                </button>
              </div>
            </div>

            {/* ChessBoard */}
            <div className="w-full max-w-[560px] overflow-hidden rounded-lg border border-[#1E2633]">
              <ChessBoard
                fen={displayFrame.fen}
                orientation={repertoire.color}
                interactive={isAtPuzzlePly && trapStatus === 'prompt'}
                lastMove={displayFrame.lastMove}
                arrows={showArrows ? activeTrap.arrows : []}
                resetNonce={resetNonce}
                onMove={handleBoardMove}
              />
            </div>

            {/* Action Bar */}
            <div className="flex w-full max-w-[560px] items-center justify-between gap-2 rounded-lg border border-[#1E2633] bg-[#11161F] px-3.5 py-2">
              <span className="text-xs text-slate-400">
                {activeTrap.kind === 'set' ? 'Trap You Set' : 'Trap to Avoid'} · {activeTrap.title}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHintArrows((v) => !v)}
                  disabled={!isAtPuzzlePly || trapStatus !== 'prompt'}
                  className="flex items-center gap-1 rounded-md border border-[#1E2633] bg-[#0D1118] px-2.5 py-1 text-xs font-medium text-amber-300 hover:border-amber-500/40 disabled:opacity-40"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  {showHintArrows ? 'Hide Hint' : 'Hint'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWrongMoveSan(null);
                    setTrapStatus('revealed');
                  }}
                  disabled={!isAtPuzzlePly || trapStatus !== 'prompt'}
                  className="flex items-center gap-1 rounded-md border border-[#1E2633] bg-[#0D1118] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Show Answer
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel: Trap Cards + Prompt / Explanation */}
          <div className="space-y-4">
            <div className="rounded-xl border border-[#1E2633] bg-[#11161F] p-3.5">
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Zap className="h-3.5 w-3.5 text-teal-400" />
                Watch &amp; Punish Traps
              </h3>
              <div className="space-y-2">
                {traps.map((trap, idx) => {
                  const isActive = idx === selectedTrapIdx;
                  const isSolved = solvedIndices.has(idx);
                  return (
                    <button
                      key={trap.title}
                      type="button"
                      onClick={() => selectTrap(idx)}
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                        isActive
                          ? 'border-teal-500/60 bg-teal-500/10'
                          : 'border-[#1E2633] bg-[#0D1118] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            trap.kind === 'set'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {trap.kind === 'set' ? (
                            <Zap className="h-2.5 w-2.5" />
                          ) : (
                            <ShieldAlert className="h-2.5 w-2.5" />
                          )}
                          {trap.kind === 'set' ? 'Trap You Set' : 'Trap to Avoid'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-400">
                            Move {Math.ceil(trap.puzzlePly / 2)}
                          </span>
                          {isSolved && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                        </div>
                      </div>
                      <div className="mt-1.5 text-xs font-semibold text-slate-100">
                        {trap.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Prompt / Feedback Card */}
            {trapStatus === 'prompt' ? (
              <div className="rounded-xl border border-[#1E2633] bg-[#11161F] p-4">
                <div className="text-xs font-semibold text-slate-100">
                  {!isAtPuzzlePly
                    ? 'Watch the moves play out on the board…'
                    : activeTrap.kind === 'set'
                      ? 'Spot the punishment!'
                      : 'Sidestep the trap!'}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {activeTrap.kind === 'set'
                    ? 'Wait for the setup to reach the critical moment, then play the move that springs or punishes the trap.'
                    : 'Wait for the setup to reach the critical moment, then find the accurate move that avoids falling into the trap.'}
                </p>
                {wrongMoveSan && (
                  <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-xs text-rose-200">
                    <span className="font-mono font-semibold">{wrongMoveSan}</span> isn&apos;t the
                    refutation here — try another move or tap <strong>Hint</strong>.
                  </div>
                )}
              </div>
            ) : (
              <div
                className={`rounded-xl border p-4 ${
                  trapStatus === 'solved'
                    ? 'border-emerald-500/40 bg-emerald-950/20'
                    : 'border-teal-500/40 bg-teal-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2
                      className={`h-4 w-4 ${
                        trapStatus === 'solved' ? 'text-emerald-400' : 'text-teal-400'
                      }`}
                    />
                    <span className="font-mono text-sm font-bold text-slate-100">
                      {sequence.answerFrame?.san ?? activeTrap.expectedUci}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        trapStatus === 'solved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-teal-500/20 text-teal-300'
                      }`}
                    >
                      {trapStatus === 'solved'
                        ? activeTrap.kind === 'set'
                          ? 'Trap Sprung!'
                          : 'Trap Avoided!'
                        : 'Answer Shown'}
                    </span>
                  </div>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-200">
                  {activeTrap.explanation}
                </p>
                {traps.length > 1 && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => selectTrap((selectedTrapIdx + 1) % traps.length)}
                      className="rounded-md bg-teal-400 px-3 py-1.5 text-xs font-semibold text-[#0A0D12] hover:bg-teal-300"
                    >
                      Next Trap
                    </button>
                    <button
                      type="button"
                      onClick={handleReplay}
                      className="rounded-md border border-[#1E2633] bg-[#0D1118] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600"
                    >
                      Replay
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Section 2: Scannable 3-column Cheat Sheet */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#1E2633] bg-[#11161F] p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-300">
            <Target className="h-4 w-4" />
            Your Goals
          </h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
            {catalog.cheatSheet.yourGoals.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[#1E2633] bg-[#11161F] p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            Watch Out For
          </h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
            {catalog.cheatSheet.watchOutFor.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-[#1E2633] bg-[#11161F] p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
            <Compass className="h-4 w-4" />
            Key Squares &amp; Plans
          </h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
            {catalog.cheatSheet.keySquaresOrPlans.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
