const {test} = require('node:test');
const assert = require('node:assert/strict');
const {load, styles, textPresets, View} = require('./search-test-helpers.cjs');
const {formatTextPreset, normalizeTextPresets, readTextStyle, textPresetStyles, copyInlineTextStyle, pasteInlineTextStyle} = textPresets;
const plain = value => JSON.parse(JSON.stringify(value));

test('text presets load only named and validated inline formatting', () => {
    assert.deepEqual(plain(normalizeTextPresets([
        {name:'Accent', fontSize:20.5, color:'#A12345', bold:true, width:500, backgroundColor:'#ffffff'},
        {name:'Accent', italic:true},
        {name:'Empty', fontSize:999, color:'red', italic:false},
        {name:'<bad>', bold:true},
        {name:'Emphasis', italic:true}
    ])), [{name:'Accent', fontSize:20.5, color:'#a12345', bold:true}, {name:'Emphasis', italic:true}]);
    assert.deepEqual(plain(normalizeTextPresets(undefined)), []);
});

test('applying a named preset absorbs matching formatting and preserves other properties', () => {
    const input = 'Before **word** after';
    const preset = {name:'Variable', color:'#1e88e5', fontSize:19, italic:true, underline:true};
    const result = formatTextPreset(input, 9, 13, preset);
    assert.equal(result.text, 'Before **<span data-mm-text-preset="Variable">word</span>** after');
    assert.equal(result.text.slice(result.start, result.end), 'word');
    const applied = readTextStyle(result.text, result.start, result.end, [preset]);
    assert.deepEqual(plain(applied), {bold:true, italic:true, underline:true, color:'#1e88e5', fontSize:19});
    assert.equal(formatTextPreset(result.text, result.start, result.end, preset, [preset]).text, result.text);
    const legacy = 'Before <span style="color:#d81b60;font-size:19px">***word***</span> after';
    const start = legacy.indexOf('word');
    assert.equal(formatTextPreset(legacy, start, start + 4, {name:'Variable', color:'#1e88e5', italic:true}).text,
        'Before <span style="font-size:19px">**<span data-mm-text-preset="Variable">word</span>**</span> after');
    assert.equal(formatTextPreset('Before *word* after', 7, 13, {name:'Variable', italic:true}).text,
        'Before <span data-mm-text-preset="Variable">word</span> after');
});

test('snapshot reads complete Markdown emphasis and captured inline CSS without node properties', () => {
    const text = '__<span style="font-size:20px; color: #43A047"><u>word</u></span>__';
    assert.deepEqual(plain(readTextStyle(text, 0, text.length)), {bold:true, color:'#43a047', fontSize:20, underline:true});
    const start = text.indexOf('word') + 1;
    assert.deepEqual(plain(readTextStyle(text, start, start + 2)), {color:'#43a047', fontSize:20});
    assert.equal(formatTextPreset('only   spaces', 4, 7, {name:'Bold', bold:true}), null);
});

