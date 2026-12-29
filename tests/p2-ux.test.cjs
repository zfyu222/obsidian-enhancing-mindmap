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
  const fn = vm.runInThisContext(
    `(function(require, module, exports, __filename, __dirname, document){${compiled}\n})`
  );
  fn(req, mod, mod.exports, full, path.dirname(full), globals.document);
  return mod.exports;
}

test('layout-config parses and labels Org chart (down), Timeline, and Fishbone layouts', () => {
  const cfg = loadTs('src/mindmap/layout-config.ts');
  assert.ok(cfg.LAYOUT_DIRECTIONS.includes('down'));
  assert.ok(cfg.LAYOUT_DIRECTIONS.includes('timeline'));
  assert.ok(cfg.LAYOUT_DIRECTIONS.includes('fishbone'));
  assert.equal(cfg.layoutDirectionLabelKey('down'), 'Org chart');
  assert.equal(cfg.layoutDirectionLabelKey('timeline'), 'Timeline');
  assert.equal(cfg.layoutDirectionLabelKey('fishbone'), 'Fishbone');

  for (const dir of ['down', 'timeline', 'fishbone']) {
    const md = `# Root\n\n${cfg.layoutMarkdown(dir)}`;
    const out = cfg.extractPageLayout(md);
    assert.equal(out.direct, dir);
    assert.equal(out.preserved, '');
  }
});

test('Layout computes non-overlapping positions for Org chart (down), Timeline, and Fishbone', () => {
  const layoutConfig = loadTs('src/mindmap/layout-config.ts');
  const themeConfig = loadTs('src/mindmap/theme-config.ts');
  const nodeStyles = loadTs('src/nodeStyles.ts');
  const Layout = loadTs('src/mindmap/Layout.ts', {
    './INode': { default: class {} },
    './mindmap': { default: class {} },
    'randomcolor': () => '#3b82f6',
    '../nodeStyles': nodeStyles,
    './layout-config': layoutConfig,
    './theme-config': themeConfig
  }).default;

  const makeSvgMock = () => {
    const paths = [];
    const chain = () => ({ stroke() { return this; }, fill() { return this; }, plot() { return this; }, attr() { return this; } });
    return {
      paths,
      clear() { paths.length = 0; },
      group() { return this; },
      path(d) { paths.push(d || ''); return chain(); },
      line() { return chain(); }
    };
  };

  function makeTree() {
    const makeNode = (id, text, w = 80, h = 30, parent = null) => {
      const n = {
        id,
        data: { id, text, isRoot: !parent },
        parent,
        children: [],
        isExpand: true,
        direct: 'right',
        box: { x: 400, y: 300, width: w, height: h },
        containEl: { classList: { remove() {}, add() {}, contains: () => false } },
        _barDom: { style: {} },
        getId: () => id,
        isShow: () => true,
        isLeaf: () => !n.children.length,
        getLevel() { let l = 0, p = this.parent; while (p) { l++; p = p.parent; } return l; },
        getBox() { return { ...this.box }; },
        getPosition() { return { x: this.box.x, y: this.box.y }; },
        setPosition(x, y) { this.box.x = x; this.box.y = y; },
        getChildren() { return this.children; },
        refreshBox() {}
      };
      if (parent) parent.children.push(n);
      return n;
    };
    const root = makeNode('r', 'Root', 100, 36);
    const a = makeNode('a', 'Branch A', 80, 28, root);
    makeNode('a1', 'Child A1', 70, 24, a);
    const b = makeNode('b', 'Branch B', 80, 28, root);
    makeNode('b1', 'Child B1', 70, 24, b);
    return { root, a, b };
  }

  for (const direct of ['down', 'timeline', 'fishbone']) {
    const { root, a, b } = makeTree();
    const svg = makeSvgMock();
    root.mindmap = { edgeGroup: svg, pageTheme: { preset: 'business-blue' } };
    const layout = new Layout(root, direct, []);
    assert.ok(svg.paths.length >= 4, `${direct} should draw links for root and children`);
    if (direct === 'down') {
      assert.ok(a.box.y > root.box.y && b.box.y > root.box.y);
      assert.ok(a.box.x + a.box.width <= b.box.x, 'org chart siblings must not overlap horizontally');
    } else if (direct === 'timeline') {
      assert.ok(a.box.x > root.box.x && b.box.x > a.box.x);
      assert.ok(a.box.y < root.box.y && b.box.y > root.box.y, 'timeline milestones alternate above/below spine');
    } else if (direct === 'fishbone') {
      assert.ok(a.box.x < root.box.x && b.box.x < root.box.x);
      assert.ok(a.box.y < root.box.y && b.box.y > root.box.y, 'fishbone ribs alternate above/below spine');
    }
  }
});

test('xmind-export builds multi-sheet XMind content and valid ZIP archive with relations, notes, and boundaries', async () => {
  const JSZip = require('jszip');
  const xmindExport = loadTs('src/xmind-export.ts', { jszip: JSZip });
  const sheets = [{
    id: 'pg-1',
    title: 'Architecture',
    root: {
      data: { id: 'r1', text: 'System', note: 'Top note' },
      children: [
        { data: { id: 'c1', text: 'Frontend' }, children: [] },
        { data: { id: 'c2', text: 'Backend' }, children: [] }
      ]
    },
    relations: [{ id: 'rel1', from: 'c1', to: 'c2', label: 'REST' }],
    boundaries: [{ id: 'b1', members: ['c1', 'c2'], title: 'Core' }]
  }];
  const content = xmindExport.buildXMindContent(sheets);
  assert.equal(content.length, 1);
  assert.equal(content[0].title, 'Architecture');
  assert.equal(content[0].rootTopic.notes.plain.content, 'Top note');
  assert.equal(content[0].relationships[0].title, 'REST');
  assert.equal(content[0].rootTopic.boundaries[0].range, '(0,1)');

  const zip = new JSZip();
  zip.file('content.json', JSON.stringify(content));
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const loaded = await JSZip.loadAsync(buf);
  assert.ok(loaded.file('content.json'));
});

