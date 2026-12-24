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

test('node-icons supports Tencent Docs categories, exclusive groups, color tinting, and Markdown round-trip', () => {
  const icons = loadTs('src/mindmap/node-icons.ts');
  assert.equal(icons.ICON_COLOR_SWATCHES.length, 9);
  assert.equal(icons.ICON_CATEGORIES.length, 7);
  assert.ok(icons.VECTOR_ICONS.length >= 50);

  // Priority is exclusive: P1 replaces P0, clicking P1 again removes it
  let list = icons.toggleNodeIcon([], 'p0');
  assert.deepEqual(list, [{ id: 'p0' }]);
  list = icons.toggleNodeIcon(list, 'p1');
  assert.deepEqual(list, [{ id: 'p1' }]);
  // Progress is exclusive and coexists with priority
  list = icons.toggleNodeIcon(list, 'prog-50', '#2563eb');
  assert.deepEqual(list, [{ id: 'p1' }, { id: 'prog-50', color: '#2563eb' }]);
  list = icons.toggleNodeIcon(list, 'prog-100');
  assert.deepEqual(list, [{ id: 'p1' }, { id: 'prog-100' }]);
  // Toggling same id+color removes it
  list = icons.toggleNodeIcon(list, 'p1');
  assert.deepEqual(list, [{ id: 'prog-100' }]);

  // Markdown marker round-trip alongside mm:style and mm:node
  const withColor = [{ id: 'p0' }, { id: 'flag-wave', color: '#2563eb' }];
  const line = `- Launch plan${icons.iconsMarker(withColor)} <!-- mm:style {"name":"重点"} --> <!-- mm:node {"id":"n1"} -->`;
  const parsed = icons.readIconsMarker(line);
  assert.equal(parsed.text, '- Launch plan <!-- mm:style {"name":"重点"} --> <!-- mm:node {"id":"n1"} -->');
  assert.deepEqual(parsed.icons, withColor);
  assert.ok(icons.renderIconSvg(withColor[0]).includes('P0'));
  assert.ok(icons.renderIconSvg(withColor[1]).includes('#2563eb'));
});

test('theme-config supports 13 themes with Morandi default, line styles, rainbow toggle, spacing and Markdown round-trip', () => {
  const theme = loadTs('src/mindmap/theme-config.ts');
  assert.equal(theme.THEME_PRESETS.length, 13);
  assert.equal(theme.DEFAULT_THEME_ID, 'morandi');
  assert.equal(theme.getThemePreset().id, 'morandi');
  const cfg = { preset: 'business-blue', lineStyle: 'polyline', rainbow: false, levelDis: 60, nodeDis: 18 };
  const md = `# Root\n\n${theme.themeMarkdown(cfg)}`;
  const extracted = theme.extractPageTheme(md);
  assert.equal(extracted.main, '# Root');
  assert.equal(extracted.preserved, '');
  assert.deepEqual(extracted.config, cfg);

  // Default values (Morandi) collapse cleanly to empty string
  assert.equal(theme.themeMarkdown({ preset: 'morandi', lineStyle: 'curve', rainbow: true, levelDis: 40, nodeDis: 10 }), '');

  // Malformed theme comment is preserved verbatim
  const broken = '# Root\n\n<!-- mm:theme {broken -->';
  const res = theme.extractPageTheme(broken);
  assert.equal(res.preserved, '<!-- mm:theme {broken -->');
});

test('relations model supports optional label, control point offsets, lineStyle, bidirectional arrows and color', () => {
  const rel = loadTs('src/relations/model.ts');
  const link = {
    id: 'r1', from: 'a', to: 'b',
    label: 'depends on',
    cp1: { dx: 20, dy: -35 },
    cp2: { dx: -15, dy: 40 },
    lineStyle: 'solid',
    arrow: 'both',
    color: '#2563eb'
  };
  const md = `# Root\n\n${rel.relationsMarkdown([link])}`;
  const out = rel.extractRelations(md);
  assert.equal(out.preserved, '');
  assert.deepEqual(out.entries, [link]);

  const curve = rel.relationCurve({ x: 0, y: 0, width: 100, height: 30 }, { x: 300, y: 0, width: 100, height: 30 }, link);
  assert.ok(curve.arrow.length > 0);
  assert.ok(curve.startArrow.length > 0);
  assert.ok(Number.isFinite(curve.mid.x) && Number.isFinite(curve.mid.y));
  assert.equal(curve.c1.x, curve.baseC1.x + 20);
  assert.equal(curve.c1.y, curve.baseC1.y - 35);
});

