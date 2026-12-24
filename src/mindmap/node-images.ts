export const IMAGE_MIN_WIDTH = 40;
export const IMAGE_MAX_WIDTH = 1600;
export const IMAGE_DEFAULT_MAX_WIDTH = 320;

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif']);
const SIZE_SEGMENT_RE = /^\s*(\d+)(?:x\d+)?\s*$/i;

export interface MarkdownImageMatch {
  index: number;
  start: number;
  end: number;
  raw: string;
  kind: 'wiki' | 'md';
  target: string;
  alt: string;
  width?: number;
}

export interface SplitNodeEditResult {
  mode: 'split' | 'raw';
  images: MarkdownImageMatch[];
  position: 'above' | 'below';
  bodyText: string;
}

export function clampImageWidth(width: number): number {
  if (!Number.isFinite(width)) return IMAGE_DEFAULT_MAX_WIDTH;
  return Math.round(Math.max(IMAGE_MIN_WIDTH, Math.min(IMAGE_MAX_WIDTH, width)));
}

/** Parse Obsidian-style image width suffix such as `240`, `240x160`, or `caption|240`. */
export function parseImageWidth(meta?: string | null): number | undefined {
  if (!meta) return undefined;
  const parts = String(meta).split('|');
  const last = parts[parts.length - 1];
  const m = SIZE_SEGMENT_RE.exec(last);
  if (!m) return undefined;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return clampImageWidth(n);
}

export function isImageTarget(target: string): boolean {
  const clean = String(target || '').split('#')[0].split('?')[0].trim();
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return false;
  return IMAGE_EXTENSIONS.has(clean.slice(dot + 1).toLowerCase());
}

/** Find all Markdown / Obsidian wiki image embeds outside fenced code blocks. */
export function findMarkdownImages(text: string): MarkdownImageMatch[] {
  const source = String(text || '');
  const matches: MarkdownImageMatch[] = [];
  const lines = source.split('\n');
  let offset = 0;
  let fence = '';

  const tokenRe = /!\[\[([^\]\r\n]+)\]\]|!\[([^\]\r\n]*)\]\(([^)\r\n]+)\)/g;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (fenceMatch[1][0] === fence) fence = '';
    } else if (!fence) {
      tokenRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = tokenRe.exec(line)) !== null) {
        if (m[1] !== undefined) {
          const parts = m[1].split('|');
          const target = parts[0].trim();
          if (!isImageTarget(target)) continue;
          let width: number | undefined;
          const rest = parts.slice(1);
          if (rest.length && SIZE_SEGMENT_RE.test(rest[rest.length - 1])) {
            width = parseImageWidth(rest.pop());
          }
          matches.push({
            index: matches.length,
            start: offset + m.index,
            end: offset + m.index + m[0].length,
            raw: m[0],
            kind: 'wiki',
            target,
            alt: rest.join('|').trim(),
            width
          });
        } else {
          const altRaw = m[2] || '';
          const target = (m[3] || '').trim();
          const parts = altRaw.split('|');
          let width: number | undefined;
          if (parts.length && SIZE_SEGMENT_RE.test(parts[parts.length - 1])) {
            width = parseImageWidth(parts.pop());
          }
          matches.push({
            index: matches.length,
            start: offset + m.index,
            end: offset + m.index + m[0].length,
            raw: m[0],
            kind: 'md',
            target,
            alt: parts.join('|').trim(),
            width
          });
        }
      }
    }
    offset += line.length + 1;
  }

  return matches;
}

export function formatImageWithWidth(match: MarkdownImageMatch, width?: number): string {
  const w = width === undefined ? undefined : clampImageWidth(width);
  if (match.kind === 'wiki') {
    const parts = [match.target];
    if (match.alt) parts.push(match.alt);
    if (w !== undefined) parts.push(String(w));
    return `![[${parts.join('|')}]]`;
  }
  const altPart = w !== undefined ? (match.alt ? `${match.alt}|${w}` : `|${w}`) : match.alt;
  return `![${altPart}](${match.target})`;
}

/** Update (or clear when `width` is undefined) the width of the N-th image in node Markdown. */
export function setMarkdownImageWidth(text: string, imageIndex: number, width?: number): string {
  const matches = findMarkdownImages(text);
  const target = matches[imageIndex];
  if (!target) return text;
  const replacement = formatImageWithWidth(target, width);
  return text.slice(0, target.start) + replacement + text.slice(target.end);
}

