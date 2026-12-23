export interface NodeIconEntry {
  id: string;
  color?: string;
}

export interface VectorIconDef {
  id: string;
  category: IconCategoryId;
  label: string;
  defaultColor: string;
  svg: (color: string) => string;
}

export type IconCategoryId = 'mood' | 'priority' | 'number' | 'arrow' | 'flag' | 'progress' | 'other';

export interface IconCategoryDef {
  id: IconCategoryId;
  titleKey: string;
  exclusive?: boolean;
}

export const ICON_COLOR_SWATCHES: readonly string[] = [
  '#df3b33', '#ef8321', '#f5c518', '#46b46b', '#0ea5e9',
  '#2563eb', '#9333ea', '#db2777', '#475569'
];

export const ICON_CATEGORIES: readonly IconCategoryDef[] = [
  { id: 'mood', titleKey: 'Icon cat mood' },
  { id: 'priority', titleKey: 'Icon cat priority', exclusive: true },
  { id: 'number', titleKey: 'Icon cat number', exclusive: true },
  { id: 'arrow', titleKey: 'Icon cat arrow' },
  { id: 'flag', titleKey: 'Icon cat flag' },
  { id: 'progress', titleKey: 'Icon cat progress', exclusive: true },
  { id: 'other', titleKey: 'Icon cat other' },
];

const circleBadge = (text: string, fontSize = 10) => (color: string) =>
  `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="${color}"/><text x="10" y="10.4" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="${fontSize}" font-weight="700" font-family="system-ui,-apple-system,sans-serif">${text}</text></svg>`;

const pieSvg = (fraction: number) => (color: string) => {
  if (fraction <= 0) {
    return `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="${color}" stroke-width="1.8"/><path d="M10 10L10 2" stroke="${color}" stroke-width="1.4"/><path d="M10 10L14.5 16.5" stroke="${color}" stroke-width="1.4" opacity="0.5"/></svg>`;
  }
  const angle = fraction * Math.PI * 2 - Math.PI / 2;
  const x = (10 + 8 * Math.cos(angle)).toFixed(2);
  const y = (10 + 8 * Math.sin(angle)).toFixed(2);
  const large = fraction > 0.5 ? 1 : 0;
  return `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="${color}" stroke-width="1.8"/><path d="M10 10 L10 2 A8 8 0 ${large} 1 ${x} ${y} Z" fill="${color}"/></svg>`;
};

const iconSvg = (inner: string) => (color: string) =>
  `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">${inner.replace(/COLOR/g, color)}</svg>`;

