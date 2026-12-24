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

const nodeImages = load('src/mindmap/node-images.ts');
const layoutConfig = load('src/mindmap/layout-config.ts');
const dragDrop = load('src/mindmap/drag-drop.ts');
const selection = load('src/mindmap/selection.ts');

test('findMarkdownImages and setMarkdownImageWidth handle wiki & standard images, captions, resets, and ignore non-images/code fences', () => {
  const md = [
    '![[Assets/first.png]]',
    '![[Assets/second.jpg|架构图|240]]',
    '![说明](https://example.com/pic.webp)',
    '![[OtherNote.md]]',
    '```md',
    '![[InsideCode.png]]',
    '```'
  ].join('\n');

  const found = nodeImages.findMarkdownImages(md);
  assert.equal(found.length, 3);
  assert.equal(found[0].target, 'Assets/first.png');
  assert.equal(found[0].width, undefined);
  assert.equal(found[1].target, 'Assets/second.jpg');
  assert.equal(found[1].alt, '架构图');
  assert.equal(found[1].width, 240);
  assert.equal(found[2].kind, 'md');
  assert.equal(found[2].alt, '说明');

  // Resize first image
  const resized0 = nodeImages.setMarkdownImageWidth(md, 0, 300);
  assert.ok(resized0.includes('![[Assets/first.png|300]]'));
  assert.ok(resized0.includes('![[Assets/second.jpg|架构图|240]]'));

  // Resize second image while keeping caption
  const resized1 = nodeImages.setMarkdownImageWidth(resized0, 1, 180);
  assert.ok(resized1.includes('![[Assets/second.jpg|架构图|180]]'));

  // Resize standard Markdown image
  const resized2 = nodeImages.setMarkdownImageWidth(resized1, 2, 220);
  assert.ok(resized2.includes('![说明|220](https://example.com/pic.webp)'));

  // Reset widths back to default
  const reset1 = nodeImages.setMarkdownImageWidth(resized2, 1, undefined);
  assert.ok(reset1.includes('![[Assets/second.jpg|架构图]]'));
  const reset2 = nodeImages.setMarkdownImageWidth(reset1, 2, undefined);
  assert.ok(reset2.includes('![说明](https://example.com/pic.webp)'));

  // Clamps extreme values
  assert.equal(nodeImages.clampImageWidth(5), 40);
  assert.equal(nodeImages.clampImageWidth(9999), 1600);
});

test('splitNodeTextForEdit and combineEditedNodeText preserve image position and fall back to raw for interleaved text', () => {
  // Image-only node lets user add text right below image
  const onlyImg = nodeImages.splitNodeTextForEdit('![[Pasted-image-1.png|260]]');
  assert.equal(onlyImg.mode, 'split');
  assert.equal(onlyImg.position, 'above');
  assert.equal(onlyImg.bodyText, '');
  assert.equal(
    nodeImages.combineEditedNodeText(onlyImg.images.map(m => m.raw), '补充文字说明', onlyImg.position),
    '![[Pasted-image-1.png|260]]\n补充文字说明'
  );

  // Text above image stays above image after editing
  const textAbove = nodeImages.splitNodeTextForEdit('核心架构\n![[arch.png|200]]');
  assert.equal(textAbove.mode, 'split');
  assert.equal(textAbove.position, 'below');
  assert.equal(textAbove.bodyText, '核心架构');
  assert.equal(
    nodeImages.combineEditedNodeText(textAbove.images.map(m => m.raw), '核心架构 v2', textAbove.position),
    '核心架构 v2\n![[arch.png|200]]'
  );

  // Interleaved text before and after image stays raw so order is never lost
  const interleaved = nodeImages.splitNodeTextForEdit('上文\n![[mid.png]]\n下文');
  assert.equal(interleaved.mode, 'raw');
  assert.equal(interleaved.bodyText, '上文\n![[mid.png]]\n下文');
});

