import { Component, MarkdownRenderer, Menu, Notice, Platform } from 'obsidian';
import type { MindMapView } from './MindMapView';
import type MindMap from './mindmap/mindmap';
import type INode from './mindmap/INode';
import { t } from './lang/helpers';
import { containsNode } from './mindmap/selection';
import { unifyMenu } from './mindmap/unified-menu';
import { enhanceInlineCodeCopy } from './mindmap/inline-code-copy';

type Label = Parameters<typeof t>[0];
type DraftAction = 'edit' | 'child' | 'sibling';
type DropPosition = 'top' | 'child' | 'bottom';
type OutlineDrop = { node: INode; row: HTMLElement; position: DropPosition };
type OutlineDrag = {
  node: INode;
  row: HTMLElement;
  id: number;
  touch: boolean;
  holdTimer?: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
};
type Row = {
  element: HTMLElement;
  marker: HTMLButtonElement;
  level: HTMLElement;
  caption: HTMLElement;
  preview: HTMLElement;
  renderer?: Component;
  text?: string;
};

const icons = {
  canvas: '<rect x="9" y="2.5" width="6" height="5" rx="1"/><rect x="2.5" y="16.5" width="6" height="5" rx="1"/><rect x="15.5" y="16.5" width="6" height="5" rx="1"/><path d="M12 7.5v5m-6.5 4v-4h13v4"/>',
  undo: '<path d="m9 5-5 5 5 5m-5-5h10a6 6 0 0 1 6 6v2"/>',
  redo: '<path d="m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2"/>',
  child: '<path d="M5 4v13h7m5-4v8m-4-4h8"/><circle cx="5" cy="4" r="1"/>',
  sibling: '<path d="M5 6h9M5 12h7m5 2v8m-4-4h8"/>',
  edit: '<path d="m15 5 4 4M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15l-1 5Z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  fold: '<path d="m9 5 7 7-7 7"/>',
  fulltext: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16"/>'
};

const draftLabels: Record<DraftAction, Label> = {
  edit: 'Edit outline node', child: 'Add child', sibling: 'Add sibling'
};

/** A vertical projection of the active map. Commands and persistence belong to the map. */
export default class MindMapOutline {
  readonly element: HTMLElement;
  active = false;
  composing = false;
  private scope?: INode;
  private rows = new Map<INode, Row>();
  private rowNodes = new WeakMap<HTMLElement, INode>();
  private marked?: HTMLElement;
  private frame?: number;
  private drag?: OutlineDrag;
  private drop?: OutlineDrop;
  private dragFrame?: number;
  private draft?: { node: INode; action: DraftAction; importingImages?: boolean };
  private fulltextActive = false;
  private fulltextOriginal = '';
  splitMode = false;
  splitCollapsed = false;
  private tempHidden = false;
  private splitWidth = 360;
  private resizing = false;
  private resizeStartX = 0;
  private resizeStartWidth = 360;
  private splitButton?: HTMLButtonElement;
  private readonly canvasButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private resizeHandle?: HTMLElement;
  private edgeToggle?: HTMLButtonElement;
  private readonly doc: Document;
  private readonly win: Window;
  private readonly renderer: Component;
  private readonly list: HTMLElement;
  private readonly fulltextPanel: HTMLElement;
  private readonly fulltextInput: HTMLTextAreaElement;
  private readonly fulltextButton: HTMLButtonElement;
  private readonly fulltextApplyButton: HTMLButtonElement;
  private readonly footer: HTMLElement;
  private readonly breadcrumb: HTMLElement;
  private readonly scopeTitle: HTMLElement;
  private readonly selectionTitle: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly composer: HTMLElement;
  private readonly composerTitle: HTMLElement;
  private readonly input: HTMLTextAreaElement;
  private readonly draftImages: HTMLElement;
  private draftImageRenderer?: Component;
  private draftImageTimer?: number;
  private readonly imageButton: HTMLButtonElement;
  private readonly saveButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly editButton: HTMLButtonElement;
  private readonly childButton: HTMLButtonElement;
  private readonly siblingButton: HTMLButtonElement;
  private readonly moreButton: HTMLButtonElement;

