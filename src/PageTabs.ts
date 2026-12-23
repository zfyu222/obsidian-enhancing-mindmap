import { Menu } from 'obsidian';
import { t } from './lang/helpers';
import type { MindMapView } from './MindMapView';

/**
 * Tencent-Docs style single-row bottom-left page bar:
 * [+] [All Canvases ⧉] | 画布1 ▾ | 画布2 ▾ | ...
 */
export default class PageTabs {
  element: HTMLElement;
  private doc: Document;
  private list: HTMLElement;
  private allBtn: HTMLButtonElement | null = null;
  private allPopover: HTMLElement | null = null;
  private prev: HTMLButtonElement | null = null;
  private next: HTMLButtonElement | null = null;
  private renaming = '';

  constructor(private view: MindMapView, host: HTMLElement, after?: HTMLElement | null) {
    this.doc = host.ownerDocument;
    this.element = this.doc.createElement('div');
    this.element.className = 'mm-pages';
    this.element.setAttribute('aria-label', t('Mind map pages'));
    this.element.addEventListener('contextmenu', event => {
      if ((event.target as Element)?.closest('button, input')) return;
      event.preventDefault();
      this.view.addPage();
    });
    if (after?.parentNode === host) host.insertBefore(this.element, after.nextSibling);
    else host.appendChild(this.element);
    this.render();
  }

