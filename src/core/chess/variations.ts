import type { RepertoireNode } from '../validation/schemas';

export interface VariationSegment {
  /** Node at the start of this branch segment (either root or a child of a fork). */
  branchNodeId: string;
  /** Resolved display name for this segment. */
  name: string;
}

export interface RepertoireVariation {
  /** Leaf node ID (unique identifier for this leaf line within the repertoire). */
  id: string;
  /** Leaf node of this line. */
  leafNode: RepertoireNode;
  /** Ordered path of nodes from root to leaf. */
  line: RepertoireNode[];
  /** Hierarchical breadcrumb segments from root/first fork down to this leaf. */
  segments: VariationSegment[];
  /** Breadcrumb labels in order (e.g. ["Morphy Defense", "Marshall Counterattack"]). */
  breadcrumbs: string[];
  /** Full hierarchical name joined with " → " (e.g. "Morphy Defense → Marshall Counterattack"). */
  name: string;
}

const MAX_EXTRACTED_COMMENT_NAME_LENGTH = 60;

/**
 * Extracts a concise variation name from a branch node's comment.
 * Returns null if the comment is empty or looks like long unpunctuated prose.
 */
export function extractVariationNameFromComment(comment?: string): string | null {
  if (!comment) return null;
  const firstLine = comment
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return null;

  const sentence = firstLine.split(/[.!?](?:\s|$)/)[0]?.trim() ?? '';
  const cleaned = sentence.replace(/[\s.:;—,-]+$/, '').trim();
  if (!cleaned || cleaned.length > MAX_EXTRACTED_COMMENT_NAME_LENGTH) return null;
  return cleaned;
}

/**
 * Formats a sequence of moves into compact PGN notation (e.g. "3...Nf6 4.O-O" or "1.e4 e5").
 */
export function formatMoveSequence(nodes: RepertoireNode[]): string {
  const parts: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const moveNumber = Math.ceil(node.ply / 2);
    const isWhite = node.ply % 2 === 1;
    if (isWhite) {
      parts.push(`${moveNumber}.${node.san}`);
    } else if (i === 0) {
      parts.push(`${moveNumber}...${node.san}`);
    } else {
      parts.push(node.san);
    }
  }
  return parts.join(' ');
}

function resolveSegmentName(
  branchNodes: RepertoireNode[],
  isLastSegment: boolean,
): string {
  const branchStart = branchNodes[0];
  const leaf = branchNodes[branchNodes.length - 1];

  if (isLastSegment) {
    const leafManual = leaf.variationName?.trim();
    if (leafManual) return leafManual;
  }

  const branchManual = branchStart.variationName?.trim();
  if (branchManual) return branchManual;

  const fromComment = extractVariationNameFromComment(branchStart.comment);
  if (fromComment) return fromComment;

  return formatMoveSequence(branchNodes.slice(0, 2));
}

/**
 * Extracts all leaf lines from a RepertoireNode tree as hierarchical variations.
 */
export function extractVariations(nodes: RepertoireNode[]): RepertoireVariation[] {
  if (nodes.length === 0) return [];

  const childrenByParent = new Map<string | null, RepertoireNode[]>();
  for (const node of nodes) {
    const list = childrenByParent.get(node.parentId) ?? [];
    list.push(node);
    childrenByParent.set(node.parentId, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.sort - b.sort);
  }

  const roots = childrenByParent.get(null) ?? [];
  if (roots.length === 0) return [];

  const variations: RepertoireVariation[] = [];
  const visited = new Set<string>();

  const buildVariation = (line: RepertoireNode[]): RepertoireVariation => {
    const forkIndices: number[] = [];
    if (roots.length > 1) {
      forkIndices.push(0);
    }
    for (let i = 1; i < line.length; i++) {
      const parentChildren = childrenByParent.get(line[i - 1].id);
      if (parentChildren && parentChildren.length > 1) {
        forkIndices.push(i);
      }
    }
    if (forkIndices.length === 0) {
      forkIndices.push(0);
    }

    const segments: VariationSegment[] = forkIndices.map((startIdx, idx) => {
      const endIdx = idx + 1 < forkIndices.length ? forkIndices[idx + 1] : line.length;
      const slice = line.slice(startIdx, endIdx);
      const isLast = idx === forkIndices.length - 1;
      return {
        branchNodeId: slice[0].id,
        name: resolveSegmentName(slice, isLast),
      };
    });

    const breadcrumbs = segments.map((s) => s.name);
    const leafNode = line[line.length - 1];
    return {
      id: leafNode.id,
      leafNode,
      line,
      segments,
      breadcrumbs,
      name: breadcrumbs.join(' → '),
    };
  };

  const dfs = (node: RepertoireNode, path: RepertoireNode[]) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    path.push(node);

    const children = childrenByParent.get(node.id);
    if (!children || children.length === 0) {
      variations.push(buildVariation([...path]));
    } else {
      for (const child of children) {
        dfs(child, path);
      }
    }

    path.pop();
    visited.delete(node.id);
  };

  for (const root of roots) {
    dfs(root, []);
  }

  return variations;
}
