import { findPreset, validPresetName } from '../nodeStyles';

export interface TextStyle {
    color?: string;
    fontSize?: number;
    bold?: true;
    italic?: true;
    underline?: true;
    strike?: true;
}

export interface TextPreset extends TextStyle {
    name: string;
    aliases?: string[];
}

interface InlineWrapper {
    open: string;
    close: string;
    style: TextStyle & {highlight?: true};
    css?: string;
    reference?: string;
}

export interface InlineTextStyle {
    wrappers: {open: string; close: string}[];
}

const textStyleKeys = ['color', 'fontSize', 'bold', 'italic', 'underline', 'strike'] as const;
const textPresetSpanPattern = '<span(?:\\s[^<>]*)?>|<\\/span>';
const textStyleBoundaryPattern = textPresetSpanPattern + '|<\\/?u>';
const textEmphasisMarkers = [
    ['***', '***', {bold: true, italic: true}],
    ['___', '___', {bold: true, italic: true}],
    ['**', '**', {bold: true}],
    ['__', '__', {bold: true}],
    ['*', '*', {italic: true}],
    ['_', '_', {italic: true}],
    ['<u>', '</u>', {underline: true}],
    ['~~', '~~', {strike: true}],
    ['==', '==', {highlight: true}]
] as const;

export function normalizeTextStyle(value: TextStyle): TextStyle {
    const style: TextStyle = {};
    if (typeof value?.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)) style.color = value.color.toLowerCase();
    if (typeof value?.fontSize === 'number' && Number.isFinite(value.fontSize) && value.fontSize >= 8 && value.fontSize <= 72) style.fontSize = value.fontSize;
    for (const key of ['bold', 'italic', 'underline', 'strike'] as const) if (value?.[key] === true) style[key] = true;
    return style;
}

export function normalizeTextPresets(value: unknown): TextPreset[] {
    if (!Array.isArray(value)) return [];
    const presets = new Map<string, TextPreset>();
    for (const entry of value) {
        if (!entry || !validPresetName(entry.name) || presets.has(entry.name)) continue;
        const style = normalizeTextStyle(entry);
        if (!Object.keys(style).length) continue;
        const aliases = Array.isArray(entry.aliases) ? entry.aliases.filter(validPresetName) : [];
        presets.set(entry.name, {name: entry.name, ...style, ...(aliases.length ? {aliases} : {})});
    }
    const used = new Set(presets.keys());
    for (const preset of presets.values()) {
        if (!preset.aliases) continue;
        preset.aliases = preset.aliases.filter(alias => {
            if (used.has(alias)) return false;
            used.add(alias); return true;
        });
        if (!preset.aliases.length) delete preset.aliases;
    }
    return [...presets.values()];
}

function spanTextStyle(css: string): TextStyle {
    const color = /(?:^|;)\s*color:\s*(#[0-9a-f]{6})\s*(?:;|$)/i.exec(css);
    const size = /(?:^|;)\s*font-size:\s*(\d+(?:\.\d+)?)px\s*(?:;|$)/i.exec(css);
    return normalizeTextStyle({color: color?.[1], fontSize: size ? Number(size[1]) : undefined});
}

function referenceTag(name: string) {
    return '<span data-mm-text-preset="' + name.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">';
}

function readSpanWrapper(open: string, presets: readonly TextPreset[]): InlineWrapper | undefined {
    const match = /^<span (style|data-mm-text-preset)="([^"<>]+)">$/.exec(open);
    if (!match) return undefined;
    const close = '</span>';
    if (match[1] === 'style') return {open, close, css: match[2], style: spanTextStyle(match[2])};
    const reference = match[2].replace(/&quot;|&amp;/g, entity => entity === '&quot;' ? '"' : '&');
    return validPresetName(reference) ? {open, close, reference, style: normalizeTextStyle(findPreset(presets, reference) || {})} : undefined;
}

function balancedSpans(text: string) {
    const tags = new RegExp(textPresetSpanPattern, 'ig');
    let depth = 0;
    let match: RegExpExecArray | null;
    while ((match = tags.exec(text))) {
        depth += match[0][1] === '/' ? -1 : 1;
        if (depth < 0) return false;
    }
    return depth === 0;
}

