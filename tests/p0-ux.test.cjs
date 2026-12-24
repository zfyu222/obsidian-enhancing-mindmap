const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(rel, mocks = {}, globals = {}) {
  const full = path.join(ROOT, rel);
  const source = fs.readFileSync(full, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true }
  }).outputText;
  const mod = { exports: {} };
  const req = id => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id];
    throw new Error(`Unexpected require(${id}) from ${rel}`);
  };
  const fn = vm.runInNewContext(
    `(function(require, module, exports, __filename, __dirname){${compiled}\n})`,
    { console, setTimeout, clearTimeout, CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } }, ...globals }
  );
  fn(req, mod, mod.exports, full, path.dirname(full));
  return mod.exports;
}

function makeEl(tag = 'div', ownerDocument) {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    ownerDocument,
    children: [],
    parentElement: null,
    parentNode: null,
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
    dataset: {},
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerText: '',
    innerHTML: '',
    type: '',
    placeholder: '',
    title: '',
    className: '',
    validity: { badInput: false },
    offsetWidth: 120,
    offsetHeight: 32,
    clientWidth: 800,
    clientHeight: 600,
    scrollLeft: 0,
    scrollTop: 0,
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(n) { return classes.has(n); },
      toggle(n, force) {
        const next = force === undefined ? !classes.has(n) : !!force;
        if (next) classes.add(n); else classes.delete(n);
        return next;
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) {
      if (child.parentElement) child.parentElement.removeChild?.(child);
      child.parentElement = el;
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    append(...nodes) { nodes.forEach(n => typeof n === 'string' ? (el.textContent += n) : el.appendChild(n)); },
    prepend(child) { child.parentElement = el; child.parentNode = el; el.children.unshift(child); },
    insertBefore(child, ref) {
      const i = el.children.indexOf(ref);
      child.parentElement = el; child.parentNode = el;
      if (i < 0) el.children.push(child); else el.children.splice(i, 0, child);
      return child;
    },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      child.parentElement = child.parentNode = null;
      return child;
    },
    remove() { el.parentElement?.removeChild(el); },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    dispatchEvent(evt) {
      const set = listeners.get(evt.type);
      if (set) [...set].forEach(fn => fn(evt));
    },
    click() { el.dispatchEvent({ type: 'click', target: el, preventDefault() {}, stopPropagation() {} }); },
    focus() { if (ownerDocument) ownerDocument.activeElement = el; },
    select() {},
    contains(target) {
      if (target === el) return true;
      return el.children.some(c => c.contains?.(target));
    },
    querySelectorAll(selector) {
      const results = [];
      const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
      const match = node => parts.some(part => {
        if (part.startsWith('.')) return node.classList?.contains(part.slice(1));
        if (part.startsWith('[') && part.endsWith(']')) return node.getAttribute?.(part.slice(1, -1)) !== null;
        return node.tagName === part.toUpperCase();
      });
      const walk = node => {
        for (const c of node.children || []) {
          if (match(c)) results.push(c);
          walk(c);
        }
      };
      walk(el);
      return results;
    },
    querySelector(selector) { return el.querySelectorAll(selector)[0] || null; },
    cloneNode() {
      const copy = makeEl(tag, ownerDocument);
      copy.className = el.className;
      classes.forEach(c => copy.classList.add(c));
      attrs.forEach((v, k) => copy.setAttribute(k, v));
      for (const c of el.children) copy.appendChild(c.cloneNode(true));
      return copy;
    }
  };
  return el;
}