export const VECTOR_ICONS: readonly VectorIconDef[] = [
  // Mood
  { id: 'mood-happy', category: 'mood', label: 'Happy', defaultColor: '#ef8321', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><circle cx="7.2" cy="8.2" r="1.2" fill="#fff"/><circle cx="12.8" cy="8.2" r="1.2" fill="#fff"/><path d="M6.8 12.2c.9 1.6 2 2.3 3.2 2.3s2.3-.7 3.2-2.3" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>') },
  { id: 'mood-sad', category: 'mood', label: 'Sad', defaultColor: '#ef8321', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><circle cx="7.2" cy="8.2" r="1.2" fill="#fff"/><circle cx="12.8" cy="8.2" r="1.2" fill="#fff"/><path d="M6.8 14c.9-1.5 2-2.1 3.2-2.1s2.3.6 3.2 2.1" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>') },
  { id: 'mood-cry', category: 'mood', label: 'Cry', defaultColor: '#ef8321', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M5.8 8h2.6M11.6 8h2.6M7.1 8v3.2M12.9 8v3.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/><path d="M8.5 14h3" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>') },
  { id: 'mood-love', category: 'mood', label: 'Love', defaultColor: '#ef8321', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M5.6 7.8c0-1 1.4-1.3 1.8-.3.4-1 1.8-.7 1.8.3 0 1-1.8 2.1-1.8 2.1S5.6 8.8 5.6 7.8Zm5.2 0c0-1 1.4-1.3 1.8-.3.4-1 1.8-.7 1.8.3 0 1-1.8 2.1-1.8 2.1s-1.8-1.1-1.8-2.1Z" fill="#fff"/><path d="M6.8 12.6c.9 1.4 2 2 3.2 2s2.3-.6 3.2-2" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>') },
  { id: 'mood-kiss', category: 'mood', label: 'Kiss', defaultColor: '#ef8321', svg: iconSvg('<circle cx="9.5" cy="10" r="8.2" fill="COLOR"/><circle cx="6.8" cy="8.2" r="1.1" fill="#fff"/><path d="M10.8 8.3c.6-.7 1.6-.7 2.2 0" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/><path d="M9 12.2c.8.3.8 1 0 1.3.8.3.8 1 0 1.3" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M14.2 13.4c0-1.1 1.4-1.5 1.9-.4.5-1.1 1.9-.7 1.9.4 0 1.2-1.9 2.4-1.9 2.4s-1.9-1.2-1.9-2.4Z" fill="#fff" stroke="COLOR" stroke-width="0.6"/>') },

  // Priority (exclusive)
  { id: 'p0', category: 'priority', label: 'P0', defaultColor: '#df3b33', svg: circleBadge('P0', 9.5) },
  { id: 'p1', category: 'priority', label: 'P1', defaultColor: '#ef8321', svg: circleBadge('P1', 9.5) },
  { id: 'p2', category: 'priority', label: 'P2', defaultColor: '#f5c518', svg: circleBadge('P2', 9.5) },
  { id: 'p3', category: 'priority', label: 'P3', defaultColor: '#46b46b', svg: circleBadge('P3', 9.5) },
  { id: 'p4', category: 'priority', label: 'P4', defaultColor: '#0ea5e9', svg: circleBadge('P4', 9.5) },
  { id: 'pri-urgent', category: 'priority', label: '急', defaultColor: '#df3b33', svg: circleBadge('急', 10) },
  { id: 'pri-high', category: 'priority', label: '高', defaultColor: '#ef8321', svg: circleBadge('高', 10) },
  { id: 'pri-mid', category: 'priority', label: '中', defaultColor: '#46b46b', svg: circleBadge('中', 10) },
  { id: 'pri-low', category: 'priority', label: '低', defaultColor: '#475569', svg: circleBadge('低', 10) },

  // Numbers (exclusive)
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map(n => ({
    id: `num-${n}`,
    category: 'number' as const,
    label: n,
    defaultColor: '#2563eb',
    svg: circleBadge(n, 10.5),
  })),

  // Arrows
  { id: 'arrow-left', category: 'arrow', label: 'Left', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M17 7.5H9.5V4.2L3 10l6.5 5.8v-3.3H17Z" fill="COLOR"/>') },
  { id: 'arrow-right', category: 'arrow', label: 'Right', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M3 7.5h7.5V4.2L17 10l-6.5 5.8v-3.3H3Z" fill="COLOR"/>') },
  { id: 'arrow-up', category: 'arrow', label: 'Up', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M7.5 17V9.5H4.2L10 3l5.8 6.5h-3.3V17Z" fill="COLOR"/>') },
  { id: 'arrow-down', category: 'arrow', label: 'Down', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M7.5 3v7.5H4.2L10 17l5.8-6.5h-3.3V3Z" fill="COLOR"/>') },
  { id: 'arrow-both', category: 'arrow', label: 'Left-Right', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M7.5 5.2L2.2 10l5.3 4.8v-2.6h5v2.6L17.8 10l-5.3-4.8v2.6h-5Z" fill="COLOR"/>') },

  // Flags
  { id: 'flag-wave', category: 'flag', label: 'Wave flag', defaultColor: '#df3b33', svg: iconSvg('<path d="M4.5 3v14.5" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/><path d="M5 3.6c2.5-1.2 4.8 1.2 7.5 0 1.4-.6 2.5-.4 3.3.1v7.2c-1-.6-2.1-.7-3.3-.1-2.7 1.2-5-1.2-7.5 0Z" fill="COLOR"/>') },
  { id: 'flag-rect', category: 'flag', label: 'Rect flag', defaultColor: '#df3b33', svg: iconSvg('<path d="M4.5 3v14.5" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/><rect x="5" y="3.5" width="11" height="7.8" rx="1" fill="COLOR"/>') },
  { id: 'flag-pennant', category: 'flag', label: 'Pennant flag', defaultColor: '#df3b33', svg: iconSvg('<path d="M4.5 3v14.5" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/><path d="M5 3.5L16.5 7.5L5 11.5Z" fill="COLOR"/>') },

  // Progress (exclusive)
  { id: 'prog-0', category: 'progress', label: '0%', defaultColor: '#46b46b', svg: pieSvg(0) },
  { id: 'prog-12', category: 'progress', label: '12%', defaultColor: '#46b46b', svg: pieSvg(0.125) },
  { id: 'prog-25', category: 'progress', label: '25%', defaultColor: '#46b46b', svg: pieSvg(0.25) },
  { id: 'prog-50', category: 'progress', label: '50%', defaultColor: '#46b46b', svg: pieSvg(0.5) },
  { id: 'prog-62', category: 'progress', label: '62%', defaultColor: '#46b46b', svg: pieSvg(0.625) },
  { id: 'prog-75', category: 'progress', label: '75%', defaultColor: '#46b46b', svg: pieSvg(0.75) },
  { id: 'prog-87', category: 'progress', label: '87%', defaultColor: '#46b46b', svg: pieSvg(0.875) },
  { id: 'prog-100', category: 'progress', label: '100%', defaultColor: '#46b46b', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M6.2 10.2l2.6 2.6 5.2-5.4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>') },

  // Others
  { id: 'oth-check', category: 'other', label: 'Done', defaultColor: '#46b46b', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M6.2 10.2l2.6 2.6 5.2-5.4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>') },
  { id: 'oth-cross', category: 'other', label: 'Cancel', defaultColor: '#df3b33', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M7 7l6 6M13 7l-6 6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>') },
  { id: 'oth-calendar', category: 'other', label: 'Calendar', defaultColor: '#2563eb', svg: iconSvg('<rect x="3" y="4.5" width="14" height="12.5" rx="2" fill="COLOR"/><path d="M6.5 2.8v2.6M13.5 2.8v2.6" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/><text x="10" y="12.8" text-anchor="middle" fill="#fff" font-size="7.5" font-weight="700" font-family="system-ui,sans-serif">31</text>') },
  { id: 'oth-alarm', category: 'other', label: 'Alarm', defaultColor: '#2563eb', svg: iconSvg('<circle cx="10" cy="11" r="7" fill="COLOR"/><path d="M4.5 5.2L6.8 3.2M15.5 5.2l-2.3-2" stroke="COLOR" stroke-width="1.7" stroke-linecap="round"/><path d="M10 7.5v3.8l2.6 1.5" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>') },
  { id: 'oth-warn', category: 'other', label: 'Warning', defaultColor: '#f5c518', svg: iconSvg('<path d="M10 2.6L18 16.8H2Z" fill="COLOR" stroke="COLOR" stroke-width="1" stroke-linejoin="round"/><path d="M10 7.5v4.2" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="14.2" r="1.1" fill="#fff"/>') },
  { id: 'oth-info', category: 'other', label: 'Info', defaultColor: '#0ea5e9', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><circle cx="10" cy="6.4" r="1.15" fill="#fff"/><path d="M10 9v5.2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>') },
  { id: 'oth-question', category: 'other', label: 'Question', defaultColor: '#ef8321', svg: iconSvg('<circle cx="10" cy="10" r="8.5" fill="COLOR"/><path d="M7.8 7.8a2.2 2.2 0 1 1 3.4 1.8c-.7.5-1.2.9-1.2 1.8" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="14.3" r="1.1" fill="#fff"/>') },
  { id: 'oth-star', category: 'other', label: 'Star', defaultColor: '#ef8321', svg: iconSvg('<path d="M10 2.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L10 14.5l-4.8 2.6.9-5.4-3.9-3.8 5.4-.8Z" fill="COLOR"/>') },
  { id: 'oth-bulb', category: 'other', label: 'Idea', defaultColor: '#f5c518', svg: iconSvg('<path d="M10 2.5a5.5 5.5 0 0 0-3.2 10c.5.5.8 1.2.8 2h4.8c0-.8.3-1.5.8-2a5.5 5.5 0 0 0-3.2-10Z" fill="COLOR"/><rect x="7.8" y="15.4" width="4.4" height="2" rx="1" fill="#64748b"/>') },
  { id: 'oth-pie', category: 'other', label: 'Chart', defaultColor: '#46b46b', svg: iconSvg('<circle cx="10" cy="10" r="8" fill="COLOR"/><path d="M10 2v8h8M10 10l5.6 5.6" stroke="#fff" stroke-width="1.4"/>') },
  { id: 'oth-users', category: 'other', label: 'Team', defaultColor: '#2563eb', svg: iconSvg('<circle cx="10" cy="6.8" r="2.6" fill="COLOR"/><circle cx="5.2" cy="8.2" r="2" fill="COLOR" opacity="0.8"/><circle cx="14.8" cy="8.2" r="2" fill="COLOR" opacity="0.8"/><path d="M5.5 16c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2Z" fill="COLOR"/><path d="M2 16c0-1.9 1.4-3.2 3.2-3.2h.6M18 16c0-1.9-1.4-3.2-3.2-3.2h-.6" fill="COLOR" opacity="0.8"/>') },
  { id: 'oth-lock', category: 'other', label: 'Lock', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M6.8 8.5V6.6a3.2 3.2 0 1 1 6.4 0v1.9" fill="none" stroke="COLOR" stroke-width="2"/><rect x="4.5" y="8.2" width="11" height="8.8" rx="1.8" fill="COLOR"/>') },
  { id: 'oth-unlock', category: 'other', label: 'Unlock', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M6.8 8.5V6.6a3.2 3.2 0 0 1 6-1.4" fill="none" stroke="COLOR" stroke-width="2" stroke-linecap="round"/><rect x="4.5" y="8.2" width="11" height="8.8" rx="1.8" fill="COLOR"/>') },
  { id: 'oth-plus', category: 'other', label: 'Add', defaultColor: '#2563eb', svg: iconSvg('<path d="M10 3.5v13M3.5 10h13" stroke="COLOR" stroke-width="2.4" stroke-linecap="round"/>') },
  { id: 'oth-clip', category: 'other', label: 'Attachment', defaultColor: '#2563eb', svg: iconSvg('<path d="M14.5 6.8l-6.2 6.2a2.2 2.2 0 0 1-3.1-3.1l6.8-6.8a3.5 3.5 0 0 1 5 5l-6.9 6.9a4.8 4.8 0 0 1-6.8-6.8l6.2-6.2" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linecap="round"/>') },
  { id: 'oth-hex', category: 'other', label: 'Module', defaultColor: '#0ea5e9', svg: iconSvg('<path d="M10 2.3l6.8 3.9v7.6L10 17.7l-6.8-3.9V6.2Z" fill="COLOR"/><circle cx="10" cy="10" r="2.6" fill="#fff"/>') },
  { id: 'oth-user', category: 'other', label: 'Owner', defaultColor: '#2563eb', svg: iconSvg('<circle cx="10" cy="6.6" r="3.4" fill="COLOR"/><path d="M3.8 17c0-3.2 2.7-5.4 6.2-5.4s6.2 2.2 6.2 5.4Z" fill="COLOR"/>') },
  { id: 'oth-phone', category: 'other', label: 'Mobile', defaultColor: '#46b46b', svg: iconSvg('<rect x="5.5" y="2.5" width="9" height="15" rx="1.8" fill="none" stroke="COLOR" stroke-width="1.8"/><circle cx="10" cy="14.6" r="1" fill="COLOR"/>') },
];

export const EMOJI_GROUPS: readonly { titleKey: string; items: readonly string[] }[] = [
  { titleKey: 'Emoji common', items: ['😀', '😄', '😊', '😍', '🤔', '😅', '😢', '😡', '🥳', '🤯', '👍', '👎', '👏', '🙏', '💪', '🎉', '🔥', '✨'] },
  { titleKey: 'Emoji work', items: ['✅', '❌', '⚠️', '❗', '❓', '💡', '📌', '📍', '🚀', '🎯', '⭐', '🏆', '📝', '📚', '🗂️', '📅', '⏰', '🔔'] },
  { titleKey: 'Emoji tech', items: ['💻', '🖥️', '📱', '⚙️', '🔧', '🛠️', '🔍', '🔒', '🔑', '🔗', '📊', '📈', '📉', '🧪', '🐛', '🧩', '🌐', '☁️'] },
  { titleKey: 'Emoji symbols', items: ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '➡️', '⬅️', '⬆️', '⬇️', '🔄', '➕', '➖', '💬', '🏁', '🚩'] },
];

const ICON_BY_ID = new Map<string, VectorIconDef>(VECTOR_ICONS.map(i => [i.id, i]));
const CATEGORY_BY_ID = new Map<IconCategoryId, IconCategoryDef>(ICON_CATEGORIES.map(c => [c.id, c]));

export function getVectorIcon(id: string): VectorIconDef | undefined {
  return ICON_BY_ID.get(id);
}

export function normalizeNodeIcons(value: unknown): NodeIconEntry[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const seen = new Set<string>();
  const result: NodeIconEntry[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      if (ICON_BY_ID.has(item) && !seen.has(item)) { seen.add(item); result.push({ id: item }); }
    } else if (item && typeof item === 'object' && typeof (item as any).id === 'string') {
      const id = (item as any).id;
      const color = typeof (item as any).color === 'string' && /^#[0-9a-f]{6}$/i.test((item as any).color) ? (item as any).color : undefined;
      if (ICON_BY_ID.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(color ? { id, color } : { id });
      }
    }
    if (result.length >= 20) break;
  }
  return result.length ? result : undefined;
}

export function toggleNodeIcon(current: readonly NodeIconEntry[] | undefined, id: string, color?: string): NodeIconEntry[] {
  const def = ICON_BY_ID.get(id);
  if (!def) return current ? current.slice() : [];
  const cleanColor = color && /^#[0-9a-f]{6}$/i.test(color) && color.toLowerCase() !== def.defaultColor.toLowerCase() ? color : undefined;
  const list = (current || []).map(item => ({ ...item }));
  const existingIdx = list.findIndex(item => item.id === id);
  if (existingIdx >= 0) {
    if ((list[existingIdx].color || undefined) === cleanColor) {
      list.splice(existingIdx, 1);
    } else {
      list[existingIdx] = cleanColor ? { id, color: cleanColor } : { id };
    }
    return list;
  }
  const cat = CATEGORY_BY_ID.get(def.category);
  const filtered = cat?.exclusive
    ? list.filter(item => ICON_BY_ID.get(item.id)?.category !== def.category)
    : list;
  filtered.push(cleanColor ? { id, color: cleanColor } : { id });
  return filtered;
}

export function iconsMarker(icons?: readonly NodeIconEntry[]): string {
  const clean = normalizeNodeIcons(icons);
  if (!clean?.length) return '';
  const compact = clean.map(item => item.color ? item : item.id);
  return ` <!-- mm:icons ${JSON.stringify(compact)} -->`;
}

export function readIconsMarker(text: string): { text: string; icons?: NodeIconEntry[] } {
  const match = /[ \t]*<!-- mm:icons (\[[^\n]*?\]) -->(?=[ \t]*(?:<!-- mm:(?:style|node|summary|item) [^\n]*? -->[ \t]*)*$)/.exec(text);
  if (!match) return { text };
  try {
    const parsed = JSON.parse(match[1]);
    const icons = normalizeNodeIcons(parsed);
    if (!icons) return { text };
    return { text: text.slice(0, match.index) + text.slice(match.index + match[0].length), icons };
  } catch (_) {
    return { text };
  }
}

export function renderIconSvg(entry: NodeIconEntry): string {
  const def = ICON_BY_ID.get(entry.id);
  if (!def) return '';
  return def.svg(entry.color || def.defaultColor);
}
