const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, deps = {}, globals = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: id => deps[id] || {},
    console,
    setTimeout,
    clearTimeout,
    ...globals
  });
  return module.exports;
}

const layoutConfig = load('src/mindmap/layout-config.ts');
const styles = load('src/nodeStyles.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMarkdown = load('src/summary/markdown.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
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
    this.isHide = false;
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

function createMap() {
  const map = Object.create(MindMap.prototype);
  let changeCount = 0;
  let toolbarCount = 0;
  Object.assign(map, {
    exec: new Exec(),
    setting: { headLevel: 2, layoutDirect: 'right', nodeStylePresets: [], defaultNodeStyle: {} },
    pageLayoutDirect: undefined,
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
  return { map, add, changes: () => changeCount, toolbars: () => toolbarCount };
}

test('getNodeExpansionMetrics handles leaf, collapsed, partial asymmetric, main root, summary root, and graft nodes', () => {
  const { map, add } = createMap();
  const a = add('a', 'A');
  const a1 = add('a1', 'A1', a);
  const a11 = add('a11', 'A11', a1);
  const a111 = add('a111', 'A111', a11);
  const a2 = add('a2', 'A2', a); // shallow leaf sibling

  // Leaf node
  assert.deepEqual({ ...map.getNodeExpansionMetrics(a2) }, {
    hasChildren: false,
    maxDepth: 0,
    maxVisibleDepth: 0,
    maxExpandableSteps: 0,
    maxCollapsibleSteps: 0
  });

  // Fully expanded subtree (a -> a1 -> a11 -> a111 = depth 3)
  map.refresh();
  assert.deepEqual({ ...map.getNodeExpansionMetrics(a) }, {
    hasChildren: true,
    maxDepth: 3,
    maxVisibleDepth: 3,
    maxExpandableSteps: 0,
    maxCollapsibleSteps: 3
  });
  // Main root depth is 4, minDepth is 1 so maxCollapsibleSteps is 3
  assert.deepEqual({ ...map.getNodeExpansionMetrics(map.root) }, {
    hasChildren: true,
    maxDepth: 4,
    maxVisibleDepth: 4,
    maxExpandableSteps: 0,
    maxCollapsibleSteps: 3
  });

  // Collapse a: all 3 steps expandable, 0 collapsible
  a.collapse();
  map.refresh();
  assert.deepEqual({ ...map.getNodeExpansionMetrics(a) }, {
    hasChildren: true,
    maxDepth: 3,
    maxVisibleDepth: 0,
    maxExpandableSteps: 3,
    maxCollapsibleSteps: 0
  });
  // Main root sees a (depth 1) visible and collapsed frontier under a with height 3
  assert.deepEqual({ ...map.getNodeExpansionMetrics(map.root) }, {
    hasChildren: true,
    maxDepth: 4,
    maxVisibleDepth: 1,
    maxExpandableSteps: 3,
    maxCollapsibleSteps: 0
  });

  // Partial asymmetric: a expanded, a1 collapsed, a2 leaf
  a.expand();
  a1.collapse();
  map.refresh();
  assert.deepEqual({ ...map.getNodeExpansionMetrics(a) }, {
    hasChildren: true,
    maxDepth: 3,
    maxVisibleDepth: 1,
    maxExpandableSteps: 2,
    maxCollapsibleSteps: 1
  });

  // Summary root can collapse itself (minDepth = 0)
  const sumRoot = map.summaries.createTree({
    id: 'sum-1',
    text: 'Summary',
    expanded: true,
    children: [{ id: 'sum-c', text: 'SC', children: [{ id: 'sum-gc', text: 'SGC', children: [] }] }]
  }, 'sum-1');
  map.summaries.items.push({ id: 'sum-1', memberIds: ['a'], root: sumRoot, side: 'right' });
  a.data.summaryMember = true;
  map.refresh();
  assert.deepEqual({ ...map.getNodeExpansionMetrics(sumRoot) }, {
    hasChildren: true,
    maxDepth: 2,
    maxVisibleDepth: 2,
    maxExpandableSteps: 0,
    maxCollapsibleSteps: 2
  });

  // Graft virtual branch counts as expandable child on target
  const b = add('b', 'B');
  map.grafts.load([{ id: 'g-1', source: 'a11', target: 'b' }]);
  map.refresh();
  const bMetrics = map.getNodeExpansionMetrics(b);
  assert.equal(bMetrics.hasChildren, true);
  assert.equal(bMetrics.maxDepth, 2); // b -> virtual(a11) -> virtual(a111)
  assert.equal(bMetrics.maxCollapsibleSteps, 2);
});

test('expandNodeChildrenLevels expands 1/2/all levels cleanly without leaking deeper descendants, supports view-only undo/redo, summary and graft branches', () => {
  const { map, add, changes } = createMap();
  const a = add('a', 'A');
  const a1 = add('a1', 'A1', a);
  const a11 = add('a11', 'A11', a1);
  const a111 = add('a111', 'A111', a11);
  const a2 = add('a2', 'A2', a);
  const a21 = add('a21', 'A21', a2);

  // Collapse ONLY a while descendants still have isExpand = true
  a.collapse();
  map.refresh();
  assert.equal(a1.isExpand, true);
  assert.equal(a11.isExpand, true);
  assert.equal(a1.isShow(), false);

  const baseChanges = changes();
  // Expand 1 level: a opens, a1 and a2 become visible BUT collapsed so grandchildren do NOT leak
  assert.equal(map.expandNodeChildrenLevels(a, 1), true);
  assert.equal(changes(), baseChanges, 'view-only: no markdown save triggered');
  assert.equal(a.isExpand, true);
  assert.equal(a1.isExpand, false);
  assert.equal(a2.isExpand, false);
  assert.equal(a1.isShow(), true);
  assert.equal(a2.isShow(), true);
  assert.equal(a11.isShow(), false);
  assert.equal(a21.isShow(), false);
  assert.equal(a111.isShow(), false);

  // Undo restores exact prior state: a collapsed, a1/a11 still isExpand=true internally, all hidden
  map.undo();
  assert.equal(a.isExpand, false);
  assert.equal(a1.isExpand, true);
  assert.equal(a2.isExpand, true);
  assert.equal(a1.isShow(), false);
  assert.equal(a11.isShow(), false);
  assert.equal(a111.isShow(), false);

  // Redo re-applies expand 1 level cleanly
  map.redo();
  assert.equal(a.isExpand, true);
  assert.equal(a1.isExpand, false);
  assert.equal(a1.isShow(), true);
  assert.equal(a11.isShow(), false);

  // Incremental +1 from partial state (a1 and a2 are frontiers)
  assert.equal(map.expandNodeChildrenLevels(a, 1), true);
  assert.equal(a1.isExpand, true);
  assert.equal(a2.isExpand, true);
  assert.equal(a11.isExpand, false);
  assert.equal(a11.isShow(), true);
  assert.equal(a21.isShow(), true);
  assert.equal(a111.isShow(), false);

  // Expand all from current state
  assert.equal(map.expandNodeChildrenLevels(a), true);
  assert.equal(a11.isExpand, true);
  assert.equal(a111.isShow(), true);
  assert.equal(map.expandNodeChildrenLevels(a, 1), false);

  // Undo twice returns to after first expand(1)
  map.undo();
  assert.equal(a11.isExpand, false);
  assert.equal(a111.isShow(), false);
  map.undo();
  assert.equal(a1.isExpand, false);
  assert.equal(a11.isShow(), false);

  // Summary subtree & graft mirror expand + undo
  const sumRoot = map.summaries.createTree({
    id: 'sum-1',
    text: 'Summary',
    expanded: true,
    children: [{ id: 'sum-c', text: 'SC', children: [{ id: 'sum-gc', text: 'SGC', children: [] }] }]
  }, 'sum-1');
  map.summaries.items.push({ id: 'sum-1', memberIds: ['a'], root: sumRoot, side: 'right' });
  a.data.summaryMember = true;
  sumRoot.collapse();
  map.refresh();
  assert.equal(map.expandNodeChildrenLevels(sumRoot, 1), true);
  assert.equal(sumRoot.isExpand, true);
  assert.equal(sumRoot.children[0].isExpand, false);
  assert.equal(sumRoot.children[0].isShow(), true);
  assert.equal(sumRoot.children[0].children[0].isShow(), false);
  map.undo();
  assert.equal(sumRoot.isExpand, false);
  assert.equal(sumRoot.children[0].isShow(), false);

  // Graft virtual branch
  const b = add('b', 'B');
  map.grafts.load([{ id: 'g-1', source: 'a1', target: 'b' }]);
  b.collapse();
  map.refresh();
  assert.equal(map.expandNodeChildrenLevels(b, 1), true);
  assert.equal(b.isExpand, true);
  const mirrorRoot = map.grafts.roots[0].node;
  assert.equal(mirrorRoot.isExpand, false);
  assert.equal(mirrorRoot.isShow(), true);
  map.undo();
  assert.equal(b.isExpand, false);
});

test('collapseNodeChildrenLevels peels 1/2/all levels, handles asymmetric leaves, protects main root, and preserves untouched collapsed branches', () => {
  const { map, add, changes } = createMap();
  const a = add('a', 'A');
  const a1 = add('a1', 'A1', a);
  const a11 = add('a11', 'A11', a1);
  const a111 = add('a111', 'A111', a11);
  const a2 = add('a2', 'A2', a); // shallow leaf
  const a3 = add('a3', 'A3', a);
  const a31 = add('a31', 'A31', a3);
  a3.collapse(); // pre-collapsed sub-branch
  map.refresh();

  const baseChanges = changes();
  // Peel 1 level from a (maxVisibleDepth = 3 -> targetDepth = 2 -> collapse a11 only, NOT a or a1)
  assert.equal(map.collapseNodeChildrenLevels(a, 1), true);
  assert.equal(changes(), baseChanges);
  assert.equal(a.isExpand, true);
  assert.equal(a1.isExpand, true);
  assert.equal(a11.isExpand, false);
  assert.equal(a2.isShow(), true);
  assert.equal(a111.isShow(), false);
  assert.equal(a3.isExpand, false, 'untouched collapsed branch stays collapsed');
  assert.equal(a31.isShow(), false);

  // Peel 2 levels from a (maxVisibleDepth = 2 -> targetDepth = 0 -> collapses a and a1)
  assert.equal(map.collapseNodeChildrenLevels(a, 2), true);
  assert.equal(a.isExpand, false);
  assert.equal(a1.isExpand, false);
  assert.equal(a3.isExpand, false);
  assert.equal(a31.isShow(), false);

  // Undo restores exact prior state including untouched a3 remaining collapsed
  map.undo();
  assert.equal(a.isExpand, true);
  assert.equal(a1.isExpand, true);
  assert.equal(a11.isExpand, false);
  assert.equal(a3.isExpand, false);
  assert.equal(a31.isShow(), false);

  // Undo again restores a11 expanded while a3 stays collapsed
  map.undo();
  assert.equal(a11.isExpand, true);
  assert.equal(a111.isShow(), true);
  assert.equal(a3.isExpand, false);
  assert.equal(a31.isShow(), false);

  // Main root collapse all keeps root expanded (minDepth = 1)
  assert.equal(map.collapseNodeChildrenLevels(map.root), true);
  assert.equal(map.root.isExpand, true);
  assert.equal(a.isExpand, false);
  assert.equal(a.isShow(), true);
  assert.equal(a1.isShow(), false);
  assert.equal(map.collapseNodeChildrenLevels(map.root, 1), false);
});

function createFakeDom() {
  const listeners = doc => (type, fn) => {
    doc._listeners[type] = doc._listeners[type] || [];
    doc._listeners[type].push(fn);
  };
  const makeEl = (tag, doc) => {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      _innerText: undefined,
      get innerText() {
        return this._innerText !== undefined
          ? this._innerText
          : this.children.map(c => c.innerText || c.textContent || '').join('');
      },
      set innerText(v) { this._innerText = v; },
      disabled: false,
      type: '',
      value: '',
      min: '',
      max: '',
      placeholder: '',
      children: [],
      dataset: {},
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      attributes: {},
      parentNode: null,
      ownerDocument: doc,
      _events: {},
      classList: {
        _set: new Set(),
        add(...ns) { ns.forEach(n => this._set.add(n)); },
        remove(...ns) { ns.forEach(n => this._set.delete(n)); },
        contains(n) { return this._set.has(n) || (el.className || '').split(/\s+/).includes(n); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k]; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      append(...nodes) { nodes.forEach(n => this.appendChild(n)); },
      remove() {
        if (this.parentNode) {
          this.parentNode.children = this.parentNode.children.filter(c => c !== this);
          this.parentNode = null;
        }
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some(c => c.contains(target));
      },
      closest(sel) {
        if (sel === '.mm-node' && this.classList.contains('mm-node')) return this;
        return this.parentNode?.closest ? this.parentNode.closest(sel) : null;
      },
      addEventListener(type, fn) {
        this._events[type] = this._events[type] || [];
        this._events[type].push(fn);
      },
      removeEventListener(type, fn) {
        this._events[type] = (this._events[type] || []).filter(f => f !== fn);
      },
      dispatch(type, evt = {}) {
        const event = {
          type,
          target: this,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          ...evt
        };
        (this._events[type] || []).forEach(fn => fn(event));
        return event;
      },
      getBoundingClientRect() {
        return { left: 100, top: 100, right: 280, bottom: 130, width: 180, height: 30 };
      },
      focus() { doc.activeElement = this; }
    };
    return el;
  };
  const doc = {
    _listeners: {},
    activeElement: null,
    documentElement: { clientWidth: 1280, clientHeight: 800 },
    createElement(tag) { return makeEl(tag, doc); },
    addEventListener(type, fn) { listeners(doc)(type, fn); },
    removeEventListener(type, fn) {
      doc._listeners[type] = (doc._listeners[type] || []).filter(f => f !== fn);
    }
  };
  doc.body = makeEl('body', doc);
  return doc;
}

function findAll(el, predicate, out = []) {
  if (predicate(el)) out.push(el);
  for (const child of el.children || []) findAll(child, predicate, out);
  return out;
}

test('TextFormatMenu shows expand/collapse N-level submenus only for single eligible nodes and supports custom N input', () => {
  const doc = createFakeDom();
  const unifiedMenu = load('src/mindmap/unified-menu.ts');
  const TextFormatMenu = load('src/mindmap/text-format.ts', {
    '../lang/helpers': { t: k => k },
    '../nodeStyles': styles,
    './style-clipboard': { styleClipboard: {} },
    './unified-menu': unifiedMenu
  }, {
    window: { getSelection: () => ({ rangeCount: 0, isCollapsed: true }) },
    document: doc
  }).default;

  const calls = [];
  let metrics = { hasChildren: false, maxDepth: 0, maxVisibleDepth: 0, maxExpandableSteps: 0, maxCollapsibleSteps: 0 };
  const makeMenuNode = (id) => {
    const containEl = doc.createElement('div');
    containEl.classList.add('mm-node');
    containEl.setAttribute('data-id', id);
    const contentEl = doc.createElement('div');
    containEl.appendChild(contentEl);
    return {
      data: { id, text: id, isEdit: false, isRoot: false },
      parent: {},
      children: [],
      isExpand: true,
      containEl,
      contentEl,
      getId: () => id
    };
  };
  const n1 = makeMenuNode('n1');
  const n2 = makeMenuNode('n2');
  let selected = [n1];
  const map = {
    isComposing: false,
    getNodeById: id => id === 'n1' ? n1 : n2,
    getSelectedNodes: () => selected,
    getSelectedRoots: () => selected,
    setSelectedNodes(nodes) { selected = nodes; },
    finishEditingForHistory() {},
    getNodeExpansionMetrics: () => metrics,
    expandNodeChildrenLevels: (node, levels) => calls.push(['expand', node.getId(), levels]),
    collapseNodeChildrenLevels: (node, levels) => calls.push(['collapse', node.getId(), levels])
  };
  const menu = new TextFormatMenu(map);
  const openOn = (node) => menu.show({ target: node.contentEl, clientX: 120, clientY: 120 });

  // 1. Leaf node: expand/collapse actions hidden
  assert.equal(openOn(n1), true);
  assert.equal(findAll(menu.element, e => e.dataset.mmAction === 'expand-children').length, 0);
  assert.equal(findAll(menu.element, e => e.dataset.mmAction === 'collapse-children').length, 0);
  menu.close();

  // 2. Multi-select: expand/collapse actions hidden
  metrics = { hasChildren: true, maxDepth: 4, maxVisibleDepth: 4, maxExpandableSteps: 0, maxCollapsibleSteps: 4 };
  selected = [n1, n2];
  assert.equal(openOn(n1), true);
  assert.equal(findAll(menu.element, e => e.dataset.mmAction === 'expand-children').length, 0);
  assert.equal(findAll(menu.element, e => e.dataset.mmAction === 'collapse-children').length, 0);
  menu.close();

  // 3. Single node, fully expanded 8 levels deep: expand disabled, collapse enabled with 1..6 + all + custom input
  selected = [n1];
  metrics = { hasChildren: true, maxDepth: 8, maxVisibleDepth: 8, maxExpandableSteps: 0, maxCollapsibleSteps: 8 };
  assert.equal(openOn(n1), true);
  const expandTrig = findAll(menu.element, e => e.dataset.mmAction === 'expand-children')[0];
  const collapseTrig = findAll(menu.element, e => e.dataset.mmAction === 'collapse-children')[0];
  assert.equal(expandTrig.disabled, true);
  assert.equal(collapseTrig.disabled, false);

  // Clicking disabled expand trigger does not open a submenu
  expandTrig.dispatch('click');
  assert.equal(findAll(doc.body, e => e.classList.contains('mm-text-format-submenu')).length, 0);

  // Opening collapse submenu shows 1..6, all, and custom input
  collapseTrig.dispatch('mouseenter');
  let sub = findAll(doc.body, e => e.classList.contains('mm-text-format-submenu'))[0];
  assert.ok(sub);
  assert.deepEqual(
    findAll(sub, e => e.dataset.mmLevel !== undefined).map(e => e.dataset.mmLevel),
    ['1', '2', '3', '4', '5', '6', 'all']
  );
  const customInput = findAll(sub, e => e.dataset.mmCustomLevel === 'collapse')[0];
  assert.ok(customInput);
  customInput.value = '7';
  customInput.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(calls, [['collapse', 'n1', 7]]);
  assert.equal(menu.element, undefined);

  // 4. Custom N via Apply button on expand submenu (maxExpandableSteps = 9)
  metrics = { hasChildren: true, maxDepth: 9, maxVisibleDepth: 0, maxExpandableSteps: 9, maxCollapsibleSteps: 0 };
  assert.equal(openOn(n1), true);
  const expTrig2 = findAll(menu.element, e => e.dataset.mmAction === 'expand-children')[0];
  const colTrig2 = findAll(menu.element, e => e.dataset.mmAction === 'collapse-children')[0];
  assert.equal(expTrig2.disabled, false);
  assert.equal(colTrig2.disabled, true);
  expTrig2.dispatch('click');
  sub = findAll(doc.body, e => e.classList.contains('mm-text-format-submenu'))[0];
  const expInput = findAll(sub, e => e.dataset.mmCustomLevel === 'expand')[0];
  expInput.value = '8';
  const applyBtn = findAll(sub, e => e.className === 'mm-menu-level-apply')[0];
  applyBtn.dispatch('click');
  assert.deepEqual(calls, [['collapse', 'n1', 7], ['expand', 'n1', 8]]);
  assert.equal(menu.element, undefined);

  // 4b. When maxSteps <= 6 (e.g. 3), no custom-N input is rendered and clicking quick item 2 runs expand(2)
  metrics = { hasChildren: true, maxDepth: 3, maxVisibleDepth: 0, maxExpandableSteps: 3, maxCollapsibleSteps: 0 };
  assert.equal(openOn(n1), true);
  const expTrigSmall = findAll(menu.element, e => e.dataset.mmAction === 'expand-children')[0];
  expTrigSmall.dispatch('mouseenter');
  sub = findAll(doc.body, e => e.classList.contains('mm-text-format-submenu'))[0];
  assert.equal(findAll(sub, e => e.dataset.mmCustomLevel !== undefined).length, 0);
  const level2Btn = findAll(sub, e => e.dataset.mmLevel === '2')[0];
  assert.ok(level2Btn);
  level2Btn.dispatch('click');
  assert.deepEqual(calls, [['collapse', 'n1', 7], ['expand', 'n1', 8], ['expand', 'n1', 2]]);
  assert.equal(menu.element, undefined);

  // 5. Text-selection edit mode hides node expand/collapse entries
  n1.data.isEdit = true;
  n1.contentEl.innerText = 'Hello world';
  doc.defaultView = {
    getSelection: () => ({
      rangeCount: 1,
      isCollapsed: false,
      getRangeAt: () => ({
        commonAncestorContainer: n1.contentEl,
        startContainer: n1.contentEl,
        startOffset: 0,
        endContainer: n1.contentEl,
        endOffset: 5
      })
    })
  };
  doc.createRange = () => {
    let endOff = 0;
    return {
      selectNodeContents() {},
      setEnd(_node, offset) { endOff = offset; },
      cloneContents() {
        const s = 'Hello world'.slice(0, endOff);
        return { textContent: s, innerText: s };
      },
      toString: () => 'Hello world'.slice(0, endOff)
    };
  };
  const EditMenu = load('src/mindmap/text-format.ts', {
    '../lang/helpers': { t: k => k },
    '../nodeStyles': styles,
    './style-clipboard': { styleClipboard: {} },
    './unified-menu': unifiedMenu
  }, {
    document: doc
  }).default;
  const editMenu = new EditMenu(map);
  assert.equal(editMenu.show({ target: n1.contentEl, clientX: 120, clientY: 120 }), true);
  assert.equal(findAll(editMenu.element, e => e.dataset.mmAction === 'expand-children').length, 0);
  assert.equal(findAll(editMenu.element, e => e.dataset.mmAction === 'collapse-children').length, 0);
  editMenu.close();
});