function makeDoc() {
  const listeners = new Map();
  const doc = {
    activeElement: null,
    defaultView: {
      navigator: { platform: 'MacIntel' },
      getComputedStyle: () => ({ fontSize: '16px', backgroundColor: 'rgb(255, 255, 255)' })
    },
    createElement(tag) { return makeEl(tag, doc); },
    createTextNode(text) { return { nodeType: 3, textContent: text, parentElement: null, remove() {} }; },
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    dispatchKey(key, extra = {}) {
      const evt = { key, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
      [...(listeners.get('keydown') || [])].forEach(fn => fn(evt));
      return evt;
    }
  };
  return doc;
}

test('MindMapPanel starts collapsed on desktop, pops open on node edit, auto-collapses on finish, and supports left triangle toggle', () => {
  const doc = makeDoc();
  const host = doc.createElement('div');
  const mapEvents = new Map();
  const appEl = doc.createElement('div');
  const emitted = [];
  const fakeMap = {
    root: { getId: () => 'r', data: { text: 'Root' }, children: [] },
    appEl,
    editNode: null,
    setting: { layoutDirect: 'mindmap', nodeStylePresets: [], defaultNodeStyle: {}, fontSize: 16 },
    isComposing: false,
    highlights: { keywords: [], wholeWord: false, colors: new Map(), colorFor: () => '#ffe36a', add() {}, remove() {}, setColor() {}, setWholeWord() {} },
    getSelectedNodes: () => [fakeMap.root],
    getNodeById: id => id === 'r' ? fakeMap.root : null,
    canExpandAllNodes: () => false,
    canCollapseAllNodes: () => false,
    focusAfterHistory() {},
    on(name, fn) { if (!mapEvents.has(name)) mapEvents.set(name, new Set()); mapEvents.get(name).add(fn); },
    off(name, fn) { mapEvents.get(name)?.delete(fn); },
    emit(name, detail) {
      emitted.push([name, detail]);
      [...(mapEvents.get(name) || [])].forEach(fn => fn({ type: name, detail }));
    }
  };
  const MindMapPanel = loadTs('src/MindMapPanel.ts', {
    './mindmap/mindmap': { default: class {} },
    './nodeStyles': loadTs('src/nodeStyles.ts'),
    './StylePresetSettings': {
      renderPresetColorPicker: () => ({ value: '', setDisabled() {}, setValue() {} }),
      renderNodeBoxControls: () => ({ element: doc.createElement('div'), setValue() {} }),
      renderTextPresetFields: () => ({ element: doc.createElement('div'), read: () => ({}) })
    },
    './mindmap/text-format': { editorSelection: () => null, applyEditorStyle: () => false, copyEditorStyle: () => false, selectEditorOffsets() {} },
    './mindmap/text-presets': { formatTextPreset: () => null, pasteInlineTextStyle: () => null, readTextStyle: () => ({}) },
    './mindmap/style-clipboard': { styleClipboard: {} },
    './lang/helpers': { t: k => k },
    './mindmap/keyword-highlights': { default: class {} },
    './mindmap/layout-config': loadTs('src/mindmap/layout-config.ts'),
    './mindmap/theme-config': loadTs('src/mindmap/theme-config.ts'),
    obsidian: { MarkdownRenderer: { renderMarkdown: () => {} } },
    './mindmap/node-note': loadTs('src/mindmap/node-note.ts')
  }, { document: doc }).default;

  const panel = new MindMapPanel(fakeMap, host, () => {}, false);
  // Starts collapsed on desktop with edge triangle button visible
  assert.equal(panel.element.hidden, true);
  const edgeBtn = host.children.find(c => c.className === 'mm-panel-edge-toggle');
  assert.ok(edgeBtn, 'left-edge triangle toggle button should be mounted');
  assert.equal(edgeBtn.classList.contains('is-collapsed'), true);

  // Entering edit mode auto-opens panel
  fakeMap.editNode = { data: { isEdit: true } };
  fakeMap.emit('editStateChange', { editing: true, node: fakeMap.editNode });
  assert.equal(panel.element.hidden, false);
  assert.equal(edgeBtn.classList.contains('is-collapsed'), false);

  // Finishing edit mode auto-collapses panel
  fakeMap.editNode = null;
  fakeMap.emit('editStateChange', { editing: false });
  assert.equal(panel.element.hidden, true);
  assert.equal(edgeBtn.classList.contains('is-collapsed'), true);

  // Clicking left triangle button manually expands & pins panel open
  edgeBtn.click();
  assert.equal(panel.element.hidden, false);
  assert.equal(edgeBtn.classList.contains('is-collapsed'), false);

  // Editing while manually pinned does NOT auto-collapse on finish
  fakeMap.editNode = { data: { isEdit: true } };
  fakeMap.emit('editStateChange', { editing: true });
  fakeMap.editNode = null;
  fakeMap.emit('editStateChange', { editing: false });
  assert.equal(panel.element.hidden, false);

  // Clicking left triangle button collapses panel again
  edgeBtn.click();
  assert.equal(panel.element.hidden, true);
  assert.equal(edgeBtn.classList.contains('is-collapsed'), true);

  // Clicking left triangle during auto-opened edit folds it immediately
  fakeMap.editNode = { data: { isEdit: true } };
  fakeMap.emit('editStateChange', { editing: true });
  assert.equal(panel.element.hidden, false);
  edgeBtn.click();
  assert.equal(panel.element.hidden, true);

  panel.destroy();
  assert.equal(host.children.length, 0);
});

test('InsertParentNode, ReorderSiblingNode, SetLevelExpansion and BatchChangeNodeText undo/redo cleanly', () => {
  const Cmds = loadTs('src/mindmap/Cmds.ts', {
    './mindmap': { default: class {} },
    './INode': { default: class {} },
    './layout-config': loadTs('src/mindmap/layout-config.ts'),
    './node-note': loadTs('src/mindmap/node-note.ts'),
    './clipboard': { parseSubtree: () => [], serializeForest: () => '' },
    './selection': loadTs('src/mindmap/selection.ts')
  });
  const History = loadTs('src/mindmap/History.ts', { './Cmds': Cmds }).default;

  function makeNode(id, text, parent = null) {
    const n = {
      id,
      data: { id, text, isRoot: !parent },
      parent,
      children: [],
      isExpand: true,
      direct: 'right',
      containEl: { parentNode: {}, remove() { this.parentNode = null; } },
      getId() { return this.id; },
      clearCacheData() {},
      addChild(c) { c.parent = this; this.children.push(c); },
      expand() { this.isExpand = true; },
      collapse() { this.isExpand = false; },
      isShow() { let cur = this.parent; while (cur) { if (!cur.isExpand) return false; cur = cur.parent; } return true; },
      setText(t) { this.data.text = t; },
      edit() { this.data.isEdit = true; },
      cancelEdit() { this.data.isEdit = false; }
    };
    if (parent) parent.children.push(n);
    return n;
  }

  const root = makeNode('root', 'Root');
  const a = makeNode('a', 'Alpha', root);
  const a1 = makeNode('a1', 'Alpha 1', a);
  const b = makeNode('b', 'Beta', root);
  const c = makeNode('c', 'Gamma', root);
  const all = () => [root, a, a1, b, c];
  const mind = {
    root,
    selectNode: b,
    selectedNodes: [b],
    contentEL: { appendChild(el) { el.parentNode = this; } },
    getSelectedNodes() { return this.selectedNodes; },
    setSelectedNodes(nodes, primary) { this.selectedNodes = nodes; this.selectNode = primary || nodes[0]; },
    getNodeById(id) { return all().find(n => n.id === id) || null; },
    refresh() {},
    emit() {}
  };
  const history = new History(50);

  // 1. ReorderSiblingNode: move Beta up before Alpha, then undo
  history.execute(new Cmds.ReorderSiblingNode(b, -1, mind));
  assert.deepEqual(root.children.map(n => n.id), ['b', 'a', 'c']);
  history.undo();
  assert.deepEqual(root.children.map(n => n.id), ['a', 'b', 'c']);

  // 2. InsertParentNode: wrap Beta in new parent, then undo
  const wrapper = makeNode('w', 'Parent');
  wrapper.parent = null; wrapper.data.isRoot = false;
  const ins = new Cmds.InsertParentNode(wrapper, root, [b], mind);
  ins.edit = false;
  history.execute(ins);
  assert.deepEqual(root.children.map(n => n.id), ['a', 'w', 'c']);
  assert.deepEqual(Array.from(wrapper.children, n => n.id), ['b']);
  assert.equal(b.parent, wrapper);
  history.undo();
  assert.deepEqual(root.children.map(n => n.id), ['a', 'b', 'c']);
  assert.equal(b.parent, root);

  // 3. SetLevelExpansion: collapse level >= 1, then undo restores exact states
  history.execute(new Cmds.SetLevelExpansion(mind, [{ node: a, before: true, after: false }]));
  assert.equal(a.isExpand, false);
  assert.equal(a1.isShow(), false);
  history.undo();
  assert.equal(a.isExpand, true);
  assert.equal(a1.isShow(), true);

  // 4. BatchChangeNodeText: replace multiple nodes in 1 undo step
  history.execute(new Cmds.BatchChangeNodeText([
    { node: a, oldText: 'Alpha', newText: 'ALPHA' },
    { node: b, oldText: 'Beta', newText: 'BETA' }
  ], mind));
  assert.equal(a.data.text, 'ALPHA');
  assert.equal(b.data.text, 'BETA');
  history.undo();
  assert.equal(a.data.text, 'Alpha');
  assert.equal(b.data.text, 'Beta');
});

test('MindMapSearchBar matches, steps, auto-expands collapsed ancestors, and replaces all via single command', () => {
  const doc = makeDoc();
  const host = doc.createElement('div');
  const SearchMod = loadTs('src/mindmap/search-bar.ts', {
    './mindmap': { default: class {} },
    './INode': { default: class {} },
    '../lang/helpers': { t: k => k }
  }, { document: doc });

  const makeNode = (id, text, parent = null) => {
    const n = {
      id, data: { text }, parent, children: [], isExpand: true,
      containEl: doc.createElement('div'),
      expand() { this.isExpand = true; }
    };
    if (parent) parent.children.push(n);
    return n;
  };
  const root = makeNode('r', 'Project Plan');
  const branch = makeNode('b', 'Backend API', root);
  branch.isExpand = false;
  const leaf = makeNode('l', 'API Auth token', branch);
  const executed = [];
  const centered = [];
  const map = {
    root,
    appEl: doc.createElement('div'),
    finishEditingForHistory() {},
    focusAfterHistory() {},
    on() {},
    off() {},
    refresh() {},
    setSelectedNodes() {},
    centerOnNode(n) { centered.push(n.id); },
    execute(cmd, data) { executed.push([cmd, data]); },
    traverseAll(fn) { [root, branch, leaf].forEach(fn); }
  };

  assert.equal(SearchMod.replaceAllText('API and api', 'api', 'REST', { caseSensitive: false }), 'REST and REST');
  assert.equal(SearchMod.replaceAllText('API and api', 'api', 'REST', { caseSensitive: true }), 'API and REST');

  const bar = new SearchMod.default(map, host);
  bar.open(true);
  assert.equal(bar.isOpen, true);
  // Find "api" -> matches branch and leaf
  bar.searchInput.value = 'api';
  bar.refreshMatches(true);
  assert.equal(bar.countEl.textContent, '1/2');
  assert.equal(centered[0], 'b');
  // Step to second match -> auto-expands collapsed branch!
  bar.step(1);
  assert.equal(bar.countEl.textContent, '2/2');
  assert.equal(branch.isExpand, true);
  assert.equal(centered[1], 'l');
  // Replace all -> dispatches single batchChangeNodeText
  bar.replaceInput.value = 'RPC';
  bar.replaceAllBtn.click();
  assert.equal(executed.length, 1);
  assert.equal(executed[0][0], 'batchChangeNodeText');
  assert.equal(executed[0][1].changes.length, 2);
  assert.equal(executed[0][1].changes[0].newText, 'Backend RPC');
  assert.equal(executed[0][1].changes[1].newText, 'RPC Auth token');

  bar.close();
  assert.equal(bar.isOpen, false);
  bar.destroy();
});

test('ShortcutsModal opens, renders platform keys, and closes on Escape', () => {
  const doc = makeDoc();
  const host = doc.createElement('div');
  const Mod = loadTs('src/mindmap/shortcuts-modal.ts', {
    '../lang/helpers': { t: k => k }
  }, { document: doc });

  const macGroups = Mod.buildShortcutGroups(true);
  const winGroups = Mod.buildShortcutGroups(false);
  assert.ok(macGroups.some(g => g.items.some(i => i.keys.includes('⌘'))));
  assert.ok(winGroups.some(g => g.items.some(i => i.keys.includes('Ctrl'))));

  let closed = 0;
  const modal = new Mod.default(host, () => closed++);
  modal.open();
  assert.equal(modal.isOpen, true);
  assert.equal(host.children.length, 1);
  doc.dispatchKey('Escape');
  assert.equal(modal.isOpen, false);
  assert.equal(closed, 1);
  assert.equal(host.children.length, 0);
});

test('imageSnapshot crops and filters to selected branch when options.nodes is provided', () => {
  const doc = makeDoc();
  const selection = loadTs('src/mindmap/selection.ts');
  const { imageSnapshot } = loadTs('src/image-export.ts', { './mindmap/selection': selection }, { document: doc });

  const contentEL = doc.createElement('div');
  contentEL.offsetWidth = 2000; contentEL.offsetHeight = 2000;
  const addDom = (id, cls = 'mm-node') => {
    const el = doc.createElement('div');
    el.classList.add(cls);
    el.setAttribute('data-id', id);
    contentEL.appendChild(el);
    return el;
  };
  addDom('root'); addDom('a'); addDom('a1'); addDom('b');
  const addEdge = (parentId, childId) => {
    const el = doc.createElement('path');
    el.setAttribute('data-branch-parent', parentId);
    el.setAttribute('data-branch-node', childId);
    contentEL.appendChild(el);
  };
  addEdge('root', 'a'); addEdge('a', 'a1'); addEdge('root', 'b');

  const root = { id: 'root', parent: null, children: [], getId: () => 'root', isShow: () => true, getBox: () => ({ x: 100, y: 100, width: 80, height: 30 }) };
  const a = { id: 'a', parent: root, children: [], getId: () => 'a', isShow: () => true, getBox: () => ({ x: 300, y: 100, width: 80, height: 30 }) };
  const a1 = { id: 'a1', parent: a, children: [], getId: () => 'a1', isShow: () => true, getBox: () => ({ x: 500, y: 100, width: 80, height: 30 }) };
  const b = { id: 'b', parent: root, children: [], getId: () => 'b', isShow: () => true, getBox: () => ({ x: 300, y: 400, width: 80, height: 30 }) };
  root.children = [a, b]; a.children = [a1];

  const containerEL = doc.createElement('div');
  // Patch fake canvas for exportBackground
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      el.getContext = () => ({ fillRect() {}, getImageData: () => ({ data: [255, 255, 255, 255] }) });
    }
    return el;
  };

  const snap = imageSnapshot({ contentEL, containerEL, traverseAll: fn => [root, a, a1, b].forEach(fn) }, { nodes: [a, a1] });
  const clonedNodes = snap.element.querySelectorAll('.mm-node').map(el => el.getAttribute('data-id'));
  assert.deepEqual(clonedNodes, ['a', 'a1']);
  const clonedEdges = snap.element.querySelectorAll('[data-branch-node]').map(el => `${el.getAttribute('data-branch-parent')}->${el.getAttribute('data-branch-node')}`);
  assert.deepEqual(clonedEdges, ['a->a1']);
  // Cropped strictly around [a, a1] (x: 300..580, y: 100..130, pad 40)
  assert.equal(snap.width, 360);
  assert.equal(snap.height, 110);
  snap.remove();
});