test('MindMapView onPaneMenu deduplicates items, routes Open version history to snapshots, and onload registers Mod+F scope', () => {
  const registered = [];
  class FakeScope {
    constructor(parent) { this.parent = parent; }
    register(mods, key, handler) { registered.push({ mods, key, handler }); }
  }
  class FakeTextFileView {
    onload() {}
    registerEvent() {}
    onPaneMenu(menu) {
      // Simulate duplicate plugin items + Obsidian Sync version history
      const add = title => menu.items.push({ title, callback: () => 'orig', onClick(fn) { this.callback = fn; return this; } });
      add('收藏'); add('收藏');
      add('打开版本历史'); add('打开版本历史');
      add('重命名'); add('重命名');
    }
  }
  const MindMapView = loadTs('src/MindMapView.ts', {
    obsidian: { TextFileView: FakeTextFileView, Platform: {}, Menu: class {}, Notice: class {}, parseLinktext: () => ({}) },
    './save-export': { saveExport: async () => '' },
    './html-export': { standaloneHtml: () => '' },
    './image-export': { imageSnapshot: () => ({}), imageFilename: () => '' },
    './xmind-export': { exportXMindBlob: async () => ({}) },
    './MindMapPanel': { default: class {} },
    './search/navigation': { SearchNavigation: class {} },
    './relations/model': loadTs('src/relations/model.ts'),
    './grafts/model': loadTs('src/grafts/model.ts'),
    './mindmap/markdown-paste': loadTs('src/mindmap/markdown-paste.ts'),
    './summary/markdown': loadTs('src/summary/markdown.ts', {
      '../nodeStyles': loadTs('src/nodeStyles.ts'),
      '../mindmap/node-icons': loadTs('src/mindmap/node-icons.ts'),
      '../mindmap/node-note': loadTs('src/mindmap/node-note.ts'),
      '../mindmap/raw-node': loadTs('src/mindmap/raw-node.ts')
    }),
    './mindmap/layout-config': loadTs('src/mindmap/layout-config.ts'),
    './mindmap/theme-config': loadTs('src/mindmap/theme-config.ts'),
    './mindmap/unified-menu': loadTs('src/mindmap/unified-menu.ts'),
    './boundaries/model': loadTs('src/boundaries/model.ts'),
    './main': { default: class {} },
    './constants': loadTs('src/constants.ts'),
    './mindmap/mindmap': { default: class {} },
    './mindmap/INode': { default: class {} },
    './MindMapToolbar': { default: class {} },
    './MindMapOutline': { default: class {} },
    './mindmap/search-bar': { default: class {} },
    './mindmap/shortcuts-modal': { default: class {} },
    './mindmap/icon-panel': { default: class {} },
    './mindmap/minimap': { default: class {} },
    './mindmap/status-capsule': { default: class {} },
    './mindmap/recent-maps': { default: class {} },
    './PageTabs': { default: class {} },
    './pages/model': loadTs('src/pages/model.ts'),
    './pages/document': { PageDocument: class {} },
    './pages/serialize': { treeMarkdown: () => '' },
    './markmapLib/markmap-lib': { Transformer: class {} },
    'randomcolor': () => '#3b82f6',
    './lang/helpers': { t: k => k },
    'dom-to-image': {},
    './dom-to-image-more.js': {}
  }).MindMapView;

  let openedSnapshotPath = null;
  let openedSearch = null;
  const view = Object.create(MindMapView.prototype);
  view.file = { path: 'Raw/test.md' };
  view.plugin = { mindmapFileModes: {}, setMarkdownView() {} };
  view.app = {
    scope: new FakeScope(null),
    workspace: { on() {} },
    internalPlugins: { getPluginById: id => id === 'file-recovery' ? { instance: { openModal: p => { openedSnapshotPath = p; } } } : null }
  };
  view.mindmap = { root: {}, searchBar: { open(r) { openedSearch = r; } } };
  view.outlineMode = false;

  // 1. onload initializes a child Scope and registers Mod+F / Mod+H
  view.onload();
  assert.ok(view.scope instanceof FakeScope);
  const modF = registered.find(r => r.mods.includes('Mod') && r.key === 'f');
  assert.ok(modF, 'Mod+F must be registered on view Scope');
  assert.equal(modF.handler({ preventDefault() {} }), false);
  assert.equal(openedSearch, false);

  // 2. onPaneMenu deduplicates items and redirects "打开版本历史" to snapshot modal
  const menu = {
    items: [],
    addItem(fn) {
      const it = { title: '', setTitle(t) { this.title = t; return this; }, setIcon() { return this; }, onClick(cb) { this.callback = cb; return this; } };
      fn(it);
      this.items.push(it);
      return this;
    }
  };
  view.onPaneMenu(menu, 'more-options');
  const titles = menu.items.map(i => i.title);
  assert.deepEqual(titles, ['收藏', '打开版本历史', '重命名', 'Open as markdown']);
  const historyItem = menu.items.find(i => i.title === '打开版本历史');
  historyItem.callback();
  assert.equal(openedSnapshotPath, 'Raw/test.md');
});

test('RecentMindMapsMenu collects mind maps in MRU order and opens selected map in a new tab', async () => {
  const recentMod = loadTs('src/mindmap/recent-maps.ts', {
    obsidian: {},
    '../constants': loadTs('src/constants.ts'),
    '../lang/helpers': { t: k => k }
  });
  const makeFile = (p, mtime) => ({
    path: p,
    basename: path.basename(p, '.md'),
    name: path.basename(p),
    extension: 'md',
    parent: { path: path.dirname(p) === '.' ? '/' : path.dirname(p) },
    stat: { mtime }
  });
  const f1 = makeFile('Raw/alpha.md', 100);
  const f2 = makeFile('Raw/beta.md', 300);
  const f3 = makeFile('Notes/plain.md', 500);
  const f4 = makeFile('Raw/gamma.md', 200);
  const files = { 'Raw/alpha.md': f1, 'Raw/beta.md': f2, 'Notes/plain.md': f3, 'Raw/gamma.md': f4 };
  const mmPaths = new Set(['Raw/alpha.md', 'Raw/beta.md', 'Raw/gamma.md']);
  let openedInTab = null;
  let tabArg = null;
  const app = {
    vault: {
      getAbstractFileByPath: p => files[p] || null,
      getMarkdownFiles: () => Object.values(files)
    },
    metadataCache: {
      getFileCache: f => mmPaths.has(f.path) ? { frontmatter: { 'mindmap-plugin': 'basic' } } : {}
    },
    workspace: {
      getLastOpenFiles: () => ['Notes/plain.md', 'Raw/gamma.md'],
      getLeaf: arg => { tabArg = arg; return { openFile: async f => { openedInTab = f.path; } }; }
    }
  };
  const list = recentMod.collectRecentMindMaps(app, ['Raw/alpha.md'], 'Raw/alpha.md');
  assert.deepEqual(list.map(e => e.path), ['Raw/alpha.md', 'Raw/gamma.md', 'Raw/beta.md']);
  assert.equal(list[0].isCurrent, true);
  assert.equal(list[1].isCurrent, false);

  const menu = Object.create(recentMod.default.prototype);
  menu.view = { app };
  await menu.openInNewTab(f2);
  assert.equal(tabArg, 'tab');
  assert.equal(openedInTab, 'Raw/beta.md');
});

