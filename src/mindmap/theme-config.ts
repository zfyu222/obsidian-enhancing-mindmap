export type ThemePresetId =
  | 'morandi'
  | 'sage-mist'
  | 'sakura-blush'
  | 'ocean-breeze'
  | 'business-blue'
  | 'fresh-green'
  | 'warm-amber'
  | 'violet-dusk'
  | 'minimal-mono'
  | 'rose-gold'
  | 'obsidian-gold'
  | 'dark-neon'
  | 'default';

export const DEFAULT_THEME_ID: ThemePresetId = 'morandi';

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
  isDark?: boolean;
}

export const THEME_PRESETS: readonly ThemePresetDef[] = [
  {
    id: 'morandi',
    labelKey: 'Theme morandi',
    palette: ['#7f93ad', '#b38b97', '#8ea88b', '#bfa58a', '#958aad', '#79a1a1'],
    monoColor: '#7c8b99',
    previewBg: '#f9f7f4',
    previewRoot: '#647991',
  },
  {
    id: 'sage-mist',
    labelKey: 'Theme sage mist',
    palette: ['#5fa38b', '#7fb59d', '#6b9ea8', '#98b47c', '#66998a', '#8ab8a8'],
    monoColor: '#5fa38b',
    previewBg: '#eef8f3',
    previewRoot: '#3b8269',
  },
  {
    id: 'sakura-blush',
    labelKey: 'Theme sakura blush',
    palette: ['#e07a9a', '#c98bb9', '#e5988b', '#d17b88', '#b088c2', '#e8a2b2'],
    monoColor: '#d97393',
    previewBg: '#fdf2f6',
    previewRoot: '#d65d86',
  },
  {
    id: 'ocean-breeze',
    labelKey: 'Theme ocean breeze',
    palette: ['#3898c8', '#4ab3b0', '#5b8fd9', '#2ea3b8', '#6a96c9', '#49a89d'],
    monoColor: '#3898c8',
    previewBg: '#eef8fc',
    previewRoot: '#1f7fb0',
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
    id: 'warm-amber',
    labelKey: 'Theme warm amber',
    palette: ['#ea580c', '#f59e0b', '#e11d48', '#d97706', '#fb7185', '#ca8a04'],
    monoColor: '#ea580c',
    previewBg: '#fffaf5',
    previewRoot: '#ea580c',
  },
  {
    id: 'violet-dusk',
    labelKey: 'Theme violet dusk',
    palette: ['#7c5cff', '#9b6bff', '#5b7cfa', '#c06cd6', '#6d63e6', '#a875e8'],
    monoColor: '#7c5cff',
    previewBg: '#f6f3ff',
    previewRoot: '#6941e2',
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
    id: 'rose-gold',
    labelKey: 'Theme rose gold',
    palette: ['#d4a373', '#c98a7c', '#b89468', '#d9a88f', '#a88464', '#cfa089'],
    monoColor: '#d4a373',
    previewBg: '#1c1512',
    previewRoot: '#b9835b',
    isDark: true,
  },
  {
    id: 'obsidian-gold',
    labelKey: 'Theme obsidian gold',
    palette: ['#c8a46b', '#8ea3b8', '#a69882', '#d4b47c', '#7f93a8', '#b59d78'],
    monoColor: '#c8a46b',
    previewBg: '#1e2024',
    previewRoot: '#a88652',
    isDark: true,
  },
  {
    id: 'dark-neon',
    labelKey: 'Theme dark neon',
    palette: ['#38bdf8', '#a78bfa', '#34d399', '#fb7185', '#fbbf24', '#22d3ee'],
    monoColor: '#38bdf8',
    previewBg: '#0f172a',
    previewRoot: '#38bdf8',
    isDark: true,
  },
  {
    id: 'default',
    labelKey: 'Theme default',
    palette: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'],
    monoColor: '#64748b',
    previewBg: '#ffffff',
    previewRoot: '#3b82f6',
  },
];

const THEME_BY_ID = new Map<ThemePresetId, ThemePresetDef>(THEME_PRESETS.map(p => [p.id, p]));
const THEME_PREFIX = '<!-- mm:theme ';

export function getThemePreset(id?: ThemePresetId): ThemePresetDef {
  return (id && THEME_BY_ID.get(id)) || THEME_BY_ID.get(DEFAULT_THEME_ID) || THEME_PRESETS[0];
}

export function normalizePageTheme(value: unknown): PageThemeConfig | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const result: PageThemeConfig = {};
  if (typeof raw.preset === 'string' && THEME_BY_ID.has(raw.preset as ThemePresetId) && raw.preset !== DEFAULT_THEME_ID) {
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
