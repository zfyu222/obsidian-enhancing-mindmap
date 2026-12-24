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
    vm.runInNewContext(code, {
        module,
        exports: module.exports,
        require: id => deps[id] || {},
        console,
        setTimeout,
        clearTimeout
    });
    return module.exports;
}

const styles = load('src/nodeStyles.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMarkdown = load('src/summary/markdown.ts', {
    '../nodeStyles': styles,
    '../mindmap/node-note': nodeNote,
    '../mindmap/raw-node': rawNode
});
const serialize = load('src/pages/serialize.ts', {
    '../nodeStyles': styles,
    '../mindmap/node-note': nodeNote,
    '../mindmap/raw-node': rawNode
});
const selection = load('src/mindmap/selection.ts');
const commands = load('src/mindmap/Cmds.ts', {
    './selection': selection,
    './node-note': nodeNote
});
const textFormat = load('src/mindmap/text-format.ts', {
    obsidian: { Notice: function () {} },
    '../lang/helpers': { t: k => k },
    './style-clipboard': { styleClipboard: {} },
    './text-presets': { copyInlineTextStyle: () => null, pasteInlineTextStyle: () => null }
});

test('needsRawWrapper detects Markdown block syntax outside fenced code', () => {
    assert.equal(rawNode.needsRawWrapper('Plain text'), false);
    assert.equal(rawNode.needsRawWrapper('```markdown\n- item\n# heading\n```'), false);
    assert.equal(rawNode.needsRawWrapper('Intro\n- child-like bullet'), true);
    assert.equal(rawNode.needsRawWrapper('# Heading inside node'), true);
    assert.equal(rawNode.needsRawWrapper('1. ordered item'), true);
    assert.equal(rawNode.needsRawWrapper('Line 1\n> quote'), true);
    assert.equal(rawNode.needsRawWrapper('> single quote'), false);
});

test('raw nodes round-trip headings, bullets and notes without spawning child nodes', () => {
    const rawText = '# Inner heading\n- inner bullet 1\n- inner bullet 2';
    const root = {
        id: 'root-1',
        text: 'Root',
        children: [
            {
                id: 'n-raw',
                text: rawText,
                raw: true,
                note: 'Attached note\n- note bullet',
                children: [{ id: 'n-child', text: 'Real child', children: [] }]
            }
        ]
    };
    const md = serialize.treeMarkdown(root, 2, false);
    assert.ok(md.includes('<!-- mm:node {"id":"n-raw","raw":true} -->'));
    assert.ok(md.includes(rawNode.RAW_START_MARKER));
    assert.ok(md.includes(rawNode.RAW_END_MARKER));
    assert.ok(md.includes(nodeNote.NOTE_START_MARKER));

    const prepared = summaryMarkdown.prepareMainMarkdown(md);
    // Markmap parser input must not contain inner heading or inner bullets.
    assert.equal(prepared.text.includes('# Inner heading'), false);
    assert.equal(prepared.text.includes('- inner bullet 1'), false);
    assert.equal(prepared.text.includes('Attached note'), false);

    const rawLineIndex = prepared.lines.findIndex((_, i) => prepared.rawTexts.has(i));
    assert.equal(prepared.rawTexts.get(rawLineIndex), rawText);
    assert.equal(prepared.notes.get(rawLineIndex), 'Attached note\n- note bullet');

    const parsed = summaryMarkdown.sourceNodeContent(
        { t: 'heading', p: { lines: [rawLineIndex, rawLineIndex + 1] }, c: [] },
        prepared
    );
    assert.equal(parsed.text, rawText);
    assert.equal(parsed.raw, true);
    assert.equal(parsed.note, 'Attached note\n- note bullet');
});

test('keepRawMarkdown auto-wraps nodes with inner Markdown syntax on save', () => {
    const root = {
        id: 'root-1',
        text: 'Root',
        children: [
            { id: 'n-plain', text: 'Simple text', children: [] },
            { id: 'n-md', text: 'Section\n- a\n- b', children: [] }
        ]
    };
    const normalMd = serialize.treeMarkdown(root, 2, false);
    assert.equal(normalMd.includes(rawNode.RAW_START_MARKER), false);

    const protectedMd = serialize.treeMarkdown(root, 2, true);
    assert.ok(protectedMd.includes('<!-- mm:node {"id":"n-md","raw":true} -->'));
    assert.ok(protectedMd.includes(rawNode.RAW_START_MARKER));
    assert.equal(protectedMd.includes('<!-- mm:node {"id":"n-plain","raw":true} -->'), false);
});

