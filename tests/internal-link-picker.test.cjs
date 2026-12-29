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

function createFakeDom(viewport = { width: 1200, height: 800 }, opts = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const createClassList = (el) => {
    const set = new Set();
    return {
      add(...names) { names.forEach(n => set.add(n)); el._syncClass(set); },
      remove(...names) { names.forEach(n => set.delete(n)); el._syncClass(set); },
      toggle(n, force) { const on = force === undefined ? !set.has(n) : !!force; if (on) set.add(n); else set.delete(n); el._syncClass(set); return on; },
      contains(n) { return set.has(n); },
      _reset(str) { set.clear(); String(str || '').split(/\s+/).filter(Boolean).forEach(n => set.add(n)); }
    };
  };
  const makeEl = (tag) => {
    const listeners = new Map();
    const attrs = new Map();
    let className = '';
    const el = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      children: [],
      parentNode: null,
      style: {},
      dataset: {},
      hidden: false,
      disabled: false,
      tabIndex: 0,
      value: '',
      title: '',
      textContent: '',
      innerHTML: '',
      innerText: '',
      focused: false,
      scrolled: false,
      _rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
      _syncClass(set) { className = Array.from(set).join(' '); },
      get className() { return className; },
      set className(v) { className = String(v || ''); el.classList._reset(className); },
      get firstChild() { return el.children[0] || null; },
      ownerDocument: doc,
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      append(...nodes) { nodes.forEach(n => el.appendChild(n)); },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx >= 0) el.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      remove() {
        if (el.parentNode) el.parentNode.removeChild(el);
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (sel.startsWith('.') && cur.classList?.contains(sel.slice(1))) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      getBoundingClientRect() { return el._rect; },
      focus() { el.focused = true; doc.activeElement = el; },
      scrollIntoView() { el.scrolled = true; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      dispatch(type, extra = {}) {
        const evt = {
          type,
          target: el,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.stopped = true; },
          stopImmediatePropagation() { this.stopped = true; },
          ...extra
        };
        (listeners.get(type) || []).slice().forEach(fn => fn(evt));
        return evt;
      }
    };
    el.classList = createClassList(el);
    return el;
  };
  const win = {
    innerWidth: viewport.width,
    innerHeight: viewport.height,
    getSelection: () => ({ rangeCount: 0, isCollapsed: true }),
    matchMedia: q => ({ matches: q.includes('coarse') ? !!opts.coarse : false }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatch(type, extra = {}) {
      const evt = { type, ...extra };
      (winListeners.get(type) || []).slice().forEach(fn => fn(evt));
      return evt;
    }
  };
  const doc = {
    defaultView: win,
    activeElement: null,
    documentElement: { clientWidth: viewport.width, clientHeight: viewport.height },
    createElement: makeEl,
    addEventListener(type, fn, capture) {
      const key = `${type}:${!!capture}`;
      if (!docListeners.has(key)) docListeners.set(key, []);
      docListeners.get(key).push(fn);
    },
    removeEventListener(type, fn, capture) {
      const key = `${type}:${!!capture}`;
      const arr = docListeners.get(key);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatch(type, extra = {}, capture = true) {
      const evt = {
        type,
        target: doc.body,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.stopped = true; },
        ...extra
      };
      const arr = (docListeners.get(`${type}:${!!capture}`) || []).slice();
      arr.forEach(fn => fn(evt));
      return evt;
    },
    _listenerCount() {
      let count = 0;
      docListeners.forEach(arr => { count += arr.length; });
      winListeners.forEach(arr => { count += arr.length; });
      return count;
    }
  };
  doc.body = makeEl('body');
  return doc;
}

function findAll(root, pred, out = []) {
  if (!root) return out;
  if (pred(root)) out.push(root);
  (root.children || []).forEach(c => findAll(c, pred, out));
  return out;
}