test('Pointer-anchored scale, trackpad pinch float zoom, smoothCenterOnNode, and ensureCanvasBounds', () => {
  const MindMap = loadTs('src/mindmap/mindmap.ts', {
    '../nodeStyles': loadTs('src/nodeStyles.ts'),
    './StyleNodes': { default: class {}, ChangeNodeStyle: class {} },
    './Cmds': { SetLayoutDirect: class {}, SetNodesExpansion: class {}, SetLevelExpansion: class {}, SetPageTheme: class {} },
    './layout-config': loadTs('src/mindmap/layout-config.ts'),
    './drag-drop': loadTs('src/mindmap/drag-drop.ts'),
    './node-images': loadTs('src/mindmap/node-images.ts'),
    './image-lightbox': { default: class {} },
    './theme-config': loadTs('src/mindmap/theme-config.ts'),
    './INode': { default: class {} },
    '../summary/manager': { default: class {} },
    '../relations/manager': { default: class {} },
    '../boundaries/manager': { default: class {} },
    '../grafts/manager': { default: class {} },
    './keyword-highlights': { default: class {} },
    './view-history': { default: class {} },
    './text-format': { default: class {} },
    './internal-link-picker': { default: class {}, formatInternalLink: () => '' },
    './NodeNotePopover': { default: class {} },
    './search-bar': { default: class {} },
    './shortcuts-modal': { default: class {} },
    './icon-panel': { default: class {} },
    './minimap': { default: class {} },
    './status-capsule': { default: class {} },
    './node-note': loadTs('src/mindmap/node-note.ts'),
    './style-clipboard': { styleClipboard: {} },
    './Layout': { default: class {} },
    'obsidian': { Notice: class {}, Platform: {} },
    'svg.js': () => ({}),
    '../MindMapView': { MindMapView: class {}, uuid: () => 'id' },
    '../constants': loadTs('src/constants.ts'),
    './Execute': { default: class {} },
    './clipboard': { serializeSubtree: () => '', serializeForest: () => '', parseSubtree: () => [], clipboardAction: () => {} },
    './selection': { selectionRoots: () => [], containsNode: () => false, selectionRect: () => ({}), intersectsRect: () => false },
    '../pages/serialize': { treeMarkdown: () => '' },
    './import/xmindZen': { default: {} },
    'jszip': {},
    'src/lang/helpers': { t: k => k }
  }).default;

  const map = Object.create(MindMap.prototype);
  map.mindScale = 100;
  map.emit = () => {};
  map.containerEL = {
    clientWidth: 1000, clientHeight: 700, clientLeft: 0, clientTop: 0,
    scrollLeft: 500, scrollTop: 400, scrollWidth: 4000, scrollHeight: 4000,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 1000, height: 700 }),
    scrollTo(opts) { this.lastScrollTo = opts; this.scrollLeft = opts.left; this.scrollTop = opts.top; }
  };
  map.appEl = {
    style: { transformOrigin: '0px 0px', transform: 'scale(1)' },
    getBoundingClientRect: () => ({
      left: 100 - map.containerEL.scrollLeft + (map.getZoomOffset().x || 0),
      top: 50 - map.containerEL.scrollTop + (map.getZoomOffset().y || 0),
      width: 4000 * (map.mindScale / 100),
      height: 4000 * (map.mindScale / 100)
    })
  };

  // 1. Pointer-anchored zoom keeps canvas point under cursor strictly fixed
  const pointer = { clientX: 700, clientY: 350 };
  const beforeCanvasX = (pointer.clientX - map.appEl.getBoundingClientRect().left) / (map.mindScale / 100);
  const beforeCanvasY = (pointer.clientY - map.appEl.getBoundingClientRect().top) / (map.mindScale / 100);
  map.scale(200, pointer);
  const afterCanvasX = (pointer.clientX - map.appEl.getBoundingClientRect().left) / (map.mindScale / 100);
  const afterCanvasY = (pointer.clientY - map.appEl.getBoundingClientRect().top) / (map.mindScale / 100);
  assert.ok(Math.abs(beforeCanvasX - afterCanvasX) < 0.01, 'canvas X under pointer must stay fixed');
  assert.ok(Math.abs(beforeCanvasY - afterCanvasY) < 0.01, 'canvas Y under pointer must stay fixed');

  // 2. macOS trackpad pinch uses continuous floating-point scale (not 10% step)
  const scaleBeforePinch = map.mindScale;
  let prevented = false;
  map.appWheel({
    ctrlKey: true, metaKey: false, deltaMode: 0, deltaY: -4, deltaX: 0,
    clientX: 700, clientY: 350, defaultPrevented: false,
    preventDefault() { prevented = true; }
  });
  assert.equal(prevented, true);
  assert.ok(map.mindScale > scaleBeforePinch && map.mindScale < scaleBeforePinch + 15, 'trackpad pinch should smoothly zoom continuously');
  assert.notEqual(map.mindScale % 10, 0, 'trackpad pinch should produce continuous float scale');

  // 3. Normal two-finger wheel without modifier does NOT preventDefault when zoomOffset is clear
  let panPrevented = false;
  map.appWheel({
    ctrlKey: false, metaKey: false, deltaMode: 0, deltaY: 12, deltaX: -8,
    clientX: 700, clientY: 350, defaultPrevented: false,
    preventDefault() { panPrevented = true; }
  });
  assert.equal(panPrevented, false);

  // 4. smoothCenterOnNode smoothly scrolls off-center node to viewport center
  const fakeNode = {
    containEl: { getBoundingClientRect: () => ({ left: 880, top: 520, width: 80, height: 40 }) },
    getBox: () => ({ x: 900, y: 600, width: 80, height: 40 })
  };
  map.smoothCenterOnNode(fakeNode);
  assert.equal(map.containerEL.lastScrollTo.behavior, 'smooth');
  assert.ok(map.containerEL.lastScrollTo.left > 0 && map.containerEL.lastScrollTo.top > 0);

  // 5. centerOnNode expands collapsed ancestors and accurately centers at zoomed scale (e.g. 150%)
  let refreshed = false;
  map.refresh = () => { refreshed = true; };
  map.mindScale = 150;
  const collapsedParent = { isExpand: false, parent: null, expand() { this.isExpand = true; } };
  const deepNode = { parent: collapsedParent, getBox: () => ({ x: 1200, y: 800, width: 100, height: 40 }) };
  map.centerOnNode(deepNode, true);
  assert.equal(collapsedParent.isExpand, true);
  assert.equal(refreshed, true);
  // Center (1250, 820) * 1.5 - (500, 350) = (1375, 880)
  assert.equal(map.containerEL.lastScrollTo.left, 1375);
  assert.equal(map.containerEL.lastScrollTo.top, 880);
});

