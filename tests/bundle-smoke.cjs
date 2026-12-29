// Exercise keyboard handling from the generated release bundle, not the TS source.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const bundle = ts.createSourceFile('main.js', fs.readFileSync('main.js', 'utf8'), ts.ScriptTarget.Latest, true);
const declarations = new Map();
function visit(node) {
    if ((ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name) {
        declarations.set(node.name.text, node.getText(bundle));
    }
    ts.forEachChild(node, visit);
}
visit(bundle);
const code = ['validateRelations','normalizeNodeBoxStyle', 'normalizeNodeStyle', 'effectiveNodeStyle', 'validPresetName', 'normalizePresets', 'findPreset', 'renamePreset', 'styleMarker', 'readStyleMarker', 'applyNodeStyle', '__awaiter', 'clipboardAction', 'selectionRoots', 'containsNode', 'selectionRect', 'intersectsRect', 'Command', 'SetLevelExpansion', 'MindMap'].map(name => {
    assert.ok(declarations.has(name), `Release bundle missing ${name}`);
    return declarations.get(name);
}).join('\n');
const bundleDocument = { body: {}, documentElement: {} };
const { MindMap, SetLevelExpansion } = vm.runInNewContext(`${code}\n({ MindMap, SetLevelExpansion })`, { document: bundleDocument, MindMapView: class {}, uuid: () => `fresh-${Math.random()}`, Notice: class {} });
const map = Object.create(MindMap.prototype);
map.isFocused = true;
map.view = { app: { workspace: { getActiveViewOfType: () => map.view } } };
map._menuDom = { style: {} };
const parent = { children: [] };
map.selectNode = { data: {}, isExpand: true, parent };
parent.children.push(map.selectNode);
const operations = [];
map.execute = (command, data) => operations.push([command, data]);
map.undo = () => operations.push(['undo']);
map.redo = () => operations.push(['redo']);
function key(key, props = {}) {
    const e = { key, target: null, preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {}, stopImmediatePropagation() {}, ...props };
    map.appKeydown(e);
    assert.equal(e.defaultPrevented, true);
}
key('Tab');
key('Enter');
map.cutSelectedNodes = () => operations.push(['cut']);
key('x', { ctrlKey: true });
key('x', { metaKey: true });
key('z', { ctrlKey: true });
key('y', { ctrlKey: true });
assert.deepEqual(operations.map(([command]) => command), ['addChildNode', 'addSiblingNode', 'cut', 'cut', 'undo', 'redo']);
assert.equal(operations[1][1].index, 1);
map.root = { children: [] };
const a = { parent: map.root, children: [], data: {} };
const child = { parent: a, children: [], data: {} };
const b = { parent: map.root, children: [], data: {} };
map.root.children = [a, b]; a.children = [child];
map.selectedNodes = [b, child, a];
const roots = map.getSelectedRoots();
assert.equal(roots.length, 2);
assert.equal(roots[0], a);
assert.equal(roots[1], b);
map._menuDom = { style: {} };
map.deleteSelectedNodes();
assert.equal(operations[6][0], 'removeNodes');
assert.equal(operations[6][1].nodes.length, 2);
console.log('Release bundle keyboard smoke check passed (Tab, Enter, Ctrl/Cmd+X, Ctrl+Z/Y).');

// Exercise the bundled parser cleanup: empty content is a real node, not a wrapper.
const cleanNode = vm.runInNewContext(`${declarations.get('cleanNode')}\ncleanNode`, {
    _extends: Object.assign, _extends$1: Object.assign
});
const tree = { t: 'root', v: '', p: {}, c: [{ t: 'heading', v: '', p: {}, c: [
    { t: 'bullet_list', v: '', p: {}, c: [{ t: 'list_item', v: '', p: {}, c: [
        { t: 'bullet_list', v: '', p: {}, c: [{ t: 'list_item', v: 'Child', p: {}, c: [] }] }
    ] }] }
] }] };
cleanNode(tree);
assert.equal(tree.c[0].t, 'heading');
assert.equal(tree.c[0].c[0].t, 'list_item');
assert.equal(tree.c[0].c[0].v, '');
assert.equal(tree.c[0].c[0].c[0].v, 'Child');
const nodeDeclaration = [...declarations.values()].find(text => text.includes('select(preserveSelection = false)'));
assert.ok(nodeDeclaration);
const ActualNode = vm.runInNewContext(`${declarations.get('__awaiter')}\nconst ActualNode = ${nodeDeclaration};\nActualNode`, {
    obsidian: { MarkdownRenderer: { renderMarkdown: async () => {} } }, console
});
const empty = Object.create(ActualNode.prototype);
empty.data = { text: 'Before' }; empty._oldText = 'Before';
empty.contentEl = { innerText: '', innerHTML: '', setAttribute() {} };
empty.containEl = { setAttribute() {}, classList: { contains: () => false } };
empty.refreshBox = () => {}; empty._delay = () => {};
empty.mindmap = { emit() {}, execute(command, data) {
    assert.equal(command, 'changeNodeText'); assert.equal(data.text, '');
} };
empty.cancelEdit(); assert.equal(empty.data.text, '');
empty.parseText(); assert.equal(empty.data.text, '');
console.log('Release bundle empty-node edit, rendering and parser cleanup checks passed.');
const editorTarget = {};
empty.data.isEdit = true; empty.contentEl.contains = target => target === editorTarget;
map.editNode = empty;
const editorClick = { target: editorTarget, preventDefault() { throw Error('Editor click must remain native'); } };
map.appClickFn(editorClick); map.appDblclickFn(editorClick); map.appDragstart(editorClick);
assert.equal(empty.data.isEdit, true);
console.log('Release bundle editor click/double-click/drag routing checks passed.');


(async () => {
    const pasteMap = Object.create(MindMap.prototype);
    const target = { data: {} }; let result;
    pasteMap.canPasteTo = () => true; pasteMap.pasteNode = () => false;
    pasteMap.view = { saveImageAttachment: async () => '![[Assets/picture.png]]' };
    pasteMap.execute = (command, data) => { assert.equal(command, 'pasteNode'); result = data; };
    await pasteMap.pasteContent('One\nTwo', [{ type: 'image/png' }], target);
    assert.deepEqual(Array.from(result.data, n => n.text), ['One', 'Two', '![[Assets/picture.png]]']);
    assert.equal(result.node, target);
    const mdHelpers = ['nextFenceState', 'isThematicBreak', 'dedentMarkdownBlock', 'hasMarkdownTreeSyntax', 'flattenMarkdownTree'].map(name => {
        assert.ok(declarations.has(name), `Release bundle missing ${name}`);
        return declarations.get(name);
    }).join('\n');
    const mdApi = vm.runInNewContext(`${mdHelpers}\n({ dedentMarkdownBlock, hasMarkdownTreeSyntax, flattenMarkdownTree })`);
    assert.equal(mdApi.hasMarkdownTreeSyntax('## A\n- B\n\t- C'), true);
    assert.equal(mdApi.hasMarkdownTreeSyntax('Plain\nText'), false);
    assert.equal(mdApi.dedentMarkdownBlock('\t- A\n\t\t- B'), '- A\n\t- B');
    let bundleSeq = 0;
    const flat = mdApi.flattenMarkdownTree([{ id: 'old', text: 'A', children: [{ id: 'old2', text: 'B', children: [] }] }], () => `b-${++bundleSeq}`);
    assert.equal(flat.length, 2);
    assert.equal(flat[0].pid, null);
    assert.equal(flat[1].pid, flat[0].id);
    assert.notEqual(flat[0].id, 'old');
    pasteMap.view.parseMarkdownPaste = text => mdApi.hasMarkdownTreeSyntax(text) ? flat : null;
    await pasteMap.pasteContent('## A\n- B', [], target);
    assert.deepEqual(Array.from(result.data, n => n.text), ['A', 'B']);
    assert.equal(result.node, target);
    delete pasteMap.view.parseMarkdownPaste;
    pasteMap.containerEL = { scrollLeft: 100, scrollTop: 80 };
    pasteMap.appMouseDown({ button: 2, target: { closest: () => null }, clientX: 10, clientY: 10, preventDefault() {} });
    pasteMap.appMouseMove({ clientX: 30, clientY: 40 });
    assert.equal(pasteMap.containerEL.scrollLeft, 80); assert.equal(pasteMap.containerEL.scrollTop, 50);
    pasteMap.appMouseUp({ button: 2 }); assert.equal(pasteMap._panning, false);
    // macOS trackpad two-finger tap fires mousedown(2) -> contextmenu -> mouseup(2)
    let macMenuShown = false, macPrevented = false;
    pasteMap._panMoved = false;
    pasteMap._suppressContextUntil = 0;
    pasteMap.isNodeEditorTarget = () => false;
    pasteMap.textFormatMenu = { show: () => { macMenuShown = true; return true; }, close: () => {} };
    pasteMap.appMouseDown({ button: 2, target: { closest: sel => sel === '.mm-node' ? {} : null }, clientX: 20, clientY: 20, preventDefault() {} });
    assert.equal(pasteMap._panning, true);
    pasteMap.appMouseMove({ clientX: 21, clientY: 21 }); // small wobble < 4px must not pan
    assert.equal(pasteMap._panMoved, false);
    pasteMap.appContextMenu({ target: { closest: sel => sel === '.mm-node' ? {} : null }, preventDefault() { macPrevented = true; }, stopImmediatePropagation() {} });
    assert.equal(macMenuShown, true, 'macOS contextmenu before mouseup must open node menu');
    assert.equal(macPrevented, true);
    assert.equal(pasteMap._panning, false);
    pasteMap.appMouseUp({ button: 2 });
    console.log('Release bundle right-button panning, macOS contextmenu, and text/image paste checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });

const newNode = { data: { isEdit: true }, _oldText: 'Sub title', contentEl: { innerText: 'Sub title', contains: () => true } };
map.editNode = map.selectNode = newNode;
map.exec = { history: { undos: [{ name: 'addNode', node: newNode }] } };
let creationUndos = 0; map.undo = () => { creationUndos++; };
key('z', { ctrlKey: true }); assert.equal(creationUndos, 1);
newNode.contentEl.innerText = 'Changed';
key('z', { ctrlKey: true });
assert.equal(creationUndos, 2, 'editing uses the same history entry point');
console.log('Release bundle new-node editor undo routing passed.');

const globalMap = Object.create(MindMap.prototype);
globalMap.view = { app: { workspace: { getActiveViewOfType: () => globalMap.view } } };
globalMap.containerEL = { contains: () => false }; globalMap.isFocused = false;
globalMap.appEl = { focus() {} }; globalMap.selectedNodes = [];
globalMap.emit = () => {}; // DOM notifications are covered by browser-smoke.
const historyCalls = [];
globalMap.editNode = { data: { isEdit: true }, cancelEdit() { historyCalls.push('commit'); this.data.isEdit = false; } };
globalMap.exec = { undo() { historyCalls.push('undo'); }, redo() { historyCalls.push('redo'); } };
const globalEvent = { key: 'z', ctrlKey: true, target: bundleDocument.body, preventDefault() { this.prevented = true; }, stopPropagation() {}, stopImmediatePropagation() {} };
globalMap.appKeydown(globalEvent);
assert.equal(globalEvent.prevented, true); assert.deepEqual(historyCalls, ['commit', 'undo']);
globalMap.appKeydown({ ...globalEvent, shiftKey: true });
assert.deepEqual(historyCalls, ['commit', 'undo', 'redo']);
console.log('Release bundle unselected/body-focus history commits drafts and supports undo/redo.');

// Exercise new P0 shortcuts in the built release bundle (Ctrl+F, F2, Shift+Tab, Alt+Up, Ctrl+/, Alt+2, Shift+1, ?, Space pan).
const p0Ops = [];
const p0Map = Object.create(MindMap.prototype);
p0Map.isFocused = true;
p0Map.mindScale = 100;
p0Map.view = { app: { workspace: { getActiveViewOfType: () => p0Map.view } } };
p0Map._menuDom = { style: {} };
p0Map.containerEL = { contains: () => true, scrollLeft: 200, scrollTop: 150, classList: { add() {}, remove() {} } };
const p0Root = { data: { isRoot: true }, children: [] };
const p0Child = { data: {}, parent: p0Root, children: [], isExpand: true, edit() { p0Ops.push('edit'); } };
p0Root.children.push(p0Child);
p0Map.root = p0Root;
p0Map.selectNode = p0Child;
p0Map.searchBar = { open(r) { p0Ops.push(r ? 'replace' : 'find'); } };
p0Map.shortcutsModal = { toggle() { p0Ops.push('shortcuts'); } };
p0Map.insertParentNode = () => p0Ops.push('insertParent');
p0Map.reorderSelectedNode = d => p0Ops.push(`reorder:${d}`);
p0Map.toggleCollapseSelected = () => p0Ops.push('toggleCollapse');
p0Map.expandToLevel = n => p0Ops.push(`level:${n}`);
p0Map.fitToViewport = () => p0Ops.push('fit');
p0Map.selectAllVisibleNodes = () => p0Ops.push('selectAll');
p0Map.scale = n => p0Ops.push(`scale:${n}`);
function p0Key(key, props = {}) {
    const e = { key, target: null, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...props };
    p0Map.appKeydown(e);
    assert.equal(e.defaultPrevented, true, `Expected ${key} to be handled`);
}
p0Key('f', { ctrlKey: true });
p0Key('h', { ctrlKey: true });
p0Key('F2');
p0Key('Tab', { shiftKey: true });
p0Key('ArrowUp', { altKey: true });
p0Key('/', { ctrlKey: true });
p0Key('2', { altKey: true });
p0Key('!', { shiftKey: true });
p0Key('?');
p0Key('a', { ctrlKey: true });
p0Key('0', { ctrlKey: true });
// Space + left drag pans canvas without triggering edit on keyup
p0Key(' ');
p0Map.appMouseDown({ button: 0, target: { closest: () => null }, clientX: 50, clientY: 50, preventDefault() {} });
p0Map.appMouseMove({ clientX: 80, clientY: 70 });
assert.equal(p0Map.containerEL.scrollLeft, 170);
assert.equal(p0Map.containerEL.scrollTop, 130);
p0Map.appMouseUp({ button: 0 });
p0Map.appKeyup({ key: ' ', preventDefault() {} });
assert.deepEqual(p0Ops, ['find', 'replace', 'edit', 'insertParent', 'reorder:-1', 'toggleCollapse', 'level:2', 'fit', 'shortcuts', 'selectAll', 'scale:100']);
// Mac Cmd+F works even when focus is on document.body (outside containerEL)
const macFindMap = Object.create(MindMap.prototype);
macFindMap.isFocused = false;
macFindMap.view = { contentEl: { contains: () => false }, app: { workspace: { getActiveViewOfType: () => macFindMap.view } } };
macFindMap.containerEL = { contains: () => false };
let macFound = false;
macFindMap.searchBar = { open(r) { macFound = !r; } };
const macEvt = { key: 'f', metaKey: true, target: bundleDocument.body, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {} };
macFindMap.appKeydown(macEvt);
assert.equal(macEvt.defaultPrevented, true);
assert.equal(macFound, true);
console.log('Release bundle P0/P1 shortcuts, Mac Cmd+F body-focus, and spacebar hand-pan checks passed.');

// Exercise single-node N-level expand/collapse API in the built release bundle.
assert.equal(typeof MindMap.prototype.getNodeExpansionMetrics, 'function');
assert.equal(typeof MindMap.prototype.expandNodeChildrenLevels, 'function');
assert.equal(typeof MindMap.prototype.collapseNodeChildrenLevels, 'function');
const lvlMap = Object.create(MindMap.prototype);
const lvlStack = [];
const lvlExec = {
    history: {
        execute(cmd) {
            assert.ok(cmd instanceof SetLevelExpansion);
            if (cmd.execute()) lvlStack.push(cmd);
        }
    },
    undo() { lvlStack.pop()?.undo(); }
};
const makeLvlNode = (id, parent = null) => {
    const n = {
        data: { id, text: id, isRoot: !parent },
        parent,
        children: [],
        isExpand: true,
        isHide: false,
        getId: () => id,
        clearCacheData() {},
        isShow() { return !this.isHide; },
        show() { this.isHide = false; },
        hide() { this.isHide = true; },
        expand() { this.isExpand = true; const s = x => { x.show(); if (x.isExpand) x.children.forEach(s); }; s(this); },
        collapse() { this.isExpand = false; const h = x => { x.hide(); if (x.isExpand) x.children.forEach(h); }; this.children.forEach(h); }
    };
    if (parent) parent.children.push(n);
    return n;
};
lvlMap.root = makeLvlNode('r');
const lA = makeLvlNode('a', lvlMap.root);
const lA1 = makeLvlNode('a1', lA);
const lA11 = makeLvlNode('a11', lA1);
lvlMap.exec = lvlExec;
lvlMap.selectedNodes = [lA];
lvlMap.selectNode = lA;
lvlMap.getSelectedNodes = () => lvlMap.selectedNodes;
lvlMap.setSelectedNodes = (nodes, primary) => { lvlMap.selectedNodes = nodes; lvlMap.selectNode = primary || nodes[0]; };
lvlMap.getNodeById = id => [lvlMap.root, lA, lA1, lA11].find(n => n.data.id === id) || null;
lvlMap.finishEditingForHistory = () => {};
lvlMap.emit = () => {};
lvlMap.refresh = () => {};
lA.collapse();
assert.equal(lvlMap.getNodeExpansionMetrics(lA).maxExpandableSteps, 2);
assert.equal(lvlMap.expandNodeChildrenLevels(lA, 1), true);
assert.equal(lA.isExpand, true);
assert.equal(lA1.isExpand, false);
assert.equal(lA11.isHide, true);
assert.equal(lvlMap.collapseNodeChildrenLevels(lA, 1), true);
assert.equal(lA.isExpand, false);
lvlExec.undo();
assert.equal(lA.isExpand, true);
assert.equal(lA1.isExpand, false);
lvlExec.undo();
assert.equal(lA.isExpand, false);
assert.equal(lA1.isExpand, true);
console.log('Release bundle single-node N-level expand/collapse checks passed.');

// Exercise bundled internal link picker helpers and MindMap.prototype.openInternalLinkPicker.
assert.equal(typeof MindMap.prototype.openInternalLinkPicker, 'function');
const pickerVars = new Map();
function collectVars(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(bundle) === 'MAX_VISIBLE_LINK_FILES') {
        pickerVars.set('MAX_VISIBLE_LINK_FILES', 'const ' + node.getText(bundle) + ';');
    }
    ts.forEachChild(node, collectVars);
}
collectVars(bundle);
const pickerFnNames = [
    'getRawVaultFiles', 'dirnameFromPath', 'basenameFromPath', 'extensionFromName',
    'compareEntries', 'isSubsequence', 'collectVaultLinkFiles', 'filterVaultLinkFiles',
    'formatInternalLink', 'computePickerPosition', 'isImeCompositionKey', 'isCoarsePointer',
    'InternalLinkPicker'
];
const pickerCode = [
    pickerVars.get('MAX_VISIBLE_LINK_FILES') || '',
    ...pickerFnNames.map(name => {
        assert.ok(declarations.has(name), `Release bundle missing ${name}`);
        return declarations.get(name);
    })
].join('\n');
const pickerApi = vm.runInNewContext(
    `const t = k => k;\n${pickerCode}\n({ MAX_VISIBLE_LINK_FILES, collectVaultLinkFiles, filterVaultLinkFiles, formatInternalLink, computePickerPosition, InternalLinkPicker })`
);
assert.equal(pickerApi.MAX_VISIBLE_LINK_FILES, 100);
const pFiles = [
    { path: 'Notes/Alpha.md', name: 'Alpha.md', basename: 'Alpha', extension: 'md', parent: { path: 'Notes' }, stat: { mtime: 200 } },
    { path: 'Archive/Alpha.md', name: 'Alpha.md', basename: 'Alpha', extension: 'md', parent: { path: 'Archive' }, stat: { mtime: 100 } },
    { path: 'Notes/Guide.md', name: 'Guide.md', basename: 'Guide', extension: 'md', parent: { path: 'Notes' }, stat: { mtime: 300 } },
    { path: 'Assets/File.pdf', name: 'File.pdf', basename: 'File', extension: 'pdf', parent: { path: 'Assets' }, stat: { mtime: 400 } }
];
const pEntries = pickerApi.collectVaultLinkFiles({ vault: { getFiles: () => pFiles } }, 'Notes/Guide.md');
assert.deepEqual(Array.from(pEntries, e => e.path), ['Notes/Alpha.md', 'Archive/Alpha.md', 'Notes/Guide.md', 'Assets/File.pdf']);
assert.deepEqual(Array.from(pickerApi.filterVaultLinkFiles(pEntries, 'gui'), e => e.path), ['Notes/Guide.md']);
assert.equal(pickerApi.formatInternalLink({}, pFiles[0], 'Maps/Map.md', pFiles), '[[Notes/Alpha]]');
assert.equal(pickerApi.formatInternalLink({}, pFiles[2], 'Maps/Map.md', pFiles), '[[Guide]]');
assert.equal(pickerApi.formatInternalLink({}, pFiles[3], 'Maps/Map.md', pFiles), '[[Assets/File.pdf]]');
assert.equal(typeof pickerApi.computePickerPosition, 'function');
assert.equal(typeof pickerApi.InternalLinkPicker, 'function');
console.log('Release bundle internal link picker checks passed.');