/**
 * Split a node's Markdown into visual image embeds + editable text when images are cleanly
 * grouped at the top or bottom; falls back to `raw` mode for interleaved layouts.
 */
export function splitNodeTextForEdit(text: string): SplitNodeEditResult {
  const source = String(text || '');
  const images = findMarkdownImages(source);
  if (!images.length) {
    return { mode: 'split', images: [], position: 'above', bodyText: source };
  }

  const lines = source.split('\n');
  let fence = '';
  const lineKinds: Array<'blank' | 'image' | 'text'> = [];
  const lineImages: MarkdownImageMatch[] = [];

  for (const line of lines) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (fenceMatch[1][0] === fence) fence = '';
      lineKinds.push('text');
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      lineKinds.push('blank');
      continue;
    }
    if (!fence) {
      const found = findMarkdownImages(trimmed);
      if (found.length === 1 && found[0].start === 0 && found[0].end === trimmed.length) {
        lineKinds.push('image');
        lineImages.push(found[0]);
        continue;
      }
    }
    lineKinds.push('text');
  }

  if (lineImages.length !== images.length) {
    return { mode: 'raw', images, position: 'below', bodyText: source };
  }

  const firstImg = lineKinds.indexOf('image');
  const lastImg = lineKinds.lastIndexOf('image');
  const firstText = lineKinds.indexOf('text');
  const lastText = lineKinds.lastIndexOf('text');

  // Text-free (only images) -> keep images above so user can type caption right below
  if (firstText === -1) {
    return { mode: 'split', images, position: 'above', bodyText: '' };
  }
  // All images strictly before all text
  if (lastImg < firstText) {
    const body = lines.slice(firstText, lastText + 1).join('\n');
    return { mode: 'split', images, position: 'above', bodyText: body };
  }
  // All images strictly after all text
  if (firstImg > lastText) {
    const body = lines.slice(firstText, lastText + 1).join('\n');
    return { mode: 'split', images, position: 'below', bodyText: body };
  }

  return { mode: 'raw', images, position: 'below', bodyText: source };
}

export function combineEditedNodeText(
  imageEmbeds: string[],
  bodyText: string,
  position: 'above' | 'below'
): string {
  const imgs = imageEmbeds.map(s => s.trim()).filter(Boolean);
  const body = String(bodyText || '').replace(/\r\n?/g, '\n').trim();
  if (!imgs.length) return body;
  if (!body) return imgs.join('\n');
  return position === 'below' ? `${body}\n${imgs.join('\n')}` : `${imgs.join('\n')}\n${body}`;
}

/** Collect pasted image files from both `clipboardData.files` and `clipboardData.items`. */
export function extractClipboardImages(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const result: File[] = [];
  if (data.files && data.files.length) {
    for (const file of Array.from(data.files)) {
      if (file && file.type && file.type.startsWith('image/')) result.push(file);
    }
  }
  if (!result.length && data.items && data.items.length) {
    for (const item of Array.from(data.items)) {
      if (item && item.kind === 'file' && item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile?.();
        if (file) result.push(file);
      }
    }
  }
  return result;
}

/**
 * Extract pure plain text for "Paste text only":
 * - Unwraps internal mindmap subtree JSON into plain node lines (stripping styles/icons/notes/tree).
 * - Preserves raw Markdown text as a single block without splitting into child nodes.
 */
export function extractPlainPasteText(
  rawText: string,
  parseSubtreeFn?: (raw: string, idFn: () => string) => Array<{ text?: string }> | null
): string {
  const source = String(rawText || '');
  if (!source.trim()) return '';
  if (typeof parseSubtreeFn === 'function') {
    let seq = 0;
    const parsed = parseSubtreeFn(source, () => `plain-${++seq}`);
    if (parsed && typeof parsed.length === 'number' && parsed.length > 0) {
      return Array.from(parsed)
        .map(item => String(item?.text || '').replace(/\r\n?/g, '\n').trim())
        .filter(Boolean)
        .join('\n');
    }
  }
  return source.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
}

/** Append plain text directly into an existing node (or set it if the node is empty). */
export function appendPlainTextToNode(existingText: string, plainText: string): string {
  const incoming = String(plainText || '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
  if (!incoming) return existingText;
  const current = String(existingText || '');
  if (!current.trim()) return incoming;
  return `${current.replace(/\n+$/, '')}\n${incoming}`;
}
