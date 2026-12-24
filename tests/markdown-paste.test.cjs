const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const parser = require('../src/markmapLib/markmap-lib/dist/browser/index.js');
const notices = [];
const dom = {
    createElement() { return { style: {}, className: '', remove() {} }; },
    body: { appendChild() {} }
};

function load(file, dependencies = {}) {
    const module = { exports: {} };
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
    }).outputText;
    vm.runInNewContext(code, {
        module,
        exports: module.exports,
        require: id => dependencies[id] || {},
        console,
        setTimeout,
        clearTimeout,
        document: dom,
        window: {},
        navigator: { clipboard: {} }
    });
    return module.exports;
}

const nodeStyles = load('src/nodeStyles.ts');
const nodeIcons = load('src/mindmap/node-icons.ts');
const nodeNote = load('src/mindmap/node-note.ts');
const rawNode = load('src/mindmap/raw-node.ts');
const summaryMd = load('src/summary/markdown.ts', {
    '../nodeStyles': nodeStyles,
    '../mindmap/node-icons': nodeIcons,
    '../mindmap/node-note': nodeNote,
    '../mindmap/raw-node': rawNode
});
const markdownPaste = load('src/mindmap/markdown-paste.ts');
const selection = load('src/mindmap/selection.ts');
const clipboard = load('src/mindmap/clipboard.ts', { './selection': selection });
const { default: ActualNode } = load('src/mindmap/INode.ts', { '../nodeStyles': nodeStyles });

let serial = 0;
const nextId = () => `paste-${++serial}`;

class FakeNode {
    constructor(data, mindmap) {
        this.data = data;
        this.mindmap = mindmap;
        this.children = [];
        this.isExpand = data.expanded !== false;
        const classes = new Set();
        this.containEl = {
            setAttribute() {},
            focus() {},
            classList: {
                add: value => classes.add(value),
                remove: value => classes.delete(value),
                contains: value => classes.has(value)
            },
            getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })
        };
    }
    getId() { return this.data.id; }
    getData() { return JSON.parse(JSON.stringify(this.data)); }
    getLevel() { return this.parent ? this.parent.getLevel() + 1 : 0; }
    expand() { this.isExpand = true; }
    collapse() { this.isExpand = false; }
    clearCacheData() {}
    setPosition() {}
    refreshBox() {}
    select(preserve) { ActualNode.prototype.select.call(this, preserve); }
    unSelect() { ActualNode.prototype.unSelect.call(this); }
    isShow() { return !this.isHide; }
}

const commands = load('src/mindmap/Cmds.ts', { './INode': { default: FakeNode }, './selection': selection });
const history = load('src/mindmap/History.ts');
const { default: Exec } = load('src/mindmap/Execute.ts', {
    './History': history,
    './Cmds': commands,
    './INode': { default: FakeNode },
    '../MindMapView': { uuid: nextId },
    '../lang/helpers': { t: text => text }
});
const obsidian = {
    TextFileView: class {},
    Notice: class { constructor(text) { notices.push(text); } },
    Platform: { isMobile: false, isDesktopApp: true }
};
const { MindMapView } = load('src/MindMapView.ts', {
    obsidian,
    './markmapLib/markmap-lib': parser,
    './summary/markdown': summaryMd,
    './mindmap/markdown-paste': markdownPaste,
    './constants': { FRONT_MATTER_REGEX: /^---\n[\s\S]*?\n---\n?/ },
    './lang/helpers': { t: text => text },
    './nodeStyles': nodeStyles
});
const { default: MindMap } = load('src/mindmap/mindmap.ts', {
    '../pages/serialize': require('./pages-serialize.cjs'),
    './clipboard': clipboard,
    './selection': selection,
    '../MindMapView': { uuid: nextId, MindMapView },
    './INode': { default: FakeNode },
    obsidian
});

function makeFixture() {
    const view = Object.create(MindMapView.prototype);
    view.saveImageAttachment = async () => '![[Assets/pasted.png]]';
    view.app = { workspace: { getActiveViewOfType: () => view } };
    const map = Object.create(MindMap.prototype);
    map.view = view;
    map.root = new FakeNode({ id: 'root', text: 'Root', isRoot: true }, map);
    map.selectNode = map.root;
    map.setting = { headLevel: 1 };
    map.exec = new Exec();
    map.execute = MindMap.prototype.execute;
    map.addNode = (n, parent, index = -1) => {
        parent.children.splice(index < 0 ? parent.children.length : index, 0, n);
        n.parent = parent;
    };
    map.removeNode = n => {
        const index = n.parent.children.indexOf(n);
        n.parent.children.splice(index, 1);
        return index;
    };
    map.getNodeById = (id, node = map.root) => {
        if (node.getId() === id) return node;
        for (const child of node.children) {
            const hit = map.getNodeById(id, child);
            if (hit) return hit;
        }
        return null;
    };
    map.emit = () => {};
    map._menuDom = { style: {} };
    map._indicateDom = { style: {} };
    return { map, view };
}