test('boundaries model validates, serializes, and preserves malformed boundary blocks', () => {
  const bnd = loadTs('src/boundaries/model.ts');
  const items = [{ id: 'b1', members: ['n1', 'n2'], title: 'Core', color: '#3b82f6', style: 'dashed' }];
  const md = `# Root\n\n${bnd.boundariesMarkdown(items)}`;
  const extracted = bnd.extractBoundaries(md);
  assert.equal(extracted.main, '# Root');
  assert.equal(extracted.preserved, '');
  assert.deepEqual(extracted.entries, items);

  const malformed = '# Root\n\n<!-- mm:boundaries {"version":99} -->';
  const bad = bnd.extractBoundaries(malformed);
  assert.equal(bad.preserved, '<!-- mm:boundaries {"version":99} -->');
  assert.deepEqual(bad.entries, []);
});

test('blank canvas click auto-collapses both MindMapPanel and MindMapIconPanel', () => {
  const listeners = new Map();
  const makeEl = (tag = 'div', ownerDoc) => {
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      ownerDocument: ownerDoc,
      children: [],
      style: {},
      dataset: {},
      hidden: false,
      className: '',
      textContent: '',
      innerHTML: '',
      classList: {
        add(...a) { a.forEach(x => cls.add(x)); },
        remove(...a) { a.forEach(x => cls.delete(x)); },
        contains: x => cls.has(x),
        toggle(x, f) { const n = f === undefined ? !cls.has(x) : !!f; if (n) cls.add(x); else cls.delete(x); return n; }
      },
      setAttribute() {},
      appendChild(c) { c.parentElement = el; el.children.push(c); return c; },
      append(...a) { a.forEach(c => typeof c === 'string' ? null : el.appendChild(c)); },
      prepend(c) { el.children.unshift(c); },
      remove() {},
      addEventListener() {},
      removeEventListener() {}
    };
    return el;
  };
  const doc = { createElement(t) { return makeEl(t, doc); }, createTextNode: () => ({}), addEventListener() {}, removeEventListener() {} };
  const host = doc.createElement('div');
  const fakeMap = {
    root: { getId: () => 'r', data: { text: 'Root' }, children: [] },
    appEl: doc.createElement('div'),
    isComposing: false,
    getSelectedNodes: () => [fakeMap.root],
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    off(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, detail) { [...(listeners.get(name) || [])].forEach(fn => fn({ type: name, detail })); }
  };
  const nodeIcons = loadTs('src/mindmap/node-icons.ts');
  const MindMapIconPanel = loadTs('src/mindmap/icon-panel.ts', {
    './mindmap': { default: class {} },
    '../lang/helpers': { t: k => k },
    './node-icons': nodeIcons
  }, { document: doc }).default;

  const iconPanel = new MindMapIconPanel(fakeMap, host);
  iconPanel.open('icon');
  assert.equal(iconPanel.isOpen, true);
  fakeMap.emit('canvasBlankClick');
  assert.equal(iconPanel.isOpen, false);
  iconPanel.destroy();
});

test('root node CSS avoids white-on-white dark-mode inner box across default and all curated themes', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const theme = loadTs('src/mindmap/theme-config.ts');
  const baseRootRule = css.match(/\.mm-node\.mm-root\s+\.mm-node-content\s*\{([^}]*)\}/);
  assert.ok(baseRootRule, 'base .mm-node.mm-root .mm-node-content rule should exist');
  assert.ok(!/background(?:-color)?\s*:\s*(?:white|#fff(?:fff)?)\b/i.test(baseRootRule[1]),
    'base root node content must not hardcode a white background that washes out white text in dark mode');
  assert.ok(!/\.theme-light\s+\.mm-node\.mm-root\s+\.mm-node-content\s*\{/.test(css),
    'legacy .theme-light root content rule must not override curated themes with higher specificity');

  const resetRule = css.match(/:where\(([\s\S]*?)\)\s+\.mm-node\.mm-root:where\(:not\(\.mm-summary-node\):not\(\.mm-edit-node\):not\(\.mm-box-fill\)\)\s*>\s*\.mm-node-content\s*\{([^}]*)\}/);
  assert.ok(resetRule, 'curated themes must reset .mm-root > .mm-node-content background');
  assert.match(resetRule[2], /background\s*:\s*transparent\b/);
  for (const def of theme.THEME_PRESETS) {
    if (def.id === 'default') continue;
    assert.ok(resetRule[1].includes(`.mm-theme-${def.id}`), `curated theme reset should include .mm-theme-${def.id}`);
    assert.ok(
      css.includes(`.mm-theme-${def.id} .mm-root:where(:not(.mm-summary-node):not(.mm-box-fill))`),
      `.mm-theme-${def.id} root style should exclude summary and custom box-fill nodes`
    );
    assert.ok(
      css.includes(`.mm-theme-${def.id} .mm-root:where(:not(.mm-summary-node):not(.mm-edit-node):not(.mm-preset-color)) > .mm-node-content`),
      `.mm-theme-${def.id} root content color should exclude summary, editing, and preset-color nodes`
    );
  }
});