test('Unified document-level undo/redo covers fulltext edit, version restore (setViewData), and page mutations', () => {
  const pagesModel = loadTs('src/pages/model.ts');
  const layoutConfig = loadTs('src/mindmap/layout-config.ts');
  const themeConfig = loadTs('src/mindmap/theme-config.ts');
  const boundariesModel = loadTs('src/boundaries/model.ts');
  const relationsModel = loadTs('src/relations/model.ts');
  const summaryMarkdown = loadTs('src/summary/markdown.ts', {
    '../nodeStyles': loadTs('src/nodeStyles.ts'),
    '../mindmap/node-icons': loadTs('src/mindmap/node-icons.ts'),
    '../mindmap/node-note': loadTs('src/mindmap/node-note.ts'),
    '../mindmap/raw-node': loadTs('src/mindmap/raw-node.ts')
  });
  const pagesDocument = loadTs('src/pages/document.ts', {
    '../relations/model': relationsModel,
    '../summary/markdown': summaryMarkdown,
    '../mindmap/layout-config': layoutConfig,
    '../mindmap/theme-config': themeConfig,
    '../boundaries/model': boundariesModel,
    './model': pagesModel
  });
  const MindMapView = loadTs('src/MindMapView.ts', {
    obsidian: { TextFileView: class {}, Platform: {}, Menu: class {}, Notice: class {}, parseLinktext: () => ({}) },
    './save-export': { saveExport: async () => '' },
    './html-export': { standaloneHtml: () => '' },
    './image-export': { imageSnapshot: () => ({}), imageFilename: () => '' },
    './xmind-export': { exportXMindBlob: async () => ({}) },
    './MindMapPanel': { default: class {} },
    './search/navigation': { SearchNavigation: class {} },
    './relations/model': relationsModel,
    './grafts/model': loadTs('src/grafts/model.ts'),
    './mindmap/markdown-paste': loadTs('src/mindmap/markdown-paste.ts'),
    './summary/markdown': summaryMarkdown,
    './mindmap/layout-config': layoutConfig,
    './mindmap/theme-config': themeConfig,
    './mindmap/unified-menu': loadTs('src/mindmap/unified-menu.ts'),
    './boundaries/model': boundariesModel,
    './main': { default: class {} },
    './constants': loadTs('src/constants.ts'),
    './mindmap/mindmap': { default: class {} },
    './mindmap/INode': { default: class {} },
    './MindMapToolbar': { default: class {} },
    './MindMapOutline': { default: class {} },
    './mindmap/search-bar': { default: class {} },
    './mindmap/shortcuts-modal': { default: class {} },
    './mindmap/icon-panel': { default: class {} },
    './mindmap/minimap': { default: class {} },
    './mindmap/status-capsule': { default: class {} },
    './mindmap/recent-maps': { default: class {} },
    './PageTabs': { default: class {} },
    './pages/model': pagesModel,
    './pages/document': pagesDocument,
    './pages/serialize': { treeMarkdown: () => '' },
    './markmapLib/markmap-lib': { Transformer: class { transform(t) { return { root: { t: 'root', v: t, c: [] } }; } } },
    'randomcolor': () => '#3b82f6',
    './lang/helpers': { t: k => k },
    'dom-to-image': {},
    './dom-to-image-more.js': {}
  }).MindMapView;

  const view = Object.create(MindMapView.prototype);
  let renders = 0;
  let saves = 0;
  view.file = { path: 'Raw/demo.md' };
  view.plugin = { settings: { headLevel: 2 } };
  view.app = { workspace: { getActiveFile: () => ({ basename: 'demo' }) } };
  view.renderActivePage = () => { renders++; if (view.mindmap) view.mindmap.root = null; };
  view.requestSave = () => { saves++; };
  view.clear = () => {};

  const v1 = '---\nmindmap-plugin: basic\n---\n\n# V1\n- A';
  const v2 = '---\nmindmap-plugin: basic\n---\n\n# V2 Restored\n- B';
  view.setViewData(v1, false);
  assert.equal(view.canUndoDocument(), false);
  assert.equal(view.canRedoDocument(), false);

  // 1. Simulate Version History restore overwriting same file
  view.setViewData(v2, true);
  assert.equal(view.canUndoDocument(), true);
  assert.equal(view.canRedoDocument(), false);

  // Undo reverts back to V1
  assert.equal(view.undoDocument(), true);
  assert.equal(view.data, v1);
  assert.equal(view.canUndoDocument(), false);
  assert.equal(view.canRedoDocument(), true);
  assert.ok(saves >= 1);

  // Redo restores V2
  assert.equal(view.redoDocument(), true);
  assert.equal(view.data, v2);
  assert.equal(view.canUndoDocument(), true);
  assert.equal(view.canRedoDocument(), false);

  // 2. Fulltext edit pushes undo snapshot and supports undo/redo
  view.mindmap = {
    root: {},
    getTreeMarkdown: () => '# V2 Restored\n- B',
    relations: { markdown: () => '', snapshot: () => [] },
    summaries: { markdown: () => '', data: () => [] },
    boundaries: { markdown: () => '', snapshot: () => [] },
    grafts: { markdown: () => '' }
  };
  const res = view.applyFullTextMarkdown('# V3 Fulltext\n- C');
  assert.equal(res.ok, true);
  assert.ok(view.data.includes('# V3 Fulltext'));
  assert.equal(view.canUndoDocument(), true);
  assert.equal(view.undoDocument(), true);
  assert.ok(view.data.includes('# V2 Restored'));
  assert.equal(view.redoDocument(), true);
  assert.ok(view.data.includes('# V3 Fulltext'));

  // 3. New canvas command clears document redo after undo
  assert.equal(view.undoDocument(), true);
  assert.equal(view.canRedoDocument(), true);
  view.clearDocumentRedo();
  assert.equal(view.canRedoDocument(), false);
});

