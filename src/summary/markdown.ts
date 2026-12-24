import { readStyleMarker, styleMarker } from '../nodeStyles';
import { readIconsMarker, NodeIconEntry } from '../mindmap/node-icons';
import { extractMainNotes, formatNodeNoteLines, normalizeNodeNote, readNoteBlockAt } from '../mindmap/node-note';
import { extractMainRawBlocks, formatRawNodeLines, needsRawWrapper, readRawBlockAt } from '../mindmap/raw-node';
export interface SummaryData { id: string; memberIds: string[]; root: any }
const START = '<!-- mm:summaries:start {"version":1} -->';
const END = '<!-- mm:summaries:end -->';
export function extractSummaries(markdown: string) {
    let start = -1, offset = 0, fence = '';
    for (const line of markdown.split(/(?<=\n)/)) {
        const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
        if (delimiter) { if (!fence) fence = delimiter[1][0]; else if (delimiter[1][0] === fence) fence = ''; }
        if (!fence && line.startsWith('<!-- mm:summaries:start')) { start = offset; break; }
        offset += line.length;
    }
    if (start < 0) return { main: markdown, entries: [] as SummaryData[], preserved: '', error: '' };
    const raw = markdown.slice(start);
    const main = markdown.slice(0, start).trimEnd();
    const entries: SummaryData[] = [];
    try {
        if (!raw.startsWith(START) || !raw.trimEnd().endsWith(END) || raw.indexOf(END) !== raw.lastIndexOf(END)) throw Error('Unknown or malformed summary section');
        const body = raw.slice(START.length, raw.lastIndexOf(END));
        const chunks = body.split(/(?=^### .*<!-- mm:summary )/m);
        if (chunks.shift()!.trim() !== '## 概括子树区') throw Error('Unexpected content in summary section');
        const ids = new Set<string>();
        for (const chunk of chunks) {
            const lines = chunk.trimEnd().split('\n');
            const header = /^### (.*?)\s*<!-- mm:summary (\{.*\}) -->\s*$/.exec(lines.shift()!);
            if (!header) throw Error('Malformed summary');
            const meta = JSON.parse(header[2]);
            if (typeof meta.id !== 'string' || !/^[\w-]{1,128}$/.test(meta.id) || ids.has(meta.id) || !Array.isArray(meta.members) || !meta.members.length || meta.members.some((id: any) => typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id)) || new Set(meta.members).size !== meta.members.length) throw Error('Invalid summary references');
            if (Object.keys(meta).some(key=>!['id','members','expanded','raw'].includes(key))) throw Error('Unknown summary metadata');
            ids.add(meta.id);
            const root: any = { id: meta.id, text: readStyleMarker(header[1]).text, stylePreset: readStyleMarker(header[1]).name, nodeStyle: readStyleMarker(header[1]).overrides, ...(meta.raw ? { raw: true } : {}), expanded: true, children: [] };
            const stack: any[] = [root];
            let current = root, fence = /^\s*(```|~~~)/.test(root.text);
            for (let index = 0; index < lines.length; index++) {
                const line = lines[index];
                if (!fence) {
                    const rawBlock = readRawBlockAt(lines, index);
                    if (rawBlock) {
                        current.text = rawBlock.text;
                        current.raw = true;
                        index = rawBlock.endIndex;
                        continue;
                    }
                    const noteBlock = readNoteBlockAt(lines, index);
                    if (noteBlock) {
                        if (noteBlock.note) current.note = noteBlock.note;
                        index = noteBlock.endIndex;
                        continue;
                    }
                }
                if (!line.trim()) { current.text += '\n'; continue; }
                const item = /^( *)- (.*?)(?:\s*<!-- mm:item (\{.*\}) -->)?\s*$/.exec(line);
                if (item && !fence) {
                    const depth = item[1].length / 2;
                    if (!Number.isInteger(depth) || depth >= stack.length) throw Error('Invalid summary indentation');
                    const info = item[3] ? JSON.parse(item[3]) : {};
                    if (info.id && (typeof info.id !== 'string' || !/^[\w-]{1,128}$/.test(info.id) || ids.has(info.id))) throw Error('Duplicate summary node ID');
                    if (info.id) ids.add(info.id);
                    if (Object.keys(info).some(key=>!['id','expanded','raw'].includes(key))) throw Error('Unknown summary node metadata');
                    const node: any = { id: info.id || '', text: readStyleMarker(item[2]).text, stylePreset: readStyleMarker(item[2]).name, nodeStyle: readStyleMarker(item[2]).overrides, ...(info.raw ? { raw: true } : {}), expanded: true, children: [] };
                    stack[depth].children.push(node); stack[depth + 1] = node; stack.length = depth + 2;
                    current = node; fence = /^\s*(```|~~~)/.test(item[2]);
                } else {
                    const indent = current === root ? 0 : (stack.length - 1) * 2;
                    const content = line.startsWith(' '.repeat(indent)) ? line.slice(indent) : line;
                    current.text += '\n' + content;
                    if (/^\s*(```|~~~)/.test(content)) fence = !fence;
                }
            }
            const trim = (n: any) => { n.text = n.text.trimEnd(); n.children.forEach(trim); }; trim(root);
            entries.push({ id: meta.id, memberIds: meta.members, root });
        }
        return { main, entries, preserved: '', error: '', raw };
    } catch (error) {
        return { main, entries: [] as SummaryData[], preserved: raw, error: String(error) };
    }
}
export function summaryMarkdown(entries: SummaryData[], keepRawMarkdown = false): string {
    if (!entries.length) return '';
    const chunks = entries.map(entry => {
        const rootRaw = !!entry.root.raw || (!!keepRawMarkdown && needsRawWrapper(entry.root.text));
        const lines = entry.root.text.split('\n');
        const rootMeta: any = { id: entry.id, members: entry.memberIds, ...(rootRaw ? { raw: true } : {}) };
        let out = `### ${rootRaw ? '' : (lines.shift() || '')}${styleMarker(entry.root.stylePreset, entry.root.nodeStyle)} <!-- mm:summary ${JSON.stringify(rootMeta)} -->\n`;
        if (rootRaw) out += formatRawNodeLines(entry.root.text, '').join('\n') + '\n';
        else if (lines.length) out += lines.join('\n') + '\n';
        const rootNote = formatNodeNoteLines(entry.root.note, '');
        if (rootNote.length) out += rootNote.join('\n') + '\n';
        const visit = (node: any, depth: number) => {
            const isRaw = !!node.raw || (!!keepRawMarkdown && needsRawWrapper(node.text));
            const text = node.text.split('\n');
            const itemMeta: any = { id: node.id, ...(isRaw ? { raw: true } : {}) };
            out += '  '.repeat(depth) + '- ' + (isRaw ? '' : (text.shift() || '')) + (styleMarker(node.stylePreset, node.nodeStyle)) + ` <!-- mm:item ${JSON.stringify(itemMeta)} -->\n`;
            if (isRaw) out += formatRawNodeLines(node.text, '  '.repeat(depth + 1)).join('\n') + '\n';
            else text.forEach((line: string) => { out += '  '.repeat(depth + 1) + line + '\n'; });
            const itemNote = formatNodeNoteLines(node.note, '  '.repeat(depth + 1));
            if (itemNote.length) out += itemNote.join('\n') + '\n';
            node.children.forEach((child: any) => visit(child, depth + 1));
        };
        entry.root.children.forEach((child: any) => visit(child, 0));
        return out.trimEnd();
    });
    return START + '\n## 概括子树区\n\n' + chunks.join('\n\n') + '\n\n' + END;
}
export function readNodeMarker(text: string) {
    const match = /\s*<!-- mm:node (\{[^\n]*?\}) -->/.exec(text);
    if (!match) return { text, id: '', raw: false };
    try { const data = JSON.parse(match[1]); if (typeof data.id !== 'string' || !/^[\w-]{1,128}$/.test(data.id)) throw Error(); return { text: text.replace(match[0], ''), id: data.id, raw: data.raw === true }; }
    catch (_) { return { text, id: '', raw: false }; }
}

export function prepareMainMarkdown(source: string) {
    const markers = new Map<number, string>();
    const rawFlags = new Set<number>();
    const styles = new Map<number, {name?: string; overrides?: any}>();
    const icons = new Map<number, NodeIconEntry[]>();
    const emptyItems = new Set<number>();
    const structuralLines: number[] = [];
    const original = source.split('\n');
    const { rawTexts, rawLines } = extractMainRawBlocks(original);
    const { notes, noteLines } = extractMainNotes(original, rawLines);
    const hiddenLines = new Set<number>([...rawLines, ...noteLines]);
    let fence: { char: string; len: number } | null = null;
    const nextFenceState = (line: string, current: { char: string; len: number } | null) => {
        if (!current) {
            const open = /^\s*(`{3,}|~{3,})/.exec(line);
            return open ? { char: open[1][0], len: open[1].length } : null;
        }
        const close = new RegExp(`^\\s*${current.char}{${current.len},}\\s*$`);
        return close.test(line) ? null : current;
    };
    const isThematicBreak = (line: string) => /^\s*(?:[-*_]\s*){3,}$/.test(line);
    const lines = original.map((line, index) => {
        if (hiddenLines.has(index)) return '';
        const nextFence = nextFenceState(line, fence);
        const inFence = !!fence || !!nextFence;
        fence = nextFence;
        if (inFence) return line;
        const structural = !isThematicBreak(line) && /^(?:#{1,6}(?:\s|$)|\s*(?:[-*+]|\d+\.)(?:\s|$))/.test(line);
        if (structural) structuralLines.push(index);
        const styled = structural ? readStyleMarker(line) : {text: line};
        if (styled.name || styled.overrides) styles.set(index, {name: styled.name, overrides: styled.overrides});
        const iconParsed = structural && typeof readIconsMarker === 'function' ? readIconsMarker(styled.text) : { text: styled.text };
        if (iconParsed.icons?.length) icons.set(index, iconParsed.icons);
        const marker = readNodeMarker(iconParsed.text);
        if (marker.id) markers.set(index, marker.id);
        if (marker.raw || rawTexts.has(index)) rawFlags.add(index);
        if (/^(?:#{1,6}|\s*[-*+])\s*$/.test(marker.text)) emptyItems.add(index);
        return marker.text;
    });
    // Drop raw/note lines and collapse consecutive blank lines outside code fences from the
    // Markmap parser input so Remarkable's legacy two-blank-lines rule cannot terminate lists
    // and swallow nested subtrees, while keeping `lines` intact and `lineMap` aligned.
    const parserLines: string[] = [];
    const lineMap: number[] = [];
    let parserFence: { char: string; len: number } | null = null;
    let prevBlank = false;
    lines.forEach((line, index) => {
        if (hiddenLines.has(index)) return;
        const nextFence = nextFenceState(line, parserFence);
        const inFence = !!parserFence || !!nextFence;
        parserFence = nextFence;
        if (!inFence && !line.trim()) {
            if (prevBlank) return;
            prevBlank = true;
        } else {
            prevBlank = false;
        }
        lineMap.push(index);
        parserLines.push(emptyItems.has(index) ? line + ' \u200b' : line);
    });
    return { styles, icons, notes, noteLines: hiddenLines, rawTexts, rawLines, rawFlags, structuralLines, lineMap, text: parserLines.join('\n'), lines, markers };
}
export function findDroppedStructuralLines(source: string, parsedRoot: any): number[] {
    const prepared = prepareMainMarkdown(source);
    if (!prepared.structuralLines.length) return [];
    const parsedLines = new Set<number>();
    const visit = (node: any) => {
        if (!node || typeof node !== 'object') return;
        if (typeof node.sourceStartLine === 'number' && node.sourceStartLine >= 0) {
            parsedLines.add(node.sourceStartLine);
        }
        if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    visit(parsedRoot);
    if (!parsedLines.size) return [];
    return prepared.structuralLines.filter(index => !parsedLines.has(index));
}
export function remapParsedLines(node: any, prepared: ReturnType<typeof prepareMainMarkdown>) {
    if (!node || !prepared.lineMap || prepared.lineMap.length === prepared.lines.length) return;
    const total = prepared.lines.length;
    const mapStart = (index: number) => (index >= 0 && index < prepared.lineMap.length ? prepared.lineMap[index] : total);
    const mapEnd = (index: number) => (index >= 0 && index < prepared.lineMap.length ? prepared.lineMap[index] : total);
    const visit = (current: any) => {
        if (Array.isArray(current?.p?.lines) && current.p.lines.length >= 2) {
            current.p.lines = [mapStart(current.p.lines[0]), mapEnd(current.p.lines[1])];
        }
        (current?.c || []).forEach(visit);
    };
    visit(node);
}
export function sourceNodeContent(node: any, prepared: ReturnType<typeof prepareMainMarkdown>) {
    const start = node.p?.lines?.[0];
    const stableId = prepared.markers.get(start) || '';
    const note = normalizeNodeNote(prepared.notes?.get(start));
    const raw = !!prepared.rawFlags?.has(start);
    if (start !== undefined && prepared.rawTexts?.has(start) && (node.t === 'heading' || node.t === 'list_item')) {
        const children = (node.c || []).filter((child: any) => ['list_item', 'heading'].includes(child.t));
        const end = Math.min(prepared.lines.length, ...children.map((child: any) => child.p?.lines?.[0] ?? prepared.lines.length));
        node.c = children;
        return { text: prepared.rawTexts.get(start)!, stableId, foldedId: '', raw: true, note, startLine: start, endLine: end };
    }
    if (start !== undefined && node.t === 'heading') {
        const header = /^(#{1,6})\s?(.*)$/.exec(prepared.lines[start]);
        if (header) {
            const children = (node.c || []).filter((child: any) => ['list_item', 'heading'].includes(child.t));
            let end = Math.min(prepared.lines.length, ...children.map((child: any) => child.p?.lines?.[0] ?? prepared.lines.length));
            let fence = '';
            for (let index = start + 1; index < end; index++) {
                if (prepared.noteLines?.has(index)) continue;
                const line = prepared.lines[index];
                const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
                if (delimiter) { if (!fence) fence = delimiter[1][0]; else if (delimiter[1][0] === fence) fence = ''; }
                const next = /^(#{1,6})(?:\s|$)/.exec(line);
                if (!fence && next && next[1].length <= header[1].length) { end = index; break; }
            }
            const fold = /(?:^| )\^([\w-]+)$/.exec(header[2]);
            const title = fold ? header[2].slice(0, fold.index) : header[2];
            const bodyLines = [];
            for (let index = start + 1; index < end; index++) {
                if (!prepared.noteLines?.has(index)) bodyLines.push(prepared.lines[index]);
            }
            const body = bodyLines.join('\n').trimEnd();
            node.c = children;
            return { text: (title + (body ? '\n' + body : '')).trim(), stableId, foldedId: fold?.[1] || '', raw, note, startLine:start, endLine:end };
        }
    }
    if (node.t !== 'list_item' || start === undefined) return { text: node.v, stableId, foldedId: '', raw, note };
    const first = prepared.lines[start];
    const match = /^(\s*)(?:[-*+]|\d+\.)\s?(.*)$/.exec(first);
    if (!match) return { text: node.v, stableId, foldedId: '', raw, note };
    const children = (node.c || []).filter((child: any) => ['list_item', 'heading'].includes(child.t));
    // Markmap can shorten a list item's source range to its first paragraph.
    // Read indented continuation blocks until the next structural sibling/child.
    let end = Math.min(prepared.lines.length, ...children.map((child: any) => child.p?.lines?.[0] ?? prepared.lines.length));
    const continuation = match[1] + '  ';
    let fence = '';
    for (let index = start + 1; index < end; index++) {
        if (prepared.noteLines?.has(index)) continue;
        const line = prepared.lines[index];
        if (!fence && line.trim() && !line.startsWith(continuation) && index >= node.p.lines[1]) { end = index; break; }
        const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
        if (delimiter) { if (!fence) fence = delimiter[1][0]; else if (delimiter[1][0] === fence) fence = ''; }
    }
    const fold = /(?:^| )\^([\w-]+)$/.exec(match[2]);
    const parts = [fold ? match[2].slice(0, fold.index) : match[2]];
    const indent = match[1] + '  ';
    for (let index = start + 1; index < end; index++) {
        if (prepared.noteLines?.has(index)) continue;
        const line = prepared.lines[index];
        parts.push(line.startsWith(indent) ? line.slice(indent.length) : line.trim() ? line : '');
    }
    node.c = children;
    return { text: parts.join('\n').trim(), stableId, foldedId: fold?.[1] || '', raw, note, startLine:start, endLine:end };
}