test('raw summary nodes round-trip cleanly with nested markers and code fences', () => {
    const inner = '# Summary heading\n- item\n```\n<!-- mm:raw:end -->\n```';
    const md = summaryMarkdown.summaryMarkdown([
        {
            id: 's1',
            memberIds: ['m1'],
            root: {
                id: 's1',
                text: inner,
                raw: true,
                children: [
                    { id: 's1-c1', text: 'Child\n- nested', raw: true, children: [] }
                ]
            }
        }
    ]);
    const extracted = summaryMarkdown.extractSummaries(md);
    assert.equal(extracted.error, '');
    assert.equal(extracted.entries.length, 1);
    assert.equal(extracted.entries[0].root.raw, true);
    assert.equal(extracted.entries[0].root.text, inner);
    assert.equal(extracted.entries[0].root.children[0].raw, true);
    assert.equal(extracted.entries[0].root.children[0].text, 'Child\n- nested');
});

test('SetNodeRaw executes and undoes cleanly', () => {
    const emitted = [];
    const node = {
        data: { text: 'Hello' },
        mindmap: { refresh: () => {}, emit: name => emitted.push(name), grafts: { reconcile: () => {} } },
        setRaw(v) { if (v) this.data.raw = true; else delete this.data.raw; }
    };
    const cmd = new commands.SetNodeRaw(node, true);
    assert.equal(cmd.execute(), true);
    assert.equal(node.data.raw, true);
    assert.ok(emitted.includes('mindMapChange'));
    const count = emitted.length;
    cmd.undo();
    assert.equal(node.data.raw, undefined);
    assert.ok(emitted.length > count);
});

test('formatSelection supports inlineCode and whole-node / snippet helpers work', () => {
    const wrapped = textFormat.formatSelection('hello world', 0, 5, 'inlineCode');
    assert.equal(wrapped.text, '`hello` world');
    const unwrapped = textFormat.formatSelection(wrapped.text, wrapped.start, wrapped.end, 'inlineCode');
    assert.equal(unwrapped.text, 'hello world');

    const executed = [];
    const node = { getId: () => 'n1', data: { text: 'Topic' } };
    const map = {
        isComposing: false,
        getNodeById: id => id === 'n1' ? node : null,
        finishEditingForHistory: () => {},
        execute: (name, data) => { executed.push({ name, data }); node.data.text = data.text; },
        setSelectedNodes: () => {}
    };

    assert.equal(textFormat.applyWholeNodeStyle(map, node, 'bold'), true);
    assert.equal(node.data.text, '**Topic**');

    assert.equal(textFormat.insertNodeSnippet(map, node, '⭐ ', { mode: 'toggle-prefix' }), true);
    assert.equal(node.data.text, '⭐ **Topic**');

    assert.equal(textFormat.insertNodeSnippet(map, node, '⭐ ', { mode: 'toggle-prefix' }), true);
    assert.equal(node.data.text, '**Topic**');

    assert.equal(textFormat.insertNodeSnippet(map, node, '```markdown\n\n```'), true);
    assert.equal(node.data.text, '**Topic**\n```markdown\n\n```');
    assert.equal(executed.length, 4);
});

test('MindMapView extracts frontmatter directly from data instead of stale fileCache offsets', () => {
    const src = fs.readFileSync('src/MindMapView.ts', 'utf8');
    const match = src.match(/getFrontMatter\(\)\s*\{[\s\S]*?\n  \}/);
    assert.ok(match, 'getFrontMatter method found');
    assert.equal(match[0].includes('fileCache.frontmatterPosition'), false);
    assert.ok(src.includes('clear() {'));
    assert.ok(src.includes('applyFullTextMarkdown(rawInput: string)'));
    assert.ok(src.includes('if (!this.file || file !== this.file) return;'));
});

