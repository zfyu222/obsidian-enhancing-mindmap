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

const layoutConfig = load('src/mindmap/layout-config.ts');
const styles = load('src/nodeStyles.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMarkdown = load('src/summary/markdown.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
const relationsModel = load('src/relations/model.ts');
const pagesModel = load('src/pages/model.ts');
const documentModule = load('src/pages/document.ts', {
  '../relations/model': relationsModel,
  '../summary/markdown': summaryMarkdown,
  '../mindmap/layout-config': layoutConfig,
  './model': pagesModel
});
const selection = load('src/mindmap/selection.ts');
const graftsModel = load('src/grafts/model.ts');
const clipboard = load('src/mindmap/clipboard.ts', { './selection': selection, '../grafts/model': graftsModel });
const serialize = require('./pages-serialize.cjs');

let seq = 0;
const uuid = () => `id-${++seq}`;

class Node {
  constructor(data, map) {
    this.data = data;
    this.mindmap = map;
    this.children = [];
    this.isExpand = data.expanded !== false;
    this.containEl = {
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        _set: new Set(),
        add(...names) { names.forEach(n => this._set.add(n)); },
        remove(...names) { names.forEach(n => this._set.delete(n)); },
        toggle(n, force) { const on = force === undefined ? !this._set.has(n) : !!force; if (on) this._set.add(n); else this._set.delete(n); return on; },
        contains(n) { return this._set.has(n); }
      },
      setAttribute() {},
      remove() {},
      focus() {},
      title: ''
    };
    this.contentEl = {};
    this._barDom = { style: {} };
    this._x = 0;
    this._y = 0;
    this._w = 80;
    this._h = 30;
  }
  getId() { return this.data.id; }
  getLevel() { return this.parent ? this.parent.getLevel() + 1 : 0; }
  isLeaf() { return !this.children.length; }
  isShow() { return !this.isHide; }
  show() { this.isHide = false; }
  hide() { this.isHide = true; }
  getPosition() { return { x: this._x, y: this._y }; }
  getDimensions() { return { x: this._w, y: this._h }; }
  setPosition(x, y) { this._x = x; this._y = y; }
  move(dx, dy) { this._x += dx; this._y += dy; }
  getBox() { return { x: this._x, y: this._y, width: this._w, height: this._h }; }
  getCBox() { return this.getBox(); }
  getShowNodeList() {
    const list = [];
    const walk = node => {
      if (!node.isShow()) return;
      list.push(node);
      if (node.isExpand) node.children.forEach(walk);
    };
    walk(this);
    return list;
  }
  getSiblings() { return this.parent ? this.parent.children.filter(c => c !== this) : []; }
  getChildren() { return this.children; }
  refreshBox() {}
  clearCacheData() { this.boundingRect = null; }
  select(preserve = false) {
    if (!preserve) this.mindmap.setSelectedNodes([this]);
    this.mindmap.selectNode = this;
  }
  unSelect() {}
  cancelEdit() { this.data.isEdit = false; }
  addChild(n, index = -1) {
    this.children.splice(index < 0 ? this.children.length : index, 0, n);
    n.parent = this;
  }
  expand() {
    if (this.virtualSource) this.mindmap.grafts?.rememberExpansion(this, true);
    this.isExpand = true;
    const show = n => {
      n.show();
      if (n.isExpand) n.children.forEach(show);
    };
    show(this);
  }
  collapse() {
    if (this.virtualSource) this.mindmap.grafts?.rememberExpansion(this, false);
    this.isExpand = false;
    const hide = n => {
      n.hide();
      if (n.isExpand) n.children.forEach(hide);
    };
    this.children.forEach(hide);
  }
}

