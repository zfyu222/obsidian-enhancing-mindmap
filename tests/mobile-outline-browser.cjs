const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');

const repo = path.resolve(__dirname, '..');
const bundle = fs.readFileSync(path.join(repo, 'main.js'), 'utf8');
const styles = fs.readFileSync(path.join(repo, 'styles.css'), 'utf8');

async function openFixture(browser, mobile) {
    const page = await browser.newPage({
        viewport: mobile ? { width: 360, height: 740 } : { width: 1100, height: 740 },
        hasTouch: mobile,
        isMobile: mobile
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles}
        :root{--background-primary:#fff;--background-secondary:#f3f4f8;--text-normal:#202331;--text-muted:#535969;
        --text-accent:#5044b7;--interactive-accent:#5e52c4;--text-on-accent:white;--background-modifier-border:#dedfe7;
        --background-modifier-border-focus:#a29ed5;--background-modifier-hover:#e8e8f1}
        body{margin:0;font:16px system-ui}button{cursor:pointer}
        .fixture-app{height:100dvh;display:flex;flex-direction:column}
        #host{flex:1;min-height:0}
        .is-phone{--navbar-height:52px;--navbar-bottom-offset:18px;--safe-area-inset-bottom:12px;--keyboard-height:0px}
        .is-phone:is(.is-floating-nav,.auto-full-screen){--view-bottom-spacing:calc(var(--safe-area-inset-bottom) - var(--keyboard-height) + var(--navbar-height))}
        .mobile-navbar{display:none}
        .is-phone .mobile-navbar{display:block;flex:0 0 var(--navbar-height);height:var(--navbar-height);background:#2e3038;z-index:5}
        .is-phone:is(.is-floating-nav,.auto-full-screen) .mobile-navbar{position:fixed;bottom:0;left:0;right:0}
        .is-floating-nav .mobile-navbar{margin:0 auto calc(var(--navbar-bottom-offset) - var(--keyboard-height) - 2px);width:82%;border-radius:28px}
        .is-hidden-nav .mobile-navbar{transform:translateY(calc(var(--navbar-height) + var(--navbar-bottom-offset)));opacity:0}
        </style><div class="fixture-app"><div class="view-content" id="host"></div><nav class="mobile-navbar"></nav></div>`);
    if (mobile) await page.evaluate(() => { document.body.classList.add('is-mobile', 'is-phone', 'is-floating-nav'); });
    await page.addScriptTag({ content: `
        class Component {
            constructor() { this.children = new Set(); }
            addChild(child) { this.children.add(child); return child; }
            removeChild(child) { this.children.delete(child); return child; }
        }
        class TextFileView extends Component {
            constructor(leaf) { super(); this.leaf = leaf; this.contentEl = leaf.host; this.app = leaf.app; }
            setEphemeralState() {}
            requestSave() { this.saved = this.getViewData(); this.writes = (this.writes || 0) + 1; }
            async save() { this.requestSave(); }
            async onUnloadFile() { await this.save(); }
        }
        class Menu {
            constructor() { this.items = []; }
            addItem(build) {
                const item = { setTitle(text) { this.text = text; return this; }, setIcon() { return this; },
                    onClick(action) { this.action = action; return this; } };
                build(item);
                this.items.push(item);
                return this;
            }
            showAtMouseEvent() {
                document.querySelector('.fixture-menu')?.remove();
                const popup = document.createElement('div');
                popup.className = 'fixture-menu';
                popup.style.cssText = 'position:fixed;right:8px;bottom:90px;z-index:10;background:white';
                this.items.forEach(item => {
                    const button = document.createElement('button'); button.textContent = item.text;
                    button.onclick = () => { popup.remove(); item.action(); };
                    popup.append(button);
                });
                document.body.append(popup);
            }
        }
        const obsidianStub = {
            Component, TextFileView, Menu, Plugin: class {}, PluginSettingTab: class {},
            TFile: class {}, parseLinktext: src => ({ path: src.split('|')[0] }),
            Notice: class { constructor(text) { window.lastNotice = text; } },
            Platform: { isMobile: ${mobile}, isDesktop: ${!mobile} }, moment: { locale: () => 'zh-cn' },
            MarkdownRenderer: { async renderMarkdown(text, element) {
                const paragraph = document.createElement('p');
                if (text.includes('![[')) {
                    for (const line of text.split('\\n')) {
                        if (line.startsWith('![[') && line.endsWith(']]')) {
                            const embed = document.createElement('span');
                            embed.className = 'internal-embed';
                            embed.setAttribute('src', line.slice(3, -2));
                            paragraph.append(embed);
                        } else paragraph.append(document.createTextNode(line));
                    }
                } else if (text.startsWith('[[') && text.endsWith(']]')) {
                    const anchor = document.createElement('a'); anchor.className = 'internal-link';
                    anchor.href = text.slice(2, -2); anchor.textContent = anchor.getAttribute('href'); paragraph.append(anchor);
                } else if (text.startsWith(String.fromCharCode(96).repeat(3))) {
                    const code = document.createElement('pre'); code.textContent = text; element.append(code); return;
                } else paragraph.textContent = text;
                element.append(paragraph);
            }}
        };
        HTMLElement.prototype.findAll = function (selector) { return Array.from(this.querySelectorAll(selector)); };
        HTMLElement.prototype.hasClass = function (name) { return this.classList.contains(name); };
        (function (require, module, exports) {
            ${bundle}
            const host = document.querySelector('#host');
            const app = { metadataCache: { getFileCache: () => ({}) }, workspace: {
                getActiveViewOfType: () => window.view,
                openLinkText: async (...args) => { window.openedLink = args; }
            } };
            const leaf = { host, app, id: 'fixture' };
            window.view = new MindMapView(leaf, { settings: { canvasSize: 8000, headLevel: 2 } });
            leaf.view = view;
            view.file = { path: '项目笔记.md', basename: '项目笔记' };
            const root = [
                '# 年度阅读计划', '', '## 想读的书',
                '- 阅读方法 <!-- mm:node {"id":"books"} -->',
                '\\t- 每周整理一次笔记', '- [[书单]]',
                '', '## 阅读进度', '- 每月回顾 <!-- mm:node {"id":"progress"} -->',
                '', '## 已读摘录', '- 记录值得重读的段落'
            ].join('\\n');
            const summaries = summaryMarkdown([{ id:'summary', memberIds:['books'],
                root:{ id:'summary', text:'先看目录，再确定精读章节', children:[] } }]);
            const grafts = graftsMarkdown([{ id:'g1', source:'books', target:'progress' }]);
            view.setViewData(serializePages([
                { meta: { id:'p1',name:'学习计划' }, content: composePage(root, '', summaries) },
                { meta: { id:'p2',name:'收集箱' }, content: '# 待整理\\n\\n## 待归档' }
            ], true) + '\\n\\n' + grafts);
        })(name => { if (name === 'obsidian') return obsidianStub; throw new Error(name); }, { exports: {} }, {});
    ` });
    try {
        await page.waitForFunction(() => window.view?.searchReady);
    } catch (error) {
        if (errors.length) throw new Error(errors.join('\n'), { cause: error });
        throw error;
    }
    return { page, errors };
}

async function checkNavbarClearance(page) {
    const bar = page.locator('.mobile-navbar');
    const tabs = page.locator('.mm-pages');
    const footer = page.locator('.mm-outline-footer');
    const padding = () => page.locator('#host').evaluate(el => parseFloat(getComputedStyle(el).paddingBottom));
    const checkAboveBar = async control => {
        const [target, native] = await Promise.all([control.boundingBox(), bar.boundingBox()]);
        assert.ok(target.y + target.height <= native.y, 'The native navbar must not cover the plugin controls');
    };
    await checkAboveBar(tabs);
    await checkAboveBar(footer);
    assert.equal(await padding(), 74);

    await page.evaluate(() => document.body.style.setProperty('--navbar-bottom-offset', '35px'));
    assert.equal(await padding(), 91);
    await checkAboveBar(tabs);
    await page.evaluate(() => {
        document.body.style.removeProperty('--navbar-bottom-offset');
        document.body.classList.add('is-hidden-nav');
    });
    assert.equal(await padding(), 0);
    await page.evaluate(() => {
        document.body.classList.remove('is-hidden-nav');
        document.body.style.setProperty('--keyboard-height', '280px');
    });
    assert.equal(await padding(), 0);
    await page.evaluate(() => {
        document.body.style.removeProperty('--keyboard-height');
        document.body.classList.remove('is-floating-nav');
    });
    assert.equal(await padding(), 0);
    await checkAboveBar(tabs);
    await page.evaluate(() => document.body.classList.add('auto-full-screen'));
    await checkAboveBar(tabs);
    await page.evaluate(() => {
        document.body.classList.remove('auto-full-screen');
        document.body.classList.add('is-floating-nav');
    });
}

async function checkOutlineLinks(browser) {
    const {page, errors} = await openFixture(browser, true);
    const open = subpath => page.evaluate(subpath => {
        view.setEphemeralState({subpath});
        return [view.activePageId, view.mindmap.selectNode?.data.text];
    }, subpath);
    assert.deepEqual(await open('#待归档'), ['p2','待归档']);
    assert.deepEqual(await open('#^books'), ['p1','阅读方法']);
    assert.deepEqual(await open('#^summary'), ['p1','先看目录，再确定精读章节']);
    assert.deepEqual(await open('#每周整理一次笔记'), ['p1','每周整理一次笔记']);
    await page.evaluate(() => view.setViewData(['# 导图', ...Array.from({length:40}, (_,i) => '## 节点'+i)].join('\n\n')));
    await open('#节点23');
    const delta = await page.evaluate(() => {
        const list = document.querySelector('.mm-outline-list').getBoundingClientRect();
        const row = document.querySelector('.mm-outline-row[aria-current=true]').getBoundingClientRect();
        return (row.top+row.bottom-list.top-list.bottom)/2;
    });
    assert.ok(Math.abs(delta)<2, String(delta));
    assert.deepEqual(errors, []);
    await page.close();
}

async function checkDeepOutline(browser, dir) {
    const { page, errors } = await openFixture(browser, true);
    await page.evaluate(() => view.setViewData([
        '# 阅读计划', '', '## 自然科学',
        ...['天文学', '太阳系', '行星', '类地行星', '地球', '大气层',
            '对流层', '天气现象', '降水', '为什么夏天的午后常常会出现短时强降雨？']
            .map((name, i) => '\t'.repeat(i) + '- ' + name),
        '\t\t\t\t- 火星', '\t\t\t- 巨行星'
    ].join('\n')));
    const levels = page.locator('.mm-outline-level:not([hidden])');
    await levels.first().waitFor();
    assert.deepEqual(await levels.allTextContents(), ['5','6','7','8','9','10','11','12','7','6']);
    for (const width of [320, 390]) {
        await page.setViewportSize({width, height: 844});
        const boxes = await levels.evaluateAll(tags => tags.map(tag => {
            const row = tag.parentElement;
            const mark = tag.getBoundingClientRect();
            const fold = row.querySelector('button').getBoundingClientRect();
            const body = row.querySelector('.mm-outline-content').getBoundingClientRect();
            return { x: mark.x, clear: mark.right <= fold.left + 0.1 && fold.width >= 44,
                width: body.width, y: row.querySelector('.mm-outline-preview').getBoundingClientRect().top - body.top };
        }));
        assert.ok(boxes.every(b => b.clear && b.width === boxes[0].width && b.y === 10));
        assert.ok(boxes.slice(1, 7).every((b, i) => b.x > boxes[i].x));
        assert.equal(boxes[1].x, boxes.at(-1).x);
        assert.equal(boxes[2].x, boxes.at(-2).x);
        await page.screenshot({path: path.join(dir, 'depth-' + width + '.png')});
    }
    const fold = page.locator('.mm-outline-row').filter({hasText:'类地行星'}).locator('button');
    await fold.tap();
    assert.deepEqual(await levels.allTextContents(), ['5','6','6']);
    await fold.tap();
    assert.equal(await levels.count(), 10);
    await page.addStyleTag({content: `:root{--background-primary:#202127;--background-secondary:#30313a;
        --text-normal:#ececf1;--text-muted:#b2b4c5;--text-accent:#b7afff;--interactive-accent:#7063cc;
        --background-modifier-border:#494856}body{background:var(--background-primary);color:var(--text-normal)}`});
    await page.locator('.mm-outline-preview').getByText('类地行星', {exact:true}).tap();
    await page.screenshot({path: path.join(dir, 'depth-dark.png')});
    await page.locator('.mm-outline [data-action="more"]').tap();
    await page.getByRole('button', {name:'聚焦此分支'}).tap();
    assert.deepEqual(await levels.allTextContents(), ['5','6','7']);
    await page.getByRole('button', {name:'整张导图'}).tap();
    assert.equal(await levels.count(), 10);
    assert.deepEqual(errors, []);
    await page.close();
}

async function checkOutlineDrag(browser) {
    const { page, errors } = await openFixture(browser, true);
    await page.evaluate(() => view.setViewData([
        '# 年度阅读计划', '', '## 想读的书', '', '## 阅读进度', '- 每月回顾',
        '', '## 已读摘录', '- 记录值得重读的段落'
    ].join('\n')));
    const touch = await page.context().newCDPSession(page);
    const outline = page.locator('.mm-outline');
    const row = text => outline.locator('.mm-outline-row').filter({
        has: page.locator('.mm-outline-preview').getByText(text, { exact: true })
    });
    const source = row('已读摘录');
    const siblings = () => page.evaluate(() => view.mindmap.root.children.map(node => node.data.text));
    const startOrder = ['想读的书', '阅读进度', '已读摘录'];
    const historySize = () => page.evaluate(() => view.mindmap.exec.history.undos.length);
    const initialHistory = await historySize();
    const send = (type, point) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    assert.equal(await outline.locator('.mm-outline-drag-handle').count(), 0);
    assert.equal(await source.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2);
    const hold = async node => {
        const body = await node.locator('.mm-outline-preview').boundingBox();
        await send('touchStart', { x: body.x + body.width / 2, y: body.y + body.height / 2 });
        await node.and(outline.locator('.is-dragging')).waitFor();
    };
    const drag = async (target, fraction, position, release = 'touchEnd') => {
        const box = await target.boundingBox();
        await hold(source);
        await send('touchMove', { x: box.x + box.width * fraction, y: box.y + box.height / 2 });
        assert.equal(await target.getAttribute('data-drop-position'), position);
        await send(release);
        assert.equal(await outline.locator('[data-drop-position], .is-dragging').count(), 0);
    };
    await drag(row('记录值得重读的段落'), 0.5, null);
    await drag(row('年度阅读计划'), 0.15, null);
    await drag(row('想读的书'), 0.15, 'top', 'touchCancel');
    assert.deepEqual(await siblings(), startOrder);
    assert.equal(await historySize(), initialHistory);

    await drag(row('想读的书'), 0.15, 'top');
    assert.deepEqual(await siblings(), ['已读摘录', '想读的书', '阅读进度']);
    await drag(row('阅读进度'), 0.85, 'bottom');
    assert.deepEqual(await siblings(), startOrder);
    await row('阅读进度').locator('[data-action="fold"]').click();
    await row('阅读进度').locator('[data-action="fold"][aria-expanded="false"]').waitFor();
    const beforeChildMove = await historySize();
    const originalId = await source.getAttribute('data-node-id');
    await drag(row('阅读进度'), 0.5, 'child');
    assert.deepEqual(await siblings(), ['想读的书', '阅读进度']);
    assert.deepEqual(await page.evaluate(id => {
        const node = view.mindmap.getNodeById(id);
        return [node.parent.data.text, node.children[0].data.text];
    }, originalId), ['阅读进度', '记录值得重读的段落']);
    assert.equal(await historySize(), beforeChildMove + 1);
    await outline.locator('[data-action="undo"]').click();
    await page.waitForFunction(() => view.mindmap.root.children.length === 3);
    assert.deepEqual(await siblings(), startOrder);
    assert.equal(await row('阅读进度').locator('[data-action="fold"]').getAttribute('aria-expanded'), 'false');
    await outline.locator('[data-action="redo"]').click();
    await page.waitForFunction(() => view.mindmap.root.children.length === 2);
    assert.deepEqual(await siblings(), ['想读的书', '阅读进度']);
    await page.evaluate(() => view.setViewData(view.saved));
    assert.deepEqual(await page.evaluate(() => view.mindmap.root.children[1].children.map(n => n.data.text)),
        ['每月回顾', '已读摘录']);

    await page.evaluate(() => view.setViewData(['# 长大纲', ...Array.from({ length: 32 }, (_, i) => '## 条目 ' + i)].join('\n\n')));
    const list = outline.locator('.mm-outline-list');
    const listBox = await list.boundingBox();
    await hold(row('条目 0'));
    await send('touchMove', { x: listBox.x + listBox.width / 2, y: listBox.y + listBox.height - 10 });
    await page.waitForFunction(() => document.querySelector('.mm-outline-list').scrollTop > 120);
    await send('touchCancel');
    const stoppedAt = await list.evaluate(el => el.scrollTop);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await list.evaluate(el => el.scrollTop), stoppedAt);
    assert.equal(await outline.locator('[data-drop-position], .is-dragging').count(), 0);
    await list.evaluate(el => { el.scrollTop = 0; });
    const beforeSwipe = await historySize();
    const body = await row('条目 5').locator('.mm-outline-preview').boundingBox();
    const x = body.x + body.width / 2, y = body.y + body.height / 2;
    await send('touchStart', { x, y });
    await send('touchMove', { x, y: y - 55 });
    await send('touchMove', { x, y: y - 110 });
    await send('touchEnd');
    await page.waitForFunction(() => document.querySelector('.mm-outline-list').scrollTop > 30);
    assert.equal(await historySize(), beforeSwipe);
    assert.equal(await outline.locator('[data-drop-position], .is-dragging').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({ headless: true, ...(process.argv[3] ? { channel: process.argv[3] } : {}) });
    try {
        const { page, errors } = await openFixture(browser, true);
        const outline = page.locator('.mm-outline');
        const controls = id => outline.locator(`button[data-action="${id}"]`);
        const row = text => outline.locator('.mm-outline-row').filter({ has: page.locator('.mm-outline-preview').getByText(text, { exact: true }) });
        const input = outline.locator('textarea');
        const save = outline.getByRole('button', { name: '保存', exact: true });
        const select = text => row(text).locator('.mm-outline-preview').tap();
        const names = () => page.evaluate(() => view.mindmap.root.children.map(node => node.data.text));
        assert.equal(await outline.isVisible(), true);
        assert.equal(await controls('sibling').isDisabled(), true);
        assert.equal(await page.locator('.mm-viewport').isVisible(), false);
        assert.equal(await outline.getByText('概括', { exact: true }).count(), 1);
        assert.equal(await outline.getByText('虚拟分支', { exact: true }).count(), 1);
        assert.equal(await outline.evaluate(el => el.scrollWidth <= el.clientWidth), true);
        await checkNavbarClearance(page);
        const dir = path.join(repo, 'node_modules', '.cache', 'mindmap-tests');
        fs.mkdirSync(dir, { recursive: true });
        await select('想读的书');
        await page.screenshot({ path: path.join(dir, 'mobile-outline.png') });

        await outline.getByRole('link', { name: '书单' }).tap();
        assert.deepEqual(await page.evaluate(() => openedLink), ['书单', '项目笔记.md', false]);
        await select('想读的书');
        await controls('child').tap();
        assert.equal(await input.evaluate(el => document.activeElement === el), true);
        await input.fill('新子节点');
        await input.dispatchEvent('compositionstart');
        await save.tap();
        assert.equal(await row('新子节点').count(), 0);
        await input.dispatchEvent('compositionend');
        await save.tap();
        assert.equal(await row('新子节点').isVisible(), true);
        await controls('sibling').tap();
        await input.fill('新的同级节点');
        await save.tap();
        assert.deepEqual(await page.evaluate(() => view.mindmap.root.children[0].children.map(n => n.data.text)),
            ['阅读方法', '[[书单]]', '新子节点', '新的同级节点']);
        await controls('undo').tap();
        assert.equal(await row('新的同级节点').count(), 0);
        await controls('redo').tap();
        assert.equal(await row('新的同级节点').isVisible(), true);

        await select('新的同级节点');
        await controls('edit').tap();
        await input.fill('未提交的草稿');
        await outline.getByRole('button', { name: '取消', exact: true }).tap();
        assert.equal(await row('新的同级节点').isVisible(), true);
        await controls('edit').tap();
        await input.fill('新标题');
        await save.tap();
        assert.equal(await row('新标题').isVisible(), true);

        const writes = await page.evaluate(() => view.writes);
        await row('想读的书').locator('button').tap();
        assert.equal(await row('新标题').count(), 0);
        assert.equal(await page.evaluate(() => view.writes), writes);
        await controls('undo').tap();
        assert.equal(await row('新标题').isVisible(), true);
        await select('想读的书');
        await controls('more').tap();
        await page.getByRole('button', { name: '聚焦此分支' }).tap();
        assert.equal(await row('阅读进度').count(), 0);
        await outline.getByRole('button', { name: '整张导图' }).tap();
        assert.equal(await row('阅读进度').isVisible(), true);

        const mirror = outline.locator('.mm-outline-row').filter({ hasText: '虚拟分支' });
        await mirror.locator('.mm-outline-preview').tap();
        assert.equal(await controls('sibling').isDisabled(), true);
        await controls('edit').tap();
        await input.fill('更新阅读方法');
        await save.tap();
        assert.equal(await row('更新阅读方法').count(), 2);
        await controls('undo').tap();
        assert.equal(await row('阅读方法').count(), 2);

        await select('新标题');
        await controls('more').tap();
        await page.getByRole('button', { name: '删除节点及子节点' }).tap();
        assert.equal(await row('新标题').count(), 0);
        await controls('undo').tap();
        assert.equal(await row('新标题').isVisible(), true);

        await select('已读摘录');
        await controls('edit').tap();
        await input.fill('摘录与笔记');
        await page.getByRole('tab', { name: '收集箱' }).tap();
        assert.deepEqual(await names(), ['待归档']);
        await page.getByRole('tab', { name: '学习计划' }).tap();
        assert.ok((await names()).includes('摘录与笔记'));
        await controls('canvas').tap();
        assert.equal(await page.locator('.mm-viewport').isVisible(), true);
        await page.getByRole('tab', { name: '收集箱' }).tap();
        assert.deepEqual(await names(), ['待归档']);
        await page.getByRole('tab', { name: '学习计划' }).tap();
        await page.locator('.mm-toolbar [data-action="outline"]').tap();
        await page.evaluate(() => view.setViewData(view.saved));
        assert.equal(await row('新标题').isVisible(), true);
        assert.ok((await names()).includes('摘录与笔记'));
        assert.equal(await outline.getByText('虚拟分支', { exact: true }).count(), 1);
        assert.ok((await page.evaluate(() => view.saved)).includes('mm:summary'));

        await page.evaluate(() => {
            window.importedImages = [];
            view.app.metadataCache.getFirstLinkpathDest = (path, sourcePath) => {
                if (sourcePath !== '项目笔记.md') throw new Error('Wrong image source note');
                return importedImages.find(file => file.path === path);
            };
            view.app.fileManager = {
                async getAvailablePathForAttachment(name, sourcePath) {
                    if (sourcePath !== '项目笔记.md') throw new Error('Wrong source note');
                    return 'Assets/' + name;
                },
                generateMarkdownLink: file => '[[' + file.path + ']]'
            };
            view.app.vault = {
                async createBinary(path, data) {
                    importedImages.push({ path, bytes: data.byteLength, extension: path.split('.').pop(), basename: path.split('/').pop() });
                    return { path };
                },
                getResourcePath: () => 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
            };
        });
        await select('新标题');
        await controls('edit').tap();
        await input.fill('图片前图片后');
        await input.evaluate(el => el.setSelectionRange(3, 3));
        const insert = outline.getByRole('button', { name: '插入图片', exact: true });
        const chooseFiles = async files => {
            const pending = page.waitForEvent('filechooser');
            await insert.tap();
            await (await pending).setFiles(files);
        };
        await chooseFiles([]);
        assert.equal(await input.inputValue(), '图片前图片后');
        const files = [
            { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) },
            { name: 'b.JPEG', mimeType: 'application/octet-stream', buffer: Buffer.from([4, 5]) }
        ];
        await chooseFiles(files);
        await page.waitForFunction(() => /!\[\[Assets\/.*\.jpeg\]\]/.test(document.querySelector('.mm-outline-input').value));
        const mixed = await input.inputValue();
        const attachments = await page.evaluate(() => importedImages);
        assert.deepEqual(attachments.map(entry => entry.bytes), [3, 2]);
        assert.equal(mixed, ['图片前', ...attachments.map(entry => '![' + '[' + entry.path + ']]'), '图片后'].join('\n'));
        const thumbnails = outline.locator('.mm-outline-draft-images img');
        await thumbnails.nth(1).waitFor();
        await page.waitForFunction(() => Array.from(document.querySelectorAll('.mm-outline-draft-images img')).every(img => img.naturalWidth > 0));
        await input.fill('暂时移除图片');
        await thumbnails.first().waitFor({ state: 'detached' });
        await input.fill(mixed);
        await thumbnails.nth(1).waitFor();
        assert.equal(await row('新标题').isVisible(), true);
        await save.tap();
        assert.ok((await page.evaluate(() => view.saved)).includes(attachments[0].path));
        await controls('undo').tap();
        assert.equal(await row('新标题').isVisible(), true);
        await controls('redo').tap();
        await page.evaluate(() => view.setViewData(view.saved));
        const imageRow = outline.locator('.mm-outline-row').filter({ hasText: '图片前' });
        await imageRow.locator('img').nth(1).waitFor();
        await imageRow.locator('.mm-outline-preview').tap();
        await controls('edit').tap();
        await thumbnails.nth(1).waitFor();
        await outline.getByRole('button', { name: '取消', exact: true }).tap();
        await thumbnails.first().waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => importedImages.length), 2);

        await select('摘录与笔记');
        await controls('edit').tap();
        await input.fill('关闭时保存');
        await page.evaluate(() => view.onUnloadFile(view.file));
        assert.ok((await page.evaluate(() => view.saved)).includes('关闭时保存'));
        assert.deepEqual(errors, []);

        const desktop = await openFixture(browser, false);
        assert.equal(await desktop.page.locator('.mm-viewport').isVisible(), true);
        assert.equal(await desktop.page.locator('#host').evaluate(el => getComputedStyle(el).paddingBottom), '0px');
        await desktop.page.evaluate(() => {
            const map = view.mindmap;
            map.getNodeById('books').collapse();
            view.setEphemeralState({subpath:'#每周整理一次笔记'});
        });
        await desktop.page.waitForTimeout(450);
        const hit = await desktop.page.evaluate(() => {
            const map = view.mindmap, viewport = map.containerEL, box = viewport.getBoundingClientRect();
            const node = map.selectNode, rect = node.containEl.getBoundingClientRect();
            return {text:node.data.text, expanded:node.parent.isExpand,
                dx:rect.left + rect.width/2 - box.left - viewport.clientLeft - viewport.clientWidth/2,
                dy:rect.top + rect.height/2 - box.top - viewport.clientTop - viewport.clientHeight/2};
        });
        assert.equal(hit.text, '每周整理一次笔记');
        assert.ok(hit.expanded && Math.abs(hit.dx)<2 && Math.abs(hit.dy)<2, JSON.stringify(hit));
        await desktop.page.locator('.mm-toolbar [data-action="outline"]').click();
        assert.equal(await desktop.page.locator('.mm-outline').isVisible(), true);
        assert.deepEqual(desktop.errors, []);
        await checkOutlineLinks(browser);
        await checkDeepOutline(browser, dir);
        await checkOutlineDrag(browser);
        console.log('Touch outline: native navbar clearance, tab taps, folds, focus, links, IME guard, node edits, image picker, history and Markdown reload passed.');
        console.log('Touch drag: direct row hold, native swipe, child and sibling zones, edge scrolling, subtree integrity, cancellation, undo/redo and Markdown reload passed.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