function makeFile(path, mtime = 1000) {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  const folder = parts.length > 1 ? parts.slice(0, -1).join('/') : '/';
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : '';
  const basename = dot > 0 ? name.slice(0, dot) : name;
  return {
    path,
    name,
    basename,
    extension,
    parent: { path: folder },
    stat: { mtime }
  };
}

const pickerMod = load('src/mindmap/internal-link-picker.ts', {
  '../lang/helpers': { t: k => k }
});
const {
  MAX_VISIBLE_LINK_FILES,
  collectVaultLinkFiles,
  filterVaultLinkFiles,
  formatInternalLink,
  computePickerPosition
} = pickerMod;
const InternalLinkPicker = pickerMod.default;

test('collectVaultLinkFiles sorts markdown first, non-current before current, recent before mtime, deduplicates, and falls back to getMarkdownFiles', () => {
  const current = makeFile('Maps/Current.md', 9999);
  const recentOld = makeFile('Notes/RecentOld.md', 100);
  const newerMd = makeFile('Notes/Newer.md', 5000);
  const olderMd = makeFile('Alpha.md', 2000);
  const pdf = makeFile('Assets/Spec.pdf', 8000);
  const app = {
    vault: {
      getFiles: () => [pdf, current, olderMd, recentOld, newerMd, newerMd]
    },
    workspace: {
      getLastOpenFiles: () => ['Notes/RecentOld.md', 'Maps/Current.md']
    }
  };
  const entries = collectVaultLinkFiles(app, 'Maps/Current.md');
  assert.deepEqual(Array.from(entries, e => e.path), [
    'Notes/RecentOld.md',
    'Notes/Newer.md',
    'Alpha.md',
    'Maps/Current.md',
    'Assets/Spec.pdf'
  ]);
  assert.equal(entries[0].folder, 'Notes');
  assert.equal(entries[2].folder, '');
  assert.equal(entries[3].isCurrent, true);
  assert.equal(entries[4].isMarkdown, false);
  assert.equal(entries[4].title, 'Spec.pdf');
  assert.equal(entries[4].extension, 'pdf');

  // Fallback to getMarkdownFiles when getFiles is missing
  const fallbackApp = {
    vault: { getMarkdownFiles: () => [olderMd, newerMd] }
  };
  assert.deepEqual(
    Array.from(collectVaultLinkFiles(fallbackApp), e => e.path),
    ['Notes/Newer.md', 'Alpha.md']
  );
});

test('filterVaultLinkFiles ranks exact > prefix > substring > path > multi-token > fuzzy and supports Chinese', () => {
  const files = [
    makeFile('Docs/my-plan-notes.md', 1),
    makeFile('Archive/roadmap/alpha.md', 2),
    makeFile('Plan.md', 3),
    makeFile('Planning.md', 4),
    makeFile('Project/alpha beta guide.md', 5),
    makeFile('知识库/思考导图设计.md', 6),
    makeFile('P_l_a_n_x.md', 7),
    makeFile('Zzz/p-l-a-n.md', 8),
    makeFile('Unrelated.md', 9)
  ];
  const entries = collectVaultLinkFiles({ vault: { getFiles: () => files } });

  assert.equal(filterVaultLinkFiles(entries, '   ').length, entries.length);

  const planHits = Array.from(filterVaultLinkFiles(entries, 'plan'), e => e.path);
  assert.deepEqual(planHits, [
    'Plan.md',
    'Planning.md',
    'Docs/my-plan-notes.md',
    'Zzz/p-l-a-n.md',
    'P_l_a_n_x.md'
  ]);

  const multiToken = Array.from(filterVaultLinkFiles(entries, 'project beta'), e => e.path);
  assert.deepEqual(multiToken, ['Project/alpha beta guide.md']);

  const pathMatch = Array.from(filterVaultLinkFiles(entries, 'roadmap/al'), e => e.path);
  assert.deepEqual(pathMatch, ['Archive/roadmap/alpha.md']);

  const zhHits = Array.from(filterVaultLinkFiles(entries, '导图'), e => e.path);
  assert.deepEqual(zhHits, ['知识库/思考导图设计.md']);

  assert.deepEqual(Array.from(filterVaultLinkFiles(entries, 'nonexistent-xyz')), []);
});