  constructor(private map: MindMap, private view: MindMapView, private host: HTMLElement, showCanvas: () => void) {
    this.doc = host.ownerDocument;
    this.win = this.doc.defaultView;
    this.renderer = view.addChild(new Component());
    this.element = this.make('section', 'mm-outline', host);
    this.element.setAttribute('aria-label', t('Outline view'));
    if (!Platform.isMobile) {
      this.resizeHandle = this.make('div', 'mm-outline-resize-handle', this.element);
      this.resizeHandle.setAttribute('role', 'separator');
      this.resizeHandle.setAttribute('aria-orientation', 'vertical');
      this.resizeHandle.addEventListener('mousedown', this.startResize);
      this.resizeHandle.addEventListener('dblclick', () => this.applySplitWidth(360));

      this.edgeToggle = this.doc.createElement('button');
      this.edgeToggle.type = 'button';
      this.edgeToggle.className = 'mm-panel-edge-toggle mm-outline-edge-toggle';
      this.edgeToggle.innerHTML = '<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true"><path d="M2 1.5L8.5 7L2 12.5Z" fill="currentColor"/></svg>';
      this.edgeToggle.hidden = true;
      this.edgeToggle.addEventListener('mousedown', e => e.preventDefault());
      this.edgeToggle.addEventListener('click', () => this.setSplitCollapsed(!this.splitCollapsed));
      this.host.appendChild(this.edgeToggle);

      this.applySplitWidth(this.splitWidth);
      this.map.on('canvasBlankClick', this.handleCanvasBlankClick);
      this.map.on('nodeSelectClick', this.handleCanvasNodeClick);
    }
    const header = this.make('div', 'mm-outline-header', this.element);
    const mode = this.make('div', 'mm-outline-mode', header);
    const current = this.make('span', 'mm-outline-current-mode', mode);
    current.textContent = t('Outline view');
    this.canvasButton = this.button(mode, 'canvas', 'Map canvas', showCanvas, 'Map canvas');
    if (!Platform.isMobile) {
      this.splitButton = this.button(mode, 'split', 'Split outline' as any, () => this.toggleSplit(), 'Split outline' as any);
    }
    this.fulltextButton = this.button(mode, 'fulltext', 'Full text edit', () => this.toggleFullText(), 'Full text edit');
    const history = this.make('div', 'mm-outline-history', header);
    this.undoButton = this.button(history, 'undo', 'Undo', () => this.history(false));
    this.redoButton = this.button(history, 'redo', 'Redo', () => this.history(true));
    this.closeButton = this.doc.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'mm-drawer-close mm-outline-close';
    this.closeButton.textContent = '×';
    this.closeButton.addEventListener('click', showCanvas);
    history.appendChild(this.closeButton);

    this.breadcrumb = this.make('div', 'mm-outline-breadcrumb', this.element);
    const back = this.make('button', '', this.breadcrumb);
    back.type = 'button';
    back.textContent = t('Whole map');
    back.addEventListener('click', () => this.focusBranch());
    const separator = this.make('span', '', this.breadcrumb);
    separator.textContent = '/';
    separator.setAttribute('aria-hidden', 'true');
    this.scopeTitle = this.make('span', 'mm-outline-truncate', this.breadcrumb);
    this.breadcrumb.hidden = true;

    this.list = this.make('div', 'mm-outline-list', this.element);
    this.list.addEventListener('pointermove', this.movePointerDrag);
    this.list.addEventListener('pointerup', this.endPointerDrag);
    this.list.addEventListener('pointercancel', this.cancelPointerDrag);
    this.list.addEventListener('lostpointercapture', this.cancelPointerDrag);
    this.list.addEventListener('pointerleave', event => {
      if (!this.drag?.moved) this.cancelPointerDrag(event);
    });
    this.list.addEventListener('touchstart', this.startTouchDrag, { passive: true });
    this.list.addEventListener('touchmove', this.moveTouchDrag, { passive: false });
    this.list.addEventListener('touchend', this.endTouchDrag, { passive: false });
    this.list.addEventListener('touchcancel', () => { if (this.drag?.touch) this.cancelDrag(); });
    this.list.addEventListener('contextmenu', event => {
      if (this.drag?.touch) event.preventDefault();
    });
    this.win.addEventListener('blur', this.cancelDrag);
    this.fulltextPanel = this.make('div', 'mm-outline-fulltext', this.element);
    this.fulltextPanel.hidden = true;
    const fulltextHint = this.make('div', 'mm-outline-fulltext-hint', this.fulltextPanel);
    fulltextHint.textContent = t('Full text edit hint');
    this.fulltextInput = this.make('textarea', 'mm-outline-fulltext-input', this.fulltextPanel);
    this.fulltextInput.spellcheck = false;
    this.fulltextInput.setAttribute('aria-label', t('Full text edit'));
    this.fulltextInput.addEventListener('compositionstart', () => { this.composing = true; });
    this.fulltextInput.addEventListener('compositionend', () => { this.composing = false; });
    const fulltextActions = this.make('div', 'mm-outline-fulltext-actions', this.fulltextPanel);
    const fulltextCancel = this.make('button', '', fulltextActions);
    fulltextCancel.type = 'button';
    fulltextCancel.textContent = t('Cancel');
    fulltextCancel.addEventListener('click', () => { if (!this.composing) this.closeFullText(true); });
    this.fulltextApplyButton = this.make('button', 'mm-outline-save', fulltextActions);
    this.fulltextApplyButton.type = 'button';
    this.fulltextApplyButton.textContent = t('Apply full text');
    this.fulltextApplyButton.addEventListener('click', () => this.applyFullText());
    const footer = this.footer = this.make('div', 'mm-outline-footer', this.element);
    this.actions = this.make('div', 'mm-outline-dock', footer);
    this.selectionTitle = this.make('div', 'mm-outline-selection mm-outline-truncate', this.actions);
    const controls = this.make('div', 'mm-outline-controls', this.actions);
    this.childButton = this.button(controls, 'child', 'Add child', () => this.start('child'), 'Outline add child');
    this.siblingButton = this.button(controls, 'sibling', 'Add sibling', () => this.start('sibling'), 'Outline add sibling');
    this.editButton = this.button(controls, 'edit', 'Edit outline node', () => this.start('edit'));
    this.moreButton = this.button(controls, 'more', 'Outline node actions', event => this.menu(event));

    this.composer = this.make('div', 'mm-outline-composer', footer);
    this.composer.hidden = true;
    const label = this.make('label', 'mm-outline-editor-label', this.composer);
    this.composerTitle = this.make('span', '', label);
    this.input = this.make('textarea', 'mm-outline-input', label);
    this.input.rows = 3;
    this.input.addEventListener('compositionstart', () => { this.composing = true; });
    this.input.addEventListener('compositionend', () => {
      this.composing = false;
      this.updateControls();
      this.queueDraftImages();
    });
    this.input.addEventListener('input', () => {
      this.updateControls();
      if (!this.composing) this.queueDraftImages();
    });
    this.draftImages = this.make('div', 'mm-outline-draft-images', this.composer);
    this.draftImages.hidden = true;
    const editorActions = this.make('div', 'mm-outline-editor-actions', this.composer);
    this.imageButton = this.make('button', 'mm-outline-insert-images', editorActions);
    this.imageButton.type = 'button';
    this.imageButton.textContent = t('Insert images');
    this.imageButton.addEventListener('click', () => this.pickDraftImages());
    const cancel = this.make('button', '', editorActions);
    cancel.type = 'button';
    cancel.textContent = t('Cancel');
    cancel.addEventListener('click', () => { if (!this.composing) this.closeEditor(true); });
    this.saveButton = this.make('button', 'mm-outline-save', editorActions);
    this.saveButton.type = 'button';
    this.saveButton.textContent = t('Save outline node');
    this.saveButton.addEventListener('click', () => this.saveDraft());

    this.element.addEventListener('keydown', this.keydown);
    this.map.on('toolbarChange', this.queueRender);
    this.updateControls();
  }