test('Node click reliably emits nodeSelectClick on mousedown->mouseup even if native click is dropped, but ignores drag >= 8px', () => {
  const MindMap = loadTs('src/mindmap/mindmap.ts', {
    '../nodeStyles': loadTs('src/nodeStyles.ts'),
    './StyleNodes': { default: class {}, ChangeNodeStyle: class {} },
    './Cmds': { SetLayoutDirect: class {}, SetNodesExpansion: class {}, SetLevelExpansion: class {}, SetPageTheme: class {} },
    './layout-config': loadTs('src/mindmap/layout-config.ts'),
    './drag-drop': loadTs('src/mindmap/drag-drop.ts'),
    './node-images': loadTs('src/mindmap/node-images.ts'),
    './image-lightbox': { default: class {} },
    './theme-config': loadTs('src/mindmap/theme-config.ts'),
    './INode': { default: class {} },
    '../summary/manager': { default: class {} },
    '../relations/manager': { default: class {} },
    '../boundaries/manager': { default: class {} },
    '../grafts/manager': { default: class {} },
    './keyword-highlights': { default: class {} },
    './view-history': { default: class {} },
    './text-format': { default: class {} },
    './internal-link-picker': { default: class {}, formatInternalLink: () => '' },
    './NodeNotePopover': { default: class {} },
    './search-bar': { default: class {} },
    './shortcuts-modal': { default: class {} },
    './icon-panel': { default: class {} },
    './minimap': { default: class {} },
    './status-capsule': { default: class {} },
    './node-note': loadTs('src/mindmap/node-note.ts'),
    './style-clipboard': { styleClipboard: {} },
    './Layout': { default: class {} },
    'obsidian': { Notice: class {}, Platform: {} },
    'svg.js': () => ({}),
    '../MindMapView': { MindMapView: class {}, uuid: () => 'id' },
    '../constants': loadTs('src/constants.ts'),
    './Execute': { default: class {} },
    './clipboard': { serializeSubtree: () => '', serializeForest: () => '', parseSubtree: () => [], clipboardAction: () => {} },
    './selection': { selectionRoots: () => [], containsNode: () => false, selectionRect: () => ({}), intersectsRect: () => false },
    '../pages/serialize': { treeMarkdown: () => '' },
    './import/xmindZen': { default: {} },
    'jszip': {},
    'src/lang/helpers': { t: k => k }
  }).default;

  const emitted = [];
  const fakeNode = { id: 'n1', data: { id: 'n1', text: 'Topic' } };
  const nodeEl = { getAttribute: () => 'n1', closest: sel => sel === '.mm-node' ? nodeEl : null };
  const map = Object.create(MindMap.prototype);
  map.isNodeEditorTarget = () => false;
  map.endEditorDrag = () => {};
  map.getNodeById = () => fakeNode;
  map.getSelectedNodes = () => [fakeNode];
  map.setSelectedNodes = () => {};
  map.emit = (ev, data) => emitted.push([ev, data]);

  // 1. Small trackpad jitter (3px) between mousedown & mouseup still emits nodeSelectClick even without click event
  map.appMouseDown({ button: 0, target: nodeEl, clientX: 200, clientY: 150 });
  map.appMouseUp({ type: 'mouseup', button: 0, clientX: 202, clientY: 152 });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0][0], 'nodeSelectClick');
  assert.equal(emitted[0][1], fakeNode);

  // 2. Real drag (>= 8px) does NOT emit nodeSelectClick
  map._lastNodeSelectEmitAt = 0;
  map.appMouseDown({ button: 0, target: nodeEl, clientX: 200, clientY: 150 });
  map.appMouseUp({ type: 'mouseup', button: 0, clientX: 220, clientY: 150 });
  assert.equal(emitted.length, 1);
});

test('Right-side panels all have tooltip-free close buttons, and split-outline hides canvas & split buttons', () => {
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      hidden: false,
      disabled: false,
      textContent: '',
      value: '',
      title: '',
      dataset: {},
      children: [],
      attrs: {},
      listeners: {},
      style: { setProperty() {} },
      classList: {
        set: new Set(),
        add(...cs) { cs.forEach(c => this.set.add(c)); },
        remove(...cs) { cs.forEach(c => this.set.delete(c)); },
        toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); },
        contains(c) { return this.set.has(c); }
      },
      append(...nodes) { nodes.forEach(n => { if (n) this.children.push(n); }); },
      appendChild(n) { this.children.push(n); return n; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      removeEventListener() {},
      click() { (this.listeners.click || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {} })); },
      focus() {},
      setSelectionRange() {}
    };
    return el;
  };
  const walk = (root, pred, out = []) => {
    if (pred(root)) out.push(root);
    for (const c of root.children || []) walk(c, pred, out);
    return out;
  };
  const doc = {
    createElement: makeEl,
    addEventListener() {},
    removeEventListener() {},
    defaultView: { addEventListener() {}, removeEventListener() {}, requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame() {} }
  };
  const parentHost = makeEl('div');
  const host = makeEl('div');
  host.ownerDocument = doc;
  host.parentElement = parentHost;
  host.clientWidth = 1200;

  const Outline = loadTs('src/MindMapOutline.ts', {
    obsidian: { Component: class {}, MarkdownRenderer: { renderMarkdown() {} }, Menu: class {}, Notice: class {}, Platform: { isMobile: false } },
    './lang/helpers': { t: k => k },
    './MindMapView': { MindMapView: class {} },
    './mindmap/INode': { default: class {} },
    './mindmap/mindmap': { default: class {} },
    './mindmap/outline-drag': { outlineDropPlan: () => null },
    './mindmap/outline-text': { outlineDraftValue: () => '', outlineInsertText: () => ({ value: '', cursor: 0 }) },
    './mindmap/node-images': { createNodeImageFile: async () => '', nodeImageMarkdown: () => '', pickLocalImageFiles: async () => [] },
    './mindmap/raw-node': { rawNodeBlocks: () => [] },
    './mindmap/selection': { containsNode: () => false },
    './mindmap/unified-menu': loadTs('src/mindmap/unified-menu.ts'),
    './mindmap/inline-code-copy': loadTs('src/mindmap/inline-code-copy.ts'),
    './pages/serialize': { treeMarkdown: () => '' }
  }).default;

  const map = {
    root: null,
    selectNode: null,
    exec: { history: { canUndo: () => false, canRedo: () => false } },
    on() {},
    off() {},
    emit() {},
    refresh() {},
    centerOnNode() {}
  };
  let closed = 0;
  const outline = new Outline(map, { addChild: c => c }, host, () => { closed++; outline.setActive(false); });
  outline.setActive(true);
  const canvasBtn = walk(outline.element, e => e.dataset?.action === 'canvas')[0];
  const splitBtn = walk(outline.element, e => e.dataset?.action === 'split')[0];
  const closeBtn = walk(outline.element, e => String(e.className).includes('mm-outline-close'))[0];

  assert.ok(canvasBtn && splitBtn && closeBtn);
  assert.equal(closeBtn.getAttribute('aria-label'), null);
  assert.equal(canvasBtn.hidden, false);
  assert.equal(splitBtn.hidden, false);

  // Enter split-outline: canvas and split buttons are hidden
  outline.toggleSplit();
  assert.equal(outline.splitMode, true);
  assert.equal(canvasBtn.hidden, true);
  assert.equal(splitBtn.hidden, true);

  // Click close button: closes split-outline and resets splitMode
  closeBtn.click();
  assert.equal(closed, 1);
  assert.equal(outline.splitMode, false);

  // Icon panel close button also has no aria-label tooltip
  const IconPanel = loadTs('src/mindmap/icon-panel.ts', {
    './mindmap': { default: class {} },
    '../lang/helpers': { t: k => k },
    './node-icons': loadTs('src/mindmap/node-icons.ts')
  }).default;
  const iconPanel = new IconPanel(map, host);
  const iconClose = walk(iconPanel.element, e => String(e.className).includes('mm-drawer-close'))[0];
  assert.ok(iconClose);
  assert.equal(iconClose.getAttribute('aria-label'), null);
});