const commands = load('src/mindmap/Cmds.ts', {
  './selection': selection,
  './INode': { default: Node },
  './layout-config': layoutConfig
});
const History = load('src/mindmap/History.ts').default;
const Exec = load('src/mindmap/Execute.ts', {
  './History': { default: History },
  './Cmds': commands,
  './INode': { default: Node },
  '../MindMapView': { uuid },
  '../lang/helpers': { t: x => x }
}).default;
const Summaries = load('src/summary/manager.ts', {
  './markdown': summaryMarkdown,
  '../mindmap/INode': { default: Node },
  '../nodeStyles': styles,
  'obsidian': { Notice: class {} },
  '../MindMapView': { uuid },
  '../lang/helpers': { t: x => x }
}).default;
const Grafts = load('src/grafts/manager.ts', {
  './model': graftsModel,
  '../mindmap/INode': { default: Node },
  '../mindmap/Cmds': commands,
  '../nodeStyles': styles,
  'obsidian': { Notice: class {} },
  '../MindMapView': { uuid },
  '../lang/helpers': { t: x => x }
}).default;
const Layout = load('src/mindmap/Layout.ts', {
  './INode': { default: Node },
  'randomcolor': () => '#888888',
  '../nodeStyles': styles,
  './layout-config': layoutConfig
}).default;
const MindMap = load('src/mindmap/mindmap.ts', {
  '../nodeStyles': styles,
  './StyleNodes': { default: class {}, ChangeNodeStyle: class {} },
  './Cmds': commands,
  './layout-config': layoutConfig,
  './Layout': { default: Layout },
  '../pages/serialize': serialize,
  './selection': selection,
  './clipboard': clipboard,
  '../MindMapView': { uuid },
  'obsidian': { Notice: class {}, Platform: {} },
  'src/lang/helpers': { t: x => x }
}).default;

function makeSvgGroup() {
  const pathObj = { stroke() { return pathObj; }, fill() { return pathObj; }, plot() { return pathObj; }, addClass() { return pathObj; }, node: { setAttribute() {}, addEventListener() {} } };
  return { clear() {}, path() { return pathObj; }, line() { return pathObj; } };
}

function createMap(defaultDirect = 'mindmap', pageDirect = undefined) {
  const map = Object.create(MindMap.prototype);
  let changeCount = 0;
  let toolbarCount = 0;
  Object.assign(map, {
    exec: new Exec(),
    setting: { headLevel: 2, layoutDirect: defaultDirect, nodeStylePresets: [], defaultNodeStyle: {} },
    pageLayoutDirect: pageDirect,
    layoutPreserved: '',
    selectedNodes: [],
    mindScale: 100,
    colors: ['#e53935', '#1e88e5', '#43a047', '#fb8c00'],
    _menuDom: { style: {} },
    contentEL: { style: {}, contains() { return false; }, appendChild() {} },
    containerEL: { clientWidth: 800, clientHeight: 600, scrollTop: 0, scrollLeft: 0 },
    appEl: { style: {}, focus() {}, addEventListener() {} },
    edgeGroup: { group: makeSvgGroup },
    emit(name) {
      if (name === 'mindMapChange' && !this.summaryTransaction) changeCount++;
      if (name === 'toolbarChange') toolbarCount++;
      if (name === 'renderEditNode' && !this.summaryTransaction) this.refresh();
    },
    getBoundingRect(list) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      list.forEach(n => {
        const b = n.getBox();
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.width);
        maxY = Math.max(maxY, b.y + b.height);
      });
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY, right: maxX, bottom: maxY };
    },
    refresh() {
      if (this.summaryTransaction) return;
      const run = () => { this.layout(); this.summaries?.layout(); };
      if (this.grafts) this.grafts.withTrees(run); else run();
    }
  });
  map.root = new Node({ id: 'root', text: 'Root', isRoot: true }, map);
  map.root.setPosition(1000, 1000);
  map.summaries = new Summaries(map);
  map.grafts = new Grafts(map);
  const add = (id, text, parent = map.root) => {
    const node = new Node({ id, text }, map);
    parent.addChild(node);
    return node;
  };
  const a = add('a', 'Branch A');
  const a1 = add('a1', 'Leaf A1', a);
  const b = add('b', 'Branch B');
  const b1 = add('b1', 'Leaf B1', b);
  const c = add('c', 'Branch C');
  const d = add('d', 'Branch D');
  map.layout();
  return { map, a, a1, b, b1, c, d, changes: () => changeCount, toolbars: () => toolbarCount };
}

test('layout direction parsing and label mapping cover the supported modes', () => {
  assert.deepEqual(Array.from(layoutConfig.LAYOUT_DIRECTIONS), ['mindmap', 'right', 'left', 'clockwise', 'down', 'timeline', 'fishbone']);
  assert.equal(layoutConfig.parseLayoutDirection('mindmap'), 'mindmap');
  assert.equal(layoutConfig.parseLayoutDirection('mind map'), 'mindmap');
  assert.equal(layoutConfig.parseLayoutDirection('right'), 'right');
  assert.equal(layoutConfig.parseLayoutDirection('left'), 'left');
  assert.equal(layoutConfig.parseLayoutDirection('clockwise'), 'clockwise');
  assert.equal(layoutConfig.DEFAULT_LAYOUT_DIRECTION, 'right');
  assert.equal(layoutConfig.parseLayoutDirection('orgchart'), undefined);
  assert.equal(layoutConfig.normalizeLayoutDirection('unknown'), 'right');
  assert.equal(layoutConfig.normalizeLayoutDirection(undefined), 'right');
  assert.equal(layoutConfig.normalizeLayoutDirection(''), 'right');
  assert.equal(layoutConfig.layoutDirectionLabelKey('right'), 'Right');
  assert.equal(layoutConfig.layoutDirectionLabelKey('mindmap'), 'Centered');
});