test('top toolbar highlights only Theme or Structure when its flyout is open, not Format simultaneously', () => {
  const listeners = new Map();
  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      style: {},
      dataset: {},
      hidden: false,
      disabled: false,
      type: '',
      title: '',
      className: '',
      textContent: '',
      innerHTML: '',
      firstChild: null,
      classList: {
        add(...a) { a.forEach(x => cls.add(x)); },
        remove(...a) { a.forEach(x => cls.delete(x)); },
        contains: x => cls.has(x),
        toggle(x, f) { const n = f === undefined ? !cls.has(x) : !!f; if (n) cls.add(x); else cls.delete(x); return n; }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(c) { c.parentElement = el; el.children.push(c); if (!el.firstChild) el.firstChild = c; return c; },
      insertBefore(c) { c.parentElement = el; el.children.unshift(c); el.firstChild = c; return c; },
      remove() {},
      addEventListener() {},
      removeEventListener() {}
    };
    return el;
  };
  const doc = { createElement: t => makeEl(t) };
  const panel = {
    element: makeEl('div'),
    activeFlyout: null,
    getActiveFlyout() { return this.activeFlyout; },
    openCanvasFlyout(kind) {
      this.element.hidden = false;
      this.activeFlyout = kind;
      fakeMap.emit('panelVisibilityChange', true);
    },
    toggle() {
      this.activeFlyout = null;
      this.element.hidden = !this.element.hidden;
      fakeMap.emit('panelVisibilityChange', !this.element.hidden);
    }
  };
  panel.element.hidden = true;
  const fakeMap = {
    root: { data: { isRoot: true, text: 'Root' } },
    appEl: makeEl('div'),
    exec: { history: { undos: [], redos: [] } },
    mindScale: 100,
    view: { panel },
    getSelectedRoots: () => [fakeMap.root],
    getSelectedNodes: () => [fakeMap.root],
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    off(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, detail) { [...(listeners.get(name) || [])].forEach(fn => fn({ type: name, detail })); }
  };
  const MindMapToolbar = loadTs('src/MindMapToolbar.ts', {
    obsidian: { Menu: class {} },
    './mindmap/mindmap': { __esModule: true, default: class {} },
    './lang/helpers': { t: k => k },
    './mindmap/view-history': { __esModule: true, default: class { canBack() { return false; } canForward() { return false; } destroy() {} } },
    './mindmap/layout-config': { LAYOUT_DIRECTIONS: [], layoutDirectionLabelKey: x => x, normalizeLayoutDirection: x => x },
    './mindmap/theme-config': loadTs('src/mindmap/theme-config.ts'),
    './mindmap/unified-menu': { unifyMenu: m => m }
  }, { document: doc }).default;

  const toolbar = new MindMapToolbar(fakeMap, makeEl('div'));
  assert.equal(toolbar.buttons.theme.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.structure.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.panel.getAttribute('aria-pressed'), 'false');

  // Opening Theme flyout (which also reveals the right panel on desktop) must only highlight Theme.
  panel.openCanvasFlyout('theme');
  assert.equal(toolbar.buttons.theme.getAttribute('aria-pressed'), 'true');
  assert.equal(toolbar.buttons.structure.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.panel.getAttribute('aria-pressed'), 'false');

  // Switching to Structure flyout highlights only Structure.
  panel.openCanvasFlyout('structure');
  assert.equal(toolbar.buttons.structure.getAttribute('aria-pressed'), 'true');
  assert.equal(toolbar.buttons.theme.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.panel.getAttribute('aria-pressed'), 'false');

  // Closing the flyout while the side panel remains open highlights Format again.
  panel.activeFlyout = null;
  fakeMap.emit('panelVisibilityChange', true);
  assert.equal(toolbar.buttons.theme.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.structure.getAttribute('aria-pressed'), 'false');
  assert.equal(toolbar.buttons.panel.getAttribute('aria-pressed'), 'true');

  // Hiding the side panel clears all three states.
  panel.element.hidden = true;
  fakeMap.emit('panelVisibilityChange', false);
  assert.equal(toolbar.buttons.panel.getAttribute('aria-pressed'), 'false');
  toolbar.destroy();
});