test('Unified menu styles nested subMenu/submenu and places submenus cleanly beside parent without overlap', () => {
  const { computeSubmenuPosition, unifyMenu } = loadTs('src/mindmap/unified-menu.ts');

  // 1. Right-edge ellipsis menu flips submenu cleanly to the LEFT (zero overlap)
  const leftPos = computeSubmenuPosition(
    { left: 1200, top: 44, right: 1420, bottom: 420, width: 220, height: 376 },
    { left: 1206, top: 210, right: 1414, bottom: 244, width: 208, height: 34 },
    { width: 212, height: 160 },
    1440, 900, 6
  );
  assert.equal(leftPos.side, 'left');
  assert.equal(leftPos.left, 1200 - 212 - 6);
  assert.ok(leftPos.left + 212 < 1200, 'submenu must not overlap parent menu');
  assert.equal(leftPos.top, 204);

  // 2. Left/mid menu opens submenu cleanly to the RIGHT (zero overlap)
  const rightPos = computeSubmenuPosition(
    { left: 120, top: 80, right: 340, bottom: 420, width: 220, height: 340 },
    { left: 126, top: 150, right: 334, bottom: 184, width: 208, height: 34 },
    { width: 212, height: 160 },
    1440, 900, 6
  );
  assert.equal(rightPos.side, 'right');
  assert.equal(rightPos.left, 346);
  assert.ok(rightPos.left > 340);

  // 3. unifyMenu unifies subMenu added AFTER unifyMenu (e.g. file-menu plugins) and positions beside parent
  const makeMenuDom = (rect) => {
    const classes = new Set(['menu']);
    return {
      isConnected: true,
      style: { left: '', top: '', right: '', bottom: '' },
      dataset: {},
      classList: {
        add(...cs) { cs.forEach(c => classes.add(c)); },
        contains(c) { return classes.has(c); }
      },
      contains: () => false,
      querySelector: () => null,
      getBoundingClientRect: () => rect,
      ownerDocument: {
        documentElement: { clientWidth: 1440, clientHeight: 900 },
        defaultView: { innerWidth: 1440, innerHeight: 900 }
      }
    };
  };
  const parentDom = makeMenuDom({ left: 1200, top: 44, right: 1420, bottom: 420, width: 220, height: 376 });
  const subDom = makeMenuDom({ left: 1220, top: 200, right: 1432, bottom: 360, width: 212, height: 160 });
  let subNative = true;
  const subMenu = {
    dom: subDom,
    setUseNativeMenu(v) { subNative = v; },
    showAtPosition() {
      // Simulate Obsidian overlapping parent at right edge
      subDom.style.left = '1220px';
      subDom.style.top = '200px';
    }
  };
  let rootNative = true;
  const rootMenu = {
    dom: parentDom,
    items: [],
    setUseNativeMenu(v) { rootNative = v; },
    showAtMouseEvent() {}
  };
  unifyMenu(rootMenu);
  // Simulate Obsidian core / file-menu adding "Open current note's..." submenu AFTER onPaneMenu
  rootMenu.items.push({ subMenu, dom: null });
  rootMenu.showAtMouseEvent({});
  assert.equal(rootNative, false);
  assert.equal(subNative, false);
  assert.equal(subDom.classList.contains('mm-pane-menu'), true);
  assert.equal(subDom.classList.contains('mm-pane-submenu'), true);

  subMenu.showAtPosition({ x: 1420, y: 200 });
  assert.equal(subDom.style.left, `${1200 - 212 - 6}px`);
  assert.equal(subDom.dataset.mmSide, 'left');
  parentDom.isConnected = false;
  subDom.isConnected = false;

  // 4. Lazy click-created `new Menu()` (like Obsidian's "Open current note's...") is intercepted on Menu.prototype:
  // disables native macOS NSMenu, applies white card style, and opens cleanly beside the main menu
  class FakeObsidianMenu {
    constructor(dom) {
      this.dom = dom;
      this.items = [];
      this.useNativeMenu = true;
      this._hideCbs = [];
    }
    setUseNativeMenu(v) { this.useNativeMenu = v; }
    onHide(cb) { this._hideCbs.push(cb); }
    hide() { this.dom.isConnected = false; this._hideCbs.forEach(fn => fn()); }
    showAtMouseEvent() { this.showAtPosition({ x: 1300, y: 200 }); }
    showAtPosition() {
      this.dom.style.left = '1220px';
      this.dom.style.top = '200px';
    }
  }
  const paneDom = makeMenuDom({ left: 1200, top: 44, right: 1420, bottom: 420, width: 220, height: 376 });
  const paneMenu = unifyMenu(new FakeObsidianMenu(paneDom));
  paneMenu.showAtMouseEvent({});

  // User clicks "Open current note's..." which spawns a brand new FakeObsidianMenu() at click time
  const lazySubDom = makeMenuDom({ left: 1220, top: 200, right: 1432, bottom: 360, width: 212, height: 160 });
  const lazySub = new FakeObsidianMenu(lazySubDom);
  lazySub.showAtMouseEvent({});
  assert.equal(lazySub.useNativeMenu, false, 'lazy submenu must disable macOS native NSMenu');
  assert.equal(lazySubDom.classList.contains('mm-pane-menu'), true);
  assert.equal(lazySubDom.classList.contains('mm-pane-submenu'), true);
  assert.equal(lazySubDom.style.left, `${1200 - 212 - 6}px`);
  assert.equal(lazySubDom.dataset.mmSide, 'left');

  // After paneMenu hides, unrelated menus outside mindmap are untouched
  paneMenu.hide();
  const unrelatedDom = makeMenuDom({ left: 100, top: 100, right: 300, bottom: 250, width: 200, height: 150 });
  const unrelated = new FakeObsidianMenu(unrelatedDom);
  unrelated.showAtMouseEvent({});
  assert.equal(unrelated.useNativeMenu, true);
  assert.equal(unrelatedDom.classList.contains('mm-pane-menu'), false);
});

