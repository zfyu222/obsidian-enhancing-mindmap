export const RAW_START_MARKER = '<!-- mm:raw:start -->';
export const RAW_END_MARKER = '<!-- mm:raw:end -->';

function updateFence(line: string, fence: { char: string; len: number } | null): { char: string; len: number } | null {
    if (!fence) {
        const open = /^[ \t]*(`{3,}|~{3,})/.exec(line);
        return open ? { char: open[1][0], len: open[1].length } : null;
    }
    const close = new RegExp(`^[ \\t]*${fence.char}{${fence.len},}[ \\t]*$`);
    return close.test(line) ? null : fence;
}

function stripIndent(line: string, indent: string): string {
    if (!line.trim()) return '';
    if (indent && line.startsWith(indent)) return line.slice(indent.length);
    return line;
}

/**
 * True when node text contains Markdown block syntax outside fenced code blocks
 * that Markmap would otherwise split into child mind map nodes on reload.
 */
export function needsRawWrapper(text: string): boolean {
    if (!text) return false;
    const normalized = text.replace(/\r\n?/g, '\n');
    if (normalized.includes(RAW_START_MARKER) || normalized.includes(RAW_END_MARKER)) return true;
    const lines = normalized.split('\n');
    let fence: { char: string; len: number } | null = null;
    for (const line of lines) {
        const nextFence = updateFence(line, fence);
        if (!fence && !nextFence) {
            if (/^[ \t]*(?:#{1,6}(?:\s|$)|(?:[-*+]|\d+\.)(?:\s|$))/.test(line)) return true;
            if (lines.length > 1 && /^[ \t]*>(?:\s|$)/.test(line)) return true;
        }
        fence = nextFence;
    }
    return false;
}

export function formatRawNodeLines(text: string, indent = ''): string[] {
    const normalized = (text ?? '').replace(/\r\n?/g, '\n');
    return [
        indent + RAW_START_MARKER,
        ...normalized.split('\n').map(line => (line ? indent + line : '')),
        indent + RAW_END_MARKER
    ];
}

/**
 * Try reading a `<!-- mm:raw:start --> ... <!-- mm:raw:end -->` block starting at `startIndex`.
 * Handles code fences and balanced nested markers; returns `null` if unclosed.
 */
export function readRawBlockAt(lines: string[], startIndex: number): { text: string; endIndex: number } | null {
    const startMatch = /^([ \t]*)<!-- mm:raw:start -->[ \t]*$/.exec(lines[startIndex] || '');
    if (!startMatch) return null;
    const indent = startMatch[1];
    let fence: { char: string; len: number } | null = null;
    let depth = 1;
    for (let i = startIndex + 1; i < lines.length; i++) {
        const line = lines[i];
        if (!fence) {
            if (/^[ \t]*<!-- mm:raw:start -->[ \t]*$/.test(line)) {
                depth++;
                continue;
            }
            if (/^[ \t]*<!-- mm:raw:end -->[ \t]*$/.test(line)) {
                depth--;
                if (depth === 0) {
                    const body = lines.slice(startIndex + 1, i).map(raw => stripIndent(raw, indent)).join('\n');
                    return { text: body, endIndex: i };
                }
                continue;
            }
        }
        fence = updateFence(line, fence);
    }
    return null;
}

/**
 * Extract raw Markdown node blocks from main-tree Markdown lines outside code fences.
 * Raw lines are omitted from Markmap's parser input while keeping `lineMap` aligned.
 */
export function extractMainRawBlocks(lines: string[]): { rawTexts: Map<number, string>; rawLines: Set<number> } {
    const rawTexts = new Map<number, string>();
    const rawLines = new Set<number>();
    let fence: { char: string; len: number } | null = null;
    let owner = -1;
    let ownerHasRaw = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!fence && owner >= 0 && !ownerHasRaw) {
            const block = readRawBlockAt(lines, i);
            if (block) {
                rawTexts.set(owner, block.text);
                for (let j = i; j <= block.endIndex; j++) rawLines.add(j);
                ownerHasRaw = true;
                i = block.endIndex;
                continue;
            }
        }
        const nextFence = updateFence(line, fence);
        if (!fence && !nextFence && /^(?:#{1,6}(?:\s|$)|\s*(?:[-*+]|\d+\.)(?:\s|$))/.test(line)) {
            owner = i;
            ownerHasRaw = false;
        }
        fence = nextFence;
    }
    return { rawTexts, rawLines };
}
