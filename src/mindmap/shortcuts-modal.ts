import { t } from '../lang/helpers';

export interface ShortcutItem {
  keys: string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export function isMacPlatform(doc?: Document): boolean {
  const nav = doc?.defaultView?.navigator || (typeof navigator !== 'undefined' ? navigator : undefined);
  return /mac|iphone|ipad|ipod/i.test(nav?.platform || nav?.userAgent || '');
}

export function buildShortcutGroups(mac: boolean): ShortcutGroup[] {
  const mod = mac ? '⌘' : 'Ctrl';
  const alt = mac ? '⌥' : 'Alt';
  return [
    {
      title: t('Shortcut group nodes'),
      items: [
        { keys: ['Tab'], label: t('Add child') },
        { keys: ['Enter'], label: t('Add sibling') },
        { keys: ['Shift', 'Enter'], label: t('Insert sibling above / newline while editing') },
        { keys: ['Shift', 'Tab'], label: t('Insert parent node') },
        { keys: ['F2', 'Space'], label: t('Edit node') },
        { keys: ['Delete'], label: t('Delete nodes') },
        { keys: [alt, '↑ / ↓'], label: t('Move sibling up / down') },
      ],
    },
    {
      title: t('Shortcut group view'),
      items: [
        { keys: [mod, 'F'], label: t('Find in map') },
        { keys: [mod, 'H'], label: t('Find and replace in map') },
        { keys: [mod, '/'], label: t('Toggle collapse branch') },
        { keys: [alt, '1–9'], label: t('Expand to level N') },
        { keys: ['Shift', '1'], label: t('Fit map to viewport') },
        { keys: ['Home'], label: t('Center map') },
        { keys: [mod, '+ / - / 0'], label: t('Zoom in / out / reset') },
        { keys: ['Space + Drag'], label: t('Pan canvas') },
      ],
    },
    {
      title: t('Shortcut group edit'),
      items: [
        { keys: [mod, 'C / X / V'], label: t('Copy / cut / paste branch') },
        { keys: [mod, 'A'], label: t('Select all visible nodes') },
        { keys: [mod, 'Z'], label: t('Undo') },
        { keys: [mod, mac ? '⇧Z' : 'Y'], label: t('Redo') },
        { keys: ['?'], label: t('Keyboard shortcuts') },
      ],
    },
  ];
}

export default class ShortcutsModal {
  private backdrop: HTMLElement | null = null;
  private doc: Document;

  constructor(private host: HTMLElement, private onClose?: () => void) {
    this.doc = host.ownerDocument;
  }

  get isOpen(): boolean {
    return !!this.backdrop;
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    if (this.backdrop) return;
    const backdrop = this.doc.createElement('div');
    backdrop.className = 'mm-shortcuts-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', t('Keyboard shortcuts'));

    const card = this.doc.createElement('div');
    card.className = 'mm-shortcuts-modal';
    const header = this.doc.createElement('div');
    header.className = 'mm-shortcuts-header';
    const title = this.doc.createElement('h3');
    title.textContent = t('Keyboard shortcuts');
    const closeBtn = this.doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mm-shortcuts-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', t('Close'));
    closeBtn.addEventListener('click', () => this.close());
    header.append(title, closeBtn);
    card.appendChild(header);

    const grid = this.doc.createElement('div');
    grid.className = 'mm-shortcuts-grid';
    for (const group of buildShortcutGroups(isMacPlatform(this.doc))) {
      const section = this.doc.createElement('section');
      section.className = 'mm-shortcuts-section';
      const h4 = this.doc.createElement('h4');
      h4.textContent = group.title;
      section.appendChild(h4);
      const list = this.doc.createElement('div');
      list.className = 'mm-shortcuts-list';
      for (const item of group.items) {
        const row = this.doc.createElement('div');
        row.className = 'mm-shortcuts-row';
        const desc = this.doc.createElement('span');
        desc.className = 'mm-shortcuts-desc';
        desc.textContent = item.label;
        const kbdWrap = this.doc.createElement('span');
        kbdWrap.className = 'mm-shortcuts-keys';
        item.keys.forEach((key, idx) => {
          if (idx > 0) {
            const sep = this.doc.createElement('span');
            sep.className = 'mm-shortcuts-sep';
            sep.textContent = '+';
            kbdWrap.appendChild(sep);
          }
          const kbd = this.doc.createElement('kbd');
          kbd.textContent = key;
          kbdWrap.appendChild(kbd);
        });
        row.append(desc, kbdWrap);
        list.appendChild(row);
      }
      section.appendChild(list);
      grid.appendChild(section);
    }
    card.appendChild(grid);
    backdrop.appendChild(card);

    backdrop.addEventListener('mousedown', event => {
      if (event.target === backdrop) this.close();
    });
    this.doc.addEventListener('keydown', this.handleKeydown, true);
    this.host.appendChild(backdrop);
    this.backdrop = backdrop;
    closeBtn.focus({ preventScroll: true });
  }

  private handleKeydown = (event: KeyboardEvent) => {
    if (!this.backdrop) return;
    if (event.key === 'Escape' || event.key === '?') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  };

  close() {
    if (!this.backdrop) return;
    this.doc.removeEventListener('keydown', this.handleKeydown, true);
    this.backdrop.remove();
    this.backdrop = null;
    this.onClose?.();
  }

  destroy() {
    this.close();
  }
}