test('consecutive blank lines inside list items do not truncate nested tab-indented subtrees', () => {
    const { Transformer } = require('../src/markmapLib/markmap-lib/dist/browser/index.js');
    const transformer = new Transformer();
    const md = [
        '# 收入',
        '',
        '## 衡量广告投放成本',
        '——计价率',
        '- $$a = b$$ <!-- mm:node {"id":"n-formula"} -->',
        '- 竞价推导：',
        '  ',
        '  ',
        '  $$eCPM = 1000 \\times pCTR$$',
        '  ',
        '  ',
        '  代回计价率：',
        '  ',
        '  ',
        '  $$\\text{计价率} = x$$',
        '  ',
        '  结论说明',
        '\t- 计价率',
        '\t  整体贡献度=100%',
        '\t\t- 一键起量',
        '\t\t\t- 冷启动',
        '\t\t- 非一键起量',
        '\t\t\t- 调价机制',
        '\t\t\t  ',
        '\t\t\t  ',
        '\t\t\t  补充说明',
        '\t\t\t\t- 风控计费差',
        '\t\t\t\t\t- 实际计费=期望计费*mu',
        '\t\t\t- 模型环节',
        '\t\t\t\t- 触发条件：',
        '\t\t\t\t  ',
        '\t\t\t\t  条件1',
        '',
        '## 平台收入 <!-- mm:node {"id":"n-rev"} -->',
        '- 曝光量',
        '',
        '',
        '- CTR'
    ].join('\n');

    const prepared = summaryMarkdown.prepareMainMarkdown(md);
    const { root } = transformer.transform(prepared.text);
    summaryMarkdown.remapParsedLines(root, prepared);

    function toTree(node) {
        const flattenLists = nodes => nodes.reduce((out, item) =>
            out.concat(['bullet_list', 'ordered_list'].includes(item.t) ? flattenLists(item.c || []) : [item]), []);
        node.c = flattenLists(node.c || []);
        const source = summaryMarkdown.sourceNodeContent(node, prepared);
        return {
            sourceStartLine: node.t === 'root' ? -1 : (node.p?.lines?.[0] ?? -1),
            id: source.stableId || '',
            text: source.text,
            children: (node.c || []).map(toTree)
        };
    }

    const tree = toTree(root);
    const countNodes = n => 1 + n.children.reduce((sum, c) => sum + countNodes(c), 0);
    assert.equal(countNodes(tree), 16);
    assert.equal(summaryMarkdown.findDroppedStructuralLines(md, tree).length, 0);

    const formulaParent = tree.children[0].children[1];
    assert.ok(formulaParent.text.includes('竞价推导：\n\n\n$$eCPM = 1000 \\times pCTR$$'));
    assert.ok(formulaParent.text.endsWith('结论说明'));
    assert.equal(formulaParent.children.length, 1);
    assert.equal(formulaParent.children[0].text, '计价率\n整体贡献度=100%');
    assert.equal(formulaParent.children[0].children[1].children[0].children[0].children[0].text, '实际计费=期望计费*mu');
    assert.equal(tree.children[0].children[0].id, 'n-formula');
    assert.equal(tree.children[1].id, 'n-rev');
    assert.deepEqual(tree.children[1].children.map(c => c.text), ['曝光量', 'CTR']);
});

test('prepareMainMarkdown preserves consecutive blank lines inside code fences and ignores thematic breaks', () => {
    const { Transformer } = require('../src/markmapLib/markmap-lib/dist/browser/index.js');
    const transformer = new Transformer();
    const md = [
        '# Root',
        '- Code node',
        '  ```js',
        '  const a = 1;',
        '',
        '',
        '  const b = 2;',
        '  ```',
        '\t- Child',
        '- Divider node',
        '  - - -',
        '  after rule'
    ].join('\n');

    const prepared = summaryMarkdown.prepareMainMarkdown(md);
    const { root } = transformer.transform(prepared.text);
    summaryMarkdown.remapParsedLines(root, prepared);
    function toTree(node) {
        const flattenLists = nodes => nodes.reduce((out, item) =>
            out.concat(['bullet_list', 'ordered_list'].includes(item.t) ? flattenLists(item.c || []) : [item]), []);
        node.c = flattenLists(node.c || []);
        const source = summaryMarkdown.sourceNodeContent(node, prepared);
        return {
            sourceStartLine: node.t === 'root' ? -1 : (node.p?.lines?.[0] ?? -1),
            text: source.text,
            children: (node.c || []).map(toTree)
        };
    }
    const tree = toTree(root);
    assert.equal(summaryMarkdown.findDroppedStructuralLines(md, tree).length, 0);
    assert.ok(tree.children[0].text.includes('const a = 1;\n\n\nconst b = 2;'));
    assert.equal(tree.children[0].children[0].text, 'Child');
});

