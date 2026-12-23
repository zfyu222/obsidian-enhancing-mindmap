export interface BoundaryData {
  id: string;
  members: string[];
  title?: string;
  color?: string;
  style?: 'dashed' | 'solid';
}

const PREFIX = '<!-- mm:boundaries ';
const ID_RE = /^[\w-]{1,128}$/;

export function validateBoundaries(value: unknown): BoundaryData[] {
  if (!Array.isArray(value) || value.length > 5000) throw Error('Invalid boundaries');
  const ids = new Set<string>();
  return value.map((item: any) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('Invalid boundary');
    const allowed = new Set(['id', 'members', 'title', 'color', 'style']);
    if (Object.keys(item).some(k => !allowed.has(k))) throw Error('Unknown boundary field');
    if (typeof item.id !== 'string' || !ID_RE.test(item.id) || ids.has(item.id)) throw Error('Invalid boundary id');
    if (!Array.isArray(item.members) || !item.members.length) throw Error('Invalid boundary members');
    const members = item.members.filter((m: unknown) => typeof m === 'string' && ID_RE.test(m));
    if (members.length !== item.members.length) throw Error('Invalid boundary member');
    ids.add(item.id);
    const out: BoundaryData = { id: item.id, members: Array.from(new Set(members)) };
    if (typeof item.title === 'string' && item.title.trim()) out.title = item.title.trim().slice(0, 120);
    if (typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color)) out.color = item.color;
    if (item.style === 'solid' || item.style === 'dashed') out.style = item.style;
    return out;
  });
}

export function extractBoundaries(markdown: string): { main: string; entries: BoundaryData[]; preserved: string; raw: string } {
  const raw: string[] = [];
  const main: string[] = [];
  let fence = '';
  for (const line of markdown.split('\n')) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1][0];
      else if (delimiter[1][0] === fence) fence = '';
    }
    if (!fence && !delimiter && line.startsWith(PREFIX)) raw.push(line);
    else main.push(line);
  }
  if (!raw.length) return { main: markdown, entries: [], preserved: '', raw: '' };
  const original = raw.join('\n');
  try {
    if (raw.length !== 1 || !raw[0].endsWith(' -->')) throw Error('Malformed boundaries');
    const meta = JSON.parse(raw[0].slice(PREFIX.length, -4));
    if (!meta || meta.version !== 1 || Object.keys(meta).some(k => k !== 'version' && k !== 'items')) throw Error('Unknown boundaries');
    return { main: main.join('\n').replace(/\n+$/, ''), entries: validateBoundaries(meta.items), preserved: '', raw: original };
  } catch (_) {
    return { main: main.join('\n').replace(/\n+$/, ''), entries: [], preserved: original, raw: original };
  }
}

export function boundariesMarkdown(items: BoundaryData[]): string {
  return items.length ? `${PREFIX}${JSON.stringify({ version: 1, items })} -->` : '';
}
