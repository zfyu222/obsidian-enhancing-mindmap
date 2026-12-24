const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, deps = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: id => deps[id] || {}, console, setTimeout, clearTimeout });
  return module.exports;
}

const dragDrop = load('src/mindmap/drag-drop.ts');
const selection = load('src/mindmap/selection.ts');
const layoutConfig = load('src/mindmap/layout-config.ts');

test('classifyDirectNodeDrop treats center body and outer side as child and only thin top/bottom strips as sibling', () => {
  const rightNode = { box: { x: 200, y: 100, width: 100, height: 40 }, direct: 'right', isRoot: false };
  // Middle of node -> child-right (Tencent Docs feel)
  assert.equal(dragDrop.classifyDirectNodeDrop(rightNode, { x: 240, y: 120 }, 'right'), 'child-right');
  // Outer right tip even near top -> still child-right
  assert.equal(dragDrop.classifyDirectNodeDrop(rightNode, { x: 290, y: 104 }, 'right'), 'child-right');
  // Top edge strip -> sibling above
  assert.equal(dragDrop.classifyDirectNodeDrop(rightNode, { x: 230, y: 104 }, 'right'), 'top');
  // Bottom edge strip -> sibling below
  assert.equal(dragDrop.classifyDirectNodeDrop(rightNode, { x: 230, y: 136 }, 'right'), 'down');

  // Left-side node mirrors symmetrically
  const leftNode = { box: { x: 50, y: 100, width: 100, height: 40 }, direct: 'left', isRoot: false };
  assert.equal(dragDrop.classifyDirectNodeDrop(leftNode, { x: 100, y: 120 }, 'left'), 'child-left');
  assert.equal(dragDrop.classifyDirectNodeDrop(leftNode, { x: 60, y: 104 }, 'left'), 'child-left');
  assert.equal(dragDrop.classifyDirectNodeDrop(leftNode, { x: 110, y: 104 }, 'left'), 'top');
  assert.equal(dragDrop.classifyDirectNodeDrop(leftNode, { x: 110, y: 136 }, 'left'), 'down');

  // Org chart (down) uses left/right edges for siblings and center/bottom for child
  const downNode = { box: { x: 200, y: 200, width: 100, height: 40 }, direct: 'down', isRoot: false };
  assert.equal(dragDrop.classifyDirectNodeDrop(downNode, { x: 250, y: 220 }, 'down'), 'child-down');
  assert.equal(dragDrop.classifyDirectNodeDrop(downNode, { x: 210, y: 215 }, 'down'), 'left');
  assert.equal(dragDrop.classifyDirectNodeDrop(downNode, { x: 290, y: 215 }, 'down'), 'right');
  assert.equal(dragDrop.classifyDirectNodeDrop(downNode, { x: 210, y: 236 }, 'down'), 'child-down');

  // Root never drops as sibling
  const rootNode = { box: { x: 0, y: 100, width: 120, height: 44 }, direct: '', isRoot: true };
  assert.equal(dragDrop.classifyDirectNodeDrop(rootNode, { x: 10, y: 102 }, 'right'), 'child-right');
  assert.equal(dragDrop.classifyDirectNodeDrop(rootNode, { x: 20, y: 120 }, 'mindmap'), 'child-left');
  assert.equal(dragDrop.classifyDirectNodeDrop(rootNode, { x: 100, y: 120 }, 'mindmap'), 'child-right');
  assert.equal(dragDrop.classifyDirectNodeDrop(rootNode, { x: 60, y: 120 }, 'down'), 'child-down');
});

test('resolveDropTarget snaps cleanly to sibling gaps, outer child zones, and cancels far away', () => {
  const root = { id: 'root', box: { x: 0, y: 120, width: 100, height: 40 }, direct: '', isRoot: true };
  const a = {
    id: 'a',
    box: { x: 180, y: 80, width: 100, height: 32 },
    direct: 'right',
    isRoot: false,
    parentId: 'root',
    parentBox: root.box,
    nextSiblingBox: { x: 180, y: 140, width: 100, height: 32 }
  };
  const b = {
    id: 'b',
    box: { x: 180, y: 140, width: 100, height: 32 },
    direct: 'right',
    isRoot: false,
    parentId: 'root',
    parentBox: root.box,
    prevSiblingBox: a.box
  };
  const candidates = [root, a, b];

  // Whitespace gap between A (bottom=112) and B (top=140): y=120 is closer to A -> down of A
  const gapNearA = dragDrop.resolveDropTarget(candidates, { x: 220, y: 120 }, 'right');
  assert.equal(gapNearA.targetId, 'a');
  assert.equal(gapNearA.type, 'down');
  assert.equal(gapNearA.directHit, false);

  // Whitespace gap closer to B: y=132 -> top of B
  const gapNearB = dragDrop.resolveDropTarget(candidates, { x: 220, y: 132 }, 'right');
  assert.equal(gapNearB.targetId, 'b');
  assert.equal(gapNearB.type, 'top');

  // Empty whitespace to the right of B -> child-right of B
  const rightOfB = dragDrop.resolveDropTarget(candidates, { x: 320, y: 156 }, 'right');
  assert.equal(rightOfB.targetId, 'b');
  assert.equal(rightOfB.type, 'child-right');
  assert.equal(rightOfB.directHit, false);

  // Far away in empty canvas -> null (safe cancel)
  assert.equal(dragDrop.resolveDropTarget(candidates, { x: 800, y: 800 }, 'right'), null);
});

