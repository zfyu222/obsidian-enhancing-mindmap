import { styleMarker } from '../nodeStyles';
import { iconsMarker } from '../mindmap/node-icons';
import { formatNodeNoteLines } from '../mindmap/node-note';
import { formatRawNodeLines, needsRawWrapper } from '../mindmap/raw-node';

/**
 * Serialize one page tree. Both live nodes and plain node data use the same rules so
 * a page reloaded from data never differs from the page that was on screen.
 */
export function treeMarkdown(root: any, headLevel: number, keepRawMarkdown = false): string {
  const lines: string[] = [];
  const level = Number.isFinite(headLevel) && headLevel > 0 ? headLevel : 2;
  const walk = (node: any, depth: number) => {
    // Live nodes keep their data on `data`; page snapshots are plain node data.
    const data = node?.data || node || {};
    const children = node?.children || data.children || [];
    const text: string = (data.text ?? '').trim();
    const parts = text.split('\n');
    const id = typeof node?.getId === 'function' ? node.getId() : data.id;
    const isRaw = !!data.raw || (!!keepRawMarkdown && needsRawWrapper(text));
    const needsId = !!(data.summaryMember || data.relationMember || data.graftMember || data.boundaryMember || isRaw);
    const nodeMeta = needsId ? ` <!-- mm:node ${JSON.stringify(isRaw ? { id, raw: true } : { id })} -->` : '';
    const iconMeta = data.icons?.length && typeof iconsMarker === 'function' ? iconsMarker(data.icons) : '';
    const ending = iconMeta + ((data.stylePreset || data.nodeStyle) ? styleMarker(data.stylePreset, data.nodeStyle) : '') + nodeMeta;
    const note = data.note;
    if (depth < level) {
      if (isRaw) {
        lines.push('', '#'.repeat(depth + 1) + (ending ? ' ' + ending.trimStart() : ''));
        lines.push(...formatRawNodeLines(text, ''));
      } else {
        const block = /^(```|~~~|\|)/.test(text);
        lines.push('', '#'.repeat(depth + 1) + ' ' + (block ? '' : (parts.shift() || '')) + ending);
        if (block) lines.push('');
        lines.push(...parts);
      }
      lines.push(...formatNodeNoteLines(note, ''));
    } else {
      const indent = '\t'.repeat(depth - level);
      if (isRaw) {
        lines.push(`${indent}-${ending}`);
        lines.push(...formatRawNodeLines(text, `${indent}  `));
      } else if (/^(```|~~~|\|)/.test(text)) {
        // Metadata belongs on the structural list line, outside code fences/tables.
        lines.push(`${indent}-${ending}`);
        parts.forEach(part => lines.push(`${indent}  ${part}`));
      } else {
        lines.push(`${indent}-` + (text ? ' ' + (parts.shift() || '') : '') + ending);
        if (text) parts.forEach(part => lines.push(`${indent}  ${part}`));
      }
      lines.push(...formatNodeNoteLines(note, `${indent}  `));
    }
    children.forEach((child: any) => walk(child, depth + 1));
  };
  walk(root, 0);
  return lines.join('\n').trim();
}
