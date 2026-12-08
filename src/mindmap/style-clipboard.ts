import type { LocalNodeStyle } from '../nodeStyles';
import type { InlineTextStyle } from './text-presets';

export interface CopiedNodeStyle {
    preset?: string;
    local?: LocalNodeStyle;
}

/** Session clipboard slots are shared by the inspector and context menus. */
export const styleClipboard: {node?: CopiedNodeStyle; text?: InlineTextStyle} = {};