test('computeDragPreviewGeometry renders parent-connected sibling slot in midpoint gap and child ghost pill beside target', () => {
  const parentBox = { x: 0, y: 120, width: 100, height: 40 };
  const aBox = { x: 180, y: 80, width: 100, height: 32 };
  const bBox = { x: 180, y: 140, width: 100, height: 32 };
  const bCand = {
    id: 'b',
    box: bBox,
    direct: 'right',
    isRoot: false,
    parentId: 'root',
    parentBox,
    prevSiblingBox: aBox
  };

  // Sibling top of B sits centered at midpoint (112 + 140) / 2 = 126
  const sib = dragDrop.computeDragPreviewGeometry(bCand, 'top');
  assert.equal(sib.mode, 'sibling');
  assert.equal(sib.anchorDot.y, 126);
  assert.equal(sib.anchorDot.x, 180);
  assert.ok(sib.curvePath.startsWith('M 100 140 C '), 'curve originates from parent right center');

  // Child-right of B without children sprouts horizontally from B's right center
  const child = dragDrop.computeDragPreviewGeometry(bCand, 'child-right');
  assert.equal(child.mode, 'child');
  assert.ok(child.ghostBox.x > bBox.x + bBox.width);
  assert.ok(child.curvePath.startsWith('M 280 156 C '));

  // Child-right when B already has children places ghost below last child
  const childAfterLast = dragDrop.computeDragPreviewGeometry(
    { ...bCand, lastChildBox: { x: 320, y: 180, width: 90, height: 30 } },
    'child-right'
  );
  assert.equal(childAfterLast.ghostBox.y, 220);
});

test('MindMap appDragover hides legacy triangle indicator and appDrop executes whitespace sibling-gap drop', () => {
  class FakeNode {
    constructor(id, text, box, direct = 'right') {
      this.data = { id, text, isRoot: id === 'root' };
      this._box = box;
      this.direct = direct;
      this.children = [];
      this.isExpand = true;
      this.containEl = { classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(...cs) { cs.forEach(c => this._s.delete(c)); }, contains(c) { return this._s.has(c); } } };
      this.contentEl = { getBoundingClientRect: () => ({ left: box.x, top: box.y, width: box.width, height: box.height }) };
    }
    getId() { return this.data.id; }
    getBox() { return this._box; }
    isShow() { return true; }
    addChild(n) { this.children.push(n); n.parent = this; }
  }

  const MindMap = load('src/mindmap/mindmap.ts', {
    './layout-config': layoutConfig,
    './drag-drop': dragDrop,
    './selection': selection,
    'obsidian': { Notice: class {}, Platform: { isDesktop: true } },
    'src/lang/helpers': { t: x => x }
  }).default;

  const map = Object.create(MindMap.prototype);
  const executed = [];
  Object.assign(map, {
    drag: true,
    mindScale: 100,
    setting: { layoutDirect: 'right' },
    _indicateDom: { style: { display: 'block' } },
    _menuDom: { style: { display: 'none' } },
    contentEL: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
      querySelector: () => null,
      querySelectorAll: () => []
    },
    containerEL: {},
    execute(name, data) { executed.push({ name, data }); }
  });

  const root = new FakeNode('root', 'Root', { x: 0, y: 120, width: 100, height: 40 }, '');
  const a = new FakeNode('a', 'A', { x: 180, y: 80, width: 100, height: 32 }, 'right');
  const b = new FakeNode('b', 'B', { x: 180, y: 140, width: 100, height: 32 }, 'right');
  const c = new FakeNode('c', 'C', { x: 180, y: 200, width: 100, height: 32 }, 'right');
  root.addChild(a); root.addChild(b); root.addChild(c);
  map.root = root;
  map._dragNodes = [c];
  map._dragNode = c;

  // Hover in empty whitespace gap between A (y=80..112) and B (y=140..172) at y=132
  const gapEvt = {
    target: { closest: () => null },
    clientX: 220,
    clientY: 132,
    preventDefault() {},
    stopPropagation() {}
  };
  map.appDragover(gapEvt);
  assert.equal(map._indicateDom.style.display, 'none', 'legacy triangle indicator must stay hidden');
  assert.equal(map._dragTargetNode, b);
  assert.equal(map._dragType, 'top');
  assert.equal(b.containEl.classList.contains('mm-drop-child'), false, 'sibling drop must not highlight target as child');

  // Drop in that whitespace gap executes moveNodes above B
  map.appDrop({ ...gapEvt, dataTransfer: { files: [] } });
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, 'moveNodes');
  assert.equal(executed[0].data.dropNode, b);
  assert.equal(executed[0].data.type, 'top');
});