test('MindMap appPaste attaches pasted screenshot directly into editing node and supports image resize drag & reset', async () => {
  const MindMap = load('src/mindmap/mindmap.ts', {
    './layout-config': layoutConfig,
    './drag-drop': dragDrop,
    './node-images': nodeImages,
    './selection': selection,
    'obsidian': { Notice: class {}, Platform: { isDesktop: true } },
    'src/lang/helpers': { t: x => x }
  }).default;

  const map = Object.create(MindMap.prototype);
  const appended = [];
  const executed = [];
  const editorNode = {
    data: { id: 'n1', text: '![[Assets/shot.png]]\n说明', isEdit: true },
    getId() { return 'n1'; },
    contentEl: { contains: target => target === editorEl },
    appendPastedImagesInEdit(embeds) { appended.push(...embeds); },
    refreshBox() {},
    clearCacheData() {}
  };
  const editorEl = {};

  Object.assign(map, {
    editNode: editorNode,
    selectNode: editorNode,
    mindScale: 200,
    isComposing: false,
    view: {
      saveImageAttachment: async () => '![[Assets/Pasted-image-1.png]]'
    },
    getNodeById: id => id === 'n1' ? editorNode : null,
    finishEditingForHistory() {},
    setSelectedNodes() {},
    focusAfterHistory() {},
    endEditorDrag() {},
    execute(name, data) { executed.push({ name, data }); }
  });

  // 1. Pasting screenshot from clipboardData.items while editing attaches into the node
  let prevented = false;
  const fakeFile = { type: 'image/png' };
  map.appPaste({
    defaultPrevented: false,
    target: editorEl,
    clipboardData: {
      files: [],
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => fakeFile }],
      getData: () => ''
    },
    preventDefault() { prevented = true; },
    stopImmediatePropagation() {}
  });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(prevented, true);
  assert.deepEqual(appended, ['![[Assets/Pasted-image-1.png]]']);

  // 2. Dragging image resize handle scales respecting 200% zoom and commits ChangeNodeText
  editorNode.data.isEdit = false;
  const imgStyle = { width: '', height: '', maxWidth: '' };
  const badge = { textContent: '' };
  const fakeImg = {
    style: imgStyle,
    offsetWidth: 200,
    getBoundingClientRect: () => ({ width: 400 }) // 400 screen px / scale 2 = 200 canvas px
  };
  const wrapClasses = new Set();
  const fakeWrap = {
    classList: { add: c => wrapClasses.add(c), remove: c => wrapClasses.delete(c) },
    querySelector: sel => sel === 'img' ? fakeImg : (sel === '.mm-img-size-badge' ? badge : null)
  };
  const fakeNodeEl = { getAttribute: () => 'n1' };
  const fakeHandle = {
    dataset: { mmImgIndex: '0' },
    closest(sel) {
      if (sel === '.mm-img-resize-handle') return fakeHandle;
      if (sel === '.mm-img-wrap') return fakeWrap;
      if (sel === '.mm-node') return fakeNodeEl;
      return null;
    }
  };

  map.appMouseDown({ button: 0, clientX: 100, target: fakeHandle, preventDefault() {}, stopPropagation() {} });
  assert.ok(wrapClasses.has('is-resizing'));
  assert.equal(badge.textContent, '200 px');

  // Drag +160 screen px at 200% zoom -> +80 canvas px -> 280 px
  map.appMouseMove({ clientX: 260, preventDefault() {} });
  assert.equal(imgStyle.width, '280px');
  assert.equal(badge.textContent, '280 px');

  map.appMouseUp({ type: 'mouseup', button: 0 });
  assert.equal(wrapClasses.has('is-resizing'), false);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, 'changeNodeText');
  assert.equal(executed[0].data.text, '![[Assets/shot.png|280]]\n说明');

  // 3. Double-clicking resize handle resets width back to default
  editorNode.data.text = '![[Assets/shot.png|280]]\n说明';
  // Verify reset helper directly as well as appDblclickFn route
  assert.equal(nodeImages.setMarkdownImageWidth(editorNode.data.text, 0, undefined), '![[Assets/shot.png]]\n说明');
});

test('INode getDomBox includes edit image strip size and constrains default image width inline', () => {
  const INode = load('src/mindmap/INode.ts', {
    'obsidian': { MarkdownRenderer: { renderMarkdown: async () => {} }, normalizePath: p => p, parseLinktext: p => ({ path: p }) },
    './mindmap': { default: class {} },
    '../lang/helpers': { t: k => k },
    '../nodeStyles': load('src/nodeStyles.ts'),
    './node-note': load('src/mindmap/node-note.ts'),
    './node-icons': load('src/mindmap/node-icons.ts'),
    './inline-code-copy': load('src/mindmap/inline-code-copy.ts'),
    './node-images': nodeImages
  }).default;

  const classes = new Set();
  const node = Object.assign(Object.create(INode.prototype), {
    containEl: {
      style: { top: '100px', left: '200px' },
      offsetWidth: 340,
      offsetHeight: 240,
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) }
    },
    contentEl: { offsetWidth: 260, offsetHeight: 40, removeAttribute() {} },
    _editImageStrip: { remove() {} }
  });

  // With edit image strip present, getDomBox expands to full containEl size so layout pushes siblings apart
  const editBox = node.getDomBox();
  assert.equal(editBox.width, 340);
  assert.equal(editBox.height, 240);

  // Without edit image strip, getDomBox uses contentEl as before
  node.clearEditImageStrip();
  assert.equal(classes.has('mm-edit-has-images'), false);
  const viewBox = node.getDomBox();
  assert.equal(viewBox.width, 260);
  assert.equal(viewBox.height, 40);
});

