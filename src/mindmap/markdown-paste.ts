function nextFenceState(line: string, current: { char: string; len: number } | null): { char: string; len: number } | null {
    if (!current) {
        const open = /^[ \t]*(`{3,}|~{3,})/.exec(line);
        return open ? { char: open[1][0], len: open[1].length } : null;
    }
    const close = new RegExp(`^[ \\t]*${current.char}{${current.len},}[ \\t]*$`);
    return close.test(line) ? null : current;
}

function isThematicBreak(line: string): boolean {
    return /^[ \t]*(?:[-*_][ \t]*){3,}$/.test(line);
}

/**
 * Strip leading whitespace shared by all non-blank lines so copied indented sublists
 * (for example `\t- child`) parse as a hierarchy rather than an indented code block.
 */
export function dedentMarkdownBlock(text: string): string {
    const normalized = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    if (!normalized) return '';
    const lines = normalized.split('\n');
    let commonPrefix: string | null = null;
    for (const line of lines) {
        if (!line.trim()) continue;
        const indent = /^[ \t]*/.exec(line)?.[0] || '';
        if (commonPrefix === null) {
            commonPrefix = indent;
        } else {
            let i = 0;
            const max = Math.min(commonPrefix.length, indent.length);
            while (i < max && commonPrefix[i] === indent[i]) i++;
            commonPrefix = commonPrefix.slice(0, i);
        }
        if (!commonPrefix) break;
    }
    if (!commonPrefix) return normalized;
    return lines.map(line => (line.startsWith(commonPrefix!) ? line.slice(commonPrefix!.length) : line.trim() ? line : '')).join('\n');
}

/**
 * Return true when text contains Markdown heading or list structure outside fenced code blocks,
 * matching the structural lines recognized by the mind map parser.
 */
export function hasMarkdownTreeSyntax(text: string): boolean {
    if (!text) return false;
    const dedented = dedentMarkdownBlock(text);
    if (!dedented) return false;
    let fence: { char: string; len: number } | null = null;
    for (const line of dedented.split('\n')) {
        const nextFence = nextFenceState(line, fence);
        const inFence = !!fence || !!nextFence;
        fence = nextFence;
        if (inFence || isThematicBreak(line)) continue;
        if (/^(?:#{1,6}(?:\s|$)|[ \t]*(?:[-*+]|\d+\.)(?:\s|$))/.test(line)) {
            return true;
        }
    }
    return false;
}

/**
 * Flatten a parsed Markdown forest into a preorder array suitable for `PasteNode`,
 * assigning fresh IDs and preserving node metadata while forcing pasted nodes expanded.
 */
export function flattenMarkdownTree(nodes: any[], createId: () => string): any[] {
    const result: any[] = [];
    const visit = (node: any, pid: string | null) => {
        if (!node || typeof node !== 'object') return;
        const id = createId();
        const entry: any = {
            id,
            pid,
            text: typeof node.text === 'string' ? node.text : '',
            isRoot: false,
            isEdit: false,
            expanded: true,
            isExpand: true,
            summaryMember: false
        };
        if (node.stylePreset !== undefined) entry.stylePreset = node.stylePreset;
        if (node.nodeStyle !== undefined) entry.nodeStyle = node.nodeStyle;
        if (Array.isArray(node.icons) && node.icons.length) {
            entry.icons = node.icons.map((icon: any) => ({ ...icon }));
        }
        if (node.note) entry.note = node.note;
        if (node.raw) entry.raw = true;
        result.push(entry);
        if (Array.isArray(node.children)) {
            for (const child of node.children) visit(child, id);
        }
    };
    for (const node of nodes || []) visit(node, null);
    return result;
}
