export type NodeLineStyle = "solid" | "dashed";

/** Shared preset definitions; notes store names, never a snapshot of these values. */
export interface NodeStylePreset {
    shape?: "none" | "rectangle" | "rounded" | "pill";
    borderColor?: string;
    borderStyle?: NodeLineStyle;
    borderWidth?: number;
    backgroundColor?: string;
    name: string;
    aliases?: string[];
    color?: string;
    fontSize?: number | null;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
}
export function validPresetName(value: unknown): value is string {
    return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 80 && !/[\r\n\x00-\x1f<>]/.test(value);
}
export function normalizePresets(value: unknown): NodeStylePreset[] {
    if (!Array.isArray(value)) return [];
    const used = new Set<string>();
    return value.filter(p => p && validPresetName(p.name) && !used.has(p.name) && !!used.add(p.name)).map(p => ({
        ...normalizeNodeBoxStyle(p),
        name: p.name,
        aliases: Array.isArray(p.aliases) ? p.aliases.filter((a: unknown) => validPresetName(a) && a !== p.name) : [],
        color: p.color === '' || /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : undefined,
        fontSize: p.fontSize === null || (Number.isFinite(p.fontSize) && p.fontSize >= 8 && p.fontSize <= 72) ? p.fontSize : undefined,
        bold: typeof p.bold === 'boolean' ? p.bold : undefined, italic: typeof p.italic === 'boolean' ? p.italic : undefined, underline: typeof p.underline === 'boolean' ? p.underline : undefined, strike: typeof p.strike === 'boolean' ? p.strike : undefined
    }));
}
export function findPreset<T extends Pick<NodeStylePreset, 'name' | 'aliases'>>(presets: readonly T[], name: string): T | undefined {
    return presets.find(p => p.name === name) || presets.find(p => p.aliases?.includes(name));
}
export function renamePreset(presets: readonly Pick<NodeStylePreset, 'name' | 'aliases'>[], preset: Pick<NodeStylePreset, 'name' | 'aliases'>, name: string): boolean {
    if (!validPresetName(name) || presets.some(p => p !== preset && (p.name === name || p.aliases?.includes(name)))) return false;
    if (name !== preset.name) {
        preset.aliases = Array.from(new Set([...(preset.aliases || []), preset.name])).filter(alias => alias !== name);
        preset.name = name;
    }
    return true;
}
export interface LocalNodeStyle extends Pick<NodeStylePreset, "shape" | "borderColor" | "borderStyle" | "borderWidth" | "backgroundColor"> {
    parentLineStyle?: NodeLineStyle;
    childLineStyle?: NodeLineStyle;
    width?: number | null;
    codeWrap?: boolean;
    color?: string;
    fontSize?: number | null;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
}
/** Keep box properties optional so older notes retain their appearance. */
export function normalizeNodeBoxStyle(value: any) {
    const result: Pick<NodeStylePreset, 'shape' | 'borderColor' | 'borderStyle' | 'borderWidth' | 'backgroundColor'> = {};
    if (!value || typeof value !== 'object') return result;
    if (['none','rectangle','rounded','pill'].includes(value.shape)) result.shape = value.shape;
    for (const key of ['borderColor','backgroundColor'] as const) {
        if (value[key] === '' || /^#[0-9a-f]{6}$/i.test(value[key] || '')) result[key] = value[key];
    }
    if (Number.isInteger(value.borderWidth) && value.borderWidth >= 1 && value.borderWidth <= 4) result.borderWidth = value.borderWidth;
    if (value.borderStyle === 'solid' || value.borderStyle === 'dashed') result.borderStyle = value.borderStyle;
    return result;
}
export function normalizeNodeStyle(value: any): LocalNodeStyle | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const result: LocalNodeStyle = {...normalizeNodeBoxStyle(value)};
    for (const key of ['parentLineStyle', 'childLineStyle'] as const) {
        if (value[key] === 'solid' || value[key] === 'dashed') result[key] = value[key];
    }
    if (value.width === null || (Number.isInteger(value.width) && value.width >= 80 && value.width <= 4000)) result.width = value.width;
    if (typeof value.codeWrap === 'boolean') result.codeWrap = value.codeWrap;
    if (value.color === '' || /^#[0-9a-f]{6}$/i.test(value.color || '')) result.color = value.color;
    if (value.fontSize === null || (Number.isFinite(value.fontSize) && value.fontSize >= 8 && value.fontSize <= 72)) result.fontSize = value.fontSize;
    for (const key of ['bold','italic','underline','strike'] as const) if (typeof value[key] === 'boolean') result[key] = value[key];
    return Object.keys(result).length ? result : undefined;
}
export function effectiveNodeStyle(node: any, presets: NodeStylePreset[], defaults?: LocalNodeStyle) {
    return {...normalizeNodeStyle(defaults), ...normalizeNodeStyle(findPreset(presets, node.data.stylePreset)), ...normalizeNodeStyle(node.data.nodeStyle)};
}

/** A child can override the style its parent applies to all outgoing branches. */
export function branchDashArray(parent?: LocalNodeStyle, child?: LocalNodeStyle): string | undefined {
    return (child?.parentLineStyle ?? parent?.childLineStyle) === 'dashed' ? '6 4' : undefined;
}
/** Snapshot node-wide properties only; inline text markup and preset aliases are excluded. */
export function snapshotNodeStyle(node: any, presets: NodeStylePreset[], defaults?: LocalNodeStyle) {
    const style = effectiveNodeStyle(node, presets, defaults);
    return {
        ...normalizeNodeBoxStyle(style),
        color: style.color === '' || /^#[0-9a-f]{6}$/i.test(style.color || '') ? style.color : undefined,
        fontSize: style.fontSize === null || typeof style.fontSize === 'number' ? style.fontSize : undefined,
        bold: style.bold === true, italic: style.italic === true,
        underline: style.underline === true, strike: style.strike === true
    };
}
export function styleMarker(name?: string, overrides?: LocalNodeStyle): string {
    const local = normalizeNodeStyle(overrides);
    const meta = {...(validPresetName(name) ? {name} : {}), ...(local ? {overrides: local} : {})};
    return Object.keys(meta).length ? ` <!-- mm:style ${JSON.stringify(meta)} -->` : '';
}
export function readStyleMarker(text: string): {text: string; name?: string; overrides?: LocalNodeStyle} {
    // Only trailing structural metadata; literal markers in code/paragraph bodies stay content.
    const match = /[ \t]*<!-- mm:style (\{[^\n]*?\}) -->(?=[ \t]*(?:<!-- mm:(?:node|summary|item) [^\n]*? -->[ \t]*)?$)/.exec(text);
    if (!match) return {text};
    try {
        const meta = JSON.parse(match[1]);
        if (!meta || Object.keys(meta).some(key => !['name','overrides'].includes(key)) || (!validPresetName(meta.name) && !meta.overrides) || (meta.name !== undefined && !validPresetName(meta.name))) return {text};
        const overrides = normalizeNodeStyle(meta.overrides);
        if (meta.overrides !== undefined && (!overrides || Object.keys(meta.overrides).some(key => (overrides as any)[key] !== meta.overrides[key]))) return {text};
        return {text: text.slice(0, match.index) + text.slice(match.index + match[0].length), name: meta.name, overrides};
    } catch (_) { return {text}; }
}
export function applyNodeStyle(node: any, presets: NodeStylePreset[], defaults?: LocalNodeStyle) {
    const base = findPreset(presets, node.data.stylePreset);
    const fallback = normalizeNodeStyle(defaults) || {};
    const preset = base || normalizeNodeStyle(node.data.nodeStyle) || Object.keys(fallback).length ? effectiveNodeStyle(node, presets, fallback) : undefined;
    const style = node.containEl.style;
    for (const key of ['color','font-size','weight','italic','decoration','border-color','border-style','border-width','radius','background']) style.removeProperty('--mm-preset-' + key);
    node.containEl.classList.toggle('mm-preset-node', !!preset);
    node.containEl.classList.toggle('mm-preset-color', !!preset?.color);
    node.containEl.classList.toggle('mm-preset-size', !!preset?.fontSize);
    node.containEl.classList.toggle('mm-box-shape', !!preset?.shape);
    node.containEl.classList.toggle('mm-box-border', !!preset?.shape && preset.shape !== 'none');
    node.containEl.classList.toggle('mm-box-fill', preset?.backgroundColor !== undefined);
    if (preset) {
        style.setProperty('--mm-preset-border-color', preset.borderColor || 'var(--text-normal, currentColor)');
        if (preset.borderStyle) style.setProperty('--mm-preset-border-style', preset.borderStyle);
        style.setProperty('--mm-preset-border-width', (preset.borderWidth || 1) + 'px');
        style.setProperty('--mm-preset-radius', preset.shape === 'pill' ? '999px' : preset.shape === 'rounded' ? '8px' : '0px');
        style.setProperty('--mm-preset-background', preset.backgroundColor || 'transparent');
        if (preset.color) style.setProperty('--mm-preset-color', preset.color);
        if (preset.fontSize) style.setProperty('--mm-preset-font-size', preset.fontSize + 'px');
        style.setProperty('--mm-preset-weight', preset.bold ? '700' : 'normal');
        style.setProperty('--mm-preset-italic', preset.italic ? 'italic' : 'normal');
        style.setProperty('--mm-preset-decoration', [preset.underline ? 'underline' : '', preset.strike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none');
    }
    if (node.contentEl?.style) {
        const width = preset?.width;
        node.contentEl.style.width = typeof width === 'number' ? width + 'px' : '';
        node.contentEl.style.maxWidth = typeof width === 'number' ? width + 'px' : '';
        node.containEl.classList.toggle('mm-code-nowrap', preset?.codeWrap === false);
        node.containEl.classList.toggle('mm-code-wrap', preset?.codeWrap === true);
        if (!node.containEl.querySelector('.mm-node-resize')) {
            for (const edge of ['left', 'right']) {
                const handle = node.contentEl.ownerDocument.createElement('span');
                handle.className = 'mm-node-resize mm-node-resize-' + edge;
                handle.dataset.edge = edge;
                handle.setAttribute('aria-hidden', 'true');
                handle.addEventListener('click', (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); });
                handle.addEventListener('dblclick', (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); });
                node.containEl.appendChild(handle);
            }
        }
    }
    node.boundingRect = null;
    node.refreshBox();
    node.clearCacheData?.();
}