test('formatInternalLink delegates to generateMarkdownLink and disambiguates fallback links', () => {
  const f1 = makeFile('Notes/Target.md');
  const f2 = makeFile('Archive/Target.md');
  const unique = makeFile('Notes/Unique.md');
  const pdf = makeFile('Assets/Doc.pdf');

  const appWithManager = {
    fileManager: {
      generateMarkdownLink(file, sourcePath) {
        assert.equal(sourcePath, 'Maps/Source.md');
        return `[[Custom/${file.basename}]]`;
      }
    }
  };
  assert.equal(formatInternalLink(appWithManager, f1, 'Maps/Source.md', [f1, f2]), '[[Custom/Target]]');

  // Fallback without fileManager
  assert.equal(formatInternalLink({}, unique, 'Maps/Source.md', [f1, f2, unique, pdf]), '[[Unique]]');
  assert.equal(formatInternalLink({}, f1, 'Maps/Source.md', [f1, f2, unique, pdf]), '[[Notes/Target]]');
  assert.equal(formatInternalLink({}, pdf, 'Maps/Source.md', [f1, f2, unique, pdf]), '[[Assets/Doc.pdf]]');
});

test('computePickerPosition handles below, flip-above, clamping, narrow mobile, and null anchor', () => {
  assert.deepEqual(
    { ...computePickerPosition({ left: 100, top: 80, right: 200, bottom: 110 }, { width: 320, height: 300 }, { width: 1200, height: 800 }, 8) },
    { left: 100, top: 114 }
  );
  // Overflow bottom -> flips above
  assert.deepEqual(
    { ...computePickerPosition({ left: 100, top: 600, right: 200, bottom: 630 }, { width: 320, height: 300 }, { width: 1200, height: 800 }, 8) },
    { left: 100, top: 296 }
  );
  // Overflow right -> clamps horizontally
  assert.deepEqual(
    { ...computePickerPosition({ left: 1100, top: 80, right: 1180, bottom: 110 }, { width: 320, height: 300 }, { width: 1200, height: 800 }, 8) },
    { left: 872, top: 114 }
  );
  // Narrow mobile viewport centers horizontally
  const mobile = computePickerPosition({ left: 10, top: 400, right: 90, bottom: 430 }, { width: 320, height: 300 }, { width: 390, height: 844 }, 8);
  assert.equal(mobile.left, 35);
  assert.equal(mobile.top, 72);
  // Null anchor centers horizontally
  const centered = computePickerPosition(null, { width: 320, height: 300 }, { width: 1000, height: 700 }, 8);
  assert.equal(centered.left, 340);
  assert.equal(centered.top, 72);
});

