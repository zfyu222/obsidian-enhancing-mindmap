import { Notice } from 'obsidian';
import { t } from '../lang/helpers';
import { styleClipboard } from './style-clipboard';
import { copyInlineTextStyle, pasteInlineTextStyle } from './text-presets';
import { computeSubmenuPosition } from './unified-menu';

type EditorRange = {text: string; start: number; end: number};

const NODE_ICONS = ['⭐', '🔥', '💡', '✅', '❌', '⚠️', '❓', '📌', '🎯', '🚀', '📊', '📝', '🔗', '⏰', '🏷️', '👍'];
const CODE_LANGUAGES: Array<[string, string]> = [
    ['Plain text', ''],
    ['Markdown', 'markdown'],
    ['JavaScript', 'javascript'],
    ['TypeScript', 'typescript'],
    ['Python', 'python'],
    ['Bash', 'bash'],
    ['JSON', 'json'],
    ['SQL', 'sql']
];

export function formatSelection(text: string, start: number, end: number, style: string) {
    if (start < 0 || end > text.length || start >= end) return null;
    let before = text.slice(0, start), selected = text.slice(start, end), after = text.slice(end);
    const markers: Record<string, string> = { bold: '**', italic: '*', strike: '~~', highlight: '==', inlineCode: '`' };
    const marker = markers[style];
    if (marker) {
        // Markdown emphasis cannot open/close against whitespace.
        const leading = /^\s*/.exec(selected)[0], trailing = /\s*$/.exec(selected)[0];
        if (leading.length === selected.length) return null;
        before += leading; after = trailing + after;
        selected = selected.slice(leading.length, selected.length - trailing.length);
        const italicOutside = ((/\*+$/.exec(before)?.[0].length || 0) % 2 === 1) && ((/^\*+/.exec(after)?.[0].length || 0) % 2 === 1);
        const italicInside = ((/^\*+/.exec(selected)?.[0].length || 0) % 2 === 1) && ((/\*+$/.exec(selected)?.[0].length || 0) % 2 === 1);
        if (before.endsWith(marker) && after.startsWith(marker) && (style !== 'italic' || italicOutside)) {
            before = before.slice(0, -marker.length); after = after.slice(marker.length);
        } else if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length > marker.length * 2 && (style !== 'italic' || italicInside)) {
            selected = selected.slice(marker.length, -marker.length);
        } else { before += marker; after = marker + after; }
    } else if (style === 'underline') {
        if (before.endsWith('<u>') && after.startsWith('</u>')) { before = before.slice(0,-3); after = after.slice(4); }
        else if (selected.startsWith('<u>') && selected.endsWith('</u>')) selected = selected.slice(3,-4);
        else { before += '<u>'; after = '</u>' + after; }
    } else {
        const size = /^size:(default|[0-9]+(?:\.[0-9]+)?)$/.exec(style);
        if (size && size[1] !== 'default' && (+size[1] < 8 || +size[1] > 72)) return null;
        if (!size && style !== 'default' && !/^#[0-9a-f]{6}$/i.test(style)) return null;
        const properties: Record<string,string> = {};
        const opening = /<span style="([^"<>]+)">$/.exec(before);
        const full = /^<span style="([^"<>]+)">([\s\S]*)<\/span>$/.exec(selected);
        const attributes = opening && after.startsWith('</span>') ? opening[1] : full?.[1];
        if (attributes) {
            const valid = attributes.split(';').every(part => {
                const pair = /^(color|font-size):\s*(#[0-9a-f]{6}|[0-9]+(?:\.[0-9]+)?px)$/i.exec(part);
                if (!pair || (pair[1] === 'color' ? !/^#/.test(pair[2]) : !/px$/.test(pair[2]))) return false;
                properties[pair[1]] = pair[2]; return true;
            });
            if (valid) {
                if (opening && after.startsWith('</span>')) { before = before.slice(0,-opening[0].length); after = after.slice(7); }
                else if (full) selected = full[2];
            } else Object.keys(properties).forEach(key => delete properties[key]);
        }
        const property = size ? 'font-size' : 'color';
        const value = size ? (size[1] === 'default' ? '' : size[1] + 'px') : (style === 'default' ? '' : style.toLowerCase());
        if (value) properties[property] = value; else delete properties[property];
        const css = Object.keys(properties).map(key => key + ':' + properties[key]).join(';');
        if (css) { before += `<span style="${css}">`; after = '</span>' + after; }
    }
    return { text: before + selected + after, start: before.length, end: before.length + selected.length };
}

function prefixLength(editor: HTMLElement, container: Node, offset: number): number {
    const prefix = editor.ownerDocument.createRange(); prefix.selectNodeContents(editor); prefix.setEnd(container, offset);
    const clone = editor.ownerDocument.createElement('div');
    clone.style.cssText = 'position:fixed;left:-100000px;top:0;white-space:pre-wrap;opacity:0;pointer-events:none';
    clone.appendChild(prefix.cloneContents()); editor.ownerDocument.body.appendChild(clone);
    const length = clone.innerText.replace(/\r\n/g, '\n').length; clone.remove(); return length;
}

// Render cloned prefixes to count hard line breaks in contenteditable DOM,
// including <br> and the <div> elements browsers insert while typing.
export function editorSelection(editor: HTMLElement) {
    const selection = editor.ownerDocument.defaultView?.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
    const text = editor.innerText.replace(/\r\n/g, '\n');
    const start = prefixLength(editor, range.startContainer, range.startOffset), end = prefixLength(editor, range.endContainer, range.endOffset);
    return start < end && end <= text.length ? { text, start, end } : null;
}

/** Return the active editor range (collapsed or non-collapsed), or null if selection is outside editor. */
function editorCaretOrSelection(editor: HTMLElement): EditorRange | null {
    const text = String(editor.innerText ?? '').replace(/\r\n?/g, '\n');
    const selection = editor.ownerDocument?.defaultView?.getSelection?.();
    if (selection?.rangeCount) {
        const range = selection.getRangeAt(0);
        if (editor.contains(range.startContainer) && editor.contains(range.endContainer)) {
            const start = Math.min(text.length, prefixLength(editor, range.startContainer, range.startOffset));
            const end = Math.min(text.length, prefixLength(editor, range.endContainer, range.endOffset));
            return start <= end ? { text, start, end } : { text, start: end, end: start };
        }
        return null;
    }
    return { text, start: text.length, end: text.length };
}

/** Insert plain text at the current caret/selection inside an active node editor, stripping rich HTML formatting. */
export function insertPlainTextInEditor(map: any, node: any, text: string): boolean {
    if (!node?.contentEl || map.isComposing || map.getNodeById(node.getId()) !== node || !node.data.isEdit) return false;
    const saved = editorCaretOrSelection(node.contentEl);
    if (!saved) return false;
    return replaceEditorRange(map, node, saved, text);
}

export function selectEditorOffsets(editor: HTMLElement, start: number, end: number) {
    const point = (offset: number): [Node, number] => {
        const walker = editor.ownerDocument.createTreeWalker(editor, 5); let node: Node;
        while (node = walker.nextNode()) {
            if (node.nodeType === 3) {
                if (offset <= node.textContent.length) return [node, offset];
                offset -= node.textContent.length;
            } else if ((node as HTMLElement).tagName === 'BR') {
                if (!offset) return [node.parentNode, Array.prototype.indexOf.call(node.parentNode.childNodes, node)];
                offset--;
            }
        }
        return [editor, editor.childNodes.length];
    };
    const range = editor.ownerDocument.createRange(); range.setStart(...point(start)); range.setEnd(...point(end));
    const selection = editor.ownerDocument.defaultView.getSelection(); selection.removeAllRanges(); selection.addRange(range);
}

/** Applies only to a validated saved editor range; never assigns a node preset. */
export function applyEditorStyle(map: any, node: any, saved: EditorRange,
    style: string | ((text: string, start: number, end: number) => ReturnType<typeof formatSelection>), complete: () => void = () => {}) {
    if (!currentEditorRange(map, node, saved)) return false;
    const result = typeof style === 'string' ? formatSelection(saved.text, saved.start, saved.end, style) : style(saved.text, saved.start, saved.end);
    if (!result || result.text === saved.text) return false;
    map.finishEditingForHistory();
    map.execute('changeNodeText', {node, oldText: node.data.text, text: result.text.trim()});
    map.setSelectedNodes([node]);
    setTimeout(() => {
        if (map.getNodeById(node.getId()) === node && map.selectNode === node && node.data.text === result.text.trim() && !map.editNode?.data.isEdit) {
            node.edit();
            const leading = result.text.length - result.text.replace(/^\s+/, '').length;
            selectEditorOffsets(node.contentEl, Math.max(0, result.start-leading), Math.min(node.data.text.length, result.end-leading));
        }
        complete(); map.emit('toolbarChange');
    }, 0);
    return true;
}

function currentEditorRange(map: any, node: any, saved: EditorRange) {
    return !map.isComposing && map.getNodeById(node.getId()) === node && node.data.isEdit &&
        node.contentEl.innerText.replace(/\r\n/g, '\n') === saved.text;
}

/** Replace a validated selection range inside an active node editor and keep edit mode focused. */
export function replaceEditorRange(map: any, node: any, saved: EditorRange, replacement: string): boolean {
    if (!currentEditorRange(map, node, saved)) return false;
    const clean = String(replacement ?? '').replace(/\r\n?/g, '\n');
    const next = saved.text.slice(0, saved.start) + clean + saved.text.slice(saved.end);
    node.contentEl.innerText = next;
    node.contentEl.focus?.();
    const caret = saved.start + clean.length;
    try {
        selectEditorOffsets(node.contentEl, caret, caret);
    } catch (_) {}
    node.clearCacheData?.();
    node.refreshBox?.();
    map.emit?.('renderEditNode', {});
    map.emit?.('toolbarChange');
    return true;
}

export function copyEditorStyle(map: any, node: any, saved: EditorRange) {
    if (!currentEditorRange(map, node, saved)) return false;
    const style = copyInlineTextStyle(saved.text, saved.start, saved.end);
    if (!style) return false;
    styleClipboard.text = style;
    map.emit('toolbarChange');
    return true;
}

export function applyWholeNodeStyle(map: any, node: any, style: string) {
    if (map.isComposing || map.getNodeById(node.getId()) !== node) return false;
    const source = map.grafts?.original(node) || node;
    const text = source.data.text || '';
    if (!text.trim()) return false;
    const result = formatSelection(text, 0, text.length, style);
    if (!result || result.text === text) return false;
    map.finishEditingForHistory();
    map.execute('changeNodeText', { node: source, oldText: text, text: result.text.trim() });
    map.setSelectedNodes([node], node, false);
    return true;
}

export function insertNodeSnippet(
    map: any,
    node: any,
    snippet: string,
    options: { mode?: 'append' | 'toggle-prefix'; focusEdit?: boolean; cursorOffset?: number; selectionEnd?: number } = {}
) {
    if (map.isComposing || map.getNodeById(node.getId()) !== node) return false;
    const source = map.grafts?.original(node) || node;
    const oldText = source.data.text || '';
    let next: string;
    let snippetStart = 0;
    if (options.mode === 'toggle-prefix') {
        next = oldText.startsWith(snippet) ? oldText.slice(snippet.length).trimStart() : (oldText ? snippet + oldText : snippet.trimEnd());
    } else {
        const hasOld = !!oldText.trim();
        snippetStart = hasOld ? oldText.length + 1 : 0;
        next = hasOld ? `${oldText}\n${snippet}` : snippet;
    }
    if (next === oldText) return false;
    map.finishEditingForHistory();
    map.execute('changeNodeText', { node: source, oldText, text: next });
    map.setSelectedNodes([node], node, false);
    if (options.focusEdit) {
        setTimeout(() => {
            if (map.getNodeById(node.getId()) === node && !map.editNode?.data.isEdit) {
                node.edit();
                map.editNode = node;
                if (typeof options.cursorOffset === 'number' && node.contentEl) {
                    const start = Math.max(0, Math.min(next.length, snippetStart + options.cursorOffset));
                    const end = typeof options.selectionEnd === 'number'
                        ? Math.max(start, Math.min(next.length, snippetStart + options.selectionEnd))
                        : start;
                    selectEditorOffsets(node.contentEl, start, end);
                }
            }
        }, 0);
    }
    return true;
}

function insertNodeImages(map: any, node: any) {
    const view = map.view;
    if (!view?.pickImages || !view?.saveImageAttachment) return;
    const source = map.grafts?.original(node) || node;
    view.pickImages(async (files: File[]) => {
        if (!files.length || map.getNodeById(source.getId()) !== source) return;
        try {
            const embeds: string[] = [];
            for (const file of files) {
                if (map.getNodeById(source.getId()) !== source) return;
                embeds.push(await view.saveImageAttachment(file));
            }
            if (!embeds.length || map.getNodeById(source.getId()) !== source) return;
            insertNodeSnippet(map, source, embeds.join('\n'));
        } catch (_) {
            new Notice(t('Unable to save image attachment'));
        }
    });
}

export default class TextFormatMenu {
    element?: HTMLElement;
    private submenus: HTMLElement[] = [];
    private submenuTriggers: HTMLElement[] = [];
    private submenuCloseTimer?: ReturnType<typeof setTimeout>;
    private cleanup?: () => void;
    constructor(private map: any) {}
    private cancelSubmenuClose() {
        if (this.submenuCloseTimer !== undefined) {
            clearTimeout(this.submenuCloseTimer);
            this.submenuCloseTimer = undefined;
        }
    }
    private scheduleSubmenuClose(fromLevel: number) {
        const active = this.element?.ownerDocument?.activeElement as HTMLElement | null;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') &&
            this.submenus.slice(fromLevel).some(sub => sub.contains(active))) {
            return;
        }
        this.cancelSubmenuClose();
        this.submenuCloseTimer = setTimeout(() => {
            this.submenuCloseTimer = undefined;
            this.closeSubmenus(fromLevel);
        }, 160);
    }
    closeSubmenus(fromLevel = 0) {
        this.cancelSubmenuClose();
        while (this.submenus.length > fromLevel) {
            this.submenus.pop()?.remove();
            const trig = this.submenuTriggers.pop();
            trig?.classList?.remove('is-submenu-open');
        }
    }
    close() {
        this.closeSubmenus(0);
        this.cleanup?.();
        this.cleanup = undefined;
        this.element?.remove();
        this.element = undefined;
    }
    show(event: MouseEvent): boolean {
        this.close();
        const element = (event.target as Element)?.closest?.('.mm-node');
        const node = (element && this.map.getNodeById(element.getAttribute('data-id'))) || this.map.editNode || this.map.selectNode;
        const target = event.target as Element;
        const editing = !!node?.data.isEdit;
        const inNode = !!node && (editing ? node.contentEl.contains(target) : (
            node.contentEl.contains(target) ||
            (!!node.containEl?.contains(target) && !target.closest?.('.mm-node-bar, .mm-node-note-btn, .mm-node-resize'))
        ));
        if (this.map.isComposing || !node || !inNode) return false;
        const saved = editorSelection(node.contentEl);
        if (!saved && (editing || target.closest?.('a, button, input'))) return false;
        const doc: Document = node.contentEl.ownerDocument, menu = doc.createElement('div');
        menu.className = 'mm-text-format-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', t(saved ? 'Text format' : 'Outline node actions'));
        menu.dataset.mmMenuLevel = '0';
        menu.addEventListener('mouseenter', () => this.cancelSubmenuClose());
        menu.addEventListener('mouseleave', (e: MouseEvent) => {
            const rel = e.relatedTarget as Node | null;
            if (rel && this.submenus.some(sub => sub.contains(rel))) return;
            this.scheduleSubmenuClose(0);
        });
        this.element = menu;
        const addAction = (parent: HTMLElement, label: string, run: () => void, disabled = false) => {
            const el = doc.createElement('button'); el.type = 'button'; el.textContent = label;
            el.disabled = disabled; el.setAttribute('role', 'menuitem');
            const parentLevel = Number(parent.dataset?.mmMenuLevel || '0');
            el.addEventListener('mouseenter', () => this.closeSubmenus(parentLevel));
            el.addEventListener('mousedown', e => e.preventDefault());
            el.addEventListener('click', () => { this.close(); run(); });
            parent.appendChild(el);
            return el;
        };
        const action = (label: string, run: () => void, disabled = false) => addAction(menu, label, run, disabled);
        const addSeparator = (parent: HTMLElement) => { parent.appendChild(doc.createElement('div')).className = 'mm-text-format-separator'; };
        const addSubmenu = (parent: HTMLElement, level: number, label: string, build: (submenu: HTMLElement) => void, disabled = false) => {
            const trigger = doc.createElement('button');
            trigger.type = 'button';
            trigger.className = 'mm-menu-submenu-trigger';
            trigger.disabled = disabled;
            trigger.setAttribute('role', 'menuitem');
            trigger.setAttribute('aria-haspopup', 'menu');
            const title = doc.createElement('span'); title.textContent = label;
            const arrow = doc.createElement('span'); arrow.className = 'mm-menu-arrow'; arrow.textContent = '▸';
            trigger.append(title, arrow);
            if (disabled) {
                trigger.addEventListener('mouseenter', () => this.closeSubmenus(level));
                parent.appendChild(trigger);
                return trigger;
            }
            const open = () => {
                this.cancelSubmenuClose();
                if (this.submenuTriggers[level] === trigger && this.submenus[level]) return;
                this.closeSubmenus(level);
                const sub = doc.createElement('div');
                sub.className = 'mm-text-format-menu mm-text-format-submenu';
                sub.setAttribute('role', 'menu');
                sub.setAttribute('aria-label', label);
                sub.dataset.mmMenuLevel = String(level + 1);
                sub.addEventListener('mouseenter', () => this.cancelSubmenuClose());
                sub.addEventListener('mouseleave', (e: MouseEvent) => {
                    const rel = e.relatedTarget as Node | null;
                    if (rel && (trigger.contains(rel) || this.submenus.slice(level + 1).some(child => child.contains(rel)))) return;
                    this.scheduleSubmenuClose(level);
                });
                build(sub);
                doc.body.appendChild(sub);
                this.submenus[level] = sub;
                this.submenuTriggers[level] = trigger;
                trigger.classList.add('is-submenu-open');
                const parentRect = parent.getBoundingClientRect();
                const rect = trigger.getBoundingClientRect();
                const bounds = sub.getBoundingClientRect();
                const vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
                const pos = computeSubmenuPosition(parentRect, rect, bounds, vw, vh, 4);
                sub.style.left = `${pos.left}px`;
                sub.style.top = `${pos.top}px`;
                sub.dataset.mmSide = pos.side;
            };
            trigger.addEventListener('mousedown', e => e.preventDefault());
            trigger.addEventListener('mouseenter', open);
            trigger.addEventListener('click', e => { e.stopPropagation(); open(); });
            parent.appendChild(trigger);
            return trigger;
        };
        const formatLevelLabel = (kind: 'expand' | 'collapse', n: number) =>
            n === 1
                ? t((kind === 'expand' ? 'Expand 1 level' : 'Collapse 1 level') as any)
                : t((kind === 'expand' ? 'Expand {n} levels' : 'Collapse {n} levels') as any).replace('{n}', String(n));
        const buildLevelSubmenu = (
            submenu: HTMLElement,
            kind: 'expand' | 'collapse',
            maxSteps: number,
            runLevels: (n: number) => void,
            runAll: () => void
        ) => {
            const count = Math.min(maxSteps, 6);
            for (let n = 1; n <= count; n++) {
                const btn = addAction(submenu, formatLevelLabel(kind, n), () => runLevels(n));
                btn.dataset.mmLevel = String(n);
            }
            addSeparator(submenu);
            const allBtn = addAction(
                submenu,
                t((kind === 'expand' ? 'Expand all child nodes' : 'Collapse all child nodes') as any),
                runAll
            );
            allBtn.dataset.mmLevel = 'all';
            if (maxSteps > 6) {
                addSeparator(submenu);
                const row = doc.createElement('div');
                row.className = 'mm-menu-level-custom';
                const label = doc.createElement('span');
                label.className = 'mm-menu-level-label';
                label.textContent = t('Custom levels' as any);
                const input = doc.createElement('input');
                input.type = 'number';
                input.className = 'mm-menu-level-input';
                input.min = '1';
                input.max = String(maxSteps);
                input.value = String(Math.min(maxSteps, 7));
                input.placeholder = 'N';
                input.dataset.mmCustomLevel = kind;
                input.setAttribute('aria-label', t('Custom levels' as any));
                const apply = doc.createElement('button');
                apply.type = 'button';
                apply.className = 'mm-menu-level-apply';
                apply.textContent = t('Apply' as any);
                const submit = () => {
                    const n = Math.floor(Number(input.value));
                    if (Number.isFinite(n) && n >= 1) {
                        this.close();
                        runLevels(n);
                    }
                };
                input.addEventListener('mousedown', e => e.stopPropagation());
                input.addEventListener('click', e => e.stopPropagation());
                input.addEventListener('keydown', e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        submit();
                    }
                });
                apply.addEventListener('mousedown', e => e.preventDefault());
                apply.addEventListener('click', e => {
                    e.stopPropagation();
                    submit();
                });
                row.append(label, input, apply);
                submenu.appendChild(row);
            }
        };
        const buildFormatItems = (parent: HTMLElement, applyStyle: (style: string) => void) => {
            const button = (id: string, label: string, style: string, color?: string) => {
                const el = addAction(parent, label, () => applyStyle(style));
                el.dataset.format = id;
                if (color) { el.style.setProperty('--mm-swatch', color); el.classList.add('mm-text-color'); }
            };
            button('bold', t('Bold'), 'bold');
            button('italic', t('Italic'), 'italic');
            button('underline', t('Underline'), 'underline');
            button('strike', t('Strikethrough'), 'strike');
            button('highlight', t('Highlight'), 'highlight');
            button('inlineCode', t('Inline code'), 'inlineCode');
            addSeparator(parent);
            [['Red', '#e53935'], ['Orange', '#fb8c00'], ['Yellow', '#fbc02d'], ['Green', '#43a047'], ['Blue', '#1e88e5'], ['Purple', '#8e24aa']]
                .forEach(([label, color]) => button(color, t(label as any), color, color));
            button('default', t('Default text color'), 'default');
            const custom = doc.createElement('label'); custom.className = 'mm-text-custom-color'; custom.textContent = t('Custom text color');
            const picker = doc.createElement('input'); picker.type = 'color'; picker.value = '#1e88e5'; picker.setAttribute('aria-label', t('Custom text color'));
            picker.addEventListener('change', () => { this.close(); applyStyle(picker.value); });
            custom.appendChild(picker); parent.appendChild(custom);
        };
        const buildInsertItems = (parent: HTMLElement) => {
            const target = this.map.grafts?.original(node) || node;
            addAction(parent, t('Insert Markdown block'), () => insertNodeSnippet(this.map, target, '```markdown\n\n```', { focusEdit: true, cursorOffset: '```markdown\n'.length }));
            addSubmenu(parent, 1, t('Insert code block'), codeMenu => {
                for (const [label, lang] of CODE_LANGUAGES) {
                    const openFence = `\`\`\`${lang}\n`;
                    addAction(codeMenu, label, () => insertNodeSnippet(this.map, target, `${openFence}\n\`\`\``, { focusEdit: true, cursorOffset: openFence.length }));
                }
            });
            addAction(parent, t('Inline code'), () => insertNodeSnippet(this.map, target, '`code`', { focusEdit: true, cursorOffset: 1, selectionEnd: 5 }));
            addAction(parent, t('Insert table'), () => insertNodeSnippet(this.map, target, '| Col 1 | Col 2 |\n| --- | --- |\n|  |  |', { focusEdit: true }));
            addAction(parent, t('Insert quote'), () => insertNodeSnippet(this.map, target, '> ', { mode: 'toggle-prefix', focusEdit: true }));
            addAction(parent, t('Insert formula'), () => insertNodeSnippet(this.map, target, '$$\n\n$$', { focusEdit: true, cursorOffset: 3 }));
            addAction(parent, t('Insert link'), () => insertNodeSnippet(this.map, target, '[text](https://)', { focusEdit: true, cursorOffset: 1, selectionEnd: 5 }));
            const internalLinkBtn = addAction(parent, t('Insert internal link'), () => {
                if (typeof this.map.openInternalLinkPicker === 'function') {
                    const rect = node.containEl?.getBoundingClientRect?.();
                    const anchor = rect && (rect.width || rect.height)
                        ? rect
                        : { left: event.clientX, top: event.clientY, right: event.clientX, bottom: event.clientY };
                    this.map.openInternalLinkPicker(node, anchor);
                } else {
                    insertNodeSnippet(this.map, target, '[[]]', { focusEdit: true, cursorOffset: 2 });
                }
            });
            internalLinkBtn.dataset.mmAction = 'insert-internal-link';
            addSeparator(parent);
            addAction(parent, t('Insert images'), () => insertNodeImages(this.map, target), !this.map.view?.pickImages);
            addAction(parent, t('Insert icon'), () => {
                this.map.setSelectedNodes([target], target);
                this.map.iconPanel?.open('icon');
            });
        };
        if (!saved) {
            const selected = this.map.getSelectedNodes();
            const targets = selected.includes(node) ? selected : [node];
            this.map.finishEditingForHistory();
            this.map.setSelectedNodes(targets, node, false);
            const separator = () => addSeparator(menu);
            if (this.map.grafts?.pending) {
                action(t('Graft here'), () => {
                    const targetNode = this.map.grafts.original(node) || node;
                    this.map.grafts.create(this.map.grafts.pending, targetNode.getId());
                });
                action(t('Cancel graft'), () => this.map.grafts.cancel());
                separator();
            }
            const roots = this.map.getSelectedRoots();
            action(t('Copy node'), () => void this.map.copyToClipboard());
            action(t('Cut node'), () => void this.map.cutSelectedNodes(),
                !roots.length || roots.some((n: any) => !n.parent && !n.data.summaryRoot));
            action(t('Paste node'), () => void this.map.pasteFromClipboard());
            if (targets.length === 1) {
                action(t('Paste text only'), () => void this.map.pastePlainTextFromClipboard?.(node));
            }
            if (targets.length === 1) {
                const clickedImg = ((event.target as Element)?.closest?.('.mm-img-wrap')?.querySelector('img') ||
                    node.contentEl?.querySelector?.('.mm-img-wrap > img')) as HTMLImageElement | null;
                if (clickedImg && this.map.openImageLightbox) {
                    separator();
                    action(t('View image'), () => this.map.openImageLightbox(clickedImg));
                }
                separator();
                action(t('Add child'), () => {
                    if (!node.isExpand) node.expand();
                    this.map.execute('addChildNode', {parent: node});
                });
                if (node.parent) action(t('Add sibling'), () => {
                    this.map.execute('addSiblingNode', {parent: node.parent, index: node.parent.children.indexOf(node) + 1});
                });
                if (node.parent && !node.data.isRoot && !node.data.summaryRoot && !node.virtualSource) {
                    action(t('Insert parent node'), () => this.map.insertParentNode?.());
                    action(t('Focus branch'), () => this.map.focusBranch?.(node));
                }
                action(t('Add boundary'), () => this.map.boundaries?.create(), !this.map.boundaries?.canCreate());
                if (this.map.grafts && !this.map.grafts.preserved && !this.map.grafts.pending) {
                    action(t('Graft virtual branch'), () => {
                        this.map.setSelectedNodes([node], node, false);
                        this.map.grafts.begin();
                    });
                }
                if (node.virtualSource) {
                    if (this.map.view?.goToGraftSource) {
                        action(t('Go to source node'), () => this.map.view.goToGraftSource(node));
                    }
                    action(t('Detach virtual branch'), () => {
                        this.map.setSelectedNodes([node], node, false);
                        this.map.grafts?.removeSelected();
                    });
                }
                action(t('Insert icon'), () => {
                    this.map.setSelectedNodes([node], node);
                    this.map.iconPanel?.open('icon');
                });
                const expansionMetrics = this.map.getNodeExpansionMetrics?.(node);
                if (expansionMetrics && (expansionMetrics.maxExpandableSteps > 0 || expansionMetrics.maxCollapsibleSteps > 0)) {
                    separator();
                    const expandTrig = addSubmenu(
                        menu,
                        0,
                        t('Expand child nodes' as any),
                        sub => buildLevelSubmenu(
                            sub,
                            'expand',
                            expansionMetrics.maxExpandableSteps,
                            n => this.map.expandNodeChildrenLevels?.(node, n),
                            () => this.map.expandNodeChildrenLevels?.(node)
                        ),
                        expansionMetrics.maxExpandableSteps <= 0
                    );
                    expandTrig.dataset.mmAction = 'expand-children';
                    const collapseTrig = addSubmenu(
                        menu,
                        0,
                        t('Collapse child nodes' as any),
                        sub => buildLevelSubmenu(
                            sub,
                            'collapse',
                            expansionMetrics.maxCollapsibleSteps,
                            n => this.map.collapseNodeChildrenLevels?.(node, n),
                            () => this.map.collapseNodeChildrenLevels?.(node)
                        ),
                        expansionMetrics.maxCollapsibleSteps <= 0
                    );
                    collapseTrig.dataset.mmAction = 'collapse-children';
                }
                separator();
                const hasNote = !!node.data.note;
                action(t(hasNote ? 'Edit note' : 'Add note'), () => this.map.openNodeNote?.(node, hasNote ? 'preview' : 'edit'));
                if (hasNote) action(t('Delete note'), () => this.map.deleteNodeNote?.(node));
                separator();
                addSubmenu(menu, 0, t('Text format'), formatMenu => buildFormatItems(formatMenu, style => applyWholeNodeStyle(this.map, node, style)));
                addSubmenu(menu, 0, t('Insert content'), buildInsertItems);
                const source = this.map.grafts?.original(node) || node;
                const isRaw = !!source.data.raw;
                action(`${isRaw ? '✓ ' : ''}${t('Keep raw Markdown')}`, () => this.map.setNodeRaw?.(node, !isRaw));
            }
            separator();
            action(t('Copy style'), () => this.map.copyNodeStyle(node));
            action(t('Paste style'), () => this.map.pasteNodeStyle(targets), !styleClipboard.node);
            if (!node.data.isRoot && this.map.view?.copyImageToClipboard) {
                separator();
                action(t('Copy selected branch as image'), () => { void this.map.view.copyImageToClipboard(2, true); });
            }
        } else {
            action(t('Copy'), () => {
                if (this.map.copyEditorSelection) void this.map.copyEditorSelection(node, saved, editing);
                else void navigator.clipboard?.writeText?.(saved.text.slice(saved.start, saved.end));
            });
            if (editing) {
                action(t('Cut'), () => void this.map.cutEditorSelection?.(node, saved));
                action(t('Paste'), () => void this.map.pasteIntoEditorSelection?.(node, saved, false));
                action(t('Paste text only'), () => void this.map.pasteIntoEditorSelection?.(node, saved, true));
            }
            addSeparator(menu);
            action(t('Add highlight keyword'), () => {
                if (this.map.getNodeById(node.getId()) === node && !!node.data.isEdit === editing && node.contentEl.innerText.replace(/\r\n/g, '\n') === saved.text)
                    this.map.highlights?.add(saved.text.slice(saved.start, saved.end));
            });
            if (editing) {
                const spaceOnly = !saved.text.slice(saved.start, saved.end).trim();
                action(t('Copy style'), () => copyEditorStyle(this.map, node, saved), spaceOnly);
                const textStyle = styleClipboard.text;
                action(t('Paste style'), () => {
                    if (textStyle) applyEditorStyle(this.map, node, saved, (text, start, end) => pasteInlineTextStyle(text, start, end, textStyle));
                }, !textStyle || spaceOnly);
                buildFormatItems(menu, style => applyEditorStyle(this.map, node, saved, style));
            }
        }
        doc.body.appendChild(menu);
        const bounds = menu.getBoundingClientRect();
        menu.style.left = Math.max(4, Math.min(event.clientX, doc.documentElement.clientWidth - bounds.width - 4)) + 'px';
        menu.style.top = Math.max(4, Math.min(event.clientY, doc.documentElement.clientHeight - bounds.height - 4)) + 'px';
        const contains = (target: Node) => menu.contains(target) || this.submenus.some(sub => sub.contains(target));
        const outside = (e: MouseEvent) => { if (!contains(e.target as Node)) this.close(); };
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); node.contentEl.focus(); } };
        const scroll = (e: Event) => { if (!contains(e.target as Node)) this.close(); };
        doc.addEventListener('mousedown', outside, true); doc.addEventListener('keydown', escape, true);
        doc.addEventListener('scroll', scroll, true);
        this.cleanup = () => { doc.removeEventListener('mousedown', outside, true); doc.removeEventListener('keydown', escape, true); doc.removeEventListener('scroll', scroll, true); };
        return true;
    }
}