  private make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement) {
    const element = this.doc.createElement(tag);
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  private button(parent: HTMLElement, icon: keyof typeof icons, label: Label, action: (event: MouseEvent) => void, text?: Label) {
    const button = this.make('button', 'mm-outline-button', parent);
    button.type = 'button';
    button.dataset.action = icon;
    button.title = t(label);
    button.setAttribute('aria-label', t(label));
    button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[icon]}</svg>`;
    if (text) this.make('span', '', button).textContent = t(text);
    button.addEventListener('click', action);
    return button;
  }

  get isSplitActive(): boolean {
    return this.active && this.splitMode;
  }

  get isSplitVisible(): boolean {
    return this.active && this.splitMode && !this.tempHidden && !this.splitCollapsed;
  }

  get isSplitOwnedEdge(): boolean {
    return this.active && this.splitMode && !this.tempHidden;
  }

  private applySplitWidth(width: number) {
    const hostW = this.host?.clientWidth || 1200;
    const maxW = Math.max(320, Math.min(760, Math.round(hostW * 0.72)));
    const clamped = Math.max(240, Math.min(maxW, Math.round(width)));
    this.splitWidth = clamped;
    this.host?.style?.setProperty('--mm-split-outline-width', `${clamped}px`);
  }

  private startResize = (evt: MouseEvent) => {
    if (evt.button !== 0 || !this.isSplitActive || this.tempHidden || this.splitCollapsed) return;
    evt.preventDefault();
    evt.stopPropagation();
    this.resizing = true;
    this.resizeStartX = evt.clientX;
    this.resizeStartWidth = this.element.getBoundingClientRect?.().width || this.splitWidth;
    this.host.parentElement?.classList.add('mm-outline-resizing');
    this.doc.addEventListener('mousemove', this.moveResize);
    this.doc.addEventListener('mouseup', this.endResize);
  };

  private moveResize = (evt: MouseEvent) => {
    if (!this.resizing) return;
    evt.preventDefault();
    const deltaX = this.resizeStartX - evt.clientX;
    this.applySplitWidth(this.resizeStartWidth + deltaX);
  };

  private endResize = () => {
    if (!this.resizing) return;
    this.resizing = false;
    this.host.parentElement?.classList.remove('mm-outline-resizing');
    this.doc.removeEventListener('mousemove', this.moveResize);
    this.doc.removeEventListener('mouseup', this.endResize);
  };

  private handleCanvasBlankClick = () => {
    if (this.active && this.splitMode && !this.tempHidden && !this.splitCollapsed) {
      this.setSplitCollapsed(true);
    }
  };

  private handleCanvasNodeClick = (evt?: any) => {
    if (!this.isSplitVisible) return;
    const node = (evt && typeof evt === 'object' && 'detail' in evt ? evt.detail : evt) || this.map.selectNode;
    if (node) this.reveal(node, 'center');
  };

  setSplitCollapsed(collapsed: boolean) {
    if (this.splitCollapsed === collapsed) return;
    this.splitCollapsed = collapsed;
    this.syncSplitChrome();
    if (!collapsed && this.active) this.render();
  }

  setTemporarilyHidden(hidden: boolean) {
    if (this.tempHidden === hidden) return;
    this.tempHidden = hidden;
    this.syncSplitChrome();
    if (!hidden && this.active && !this.splitCollapsed) this.render();
  }

  private syncSplitChrome() {
    const splitOn = this.active && this.splitMode;
    const hidePane = !this.active || this.tempHidden || (splitOn && this.splitCollapsed);
    this.element.hidden = hidePane;
    this.host.parentElement?.classList.toggle('mm-outline-mode-active', this.active);
    this.host.parentElement?.classList.toggle('mm-outline-split', splitOn);
    this.host.parentElement?.classList.toggle('mm-outline-temp-hidden', splitOn && this.tempHidden);
    this.host.parentElement?.classList.toggle('mm-outline-split-collapsed', splitOn && !this.tempHidden && this.splitCollapsed);
    this.splitButton?.setAttribute('aria-pressed', String(this.splitMode));
    if (this.canvasButton) this.canvasButton.hidden = this.splitMode;
    if (this.splitButton) this.splitButton.hidden = this.splitMode;
    if (this.edgeToggle) {
      const showToggle = splitOn && !this.tempHidden;
      this.edgeToggle.hidden = !showToggle;
      this.edgeToggle.classList.toggle('is-collapsed', this.splitCollapsed);
      this.edgeToggle.setAttribute('aria-expanded', String(!this.splitCollapsed));
      const label = t(this.splitCollapsed ? 'Expand mind map panel' : 'Collapse mind map panel');
      this.edgeToggle.title = label;
      this.edgeToggle.setAttribute('aria-label', label);
    }
    this.map.emit?.('splitOutlineVisibilityChange', splitOn && !this.tempHidden);
  }

  toggleSplit() {
    this.splitMode = !this.splitMode;
    this.tempHidden = false;
    this.splitCollapsed = false;
    this.syncSplitChrome();
    if (this.splitMode) {
      this.map.refresh();
      const cur = this.map.selectNode;
      if (cur?.isShow()) this.map.centerOnNode(cur);
    }
  }

  setActive(active: boolean) {
    if (!active) {
      this.cancelDrag();
      this.splitMode = false;
    }
    this.active = active;
    this.tempHidden = false;
    this.splitCollapsed = false;
    this.syncSplitChrome();
    if (active) this.render();
  }

  queueRender = () => {
    if (!this.active || this.frame !== undefined) return;
    this.frame = this.win.requestAnimationFrame(() => {
      this.frame = undefined;
      this.render();
    });
  };

  private title(node?: INode) {
    return node?.data.text.trim().split('\n', 1)[0] || t('Empty outline node');
  }

  private select(node: INode) {
    this.map.setSelectedNodes([node], node, false);
    if (this.splitMode) this.map.centerOnNode(node, true);
    this.updateControls();
  }

  private selected() {
    const node = this.map.selectNode;
    return this.rows.has(node) ? node : this.scope || this.map.root;
  }

  private siblingsAllowed(node?: INode) {
    return !!node?.parent && !node.virtualRoot;
  }

  private updateControls() {
    const node = this.selected();
    const history = this.map.exec.history;
    const canUndo = typeof this.map.canUndo === 'function' ? this.map.canUndo() : history.canUndo();
    const canRedo = typeof this.map.canRedo === 'function' ? this.map.canRedo() : history.canRedo();
    const changed = !!this.draft && (this.draft.action === 'edit' ?
      this.input.value !== this.draft.node.data.text : !!this.input.value.trim());
    this.undoButton.disabled = this.fulltextActive || (!canUndo && !changed);
    this.redoButton.disabled = this.fulltextActive || (!canRedo || changed);
    this.fulltextButton.setAttribute('aria-pressed', String(this.fulltextActive));
    this.fulltextButton.disabled = !this.map.root;
    this.childButton.disabled = !node;
    this.siblingButton.disabled = !this.siblingsAllowed(node);
    this.editButton.disabled = !node;
    this.moreButton.disabled = !node || node === this.map.root;
    this.imageButton.disabled = this.composing || !!this.draft?.importingImages;
    this.saveButton.disabled = !!this.draft?.importingImages;
    this.selectionTitle.textContent = node ? this.title(node) : '';
    this.selectionTitle.title = this.selectionTitle.textContent;
    const row = this.rows.get(node)?.element;
    if (row !== this.marked) {
      this.marked?.removeAttribute('aria-current');
      row?.setAttribute('aria-current', 'true');
      this.marked = row;
      if (row && this.isSplitVisible) {
        row.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    }
  }

  private start(action: DraftAction, node = this.selected()) {
    if (!node || this.composing || (action === 'sibling' && !this.siblingsAllowed(node))) return;
    this.select(node);
    this.draft = { action, node };
    this.composerTitle.textContent = t(draftLabels[action]);
    this.input.value = action === 'edit' ? node.data.text : '';
    this.actions.hidden = true;
    this.composer.hidden = false;
    // Focus in the tap handler so mobile WebViews can open the native keyboard.
    this.input.focus({ preventScroll: true });
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
    this.updateControls();
    this.renderDraftImages();
  }

  private closeEditor(focus = false) {
    this.clearDraftImages();
    this.draft = undefined;
    this.composing = false;
    this.composer.hidden = true;
    this.actions.hidden = false;
    this.updateControls();
    if (focus) this.rows.get(this.selected())?.element.focus({ preventScroll: true });
  }

  /** Before navigation, keep a changed draft. A new blank draft is created only on Save. */
  commit(allowEmpty = false): boolean {
    if (!this.draft) return false;
    const { action, node } = this.draft;
    const text = this.input.value;
    this.closeEditor();
    if (this.map.getNodeById(node.getId()) !== node) return false;
    if (action === 'edit') {
      if (text === node.data.text) return false;
      this.map.execute('changeNodeText', { node, text, oldText: node.data.text });
      return true;
    }
    if (!allowEmpty && !text.trim()) return false;
    const parent = action === 'child' ? node : node.parent;
    if (!parent) return false;
    if (!parent.isExpand) parent.expand();
    const index = action === 'sibling' ? parent.children.indexOf(node) + 1 : undefined;
    const created = this.map.execute(action === 'child' ? 'addChildNode' : 'addSiblingNode', { parent, index, text, edit: false });
    if (!created) return false;
    const visible = parent.virtualSource ? parent.children.find(child => child.virtualSource === created) || created : created;
    this.select(visible);
    return true;
  }

  private saveDraft() {
    if (this.composing || this.draft?.importingImages) return;
    this.commit(true);
    this.reveal();
  }

  private queueDraftImages() {
    this.win.clearTimeout(this.draftImageTimer);
    this.draftImageTimer = this.win.setTimeout(() => this.renderDraftImages(), 180);
  }

  private clearDraftImages() {
    this.win.clearTimeout(this.draftImageTimer);
    if (this.draftImageRenderer) this.renderer.removeChild(this.draftImageRenderer);
    this.draftImageRenderer = undefined;
    this.draftImages.hidden = true;
    this.draftImages.replaceChildren();
  }

  private renderDraftImages() {
    this.win.clearTimeout(this.draftImageTimer);
    const text = this.input.value;
    if (!this.draft || !text.includes('![')) {
      this.clearDraftImages();
      return;
    }
    if (this.draftImageRenderer) this.renderer.removeChild(this.draftImageRenderer);
    const renderer = this.draftImageRenderer = this.renderer.addChild(new Component());
    const preview = this.doc.createElement('div');
    void this.renderMarkdown(text, preview, renderer).then(() => {
      if (this.draftImageRenderer !== renderer || this.input.value !== text) return;
      const images = Array.from(preview.querySelectorAll('img'));
      this.draftImages.replaceChildren(...images);
      this.draftImages.hidden = !images.length;
    }).catch(() => {
      if (this.draftImageRenderer === renderer) this.clearDraftImages();
    });
  }

  private pickDraftImages() {
    const draft = this.draft;
    if (!draft || draft.importingImages || this.composing) return;
    const originalText = this.input.value;
    const cursor = this.input.selectionEnd;
    this.view.pickImages(async files => {
      const current = () => this.draft === draft && this.active &&
        this.view.mindmap === this.map && this.map.getNodeById(draft.node.getId()) === draft.node;
      if (!current()) return;
      draft.importingImages = true;
      this.updateControls();
      try {
        const embeds: string[] = [];
        for (const file of files) {
          if (!current()) return;
          embeds.push(await this.view.saveImageAttachment(file));
        }
        if (!current()) return;
        const text = this.input.value;
        const position = text === originalText ? cursor : this.input.selectionEnd;
        const before = position > 0 && text[position - 1] !== '\n' ? '\n' : '';
        const after = position < text.length && text[position] !== '\n' ? '\n' : '';
        this.input.setRangeText(before + embeds.join('\n') + after, position, position, 'end');
        this.renderDraftImages();
      } catch (_) {
        if (current()) new Notice(t('Unable to save image attachment'));
      } finally {
        draft.importingImages = false;
        if (current()) this.updateControls();
      }
    });
  }

  private history(redo: boolean) {
    if (this.composing) return;
    this.commit();
    if (redo) this.map.redo();
    else this.map.undo();
    this.render();
    this.reveal();
  }

  private toggleFullText() {
    if (this.fulltextActive) this.closeFullText(true);
    else this.openFullText();
  }

  private openFullText() {
    if (this.composing || !this.map.root) return;
    this.cancelDrag();
    this.commit();
    this.fulltextOriginal = this.view.getActivePageMarkdown();
    this.fulltextInput.value = this.fulltextOriginal;
    this.fulltextActive = true;
    this.list.hidden = true;
    this.breadcrumb.hidden = true;
    this.footer.hidden = true;
    this.fulltextPanel.hidden = false;
    this.updateControls();
    this.fulltextInput.focus({ preventScroll: true });
    this.fulltextInput.setSelectionRange(0, 0);
  }

  private closeFullText(focus = false) {
    if (!this.fulltextActive) return;
    this.fulltextActive = false;
    this.composing = false;
    this.fulltextPanel.hidden = true;
    this.list.hidden = false;
    this.footer.hidden = false;
    this.render();
    if (focus) this.rows.get(this.selected())?.element.focus({ preventScroll: true });
  }

  private applyFullText() {
    if (this.composing || !this.fulltextActive) return;
    const text = this.fulltextInput.value;
    if (text === this.fulltextOriginal) {
      this.closeFullText(true);
      return;
    }
    const result = this.view.applyFullTextMarkdown(text);
    if (!result.ok) {
      new Notice(result.error || t('Save fail'));
      this.fulltextInput.focus({ preventScroll: true });
      return;
    }
    new Notice(t('Outline applied'));
  }

  private keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && this.drag) {
      this.cancelDrag();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (this.composing || event.isComposing || event.keyCode === 229) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (this.fulltextActive) {
      if (key === 'escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeFullText(true);
      } else if (key === 'enter' && mod) {
        event.preventDefault();
        event.stopPropagation();
        this.applyFullText();
      }
      return;
    }
    if (mod && !event.altKey && (key === 'z' || (key === 'y' && !event.shiftKey))) {
      event.preventDefault();
      event.stopPropagation();
      this.history(key === 'y' || event.shiftKey);
    } else if (this.draft && (key === 'escape' || (key === 'enter' && mod))) {
      event.preventDefault();
      event.stopPropagation();
      if (key === 'escape') this.closeEditor(true);
      else this.saveDraft();
    }
  };

  private focusBranch(node?: INode) {
    this.commit();
    const previous = this.scope;
    this.scope = node;
    if (node || previous) this.select(node || previous);
    this.render();
    if (node) this.list.scrollTop = 0;
    else this.reveal();
  }

  private menu(event: MouseEvent) {
    const node = this.selected();
    if (!node) return;
    const menu = unifyMenu(new Menu(this.view.app));
    if (node !== this.map.root && node !== this.scope) {
      menu.addItem(item => item.setTitle(t('Focus outline branch')).setIcon('list-tree').onClick(() => this.focusBranch(node)));
    }
    if (node.virtualRoot || node.data.summaryRoot || node.parent) {
      menu.addItem(item => item.setTitle(t(node.virtualRoot ? 'Detach virtual branch' : 'Delete outline branch'))
        .setIcon('trash').onClick(() => {
          this.map.deleteSelectedNodes([node]);
          this.render();
          this.reveal();
        }));
    }
    menu.showAtMouseEvent(event);
  }

  private isTreeNode(node?: INode) {
    return !!node && !node.virtualRoot && !node.virtualSource && !node.data.summaryTree;
  }

  private startDrag(target: Element, id: number, x: number, y: number, touch: boolean): OutlineDrag | undefined {
    if (this.drag || !this.active || this.draft || this.composing ||
        target.closest('button, a, input, textarea, select, [contenteditable="true"]')) return;
    const row = target.closest<HTMLElement>('.mm-outline-row');
    const node = row && this.rowNodes.get(row);
    if (!node?.parent || !this.isTreeNode(node)) return;
    return this.drag = { node, row, id, touch, startX: x, startY: y, x, y, moved: false };
  }

  private startTouchDrag = (event: TouchEvent) => {
    if (event.touches.length !== 1) {
      if (this.drag?.touch) this.cancelDrag();
      return;
    }
    const touch = event.changedTouches[0];
    const drag = this.startDrag(event.target as Element, touch.identifier, touch.clientX, touch.clientY, true);
    if (!drag) return;
    // A swipe before this timer belongs to the native scroller.
    drag.holdTimer = this.win.setTimeout(() => {
      drag.holdTimer = undefined;
      drag.row.classList.add('is-dragging');
    }, 300);
  };

  private moveTouchDrag = (event: TouchEvent) => {
    const drag = this.drag;
    if (!drag?.touch) return;
    const touch = Array.from(event.changedTouches).find(touch => touch.identifier === drag.id);
    if (!touch) return;
    if (event.touches.length !== 1 || !event.cancelable ||
        (drag.holdTimer !== undefined && Math.hypot(touch.clientX - drag.startX, touch.clientY - drag.startY) >= 7)) {
      this.cancelDrag();
      return;
    }
    if (drag.holdTimer !== undefined) return;
    event.preventDefault();
    this.moveDrag(drag, touch.clientX, touch.clientY);
  };

  private endTouchDrag = (event: TouchEvent) => {
    const drag = this.drag;
    if (!drag?.touch) return;
    const touch = Array.from(event.changedTouches).find(touch => touch.identifier === drag.id);
    if (!touch) return;
    if (drag.holdTimer === undefined && event.cancelable) event.preventDefault();
    this.endDrag(drag, touch.clientX, touch.clientY);
  };

  private findDrop(drag: OutlineDrag): OutlineDrop | undefined {
    const { x, y } = drag;
    const row = this.doc.elementFromPoint(x, y)?.closest<HTMLElement>('.mm-outline-row');
    if (!row || !this.list.contains(row)) return;
    const node = this.rowNodes.get(row);
    if (!this.isTreeNode(node) || containsNode(drag.node, node)) return;
    const bounds = row.getBoundingClientRect();
    const fraction = (x - bounds.left) / bounds.width;
    const position = fraction < 1 / 3 ? 'top' : fraction > 2 / 3 ? 'bottom' : 'child';
    if (position !== 'child' && !node.parent) return;
    if (drag.node.parent === node.parent && position !== 'child') {
      const siblings = node.parent.children;
      const adjacent = position === 'top' ? -1 : 1;
      if (siblings[siblings.indexOf(node) + adjacent] === drag.node) return;
    }
    if (position === 'child' && node.isExpand && node.children[node.children.length - 1] === drag.node) return;
    return { node, row, position };
  }

  private showDrop(drop?: OutlineDrop) {
    if (this.drop?.row === drop?.row && this.drop?.position === drop?.position) return;
    this.drop?.row.removeAttribute('data-drop-position');
    this.drop = drop;
    if (drop) drop.row.dataset.dropPosition = drop.position;
  }

  private movePointerDrag = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.touch || drag.id !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= 7) {
      this.list.setPointerCapture(event.pointerId);
    }
    this.moveDrag(drag, event.clientX, event.clientY);
  };

  private moveDrag(drag: OutlineDrag, x: number, y: number) {
    drag.x = x;
    drag.y = y;
    if (!drag.moved && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 7) return;
    drag.moved = true;
    drag.row.classList.add('is-dragging');
    this.showDrop(this.findDrop(drag));
    if (this.dragFrame === undefined) this.dragFrame = this.win.requestAnimationFrame(this.scrollDrag);
  }

  private scrollDrag = () => {
    this.dragFrame = undefined;
    const drag = this.drag;
    if (!drag) return;
    const { top, bottom, left, right, height } = this.list.getBoundingClientRect();
    if (drag.x < left || drag.x > right || drag.y < top || drag.y > bottom) return;
    const edge = Math.min(52, height / 4);
    const delta = Math.max(0, drag.y - (bottom - edge)) - Math.max(0, top + edge - drag.y);
    if (!delta) return;
    const previous = this.list.scrollTop;
    this.list.scrollTop += Math.sign(delta) * Math.ceil(Math.abs(delta) / 4);
    if (this.list.scrollTop === previous) return;
    this.showDrop(this.findDrop(drag));
    this.dragFrame = this.win.requestAnimationFrame(this.scrollDrag);
  };

  private endPointerDrag = (event: PointerEvent) => {
    const drag = this.drag;
    if (drag && !drag.touch && drag.id === event.pointerId) this.endDrag(drag, event.clientX, event.clientY);
  };

  private endDrag(drag: OutlineDrag, x: number, y: number) {
    drag.x = x;
    drag.y = y;
    const drop = drag.moved && this.map.getNodeById(drag.node.getId()) === drag.node ? this.findDrop(drag) : undefined;
    this.cancelDrag();
    if (!drop) return;
    this.map.execute('moveNodes', { nodes: [drag.node], dropNode: drop.node, type: drop.position });
    this.reveal(drag.node);
  }

  private cancelPointerDrag = (event: PointerEvent) => {
    if (this.drag && !this.drag.touch && this.drag.id === event.pointerId) this.cancelDrag();
  };

  private cancelDrag = () => {
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    this.win.clearTimeout(drag.holdTimer);
    if (this.dragFrame !== undefined) this.win.cancelAnimationFrame(this.dragFrame);
    this.dragFrame = undefined;
    this.showDrop();
    drag.row.classList.remove('is-dragging');
    if (!drag.touch && this.list.hasPointerCapture(drag.id)) this.list.releasePointerCapture(drag.id);
  };

  private createRow(node: INode): Row {
    const element = this.doc.createElement('article');
    element.className = 'mm-outline-row';
    element.dataset.nodeId = node.getId();
    this.rowNodes.set(element, node);
    element.tabIndex = 0;
    const level = this.make('span', 'mm-outline-level', element);
    level.setAttribute('role', 'img');
    const marker = this.button(element, 'fold', 'Collapse node', () => {
      this.commit();
      this.map.execute(node.isExpand ? 'collapseNode' : 'expandNode', { node });
      this.render();
    });
    const content = this.make('div', 'mm-outline-content', element);
    const caption = this.make('span', 'mm-outline-caption', content);
    const preview = this.make('div', 'mm-outline-preview', content);
    if (node.parent && this.isTreeNode(node)) {
      element.classList.add('is-movable');
      element.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' || event.button !== 0 || !event.isPrimary) return;
        if (this.startDrag(event.target as Element, event.pointerId, event.clientX, event.clientY, false)) event.preventDefault();
      });
    }
    element.addEventListener('click', event => {
      const target = event.target as Element;
      const anchor = target.closest('a.internal-link');
      const path = this.view.file?.path;
      if (anchor && path) {
        const link = anchor.getAttribute('data-href') || anchor.getAttribute('href');
        if (!link) return;
        event.preventDefault();
        event.stopPropagation();
        this.commit();
        void this.view.app.workspace.openLinkText(link, path, event.ctrlKey || event.metaKey);
      } else if (!target.closest('button, a, input') && !this.win.getSelection()?.toString()) {
        this.commit();
        this.select(node);
      }
    });
    element.addEventListener('keydown', event => {
      if (event.target !== element || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      this.commit();
      this.select(node);
    });
    return { element, marker, level, caption, preview };
  }

  private updatePreview(row: Row, node: INode) {
    const text = node.data.text;
    if (row.text === text) return;
    row.text = text;
    if (row.renderer) this.renderer.removeChild(row.renderer);
    const preview = this.doc.createElement('div');
    preview.className = row.preview.className;
    row.preview.replaceWith(preview);
    row.preview = preview;
    const renderPlain = () => { preview.textContent = text || t('Empty outline node'); };
    preview.classList.toggle('is-empty', !text.trim());
    if (!text.trim()) {
      renderPlain();
      row.renderer = undefined;
      return;
    }
    row.renderer = this.renderer.addChild(new Component());
    void this.renderMarkdown(text, preview, row.renderer).catch(renderPlain);
  }

  private async renderMarkdown(text: string, container: HTMLElement, renderer: Component) {
    const sourcePath = this.view.file?.path || this.map.path || '';
    await MarkdownRenderer.renderMarkdown(text, container, sourcePath, renderer);
    enhanceInlineCodeCopy?.(container);
    this.view.renderImageEmbeds(container, sourcePath);
  }

  render() {
    if (!this.active || !this.map.root || this.fulltextActive) return;
    if (this.scope && this.map.getNodeById(this.scope.getId()) !== this.scope) this.scope = undefined;
    this.breadcrumb.hidden = !this.scope;
    this.scopeTitle.textContent = this.scope ? this.title(this.scope) : '';

    // A graft is projected under its target and a summary follows its last member.
    const grafts = new Map<INode, INode[]>();
    for (const { target, node } of this.map.grafts?.roots || []) {
      const list = grafts.get(target) || [];
      list.push(node);
      grafts.set(target, list);
    }
    const summaries = new Map<INode, INode[]>();
    const items = this.map.summaries?.items;
    if (items?.length) {
      const originals = new Map<string, INode>();
      this.map.traverseDF((node: INode) => originals.set(node.getId(), node));
      for (const summary of items) {
        if (summary.invalid) continue;
        const members: INode[] = summary.memberIds.map((id: string) => originals.get(id));
        if (!members.length || members.some(member => !member?.parent)) continue;
        const last = members.reduce((a, b) => a.getIndex() > b.getIndex() ? a : b);
        const list = summaries.get(last) || [];
        list.push(summary.root);
        summaries.set(last, list);
      }
    }

    const visible = new Set<INode>();
    const stack = [{ node: this.scope || this.map.root, depth: 0 }];
    let position = this.list.firstChild;
    while (stack.length) {
      const { node, depth } = stack.pop();
      visible.add(node);
      const row = this.rows.get(node) || this.createRow(node);
      this.rows.set(node, row);
      row.element.style.setProperty('--mm-outline-depth', String(Math.min(depth, 4)));
      row.element.classList.toggle('is-root', depth === 0);
      const kind = node.data.summaryRoot ? t('Outline summary') : node.virtualRoot ? t('Outline virtual branch') : '';
      // Once text indentation stops, step the level marker across the existing gutter.
      row.level.hidden = depth < 4;
      if (!row.level.hidden) {
        row.level.textContent = String(depth + 1);
        row.level.setAttribute('aria-label', `${t('Outline level')} ${depth + 1}`);
        row.level.style.setProperty('--mm-step', String(Math.min(depth - 4, 6)));
      }
      row.caption.textContent = kind;
      row.caption.hidden = !row.caption.textContent;
      if (row.element !== position) this.list.insertBefore(row.element, position);
      position = row.element.nextSibling;
      this.updatePreview(row, node);

      const children = [...node.children, ...(grafts.get(node) || [])];
      const label = t(node.isExpand ? 'Collapse node' : 'Expand node');
      row.marker.disabled = !children.length;
      row.marker.title = children.length ? label : '';
      row.marker.setAttribute('aria-label', label);
      row.marker.setAttribute('aria-expanded', String(!!children.length && node.isExpand));
      if (!node.isExpand) continue;
      for (let index = children.length - 1; index >= 0; index--) {
        const child = children[index];
        const after = summaries.get(child) || [];
        for (let i = after.length - 1; i >= 0; i--) stack.push({ node: after[i], depth: depth + 1 });
        stack.push({ node: child, depth: depth + 1 });
      }
    }
    for (const [node, row] of this.rows) {
      if (visible.has(node)) continue;
      if (node === this.drag?.node) this.cancelDrag();
      if (row.renderer) this.renderer.removeChild(row.renderer);
      row.element.remove();
      this.rows.delete(node);
    }
    this.updateControls();
  }

  reveal(node = this.map.selectNode, block: ScrollLogicalPosition = 'nearest') {
    if (!this.active || !this.map.root) return;
    this.render();
    if (node && this.scope && !this.rows.has(node)) {
      this.scope = undefined;
      this.render();
    }
    const target = node || this.selected();
    const row = this.rows.get(target);
    if (row) {
      if (row.element !== this.marked) {
        this.marked?.removeAttribute('aria-current');
        row.element.setAttribute('aria-current', 'true');
        this.marked = row.element;
      }
      row.element.scrollIntoView?.({ block, inline: 'nearest', behavior: block === 'center' ? 'smooth' : 'auto' });
    }
  }

  destroy() {
    this.endResize();
    this.clearDraftImages();
    this.win.removeEventListener('blur', this.cancelDrag);
    if (this.frame !== undefined) this.win.cancelAnimationFrame(this.frame);
    this.map.off('toolbarChange', this.queueRender);
    this.map.off('canvasBlankClick', this.handleCanvasBlankClick);
    this.map.off('nodeSelectClick', this.handleCanvasNodeClick);
    this.view.removeChild(this.renderer);
    this.setActive(false);
    this.edgeToggle?.remove();
    this.element.remove();
  }
}
