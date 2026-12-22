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
