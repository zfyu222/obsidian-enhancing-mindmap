const {test} = require('node:test');
const assert = require('node:assert/strict');
const {load, styles, textPresets} = require('./search-test-helpers.cjs');
const {formatTextPreset, normalizeTextPresets, readTextStyle} = textPresets;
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

test('applying a preset preserves surrounding Markdown and keeps its properties independent', () => {
    const input = 'Before **word** after';
    const result = formatTextPreset(input, 9, 13, {color:'#1e88e5', fontSize:19, italic:true, underline:true});
    assert.equal(result.text, 'Before ***<u><span style="color:#1e88e5;font-size:19px">word</span></u>*** after');
    assert.equal(result.text.slice(result.start, result.end), 'word');
    const applied = readTextStyle(result.text, result.start, result.end);
    assert.deepEqual(plain(applied), {bold:true, italic:true, underline:true, color:'#1e88e5', fontSize:19});
    assert.equal(formatTextPreset(result.text, result.start, result.end, applied).text, result.text);
    const other = formatTextPreset('Before word after', 7, 11, {italic:true});
    assert.equal(other.text, 'Before *word* after');
    assert.equal(formatTextPreset('Before word after', 7, 11, {color:'#1e88e5'}).text,
        'Before <span style="color:#1e88e5">word</span> after');
});

test('snapshot reads complete Markdown emphasis and captured inline CSS without node properties', () => {
    const text = '__<span style="font-size:20px; color: #43A047"><u>word</u></span>__';
    assert.deepEqual(plain(readTextStyle(text, 0, text.length)), {bold:true, color:'#43a047', fontSize:20, underline:true});
    const start = text.indexOf('word') + 1;
    assert.deepEqual(plain(readTextStyle(text, start, start + 2)), {color:'#43a047', fontSize:20});
    assert.equal(formatTextPreset('only   spaces', 4, 7, {bold:true}), null);
});

test('text preset writes are serialized and retryable across panels', async () => {
    const Plugin = load('src/main.ts', {obsidian:{Plugin:class{}}, './nodeStyles':styles,
        './mindmap/text-presets':textPresets, './mindmap/view-history-options':load('src/mindmap/view-history-options.ts')}).default;
    const plugin = new Plugin();
    const nodeStylePresets = [{name:'Node', shape:'pill'}];
    plugin.loadData = async () => ({nodeStylePresets});
    await plugin.loadSettings();
    const saved = [], events = [];
    const views = [0, 1].map(index => ({view:{mindmap:{emit(event) {events.push([index,event]);}}}}));
    plugin.app = {workspace:{getLeavesOfType:()=>views}};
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
});