test('resolveLoadedLayoutDirect defaults to right, migrates legacy mindmap default once, and preserves explicit choices', () => {
  const plain = value => ({ layoutDirect: value.layoutDirect, migrated: value.migrated });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect(null)), { layoutDirect: 'right', migrated: false });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({ layoutDirect: 'mindmap' })), { layoutDirect: 'right', migrated: true });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({ layoutDirect: 'mind map' })), { layoutDirect: 'right', migrated: true });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({})), { layoutDirect: 'right', migrated: false });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({ layoutDirect: 'left' })), { layoutDirect: 'left', migrated: true });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({ layoutDirect: 'mindmap', layoutDirectMigratedToRight: true })), { layoutDirect: 'mindmap', migrated: false });
  assert.deepEqual(plain(layoutConfig.resolveLoadedLayoutDirect({ layoutDirect: 'right', layoutDirectMigratedToRight: true })), { layoutDirect: 'right', migrated: false });
});

test('per-page layout metadata round-trips independently and keeps clean single-page files untouched', () => {
  const plain = '# Root\n- A\n- B';
  const docPlain = new documentModule.PageDocument(plain);
  assert.equal(docPlain.pages[0].layoutDirect, undefined);
  assert.equal(docPlain.compose(''), plain);

  docPlain.capture(docPlain.pages[0].meta.id, {
    tree: plain,
    relationsMarkdown: '',
    summariesMarkdown: '',
    layoutMarkdown: layoutConfig.layoutMarkdown('right'),
    relations: { entries: [], preserved: '', raw: '' },
    summaries: { entries: [], preserved: '', raw: '' },
    layout: { direct: 'right', preserved: '', raw: '' },
    layoutDirect: 'right'
  });
  const savedRight = docPlain.compose('');
  assert.equal(savedRight, '# Root\n- A\n- B\n\n<!-- mm:layout {"version":1,"direct":"right"} -->');

  const reopened = new documentModule.PageDocument(savedRight);
  assert.equal(reopened.marked, false);
  assert.equal(reopened.pages[0].layoutDirect, 'right');
  assert.equal(reopened.pages[0].tree, plain);

  // Resetting to follow default removes the metadata comment completely.
  reopened.capture(reopened.pages[0].meta.id, {
    tree: plain,
    relationsMarkdown: '',
    summariesMarkdown: '',
    layoutMarkdown: layoutConfig.layoutMarkdown(undefined),
    relations: { entries: [], preserved: '', raw: '' },
    summaries: { entries: [], preserved: '', raw: '' },
    layout: { direct: undefined, preserved: '', raw: '' },
    layoutDirect: undefined
  });
  assert.equal(reopened.compose(''), plain);

  // Multi-page notes keep distinct layouts per page and ignore fenced literal comments.
  const multi = [
    '<!-- mm:page {"id":"pg-1","name":"One"} -->',
    '# One',
    '```md',
    '<!-- mm:layout {"version":1,"direct":"left"} -->',
    '```',
    '<!-- mm:layout {"version":1,"direct":"right"} -->',
    '<!-- mm:page {"id":"pg-2","name":"Two"} -->',
    '# Two',
    '<!-- mm:layout {"version":1,"direct":"clockwise"} -->',
    '<!-- mm:page {"id":"pg-3","name":"Three"} -->',
    '# Three'
  ].join('\n');
  const multiDoc = new documentModule.PageDocument(multi);
  assert.equal(multiDoc.pages[0].layoutDirect, 'right');
  assert.ok(multiDoc.pages[0].tree.includes('<!-- mm:layout {"version":1,"direct":"left"} -->'));
  assert.equal(multiDoc.pages[1].layoutDirect, 'clockwise');
  assert.equal(multiDoc.pages[2].layoutDirect, undefined);

  // Malformed or future layout metadata is preserved verbatim without guessing.
  const damaged = new documentModule.PageDocument('# Root\n<!-- mm:layout {"version":2,"direct":"tree"} -->');
  assert.equal(damaged.pages[0].layoutDirect, undefined);
  assert.ok(damaged.pages[0].layout.preserved.includes('"version":2'));
});

