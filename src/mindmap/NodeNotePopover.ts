import { MarkdownRenderer } from 'obsidian';
import { t } from '../lang/helpers';
import { normalizeNodeNote } from './node-note';
import { enhanceInlineCodeCopy } from './inline-code-copy';

export type NotePopoverMode = 'preview' | 'edit';

export interface NoteAnchorRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
}

/**
 * Place the note popover directly to the right of the note icon without jumping far away.
 * - Prefers anchorRect.right + gap when full width fits.
 * - When right space is slightly narrow (>= 240px), stays on the right of the icon with adaptive maxWidth.
 * - Only when jammed against the far right edge (< 240px), flips immediately to the left of the icon (8px away).
 */
export function computeNotePopoverPosition(
    anchorRect: NoteAnchorRect,
    popRect: { width: number; height: number },
    vw: number,
    vh: number,
    gap = 8
): { left: number; top: number; maxWidth?: number } {
    const margin = 10;
    const desiredW = Math.min(popRect.width || 360, vw - margin * 2);
    const height = popRect.height || 240;
    const rightX = anchorRect.right + gap;
    const availRight = vw - margin - rightX;

    let left: number;
    let maxWidth: number | undefined;
    if (availRight >= desiredW) {
        left = rightX;
    } else if (availRight >= 240) {
        left = rightX;
        maxWidth = Math.floor(availRight);
    } else {
        const leftX = anchorRect.left - desiredW - gap;
        if (leftX >= margin) {
            left = leftX;
        } else {
            left = Math.max(margin, Math.min(rightX, vw - desiredW - margin));
        }
    }

    let top = anchorRect.top - 6;
    if (top + height > vh - margin) top = vh - height - margin;
    if (top < margin) top = margin;
    return { left: Math.round(left), top: Math.round(top), maxWidth };
}

export default class NodeNotePopover {
    element?: HTMLElement;
    node?: any;
    private anchorNode?: any;
    private anchorEl?: HTMLElement;
    private mode: NotePopoverMode = 'preview';
    private previewEl?: HTMLElement;
    private editorEl?: HTMLTextAreaElement;
    private footerEl?: HTMLElement;
    private previewBtn?: HTMLButtonElement;
    private editBtn?: HTMLButtonElement;
    private deleteBtn?: HTMLButtonElement;
    private titleEl?: HTMLElement;
    private renderSeq = 0;
    private cleanup?: () => void;

    constructor(private map: any) {}

    isOpen(): boolean {
        return !!this.element;
    }

    open(node: any, mode?: NotePopoverMode, anchorEl?: HTMLElement) {
        if (!node) return;
        const source = this.map.grafts?.original(node) || node;
        const sameNode = this.node === source && !!this.element;
        if (this.element && !sameNode) this.close(true);
        this.node = source;
        this.anchorNode = node;
        this.anchorEl = anchorEl;
        const hasNote = !!normalizeNodeNote(source.data.note);
        this.mode = mode || (hasNote ? 'preview' : 'edit');
        if (!this.element) this.mount(node.contentEl?.ownerDocument || document);
        this.updateHeader();
        this.renderBody();
        this.position();
        const win = this.element?.ownerDocument?.defaultView;
        if (typeof win?.requestAnimationFrame === 'function') {
            win.requestAnimationFrame(() => this.position());
        }
        if (this.mode === 'edit') {
            this.editorEl?.focus();
            const len = this.editorEl?.value.length || 0;
            this.editorEl?.setSelectionRange(len, len);
        }
    }

    syncNode(node: any) {
        if (!this.element || !this.node) return;
        if (node !== this.node && node !== this.anchorNode) return;
        const current = normalizeNodeNote(this.node.data.note) || '';
        this.updateHeader();
        if (this.mode === 'edit' && this.editorEl && this.editorEl.value !== current) {
            this.editorEl.value = current;
        } else if (this.mode === 'preview') {
            this.renderPreview(current);
        }
    }

    commit(): boolean {
        if (!this.node || this.mode !== 'edit' || !this.editorEl) return false;
        const before = normalizeNodeNote(this.node.data.note);
        const after = normalizeNodeNote(this.editorEl.value);
        if (before === after) return false;
        this.map.execute('setNodeNote', {
            node: this.node,
            oldNote: before,
            note: after
        });
        return true;
    }

