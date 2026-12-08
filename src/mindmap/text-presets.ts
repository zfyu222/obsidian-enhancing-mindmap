import { validPresetName } from '../nodeStyles';
import { formatSelection } from './text-format';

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
}

const textEmphasisMarkers = [
    ['***', '***', {bold: true, italic: true}],
    ['___', '___', {bold: true, italic: true}],
    ['**', '**', {bold: true}],
    ['__', '__', {bold: true}],
    ['*', '*', {italic: true}],
    ['_', '_', {italic: true}],
    ['<u>', '</u>', {underline: true}],
    ['~~', '~~', {strike: true}]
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
        if (Object.keys(style).length) presets.set(entry.name, {name: entry.name, ...style});
    }
    return [...presets.values()];
}

/** Read the inline attributes shared by the selected text. */
export function readTextStyle(text: string, start: number, end: number): TextStyle {
    const selected = text.slice(start, end);
    let before = text.slice(0, start) + (selected.match(/^\s*/)?.[0] || '');
    let content = selected.trim();
    let after = (selected.match(/\s*$/)?.[0] || '') + text.slice(end);
    let outer: TextStyle = {}, inner: TextStyle = {};
    while (content) {
        const outsideSpan = /<span style="([^"<>]+)">$/.exec(before);
        const insideSpan = /^<span style="([^"<>]+)">([^]*?)<\/span>$/.exec(content);
        const outside = textEmphasisMarkers.find(([open, close]) => before.endsWith(open) && after.startsWith(close));
        const inside = textEmphasisMarkers.find(([open, close]) => content.length > open.length + close.length &&
            content.startsWith(open) && content.endsWith(close) && !content.slice(open.length, -close.length).includes(close));
        if (outsideSpan && after.startsWith('</span>') && !content.includes('</span>')) {
            outer = {...spanTextStyle(outsideSpan[1]), ...outer};
            before = before.slice(0, outsideSpan.index); after = after.slice(7);
        } else if (outside) {
            outer = {...outside[2], ...outer};
            before = before.slice(0, -outside[0].length); after = after.slice(outside[1].length);
        } else if (insideSpan && !insideSpan[2].includes('</span>')) {
            inner = {...inner, ...spanTextStyle(insideSpan[1])};
            content = insideSpan[2];
        } else if (inside) {
            inner = {...inner, ...inside[2]};
            content = content.slice(inside[0].length, -inside[1].length);
        } else break;
    }
    return {...containingSpanStyle(text, start, end), ...outer, ...inner};
}

function containingSpanStyle(text: string, start: number, end: number): TextStyle {
    const tags = /<span(?: style="([^"<>]+)")?>|<\/span>/g;
    const stack: {end: number; css?: string}[] = [];
    let style: TextStyle = {};
    let match: RegExpExecArray | null;
    while ((match = tags.exec(text))) {
        if (match[0] !== '</span>') stack.push({end: tags.lastIndex, css: match[1]});
        else {
            const open = stack.pop();
            if (open?.css && open.end <= start && match.index >= end) style = {...spanTextStyle(open.css), ...style};
        }
    }
    return style;
}

function spanTextStyle(css: string): TextStyle {
    const color = /(?:^|;)\s*color:\s*(#[0-9a-f]{6})\s*(?:;|$)/i.exec(css);
    const size = /(?:^|;)\s*font-size:\s*(\d+(?:\.\d+)?)px\s*(?:;|$)/i.exec(css);
    return normalizeTextStyle({color: color?.[1], fontSize: size ? Number(size[1]) : undefined});
}

/** Add only the properties in the preset, using the same Markdown as manual formatting. */
export function formatTextPreset(text: string, start: number, end: number, value: TextStyle) {
    if (start < 0 || start >= end || end > text.length || !text.slice(start, end).trim()) return null;
    const style = normalizeTextStyle(value), current = readTextStyle(text, start, end);
    let result = {text, start, end};
    const apply = (format: string) => {
        result = formatSelection(result.text, result.start, result.end, format) || result;
    };
    for (const key of ['bold', 'italic', 'underline', 'strike'] as const) if (style[key] && !current[key]) apply(key);
    if (style.color && style.color !== current.color) apply(style.color);
    if (style.fontSize && style.fontSize !== current.fontSize) apply('size:' + style.fontSize);
    return result;
}
