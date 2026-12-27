import type { CardRecord, RepertoireNode } from '../validation/schemas';
import { makeCardKey } from './positionKey';
import { isCardDue } from '../scheduler/fsrs';

export interface RepertoireStats {
  totalCards: number;
  dueCards: number;
  newCards: number;
  masteredCards: number;
}

export interface DrillSessionPlan {
  /** Ordered path of nodes from move 1 to the end of the selected line. */
  line: RepertoireNode[];
  /** Index inside `line` of the first user move that is due/new. */
  firstDueIndex: number;
  /** Set of node IDs along `line` that should be actively tested. */
  dueNodeIds: Set<string>;
}

export function nodeCardKey(node: RepertoireNode): string {
  return makeCardKey('opening', node.parentPositionKey, node.uci);
}

export function getRepertoireStats(
  nodes: RepertoireNode[],
  cardsByKey: Map<string, CardRecord>,
  now: Date = new Date(),
): RepertoireStats {
  const seenKeys = new Set<string>();
  let dueCards = 0;
  let newCards = 0;
  let masteredCards = 0;

  for (const node of nodes) {
    if (!node.isUserMove) continue;
    const key = nodeCardKey(node);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const card = cardsByKey.get(key);
    if (!card || card.reps === 0) {
      newCards++;
      dueCards++;
    } else {
      if (isCardDue(card, now)) {
        dueCards++;
      }
      if (card.state === 2 && card.scheduledDays >= 3) {
        masteredCards++;
      }
    }
  }

  return {
    totalCards: seenKeys.size,
    dueCards,
    newCards,
    masteredCards,
  };
}

export function getPathToNode(
  nodesById: Map<string, RepertoireNode>,
  targetId: string,
): RepertoireNode[] {
  const path: RepertoireNode[] = [];
  let current = nodesById.get(targetId);
  while (current) {
    path.push(current);
    current = current.parentId ? nodesById.get(current.parentId) : undefined;
  }
  return path.reverse();
}

/**
 * Picks the next line to drill for Hybrid Line-Walk mode.
 * Prioritizes overdue review cards first, then shallowest new cards.
 */
export function pickNextDrillLine(
  nodes: RepertoireNode[],
  cardsByKey: Map<string, CardRecord>,
  now: Date = new Date(),
  skipCardKeys: Set<string> = new Set(),
): DrillSessionPlan | null {
  const nodesById = new Map<string, RepertoireNode>();
  const childrenByParent = new Map<string | null, RepertoireNode[]>();

  for (const node of nodes) {
    nodesById.set(node.id, node);
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node);
    childrenByParent.set(node.parentId, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.sort - b.sort);
  }

  const isNodeDue = (node: RepertoireNode): boolean => {
    if (!node.isUserMove) return false;
    const key = nodeCardKey(node);
    if (skipCardKeys.has(key)) return false;
    const card = cardsByKey.get(key);
    if (!card) return true;
    return isCardDue(card, now);
  };

  const dueNodes = nodes.filter(isNodeDue);
  if (dueNodes.length === 0) return null;

  // Sort: reviewed overdue cards first (oldest due), then new cards (shallowest ply, then sort)
  dueNodes.sort((a, b) => {
    const cardA = cardsByKey.get(nodeCardKey(a));
    const cardB = cardsByKey.get(nodeCardKey(b));
    const isNewA = !cardA || cardA.reps === 0;
    const isNewB = !cardB || cardB.reps === 0;
    if (isNewA !== isNewB) return isNewA ? 1 : -1;
    if (!isNewA && !isNewB && cardA && cardB) {
      return new Date(cardA.due).getTime() - new Date(cardB.due).getTime();
    }
    if (a.ply !== b.ply) return a.ply - b.ply;
    return a.sort - b.sort;
  });

  const anchor = dueNodes[0];
  const prefix = getPathToNode(nodesById, anchor.id);

  const hasDueInSubtree = new Set<string>();
  for (const dueNode of dueNodes) {
    let cur: RepertoireNode | undefined = dueNode;
    while (cur && !hasDueInSubtree.has(cur.id)) {
      hasDueInSubtree.add(cur.id);
      cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
    }
  }

  // Extend forward from anchor along children that contain due cards (preferring due branches)
  const line = [...prefix];
  let cursor = anchor;
  while (true) {
    const children = childrenByParent.get(cursor.id);
    if (!children || children.length === 0) break;

    const dueChild = children.find((c) => hasDueInSubtree.has(c.id));
    const next = dueChild ?? children[0];
    line.push(next);
    cursor = next;
  }

  const dueNodeIds = new Set<string>();
  let firstDueIndex = -1;
  line.forEach((n, idx) => {
    if (isNodeDue(n)) {
      dueNodeIds.add(n.id);
      if (firstDueIndex === -1) firstDueIndex = idx;
    }
  });

  if (firstDueIndex === -1) return null;

  return { line, firstDueIndex, dueNodeIds };
}

/**
 * Builds a drill plan targeting every user move along an explicit line,
 * regardless of current FSRS due status ("Drill this line" / Free Run).
 */
export function buildDrillPlanForLine(line: RepertoireNode[]): DrillSessionPlan | null {
  if (line.length === 0) return null;
  const dueNodeIds = new Set<string>();
  let firstDueIndex = -1;
  line.forEach((n, idx) => {
    if (n.isUserMove) {
      dueNodeIds.add(n.id);
      if (firstDueIndex === -1) firstDueIndex = idx;
    }
  });
  if (firstDueIndex === -1) return null;
  return { line, firstDueIndex, dueNodeIds };
}

/**
 * Picks the next FSRS due drill plan restricted to a single variation line.
 * Returns null if the variation currently has no due user moves.
 */
export function pickNextDrillLineForVariation(
  line: RepertoireNode[],
  cardsByKey: Map<string, CardRecord>,
  now: Date = new Date(),
  skipCardKeys: Set<string> = new Set(),
): DrillSessionPlan | null {
  if (line.length === 0) return null;
  const dueNodeIds = new Set<string>();
  let firstDueIndex = -1;

  line.forEach((node, idx) => {
    if (!node.isUserMove) return;
    const key = nodeCardKey(node);
    if (skipCardKeys.has(key)) return;
    const card = cardsByKey.get(key);
    if (!card || isCardDue(card, now)) {
      dueNodeIds.add(node.id);
      if (firstDueIndex === -1) firstDueIndex = idx;
    }
  });

  if (firstDueIndex === -1) return null;
  return { line, firstDueIndex, dueNodeIds };
}