test('text references stay readable and can be resolved through aliases after a rename', () => {
    const preset = {name:'Variables & "IDs"', fontSize:21, italic:true};
    const reference = formatTextPreset('word', 0, 4, preset);
    assert.equal(reference.text, '<span data-mm-text-preset="Variables &amp; &quot;IDs&quot;">word</span>');
    const tree = View.prototype.mdToData.call({}, '# Root\n- ' + reference.text);
    assert.equal(tree.children[0].text, reference.text);
    const renamed = {name:'Variables', aliases:[preset.name], color:'#43a047', italic:true};
    assert.deepEqual(plain(readTextStyle(reference.text, reference.start, reference.end, [renamed])), {color:'#43a047', italic:true});
    assert.deepEqual(plain(readTextStyle(reference.text, reference.start, reference.end, [])), {});
    assert.match(textPresetStyles([renamed]), /span\[data-mm-text-preset="Variables"\].*color:#43a047;font-style:italic/);
    assert.equal(formatTextPreset(reference.text, reference.start, reference.end, renamed, [renamed]).text,
        '<span data-mm-text-preset="Variables">word</span>');
});

test('applying to a subset leaves the rest of an existing text preset in place', () => {
    const old = {name:'Variables', fontSize:19, color:'#1e88e5'};
    const next = {name:'Alert', color:'#e53935'};
    const text = '<span data-mm-text-preset="Variables">one word two</span>';
    const start = text.indexOf('word');
    assert.equal(formatTextPreset(text, start, start + 4, next, [old]).text,
        '<span data-mm-text-preset="Variables">one <span data-mm-text-preset="Alert">word</span> two</span>');
    const original = '<span data-mm-text-preset="Variables">word</span>';
    const originalStart = original.indexOf('word');
    const nested = formatTextPreset(original, originalStart, originalStart + 4, next, [old, next]);
    assert.equal(nested.text, '<span data-mm-text-preset="Variables"><span data-mm-text-preset="Alert">word</span></span>');
    assert.equal(formatTextPreset(nested.text, nested.start, nested.end, next, [old, next]).text, nested.text);
    assert.equal(formatTextPreset(text, start, text.length, next, [old]).text,
        '<span data-mm-text-preset="Variables">one <span data-mm-text-preset="Alert">word two</span></span>');
    const crossing = '<span style="color:#1e88e5">one word</span> two';
    assert.equal(formatTextPreset(crossing, crossing.indexOf('word'), crossing.length, next).text,
        '<span style="color:#1e88e5">one <span data-mm-text-preset="Alert">word</span></span> <span data-mm-text-preset="Alert">two</span>');
    assert.equal(formatTextPreset(crossing, 8, crossing.length, next), null);
});

test('copying inline style keeps a preset reference and local formatting without copying source words', () => {
    const source = '<span data-mm-text-preset="Variables"><span style="color:#e53935;font-size:19px">*source*</span></span>';
    const start = source.indexOf('*source*') + 1;
    const snapshot = copyInlineTextStyle(source, start, start + 6);
    const target = 'Before <u><span style="background-color:#ffffff;color:#111111">target</span></u> after';
    const at = target.indexOf('target');
    const pasted = pasteInlineTextStyle(target, at, at + 6, snapshot);
    assert.equal(pasted.text, 'Before <span style="background-color:#ffffff"><span data-mm-text-preset="Variables"><span style="color:#e53935;font-size:19px">*target*</span></span></span> after');
    assert.equal(pasted.text.slice(pasted.start,pasted.end), 'target');
    assert.equal(pasteInlineTextStyle(pasted.text,pasted.start,pasted.end,snapshot).text,pasted.text);
});

test('copying a word inside Markdown emphasis or a styled span preserves the surrounding inline style', () => {
    const source = '<span style="color:#43a047">**two words**</span>';
    const start = source.indexOf('words');
    const snapshot = copyInlineTextStyle(source,start,start+5);
    assert.equal(pasteInlineTextStyle('A target',2,8,snapshot).text,'A <span style="color:#43a047">**target**</span>');
    const highlight = copyInlineTextStyle('==hello==',2,7);
    assert.equal(pasteInlineTextStyle('replacement',0,11,highlight).text,'==replacement==');
    const plainStyle = copyInlineTextStyle('plain',0,5);
    assert.equal(pasteInlineTextStyle('**other**',2,7,plainStyle).text,'other');
    assert.equal(copyInlineTextStyle('a   b',1,4),null);
});

test('text preset writes are serialized and retryable across panels', async () => {
    let sheet, removed = false;
    const document = {
        createElement(tag) { assert.equal(tag, 'style'); return {remove() {removed = true;}}; },
        head:{appendChild(style) {sheet = style;}}
    };
    const Plugin = load('src/main.ts', {obsidian:{Plugin:class{}}, './nodeStyles':styles,
        './mindmap/text-presets':textPresets, './mindmap/view-history-options':load('src/mindmap/view-history-options.ts'),
        './mindmap/layout-config':load('src/mindmap/layout-config.ts')}, {document}).default;
    const plugin = new Plugin();
    const nodeStylePresets = [{name:'Node', shape:'pill'}];
    plugin.loadData = async () => ({nodeStylePresets});
    await plugin.loadSettings();
    const saved = [], events = [];
    const views = [0, 1].map(index => ({view:{mindmap:{refreshNodeStyles() {events.push(index);}}}}));
    plugin.app = {workspace:{getLeavesOfType:()=>views,detachLeavesOfType(){}}};
    plugin.installTextPresetStyles(document);
    assert.equal(sheet.textContent, '');
    let failNext = true;
    plugin.saveData = async settings => {
        if (failNext) { failNext = false; throw Error('disk full'); }
        saved.push(plain(settings.textStylePresets));
    };
    const add = name => plugin.updateTextPresets(current => current.some(p => p.name === name) ?
        undefined : [...current, {name, bold:true}]);
    const failed = add('Failed');
    const first = add('First'), second = add('Second'), duplicate = add('Second');
    await assert.rejects(failed, /disk full/);
    assert.deepEqual(await Promise.all([first, second, duplicate]), [true,true,false]);
    assert.deepEqual(saved.map(items => items.map(item => item.name)), [['First'],['First','Second']]);
    assert.deepEqual(plain(plugin.settings.textStylePresets), saved[1]);
    assert.equal(plugin.settings.nodeStylePresets[0].shape, 'pill');
    assert.equal(events.length, 4);
    assert.match(sheet.textContent, /"First"\].*font-weight:700/);
    assert.doesNotMatch(sheet.textContent, /Failed/);
    plugin.onunload();
    assert.equal(removed, true);
});
