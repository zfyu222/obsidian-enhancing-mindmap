export const NOTE_START_MARKER = '<!-- mm:note:start -->';
export const NOTE_END_MARKER = '<!-- mm:note:end -->';

export function normalizeNodeNote(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    const normalized = value.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').trimEnd();
    return normalized.trim() ? normalized : undefined;
}

export function formatNodeNoteLines(note: unknown, indent = ''): string[] {
    const clean = normalizeNodeNote(note);
    if (!clean) return [];
    return [
        indent + NOTE_START_MARKER,
        ...clean.split('\n').map(line => (line ? indent + line : '')),
        indent + NOTE_END_MARKER
    ];
}

function updateFence(line: string, fence: { char: string; len: number } | null): { char: string; len: number } | null {
    if (!fence) {
        const open = /^[ \t]*(`{3,}|~{3,})/.exec(line);
        return open ? { char: open[1][0], len: open[1].length } : null;
    }
    const close = new RegExp(`^[ \\t]*${fence.char}{${fence.len},}[ \\t]*$`);
    return close.test(line) ? null : fence;
}

/**
 * Strip a trailing indentation prefix from one note body line.
 * Keeps deeper indentation intact and normalizes whitespace-only lines to empty.
 */
function stripIndent(line: string, indent: string): string {
    if (!line.trim()) return '';
    if (indent && line.startsWith(indent)) return line.slice(indent.length);
    return line;
}

/**
 * Try reading a `<!-- mm:note:start --> ... <!-- mm:note:end -->` block starting at `startIndex`.
 * Returns `null` if the block is malformed or unclosed so raw user text is never dropped.
 */
export function readNoteBlockAt(lines: string[], startIndex: number): { note?: string; endIndex: number } | null {
    const startMatch = /^([ \t]*)<!-- mm:note:start -->[ \t]*$/.exec(lines[startIndex] || '');
    if (!startMatch) return null;
    const indent = startMatch[1];
    let fence: { char: string; len: number } | null = null;
    for (let i = startIndex + 1; i < lines.length; i++) {
        const line = lines[i];
        if (!fence && /^[ \t]*<!-- mm:note:end -->[ \t]*$/.test(line)) {
            const body = lines.slice(startIndex + 1, i).map(raw => stripIndent(raw, indent)).join('\n');
            return { note: normalizeNodeNote(body), endIndex: i };
        }
        fence = updateFence(line, fence);
    }
    return null;
}

/**
 * Extract inline node notes from main-tree Markdown lines outside code fences.
 * Note lines are blanked in Markmap's input so line numbers stay aligned without
 * turning note headings/lists into child mind map nodes.
 */
export function extractMainNotes(lines: string[], skipLines?: Set<number>): { notes: Map<number, string>; noteLines: Set<number> } {
    const notes = new Map<number, string>();
    const noteLines = new Set<number>();
    let fence: { char: string; len: number } | null = null;
    let owner = -1;
    let ownerHasNote = false;
    for (let i = 0; i < lines.length; i++) {
        if (skipLines?.has(i)) continue;
        const line = lines[i];
        if (!fence && owner >= 0 && !ownerHasNote) {
            const block = readNoteBlockAt(lines, i);
            if (block) {
                if (block.note) notes.set(owner, block.note);
                for (let j = i; j <= block.endIndex; j++) noteLines.add(j);
                ownerHasNote = true;
                i = block.endIndex;
                continue;
            }
        }
        const nextFence = updateFence(line, fence);
        if (!fence && !nextFence && /^(?:#{1,6}(?:\s|$)|\s*(?:[-*+]|\d+\.)(?:\s|$))/.test(line)) {
            owner = i;
            ownerHasNote = false;
        }
        fence = nextFence;
    }
    return { notes, noteLines };
}

export function notePreviewSnippet(note: unknown, maxLength = 60): string {
    const clean = normalizeNodeNote(note);
    if (!clean) return '';
    const first = clean.split('\n').find(line => line.trim()) || '';
    const plain = first
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(?:[-*+]|\d+\.)\s+/, '')
        .replace(/[`*_~>]/g, '')
        .trim();
    return plain.length > maxLength ? plain.slice(0, maxLength - 1) + '…' : plain;
}