    close(save = true) {
        if (save && this.mode === 'edit') this.commit();
        this.cleanup?.();
        this.cleanup = undefined;
        this.element?.remove();
        this.element = undefined;
        this.previewEl = undefined;
        this.editorEl = undefined;
        this.footerEl = undefined;
        this.previewBtn = undefined;
        this.editBtn = undefined;
        this.deleteBtn = undefined;
        this.titleEl = undefined;
        this.node = undefined;
        this.anchorNode = undefined;
        this.anchorEl = undefined;
        this.renderSeq++;
    }

    private mount(doc: Document) {
        const el = doc.createElement('div');
        el.className = 'mm-node-note-popover';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', t('Node note'));

        const header = doc.createElement('div');
        header.className = 'mm-node-note-header';

        const title = doc.createElement('div');
        title.className = 'mm-node-note-title';
        this.titleEl = title;

        const actions = doc.createElement('div');
        actions.className = 'mm-node-note-actions';

        const previewBtn = doc.createElement('button');
        previewBtn.type = 'button';
        previewBtn.textContent = t('Preview');
        previewBtn.addEventListener('click', () => this.switchMode('preview'));
        this.previewBtn = previewBtn;

        const editBtn = doc.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = t('Edit');
        editBtn.addEventListener('click', () => this.switchMode('edit'));
        this.editBtn = editBtn;

        const deleteBtn = doc.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'mm-node-note-delete';
        deleteBtn.textContent = t('Delete note');
        deleteBtn.addEventListener('click', () => {
            if (!this.node) return;
            const before = normalizeNodeNote(this.node.data.note);
            const target = this.node;
            this.close(false);
            if (before) {
                this.map.execute('setNodeNote', { node: target, oldNote: before, note: undefined });
            }
            this.map.focusAfterHistory?.();
        });
        this.deleteBtn = deleteBtn;

        const closeBtn = doc.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'mm-node-note-close';
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => {
            this.close(true);
            this.map.focusAfterHistory?.();
        });

        actions.append(previewBtn, editBtn, deleteBtn, closeBtn);
        header.append(title, actions);

        const previewEl = doc.createElement('div');
        previewEl.className = 'mm-node-note-preview markdown-rendered';
        previewEl.addEventListener('click', (evt: MouseEvent) => {
            const link = (evt.target as HTMLElement)?.closest?.('a.internal-link') as HTMLAnchorElement | null;
            if (!link) return;
            evt.preventDefault();
            evt.stopPropagation();
            const href = link.getAttribute('data-href') || link.getAttribute('href');
            if (href && this.map.view?.app?.workspace?.openLinkText) {
                this.map.view.app.workspace.openLinkText(
                    href,
                    this.map.view?.file?.path || this.map.path || '',
                    evt.ctrlKey || evt.metaKey
                );
            }
        });
        previewEl.addEventListener('dblclick', (evt: MouseEvent) => {
            if ((evt.target as HTMLElement)?.closest?.('a, button, input, code, pre')) return;
            this.switchMode('edit');
        });
        this.previewEl = previewEl;

        const editorEl = doc.createElement('textarea');
        editorEl.className = 'mm-node-note-editor';
        editorEl.placeholder = t('Write Markdown note...');
        editorEl.setAttribute('aria-label', t('Node note'));
        editorEl.addEventListener('keydown', (evt: KeyboardEvent) => {
            if (evt.isComposing || evt.keyCode === 229) return;
            if ((evt.ctrlKey || evt.metaKey) && evt.key === 'Enter') {
                evt.preventDefault();
                evt.stopPropagation();
                this.switchMode('preview');
            } else if (evt.key === 'Escape') {
                evt.preventDefault();
                evt.stopPropagation();
                this.close(true);
                this.map.focusAfterHistory?.();
            }
        });
        this.editorEl = editorEl;

        const footerEl = doc.createElement('div');
        footerEl.className = 'mm-node-note-footer';
        footerEl.textContent = t('Ctrl/Cmd+Enter to preview');
        this.footerEl = footerEl;

        el.append(header, previewEl, editorEl, footerEl);
        doc.body.appendChild(el);
        this.element = el;

