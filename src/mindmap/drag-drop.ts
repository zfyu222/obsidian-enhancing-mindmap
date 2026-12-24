export interface DragBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DragCandidate {
  id: string;
  box: DragBox;
  direct: string;
  isRoot: boolean;
  parentId?: string;
  parentBox?: DragBox;
  prevSiblingBox?: DragBox;
  nextSiblingBox?: DragBox;
  lastChildBox?: DragBox;
}

export type DropType =
  | 'top'
  | 'down'
  | 'left'
  | 'right'
  | 'child'
  | 'child-right'
  | 'child-left'
  | 'child-down'
  | 'child-top';

export interface ResolvedDrop {
  targetId: string;
  type: DropType;
  directHit: boolean;
  distance: number;
}

export interface DragPreviewGeometry {
  mode: 'child' | 'sibling';
  curvePath?: string;
  ghostBox?: DragBox;
  slotRect?: DragBox;
  anchorDot?: { x: number; y: number };
}

function isVerticalDirect(direct: string): boolean {
  return direct === 'down' || direct === 'bottom' || direct === 'top' || direct === 'up';
}

export function childTypeFor(
  direct: string,
  isRoot: boolean,
  layoutDirect: string,
  pointerX: number,
  box: DragBox
): DropType {
  if (isRoot) {
    if (layoutDirect === 'left') return 'child-left';
    if (layoutDirect === 'down') return 'child-down';
    if (layoutDirect === 'mindmap' || layoutDirect === 'clockwise') {
      return pointerX < box.x + box.width / 2 ? 'child-left' : 'child-right';
    }
    return 'child-right';
  }
  if (direct === 'left') return 'child-left';
  if (direct === 'down' || direct === 'bottom') return 'child-down';
  if (direct === 'top' || direct === 'up') return 'child-top';
  return 'child-right';
}

/**
 * Tencent-Docs style direct-hover drop zone classification:
 * - Hovering over the middle body or child-facing side of a node -> attach as child.
 * - Hovering near the top/bottom edge (or left/right edge in org chart) -> insert as sibling.
 */
export function classifyDirectNodeDrop(
  node: { box: DragBox; direct: string; isRoot: boolean },
  pointer: { x: number; y: number },
  layoutDirect = 'right'
): DropType {
  const { box, direct, isRoot } = node;
  if (isRoot) return childTypeFor(direct, true, layoutDirect, pointer.x, box);
  const w = Math.max(1, box.width);
  const h = Math.max(1, box.height);
  const rx = (pointer.x - box.x) / w;
  const ry = (pointer.y - box.y) / h;

  if (isVerticalDirect(direct)) {
    const isOuter = direct === 'down' || direct === 'bottom' ? ry >= 0.72 : ry <= 0.28;
    if (!isOuter && rx < 0.22) return 'left';
    if (!isOuter && rx > 0.78) return 'right';
    return childTypeFor(direct, false, layoutDirect, pointer.x, box);
  }

  const isOuter = direct === 'left' ? rx <= 0.28 : rx >= 0.72;
  if (!isOuter && ry < 0.22) return 'top';
  if (!isOuter && ry > 0.78) return 'down';
  return childTypeFor(direct, false, layoutDirect, pointer.x, box);
}

/**
 * Resolve the best drop target across the whole canvas:
 * 1. Direct hover on a candidate node takes immediate priority.
 * 2. Otherwise snap to nearby sibling gaps (above/below or left/right) or outer child zones.
 */
