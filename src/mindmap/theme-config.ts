export type ThemePresetId =
  | 'default'
  | 'business-blue'
  | 'fresh-green'
  | 'morandi'
  | 'warm-amber'
  | 'minimal-mono'
  | 'dark-neon';

export type BranchLineStyle = 'curve' | 'polyline' | 'straight';

export interface PageThemeConfig {
  preset?: ThemePresetId;
  lineStyle?: BranchLineStyle;
  rainbow?: boolean;
  levelDis?: number;
  nodeDis?: number;
}

export interface ThemePresetDef {
  id: ThemePresetId;
  labelKey: string;
  palette: readonly string[];
  monoColor: string;
  previewBg: string;
  previewRoot: string;
}

export const THEME_PRESETS: readonly ThemePresetDef[] = [
  {
    id: 'default',
    labelKey: 'Theme default',
    palette: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'],
    monoColor: '#64748b',
    previewBg: 'var(--background-primary)',
    previewRoot: '#3b82f6',
  },
  {
    id: 'business-blue',
    labelKey: 'Theme business blue',
    palette: ['#2563eb', '#0284c7', '#4f46e5', '#0d9488', '#3b82f6', '#6366f1'],
    monoColor: '#2563eb',
    previewBg: '#f8fafc',
    previewRoot: '#2563eb',
  },
  {
    id: 'fresh-green',
    labelKey: 'Theme fresh green',
    palette: ['#10b981', '#14b8a6', '#22c55e', '#84cc16', '#06b6d4', '#059669'],
    monoColor: '#10b981',
    previewBg: '#f4fbf7',
    previewRoot: '#059669',
  },
  {
    id: 'morandi',
    labelKey: 'Theme morandi',
    palette: ['#8b9bb4', '#b48b9c', '#9eb48b', '#c2a68a', '#968bb4', '#7ea8a8'],
    monoColor: '#7c8b99',
    previewBg: '#faf8f5',
    previewRoot: '#6d7f96',
  },
  {
    id: 'warm-amber',
    labelKey: 'Theme warm amber',
    palette: ['#ea580c', '#f59e0b', '#e11d48', '#d97706', '#fb7185', '#ca8a04'],
    monoColor: '#ea580c',
    previewBg: '#fffaf5',
    previewRoot: '#ea580c',
  },
  {
    id: 'minimal-mono',
    labelKey: 'Theme minimal mono',
    palette: ['#334155', '#475569', '#64748b', '#1e293b', '#52525b'],
    monoColor: '#475569',
    previewBg: '#ffffff',
    previewRoot: '#0f172a',
  },
  {
    id: 'dark-neon',
    labelKey: 'Theme dark neon',
    palette: ['#38bdf8', '#a78bfa', '#34d399', '#fb7185', '#fbbf24', '#22d3ee'],
    monoColor: '#38bdf8',
    previewBg: '#0f172a',
    previewRoot: '#38bdf8',
  },
];

const THEME_BY_ID = new Map<ThemePresetId, ThemePresetDef>(THEME_PRESETS.map(p => [p.id, p]));
const THEME_PREFIX = '<!-- mm:theme ';

export function getThemePreset(id?: ThemePresetId): ThemePresetDef {
  return (id && THEME_BY_ID.get(id)) || THEME_PRESETS[0];
}

export function normalizePageTheme(value: unknown): PageThemeConfig | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const result: PageThemeConfig = {};
  if (typeof raw.preset === 'string' && THEME_BY_ID.has(raw.preset as ThemePresetId) && raw.preset !== 'default') {
    result.preset = raw.preset as ThemePresetId;
  }
  if (raw.lineStyle === 'curve' || raw.lineStyle === 'polyline' || raw.lineStyle === 'straight') {
    if (raw.lineStyle !== 'curve') result.lineStyle = raw.lineStyle;
  }
  if (typeof raw.rainbow === 'boolean' && raw.rainbow === false) {
    result.rainbow = false;
  }
  if (typeof raw.levelDis === 'number' && Number.isFinite(raw.levelDis) && raw.levelDis >= 20 && raw.levelDis <= 120) {
    const v = Math.round(raw.levelDis);
    if (v !== 40) result.levelDis = v;
  }
  if (typeof raw.nodeDis === 'number' && Number.isFinite(raw.nodeDis) && raw.nodeDis >= 4 && raw.nodeDis <= 60) {
    const v = Math.round(raw.nodeDis);
    if (v !== 10) result.nodeDis = v;
  }
  return Object.keys(result).length ? result : undefined;
}

export function themeMarkdown(config?: PageThemeConfig): string {
  const clean = normalizePageTheme(config);
  return clean ? `${THEME_PREFIX}${JSON.stringify({ version: 1, ...clean })} -->` : '';
}

export function extractPageTheme(markdown: string): { main: string; config?: PageThemeConfig; preserved: string; raw: string } {
  const rawLines: string[] = [];
  const main: string[] = [];
  let fence = '';
  for (const line of markdown.split('\n')) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
    if (delimiter) {
      if (!fence) fence = delimiter[1][0];
      else if (delimiter[1][0] === fence) fence = '';
    }
    if (!fence && !delimiter && line.startsWith(THEME_PREFIX)) rawLines.push(line);
    else main.push(line);
  }
  if (!rawLines.length) return { main: markdown, config: undefined, preserved: '', raw: '' };
  const original = rawLines.join('\n');
  try {
    if (rawLines.length !== 1 || !rawLines[0].endsWith(' -->')) throw Error('Malformed theme');
    const meta = JSON.parse(rawLines[0].slice(THEME_PREFIX.length, -4));
    if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.version !== 1) throw Error('Unknown theme');
    const allowed = new Set(['version', 'preset', 'lineStyle', 'rainbow', 'levelDis', 'nodeDis']);
    if (Object.keys(meta).some(k => !allowed.has(k))) throw Error('Unknown theme field');
    return { main: main.join('\n').replace(/\n+$/, ''), config: normalizePageTheme(meta), preserved: '', raw: original };
  } catch (_) {
    return { main: main.join('\n').replace(/\n+$/, ''), config: undefined, preserved: original, raw: original };
  }
}