function unwrapTextSelection(text: string, start: number, end: number, presets: readonly TextPreset[]) {
    const selected = text.slice(start, end);
    let before = text.slice(0, start) + (selected.match(/^\s*/)?.[0] || '');
    let content = selected.trim();
    let after = (selected.match(/\s*$/)?.[0] || '') + text.slice(end);
    const outer: InlineWrapper[] = [], inner: InlineWrapper[] = [];
    while (content) {
        const outsideTag = /<span [^<>]+>$/.exec(before)?.[0];
        const outsideSpan = outsideTag && after.startsWith('</span>') && balancedSpans(content) && readSpanWrapper(outsideTag, presets);
        const insideTag = /^<span [^<>]+>/.exec(content)?.[0];
        const insideSpan = insideTag && content.endsWith('</span>') && balancedSpans(content.slice(insideTag.length, -7)) && readSpanWrapper(insideTag, presets);
        const outside = textEmphasisMarkers.find(([open, close]) => before.endsWith(open) && after.startsWith(close));
        const inside = textEmphasisMarkers.find(([open, close]) => content.length > open.length + close.length &&
            content.startsWith(open) && content.endsWith(close) && !content.slice(open.length, -close.length).includes(close));
        const around = outsideSpan || (outside && {open: outside[0], close: outside[1], style: outside[2]});
        const within = insideSpan || (inside && {open: inside[0], close: inside[1], style: inside[2]});
        if (around) {
            outer.unshift(around);
            before = before.slice(0, -around.open.length); after = after.slice(around.close.length);
        } else if (within) {
            inner.push(within);
            content = content.slice(within.open.length, -within.close.length);
        } else break;
    }
    return {before, content, after, wrappers: [...outer, ...inner]};
}

function containingTextSpans(text: string, start: number, end: number, presets: readonly TextPreset[]) {
    const tags = new RegExp(textPresetSpanPattern, 'ig');
    const stack: {end: number; wrapper?: InlineWrapper}[] = [], wrappers: InlineWrapper[] = [];
    let match: RegExpExecArray | null;
    while ((match = tags.exec(text))) {
        if (match[0][1] !== '/') stack.push({end: tags.lastIndex, wrapper: readSpanWrapper(match[0], presets)});
        else {
            const open = stack.pop();
            if (open?.wrapper && open.end <= start && match.index >= end) wrappers.unshift(open.wrapper);
        }
    }
    return wrappers;
}

/** Read the inline attributes shared by the selected text. */
export function readTextStyle(text: string, start: number, end: number, presets: readonly TextPreset[] = []): TextStyle {
    const {wrappers} = unwrapTextSelection(text, start, end, presets);
    return normalizeTextStyle(Object.assign({}, ...containingTextSpans(text, start, end, presets).map(wrapper => wrapper.style),
        ...wrappers.map(wrapper => wrapper.style)));
}

function remainingWrapper(wrapper: InlineWrapper, preset: TextPreset, presets: readonly TextPreset[]) {
    if (wrapper.reference) {
        const previous = findPreset(presets, wrapper.reference);
        return previous && previous.name !== preset.name && textStyleKeys.some(key => previous[key] && !preset[key]) ? wrapper : undefined;
    }
    if (wrapper.css) {
        const css = wrapper.css.split(';').filter(part =>
            !(preset.color && /^\s*color\s*:/i.test(part)) &&
            !(preset.fontSize && /^\s*font-size\s*:/i.test(part))).join(';');
        return css.trim() ? {...wrapper, open: '<span style="' + css + '">'} : undefined;
    }
    if (wrapper.style.highlight) return wrapper;
    const remaining = textStyleKeys.filter(key => wrapper.style[key] && !preset[key]);
    if (!remaining.length) return undefined;
    if (wrapper.style.bold && wrapper.style.italic && remaining.length === 1) {
        const marker = wrapper.open[0].repeat(remaining[0] === 'bold' ? 2 : 1);
        return {...wrapper, open: marker, close: marker};
    }
    return wrapper;
}

function styleSelection(text: string, start: number, end: number, presets: readonly TextPreset[]) {
    if (start < 0 || start >= end || end > text.length) return null;
    const tags = new RegExp(textStyleBoundaryPattern, 'ig');
    let tag: RegExpExecArray | null;
    while ((tag = tags.exec(text))) {
        const from = tag.index, to = tags.lastIndex;
        if ((from < start && start < to) || (from < end && end < to)) return null;
    }
    const parts = unwrapTextSelection(text, start, end, presets);
    return parts.content ? parts : null;
}

function wrapStyledSelection({before, content, after}: ReturnType<typeof unwrapTextSelection>,
    retained: {open: string; close: string}[], applied: {open: string; close: string}[]) {
    const prefix = before + retained.map(wrapper => wrapper.open).join('');
    const suffix = retained.slice().reverse().map(wrapper => wrapper.close).join('') + after;
    const open = applied.map(wrapper => wrapper.open).join('');
    const close = applied.slice().reverse().map(wrapper => wrapper.close).join('');
    // Keep HTML balanced even when the selection crosses an existing span boundary.
    const segments = content.split(new RegExp('(' + textStyleBoundaryPattern + '|\\n[ \\t]*\\n+)', 'i'));
    let middle = '', first = -1, last = -1;
    segments.forEach((segment, index) => {
        if (index % 2 || !segment.trim()) { middle += segment; return; }
        const leading = segment.match(/^\s*/)?.[0] || '';
        const trailing = segment.match(/\s*$/)?.[0] || '';
        const length = prefix.length + middle.length + leading.length + open.length;
        if (first < 0) first = length;
        last = length + segment.trim().length;
        middle += leading + open + segment.trim() + close + trailing;
    });
    return first < 0 ? null : {text: prefix + middle + suffix, start: first, end: last};
}