export function resolveDropTarget(
  candidates: DragCandidate[],
  pointer: { x: number; y: number },
  layoutDirect = 'right'
): ResolvedDrop | null {
  for (const c of candidates) {
    const b = c.box;
    if (
      pointer.x >= b.x &&
      pointer.x <= b.x + b.width &&
      pointer.y >= b.y &&
      pointer.y <= b.y + b.height
    ) {
      return {
        targetId: c.id,
        type: classifyDirectNodeDrop(c, pointer, layoutDirect),
        directHit: true,
        distance: 0
      };
    }
  }

  let best: ResolvedDrop | null = null;
  const consider = (targetId: string, type: DropType, distance: number) => {
    if (!best || distance < best.distance) {
      best = { targetId, type, directHit: false, distance };
    }
  };

  for (const c of candidates) {
    const b = c.box;
    const vert = isVerticalDirect(c.direct);

    // 1. Sibling insertion gaps around non-root nodes
    if (!c.isRoot) {
      if (!vert) {
        if (pointer.x >= b.x - 36 && pointer.x <= b.x + b.width + 24) {
          const dx = pointer.x < b.x ? b.x - pointer.x : (pointer.x > b.x + b.width ? pointer.x - (b.x + b.width) : 0);
          if (pointer.y < b.y) {
            const prevBottom = c.prevSiblingBox ? c.prevSiblingBox.y + c.prevSiblingBox.height : b.y - 88;
            const maxGap = c.prevSiblingBox ? Math.max(40, (b.y - prevBottom) / 2 + 6) : 44;
            const dy = b.y - pointer.y;
            if (dy <= maxGap) consider(c.id, 'top', Math.hypot(dx * 0.7, dy));
          } else if (pointer.y > b.y + b.height) {
            const nextTop = c.nextSiblingBox ? c.nextSiblingBox.y : b.y + b.height + 88;
            const maxGap = c.nextSiblingBox ? Math.max(40, (nextTop - (b.y + b.height)) / 2 + 6) : 44;
            const dy = pointer.y - (b.y + b.height);
            if (dy <= maxGap) consider(c.id, 'down', Math.hypot(dx * 0.7, dy));
          }
        }
      } else {
        if (pointer.y >= b.y - 36 && pointer.y <= b.y + b.height + 24) {
          const dy = pointer.y < b.y ? b.y - pointer.y : (pointer.y > b.y + b.height ? pointer.y - (b.y + b.height) : 0);
          if (pointer.x < b.x) {
            const prevRight = c.prevSiblingBox ? c.prevSiblingBox.x + c.prevSiblingBox.width : b.x - 88;
            const maxGap = c.prevSiblingBox ? Math.max(40, (b.x - prevRight) / 2 + 6) : 44;
            const dx = b.x - pointer.x;
            if (dx <= maxGap) consider(c.id, 'left', Math.hypot(dx, dy * 0.7));
          } else if (pointer.x > b.x + b.width) {
            const nextLeft = c.nextSiblingBox ? c.nextSiblingBox.x : b.x + b.width + 88;
            const maxGap = c.nextSiblingBox ? Math.max(40, (nextLeft - (b.x + b.width)) / 2 + 6) : 44;
            const dx = pointer.x - (b.x + b.width);
            if (dx <= maxGap) consider(c.id, 'right', Math.hypot(dx, dy * 0.7));
          }
        }
      }
    }

    // 2. Outer child drop zone (empty space where children sprout from this node)
    if (c.isRoot) {
      if (layoutDirect === 'down') {
        const dy = pointer.y - (b.y + b.height);
        const dx = pointer.x < b.x ? b.x - pointer.x : (pointer.x > b.x + b.width ? pointer.x - (b.x + b.width) : 0);
        if (dy > 0 && dy <= 88 && dx <= 40) consider(c.id, 'child-down', Math.hypot(dx * 1.2, dy) + 4);
      } else {
        const dy = pointer.y < b.y ? b.y - pointer.y : (pointer.y > b.y + b.height ? pointer.y - (b.y + b.height) : 0);
        if (dy <= 36) {
          if (layoutDirect !== 'left') {
            const dxR = pointer.x - (b.x + b.width);
            if (dxR > 0 && dxR <= 96) consider(c.id, 'child-right', Math.hypot(dxR, dy * 1.2) + 4);
          }
          if (layoutDirect === 'left' || layoutDirect === 'mindmap' || layoutDirect === 'clockwise') {
            const dxL = b.x - pointer.x;
            if (dxL > 0 && dxL <= 96) consider(c.id, 'child-left', Math.hypot(dxL, dy * 1.2) + 4);
          }
        }
      }
    } else if (!vert) {
      const dy = pointer.y < b.y ? b.y - pointer.y : (pointer.y > b.y + b.height ? pointer.y - (b.y + b.height) : 0);
      if (dy <= 24) {
        if (c.direct === 'left') {
          const dx = b.x - pointer.x;
          if (dx > 0 && dx <= 92) consider(c.id, 'child-left', Math.hypot(dx, dy * 1.2) + 4);
        } else {
          const dx = pointer.x - (b.x + b.width);
          if (dx > 0 && dx <= 92) consider(c.id, 'child-right', Math.hypot(dx, dy * 1.2) + 4);
        }
      }
    } else {
      const dx = pointer.x < b.x ? b.x - pointer.x : (pointer.x > b.x + b.width ? pointer.x - (b.x + b.width) : 0);
      if (dx <= 24) {
        if (c.direct === 'top' || c.direct === 'up') {
          const dy = b.y - pointer.y;
          if (dy > 0 && dy <= 84) consider(c.id, 'child-top', Math.hypot(dx * 1.2, dy) + 4);
        } else {
          const dy = pointer.y - (b.y + b.height);
          if (dy > 0 && dy <= 84) consider(c.id, 'child-down', Math.hypot(dx * 1.2, dy) + 4);
        }
      }
    }
  }

  return best;
}

