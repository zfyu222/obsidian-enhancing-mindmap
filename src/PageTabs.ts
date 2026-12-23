import { Menu } from 'obsidian';
import { t } from './lang/helpers';
import type { MindMapView } from './MindMapView';

/**
 * Bottom bar combining page switcher on the left and Tencent-Docs style
 * viewport status controls (node count, center, level expand, fit, zoom) on the right.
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
  }

  render() {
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

    // Right status controls (Tencent Docs bottom-right bar)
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

    // Center map
    statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
      `${t('Center map')} (Home)`,
      () => this.view.mindmap?.center()
    );

    // Expand level menu
    statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h13M10 18h10"/></svg>',
      t('Expand to level'),
      e => this.showLevelMenu(e)
    );

    // Fit to viewport
    statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>',
      `${t('Fit map to viewport')} (Shift+1)`,
      () => this.view.mindmap?.fitToViewport()
    );

    // Minimap toggle
    this.minimapBtn = statusBtn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="11" width="6" height="6" rx="1"/></svg>',
      t('Minimap'),
      () => this.view.mindmap?.minimap?.toggle()
    );

    // Zoom controls: − 100% +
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
    this.zoomResetBtn.title = `${t('Reset zoom')} (Ctrl/Cmd+0)`;
    this.zoomResetBtn.setAttribute('aria-label', t('Reset zoom'));
    this.zoomResetBtn.addEventListener('click', () => this.view.mindmap?.scale(100));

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
    if (this.zoomInBtn) this.zoomInBtn.disabled = map.mindScale >= 300;
    if (this.minimapBtn) this.minimapBtn.setAttribute('aria-pressed', String(!!map.minimap?.isOpen));
  };

  private showLevelMenu(event: MouseEvent) {
    const app = (this.view as any).app;
    const map = this.view.mindmap;
    if (!app || !map) return;
    const menu = new Menu(app);
    [1, 2, 3, 4, 5].forEach(level => {
      menu.addItem(item => item
        .setTitle(`${t('Expand to level')} ${level} (Alt+${level})`)
        .onClick(() => map.expandToLevel?.(level)));
    });
    menu.addSeparator();
    menu.addItem(item => item.setTitle(t('Expand all node')).onClick(() => map.expandAllNodes()));
    menu.addItem(item => item.setTitle(t('Collapse all node')).onClick(() => map.collapseAllNodes()));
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
    const map = this.view.mindmap;
    if (map) {
      map.off('toolbarChange', this.updateStatus);
      map.off('mindMapChange', this.updateStatus);
      map.off('statusChange', this.updateStatus);
      map.off('minimapVisibilityChange', this.updateStatus);
    }
    this.element.remove();
  }
}
