import { useEffect, useMemo, useRef, useState } from 'react';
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
  Search,
  Zap,
  X,
} from 'lucide-react';
import type {
  AnnotationColor,
  Arrow,
  CardRecord,
  Exercise,
  Highlight,
  Repertoire,
  RepertoireNode,
} from '../../core/validation/schemas';
import { positionKeyToFen, START_FEN } from '../../core/chess/positionKey';
import { getRepertoireStats } from '../../core/chess/drillPlanner';
import {
  extractVariations,
  formatMoveSequence,
  type RepertoireVariation,
} from '../../core/chess/variations';
import { updateNodeContent } from '../../data/local/db';
import { playSound } from '../../lib/sound';
import { ChessBoard } from '../../components/ChessBoard';

interface LessonViewProps {
  repertoire: Repertoire;
  nodes: RepertoireNode[];
  cardsByKey?: Map<string, CardRecord>;
  onDrillLine?: (leafNodeId: string) => void;
}

const EMPTY_CARDS = new Map<string, CardRecord>();
const BRANCH_ARROW_COLORS: AnnotationColor[] = ['blue', 'yellow', 'red', 'green'];
const BRANCH_DOT_CLASS: Record<AnnotationColor, string> = {
  blue: 'bg-sky-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
  green: 'bg-emerald-400',
};