        const onOutside = (evt: MouseEvent) => {
            const target = evt.target as HTMLElement | null;
            if (!target || el.contains(target) || target.closest?.('.mm-node-note-btn')) return;
            this.close(true);
        };
        const onEscape = (evt: KeyboardEvent) => {
            if (evt.key !== 'Escape' || evt.isComposing) return;
            evt.preventDefault();
            evt.stopPropagation();
            this.close(true);
            this.map.focusAfterHistory?.();
        };
        const onResize = () => this.position();
        const scrollHost = this.map?.containerEL;
        doc.addEventListener('mousedown', onOutside, true);
        doc.addEventListener('keydown', onEscape, true);
        doc.defaultView?.addEventListener('resize', onResize);
        scrollHost?.addEventListener?.('scroll', onResize, { passive: true });
        this.cleanup = () => {
            doc.removeEventListener('mousedown', onOutside, true);
            doc.removeEventListener('keydown', onEscape, true);
            doc.defaultView?.removeEventListener('resize', onResize);
            scrollHost?.removeEventListener?.('scroll', onResize);
        };
    }

    private switchMode(mode: NotePopoverMode) {
        if (this.mode === mode) return;
        if (this.mode === 'edit' && mode === 'preview') this.commit();
        this.mode = mode;
        this.updateHeader();
        this.renderBody();
        if (mode === 'edit') {
            this.editorEl?.focus();
            const len = this.editorEl?.value.length || 0;
            this.editorEl?.setSelectionRange(len, len);
        }
    }

    private updateHeader() {
        if (!this.node) return;
        const firstLine = String(this.node.data.text || '').split('\n').find((line: string) => line.trim()) || '';
        const cleanTitle = firstLine.replace(/<[^>]+>/g, '').trim() || t('Node note');
        if (this.titleEl) {
            this.titleEl.textContent = cleanTitle;
            this.titleEl.title = cleanTitle;
        }
        const hasNote = !!normalizeNodeNote(this.node.data.note);
        this.previewBtn?.setAttribute('aria-pressed', String(this.mode === 'preview'));
        this.editBtn?.setAttribute('aria-pressed', String(this.mode === 'edit'));
        if (this.deleteBtn) this.deleteBtn.hidden = !hasNote && this.mode === 'preview';
    }

    private renderBody() {
        if (!this.previewEl || !this.editorEl || !this.footerEl || !this.node) return;
        const note = normalizeNodeNote(this.node.data.note) || '';
        const isEdit = this.mode === 'edit';
        this.previewEl.hidden = isEdit;
        this.editorEl.hidden = !isEdit;
        this.footerEl.hidden = !isEdit;
        if (isEdit) {
            this.editorEl.value = note;
        } else {
            this.renderPreview(note);
        }
    }

    private renderPreview(note: string) {
        if (!this.previewEl) return;
        const el = this.previewEl;
        const seq = ++this.renderSeq;
        el.innerHTML = '';
        if (!note) {
            const empty = el.ownerDocument.createElement('p');
            empty.className = 'mm-node-note-empty';
            empty.textContent = t('No note');
            el.appendChild(empty);
            return;
        }
        const maybePromise = MarkdownRenderer.renderMarkdown(note, el, this.map.path || '', null);
        if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
            (maybePromise as Promise<void>).then(() => {
                if (seq !== this.renderSeq) return;
                enhanceInlineCodeCopy?.(el);
                this.position();
            });
        }
    }

    private resolveAnchorEl(): HTMLElement | null {
        const isUsable = (el?: HTMLElement | null) => {
            if (!el || el.hidden) return false;
            if (el.isConnected === false) return false;
            const r = el.getBoundingClientRect?.();
            return !!r && (r.width > 0 || r.height > 0);
        };
        if (isUsable(this.anchorEl)) return this.anchorEl!;
        const noteBtn: HTMLElement | null =
            this.anchorNode?._noteDom ||
            this.anchorNode?.containEl?.querySelector?.('.mm-node-note-btn:not([hidden])') ||
            null;
        if (isUsable(noteBtn)) return noteBtn;
        return this.anchorNode?.contentEl || null;
    }

    private position() {
        if (!this.element) return;
        const targetEl = this.resolveAnchorEl();
        if (!targetEl) return;
        const doc = this.element.ownerDocument;
        const vw = doc.documentElement.clientWidth || window.innerWidth;
        const vh = doc.documentElement.clientHeight || window.innerHeight;
        if (vw <= 640) {
            this.element.style.left = '';
            this.element.style.top = '';
            this.element.style.maxWidth = '';
            return;
        }
        this.element.style.maxWidth = '';
        const anchorRect = targetEl.getBoundingClientRect();
        const popRect = this.element.getBoundingClientRect();
        const pos = computeNotePopoverPosition(anchorRect, popRect, vw, vh, 8);
        this.element.style.left = `${pos.left}px`;
        this.element.style.top = `${pos.top}px`;
        if (pos.maxWidth) this.element.style.maxWidth = `${pos.maxWidth}px`;
    }
}
