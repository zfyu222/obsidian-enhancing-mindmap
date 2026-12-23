import MindMap from './mindmap';
import { t } from '../lang/helpers';
import {
  ICON_CATEGORIES,
  ICON_COLOR_SWATCHES,
  VECTOR_ICONS,
  EMOJI_GROUPS,
  NodeIconEntry,
  toggleNodeIcon,
} from './node-icons';

/** Tencent-Docs style right icon & emoji drawer. */
export default class MindMapIconPanel {
  element: HTMLElement;
  private doc: Document;
  private activeTab: 'icon' | 'emoji' = 'icon';
  private selectedColor = '';
  private iconTabBtn!: HTMLButtonElement;
  private emojiTabBtn!: HTMLButtonElement;
  private iconPane!: HTMLElement;
  private emojiPane!: HTMLElement;
  private swatchButtons: HTMLButtonElement[] = [];
  private iconButtons = new Map<string, HTMLButtonElement>();
  private edgeToggle?: HTMLButtonElement;

  constructor(private map: MindMap, host: HTMLElement, private mobile = false) {
    this.doc = host.ownerDocument;
    this.element = this.doc.createElement('aside');
    this.element.className = 'mm-icon-panel' + (mobile ? ' mm-mobile-panel' : '');
    this.element.setAttribute('aria-label', t('Icon panel'));
    this.element.hidden = true;

    if (!mobile) {
      this.edgeToggle = this.doc.createElement('button');
      this.edgeToggle.type = 'button';
      this.edgeToggle.className = 'mm-panel-edge-toggle mm-icon-edge-toggle';
      this.edgeToggle.innerHTML = '<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true"><path d="M2 1.5L8.5 7L2 12.5Z" fill="currentColor"/></svg>';
      this.edgeToggle.hidden = true;
      this.edgeToggle.addEventListener('mousedown', e => e.preventDefault());
      this.edgeToggle.addEventListener('click', () => this.hide());
      host.appendChild(this.edgeToggle);
    } else {
      const handle = this.doc.createElement('button');
      handle.type = 'button';
      handle.className = 'mm-mobile-sheet-handle';
      handle.setAttribute('aria-label', t('Icon panel'));
      handle.addEventListener('click', () => this.element.classList.toggle('is-expanded'));
      this.element.appendChild(handle);
    }

    const header = this.doc.createElement('div');
    header.className = 'mm-drawer-header';
    const title = this.doc.createElement('h3');
    title.textContent = t('Icons');
    const close = this.doc.createElement('button');
    close.type = 'button';
    close.className = 'mm-drawer-close';
    close.textContent = '×';
    close.addEventListener('click', () => this.hide());
    header.append(title, close);
    this.element.appendChild(header);

    const tabs = this.doc.createElement('div');
    tabs.className = 'mm-segmented-tabs';
    this.iconTabBtn = this.makeTab(t('Icons'), 'icon');
    this.emojiTabBtn = this.makeTab(t('Emoji'), 'emoji');
    tabs.append(this.iconTabBtn, this.emojiTabBtn);
    this.element.appendChild(tabs);

    const body = this.doc.createElement('div');
    body.className = 'mm-drawer-body';
    this.iconPane = this.buildIconPane();
    this.emojiPane = this.buildEmojiPane();
    this.emojiPane.hidden = true;
    body.append(this.iconPane, this.emojiPane);
    this.element.appendChild(body);

    host.appendChild(this.element);
    this.map.on('toolbarChange', this.syncSelection);
    this.map.on('mindMapChange', this.syncSelection);
    this.map.on('canvasBlankClick', this.hide);
    this.syncSelection();
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  open(tab: 'icon' | 'emoji' = 'icon') {
    this.map.view?.panel?.hide?.();
    this.switchTab(tab);
    this.element.hidden = false;
    if (this.edgeToggle) this.edgeToggle.hidden = false;
    this.syncSelection();
    this.map.emit?.('iconPanelVisibilityChange', true);
  }

  hide = () => {
    if (this.element.hidden) return;
    this.element.classList.remove('is-expanded');
    this.element.hidden = true;
    if (this.edgeToggle) this.edgeToggle.hidden = true;
    this.map.emit?.('iconPanelVisibilityChange', false);
  };

  toggle(tab: 'icon' | 'emoji' = 'icon') {
    if (this.isOpen && this.activeTab === tab) this.hide();
    else this.open(tab);
  }

  private makeTab(label: string, tab: 'icon' | 'emoji'): HTMLButtonElement {
    const btn = this.doc.createElement('button');
    btn.type = 'button';
    btn.className = 'mm-segmented-tab' + (this.activeTab === tab ? ' is-active' : '');
    btn.textContent = label;
    btn.addEventListener('mousedown', e => e.preventDefault());
    btn.addEventListener('click', () => this.switchTab(tab));
    return btn;
  }

  private switchTab(tab: 'icon' | 'emoji') {
    this.activeTab = tab;
    this.iconTabBtn.classList.toggle('is-active', tab === 'icon');
    this.emojiTabBtn.classList.toggle('is-active', tab === 'emoji');
    this.iconPane.hidden = tab !== 'icon';
    this.emojiPane.hidden = tab !== 'emoji';
  }

  private buildIconPane(): HTMLElement {
    const pane = this.doc.createElement('div');
    pane.className = 'mm-icon-pane';

    // Color swatch bar (9 colors + default multi-color reset)
    const colorSection = this.doc.createElement('div');
    colorSection.className = 'mm-icon-section';
    const colorLabel = this.doc.createElement('div');
    colorLabel.className = 'mm-icon-section-title';
    colorLabel.textContent = t('Color');
    const swatchRow = this.doc.createElement('div');
    swatchRow.className = 'mm-icon-color-row';
    for (const hex of ICON_COLOR_SWATCHES) {
      const btn = this.doc.createElement('button');
      btn.type = 'button';
      btn.className = 'mm-icon-color-swatch';
      btn.style.backgroundColor = hex;
      btn.dataset.color = hex;
      btn.title = hex;
      btn.setAttribute('aria-label', hex);
      btn.addEventListener('mousedown', e => e.preventDefault());
      btn.addEventListener('click', () => this.setColor(hex));
      swatchRow.appendChild(btn);
      this.swatchButtons.push(btn);
    }
    const resetBtn = this.doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'mm-icon-color-swatch mm-icon-color-default is-active';
    resetBtn.dataset.color = '';
    resetBtn.title = t('Default color');
    resetBtn.setAttribute('aria-label', t('Default color'));
    resetBtn.addEventListener('mousedown', e => e.preventDefault());
    resetBtn.addEventListener('click', () => this.setColor(''));
    swatchRow.appendChild(resetBtn);
    this.swatchButtons.push(resetBtn);
    colorSection.append(colorLabel, swatchRow);
    pane.appendChild(colorSection);

    // 7 categories matching Tencent Docs
    for (const cat of ICON_CATEGORIES) {
      const section = this.doc.createElement('div');
      section.className = 'mm-icon-section';
      const title = this.doc.createElement('div');
      title.className = 'mm-icon-section-title';
      title.textContent = t(cat.titleKey as any);
      const grid = this.doc.createElement('div');
      grid.className = 'mm-icon-grid';
      const items = VECTOR_ICONS.filter(i => i.category === cat.id);
      for (const def of items) {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = 'mm-icon-item';
        btn.dataset.iconId = def.id;
        btn.title = def.label;
        btn.setAttribute('aria-label', def.label);
        btn.innerHTML = def.svg(def.defaultColor);
        btn.addEventListener('mousedown', e => e.preventDefault());
        btn.addEventListener('click', () => this.applyVectorIcon(def.id));
        grid.appendChild(btn);
        this.iconButtons.set(def.id, btn);
      }
      section.append(title, grid);
      pane.appendChild(section);
    }
    return pane;
  }

  private buildEmojiPane(): HTMLElement {
    const pane = this.doc.createElement('div');
    pane.className = 'mm-emoji-pane';
    for (const group of EMOJI_GROUPS) {
      const section = this.doc.createElement('div');
      section.className = 'mm-icon-section';
      const title = this.doc.createElement('div');
      title.className = 'mm-icon-section-title';
      title.textContent = t(group.titleKey as any);
      const grid = this.doc.createElement('div');
      grid.className = 'mm-icon-grid';
      for (const emoji of group.items) {
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = 'mm-icon-item mm-emoji-item';
        btn.textContent = emoji;
        btn.title = emoji;
        btn.addEventListener('mousedown', e => e.preventDefault());
        btn.addEventListener('click', () => this.insertEmoji(emoji));
        grid.appendChild(btn);
      }
      section.append(title, grid);
      pane.appendChild(section);
    }
    return pane;
  }

  private setColor(hex: string) {
    this.selectedColor = hex;
    for (const btn of this.swatchButtons) {
      btn.classList.toggle('is-active', (btn.dataset.color || '') === hex);
    }
    for (const def of VECTOR_ICONS) {
      const btn = this.iconButtons.get(def.id);
      if (btn) btn.innerHTML = def.svg(hex || def.defaultColor);
    }
  }

  private applyVectorIcon(id: string) {
    if (this.map.isComposing) return;
    const nodes = this.map.getSelectedNodes();
    if (!nodes.length) return;
    const color = this.selectedColor || undefined;
    const entries: Array<{ node: any; oldIcons?: NodeIconEntry[]; newIcons?: NodeIconEntry[] }> = [];
    for (const rawNode of nodes) {
      const node = this.map.grafts?.original(rawNode) || rawNode;
      if (entries.some(e => e.node === node)) continue;
      const before = node.data.icons ? node.data.icons.map((i: NodeIconEntry) => ({ ...i })) : undefined;
      const next = toggleNodeIcon(before, id, color);
      entries.push({ node, oldIcons: before, newIcons: next.length ? next : undefined });
    }
    if (!entries.length) return;
    this.map.finishEditingForHistory();
    this.map.execute('setNodeIcons', { iconChanges: entries });
    this.syncSelection();
    this.map.focusAfterHistory();
  }

  private insertEmoji(emoji: string) {
    if (this.map.isComposing) return;
    const node = this.map.editNode || this.map.selectNode;
    if (!node) return;
    if (node.data.isEdit && node.contentEl) {
      const doc = node.contentEl.ownerDocument;
      if (typeof doc.execCommand === 'function') {
        doc.execCommand('insertText', false, emoji);
      } else {
        node.contentEl.innerText = `${node.contentEl.innerText || ''}${emoji}`;
      }
      return;
    }
    const target = this.map.grafts?.original(node) || node;
    const oldText = String(target.data.text || '');
    const nextText = oldText ? `${emoji} ${oldText}` : emoji;
    this.map.execute('changeNodeText', { node: target, oldText, text: nextText });
    this.map.focusAfterHistory();
  }

  syncSelection = () => {
    const nodes = this.map.root ? this.map.getSelectedNodes() : [];
    const activeIds = new Set<string>();
    if (nodes.length === 1) {
      const node = this.map.grafts?.original(nodes[0]) || nodes[0];
      (node.data.icons || []).forEach((i: NodeIconEntry) => activeIds.add(i.id));
    }
    for (const [id, btn] of this.iconButtons) {
      btn.classList.toggle('is-selected', activeIds.has(id));
      btn.disabled = !nodes.length;
    }
  };

  destroy() {
    this.map.off('toolbarChange', this.syncSelection);
    this.map.off('mindMapChange', this.syncSelection);
    this.map.off('canvasBlankClick', this.hide);
    this.edgeToggle?.remove();
    this.element.remove();
  }
}