/** Store a reference and absorb equivalent formatting on the exact range. */
export function formatTextPreset(text: string, start: number, end: number, preset: TextPreset, presets: readonly TextPreset[] = []) {
    if (!validPresetName(preset.name)) return null;
    const selection = styleSelection(text, start, end, presets);
    if (!selection) return null;
    const retained = selection.wrappers.map(wrapper => remainingWrapper(wrapper, preset, presets))
        .filter((wrapper): wrapper is InlineWrapper => !!wrapper);
    return wrapStyledSelection(selection, retained, [{open: referenceTag(preset.name), close: '</span>'}]);
}

function enclosingTextEmphasis(text: string, start: number, end: number) {
    const enclosing: {index: number; open: string; close: string}[] = [];
    for (const [open, close] of textEmphasisMarkers) {
        const left = text.lastIndexOf(open, start - open.length), right = text.indexOf(close, end);
        if (left < 0 || right < 0 || left + open.length > start) continue;
        const body = text.slice(left + open.length, right);
        const slashes = /\\+$/.exec(text.slice(0, left))?.[0].length || 0;
        if (!body.trim() || /^\s|\s$|\n\s*\n/.test(body) || body.includes(close) || slashes % 2) continue;
        if (open === close && (text[left - 1] === open[0] || text[right + close.length] === close[0] ||
            (open[0] === '_' && (/[\w]/.test(text[left - 1] || '') || /[\w]/.test(text[right + close.length] || ''))))) continue;
        enclosing.push({index: left, open, close});
    }
    return enclosing.sort((a, b) => a.index - b.index);
}

/** Capture only supported style wrappers, without putting the source text on the clipboard. */
export function copyInlineTextStyle(text: string, start: number, end: number): InlineTextStyle | null {
    const selection = styleSelection(text, start, end, []);
    if (!selection) return null;
    const from = selection.before.length, to = text.length - selection.after.length;
    const wrappers = [...containingTextSpans(text, from, to, []), ...enclosingTextEmphasis(text, from, to), ...selection.wrappers];
    const copied: InlineTextStyle['wrappers'] = [];
    for (const wrapper of wrappers) {
        if (!('css' in wrapper) || !wrapper.css) {
            copied.push({open: wrapper.open, close: wrapper.close});
            continue;
        }
        const {color, fontSize} = wrapper.style;
        const css = [color && 'color:' + color, fontSize && 'font-size:' + fontSize + 'px'].filter(Boolean).join(';');
        if (css) copied.push({open: '<span style="' + css + '">', close: '</span>'});
    }
    return {wrappers: copied};
}

export function pasteInlineTextStyle(text: string, start: number, end: number, style: InlineTextStyle) {
    const selection = styleSelection(text, start, end, []);
    if (!selection) return null;
    // Keep unrelated CSS declarations on the target, such as a hand-written background.
    const retained: InlineTextStyle['wrappers'] = [];
    for (const wrapper of selection.wrappers) {
        const css = wrapper.css?.split(';').filter(part => !/^\s*(color|font-size)\s*:/i.test(part)).join(';').trim();
        if (css) retained.push({open: '<span style="' + css + '">', close: wrapper.close});
    }
    return wrapStyledSelection(selection, retained, style.wrappers);
}

/** Render references using settings, leaving the stored Markdown untouched. */
export function textPresetStyles(presets: readonly TextPreset[]) {
    return presets.map(preset => {
        const style = normalizeTextStyle(preset);
        const names = [preset.name, ...(preset.aliases || [])].filter(validPresetName);
        const selector = names.map(name => 'span[data-mm-text-preset=' + JSON.stringify(name) + ']').join(',');
        const decoration = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean).join(' ');
        const declarations = [
            style.color && 'color:' + style.color,
            style.fontSize && 'font-size:' + style.fontSize + 'px',
            style.bold && 'font-weight:700',
            style.italic && 'font-style:italic',
            decoration && 'text-decoration:' + decoration
        ].filter(Boolean).join(';');
        return selector && declarations ? selector + '{' + declarations + '}' : '';
    }).join('\n');
}
