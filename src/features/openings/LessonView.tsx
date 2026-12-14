import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  GitBranch,
  CheckCircle2,
  XCircle,
  BookOpen,
  Pencil,
  Save,
  X,
} from 'lucide-react';
import type { Exercise, Repertoire, RepertoireNode } from '../../core/validation/schemas';
import { positionKeyToFen, START_FEN } from '../../core/chess/positionKey';
import { getPathToNode } from '../../core/chess/drillPlanner';
import { updateNodeContent } from '../../data/local/db';
import { playSound } from '../../core/sound';
import { ChessBoard } from '../../components/ChessBoard';

interface LessonViewProps {
  repertoire: Repertoire;
  nodes: RepertoireNode[];
}

export function LessonView({ repertoire, nodes }: LessonViewProps) {
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftComment, setDraftComment] = useState('');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftChoices, setDraftChoices] = useState('');
  const [draftAnswerIdx, setDraftAnswerIdx] = useState(0);
  const [draftExplanation, setDraftExplanation] = useState('');

  // Reset position when switching repertoires
  useEffect(() => {
    setCurrentNodeId(null);
    setSelectedChoice(null);
    setEditing(false);
  }, [repertoire.id]);

  const { nodesById, childrenByParent } = useMemo(() => {
    const byId = new Map<string, RepertoireNode>();
    const children = new Map<string | null, RepertoireNode[]>();
    for (const n of nodes) {
      byId.set(n.id, n);
      const list = children.get(n.parentId) ?? [];
      list.push(n);
      children.set(n.parentId, list);
    }
    for (const list of children.values()) {
      list.sort((a, b) => a.sort - b.sort);
    }
    return { nodesById: byId, childrenByParent: children };
  }, [nodes]);

  const currentNode = currentNodeId ? nodesById.get(currentNodeId) ?? null : null;
  const nextChildren = childrenByParent.get(currentNodeId) ?? [];
  const path = useMemo(
    () => (currentNodeId ? getPathToNode(nodesById, currentNodeId) : []),
    [nodesById, currentNodeId],
  );

  const fen = currentNode ? positionKeyToFen(currentNode.positionKey) : START_FEN;
  const lastMove: [string, string] | undefined = currentNode
    ? [currentNode.uci.slice(0, 2), currentNode.uci.slice(2, 4)]
    : undefined;

  const goTo = (id: string | null) => {
    setCurrentNodeId(id);
    setSelectedChoice(null);
    setEditing(false);
    if (id) playSound('move');
  };

  const openEditor = () => {
    if (!currentNode) return;
    setDraftComment(currentNode.comment ?? '');
    setDraftPrompt(currentNode.exercise?.prompt ?? '');
    setDraftChoices(currentNode.exercise?.choices.join('\n') ?? '');
    setDraftAnswerIdx(currentNode.exercise?.answerIndex ?? 0);
    setDraftExplanation(currentNode.exercise?.explanation ?? '');
    setEditing(true);
  };

  const saveEditor = async () => {
    if (!currentNode) return;
    const choices = draftChoices
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    let exercise: Exercise | undefined;
    if (draftPrompt.trim() && choices.length >= 2) {
      exercise = {
        prompt: draftPrompt.trim(),
        choices,
        answerIndex: Math.min(Math.max(0, draftAnswerIdx), choices.length - 1),
        explanation: draftExplanation.trim() || 'Review this position carefully.',
      };
    }
    await updateNodeContent(currentNode.id, { comment: draftComment, exercise });
    setEditing(false);
  };

  const handleNext = () => {
    if (nextChildren.length > 0) goTo(nextChildren[0].id);
  };

  const handlePrev = () => {
    if (currentNode) goTo(currentNode.parentId);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editing) {
        e.preventDefault();
        setEditing(false);
        return;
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
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (nextChildren.length > 0) goTo(nextChildren[0].id);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentNode) goTo(currentNode.parentId);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(null);
      } else if ((e.key === 'e' || e.key === 'E') && currentNode && !editing) {
        e.preventDefault();
        openEditor();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentNode, nextChildren, editing]);

  const handleBoardMove = (uci: string) => {
    const matched = nextChildren.find((c) => c.uci === uci);
    if (matched) goTo(matched.id);
  };

  const exercise = currentNode?.exercise;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(320px,600px)_1fr]">
      <div className="flex flex-col items-center gap-3">
        <ChessBoard
          fen={fen}
          orientation={repertoire.color}
          interactive={nextChildren.length > 0}
          lastMove={lastMove}
          arrows={currentNode?.arrows}
          highlights={currentNode?.highlights}
          onMove={handleBoardMove}
        />
        <div className="flex w-full max-w-[600px] items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2">
          <button
            type="button"
            onClick={() => goTo(null)}
            disabled={!currentNode}
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            title="Reset (Home)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Start
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrev}
              disabled={!currentNode}
              className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
              title="Previous move (Left Arrow)"
            >
              <ChevronLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={nextChildren.length === 0}
              className="flex items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              title="Next move (Right Arrow)"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {/* Move Breadcrumb */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
            Line Path
          </div>
          {path.length === 0 ? (
            <p className="text-sm text-zinc-400">
              Starting position. Press <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-200">→</kbd> or play the first move on the board.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {path.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => goTo(n.id)}
                  className={`rounded-md px-2 py-1 font-mono text-xs transition ${
                    n.id === currentNodeId
                      ? 'bg-emerald-500 font-bold text-zinc-950'
                      : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {n.ply % 2 === 1 ? `${Math.ceil(n.ply / 2)}. ` : ''}
                  {n.san}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Explanation Card */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          {currentNode ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-zinc-800 px-2.5 py-1 font-mono text-sm font-bold text-emerald-400">
                    {currentNode.ply % 2 === 1
                      ? `${Math.ceil(currentNode.ply / 2)}. ${currentNode.san}`
                      : `${Math.ceil(currentNode.ply / 2)}... ${currentNode.san}`}
                  </span>
                  <span className="text-xs text-zinc-400">
                    {currentNode.isUserMove ? 'Your repertoire move' : 'Opponent response'}
                  </span>
                </div>
                {!editing ? (
                  <button
                    type="button"
                    onClick={openEditor}
                    className="flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {editing ? (
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Move Explanation (&ldquo;why&rdquo;)
                    </label>
                    <textarea
                      rows={3}
                      value={draftComment}
                      onChange={(e) => setDraftComment(e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="border-t border-zinc-800 pt-3">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Optional Quick Check Question
                    </div>
                    <input
                      type="text"
                      value={draftPrompt}
                      onChange={(e) => setDraftPrompt(e.target.value)}
                      placeholder="Question prompt (leave blank to remove)"
                      className="mb-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <textarea
                      rows={3}
                      value={draftChoices}
                      onChange={(e) => setDraftChoices(e.target.value)}
                      placeholder="One answer choice per line (min 2)"
                      className="mb-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                    <div className="mb-2 flex items-center gap-2">
                      <label className="text-[11px] text-zinc-400">Correct choice # (0-based):</label>
                      <input
                        type="number"
                        min={0}
                        value={draftAnswerIdx}
                        onChange={(e) => setDraftAnswerIdx(Number(e.target.value))}
                        className="w-16 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                      />
                    </div>
                    <input
                      type="text"
                      value={draftExplanation}
                      onChange={(e) => setDraftExplanation(e.target.value)}
                      placeholder="Explanation shown after answering"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void saveEditor()}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save Changes
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-zinc-200">
                  {currentNode.comment ?? 'No note for this move yet. Click Edit to add one.'}
                </p>
              )}
            </>
          ) : (
            <>
              <h3 className="mb-1 text-base font-semibold text-zinc-100">{repertoire.title}</h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                {repertoire.description || 'Step through the opening variations to learn the key ideas before drilling.'}
              </p>
            </>
          )}
        </div>

        {/* Interactive Check Question */}
        {exercise && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-5">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Quick Check
            </div>
            <p className="mb-3 text-sm font-medium text-zinc-100">{exercise.prompt}</p>
            <div className="space-y-2">
              {exercise.choices.map((choice, idx) => {
                const isSelected = selectedChoice === idx;
                const isCorrect = idx === exercise.answerIndex;
                let style =
                  'border-zinc-700 bg-zinc-900/80 text-zinc-200 hover:border-zinc-500';
                if (selectedChoice !== null) {
                  if (isCorrect) {
                    style = 'border-emerald-500 bg-emerald-500/15 text-emerald-200';
                  } else if (isSelected) {
                    style = 'border-rose-500 bg-rose-500/15 text-rose-200';
                  } else {
                    style = 'border-zinc-800 bg-zinc-900/40 text-zinc-500';
                  }
                }
                return (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => setSelectedChoice(idx)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-sm transition ${style}`}
                  >
                    <span>{choice}</span>
                    {selectedChoice !== null && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                    {selectedChoice !== null && isSelected && !isCorrect && (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                    )}
                  </button>
                );
              })}
            </div>
            {selectedChoice !== null && (
              <p className="mt-3 rounded-lg bg-zinc-900/90 p-3 text-xs leading-relaxed text-zinc-300">
                {exercise.explanation}
              </p>
            )}
          </div>
        )}

        {/* Branch Selector */}
        {nextChildren.length > 0 && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
              {nextChildren.length > 1 ? 'Choose Continuation' : 'Next Move'}
            </div>
            <div className="flex flex-wrap gap-2">
              {nextChildren.map((child, idx) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => goTo(child.id)}
                  className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-emerald-500 hover:text-emerald-300"
                >
                  <span className="font-mono font-bold">{child.san}</span>
                  {idx === 0 && nextChildren.length > 1 && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      Main
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
