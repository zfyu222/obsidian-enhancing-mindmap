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

const History = load('src/mindmap/History.ts').default;
const pagesModel = load('src/pages/model.ts');
const relationsModel = load('src/relations/model.ts');
const styles = load('src/nodeStyles.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMarkdown = load('src/summary/markdown.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
const layoutConfig = load('src/mindmap/layout-config.ts');
const themeConfig = load('src/mindmap/theme-config.ts');
const boundariesModel = load('src/boundaries/model.ts');
const graftsModel = load('src/grafts/model.ts');
const serialize = load('src/pages/serialize.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
const documentModule = load('src/pages/document.ts', {
  '../relations/model': relationsModel,
  '../summary/markdown': summaryMarkdown,
  '../mindmap/layout-config': layoutConfig,
  '../mindmap/theme-config': themeConfig,
  '../boundaries/model': boundariesModel,
  './model': pagesModel
});

test('History supports >= 100 undo/redo steps and tracks execute/undo/redo transition state', () => {
  const history = new History();
  assert.ok(history.limit >= 100);
  let value = 0;
  const seen = [];
  for (let i = 1; i <= 12; i++) {
    const prev = i - 1;
    const next = i;
    history.execute({
      name: `step-${i}`,
      execute() { seen.push(`exec:${history.transition}`); value = next; return true; },
      undo() { seen.push(`undo:${history.transition}`); value = prev; },
      redo() { seen.push(`redo:${history.transition}`); value = next; }
    });
  }
  assert.equal(value, 12);
  assert.equal(history.undos.length, 12);
  assert.equal(history.transition, 'none');

  for (let i = 11; i >= 0; i--) {
    history.undo();
    assert.equal(value, i);
  }
  assert.equal(history.canUndo(), false);
  assert.equal(history.redos.length, 12);

  for (let i = 1; i <= 12; i++) {
    history.redo();
    assert.equal(value, i);
  }
  assert.equal(history.canRedo(), false);
  assert.ok(seen.includes('exec:execute'));
  assert.ok(seen.includes('undo:undo'));
  assert.ok(seen.includes('redo:redo'));
});

function makeViewHarness(initialMd) {
  const View = load('src/MindMapView.ts', {
    obsidian: { TextFileView: class {}, Notice: class {}, Platform: { isMobile: false }, Menu: class {} },
    './constants': { mindmapViewType: 'mindmapView', MD_FORMAT: 'md' },
    './mindmap/mindmap': { default: class {} },
    './mindmap/INode': { default: class {} },
    './markmapLib/markmap-lib': { Transformer: class {} },
    './grafts/model': graftsModel,
    './relations/model': relationsModel,
    './summary/markdown': summaryMarkdown,
    './mindmap/layout-config': layoutConfig,
    './mindmap/theme-config': themeConfig,
    './boundaries/model': boundariesModel,
    './pages/document': documentModule,
    './pages/model': pagesModel,
    './pages/serialize': serialize,
    './lang/helpers': { t: x => x }
  }).MindMapView;

  let seq = 0;
  function parseTree(md) {
    const lines = md.split('\n').filter(l => l.trim());
    let root = null;
    for (const line of lines) {
      const text = line.replace(/^(#+\s+|-\s+)/, '').trim();
      const node = { id: `n-${++seq}`, text, children: [] };
      if (!root) { node.isRoot = true; root = node; }
      else root.children.push(node);
    }
    return root || { id: `n-${++seq}`, text: 'Root', isRoot: true, children: [] };
  }

  let renderCount = 0;
  const view = Object.create(View.prototype);
  const fileObj = { path: 'test.md' };
  Object.assign(view, {
    file: fileObj,
    historyFilePath: 'test.md',
    plugin: { settings: { headLevel: 1, keepRawNodeMarkdown: false } },
    app: { metadataCache: { getFileCache: () => null } },
    data: initialMd,
    lastSyncedData: initialMd,
    yamlString: '',
    docUndoStack: [],
    docRedoStack: [],
    sessionUndoSnapshots: [],
    sessionRedoSnapshots: [],
    recentSavedDocs: [],
    restoringDocHistory: false,
    requestSave() {},
    getFrontMatter() { return ''; },
    getMdText(d) { return d; },
    mdToData(tree) { return parseTree(tree); },
    commitDraft() {},
    toolbar: { update() {} },
    pageTabs: { render() {} }
  });

  view.renderActivePage = function () {
    renderCount++;
    this.sessionUndoSnapshots = [];
    this.sessionRedoSnapshots = [];
    const page = this.activePage();
    const rootData = this.pageData(page);
    const makeNode = (d, parent) => {
      const n = { data: { ...d }, children: [], parent, getId() { return this.data.id; } };
      (d.children || []).forEach(c => n.children.push(makeNode(c, n)));
      return n;
    };
    const root = makeNode(rootData, null);
    const history = new History(100);
    const map = {
      root,
      exec: {
        history,
        undo() { history.undo(); },
        redo() { history.redo(); }
      },
      getTreeMarkdown() { return serialize.treeMarkdown(this.root, 1, false); },
      addChild(text) {
        const child = { data: { id: `c-${++seq}`, text }, children: [], parent: root, getId() { return this.data.id; } };
        history.execute({
          name: 'addNode',
          execute() { root.children.push(child); view.saveDocument(); return true; },
          undo() { root.children.pop(); view.saveDocument(); },
          redo() { root.children.push(child); view.saveDocument(); }
        });
      },
      undo() {
        if (history.canUndo()) history.undo();
        else view.undoDocument();
      },
      redo() {
        if (history.canRedo()) history.redo();
        else view.redoDocument();
      }
    };
    this.mindmap = map;
  };

  view.loadPages();
  view.renderActivePage();
  return { view, fileObj, getRenderCount: () => renderCount };
}

test('stale self-save echoes and identical setViewData never wipe multi-step undo/redo history', () => {
  const { view, fileObj, getRenderCount } = makeViewHarness('# Root');
  const initialRenders = getRenderCount();
  const snapshots = [view.data];

  // Perform 6 edits
  for (let i = 1; i <= 6; i++) {
    view.mindmap.addChild(`Step ${i}`);
    snapshots.push(view.data);
  }
  assert.equal(view.mindmap.exec.history.undos.length, 6);

  // Stale disk echo from Step 3 (debounced save echo) must be ignored
  view.onQuickPreview(fileObj, snapshots[3]);
  assert.equal(getRenderCount(), initialRenders, 'stale self-save echo must not re-render');
  assert.equal(view.data, snapshots[6]);
  assert.equal(view.mindmap.exec.history.undos.length, 6);

  // Identical setViewData (with trailing newline) must not destroy exec.history
  view.setViewData(snapshots[6] + '\n', false);
  assert.equal(getRenderCount(), initialRenders, 'identical setViewData must not re-render');
  assert.equal(view.mindmap.exec.history.undos.length, 6);

  // Undo all 6 steps cleanly
  for (let i = 5; i >= 0; i--) {
    view.mindmap.undo();
    assert.equal(view.data, snapshots[i]);
  }
  assert.equal(view.mindmap.exec.history.redos.length, 6);

  // Redo all 6 steps cleanly
  for (let i = 1; i <= 6; i++) {
    view.mindmap.redo();
    assert.equal(view.data, snapshots[i]);
  }
});

test('multi-step undo and redo seamlessly survive page switches across 7 edits', () => {
  const initial = [
    '<!-- mm:page {"id":"pg-1","name":"Page 1"} -->',
    '# Page One',
    '',
    '<!-- mm:page {"id":"pg-2","name":"Page 2"} -->',
    '# Page Two'
  ].join('\n');
  const { view } = makeViewHarness(initial);
  const expected = [view.data];

  // 4 edits on Page 1
  for (let i = 1; i <= 4; i++) {
    view.mindmap.addChild(`P1-${i}`);
    expected.push(view.data);
  }

  // Switch to Page 2 (flushes Page 1's 4 edits to docUndoStack)
  view.setActivePage('pg-2');
  assert.equal(view.activePageId, 'pg-2');

  // 3 edits on Page 2
  for (let i = 1; i <= 3; i++) {
    view.mindmap.addChild(`P2-${i}`);
    expected.push(view.data);
  }

  // Undo all 7 steps (3 on Page 2 + 4 across Page 1)
  for (let i = 6; i >= 0; i--) {
    view.mindmap.undo();
    assert.equal(view.data.trim(), expected[i].trim(), `undo to step ${i}`);
  }
  assert.equal(view.activePageId, 'pg-1');

  // Redo all 7 steps back to the final state
  for (let i = 1; i <= 7; i++) {
    view.mindmap.redo();
    assert.equal(view.data.trim(), expected[i].trim(), `redo to step ${i}`);
  }
});
