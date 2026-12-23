import { Menu } from 'obsidian';
import { t } from './lang/helpers';
import type { MindMapView } from './MindMapView';
import { unifyMenu } from './mindmap/unified-menu';
import { dropIndex } from './pages/model';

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
  private resizeObserver: ResizeObserver | null = null;
  private layoutRef: any = null;
  private dragActive = false;
  private dragCleanup: (() => void) | null = null;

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
    this.watchStatusBar();
  }

  /**
   * Obsidian's status bar floats over the bottom-right corner of the workspace and would
   * cover the right end of the page tab row. Reserve exactly the overlapped width as
   * right padding so tabs stay fully visible and scroll instead of hiding behind it.
   */
  private watchStatusBar() {
    const win = this.doc.defaultView;
    if (!win) return;
    const sync = () => this.syncStatusBarInset();
    win.addEventListener('resize', sync);
    this.onWinResize = sync;
    if (typeof win.ResizeObserver === 'function') {
      this.resizeObserver = new win.ResizeObserver(sync);
      this.resizeObserver.observe(this.element);
      const bar = this.doc.querySelector('.status-bar');
      if (bar) this.resizeObserver.observe(bar);
    }
    const workspace = (this.view as any).app?.workspace;
    if (workspace?.on) this.layoutRef = workspace.on('layout-change', () => setTimeout(sync, 0));
    setTimeout(sync, 0);
  }

  private onWinResize: (() => void) | null = null;

  private syncStatusBarInset() {
    const bar = this.doc.querySelector('.status-bar') as HTMLElement | null;
    let inset = 0;
    if (bar && this.element.isConnected) {
      const b = bar.getBoundingClientRect();
      const p = this.element.getBoundingClientRect();
      const overlapsVertically = b.height > 0 && b.width > 0 && b.bottom > p.top && b.top < p.bottom;
      const overlapsHorizontally = b.left < p.right && b.right > p.left;
      if (overlapsVertically && overlapsHorizontally) {
        inset = Math.max(0, Math.min(p.right - b.left, p.width * 0.6));
      }
    }
    this.element.style.setProperty('--mm-pages-inset', inset ? `${Math.ceil(inset)}px` : '0px');
    this.updateScroll();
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
      tab.addEventListener('pointerdown', event => this.beginPress(event, tab, page.meta.id));
      tab.addEventListener('click', event => {
        if (this.renaming || this.dragActive) return;
        if (isActive) this.menu(page.meta.id).showAtMouseEvent(event);
        else this.view.setActivePage(page.meta.id);
      });
      tab.addEventListener('dblclick', event => { event.preventDefault(); this.startRename(page.meta.id); });
      tab.addEventListener('contextmenu', event => {
        event.preventDefault();
        if (this.dragActive) return;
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

  /**
   * Drag a tab sideways to reorder pages. Mouse drags start after a few pixels; touch/pen needs a
   * short press so horizontal swipes still scroll the tab strip.
   */
  private beginPress(event: PointerEvent, tab: HTMLElement, id: string) {
    if (event.button !== 0 || this.renaming || this.view.pages.length < 2) return;
    if ((event.target as Element)?.closest('.mm-page-tab-caret')) return;
    const win = this.doc.defaultView;
    if (!win) return;
    this.dragCleanup?.();
    const touch = event.pointerType !== 'mouse';
    const startX = event.clientX, startY = event.clientY, pointerId = event.pointerId;
    const tabs = () => Array.from(this.list.querySelectorAll<HTMLElement>('.mm-page-tab'));
    let dragging = false, insertAt = -1, timer = 0;
    const clearMarks = () => tabs().forEach(el => el.classList.remove('is-drop-before', 'is-drop-after'));
    const blockTouch = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    const begin = () => {
      dragging = true;
      this.dragActive = true;
      tab.classList.add('is-dragging');
      this.element.classList.add('is-reordering');
      win.addEventListener('touchmove', blockTouch, { passive: false });
    };
    const slotAt = (x: number) => {
      const list = tabs();
      for (let i = 0; i < list.length; i++) {
        const rect = list[i].getBoundingClientRect();
        if (x < rect.left + rect.width / 2) return i;
      }
      return list.length;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (!dragging) {
        const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (touch) { if (moved > 8) finish(false); return; }
        if (moved < 5) return;
        begin();
      }
      e.preventDefault();
      const bounds = this.list.getBoundingClientRect();
      if (e.clientX < bounds.left + 28) this.list.scrollLeft -= 14;
      else if (e.clientX > bounds.right - 28) this.list.scrollLeft += 14;
      insertAt = slotAt(e.clientX);
      clearMarks();
      const list = tabs();
      if (insertAt < list.length) list[insertAt].classList.add('is-drop-before');
      else list[list.length - 1]?.classList.add('is-drop-after');
    };
    const onUp = (e: PointerEvent) => { if (e.pointerId === pointerId) finish(e.type === 'pointerup'); };
    const finish = (commit: boolean) => {
      win.clearTimeout(timer);
      win.removeEventListener('pointermove', onMove, true);
      win.removeEventListener('pointerup', onUp, true);
      win.removeEventListener('pointercancel', onUp, true);
      win.removeEventListener('touchmove', blockTouch);
      this.dragCleanup = null;
      clearMarks();
      tab.classList.remove('is-dragging');
      this.element.classList.remove('is-reordering');
      if (!dragging) return;
      // Swallow the click/contextmenu that follows the release of a drag.
      win.setTimeout(() => { this.dragActive = false; }, 0);
      if (!commit || insertAt < 0) return;
      const from = this.view.pages.findIndex(page => page.meta.id === id);
      if (from >= 0) this.view.movePage(id, dropIndex(from, insertAt));
    };
    this.dragCleanup = () => finish(false);
    win.addEventListener('pointermove', onMove, true);
    win.addEventListener('pointerup', onUp, true);
    win.addEventListener('pointercancel', onUp, true);
    if (touch) timer = win.setTimeout(begin, 350);
  }

  private toggleAllPopover() {
    if (this.allPopover) {
      this.closeAllPopover();
      return;
    }
    const pop = this.doc.createElement('div');
    pop.className = 'mm-all-pages-popover';
    pop.setAttribute('role', 'menu');

    const list = this.doc.createElement('div');
    list.className = 'mm-all-pages-list';
    const active = this.view.activePageId;
    this.view.pages.forEach(page => {
      const isActive = page.meta.id === active;
      const row = this.doc.createElement('button');
      row.type = 'button';
      row.className = 'mm-all-pages-item' + (isActive ? ' is-active' : '');
      const check = this.doc.createElement('span');
      check.className = 'mm-all-pages-check';
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = isActive
        ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 8.5 3.3 3.3L13 4.8"/></svg>'
        : '';
      const nameEl = this.doc.createElement('span');
      nameEl.className = 'mm-all-pages-name';
      nameEl.textContent = page.meta.name;
      row.append(check, nameEl);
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
    const menu = unifyMenu(new Menu((this.view as any).app));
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
    this.dragCleanup?.();
    this.closeAllPopover();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.onWinResize) this.doc.defaultView?.removeEventListener('resize', this.onWinResize);
    this.onWinResize = null;
    if (this.layoutRef) (this.view as any).app?.workspace?.offref?.(this.layoutRef);
    this.layoutRef = null;
    this.element.remove();
  }
}