test('InternalLinkPicker supports click, search/clear, keyboard nav, IME guard, scroll scoping, truncation, and empty states', () => {
  const doc = createFakeDom({ width: 1200, height: 800 });
  const files = [
    makeFile('A.md', 300),
    makeFile('B.md', 200),
    makeFile('Notes/Gamma.md', 100)
  ];
  const app = { vault: { getFiles: () => files } };
  const picker = new InternalLinkPicker(doc);

  // 1. Direct click without typing
  const picked = [];
  let cancels = 0;
  picker.open({
    app,
    sourcePath: 'Map.md',
    anchorRect: { left: 100, top: 100, right: 180, bottom: 130 },
    onSelect: (entry) => picked.push(entry.path),
    onCancel: () => cancels++
  });
  assert.equal(picker.isOpen, true);
  const input = findAll(picker.element, e => e.classList.contains('mm-link-picker-input'))[0];
  assert.equal(input.focused, true);
  let items = findAll(picker.element, e => e.classList.contains('mm-link-picker-item'));
  assert.equal(items.length, 3);
  items[1].dispatch('click');
  assert.deepEqual(picked, ['B.md']);
  assert.equal(picker.isOpen, false);
  assert.equal(cancels, 0);
  assert.equal(doc._listenerCount(), 0);

  // 2. Search live filter + clear button + ArrowDown/Up wrap-around + Enter + IME guard
  picker.open({ app, onSelect: (entry) => picked.push(entry.path), onCancel: () => cancels++ });
  const input2 = findAll(picker.element, e => e.classList.contains('mm-link-picker-input'))[0];
  const clearBtn = findAll(picker.element, e => e.classList.contains('mm-link-picker-clear'))[0];
  assert.equal(clearBtn.hidden, true);
  input2.value = 'gamma';
  input2.dispatch('input');
  assert.equal(clearBtn.hidden, false);
  assert.deepEqual(findAll(picker.element, e => e.classList.contains('mm-link-picker-item')).map(e => e.dataset.mmPath), ['Notes/Gamma.md']);
  clearBtn.dispatch('click');
  assert.equal(input2.value, '');
  assert.equal(clearBtn.hidden, true);
  items = findAll(picker.element, e => e.classList.contains('mm-link-picker-item'));
  assert.equal(items.length, 3);

  // Scroll inside picker list keeps it open
  const listEl = findAll(picker.element, e => e.classList.contains('mm-link-picker-list'))[0];
  doc.dispatch('scroll', { target: listEl }, true);
  assert.equal(picker.isOpen, true);

  // IME Enter does not select
  doc.dispatch('keydown', { key: 'Enter', isComposing: true }, true);
  doc.dispatch('keydown', { key: 'Enter', keyCode: 229 }, true);
  assert.equal(picker.isOpen, true);
  assert.equal(picked.length, 1);

  // ArrowUp wraps from index 0 to index 2 (Notes/Gamma.md), then Enter chooses it
  doc.dispatch('keydown', { key: 'ArrowUp' }, true);
  assert.equal(items[2].classList.contains('is-active'), true);
  assert.equal(items[2].getAttribute('aria-selected'), 'true');
  doc.dispatch('keydown', { key: 'Enter' }, true);
  assert.deepEqual(picked, ['B.md', 'Notes/Gamma.md']);

  // 3. Escape cancels, outside mousedown/scroll cancel
  picker.open({ app, onSelect: () => {}, onCancel: () => cancels++ });
  doc.dispatch('keydown', { key: 'Escape' }, true);
  assert.equal(picker.isOpen, false);
  assert.equal(cancels, 1);

  picker.open({ app, onSelect: () => {}, onCancel: () => cancels++ });
  doc.dispatch('mousedown', { target: doc.body }, true);
  assert.equal(picker.isOpen, false);
  assert.equal(cancels, 2);

  picker.open({ app, onSelect: () => {}, onCancel: () => cancels++ });
  doc.dispatch('scroll', { target: doc.body }, true);
  assert.equal(picker.isOpen, false);
  assert.equal(cancels, 3);

  // 4. Truncation footer when > 100 files
  const many = Array.from({ length: MAX_VISIBLE_LINK_FILES + 25 }, (_, i) => makeFile(`Dir/Note-${i}.md`, 1000 - i));
  picker.open({ app: { vault: { getFiles: () => many } }, onSelect: () => {} });
  assert.equal(findAll(picker.element, e => e.classList.contains('mm-link-picker-item')).length, MAX_VISIBLE_LINK_FILES);
  const footer = findAll(picker.element, e => e.classList.contains('mm-link-picker-footer'))[0];
  assert.equal(footer.hidden, false);
  assert.ok(footer.textContent.includes(String(MAX_VISIBLE_LINK_FILES)));
  assert.ok(footer.textContent.includes(String(MAX_VISIBLE_LINK_FILES + 25)));

  // No matching files state
  const input3 = findAll(picker.element, e => e.classList.contains('mm-link-picker-input'))[0];
  input3.value = 'zzzz-not-found';
  input3.dispatch('input');
  assert.equal(findAll(picker.element, e => e.classList.contains('mm-link-picker-empty'))[0].textContent, 'No matching files');
  picker.close(false);

  // Empty vault state
  picker.open({ app: { vault: { getFiles: () => [] } }, onSelect: () => {} });
  assert.equal(findAll(picker.element, e => e.classList.contains('mm-link-picker-empty'))[0].textContent, 'No files in vault');
  picker.close(false);

  // 5. Mobile / coarse pointer focuses panel instead of search input
  const mobileDoc = createFakeDom({ width: 390, height: 844 }, { coarse: true });
  const mobilePicker = new InternalLinkPicker(mobileDoc);
  mobilePicker.open({ app, onSelect: () => {} });
  const mobileInput = findAll(mobilePicker.element, e => e.classList.contains('mm-link-picker-input'))[0];
  assert.equal(mobileInput.focused, false);
  assert.equal(mobilePicker.element.focused, true);
  mobilePicker.close(false);
});

