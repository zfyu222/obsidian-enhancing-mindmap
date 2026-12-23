import { Menu } from 'obsidian';
import { t } from './lang/helpers';
import type { MindMapView } from './MindMapView';

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 300, 400];

/**
 * Bottom bar combining page switcher on the left and Tencent-Docs style
 * viewport status controls on the right:
 * Topics | View Navigation (Minimap) | Center | Expand Level▾ | Fullscreen | − 100%▾ +
 */
export default class PageTabs {
  element: HTMLElement;
  private list: HTMLElement;
  private prev: HTMLButtonElement | null = null;
  private next: HTMLButtonElement | null = null;
  private statusEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;
  private zoomResetBtn: HTMLButtonElement | null = null;
  private zoomOutBtn: HTMLButtonElement | null = null;
  private zoomInBtn: HTMLButtonElement | null = null;
  private minimapBtn: HTMLButtonElement | null = null;
  private fullscreenBtn: HTMLButtonElement | null = null;
  private zoomMenu: HTMLElement | null = null;
  private renaming = '';

  constructor(private view: MindMapView, host: HTMLElement, after?: HTMLElement | null) {
    this.element = document.createElement('div');
    this.element.className = 'mm-pages';
    this.element.setAttribute('aria-label', t('Mind map pages'));
    this.element.addEventListener('contextmenu', event => {
      if ((event.target as Element)?.closest('button, input, .mm-bottom-status')) return;
      event.preventDefault();
      this.view.addPage();
    });
    if (after?.parentNode === host) host.insertBefore(this.element, after.nextSibling);
    else host.appendChild(this.element);
    this.render();
    this.bindMapEvents();
  }

  private bindMapEvents() {
    const map = this.view.mindmap;
    if (!map) return;
    map.on('toolbarChange', this.updateStatus);
    map.on('mindMapChange', this.updateStatus);
    map.on('statusChange', this.updateStatus);
    map.on('minimapVisibilityChange', this.updateStatus);
    map.on('fullscreenChange', this.updateStatus);
  }

  render() {
    this.closeZoomPopover();
    const active = this.view.activePageId;
    this.element.textContent = '';

    const left = document.createElement('div');
    left.className = 'mm-pages-left';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mm-page-add';
    addBtn.textContent = '+';
    addBtn.title = t('New page');
    addBtn.setAttribute('aria-label', t('New page'));
    addBtn.addEventListener('click', () => this.view.addPage());
    left.appendChild(addBtn);

    this.list = document.createElement('div');
    this.list.className = 'mm-page-list';
    this.list.setAttribute('role', 'tablist');
    this.list.setAttribute('aria-label', t('Mind map pages'));
    this.list.addEventListener('scroll', () => this.updateScroll());
    left.appendChild(this.list);

    this.view.pages.forEach(page => {
      if (this.renaming === page.meta.id) {
        const input = document.createElement('input');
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
      const tab = document.createElement('button');
      tab.className = 'mm-page-tab' + (page.meta.id === active ? ' is-active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(page.meta.id === active));
      tab.setAttribute('data-page-id', page.meta.id);
      tab.textContent = page.meta.name;
      tab.title = page.meta.name;
      tab.addEventListener('click', () => { if (!this.renaming) this.view.setActivePage(page.meta.id); });
      tab.addEventListener('dblclick', event => { event.preventDefault(); this.startRename(page.meta.id); });
      tab.addEventListener('contextmenu', event => {
        event.preventDefault();
        this.menu(page.meta.id).showAtMouseEvent(event);
      });
      this.list.appendChild(tab);
      if (page.meta.id === active) setTimeout(() => this.reveal(tab), 0);
    });

    const controls = document.createElement('div');
    controls.className = 'mm-page-controls';
    this.prev = this.scrollButton('‹', 'Scroll pages left', -1);
    this.next = this.scrollButton('›', 'Scroll pages right', 1);
    const more = document.createElement('button');
    more.className = 'mm-page-more';
    more.setAttribute('aria-label', t('Page menu'));
    more.title = t('Page menu');
    more.textContent = '⋯';
    more.addEventListener('click', event => this.menu(active).showAtMouseEvent(event));
    controls.append(this.prev, this.next, more);
    left.appendChild(controls);
    this.element.appendChild(left);

    // Right status controls matching Tencent Docs Image #2 & #3
    this.statusEl = document.createElement('div');
    this.statusEl.className = 'mm-bottom-status';
    this.statusEl.addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); });

