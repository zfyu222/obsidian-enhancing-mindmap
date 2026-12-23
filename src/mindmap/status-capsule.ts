import { Menu } from 'obsidian';
import { t } from '../lang/helpers';
import type { MindMapView } from '../MindMapView';
import type MindMap from './mindmap';

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 300, 400];

/**
 * Floating bottom-right Tencent-Docs style canvas control capsule:
 * Topics | View Navigation (Minimap) | Locate Center | Fit | Expand Level▾ | Fullscreen | − 100%▾ +
 */
export default class MindMapStatusCapsule {
  element: HTMLElement;
  private doc: Document;
  private countEl: HTMLElement;
  private minimapBtn: HTMLButtonElement;
  private fullscreenBtn: HTMLButtonElement;
  private zoomOutBtn: HTMLButtonElement;
  private zoomResetBtn: HTMLButtonElement;
  private zoomInBtn: HTMLButtonElement;
  private zoomMenu: HTMLElement | null = null;

  constructor(private view: MindMapView, private map: MindMap, host: HTMLElement) {
    this.doc = host.ownerDocument;
    this.element = this.doc.createElement('div');
    this.element.className = 'mm-floating-capsule';
    this.element.setAttribute('role', 'toolbar');
    this.element.setAttribute('aria-label', t('Canvas controls'));
    this.element.addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); });

    this.countEl = this.doc.createElement('span');
    this.countEl.className = 'mm-capsule-count';
    this.element.appendChild(this.countEl);

    const sep = () => {
      const s = this.doc.createElement('span');
      s.className = 'mm-capsule-sep';
      s.setAttribute('aria-hidden', 'true');
      this.element.appendChild(s);
    };

    const btn = (svg: string, title: string, onClick: (e: MouseEvent) => void, cls = 'mm-capsule-btn') => {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.innerHTML = svg;
      b.addEventListener('click', e => {
        if (!this.map.root) return;
        onClick(e);
        this.update();
      });
      this.element.appendChild(b);
      return b;
    };

    sep();

    // 1. View navigation (Minimap)
    this.minimapBtn = btn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5L20 4l-7.5 17-2.2-7.3L3 11.5Z"/></svg>',
      t('View navigation'),
      () => this.map.minimap?.toggle()
    );

    // 2. Locate center topic
    btn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/></svg>',
      `${t('Locate center topic')} (Home)`,
      () => this.map.center()
    );

    // 3. Fit to viewport
    btn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2.5" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="2.2"/></svg>',
      `${t('Fit map to viewport')} (Shift+1)`,
      () => this.map.fitToViewport()
    );

    // 4. Expand / collapse to level N
    btn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h10M9 12h10M9 18h10"/><path d="M4 9.5L7 12l-3 2.5Z" fill="currentColor" stroke="none"/></svg><span class="mm-capsule-caret">▾</span>',
      t('Expand or collapse to level N'),
      e => this.showLevelMenu(e),
      'mm-capsule-btn mm-capsule-btn-caret'
    );

    sep();

    // 5. Fullscreen mode
    this.fullscreenBtn = btn(
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9L4 4M15 9l5-5M15 15l5 5M9 15l-5 5"/></svg>',
      t('Fullscreen mode'),
      () => this.view.toggleFullscreen?.()
    );

    // 6. Zoom controls: − 100% +
    const zoomGroup = this.doc.createElement('div');
    zoomGroup.className = 'mm-capsule-zoom';

    this.zoomOutBtn = this.doc.createElement('button');
    this.zoomOutBtn.type = 'button';
    this.zoomOutBtn.className = 'mm-capsule-btn';
    this.zoomOutBtn.textContent = '−';
    this.zoomOutBtn.title = t('Zoom out');
    this.zoomOutBtn.setAttribute('aria-label', t('Zoom out'));
    this.zoomOutBtn.addEventListener('click', () => this.map.scale(this.map.mindScale - 10));

    this.zoomResetBtn = this.doc.createElement('button');
    this.zoomResetBtn.type = 'button';
    this.zoomResetBtn.className = 'mm-capsule-zoom-val';
    this.zoomResetBtn.textContent = '100%';
    this.zoomResetBtn.title = t('Zoom presets');
    this.zoomResetBtn.setAttribute('aria-label', t('Zoom presets'));
    this.zoomResetBtn.addEventListener('click', e => {
      e.stopPropagation();
      this.toggleZoomPopover();
    });

    this.zoomInBtn = this.doc.createElement('button');
    this.zoomInBtn.type = 'button';
    this.zoomInBtn.className = 'mm-capsule-btn';
    this.zoomInBtn.textContent = '+';
    this.zoomInBtn.title = t('Zoom in');
    this.zoomInBtn.setAttribute('aria-label', t('Zoom in'));
    this.zoomInBtn.addEventListener('click', () => this.map.scale(this.map.mindScale + 10));

    zoomGroup.append(this.zoomOutBtn, this.zoomResetBtn, this.zoomInBtn);
    this.element.appendChild(zoomGroup);
    host.appendChild(this.element);

    this.map.on('toolbarChange', this.update);
    this.map.on('mindMapChange', this.update);
    this.map.on('statusChange', this.update);
    this.map.on('minimapVisibilityChange', this.update);
    this.map.on('fullscreenChange', this.update);
    this.update();
  }

  update = () => {
    if (!this.map?.root) {
      this.countEl.textContent = '';
      return;
    }
    if (typeof this.map.countRealNodes === 'function') {
      this.countEl.textContent = `${t('Topics')}: ${this.map.countRealNodes()}`;
    }
    this.zoomResetBtn.textContent = `${Math.round(this.map.mindScale || 100)}%`;
    this.zoomOutBtn.disabled = this.map.mindScale <= 20;
    this.zoomInBtn.disabled = this.map.mindScale >= 400;
    this.minimapBtn.setAttribute('aria-pressed', String(!!this.map.minimap?.isOpen));
    this.fullscreenBtn.setAttribute('aria-pressed', String(!!this.view.isFullscreen));
  };

  private showLevelMenu(event: MouseEvent) {
    const app = (this.view as any).app;
    if (!app) return;
    const menu = new Menu(app);
    (menu as any).setUseNativeMenu?.(false);
    (menu as any).dom?.classList?.add('mm-pane-menu');
    menu.addItem(item => item.setTitle(t('Expand all node')).onClick(() => this.map.expandAllNodes()));
    menu.addItem(item => item.setTitle(t('Collapse all node')).onClick(() => this.map.collapseAllNodes()));
    menu.addSeparator();
    [1, 2, 3, 4, 5, 6].forEach(level => {
      menu.addItem(item => item
        .setTitle(`${t('Expand to level')} ${level} (Alt+${level})`)
        .onClick(() => this.map.expandToLevel?.(level)));
    });
    menu.showAtMouseEvent(event);
  }

  private toggleZoomPopover() {
    if (this.zoomMenu) { this.closeZoomPopover(); return; }
    const pop = this.doc.createElement('div');
    pop.className = 'mm-zoom-popover';
    pop.setAttribute('role', 'menu');
    const cur = Math.round(this.map.mindScale || 100);
    for (const pct of ZOOM_PRESETS) {
      const item = this.doc.createElement('button');
      item.type = 'button';
      item.className = 'mm-zoom-option' + (cur === pct ? ' is-active' : '');
      item.textContent = `${pct}%`;
      item.addEventListener('mousedown', e => e.preventDefault());
      item.addEventListener('click', () => {
        this.map.scale(pct);
        this.closeZoomPopover();
        this.update();
      });
      pop.appendChild(item);
    }
    const divider = this.doc.createElement('div');
    divider.className = 'mm-zoom-divider';
    pop.appendChild(divider);
    const fitBtn = this.doc.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'mm-zoom-option';
    fitBtn.textContent = t('Fit map to viewport');
    fitBtn.addEventListener('mousedown', e => e.preventDefault());
    fitBtn.addEventListener('click', () => {
      this.map.fitToViewport();
      this.closeZoomPopover();
      this.update();
    });
    pop.appendChild(fitBtn);

    this.element.appendChild(pop);
    this.zoomMenu = pop;
    this.doc.addEventListener('mousedown', this.onDocMouseDown, true);
  }

  private onDocMouseDown = (evt: MouseEvent) => {
    const target = evt.target as Node;
    if (this.zoomMenu?.contains(target) || this.zoomResetBtn.contains(target)) return;
    this.closeZoomPopover();
  };

  private closeZoomPopover() {
    if (!this.zoomMenu) return;
    this.doc.removeEventListener('mousedown', this.onDocMouseDown, true);
    this.zoomMenu.remove();
    this.zoomMenu = null;
  }

  destroy() {
    this.closeZoomPopover();
    this.map.off('toolbarChange', this.update);
    this.map.off('mindMapChange', this.update);
    this.map.off('statusChange', this.update);
    this.map.off('minimapVisibilityChange', this.update);
    this.map.off('fullscreenChange', this.update);
    this.element.remove();
  }
}