test('TextFormatMenu, MindMap.openInternalLinkPicker, undo/redo, grafts, clear, appKeydown, and MindMapToolbar integration', () => {
  const doc = createFakeDom({ width: 1200, height: 800 });
  const unifiedMenu = load('src/mindmap/unified-menu.ts');
  const styleMod = load('src/nodeStyles.ts');
  const textFormat = load('src/mindmap/text-format.ts', {
    'obsidian': { Notice: class {} },
    '../lang/helpers': { t: k => k },
    '../nodeStyles': styleMod,
    './style-clipboard': { styleClipboard: {} },
    './unified-menu': unifiedMenu
  }, {
    window: { getSelection: () => ({ rangeCount: 0, isCollapsed: true }) },
    document: doc
  });
  const TextFormatMenu = textFormat.default;
  const { insertNodeSnippet } = textFormat;

  const { History } = load('src/mindmap/History.ts');
  const { Exec } = load('src/mindmap/Execute.ts', { './History': { default: History } });
  const Cmds = load('src/mindmap/Cmds.ts', {
    '../lang/helpers': { t: k => k },
    '../nodeStyles': styleMod
  });

  // Load real MindMap class with minimal stubs
  const mindMapMod = load('src/mindmap/mindmap.ts', {
    'obsidian': { Notice: class {}, Platform: { isDesktop: true } },
    '../lang/helpers': { t: k => k },
    '../nodeStyles': styleMod,
    './style-clipboard': { styleClipboard: {} },
    './text-format': textFormat,
    './internal-link-picker': pickerMod,
    './Cmds': Cmds,
    './Execute': { default: Exec },
    '../MindMapView': { MindMapView: class {} },
    './layout-config': load('src/mindmap/layout-config.ts'),
    './drag-drop': load('src/mindmap/drag-drop.ts'),
    './node-images': load('src/mindmap/node-images.ts'),
    './image-lightbox': { default: class {} },
    './theme-config': load('src/mindmap/theme-config.ts'),
    './node-note': load('src/mindmap/node-note.ts'),
    './INode': { default: class {} },
    '../summary/manager': { default: class {} },
    '../relations/manager': { default: class {} },
    '../boundaries/manager': { default: class {} },
    '../grafts/manager': { default: class {} },
    './keyword-highlights': { default: class {} },
    './view-history': { default: class {} },
    './NodeNotePopover': { default: class {} },
    './search-bar': { default: class {} },
    './shortcuts-modal': { default: class {} },
    './icon-panel': { default: class {} },
    './minimap': { default: class {} },
    './status-capsule': { default: class {} },
    './StyleNodes': { default: class {}, ChangeNodeStyle: class {} },
    './Layout': { default: class {} },
    'svg.js': () => ({}),
    '../constants': { frontMatterKey: 'mindmap-plugin', basicFrontmatter: '' }
  }, {
    document: doc,
    window: doc.defaultView
  });
  const MindMap = mindMapMod.default;

  const files = [makeFile('Notes/Alpha.md', 500), makeFile('Notes/Beta.md', 300)];
  const app = {
    vault: { getFiles: () => files },
    fileManager: { generateMarkdownLink: (f) => `[[${f.basename}]]` },
    workspace: { getActiveViewOfType: () => map.view }
  };

  const makeNode = (id, text = '') => {
    const containEl = doc.createElement('div');
    containEl.classList.add('mm-node');
    containEl.setAttribute('data-id', id);
    containEl._rect = { left: 100, top: 100, right: 200, bottom: 130, width: 100, height: 30 };
    const contentEl = doc.createElement('div');
    containEl.appendChild(contentEl);
    return {
      data: { id, text, isEdit: false, isRoot: false },
      parent: {},
      children: [],
      isExpand: true,
      containEl,
      contentEl,
      getId: () => id,
      setText(next) { this.data.text = next; },
      edit() { this.data.isEdit = true; }
    };
  };

  const emptyNode = makeNode('n1', '');
  const textNode = makeNode('n2', 'See');
  const sourceNode = makeNode('src1', 'Origin');
  const virtualNode = makeNode('virt1', 'Origin');
  virtualNode.virtualSource = 'src1';
  const nodes = new Map([['n1', emptyNode], ['n2', textNode], ['src1', sourceNode], ['virt1', virtualNode]]);

  const history = [];
  const undone = [];
  const map = Object.create(MindMap.prototype);
  Object.assign(map, {
    disposed: false,
    isComposing: false,
    isFocused: true,
    containerEL: doc.createElement('div'),
    view: { app, file: { path: 'Maps/Main.md' }, contentEl: doc.createElement('div') },
    path: 'Maps/Main.md',
    selectedNodes: [emptyNode],
    selectNode: emptyNode,
    grafts: { original: n => n === virtualNode ? sourceNode : n, clear() {} },
    getNodeById: id => nodes.get(id) || null,
    getSelectedNodes: () => map.selectedNodes,
    getSelectedRoots: () => map.selectedNodes,
    setSelectedNodes(list, primary) { map.selectedNodes = list; map.selectNode = primary || list[0]; },
    finishEditingForHistory() {},
    focusAfterHistory() { map._focusedCount = (map._focusedCount || 0) + 1; },
    emit() {},
    execute(name, data) {
      if (name === 'changeNodeText') {
        history.push(data);
        undone.length = 0;
        data.node.setText(data.text);
      }
    },
    undo() {
      const cmd = history.pop();
      if (!cmd) return;
      undone.push(cmd);
      cmd.node.setText(cmd.oldText);
    },
    redo() {
      const cmd = undone.pop();
      if (!cmd) return;
      history.push(cmd);
      cmd.node.setText(cmd.text);
    }
  });

  // Right-click menu -> Insert content -> Insert internal link opens picker (does not insert '[[]]')
  const menu = new TextFormatMenu(map);
  assert.equal(menu.show({ target: emptyNode.contentEl, clientX: 120, clientY: 120 }), true);
  const insertTrigger = findAll(menu.element, e => e.classList.contains('mm-menu-submenu-trigger') && e.children[0]?.textContent === 'Insert content')[0];
  assert.ok(insertTrigger);
  insertTrigger.dispatch('mouseenter');
  const submenu = findAll(doc.body, e => e.classList.contains('mm-text-format-submenu'))[0];
  const linkBtn = findAll(submenu, e => e.dataset.mmAction === 'insert-internal-link')[0];
  assert.ok(linkBtn);
  linkBtn.dispatch('click');
  assert.equal(emptyNode.data.text, '');
  assert.equal(map.internalLinkPicker?.isOpen, true);

  // MindMap.appKeydown ignores shortcuts while picker is open
  const keyEvt = { key: 'Tab', target: doc.body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {} };
  map.appKeydown(keyEvt);
  assert.equal(keyEvt.defaultPrevented, false);

  // Click Alpha on empty node -> inserts without entering edit mode, single undo/redo
  findAll(map.internalLinkPicker.element, e => e.dataset.mmPath === 'Notes/Alpha.md')[0].dispatch('click');
  assert.equal(emptyNode.data.text, '[[Alpha]]');
  assert.equal(emptyNode.data.isEdit, false);
  map.undo();
  assert.equal(emptyNode.data.text, '');
  map.redo();
  assert.equal(emptyNode.data.text, '[[Alpha]]');

  // Non-empty node appends on new line
  assert.equal(map.openInternalLinkPicker(textNode), true);
  findAll(map.internalLinkPicker.element, e => e.dataset.mmPath === 'Notes/Beta.md')[0].dispatch('click');
  assert.equal(textNode.data.text, 'See\n[[Beta]]');
  assert.equal(textNode.data.isEdit, false);

  // Virtual/grafted node updates source node while keeping virtual node selected
  assert.equal(map.openInternalLinkPicker(virtualNode), true);
  findAll(map.internalLinkPicker.element, e => e.dataset.mmPath === 'Notes/Alpha.md')[0].dispatch('click');
  assert.equal(sourceNode.data.text, 'Origin\n[[Alpha]]');
  assert.equal(map.selectNode, virtualNode);

  // Deleted target while picker is open aborts safely
  assert.equal(map.openInternalLinkPicker(textNode), true);
  nodes.delete('n2');
  const prevLen = history.length;
  findAll(map.internalLinkPicker.element, e => e.dataset.mmPath === 'Notes/Alpha.md')[0].dispatch('click');
  assert.equal(history.length, prevLen);

  // MindMap.clear() closes open picker
  assert.equal(map.openInternalLinkPicker(emptyNode), true);
  assert.equal(map.internalLinkPicker.isOpen, true);
  map.clearNode = () => {};
  map.removeEvent = () => {};
  map.clear();
  assert.equal(map.internalLinkPicker, undefined);

  // MindMapToolbar.showInsertMenu includes Insert internal link and calls openInternalLinkPicker
  const menuItems = [];
  class FakeMenu {
    addItem(fn) {
      const item = {
        setTitle(v) { this.title = v; return this; },
        setIcon(v) { this.icon = v; return this; },
        onClick(cb) { this.cb = cb; return this; }
      };
      fn(item);
      menuItems.push(item);
      return this;
    }
    addSeparator() { return this; }
    showAtMouseEvent() {}
  }
  const MindMapToolbar = load('src/MindMapToolbar.ts', {
    'obsidian': { Menu: FakeMenu },
    '../lang/helpers': { t: k => k },
    './lang/helpers': { t: k => k },
    './mindmap/unified-menu': { unifyMenu: m => m },
    './mindmap/layout-config': load('src/mindmap/layout-config.ts'),
    './mindmap/theme-config': load('src/mindmap/theme-config.ts')
  }).default;

  const pickerCalls = [];
  const toolbar = Object.create(MindMapToolbar.prototype);
  toolbar.map = {
    view: { app },
    selectNode: emptyNode,
    root: emptyNode,
    openInternalLinkPicker: (node, rect) => pickerCalls.push({ node, rect })
  };
  toolbar.buttons = { insert: { getBoundingClientRect: () => ({ left: 10, top: 20, right: 60, bottom: 50, width: 50, height: 30 }) } };
  toolbar.showInsertMenu({ clientX: 10, clientY: 20 });
  const toolbarLinkItem = menuItems.find(i => i.title === 'Insert internal link');
  assert.ok(toolbarLinkItem);
  assert.equal(toolbarLinkItem.icon, 'link');
  toolbarLinkItem.cb();
  assert.equal(pickerCalls.length, 1);
  assert.equal(pickerCalls[0].node, emptyNode);
});