test('insertNodeSnippet places cursor in the middle blank line of inserted code blocks', async () => {
  const { insertNodeSnippet } = loadTs('src/mindmap/text-format.ts', {
    obsidian: { Notice: class {} },
    '../lang/helpers': { t: k => k },
    './style-clipboard': { styleClipboard: {} },
    './text-presets': { copyInlineTextStyle: () => null, pasteInlineTextStyle: () => null },
    './unified-menu': loadTs('src/mindmap/unified-menu.ts')
  });

  // Mock contentEditable editor with <br> line breaks (matching Chromium innerText layout)
  const buildEditor = (text) => {
    const childNodes = [];
    const parts = text.split('\n');
    parts.forEach((p, idx) => {
      if (p.length) childNodes.push({ nodeType: 3, textContent: p });
      if (idx < parts.length - 1) childNodes.push({ nodeType: 1, tagName: 'BR' });
    });
    const editor = { childNodes };
    childNodes.forEach(c => { c.parentNode = editor; });
    const range = {
      startContainer: null, startOffset: -1, endContainer: null, endOffset: -1,
      setStart(n, o) { this.startContainer = n; this.startOffset = o; },
      setEnd(n, o) { this.endContainer = n; this.endOffset = o; }
    };
    const selection = { range: null, removeAllRanges() { this.range = null; }, addRange(r) { this.range = r; } };
    editor.ownerDocument = {
      createTreeWalker() {
        let i = 0;
        return { nextNode: () => (i < childNodes.length ? childNodes[i++] : null) };
      },
      createRange: () => range,
      defaultView: { getSelection: () => selection }
    };
    return { editor, selection };
  };

  // 1. Empty node + plain code block ```\n\n``` -> caret right between 1st <br> and 2nd <br>
  const node = {
    data: { id: 'n1', text: '', isEdit: false },
    getId: () => 'n1',
    contentEl: null,
    edit() {
      const built = buildEditor(this.data.text);
      this.contentEl = built.editor;
      this._sel = built.selection;
      this.data.isEdit = true;
    }
  };
  const map = {
    isComposing: false,
    editNode: null,
    getNodeById: () => node,
    finishEditingForHistory() {},
    setSelectedNodes() {},
    execute(cmd, payload) { if (cmd === 'changeNodeText') payload.node.data.text = payload.text; }
  };

  insertNodeSnippet(map, node, '```\n\n```', { focusEdit: true, cursorOffset: 4 });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(node.data.text, '```\n\n```');
  // childNodes: [Text("```"), BR(idx 1), BR(idx 2), Text("```")] -> middle line is (editor, 2)
  assert.equal(node._sel.range.startContainer, node.contentEl);
  assert.equal(node._sel.range.startOffset, 2);
  assert.equal(node._sel.range.endOffset, 2);

  // 2. Non-empty node + ```python\n\n``` -> caret right between the two <br> inside the appended code fence
  node.data.text = 'Title';
  node.data.isEdit = false;
  map.editNode = null;
  insertNodeSnippet(map, node, '```python\n\n```', { focusEdit: true, cursorOffset: '```python\n'.length });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(node.data.text, 'Title\n```python\n\n```');
  // childNodes: [Text("Title"), BR(1), Text("```python"), BR(3), BR(4), Text("```")] -> middle line is (editor, 4)
  assert.equal(node._sel.range.startContainer, node.contentEl);
  assert.equal(node._sel.range.startOffset, 4);
  assert.equal(node._sel.range.endOffset, 4);
});

test('enhanceInlineCodeCopy decorates inline <code> only (not <pre><code>) and copies exact text on click', async () => {
  const { enhanceInlineCodeCopy } = loadTs('src/mindmap/inline-code-copy.ts');
  let copiedText = '';
  const makeNode = (tag, text = '', inPre = false) => {
    const classes = new Set();
    const listeners = {};
    const node = {
      tagName: tag.toUpperCase(),
      textContent: text,
      className: '',
      innerHTML: '',
      children: [],
      parentNode: null,
      parentElement: null,
      classList: {
        add(...cs) { cs.forEach(c => classes.add(c)); },
        remove(...cs) { cs.forEach(c => classes.delete(c)); },
        contains(c) { return classes.has(c); }
      },
      closest: sel => (sel === 'pre' && inPre ? {} : null),
      insertBefore(newChild, refChild) {
        const idx = this.children.indexOf(refChild);
        if (idx >= 0) this.children.splice(idx, 0, newChild);
        else this.children.push(newChild);
        newChild.parentNode = this;
        newChild.parentElement = this;
        return newChild;
      },
      appendChild(child) {
        if (child.parentNode) {
          const i = child.parentNode.children.indexOf(child);
          if (i >= 0) child.parentNode.children.splice(i, 1);
        }
        this.children.push(child);
        child.parentNode = this;
        child.parentElement = this;
        return child;
      },
      addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
      click() { (listeners.click || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {} })); }
    };
    return node;
  };
  const doc = {
    createElement: tag => makeNode(tag),
    defaultView: { navigator: { clipboard: { writeText: async t => { copiedText = t; } } } }
  };
  const container = makeNode('div');
  container.ownerDocument = doc;
  const p = makeNode('p');
  container.appendChild(p);
  const inlineCode = makeNode('code', 'git status', false);
  p.appendChild(inlineCode);
  const blockCode = makeNode('code', 'const x = 1;', true);
  container.appendChild(blockCode);
  container.querySelectorAll = sel => (sel === 'code' ? [inlineCode, blockCode] : []);

  const decorated = enhanceInlineCodeCopy(container);
  assert.equal(decorated, 1);
  // Idempotent on re-run
  assert.equal(enhanceInlineCodeCopy(container), 0);

  const wrap = p.children[0];
  assert.equal(wrap.className, 'mm-inline-code-wrap');
  const btn = wrap.children[1];
  assert.equal(btn.className, 'mm-inline-code-copy-btn');
  btn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(copiedText, 'git status');
});

test('Node note popover anchors directly to the right of the note icon and never jumps far away', () => {
  const { computeNotePopoverPosition } = loadTs('src/mindmap/NodeNotePopover.ts', {
    obsidian: { MarkdownRenderer: { renderMarkdown: async () => {} } },
    '../lang/helpers': { t: k => k },
    './node-note': loadTs('src/mindmap/node-note.ts'),
    './inline-code-copy': loadTs('src/mindmap/inline-code-copy.ts')
  });

  // 1. Standard placement: directly 8px to the right of the 21x21 note icon
  const p1 = computeNotePopoverPosition(
    { left: 500, top: 200, right: 521, bottom: 221, width: 21, height: 21 },
    { width: 390, height: 220 },
    1440, 900, 8
  );
  assert.equal(p1.left, 529);
  assert.equal(p1.top, 194);
  assert.equal(p1.maxWidth, undefined);

  // 2. Moderately close to right edge (300px left on right): stays RIGHT of icon with adaptive maxWidth instead of jumping across node
  const p2 = computeNotePopoverPosition(
    { left: 1100, top: 200, right: 1121, bottom: 221, width: 21, height: 21 },
    { width: 390, height: 220 },
    1440, 900, 8
  );
  assert.equal(p2.left, 1129);
  assert.equal(p2.maxWidth, 301);

  // 3. Jammed at far right edge (<240px on right): flips immediately 8px to the LEFT of the icon (still right next to icon)
  const p3 = computeNotePopoverPosition(
    { left: 1360, top: 200, right: 1381, bottom: 221, width: 21, height: 21 },
    { width: 390, height: 220 },
    1440, 900, 8
  );
  assert.equal(p3.left, 1360 - 390 - 8);
});

