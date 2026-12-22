import { MarkdownRenderer } from 'obsidian';
import { t } from '../lang/helpers';
import { normalizeNodeNote } from './node-note';

export type NotePopoverMode = 'preview' | 'edit';

export default class NodeNotePopover {
    element?: HTMLElement;
    node?: any;
    private anchorNode?: any;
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

    open(node: any, mode?: NotePopoverMode) {
        if (!node) return;
        const source = this.map.grafts?.original(node) || node;
        const sameNode = this.node === source && !!this.element;
        if (this.element && !sameNode) this.close(true);
        this.node = source;
        this.anchorNode = node;
        const hasNote = !!normalizeNodeNote(source.data.note);
        this.mode = mode || (hasNote ? 'preview' : 'edit');
        if (!this.element) this.mount(node.contentEl?.ownerDocument || document);
        this.updateHeader();
        this.renderBody();
        this.position();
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
        closeBtn.setAttribute('aria-label', t('Close note'));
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
        doc.addEventListener('mousedown', onOutside, true);
        doc.addEventListener('keydown', onEscape, true);
        doc.defaultView?.addEventListener('resize', onResize);
        this.cleanup = () => {
            doc.removeEventListener('mousedown', onOutside, true);
            doc.removeEventListener('keydown', onEscape, true);
            doc.defaultView?.removeEventListener('resize', onResize);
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
                this.position();
            });
        }
    }

    private position() {
        if (!this.element || !this.anchorNode?.contentEl) return;
        const doc = this.element.ownerDocument;
        const vw = doc.documentElement.clientWidth || window.innerWidth;
        const vh = doc.documentElement.clientHeight || window.innerHeight;
        if (vw <= 640) {
            this.element.style.left = '';
            this.element.style.top = '';
            return;
        }
        const nodeRect = this.anchorNode.contentEl.getBoundingClientRect();
        const popRect = this.element.getBoundingClientRect();
        const width = popRect.width || 360;
        const height = popRect.height || 240;
        const margin = 8;
        let left = nodeRect.right + 10;
        if (left + width > vw - margin) left = nodeRect.left - width - 10;
        if (left < margin) left = Math.max(margin, Math.min(nodeRect.left, vw - width - margin));
        let top = nodeRect.top;
        if (top + height > vh - margin) top = vh - height - margin;
        if (top < margin) top = margin;
        this.element.style.left = `${Math.round(left)}px`;
        this.element.style.top = `${Math.round(top)}px`;
    }
}
