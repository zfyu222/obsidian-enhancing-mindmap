export type LayoutDirection = 'mindmap' | 'right' | 'left' | 'clockwise' | 'down' | 'timeline' | 'fishbone';

export const LAYOUT_DIRECTIONS: readonly LayoutDirection[] = ['mindmap', 'right', 'left', 'clockwise', 'down', 'timeline', 'fishbone'];

export interface ExtractedPageLayout {
  main: string;
  direct?: LayoutDirection;
  preserved: string;
  raw: string;
}

const LAYOUT_PREFIX = '<!-- mm:layout ';

/** Parse a known layout direction; `'mind map'` is accepted as a legacy alias of `'mindmap'`. */
export function parseLayoutDirection(value: unknown): LayoutDirection | undefined {
  if (value === 'mindmap' || value === 'mind map') return 'mindmap';
  if (value === 'right' || value === 'left' || value === 'clockwise' || value === 'down' || value === 'timeline' || value === 'fishbone') return value;
  return undefined;
}

export function normalizeLayoutDirection(value: unknown, fallback: LayoutDirection = 'mindmap'): LayoutDirection {
  return parseLayoutDirection(value) || fallback;
}

export function layoutDirectionLabelKey(direct: LayoutDirection): 'Centered' | 'Right' | 'Left' | 'Clockwise' | 'Org chart' | 'Timeline' | 'Fishbone' {
  switch (direct) {
    case 'right': return 'Right';
    case 'left': return 'Left';
    case 'clockwise': return 'Clockwise';
    case 'down': return 'Org chart';
    case 'timeline': return 'Timeline';
    case 'fishbone': return 'Fishbone';
    default: return 'Centered';
  }
}

/** Extract standalone per-page layout metadata outside fenced code blocks. */
export function extractPageLayout(markdown: string): ExtractedPageLayout {
  const raw: string[] = [];
  const main: string[] = [];
  let fence = '';
  for (const line of markdown.split('\n')) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1][0];
      else if (delimiter[1][0] === fence) fence = '';
    }
    if (!fence && !delimiter && line.startsWith(LAYOUT_PREFIX)) raw.push(line);
    else main.push(line);
  }
  if (!raw.length) return { main: markdown, direct: undefined, preserved: '', raw: '' };
  const original = raw.join('\n');
  try {
    if (raw.length !== 1 || !raw[0].endsWith(' -->')) throw Error('Malformed layout');
    const meta = JSON.parse(raw[0].slice(LAYOUT_PREFIX.length, -4));
    if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.version !== 1 ||
        Object.keys(meta).some(key => key !== 'version' && key !== 'direct')) {
      throw Error('Unknown layout');
    }
    const direct = parseLayoutDirection(meta.direct);
    if (!direct) throw Error('Invalid layout direct');
    return { main: main.join('\n').replace(/\n+$/, ''), direct, preserved: '', raw: original };
  } catch (_) {
    return { main: main.join('\n').replace(/\n+$/, ''), direct: undefined, preserved: original, raw: original };
  }
}

export function layoutMarkdown(direct?: LayoutDirection): string {
  return direct ? `${LAYOUT_PREFIX}${JSON.stringify({ version: 1, direct })} -->` : '';
}