test('INode collapse badge displays hidden descendant count and caps at 99+', () => {
  const doc = makeDoc();
  const INode = loadTs('src/mindmap/INode.ts', {
    'obsidian': { MarkdownRenderer: { renderMarkdown: async () => {} } },
    './mindmap': { default: class {} },
    '../lang/helpers': { t: k => k },
    '../nodeStyles': loadTs('src/nodeStyles.ts'),
    './node-note': loadTs('src/mindmap/node-note.ts'),
    './node-icons': loadTs('src/mindmap/node-icons.ts'),
    './inline-code-copy': loadTs('src/mindmap/inline-code-copy.ts'),
    './node-images': loadTs('src/mindmap/node-images.ts')
  }, { document: doc }).default;
  const makeFake = (children = []) => Object.assign(Object.create(INode.prototype), {
    children,
    isExpand: true,
    _barDom: doc.createElement('span'),
    containEl: doc.createElement('div'),
    data: { text: 'Node' },
    mindmap: { emit() {} },
    hide() {},
    show() {},
    refreshBox() {}
  });
  const leaf1 = makeFake([]);
  const leaf2 = makeFake([]);
  const mid = makeFake([leaf1, leaf2]);
  const top = makeFake([mid]);
  assert.equal(top.countDescendants(), 3);
  top.collapse();
  assert.equal(top._barDom.textContent, '3');
  assert.equal(top._barDom.classList.contains('mm-bar-has-count'), true);
  top.expand();
  assert.equal(top._barDom.textContent, '');
  assert.equal(top._barDom.classList.contains('mm-bar-has-count'), false);

  const many = Array.from({ length: 105 }, () => makeFake([]));
  const big = makeFake(many);
  big.collapse();
  assert.equal(big._barDom.textContent, '99+');
});