test('effectiveLayoutDirect defaults to right when setting is empty, uses per-map override when set, and follows global default otherwise', () => {
  const emptyDefault = createMap('');
  assert.equal(emptyDefault.map.effectiveLayoutDirect(), 'right');
  assert.ok([emptyDefault.a, emptyDefault.b, emptyDefault.c, emptyDefault.d].every(n => n.direct === 'right' && n.getPosition().x > emptyDefault.map.root.getPosition().x));

  const { map, a, b, c, d, changes } = createMap('mindmap');
  assert.equal(map.effectiveLayoutDirect(), 'mindmap');
  assert.equal(a.direct, 'right');
  assert.equal(c.direct, 'left');

  // Changing global default updates a map following default.
  map.setting.layoutDirect = 'right';
  map.refresh();
  assert.equal(map.effectiveLayoutDirect(), 'right');
  assert.ok([a, b, c, d].every(n => n.direct === 'right' && n.getPosition().x > map.root.getPosition().x));

  // Explicit per-map override isolates this map from global default changes and is undoable.
  map.setLayoutDirect('left');
  assert.equal(map.pageLayoutDirect, 'left');
  assert.equal(map.effectiveLayoutDirect(), 'left');
  assert.equal(changes(), 1);
  assert.ok([a, b, c, d].every(n => n.direct === 'left' && n.getPosition().x < map.root.getPosition().x));

  map.setting.layoutDirect = 'clockwise';
  map.refresh();
  assert.equal(map.effectiveLayoutDirect(), 'left');

  map.undo();
  assert.equal(map.pageLayoutDirect, undefined);
  assert.equal(map.effectiveLayoutDirect(), 'clockwise');
  assert.equal(a.direct, 'right');
  assert.equal(d.direct, 'left');

  map.redo();
  assert.equal(map.pageLayoutDirect, 'left');
  assert.ok([a, b, c, d].every(n => n.direct === 'left'));
});

test('expandAllNodes and collapseAllNodes toggle main, summary and graft branches with view-only undo', () => {
  const { map, a, a1, b, b1, changes } = createMap('right');
  // Add a summary with nested child and a graft mirror under b.
  const sumRoot = map.summaries.createTree({ id: 'sum-1', text: 'Summary', expanded: true, children: [{ id: 'sum-c', text: 'Detail', children: [] }] }, 'sum-1');
  map.summaries.items.push({ id: 'sum-1', memberIds: ['a'], root: sumRoot, side: 'right' });
  a.data.summaryMember = true;
  map.grafts.load([{ id: 'g-1', source: 'a', target: 'b' }]);
  map.refresh();

  assert.equal(map.canCollapseAllNodes(), true);
  assert.equal(map.canExpandAllNodes(), false);

  a1.select();
  const baseChanges = changes();
  map.collapseAllNodes();
  assert.equal(changes(), baseChanges, 'collapseAllNodes is view-only and does not save markdown');
  assert.equal(map.root.isExpand, true);
  assert.equal(a.isExpand, false);
  assert.equal(b.isExpand, false);
  assert.equal(a1.isShow(), false);
  assert.equal(map.selectNode, a, 'selection moves to nearest visible ancestor when hidden');
  assert.equal(map.canExpandAllNodes(), true);
  assert.equal(map.canCollapseAllNodes(), false);

  map.undo();
  assert.equal(a.isExpand, true);
  assert.equal(b.isExpand, true);
  assert.equal(a1.isShow(), true);
  assert.equal(map.selectNode, a1);

  // Collapse one branch and a nested graft/summary node, then expand all.
  a.collapse();
  sumRoot.collapse();
  const mirror = map.grafts.roots[0].node;
  mirror.collapse();
  map.refresh();
  assert.equal(map.canExpandAllNodes(), true);

  map.expandAllNodes();
  assert.equal(changes(), baseChanges, 'expandAllNodes is view-only and does not save markdown');
  assert.equal(a.isExpand, true);
  assert.equal(sumRoot.isExpand, true);
  assert.equal(mirror.isExpand, true);
  assert.equal(a1.isShow(), true);

  map.undo();
  assert.equal(a.isExpand, false);
  assert.equal(sumRoot.isExpand, false);
  assert.equal(mirror.isExpand, false);
});