test('Mobile touch gestures support single-finger pan and two-finger pinch zoom without breaking text editing', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/mindmap/mindmap.ts'), 'utf8');
  assert.match(src, /addEventListener\('touchstart',\s*this\.appTouchStart,\s*\{\s*passive:\s*false\s*\}\)/);
  assert.match(src, /addEventListener\('touchmove',\s*this\.appTouchMove,\s*\{\s*passive:\s*false\s*\}\)/);
  assert.match(src, /removeEventListener\('touchstart',\s*this\.appTouchStart\)/);

  // Extract pure logic via MindMap prototype methods using a lightweight harness
  const ts = require('typescript');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
  }).outputText;
  const noop = () => {};
  const stub = new Proxy(function () {}, {
    get: () => stub,
    apply: () => ({}),
    construct: () => ({})
  });
  const fakeReq = id => {
    if (id === 'obsidian') return { Notice: class {}, Menu: class {}, Platform: { isDesktop: false, isMobile: true }, MarkdownRenderer: {} };
    return stub;
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', transpiled)(fakeReq, mod, mod.exports);
  const MindMap = mod.exports.default;

  const events = [];
  const vp = {
    scrollLeft: 1000,
    scrollTop: 800,
    scrollWidth: 8000,
    scrollHeight: 8000,
    clientWidth: 390,
    clientHeight: 640,
    clientLeft: 0,
    clientTop: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 640 }),
    ownerDocument: null
  };
  const fakeMap = Object.create(MindMap.prototype);
  fakeMap.containerEL = vp;
  fakeMap.appEl = {
    style: {},
    getBoundingClientRect: () => ({ left: -vp.scrollLeft + (fakeMap.zoomOffset?.x || 0), top: -vp.scrollTop + (fakeMap.zoomOffset?.y || 0), width: 8000, height: 8000 })
  };
  fakeMap.mindScale = 100;
  fakeMap.disposed = false;
  fakeMap._suppressClickUntil = 0;
  fakeMap.isNodeEditorTarget = target => !!(target && target.isEditor);
  fakeMap.emit = name => events.push(name);
  fakeMap.viewHistory = { changed: noop };

  // 1. Single-finger pan: small movement (<6px) does not pan or preventDefault
  let prevented = false;
  fakeMap.appTouchStart({ touches: [{ clientX: 200, clientY: 300 }], target: {}, preventDefault: () => { prevented = true; } });
  fakeMap.appTouchMove({ touches: [{ clientX: 203, clientY: 302 }], target: {}, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(vp.scrollLeft, 1000);

  // Larger movement (>=6px) activates pan, then moves canvas smoothly
  fakeMap.appTouchMove({ touches: [{ clientX: 215, clientY: 310 }], target: {}, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  fakeMap.appTouchMove({ touches: [{ clientX: 265, clientY: 340 }], target: {}, preventDefault: () => { prevented = true; } });
  // Dragging finger right (+50) and down (+30) reduces scrollLeft/scrollTop
  assert.equal(vp.scrollLeft, 950);
  assert.equal(vp.scrollTop, 770);
  fakeMap.appTouchEnd({ touches: [], type: 'touchend' });
  assert.ok(fakeMap._suppressClickUntil > Date.now());

  // 2. Two-finger pinch zoom scales proportionally around midpoint
  const beforeScale = fakeMap.mindScale;
  let pinchPrevented = false;
  fakeMap.appTouchStart({
    touches: [{ clientX: 150, clientY: 300 }, { clientX: 250, clientY: 300 }],
    target: {},
    preventDefault: () => { pinchPrevented = true; }
  });
  assert.equal(pinchPrevented, true);
  fakeMap.appTouchMove({
    touches: [{ clientX: 100, clientY: 300 }, { clientX: 300, clientY: 300 }],
    target: {},
    preventDefault: () => {}
  });
  assert.equal(Math.round(fakeMap.mindScale), Math.round(beforeScale * 2));

  // Transitioning from 2 fingers to 1 finger keeps gesture continuous without jumping
  const leftBeforeDrop = vp.scrollLeft;
  fakeMap.appTouchEnd({ touches: [{ clientX: 100, clientY: 300 }], type: 'touchend' });
  assert.equal(vp.scrollLeft, leftBeforeDrop);
  fakeMap.appTouchEnd({ touches: [], type: 'touchend' });

  // 3. Touch inside node editor is never hijacked
  const leftEditor = vp.scrollLeft;
  fakeMap.appTouchStart({ touches: [{ clientX: 100, clientY: 100 }], target: { isEditor: true }, preventDefault: () => {} });
  fakeMap.appTouchMove({ touches: [{ clientX: 180, clientY: 180 }], target: { isEditor: true }, preventDefault: () => {} });
  assert.equal(vp.scrollLeft, leftEditor);
});

test('Mobile format panel and structure/theme pickers open full-height bottom sheets without capsule overlap', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  assert.match(css, /\.is-mobile\s+\.mm-viewport\s*\{\s*touch-action:\s*none;/);
  assert.match(css, /\.mm-side-panel\.mm-mobile-panel,\s*\.mm-icon-panel\.mm-mobile-panel\s*\{[\s\S]*height:\s*min\(62%,\s*520px\)/);
  assert.match(css, /\.mm-canvas-flyout\.mm-mobile-flyout\s*\{[\s\S]*height:\s*min\(62%,\s*520px\)/);
  assert.match(css, /\.mm-view-body:has\(\.mm-mobile-panel:not\(\[hidden\]\)\)\s+\.mm-floating-capsule/);
  assert.match(css, /\.mm-view-body:has\(\.mm-side-panel:not\(\[hidden\]\):not\(\.mm-mobile-panel\)\)\s+\.mm-floating-capsule/);

  const panelSrc = fs.readFileSync(path.join(__dirname, '..', 'src/MindMapPanel.ts'), 'utf8');
  assert.doesNotMatch(panelSrc, /openCanvasFlyout\(kind:\s*'structure'\s*\|\s*'theme'\)\s*\{\s*if\s*\(this\.mobile\)\s*return;/);
  assert.match(panelSrc, /mm-mobile-flyout/);
  assert.match(panelSrc, /mm-mobile-sheet-handle/);
  assert.match(panelSrc, /if\s*\(this\.mobile\s*&&\s*!nodes\.length\s*&&\s*!this\.userPinned\s*&&\s*this\.activeTab\s*===\s*'style'\)\s*this\.hide\(\);/);

  const iconSrc = fs.readFileSync(path.join(__dirname, '..', 'src/mindmap/icon-panel.ts'), 'utf8');
  assert.match(iconSrc, /mm-mobile-panel/);
  assert.match(iconSrc, /mm-mobile-sheet-handle/);
});
