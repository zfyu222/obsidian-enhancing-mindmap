const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const parser = require('../src/markmapLib/markmap-lib/dist/browser/index.js');

function load(file, deps = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, require: id => deps[id] || {}, console, setTimeout, clearTimeout });
  return module.exports;
}

const styles = load('src/nodeStyles.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMarkdown = load('src/summary/markdown.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
const serialize = load('src/pages/serialize.ts', { '../nodeStyles': styles, '../mindmap/node-note': nodeNote, '../mindmap/raw-node': rawNode });
const selection = load('src/mindmap/selection.ts');
const graftsModel = load('src/grafts/model.ts');
const clipboard = load('src/mindmap/clipboard.ts', { './selection': selection, '../grafts/model': graftsModel });
const commands = load('src/mindmap/Cmds.ts', { './selection': selection, './node-note': nodeNote });
const History = load('src/mindmap/History.ts').default;
const View = load('src/MindMapView.ts', {
  obsidian: { TextFileView: class {} },
  './markmapLib/markmap-lib': parser,
  './summary/markdown': summaryMarkdown,
  './nodeStyles': styles
}).MindMapView;

function parse(md) {
  return View.prototype.mdToData.call({ app: { workspace: { getActiveFile: () => ({ basename: 'Untitled' }) } } }, md);
}

test('normalizeNodeNote, formatNodeNoteLines, and notePreviewSnippet handle edge cases', () => {
  assert.equal(nodeNote.normalizeNodeNote(''), undefined);
  assert.equal(nodeNote.normalizeNodeNote('   \n\t\n '), undefined);
  assert.equal(nodeNote.normalizeNodeNote(undefined), undefined);
  assert.equal(nodeNote.normalizeNodeNote('\n\n# 标题\r\n- 项目\r\n\n'), '# 标题\n- 项目');
  assert.deepEqual(Array.from(nodeNote.formatNodeNoteLines('第一行\n\n第三行', '  ')), [
    '  <!-- mm:note:start -->',
    '  第一行',
    '',
    '  第三行',
    '  <!-- mm:note:end -->'
  ]);
  assert.deepEqual(Array.from(nodeNote.formatNodeNoteLines('   ')), []);
  assert.equal(nodeNote.notePreviewSnippet('## **重点**说明\n第二行'), '重点说明');
  assert.ok(nodeNote.notePreviewSnippet('a'.repeat(80), 20).endsWith('…'));
});

test('heading and list item notes round-trip without turning note markdown into child nodes', () => {
  const input = {
    id: 'root-1',
    text: '主题',
    note: '## 备注小节\n\n这里是 **加粗** 和 [[链接]]\n\n- 备注列表 1\n- 备注列表 2\n\n```md\n<!-- mm:note:end -->\n```',
    children: [
      {
        id: 'sec-1',
        text: '分类 A',
        note: '分类备注',
        children: [
          {
            id: 'item-1',
            text: '条目 1\n续行说明',
            summaryMember: true,
            note: '条目备注第一行\n- 子项 A\n- 子项 B',
            children: [
              { id: 'item-1-a', text: '真实子节点', children: [] }
            ]
          },
          {
            id: 'item-2',
            text: '普通条目',
            children: []
          }
        ]
      }
    ]
  };
  const md = serialize.treeMarkdown(input, 2);
  assert.ok(md.includes('<!-- mm:note:start -->'));
  assert.ok(md.includes('<!-- mm:note:end -->'));
  const parsed = parse(md);
  assert.equal(parsed.text, '主题');
  assert.equal(parsed.note, input.note);
  assert.equal(parsed.children.length, 1);
  const sec = parsed.children[0];
  assert.equal(sec.text, '分类 A');
  assert.equal(sec.note, '分类备注');
  assert.equal(sec.children.length, 2);
  const item1 = sec.children[0];
  assert.equal(item1.text, '条目 1\n续行说明');
  assert.equal(item1.id, 'item-1');
  assert.equal(item1.note, '条目备注第一行\n- 子项 A\n- 子项 B');
  assert.equal(item1.children.length, 1);
  assert.equal(item1.children[0].text, '真实子节点');
  assert.equal(sec.children[1].note, undefined);

  const md2 = serialize.treeMarkdown(parsed, 2);
  assert.equal(md2, md);
});

test('literal note markers inside fenced code blocks and unclosed note blocks are preserved', () => {
  const codeNodeMd = [
    '# Root',
    '',
    '## 示例',
    '```md',
    '<!-- mm:note:start -->',
    '不是备注',
    '<!-- mm:note:end -->',
    '```'
  ].join('\n');
  const parsedCode = parse(codeNodeMd);
  const example = parsedCode.children[0];
  assert.equal(example.note, undefined);
  assert.ok(example.text.includes('<!-- mm:note:start -->'));
  assert.ok(example.text.includes('不是备注'));

  const unclosedMd = [
    '# Root',
    '<!-- mm:note:start -->',
    '未闭合内容',
    '## Child'
  ].join('\n');
  const parsedUnclosed = parse(unclosedMd);
  assert.equal(parsedUnclosed.note, undefined);
  assert.ok(parsedUnclosed.text.includes('未闭合内容'));
});

test('summary root and item notes round-trip cleanly', () => {
  const entries = [
    {
      id: 'sum-1',
      memberIds: ['n-1', 'n-2'],
      root: {
        id: 'sum-1',
        text: '概括标题',
        note: '概括根 **备注**',
        expanded: true,
        children: [
          {
            id: 'sum-item-1',
            text: '概括子项',
            note: '子项备注 1\n- 列表',
            expanded: true,
            children: []
          }
        ]
      }
    }
  ];
  const md = summaryMarkdown.summaryMarkdown(entries);
  const extracted = summaryMarkdown.extractSummaries(md);
  assert.equal(extracted.error, '');
  assert.equal(extracted.entries.length, 1);
  assert.equal(extracted.entries[0].root.note, '概括根 **备注**');
  assert.equal(extracted.entries[0].root.children[0].note, '子项备注 1\n- 列表');
});

test('SetNodeNote supports execute, undo, redo, delete, and ignores no-op changes', () => {
  let events = [];
  let reconciled = 0;
  let synced = [];
  const map = {
    grafts: { reconcile() { reconciled++; } },
    notePopover: { syncNode(n) { synced.push(n.data.note); } },
    emit(name) { events.push(name); }
  };
  const node = {
    data: { id: 'n-1', text: '节点' },
    mindmap: map,
    setNote(note) {
      if (note) this.data.note = note;
      else delete this.data.note;
    }
  };
  const history = new History(20);
  history.execute(new commands.SetNodeNote(node, undefined, '   '));
  assert.equal(history.undos.length, 0);

  history.execute(new commands.SetNodeNote(node, undefined, '**备注**'));
  assert.equal(node.data.note, '**备注**');
  assert.equal(history.undos.length, 1);
  assert.equal(reconciled, 1);

  history.undo();
  assert.equal(node.data.note, undefined);
  history.redo();
  assert.equal(node.data.note, '**备注**');

  history.execute(new commands.SetNodeNote(node, '**备注**', ''));
  assert.equal(node.data.note, undefined);
  history.undo();
  assert.equal(node.data.note, '**备注**');
  assert.ok(events.filter(e => e === 'mindMapChange').length >= 5);
  assert.ok(synced.length >= 5);
});

test('clipboard copy/paste preserves notes on main nodes and summary nodes', () => {
  const child = {
    data: { id: 'n-c', text: '子节点', note: '子备注' },
    children: [],
    getData() { return { ...this.data }; }
  };
  const root = {
    data: { id: 'n-r', text: '父节点', note: '父备注' },
    children: [child],
    getData() { return { ...this.data }; }
  };
  const summaries = [
    {
      id: 's-1',
      memberIds: ['n-r', 'n-c'],
      root: {
        id: 's-1',
        text: '概括',
        note: '概括备注',
        children: [{ id: 's-1-a', text: '子', note: '概括子备注', children: [] }]
      }
    }
  ];
  const raw = clipboard.serializeForest([root], summaries);
  let seq = 0;
  const parsed = clipboard.parseSubtree(raw, () => `new-${++seq}`);
  assert.equal(parsed[0].note, '父备注');
  assert.equal(parsed[1].note, '子备注');
  assert.equal(parsed.summaries[0].root.note, '概括备注');
  assert.equal(parsed.summaries[0].root.children[0].note, '概括子备注');
});