export function LessonView({
  repertoire,
  nodes,
  cardsByKey = EMPTY_CARDS,
  onDrillLine,
}: LessonViewProps) {
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(null);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftComment, setDraftComment] = useState('');
  const [draftArrows, setDraftArrows] = useState<Arrow[]>([]);
  const [arrowFrom, setArrowFrom] = useState('');
  const [arrowTo, setArrowTo] = useState('');
  const [arrowColor, setArrowColor] = useState<AnnotationColor>('green');
  const [draftHighlights, setDraftHighlights] = useState<Highlight[]>([]);
  const [highlightSquare, setHighlightSquare] = useState('');
  const [highlightColor, setHighlightColor] = useState<AnnotationColor>('green');
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftChoices, setDraftChoices] = useState('');
  const [draftAnswerIdx, setDraftAnswerIdx] = useState(0);
  const [draftExplanation, setDraftExplanation] = useState('');
  const [editorError, setEditorError] = useState<string | null>(null);
  const [selectedVariationId, setSelectedVariationId] = useState<string | null>(null);
  const [variationQuery, setVariationQuery] = useState('');
  const [resetNonce, setResetNonce] = useState(0);
  const autoLandedRepIdRef = useRef<string | null>(null);

  // Reset position when switching repertoires
  useEffect(() => {
    setCurrentNodeId(null);
    setSelectedChoice(null);
    setEditing(false);
    setSelectedVariationId(null);
    setVariationQuery('');
    autoLandedRepIdRef.current = null;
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

  const variations = useMemo(() => extractVariations(nodes), [nodes]);

  const variationEntries = useMemo(
    () =>
      variations.map((v) => {
        const lastSegId = v.segments[v.segments.length - 1]?.branchNodeId;
        const branchIdx = lastSegId ? Math.max(0, v.line.findIndex((n) => n.id === lastSegId)) : 0;
        const previewSlice =
          v.segments.length > 1
            ? v.line.slice(branchIdx, branchIdx + 5)
            : v.line.slice(0, 6);
        const preview =
          formatMoveSequence(previewSlice) +
          (branchIdx + previewSlice.length < v.line.length ? ' …' : '');
        const stats = getRepertoireStats(v.line, cardsByKey);
        return { variation: v, preview, stats, branchIdx };
      }),
    [variations, cardsByKey],
  );

  const activeEntry = useMemo(() => {
    if (variationEntries.length === 0) return null;
    if (selectedVariationId) {
      const explicit = variationEntries.find((e) => e.variation.id === selectedVariationId);
      if (
        explicit &&
        (!currentNodeId || explicit.variation.line.some((n) => n.id === currentNodeId))
      ) {
        return explicit;
      }
    }
    if (currentNodeId) {
      const matching = variationEntries.find((e) =>
        e.variation.line.some((n) => n.id === currentNodeId),
      );
      if (matching) return matching;
    }
    return variationEntries[0];
  }, [variationEntries, selectedVariationId, currentNodeId]);

  const filteredEntries = useMemo(() => {
    const q = variationQuery.trim().toLowerCase();
    if (!q) return variationEntries;
    return variationEntries.filter(
      (e) =>
        e.variation.name.toLowerCase().includes(q) ||
        e.preview.toLowerCase().includes(q),
    );
  }, [variationEntries, variationQuery]);

  // Auto-land on Main Line at Start (before move 1) when opening a repertoire
  useEffect(() => {
    if (autoLandedRepIdRef.current === repertoire.id) return;
    if (variationEntries.length === 0) return;
    const mainVar = variationEntries[0].variation;
    const firstNode = mainVar.line[0];
    if (!firstNode || firstNode.repertoireId !== repertoire.id) return;
    autoLandedRepIdRef.current = repertoire.id;
    setSelectedVariationId(mainVar.id);
    setCurrentNodeId(null);
  }, [repertoire.id, variationEntries]);

  const selectVariation = (v: RepertoireVariation) => {
    setSelectedVariationId(v.id);
    const targetId = v.segments[v.segments.length - 1]?.branchNodeId ?? v.line[0]?.id ?? null;
    goTo(targetId);
  };

  const switchToBranchNode = (targetNode: RepertoireNode) => {
    const matchingVar = variations.find((v) => v.line.some((n) => n.id === targetNode.id));
    if (matchingVar) {
      setSelectedVariationId(matchingVar.id);
    }
    goTo(targetNode.id);
  };

  const getBranchLabel = (node: RepertoireNode) => {
    const matchingVar = variations.find((v) => v.line.some((n) => n.id === node.id));
    const segName = matchingVar?.segments.find((s) => s.branchNodeId === node.id)?.name;
    return segName ?? node.variationName?.trim() ?? matchingVar?.name ?? null;
  };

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
    setDraftArrows(currentNode.arrows ?? []);
    setArrowFrom('');
    setArrowTo('');
    setArrowColor('green');
    setDraftHighlights(currentNode.highlights ?? []);
    setHighlightSquare('');
    setHighlightColor('green');
    setDraftPrompt(currentNode.exercise?.prompt ?? '');
    setDraftChoices(currentNode.exercise?.choices.join('\n') ?? '');
    setDraftAnswerIdx(currentNode.exercise?.answerIndex ?? 0);
    setDraftExplanation(currentNode.exercise?.explanation ?? '');
    setEditorError(null);
    setEditing(true);
  };

  const addDraftArrow = () => {
    setEditorError(null);
    const from = arrowFrom.trim().toLowerCase();
    const to = arrowTo.trim().toLowerCase();
    if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) || from === to) {
      setEditorError('Arrow requires valid distinct squares (e.g. e2 and e4).');
      return;
    }
    setDraftArrows((prev) => [
      ...prev.filter((a) => !(a.from === from && a.to === to)),
      { from, to, color: arrowColor },
    ]);
    setArrowFrom('');
    setArrowTo('');
  };

  const addDraftHighlight = () => {
    setEditorError(null);
    const square = highlightSquare.trim().toLowerCase();
    if (!/^[a-h][1-8]$/.test(square)) {
      setEditorError('Highlight requires a valid square (e.g. d5).');
      return;
    }
    setDraftHighlights((prev) => [
      ...prev.filter((h) => h.square !== square),
      { square, color: highlightColor },
    ]);
    setHighlightSquare('');
  };

  const parsedDraftChoices = useMemo(
    () =>
      draftChoices
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    [draftChoices],
  );

  const saveEditor = async () => {
    if (!currentNode) return;
    setEditorError(null);
    const choices = parsedDraftChoices;
    if (draftPrompt.trim() && choices.length < 2) {
      setEditorError('Check question requires at least 2 non-empty choices.');
      return;
    }
    let exercise: Exercise | undefined;
    if (draftPrompt.trim() && choices.length >= 2) {
      exercise = {
        prompt: draftPrompt.trim(),
        choices,
        answerIndex: Math.min(Math.max(0, draftAnswerIdx), choices.length - 1),
        explanation: draftExplanation.trim() || 'Review this position carefully.',
      };
    }
    try {
      await updateNodeContent(currentNode.id, {
        comment: draftComment,
        arrows: draftArrows,
        highlights: draftHighlights,
        exercise,
      });
      setEditing(false);
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'Failed to save changes.');
    }
  };

  const preferredNextChild = useMemo(() => {
    if (nextChildren.length === 0) return null;
    if (activeEntry) {
      const idx = currentNodeId
        ? activeEntry.variation.line.findIndex((n) => n.id === currentNodeId)
        : -1;
      const nextOnLine =
        idx >= 0 ? activeEntry.variation.line[idx + 1] : activeEntry.variation.line[0];
      if (nextOnLine && nextChildren.some((c) => c.id === nextOnLine.id)) {
        return nextOnLine;
      }
    }
    return nextChildren[0];
  }, [nextChildren, activeEntry, currentNodeId]);

  const altChildren = useMemo(() => {
    if (nextChildren.length <= 1) return [];
    return nextChildren.filter((c) => c.id !== preferredNextChild?.id);
  }, [nextChildren, preferredNextChild]);

  const boardArrows = useMemo(() => {
    if (editing) return draftArrows;
    const base = currentNode?.arrows ?? [];
    if (altChildren.length === 0) return base;
    const existing = new Set(base.map((a) => `${a.from}-${a.to}`));
    const candidates: Arrow[] = altChildren
      .map((child, idx) => ({
        from: child.uci.slice(0, 2),
        to: child.uci.slice(2, 4),
        color: BRANCH_ARROW_COLORS[idx % BRANCH_ARROW_COLORS.length],
      }))
      .filter((a) => !existing.has(`${a.from}-${a.to}`));
    return [...base, ...candidates];
  }, [editing, draftArrows, currentNode, altChildren]);

  const movePairs = useMemo(() => {
    if (!activeEntry) return [];
    const pairs: {
      moveNumber: number;
      white?: { node: RepertoireNode; index: number };
      black?: { node: RepertoireNode; index: number };
    }[] = [];
    for (let i = 0; i < activeEntry.variation.line.length; i++) {
      const node = activeEntry.variation.line[i];
      const moveNumber = Math.ceil(node.ply / 2);
      let pair = pairs[pairs.length - 1];
      if (!pair || pair.moveNumber !== moveNumber) {
        pair = { moveNumber };
        pairs.push(pair);
      }
      if (node.ply % 2 === 1) {
        pair.white = { node, index: i };
      } else {
        pair.black = { node, index: i };
      }
    }
    return pairs;
  }, [activeEntry]);

  const activeEntryIndex = activeEntry
    ? variationEntries.findIndex((e) => e.variation.id === activeEntry.variation.id)
    : -1;
  const nextChapter =
    activeEntryIndex >= 0 && activeEntryIndex + 1 < variationEntries.length
      ? variationEntries[activeEntryIndex + 1].variation
      : null;
  const isAtChapterEnd = Boolean(
    activeEntry && currentNodeId && currentNodeId === activeEntry.variation.leafNode.id,
  );

  const handleNext = () => {
    if (preferredNextChild) goTo(preferredNextChild.id);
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
        if (preferredNextChild) goTo(preferredNextChild.id);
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
  }, [currentNode, preferredNextChild, editing]);

  const handleBoardMove = (uci: string) => {
    const matched = nextChildren.find((c) => c.uci === uci);
    if (matched) {
      const staysInActive = activeEntry?.variation.line.some((n) => n.id === matched.id);
      if (!staysInActive) {
        switchToBranchNode(matched);
      } else {
        goTo(matched.id);
      }
    } else {
      setResetNonce((n) => n + 1);
    }
  };

  const exercise = currentNode?.exercise;
  const formatMoveChip = (n: RepertoireNode) =>
    n.ply % 2 === 1
      ? `${Math.ceil(n.ply / 2)}. ${n.san}`
      : `${Math.ceil(n.ply / 2)}...${n.san}`;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(340px,1fr)_320px] xl:grid-cols-[minmax(420px,600px)_340px]">
      <div className="flex flex-col items-center gap-3">
        {/* Thin Header Strip */}
        <div className="flex w-full max-w-[600px] items-center justify-between gap-2 rounded-lg border border-[#1E2633] bg-[#11161F] px-3.5 py-2">
          <div className="min-w-0 truncate text-xs font-semibold text-slate-200">
            <span className="font-mono tabular-nums text-teal-400">
              {currentNode ? formatMoveChip(currentNode) : 'Start'}
            </span>{' '}
            · {repertoire.title}
          </div>
          <span className="shrink-0 rounded border border-[#1E2633] bg-[#0D1118] px-2 py-0.5 font-mono text-[11px] text-slate-300">
            {repertoire.color === 'w' ? 'White view' : 'Black view'}
          </span>
        </div>

        {/* 8x8 Chessboard */}
        <div className="w-full max-w-[600px] overflow-hidden rounded-lg border border-[#1E2633]">
          <ChessBoard
            fen={fen}
            orientation={repertoire.color}
            interactive={nextChildren.length > 0}
            lastMove={lastMove}
            arrows={boardArrows}
            highlights={editing ? draftHighlights : currentNode?.highlights}
            resetNonce={resetNonce}
            onMove={handleBoardMove}
          />
        </div>

        {/* Bottom Action Bar */}
        <div className="flex w-full max-w-[600px] items-center justify-between rounded-lg border border-[#1E2633] bg-[#11161F] px-3.5 py-2">
          <button
            type="button"
            onClick={() => goTo(null)}
            disabled={!currentNode}
            className="flex items-center gap-1.5 rounded-md border border-[#1E2633] bg-[#0D1118] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:bg-[#151B26] disabled:opacity-40"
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
              className="flex items-center gap-1 rounded-md border border-[#1E2633] bg-[#0D1118] px-3 py-1 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-[#151B26] disabled:opacity-40"
              title="Previous move (Left Arrow)"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={nextChildren.length === 0}
              className="flex items-center gap-1 rounded-md bg-teal-400 px-3.5 py-1 text-xs font-semibold text-[#0A0D12] hover:bg-teal-300 disabled:opacity-40"
              title="Next move (Right Arrow)"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {/* Always-Visible Scrollable Chapter List */}
        {variationEntries.length > 0 && (
          <div className="rounded-lg border border-[#1E2633] bg-[#11161F] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-display text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Chapters ({variationEntries.length})
              </span>
              {activeEntry && onDrillLine && (
                <button
                  type="button"
                  onClick={() => onDrillLine(activeEntry.variation.leafNode.id)}
                  className="inline-flex items-center gap-1 rounded-md bg-teal-400 px-2 py-1 text-[11px] font-semibold text-[#0A0D12] transition hover:bg-teal-300"
                  title="Practice this chapter"
                >
                  <Zap className="h-3 w-3" />
                  Practice
                </button>
              )}
            </div>

            {variationEntries.length > 5 && (
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={variationQuery}
                  onChange={(e) => setVariationQuery(e.target.value)}
                  placeholder="Filter chapters..."
                  aria-label="Filter chapters"
                  className="w-full rounded-md border border-[#1E2633] bg-[#0D1118] py-1 pl-8 pr-2.5 text-xs text-slate-100 placeholder-slate-500 focus:border-teal-500 focus:outline-none"
                />
              </div>
            )}

            <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
              {filteredEntries.length === 0 ? (
                <div className="py-3 text-center text-xs text-slate-500">
                  No matching chapters.
                </div>
              ) : (
                filteredEntries.map(({ variation, preview, stats }) => {
                  const chapterNum =
                    variationEntries.findIndex((e) => e.variation.id === variation.id) + 1;
                  const isActive = variation.id === activeEntry?.variation.id;
                  const pct =
                    stats.totalCards > 0
                      ? Math.round((stats.masteredCards / stats.totalCards) * 100)
                      : 0;
                  return (
                    <button
                      key={variation.id}
                      type="button"
                      onClick={() => selectVariation(variation)}
                      className={`w-full rounded-md border px-2.5 py-1.5 text-left transition ${
                        isActive
                          ? 'border-teal-500/60 bg-teal-500/10'
                          : 'border-[#1E2633] bg-[#0D1118] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                            {chapterNum}.
                          </span>
                          <span
                            className={`truncate text-xs font-medium ${
                              isActive ? 'text-teal-300' : 'text-slate-100'
                            }`}
                          >
                            {variation.name}
                          </span>
                        </span>
                        {stats.totalCards > 0 && (
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                            <span className="text-teal-400">{stats.masteredCards}</span>/
                            {stats.totalCards}
                            {stats.dueCards > 0 && (
                              <span className="ml-1 text-amber-400">· {stats.dueCards} due</span>
                            )}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[10px] text-slate-400">
                          {preview}
                        </span>
                        <span className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-[#1E2633]">
                          <span
                            className="block h-full bg-teal-400"
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Active Chapter Full Move Sequence */}
        {activeEntry && (
          <div className="rounded-lg border border-[#1E2633] bg-[#11161F] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                <span className="truncate">{activeEntry.variation.name}</span>
              </div>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                {currentNode
                  ? `${Math.max(1, activeEntry.variation.line.findIndex((n) => n.id === currentNode.id) + 1)}/${activeEntry.variation.line.length}`
                  : `0/${activeEntry.variation.line.length}`}
              </span>
            </div>

            {activeEntry.branchIdx > 0 && (
              <div className="mb-2 flex items-center gap-3 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
                  Shared stem
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
                  Chapter line
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 font-mono text-xs">
              {movePairs.map(({ moveNumber, white, black }) => {
                const renderMoveToken = (entry: { node: RepertoireNode; index: number }) => {
                  const { node, index } = entry;
                  const isStem = index < activeEntry.branchIdx;
                  const isCurrent = node.id === currentNodeId;
                  const altSiblings = (childrenByParent.get(node.parentId) ?? []).filter(
                    (s) => s.id !== node.id,
                  );

                  return (
                    <span key={node.id} className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => goTo(node.id)}
                        className={`rounded px-1.5 py-0.5 transition ${
                          isCurrent
                            ? 'bg-teal-400 font-bold text-[#0A0D12]'
                            : isStem
                              ? 'border border-dashed border-[#273142] bg-[#0D1118]/70 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                              : 'border border-[#1E2633] bg-[#0D1118] text-slate-100 hover:border-teal-500/50 hover:text-teal-300'
                        }`}
                      >
                        {node.san}
                      </button>
                      {altSiblings.length > 0 && (
                        <>
                          {altSiblings.slice(0, altSiblings.length > 2 ? 1 : 2).map((alt) => {
                            const label = getBranchLabel(alt);
                            return (
                              <button
                                key={alt.id}
                                type="button"
                                onClick={() => switchToBranchNode(alt)}
                                title={
                                  label
                                    ? `Switch to ${label} (${alt.san})`
                                    : `Switch to ${alt.san}`
                                }
                                className="inline-flex items-center gap-0.5 rounded border border-sky-500/30 bg-sky-500/10 px-1 py-0.5 text-[10px] text-sky-300 transition hover:border-sky-400 hover:bg-sky-500/20"
                              >
                                <GitBranch className="h-2.5 w-2.5" />
                                {alt.san}
                              </button>
                            );
                          })}
                          {altSiblings.length > 2 && (
                            <button
                              type="button"
                              onClick={() => goTo(node.parentId)}
                              title={`View ${altSiblings.length} branching moves`}
                              className="inline-flex items-center rounded border border-sky-500/30 bg-sky-500/10 px-1 py-0.5 text-[10px] text-sky-300 hover:border-sky-400"
                            >
                              +{altSiblings.length - 1}
                            </button>
                          )}
                        </>
                      )}
                    </span>
                  );
                };

                return (
                  <span key={moveNumber} className="inline-flex items-center gap-1">
                    <span className="text-[11px] tabular-nums text-slate-500">
                      {moveNumber}.
                    </span>
                    {white ? renderMoveToken(white) : <span className="text-slate-600">…</span>}
                    {black && renderMoveToken(black)}
                  </span>
                );
              })}
            </div>

            {altChildren.length > 0 && (
              <div className="mt-3 border-t border-[#1E2633] pt-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  <GitBranch className="h-3 w-3 text-sky-400" />
                  Branches from here
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {altChildren.map((alt, idx) => {
                    const color = BRANCH_ARROW_COLORS[idx % BRANCH_ARROW_COLORS.length];
                    const label = getBranchLabel(alt);
                    return (
                      <button
                        key={alt.id}
                        type="button"
                        onClick={() => switchToBranchNode(alt)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#1E2633] bg-[#0D1118] px-2 py-1 text-[11px] text-slate-200 transition hover:border-sky-500/60 hover:text-sky-300"
                      >
                        <span className={`h-2 w-2 rounded-full ${BRANCH_DOT_CLASS[color]}`} />
                        <span className="font-mono font-semibold">{formatMoveChip(alt)}</span>
                        {label && <span className="truncate text-slate-400">· {label}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {isAtChapterEnd && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#1E2633] pt-3">
                {onDrillLine && (
                  <button
                    type="button"
                    onClick={() => onDrillLine(activeEntry.variation.leafNode.id)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-teal-400 px-3 py-1.5 text-xs font-semibold text-[#0A0D12] transition hover:bg-teal-300"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Practice this chapter
                  </button>
                )}
                {nextChapter && (
                  <button
                    type="button"
                    onClick={() => selectVariation(nextChapter)}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-[#1E2633] bg-[#0D1118] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-teal-500/60 hover:text-teal-300"
                  >
                    Next chapter →
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Opening / Move Explanation Card */}
        <div className="rounded-lg border border-[#1E2633] bg-[#11161F] p-4">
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
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Board Arrows
                      </span>
                      {draftArrows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setDraftArrows([])}
                          className="text-[11px] text-zinc-400 hover:text-rose-300"
                        >
                          Clear Arrows
                        </button>
                      )}
                    </div>
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={arrowFrom}
                        onChange={(e) => setArrowFrom(e.target.value)}
                        placeholder="From (e2)"
                        aria-label="Arrow from square"
                        maxLength={2}
                        className="w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={arrowTo}
                        onChange={(e) => setArrowTo(e.target.value)}
                        placeholder="To (e4)"
                        aria-label="Arrow to square"
                        maxLength={2}
                        className="w-20 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <select
                        value={arrowColor}
                        onChange={(e) => setArrowColor(e.target.value as AnnotationColor)}
                        aria-label="Arrow color"
                        className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                      >
                        <option value="green">Green</option>
                        <option value="red">Red</option>
                        <option value="yellow">Yellow</option>
                        <option value="blue">Blue</option>
                      </select>
                      <button
                        type="button"
                        onClick={addDraftArrow}
                        className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                      >
                        Add Arrow
                      </button>
                    </div>
                    {draftArrows.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {draftArrows.map((a) => (
                          <span
                            key={`${a.from}-${a.to}-${a.color}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200"
                          >
                            <span className="capitalize text-zinc-400">{a.color}</span>
                            {a.from}→{a.to}
                            <button
                              type="button"
                              aria-label={`Remove arrow ${a.from} to ${a.to}`}
                              onClick={() =>
                                setDraftArrows((prev) =>
                                  prev.filter((item) => !(item.from === a.from && item.to === a.to)),
                                )
                              }
                              className="text-zinc-500 hover:text-rose-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border-t border-zinc-800 pt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Square Highlights
                      </span>
                      {draftHighlights.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setDraftHighlights([])}
                          className="text-[11px] text-zinc-400 hover:text-rose-300"
                        >
                          Clear Highlights
                        </button>
                      )}
                    </div>
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={highlightSquare}
                        onChange={(e) => setHighlightSquare(e.target.value)}
                        placeholder="Square (d5)"
                        aria-label="Highlight square"
                        maxLength={2}
                        className="w-24 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <select
                        value={highlightColor}
                        onChange={(e) => setHighlightColor(e.target.value as AnnotationColor)}
                        aria-label="Highlight color"
                        className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                      >
                        <option value="green">Green</option>
                        <option value="red">Red</option>
                        <option value="yellow">Yellow</option>
                        <option value="blue">Blue</option>
                      </select>
                      <button
                        type="button"
                        onClick={addDraftHighlight}
                        className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                      >
                        Add Highlight
                      </button>
                    </div>
                    {draftHighlights.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {draftHighlights.map((h) => (
                          <span
                            key={`${h.square}-${h.color}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-200"
                          >
                            <span className="capitalize text-zinc-400">{h.color}</span>
                            {h.square}
                            <button
                              type="button"
                              aria-label={`Remove highlight ${h.square}`}
                              onClick={() =>
                                setDraftHighlights((prev) =>
                                  prev.filter((item) => item.square !== h.square),
                                )
                              }
                              className="text-zinc-500 hover:text-rose-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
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
                    {parsedDraftChoices.length > 0 && (
                      <div className="mb-2 space-y-1">
                        <div className="text-[11px] text-zinc-400">Correct choice:</div>
                        <div className="flex flex-wrap gap-1.5">
                          {parsedDraftChoices.map((choice, idx) => {
                            const selected =
                              Math.min(Math.max(0, draftAnswerIdx), parsedDraftChoices.length - 1) ===
                              idx;
                            return (
                              <button
                                key={`${idx}-${choice}`}
                                type="button"
                                onClick={() => setDraftAnswerIdx(idx)}
                                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                                  selected
                                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                                    : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                Choice {idx + 1}: {choice.slice(0, 24)}
                                {choice.length > 24 ? '…' : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <input
                      type="text"
                      value={draftExplanation}
                      onChange={(e) => setDraftExplanation(e.target.value)}
                      placeholder="Explanation shown after answering"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  {editorError && (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                      {editorError}
                    </div>
                  )}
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
                {repertoire.description || 'Step through the opening chapters to learn the key ideas before practicing.'}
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
                    key={`${idx}-${choice}`}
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

      </div>
    </div>
  );
}