const USER_SAMPLE = [
    '## 想要与必须',
    '- 大脑中，追求愉悦与逃避痛苦是两套不同的动机回路，不是一条渐变',
    '- 报税软体 vs《愤怒鸟》',
    '\t- 同一个红色大按钮：一键报税很棒，一键就赢的游戏却很糟',
    '\t- 报税是「必须」（怕罚款、怕坐牢）',
    '\t- 玩游戏是「想要」（不玩也没有损失，只是喜欢）',
    '\t- 与活动本身无关，与我们对活动抱持的心态有关',
    '\t- 同一活动因人而异：有人爱填税单，却觉得电玩无聊',
    '- 游戏中的两种模式',
    '\t- 逃避痛苦：躲开敌人、「想办法不要死掉」',
    '\t- 追求愉悦：搜集金色星星、打出超强连续技',
    '\t- 两者可以配合，但结合有时会失衡',
    '- 失衡的案例',
    '\t- 基本免费游戏：初期大量奖励与惊喜（追求愉悦），后期变成限时回来、邀好友等「作业」（逃避痛苦）——逼你一直玩，却不见得开心',
    '\t- 雪莉．格拉纳．雷：「人们最后不是单纯离开游戏，而是跟它离婚」',
    '\t- 《魔兽世界》：本为公会、友谊与团队情谊的乐趣，团长过度要求后，变成怕歉疚而不得不上的「必须」',
    '- 二维座标工具',
    '\t- 一条轴：内在 ↔ 外在',
    '\t- 一条轴：必须 ↔ 想要',
    '\t- 把每种动机放进格子里，看清动机的丰富与交互',
    '',
    '## 最重要的规则：游戏目标',
    '- 目标是所有规则的根本，游戏的核心是达成目标',
    '- 目标常常不只一个，而是一连串，需逐一清楚陈述并说明彼此的关联',
    '- 目标说不清，玩家一开始就却步，无法有把握地行动',
    '- 西洋棋：笨拙的「将死」解释 vs 七个字「吃掉对手的国王」——简单目标让新手兴趣大增',
    '- 目标清楚，玩家心中有了达成的画面，就有强烈动机去实现',
    '- 奖励怎么给',
    '\t- 难度恰到好处时，达成目标本身就是一种奖励',
    '\t- 再给点有用的东西，让成就更值得自豪（20号愉悦镜头）',
    '\t- 让玩家在达成「之前」就觉得目标值得，甚至比事后奖励更重要',
    '\t- 别让期待过高，落差会让玩家直接放弃'
].join('\n');

test('pasting multi-section tab-indented Markdown generates the full node tree under the selected target with single undo/redo', async () => {
    const { map } = makeFixture();
    const target = new FakeNode({ id: 'target', text: 'Game Design' }, map);
    target.collapse();
    map.addNode(target, map.root);
    map.selectNode = target;

    await map.pasteContent(USER_SAMPLE, [], target);

    assert.equal(target.isExpand, true);
    assert.equal(target.children.length, 2);
    assert.equal(target.children[0].data.text, '想要与必须');
    assert.equal(target.children[1].data.text, '最重要的规则：游戏目标');

    const want = target.children[0];
    assert.deepEqual(
        want.children.map(n => n.data.text),
        [
            '大脑中，追求愉悦与逃避痛苦是两套不同的动机回路，不是一条渐变',
            '报税软体 vs《愤怒鸟》',
            '游戏中的两种模式',
            '失衡的案例',
            '二维座标工具'
        ]
    );
    assert.equal(want.children[0].children.length, 0);
    assert.equal(want.children[1].children.length, 5);
    assert.equal(want.children[2].children.length, 3);
    assert.equal(want.children[3].children.length, 3);
    assert.equal(want.children[4].children.length, 3);
    assert.equal(want.children[4].children[2].data.text, '把每种动机放进格子里，看清动机的丰富与交互');

    const goal = target.children[1];
    assert.equal(goal.children.length, 6);
    assert.equal(goal.children[5].data.text, '奖励怎么给');
    assert.equal(goal.children[5].children.length, 4);
    assert.equal(goal.children[5].children[3].data.text, '别让期待过高，落差会让玩家直接放弃');

    const allIds = [];
    const walk = n => { allIds.push(n.getId()); n.children.forEach(walk); };
    target.children.forEach(walk);
    assert.equal(allIds.length, 31);
    assert.equal(new Set(allIds).size, 31);

    // Single undo removes the entire tree and restores collapsed state.
    assert.equal(map.exec.history.undos.length, 1);
    map.exec.undo();
    assert.equal(target.children.length, 0);
    assert.equal(target.isExpand, false);

    // Redo restores exact IDs and hierarchy.
    map.exec.redo();
    const redoIds = [];
    target.children.forEach(n => { const collect = x => { redoIds.push(x.getId()); x.children.forEach(collect); }; collect(n); });
    assert.deepEqual(redoIds, allIds);

    // Repeated paste allocates fresh IDs without colliding with existing nodes.
    await map.pasteContent(USER_SAMPLE, [], target);
    assert.equal(target.children.length, 4);
    const secondIds = [];
    target.children.slice(2).forEach(n => { const collect = x => { secondIds.push(x.getId()); x.children.forEach(collect); }; collect(n); });
    assert.equal(secondIds.filter(id => allIds.includes(id)).length, 0);
});