test('applyFullTextMarkdown blocks unparsed structural lines to prevent silent node loss', () => {
    const { Transformer } = require('../src/markmapLib/markmap-lib/dist/browser/index.js');
    const pagesModel = load('src/pages/model.ts');
    const relationsModel = load('src/relations/model.ts');
    const layoutConfig = load('src/mindmap/layout-config.ts');
    const themeConfig = load('src/mindmap/theme-config.ts');
    const boundariesModel = load('src/boundaries/model.ts');
    const graftsModel = load('src/grafts/model.ts');
    const pagesDocument = load('src/pages/document.ts', {
        '../relations/model': relationsModel,
        '../summary/markdown': summaryMarkdown,
        '../mindmap/layout-config': layoutConfig,
        '../mindmap/theme-config': themeConfig,
        '../boundaries/model': boundariesModel,
        './model': pagesModel
    });
    const MindMapView = load('src/MindMapView.ts', {
        obsidian: { TextFileView: class {}, Notice: function () {}, Menu: class {}, Scope: class {}, MarkdownRenderer: {}, Modal: class {}, TFile: class {} },
        './mindmap/mindmap': { default: class {} },
        './mindmap/INode': { default: class {} },
        './MindMapToolbar': { default: class {} },
        './MindMapPanel': { default: class {} },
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
        './pages/serialize': serialize,
        './summary/markdown': summaryMarkdown,
        './relations/model': relationsModel,
        './grafts/model': graftsModel,
        './boundaries/model': boundariesModel,
        './mindmap/layout-config': layoutConfig,
        './mindmap/theme-config': themeConfig,
        './markmapLib/markmap-lib': { Transformer },
        'randomcolor': () => '#3b82f6',
        './lang/helpers': { t: k => k },
        'dom-to-image': {},
        './dom-to-image-more.js': {}
    }).MindMapView;

    const view = Object.create(MindMapView.prototype);
    let saves = 0;
    view.file = { path: 'Raw/test.md' };
    view.plugin = { settings: { headLevel: 2 } };
    view.app = { workspace: { getActiveFile: () => ({ basename: 'test' }) } };
    view.renderActivePage = () => {};
    view.requestSave = () => { saves++; };
    view.clear = () => {};
    view.setViewData('---\nmindmap-plugin: basic\n---\n\n# Root\n- Initial', false);
    view.mindmap = {
        root: null,
        relations: { markdown: () => '', snapshot: () => [] },
        summaries: { markdown: () => '', data: () => [] },
        boundaries: { markdown: () => '', snapshot: () => [] },
        grafts: { markdown: () => '' }
    };

    // Unindented paragraph after a blank line breaks the list so `\t- Lost child` is swallowed
    const broken = '# Root\n- Parent\n\nunindented paragraph\n\t- Lost child';
    const blocked = view.applyFullTextMarkdown(broken);
    assert.equal(blocked.ok, false);
    assert.ok(blocked.error.includes('Unparsed outline lines'));
    assert.ok(blocked.error.includes('L5'));
    assert.equal(saves, 0);
    assert.ok(view.pageDocument.active().tree.includes('- Initial'));

    // Multi-blank-line list item with indented continuation now parses cleanly and succeeds
    const valid = '---\n\nmindmap-plugin: basic\n\n---\n\n# Root\n- Parent\n  \n  \n  $$x=1$$\n\t- Kept child';
    const applied = view.applyFullTextMarkdown(valid);
    assert.equal(applied.ok, true);
    assert.equal(saves, 1);
    assert.ok(view.pageDocument.active().tree.includes('\t- Kept child'));
});