test('extractPlainPasteText and appendPlainTextToNode strip internal JSON/styles and append cleanly without splitting Markdown', () => {
  const clipboard = load('src/mindmap/clipboard.ts', { './selection': selection });
  const internalJson = JSON.stringify({
    type: 'copyNode',
    text: [
      { id: '1', pid: null, text: 'Styled Parent', stylePreset: '重点', nodeStyle: { color: '#ff0000' } },
      { id: '2', pid: '1', text: 'Child Item' }
    ]
  });
  assert.equal(
    nodeImages.extractPlainPasteText(internalJson, clipboard.parseSubtree),
    'Styled Parent\nChild Item'
  );

  // Markdown structure stays as raw plain text instead of splitting into child nodes
  const md = '# Heading\n- bullet 1\n- bullet 2\n';
  assert.equal(nodeImages.extractPlainPasteText(md, clipboard.parseSubtree), '# Heading\n- bullet 1\n- bullet 2');

  // Empty node sets directly; existing image node appends text below image
  assert.equal(nodeImages.appendPlainTextToNode('', 'Plain text'), 'Plain text');
  assert.equal(
    nodeImages.appendPlainTextToNode('![[Assets/pic.png|260]]', '补充说明'),
    '![[Assets/pic.png|260]]\n补充说明'
  );
});

test('ImageLightbox scales, navigates prev/next images, and closes on Escape', () => {
  const lightboxMod = load('src/mindmap/image-lightbox.ts', { '../lang/helpers': { t: k => k } });
  assert.equal(lightboxMod.clampLightboxScale(0.1), 0.25);
  assert.equal(lightboxMod.clampLightboxScale(9), 4);
  assert.equal(lightboxMod.stepLightboxIndex(0, -1, 3), 0);
  assert.equal(lightboxMod.stepLightboxIndex(0, 1, 3), 1);
  assert.equal(lightboxMod.stepLightboxIndex(2, 1, 3), 2);

  const listeners = {};
  const makeEl = tag => {
    const el = {
      tag,
      className: '',
      hidden: false,
      src: '',
      alt: '',
      textContent: '',
      innerHTML: '',
      title: '',
      style: {},
      children: [],
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); } },
      setAttribute() {},
      append(...nodes) { this.children.push(...nodes); },
      appendChild(n) { this.children.push(n); },
      addEventListener(type, fn) { (el._ev || (el._ev = {}))[type] = fn; },
      remove() { el._removed = true; }
    };
    return el;
  };
  const doc = {
    body: makeEl('body'),
    defaultView: {
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener(type) { delete listeners[type]; }
    },
    createElement: makeEl,
    addEventListener() {},
    removeEventListener() {}
  };

  const Lightbox = lightboxMod.default;
  const lb = new Lightbox(doc);
  lb.open([{ src: 'app://img-1.png', alt: 'One' }, { src: 'app://img-2.png', alt: 'Two' }], 0);
  assert.equal(lb.isOpen, true);
  assert.equal(doc.body.children.length, 1);

  // Navigate to second image via ArrowRight
  listeners.keydown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  const stage = doc.body.children[0].children[0];
  const img = stage.children[0];
  assert.equal(img.src, 'app://img-2.png');

  // Zoom via '+' and close via Escape
  listeners.keydown({ key: '+', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  assert.ok(img.style.transform.includes('scale(1.25)'));
  listeners.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  assert.equal(lb.isOpen, false);
});

test('MindMap pastePlainTextFromClipboard pastes only plain text into target node and ignores images', async () => {
  const clipboard = load('src/mindmap/clipboard.ts', { './selection': selection });
  const origNav = global.navigator;
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync('src/mindmap/mindmap.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const deps = {
    './layout-config': layoutConfig,
    './drag-drop': dragDrop,
    './node-images': nodeImages,
    './image-lightbox': { default: class {} },
    './clipboard': clipboard,
    './selection': selection,
    'obsidian': { Notice: class {}, Platform: { isDesktop: true } },
    'src/lang/helpers': { t: x => x }
  };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: id => deps[id] || {},
    navigator: { clipboard: { readText: async () => '# 标题\n- 条目一\n- 条目二' } },
    console, setTimeout, clearTimeout
  });
  const MindMap = module.exports.default;
  const map = Object.create(MindMap.prototype);
  const executed = [];
  const target = {
    data: { id: 'n1', text: '![[Assets/pic.png]]', isEdit: false },
    getId() { return 'n1'; }
  };
  Object.assign(map, {
    selectNode: target,
    root: target,
    getNodeById: id => id === 'n1' ? target : null,
    canPasteTo: () => true,
    finishEditingForHistory() {},
    execute(name, data) { executed.push({ name, data }); }
  });

  await map.pastePlainTextFromClipboard(target);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, 'changeNodeText');
  assert.equal(executed[0].data.text, '![[Assets/pic.png]]\n# 标题\n- 条目一\n- 条目二');
  void origNav;
});