  render() {
    this.closeAllPopover();
    const active = this.view.activePageId;
    this.element.textContent = '';

    // 1. Left utility buttons: [+] New canvas & [⧉] All canvases (inline on the exact same row!)
    const tools = this.doc.createElement('div');
    tools.className = 'mm-page-tools';

    const addBtn = this.doc.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mm-page-icon-btn mm-page-add';
    addBtn.innerHTML =
      '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">' +
      '<path d="M10 4v12M4 10h12"/>' +
      '</svg>';
    addBtn.title = t('New page');
    addBtn.setAttribute('aria-label', t('New page'));
    addBtn.addEventListener('click', () => this.view.addPage());

    this.allBtn = this.doc.createElement('button');
    this.allBtn.type = 'button';
    this.allBtn.className = 'mm-page-icon-btn mm-page-all';
    this.allBtn.innerHTML =
      '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="m10 3.2 6.8 3.8L10 10.8 3.2 7 10 3.2Z"/>' +
      '<path d="m3.2 10.8 6.8 3.8 6.8-3.8"/>' +
      '<path d="m3.2 14.2 6.8 3.6 6.8-3.6"/>' +
      '</svg>';
    this.allBtn.title = t('All canvases');
    this.allBtn.setAttribute('aria-label', t('All canvases'));
    this.allBtn.setAttribute('aria-haspopup', 'menu');
    this.allBtn.setAttribute('aria-expanded', 'false');
    this.allBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.toggleAllPopover();
    });

    tools.append(addBtn, this.allBtn);
    this.element.appendChild(tools);

    // 2. Inline tabs row: 画布1 ▾ | 画布2 ▾ | ...
    this.list = this.doc.createElement('div');
    this.list.className = 'mm-page-list';
    this.list.setAttribute('role', 'tablist');
    this.list.setAttribute('aria-label', t('Mind map pages'));
    this.list.addEventListener('scroll', () => this.updateScroll());
    this.element.appendChild(this.list);

    this.view.pages.forEach(page => {
      if (this.renaming === page.meta.id) {
        const input = this.doc.createElement('input');
        input.className = 'mm-page-name';
        input.value = page.meta.name;
        input.setAttribute('aria-label', t('Rename page'));
        input.addEventListener('keydown', event => {
          event.stopPropagation();
          if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
          else if (event.key === 'Escape') { event.preventDefault(); this.renaming = ''; this.render(); }
        });
        input.addEventListener('blur', () => {
          if (this.renaming !== page.meta.id) return;
          const value = input.value;
          this.renaming = '';
          this.view.renamePage(page.meta.id, value);
          this.render();
        });
        this.list.appendChild(input);
        setTimeout(() => { input.focus(); input.select(); }, 0);
        return;
      }

      const isActive = page.meta.id === active;
      const tab = this.doc.createElement('button');
      tab.type = 'button';
      tab.className = 'mm-page-tab' + (isActive ? ' is-active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(isActive));
      tab.setAttribute('data-page-id', page.meta.id);
      tab.title = page.meta.name;

      const label = this.doc.createElement('span');
      label.className = 'mm-page-tab-label';
      label.textContent = page.meta.name;

      const caret = this.doc.createElement('span');
      caret.className = 'mm-page-tab-caret';
      caret.textContent = '▾';
      caret.setAttribute('aria-hidden', 'true');
      caret.addEventListener('click', event => {
        event.stopPropagation();
        if (this.renaming) return;
        this.menu(page.meta.id).showAtMouseEvent(event);
      });

      tab.append(label, caret);
      tab.addEventListener('click', event => {
        if (this.renaming) return;
        if (isActive) this.menu(page.meta.id).showAtMouseEvent(event);
        else this.view.setActivePage(page.meta.id);
      });
      tab.addEventListener('dblclick', event => { event.preventDefault(); this.startRename(page.meta.id); });
      tab.addEventListener('contextmenu', event => {
        event.preventDefault();
        this.menu(page.meta.id).showAtMouseEvent(event);
      });
      this.list.appendChild(tab);
      if (isActive) setTimeout(() => this.reveal(tab), 0);
    });

    // 3. Overflow scroll chevrons (only shown when tabs overflow horizontally)
    const controls = this.doc.createElement('div');
    controls.className = 'mm-page-controls';
    this.prev = this.scrollButton('‹', 'Scroll pages left', -1);
    this.next = this.scrollButton('›', 'Scroll pages right', 1);
    controls.append(this.prev, this.next);
    this.element.appendChild(controls);

    setTimeout(() => this.updateScroll(), 0);
  }

  private toggleAllPopover() {
    if (this.allPopover) {
      this.closeAllPopover();
      return;
    }
    const pop = this.doc.createElement('div');
    pop.className = 'mm-all-pages-popover';
    pop.setAttribute('role', 'menu');

    const header = this.doc.createElement('div');
    header.className = 'mm-all-pages-header';
    const title = this.doc.createElement('span');
    title.textContent = `${t('All canvases')} (${this.view.pages.length})`;
    header.appendChild(title);
    pop.appendChild(header);

    const list = this.doc.createElement('div');
    list.className = 'mm-all-pages-list';
    const active = this.view.activePageId;
    this.view.pages.forEach((page, idx) => {
      const row = this.doc.createElement('button');
      row.type = 'button';
      row.className = 'mm-all-pages-item' + (page.meta.id === active ? ' is-active' : '');
      const indexBadge = this.doc.createElement('span');
      indexBadge.className = 'mm-all-pages-idx';
      indexBadge.textContent = String(idx + 1);
      const nameEl = this.doc.createElement('span');
      nameEl.className = 'mm-all-pages-name';
      nameEl.textContent = page.meta.name;
      row.append(indexBadge, nameEl);
      if (page.meta.id === active) {
        const check = this.doc.createElement('span');
        check.className = 'mm-all-pages-check';
        check.textContent = '✓';
        row.appendChild(check);
      }
      row.addEventListener('click', () => {
        this.closeAllPopover();
        this.view.setActivePage(page.meta.id);
      });
      row.addEventListener('contextmenu', event => {
        event.preventDefault();
        this.closeAllPopover();
        this.menu(page.meta.id).showAtMouseEvent(event);
      });
      list.appendChild(row);
    });
    pop.appendChild(list);

    const footer = this.doc.createElement('button');
    footer.type = 'button';
    footer.className = 'mm-all-pages-add';
    footer.textContent = `+ ${t('New page')}`;
    footer.addEventListener('click', () => {
      this.closeAllPopover();
      this.view.addPage();
    });
    pop.appendChild(footer);

    this.element.appendChild(pop);
    this.allPopover = pop;
    this.allBtn?.setAttribute('aria-expanded', 'true');
    this.doc.addEventListener('mousedown', this.onDocDown, true);
    this.doc.addEventListener('keydown', this.onDocKey, true);
  }

  private onDocDown = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (target && (this.allPopover?.contains(target) || this.allBtn?.contains(target))) return;
    this.closeAllPopover();
  };

  private onDocKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closeAllPopover();
    }
  };

  private closeAllPopover() {
    this.doc.removeEventListener('mousedown', this.onDocDown, true);
    this.doc.removeEventListener('keydown', this.onDocKey, true);
    this.allPopover?.remove();
    this.allPopover = null;
    this.allBtn?.setAttribute('aria-expanded', 'false');
  }

  private scrollButton(label: string, title: string, direction: number): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = 'mm-page-scroll';
    button.textContent = label;
    button.title = t(title as any);
    button.setAttribute('aria-label', t(title as any));
    button.addEventListener('click', () => {
      this.list.scrollBy({ left: direction * Math.max(120, Math.round(this.list.clientWidth * 0.6)), behavior: 'smooth' });
    });
    return button;
  }

  private updateScroll() {
    if (!this.list) return;
    const remaining = this.list.scrollWidth - this.list.clientWidth;
    if (this.prev) this.prev.disabled = this.list.scrollLeft <= 1;
    if (this.next) this.next.disabled = remaining <= 1 || this.list.scrollLeft >= remaining - 1;
    this.element.classList.toggle('is-scrollable', remaining > 1);
  }

  private startRename(id: string) {
    this.renaming = id;
    this.render();
  }

  private menu(id: string): Menu {
    const menu = new Menu((this.view as any).app);
    menu.addItem(item => item.setTitle(t('New page')).setIcon('plus').onClick(() => this.view.addPage()));
    menu.addItem(item => item.setTitle(t('Rename page')).setIcon('pencil').onClick(() => this.startRename(id)));
    menu.addItem(item => item.setTitle(t('Delete page')).setIcon('trash').onClick(() => this.view.deletePage(id)));
    return menu;
  }

  private reveal(tab: HTMLElement) {
    if (!this.list) return;
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < this.list.scrollLeft) this.list.scrollLeft = left;
    else if (right > this.list.scrollLeft + this.list.clientWidth) this.list.scrollLeft = right - this.list.clientWidth;
    this.updateScroll();
  }

  destroy() {
    this.closeAllPopover();
    this.element.remove();
  }
}