test('dedents uniformly indented sublists and handles CRLF, single heading, ordered lists, and empty nodes', async () => {
    const { map } = makeFixture();
    await map.pasteContent('\r\n\t- Parent\r\n\t\t- Child\r\n\t- Sibling\r\n', [], map.root);
    assert.deepEqual(map.root.children.map(n => n.data.text), ['Parent', 'Sibling']);
    assert.deepEqual(map.root.children[0].children.map(n => n.data.text), ['Child']);

    const single = makeFixture().map;
    await single.pasteContent('## Solo\n- One\n  - Two', [], single.root);
    assert.equal(single.root.children.length, 1);
    assert.equal(single.root.children[0].data.text, 'Solo');
    assert.equal(single.root.children[0].children[0].children[0].data.text, 'Two');

    const ordered = makeFixture().map;
    await ordered.pasteContent('1. First\n2. Second\n   - Detail', [], ordered.root);
    assert.deepEqual(ordered.root.children.map(n => n.data.text), ['First', 'Second']);
    assert.equal(ordered.root.children[1].children[0].data.text, 'Detail');

    const empty = makeFixture().map;
    await empty.pasteContent('## \n- Child', [], empty.root);
    assert.equal(empty.root.children.length, 1);
    assert.equal(empty.root.children[0].data.text, '');
    assert.equal(empty.root.children[0].children[0].data.text, 'Child');
});

test('preserves fenced code blocks inside list items and falls back for non-tree text', async () => {
    const { map } = makeFixture();
    await map.pasteContent('- Code\n  ```python\n  # comment\n  - item\n  ```\n- Next', [], map.root);
    assert.equal(map.root.children.length, 2);
    assert.equal(map.root.children[0].data.text, 'Code\n```python\n# comment\n- item\n```');
    assert.equal(map.root.children[1].data.text, 'Next');

    assert.equal(markdownPaste.hasMarkdownTreeSyntax('Plain line 1\nPlain line 2'), false);
    assert.equal(markdownPaste.hasMarkdownTreeSyntax('-1\n-2\n---'), false);
    assert.equal(markdownPaste.hasMarkdownTreeSyntax('| A | B |\n| --- | --- |\n| 1 | 2 |'), false);
    assert.equal(markdownPaste.hasMarkdownTreeSyntax('```python\n# comment\n- item\n```'), false);

    const plain = makeFixture().map;
    await plain.pasteContent('Line A\nLine B', [], plain.root);
    assert.deepEqual(plain.root.children.map(n => n.data.text), ['Line A', 'Line B']);
});

test('preserves node style metadata while allocating fresh IDs, supports images, and respects edit mode and internal clipboard precedence', async () => {
    const { map } = makeFixture();
    await map.pasteContent('## 重点节点 <!-- mm:style {"name":"重点"} --> <!-- mm:node {"id":"orig-id"} -->\n- 子节点 ^fold1', [{ type: 'image/png' }], map.root);
    assert.equal(map.root.children.length, 2);
    const pasted = map.root.children[0];
    assert.equal(pasted.data.text, '重点节点');
    assert.equal(pasted.data.stylePreset, '重点');
    assert.equal(pasted.data.summaryMember, false);
    assert.notEqual(pasted.getId(), 'orig-id');
    assert.equal(pasted.children[0].data.text, '子节点');
    assert.notEqual(pasted.children[0].getId(), 'fold1');
    assert.equal(map.root.children[1].data.text, '![[Assets/pasted.png]]');

    // Internal clipboard payload must win over Markdown parsing.
    const internal = makeFixture().map;
    const payload = JSON.stringify({
        type: 'copyNode',
        text: [{ id: 'x', pid: null, text: '## Literal Heading', isRoot: false }]
    });
    await internal.pasteContent(payload, [], internal.root);
    assert.equal(internal.root.children.length, 1);
    assert.equal(internal.root.children[0].data.text, '## Literal Heading');

    // While editing a node, pasteContent must do nothing.
    const editing = makeFixture().map;
    editing.root.data.isEdit = true;
    await editing.pasteContent('## Should Not Paste\n- Nope', [], editing.root);
    assert.equal(editing.root.children.length, 0);
});