function horizontalCurve(x1: number, y1: number, x2: number, y2: number): string {
  const cx = x1 + (x2 - x1) * 0.55;
  return `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
}

function verticalCurve(x1: number, y1: number, x2: number, y2: number): string {
  const cy = y1 + (y2 - y1) * 0.55;
  return `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`;
}

/**
 * Compute Tencent-Docs style preview geometry:
 * - Child mode: branch curve from target node to a ghost node pill placed where the child will land.
 * - Sibling mode: branch curve from parent node to an insertion pill sitting in the sibling gap.
 */
export function computeDragPreviewGeometry(
  candidate: DragCandidate,
  type: DropType
): DragPreviewGeometry {
  const b = candidate.box;
  if (type.includes('child')) {
    const ghostW = 96;
    const ghostH = 28;
    const gap = 34;
    if (type === 'child-left') {
      const gx = b.x - gap - ghostW;
      const gy = candidate.lastChildBox
        ? candidate.lastChildBox.y + candidate.lastChildBox.height + 10
        : b.y + (b.height - ghostH) / 2;
      return {
        mode: 'child',
        ghostBox: { x: gx, y: gy, width: ghostW, height: ghostH },
        curvePath: horizontalCurve(b.x, b.y + b.height / 2, gx + ghostW, gy + ghostH / 2)
      };
    }
    if (type === 'child-down') {
      const gx = candidate.lastChildBox
        ? candidate.lastChildBox.x + candidate.lastChildBox.width + 14
        : b.x + (b.width - ghostW) / 2;
      const gy = b.y + b.height + gap;
      return {
        mode: 'child',
        ghostBox: { x: gx, y: gy, width: ghostW, height: ghostH },
        curvePath: verticalCurve(b.x + b.width / 2, b.y + b.height, gx + ghostW / 2, gy)
      };
    }
    if (type === 'child-top') {
      const gx = candidate.lastChildBox
        ? candidate.lastChildBox.x + candidate.lastChildBox.width + 14
        : b.x + (b.width - ghostW) / 2;
      const gy = b.y - gap - ghostH;
      return {
        mode: 'child',
        ghostBox: { x: gx, y: gy, width: ghostW, height: ghostH },
        curvePath: verticalCurve(b.x + b.width / 2, b.y, gx + ghostW / 2, gy + ghostH)
      };
    }
    // child-right or default child
    const gx = b.x + b.width + gap;
    const gy = candidate.lastChildBox
      ? candidate.lastChildBox.y + candidate.lastChildBox.height + 10
      : b.y + (b.height - ghostH) / 2;
    return {
      mode: 'child',
      ghostBox: { x: gx, y: gy, width: ghostW, height: ghostH },
      curvePath: horizontalCurve(b.x + b.width, b.y + b.height / 2, gx, gy + ghostH / 2)
    };
  }

  // Sibling insertion mode
  if (type === 'left' || type === 'right') {
    const slotW = 6;
    const slotH = Math.max(28, Math.min(64, b.height));
    const slotY = b.y + (b.height - slotH) / 2;
    const slotX =
      type === 'left'
        ? (candidate.prevSiblingBox
            ? (candidate.prevSiblingBox.x + candidate.prevSiblingBox.width + b.x) / 2 - slotW / 2
            : b.x - 14 - slotW / 2)
        : (candidate.nextSiblingBox
            ? (b.x + b.width + candidate.nextSiblingBox.x) / 2 - slotW / 2
            : b.x + b.width + 14 - slotW / 2);
    const up = candidate.direct === 'top' || candidate.direct === 'up';
    const dotX = slotX + slotW / 2;
    const dotY = up ? slotY + slotH : slotY;
    let curvePath: string | undefined;
    if (candidate.parentBox) {
      const p = candidate.parentBox;
      curvePath = verticalCurve(p.x + p.width / 2, up ? p.y : p.y + p.height, dotX, dotY);
    }
    return {
      mode: 'sibling',
      slotRect: { x: slotX, y: slotY, width: slotW, height: slotH },
      anchorDot: { x: dotX, y: dotY },
      curvePath
    };
  }

  // Horizontal tree sibling ('top' | 'down')
  const slotH = 6;
  const slotW = Math.max(76, Math.min(136, b.width));
  const isLeft = candidate.direct === 'left';
  const slotX = isLeft ? b.x + b.width - slotW : b.x;
  const slotY =
    type === 'top'
      ? (candidate.prevSiblingBox
          ? (candidate.prevSiblingBox.y + candidate.prevSiblingBox.height + b.y) / 2 - slotH / 2
          : b.y - 12 - slotH / 2)
      : (candidate.nextSiblingBox
          ? (b.y + b.height + candidate.nextSiblingBox.y) / 2 - slotH / 2
          : b.y + b.height + 12 - slotH / 2);
  const dotX = isLeft ? slotX + slotW : slotX;
  const dotY = slotY + slotH / 2;
  let curvePath: string | undefined;
  if (candidate.parentBox) {
    const p = candidate.parentBox;
    const px = isLeft ? p.x : p.x + p.width;
    const py = p.y + p.height / 2;
    curvePath = horizontalCurve(px, py, dotX, dotY);
  }
  return {
    mode: 'sibling',
    slotRect: { x: slotX, y: slotY, width: slotW, height: slotH },
    anchorDot: { x: dotX, y: dotY },
    curvePath
  };
}