    this.countEl = document.createElement('span');
    this.countEl.className = 'mm-status-count';
    this.statusEl.appendChild(this.countEl);

    const statusBtn = (svg: string, title: string, onClick: (e: MouseEvent) => void, cls = 'mm-status-btn') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = cls;
      btn.title = title;
      btn.setAttribute('aria-label', title);
      btn.innerHTML = svg;
      btn.addEventListener('click', e => {
        if (!this.view.mindmap?.root) return;
        onClick(e);
        this.updateStatus();
      });
      this.statusEl!.appendChild(btn);
      return btn;
    };

    // 1. View Navigation (Minimap) — Tencent Docs paper-plane navigation arrow
    this.minimapBtn = statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5L20 4l-7.5 17-2.2-7.3L3 11.5Z"/></svg>',
      t('View navigation'),
      () => this.view.mindmap?.minimap?.toggle()
    );

    // 2. Center map — target crosshair icon
    statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg>',
      `${t('Locate center topic')} (Home)`,
      () => this.view.mindmap?.center()
    );

    // 3. Expand / collapse topics to level N — Tencent Docs ▸≡▾ icon
    statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h10M9 12h10M9 18h10"/><path d="M4 9.5L7 12l-3 2.5Z" fill="currentColor" stroke="none"/></svg><span class="mm-status-caret">▾</span>',
      t('Expand or collapse to level N'),
      e => this.showLevelMenu(e),
      'mm-status-btn mm-status-btn-caret'
    );

    // Subtle vertical divider (matches Tencent Docs Image #2)
    const sep = document.createElement('span');
    sep.className = 'mm-status-sep';
    sep.setAttribute('aria-hidden', 'true');
    this.statusEl.appendChild(sep);

    // 4. Fullscreen mode — 4-corner outward arrows
    this.fullscreenBtn = statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9L4 4M15 9l5-5M15 15l5 5M9 15l-5 5"/></svg>',
      t('Fullscreen mode'),
      () => this.view.toggleFullscreen?.()
    );

    // 5. Zoom controls: − 100% + (clicking percentage opens 50%..400% popover like Image #3!)
    const zoomGroup = document.createElement('div');
    zoomGroup.className = 'mm-status-zoom';
    this.zoomOutBtn = document.createElement('button');
    this.zoomOutBtn.type = 'button';
    this.zoomOutBtn.className = 'mm-status-btn';
    this.zoomOutBtn.textContent = '−';
    this.zoomOutBtn.title = t('Zoom out');
    this.zoomOutBtn.setAttribute('aria-label', t('Zoom out'));
    this.zoomOutBtn.addEventListener('click', () => {
      const m = this.view.mindmap;
      if (m) m.scale(m.mindScale - 10);
    });

    this.zoomResetBtn = document.createElement('button');
    this.zoomResetBtn.type = 'button';
    this.zoomResetBtn.className = 'mm-status-zoom-val';
    this.zoomResetBtn.textContent = '100%';
    this.zoomResetBtn.title = t('Zoom presets');
    this.zoomResetBtn.setAttribute('aria-label', t('Zoom presets'));
    this.zoomResetBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.toggleZoomPopover();
    });

    this.zoomInBtn = document.createElement('button');
    this.zoomInBtn.type = 'button';
    this.zoomInBtn.className = 'mm-status-btn';
    this.zoomInBtn.textContent = '+';
    this.zoomInBtn.title = t('Zoom in');
    this.zoomInBtn.setAttribute('aria-label', t('Zoom in'));
    this.zoomInBtn.addEventListener('click', () => {
      const m = this.view.mindmap;
      if (m) m.scale(m.mindScale + 10);
    });

    zoomGroup.append(this.zoomOutBtn, this.zoomResetBtn, this.zoomInBtn);
    this.statusEl.appendChild(zoomGroup);
    this.element.appendChild(this.statusEl);

    this.updateStatus();
    setTimeout(() => this.updateScroll(), 0);
  }

  private toggleZoomPopover() {
    if (this.zoomMenu) { this.closeZoomPopover(); return; }
    const map = this.view.mindmap;
    const anchor = this.zoomResetBtn;
    if (!map || !anchor) return;
    const doc = anchor.ownerDocument;
    const pop = doc.createElement('div');
    pop.className = 'mm-zoom-popover';
    pop.setAttribute('role', 'menu');
    const cur = Math.round(map.mindScale || 100);
    for (const pct of ZOOM_PRESETS) {
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'mm-zoom-option' + (cur === pct ? ' is-active' : '');
      item.textContent = `${pct}%`;
      item.addEventListener('mousedown', e => e.preventDefault());
      item.addEventListener('click', () => {
        map.scale(pct);
        this.closeZoomPopover();
        this.updateStatus();
      });
      pop.appendChild(item);
    }
    const divider = doc.createElement('div');
    divider.className = 'mm-zoom-divider';
    pop.appendChild(divider);
    const fitBtn = doc.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'mm-zoom-option';
    fitBtn.textContent = t('Fit map to viewport');
    fitBtn.addEventListener('mousedown', e => e.preventDefault());
    fitBtn.addEventListener('click', () => {
      map.fitToViewport();
      this.closeZoomPopover();
      this.updateStatus();
    });
    pop.appendChild(fitBtn);

    this.element.appendChild(pop);
    this.zoomMenu = pop;
    doc.addEventListener('mousedown', this.onDocMouseDown, true);
  }

  private onDocMouseDown = (evt: MouseEvent) => {
    const target = evt.target as Node;
    if (this.zoomMenu?.contains(target) || this.zoomResetBtn?.contains(target)) return;
    this.closeZoomPopover();
  };

  private closeZoomPopover() {
    if (!this.zoomMenu) return;
    this.zoomMenu.ownerDocument.removeEventListener('mousedown', this.onDocMouseDown, true);
    this.zoomMenu.remove();
    this.zoomMenu = null;
  }

  updateStatus = () => {
    const map = this.view.mindmap;
    if (!this.statusEl) return;
    if (!map?.root) {
      if (this.countEl) this.countEl.textContent = '';
      return;
    }
    if (this.countEl && typeof map.countRealNodes === 'function') {
      this.countEl.textContent = `${t('Topics')}: ${map.countRealNodes()}`;
    }
    if (this.zoomResetBtn) this.zoomResetBtn.textContent = `${Math.round(map.mindScale || 100)}%`;
    if (this.zoomOutBtn) this.zoomOutBtn.disabled = map.mindScale <= 20;
    if (this.zoomInBtn) this.zoomInBtn.disabled = map.mindScale >= 400;
    if (this.minimapBtn) this.minimapBtn.setAttribute('aria-pressed', String(!!map.minimap?.isOpen));
    if (this.fullscreenBtn) this.fullscreenBtn.setAttribute('aria-pressed', String(!!this.view.isFullscreen));
  };

  private showLevelMenu(event: MouseEvent) {
    const app = (this.view as any).app;
    const map = this.view.mindmap;
    if (!app || !map) return;
    const menu = new Menu(app);
    menu.addItem(item => item.setTitle(t('Expand all node')).onClick(() => map.expandAllNodes()));
    menu.addItem(item => item.setTitle(t('Collapse all node')).onClick(() => map.collapseAllNodes()));
    menu.addSeparator();
    [1, 2, 3, 4, 5, 6].forEach(level => {
      menu.addItem(item => item
        .setTitle(`${t('Expand to level')} ${level} (Alt+${level})`)
        .onClick(() => map.expandToLevel?.(level)));
    });
    menu.showAtMouseEvent(event);
  }

  private scrollButton(label: string, title: string, direction: number): HTMLButtonElement {
    const button = document.createElement('button');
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
    this.closeZoomPopover();
    const map = this.view.mindmap;
    if (map) {
      map.off('toolbarChange', this.updateStatus);
      map.off('mindMapChange', this.updateStatus);
      map.off('statusChange', this.updateStatus);
      map.off('minimapVisibilityChange', this.updateStatus);
      map.off('fullscreenChange', this.updateStatus);
    }
    this.element.remove();
  }
}
