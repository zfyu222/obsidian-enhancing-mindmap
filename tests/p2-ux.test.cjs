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
    './summary/markdown': loadTs('src/summary/markdown.ts', {
      '../nodeStyles': loadTs('src/nodeStyles.ts'),
      '../mindmap/node-icons': loadTs('src/mindmap/node-icons.ts'),
      '../mindmap/node-note': loadTs('src/mindmap/node-note.ts'),
      '../mindmap/raw-node': loadTs('src/mindmap/raw-node.ts')
    }),
    './mindmap/layout-config': loadTs('src/mindmap/layout-config.ts'),
    './mindmap/theme-config': loadTs('src/mindmap/theme-config.ts'),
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
