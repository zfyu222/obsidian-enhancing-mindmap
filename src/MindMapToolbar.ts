import { Menu } from 'obsidian';
import MindMap from './mindmap/mindmap';
import { t } from './lang/helpers';
import ViewHistory from './mindmap/view-history';
import { LAYOUT_DIRECTIONS, layoutDirectionLabelKey, normalizeLayoutDirection } from './mindmap/layout-config';
import { THEME_PRESETS, BranchLineStyle, DEFAULT_THEME_ID } from './mindmap/theme-config';
import { unifyMenu } from './mindmap/unified-menu';

/**
 * Tencent-Docs inspired top toolbar:
 * Outline | Undo Redo FormatBrush | Insert▾ Sibling Child Relation Summary Boundary |
 * Structure▾ Theme▾ Format | Export | ... ViewHistory Search Shortcuts
 */
export default class MindMapToolbar {
  element: HTMLElement;
  buttons: Record<string, HTMLButtonElement> = {};

  update = () => {
    const map = this.map;
    const ready = !!map.root;
    const roots = ready ? map.getSelectedRoots() : [];
    const editor = map.editNode || map.selectNode;
    const draft = !!editor?.data.isEdit && editor.contentEl.textContent !== editor.data.text;

    const canUndo = typeof map.canUndo === 'function' ? map.canUndo() : !!map.exec.history.undos.length;
    const canRedo = typeof map.canRedo === 'function' ? map.canRedo() : !!map.exec.history.redos.length;
    this.buttons.undo.disabled = !canUndo && !draft;
    this.buttons.redo.disabled = !canRedo;
    if (this.buttons.formatBrush) {
      this.buttons.formatBrush.disabled = !ready || (!map.formatBrushActive && !map.getSelectedNodes().length);
      this.buttons.formatBrush.setAttribute('aria-pressed', String(!!map.formatBrushActive));
    }
    if (this.buttons.insert) this.buttons.insert.disabled = !ready;
    this.buttons.sibling.disabled = !map.selectNode?.parent;
    this.buttons.child.disabled = !ready;
    if (this.buttons.relation) {
      const count = ready ? map.getSelectedNodes().length : 0;
      this.buttons.relation.disabled = !map.relations || !!map.relations.preserved || (!map.relations.pending && count !== 1 && count !== 2);
      this.buttons.relation.setAttribute('aria-pressed', String(!!map.relations?.pending));
    }
    if (this.buttons.removeRelation) {
      this.buttons.removeRelation.hidden = !map.relations?.selected;
      this.buttons.removeRelation.disabled = !map.relations?.selected;
    }
    if (this.buttons.summary) {
      const validation = ready ? map.summaries?.validation() : null;
      this.buttons.summary.disabled = !validation || !!validation.error || !!map.summaries?.preserved;
      this.buttons.summary.title = (validation?.error ? t(validation.error as any) : t('Add summary'));
    }
    if (this.buttons.boundary) {
      this.buttons.boundary.disabled = !ready || !map.boundaries?.canCreate();
    }
    if (this.buttons.graft) {
      this.buttons.graft.disabled = !map.grafts || !!map.grafts.preserved || (!map.grafts.pending && map.getSelectedNodes().length !== 1);
      this.buttons.graft.setAttribute('aria-pressed', String(!!map.grafts?.pending));
    }
    if (this.buttons.removeGraft) {
      const hasVirtual = map.getSelectedNodes().some(node => !!node.virtualGraft);
      this.buttons.removeGraft.hidden = !hasVirtual;
      this.buttons.removeGraft.disabled = !hasVirtual;
    }
    if (this.buttons.delete) {
      this.buttons.delete.disabled = !roots.some(node => !node.data.isRoot || node.data.summaryRoot);
    }
    const activeFlyout = map.view?.panel?.getActiveFlyout?.() || null;
    if (this.buttons.structure) {
      this.buttons.structure.disabled = !ready || !!map.layoutPreserved;
      this.buttons.structure.setAttribute('aria-pressed', String(activeFlyout === 'structure'));
    }
    if (this.buttons.theme) {
      this.buttons.theme.disabled = !ready || !!map.themePreserved;
      this.buttons.theme.setAttribute('aria-pressed', String(activeFlyout === 'theme'));
    }
    if (this.buttons.panel) {
      const open = !!map.view?.panel && !map.view.panel.element.hidden && !activeFlyout;
      this.buttons.panel.setAttribute('aria-pressed', String(open));
    }
    if (this.buttons.iconPanel) {
      const open = !!map.iconPanel?.isOpen;
      this.buttons.iconPanel.setAttribute('aria-pressed', String(open));
    }
    if (this.buttons.search) this.buttons.search.disabled = !ready;
    if (this.buttons.exportImage) this.buttons.exportImage.disabled = !ready;
    // Keep compatibility refs for bottom status bar if callers access zoom buttons
    if (this.buttons.zoomOut) this.buttons.zoomOut.disabled = !ready || map.mindScale <= 20;
    if (this.buttons.zoomIn) this.buttons.zoomIn.disabled = !ready || map.mindScale >= 400;
    if (this.buttons.reset) {
      this.buttons.reset.disabled = !ready;
      this.buttons.reset.textContent = `${Math.round(map.mindScale)}%`;
    }
    if (this.buttons.center) this.buttons.center.disabled = !ready;
    if (this.buttons.fit) this.buttons.fit.disabled = !ready;
  };

  constructor(private map: MindMap, host: HTMLElement, showOutline?: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'mm-toolbar';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', t('Mind map toolbar'));
    host.insertBefore(this.element, host.firstChild);
    this.element.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault();
    });

    const icons: Record<string, string> = {
      outline: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5M5.5 9h.01M5.5 13h.01M5.5 17h.01"/>',
      undo: '<path d="M9 5 4 10l5 5"/><path d="M4 10h10a5 5 0 0 1 0 10h-2"/>',
      redo: '<path d="m15 5 5 5-5 5"/><path d="M20 10H10a5 5 0 0 0 0 10h2"/>',
      formatBrush: '<path d="M18 3H6a2 2 0 0 0-2 2v3h16V5a2 2 0 0 0-2-2Z"/><path d="M4 8v2a2 2 0 0 0 2 2h4v7a2 2 0 1 0 4 0v-7h4a2 2 0 0 0 2-2V8"/>',
      insert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
      sibling: '<rect x="3" y="4" width="8" height="5" rx="1.2"/><rect x="3" y="15" width="8" height="5" rx="1.2"/><path d="M7 9v6M14 12h7m-3.5-3.5v7"/>',
      child: '<rect x="3" y="4" width="7" height="5" rx="1.2"/><rect x="13" y="15" width="8" height="5" rx="1.2"/><path d="M6.5 9v8.5H13"/>',
      relation: '<path d="M4 17C8 4 16 20 20 7m-4.5 0H20v4.5" stroke-dasharray="3 2.5"/>',
      removeRelation: '<path d="M4 17C8 4 16 20 20 7M4 4l5 5m0-5L4 9"/>',
      summary: '<path d="M6 4q4 0 4 4v8q0 4-4 4m4-8h4"/><rect x="14" y="8.5" width="7" height="7" rx="1.2"/>',
      boundary: '<rect x="3.5" y="4.5" width="17" height="15" rx="3" stroke-dasharray="3 2.5"/><rect x="7" y="9" width="10" height="6" rx="1"/>',
      graft: '<rect x="2.5" y="3.5" width="6.5" height="5" rx="1"/><path d="M5.5 8.5v9h7M9 6h7.5v5.5" stroke-dasharray="3 2"/><rect x="13" y="15" width="8" height="5.5" rx="1"/>',
      removeGraft: '<path d="M5 4v14h8M13 8l7-6m-7 0 7 6" stroke-dasharray="3 2"/><rect x="13" y="15" width="8" height="6" rx="1"/>',
      delete: '<path d="M4 6h16M9 6V4h6v2M6 6l1 14h10l1-14"/>',
      structure: '<rect x="3" y="9.5" width="5" height="5" rx="1"/><rect x="15" y="4" width="6" height="4" rx="1"/><rect x="15" y="16" width="6" height="4" rx="1"/><path d="M8 12h3.5V6H15M11.5 12v6H15"/>',
      theme: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 21 10.9C21 6.5 17 3 12 3Z"/><circle cx="7.5" cy="10" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="14.5" cy="7.5" r="1"/>',
      panel: '<path d="M4 6h16M4 12h16M4 18h10"/><circle cx="17" cy="18" r="2"/>',
      iconPanel: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1" fill="currentColor"/><circle cx="15" cy="10" r="1" fill="currentColor"/><path d="M8.5 14.2c1 1.3 2.2 1.8 3.5 1.8s2.5-.5 3.5-1.8"/>',
      exportImage: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.3"/><path d="m3 17 5.5-5.5 4 4 2.5-2.5 6 5"/>',
      search: '<circle cx="11" cy="11" r="6.5"/><path d="m19.5 19.5-3.5-3.5"/>',
      fit: '<rect x="4" y="4" width="16" height="16" rx="2.5" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="2.2"/>',
      shortcuts: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 17h.01"/>'
    };

    const sep = () => {
      const el = document.createElement('span');
      el.className = 'mm-toolbar-sep';
      el.setAttribute('aria-hidden', 'true');
      this.element.appendChild(el);
    };

    const button = (
      id: string,
      text: string,
      title: string,
      action: (event: MouseEvent) => void,
      opts: { labeled?: boolean; caret?: boolean } = {}
    ) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = opts.labeled ? 'mm-toolbar-btn mm-toolbar-labeled' : 'mm-toolbar-icon';
      const svg = icons[id]
        ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[id]}</svg>`
        : '';
      if (opts.labeled) {
        el.innerHTML = `${svg}<span class="mm-toolbar-label">${text}</span>${opts.caret ? '<span class="mm-toolbar-caret">▾</span>' : ''}`;
      } else if (svg) {
        el.innerHTML = svg;
      } else {
        el.textContent = text;
      }
      el.title = title;
      el.setAttribute('aria-label', title);
      el.dataset.action = id;
      el.addEventListener('click', event => {
        if (!map.root || map.isComposing) return;
        action(event);
        this.update();
        const keepFocus = ['outline', 'viewBack', 'viewForward', 'exportImage', 'search', 'shortcuts', 'insert', 'structure', 'theme', 'iconPanel', 'panel'];
        if (!keepFocus.includes(id) && !map.editNode?.data.isEdit) map.focusAfterHistory();
      });
      this.buttons[id] = el;
      this.element.appendChild(el);
      return el;
    };

    // Group 1: Outline (Tencent Docs position #1)
    if (showOutline) button('outline', t('Outline mode'), t('Outline view'), showOutline, { labeled: true });
    sep();

    // Group 2: Undo, Redo, Format Brush
    button('undo', t('Undo'), `${t('Undo')} (Ctrl/Cmd+Z)`, () => map.undo());
    button('redo', t('Redo'), `${t('Redo')} (Ctrl/Cmd+Y)`, () => map.redo());
    button('formatBrush', t('Format brush'), t('Format brush'), () => map.toggleFormatBrush());
    sep();

    // Group 3: Insert▾, Sibling, Child, Relation, Summary, Boundary, Graft, Delete
    button('insert', t('Insert'), t('Insert'), event => this.showInsertMenu(event), { labeled: true, caret: true });
    button('sibling', t('Add sibling'), `${t('Add sibling')} (Enter)`, () => {
      map.finishEditingForHistory();
      const node = map.selectNode;
      if (node?.parent) map.execute('addSiblingNode', {
        parent: node.parent, index: node.parent.children.indexOf(node) + 1
      });
    });
    button('child', t('Add child'), `${t('Add child')} (Tab)`, () => {
      map.finishEditingForHistory();
      const parent = map.selectNode || map.root;
      if (!parent.isExpand) parent.expand();
      map.execute('addChildNode', { parent });
    });
    button('relation', t('Add relation line'), t('Add relation line'), () => map.relations?.begin());
    button('removeRelation', t('Delete relation line'), t('Delete relation line'), () => map.relations?.remove());
    button('summary', t('Add summary'), t('Add summary'), () => map.summaries?.create());
    button('boundary', t('Add boundary'), t('Add boundary'), () => map.boundaries?.create());
    button('iconPanel', t('Icons'), t('Icons'), () => map.iconPanel?.toggle('icon'));
    button('graft', t('Graft virtual branch'), t('Graft virtual branch'), () => map.grafts?.begin());
    button('removeGraft', t('Detach virtual branch'), t('Detach virtual branch'), () => map.grafts?.removeSelected());
    button('delete', t('Delete nodes'), `${t('Delete nodes')} (Delete)`, () => {
      map.finishEditingForHistory();
      map.deleteSelectedNodes(map.getSelectedRoots().filter(node => !node.data.isRoot || node.data.summaryRoot));
    });
    sep();

    // Group 4: Structure▾, Theme▾, Format (right panel)
    button('structure', t('Structure'), t('Mind map layout'), event => {
      if (map.view?.panel?.openCanvasFlyout) map.view.panel.openCanvasFlyout('structure');
      else this.showStructureMenu(event);
    }, { labeled: true, caret: true });
    button('theme', t('Theme'), t('Theme'), event => {
      if (map.view?.panel?.openCanvasFlyout) map.view.panel.openCanvasFlyout('theme');
      else this.showThemeMenu(event);
    }, { labeled: true, caret: true });
    button('panel', t('Format'), t('Toggle mind map panel'), () => map.view?.panel?.toggle('style'), { labeled: true });
    sep();

    // Group 5: Generate Image / Export, Fit & Find/Replace
    button('exportImage', t('Export image'), t('Export map'), event => map.view?.showImageExportMenu(event), { labeled: true });
    button('fit', t('Fit map to viewport'), `${t('Fit map to viewport')} (Shift+1)`, () => map.fitToViewport(), { labeled: true });
    button('search', t('Find and replace in map'), `${t('Find and replace in map')} (⌘F / Ctrl+F)`, () => map.searchBar?.open(true), { labeled: true });

    // Spacer -> Right-aligned utility controls (Shortcuts)
    const spacer = document.createElement('div');
    spacer.className = 'mm-toolbar-spacer';
    this.element.appendChild(spacer);

    button('shortcuts', t('Keyboard shortcuts'), `${t('Keyboard shortcuts')} (?)`, () => map.shortcutsModal?.toggle());

    map.viewHistory = new ViewHistory(map);
    map.on('toolbarChange', this.update);
    map.on('mindMapChange', this.update);
    map.on('panelVisibilityChange', this.update);
    map.on('iconPanelVisibilityChange', this.update);
    map.appEl.addEventListener('input', this.update);
    this.update();
  }

  private createStyledMenu(app: any): Menu {
    return unifyMenu(new Menu(app));
  }

  private showInsertMenu(event: MouseEvent) {
    const app = this.map.view?.app;
    if (!app) return;
    const menu = this.createStyledMenu(app);
    const target = this.map.selectNode || this.map.root;
    menu.addItem(item => item.setTitle(t('Insert icon')).setIcon('smile').onClick(() => {
      this.map.iconPanel?.open('icon');
    }));
    menu.addItem(item => item.setTitle(t(target?.data.note ? 'Edit note' : 'Add note')).setIcon('file-text').onClick(() => {
      if (target) this.map.openNodeNote?.(target, 'edit');
    }));
    menu.addItem(item => item.setTitle(t('Insert internal link')).setIcon('link').onClick(() => {
      if (!target) return;
      const nodeRect = target.containEl?.getBoundingClientRect?.();
      const btnRect = this.buttons.insert?.getBoundingClientRect?.() || null;
      this.map.openInternalLinkPicker?.(target, nodeRect && (nodeRect.width || nodeRect.height) ? nodeRect : btnRect);
    }));
    menu.addSeparator();
    menu.addItem(item => item.setTitle(t('Insert parent node')).onClick(() => this.map.insertParentNode?.()));
    menu.addItem(item => item.setTitle(t('Add boundary')).onClick(() => this.map.boundaries?.create()));
    menu.addItem(item => item.setTitle(t('Add summary')).onClick(() => this.map.summaries?.create()));
    menu.addItem(item => item.setTitle(t('Add relation line')).onClick(() => this.map.relations?.begin()));
    menu.addItem(item => item.setTitle(t('Graft virtual branch')).onClick(() => this.map.grafts?.begin()));
    menu.showAtMouseEvent(event);
  }

  private showStructureMenu(event: MouseEvent) {
    const app = this.map.view?.app;
    if (!app) return;
    const menu = this.createStyledMenu(app);
    const active = this.map.pageLayoutDirect || '';
    const defaultDirect = normalizeLayoutDirection(this.map.setting?.layoutDirect);
    menu.addItem(item => item
      .setTitle(`${active === '' ? '✓ ' : ''}${t('Follow default')} (${t(layoutDirectionLabelKey(defaultDirect))})`)
      .onClick(() => this.map.setLayoutDirect(undefined)));
    menu.addSeparator();
    for (const direct of LAYOUT_DIRECTIONS) {
      menu.addItem(item => item
        .setTitle(`${active === direct ? '✓ ' : ''}${t(layoutDirectionLabelKey(direct))}`)
        .onClick(() => this.map.setLayoutDirect(direct)));
    }
    menu.showAtMouseEvent(event);
  }

  private showThemeMenu(event: MouseEvent) {
    const app = this.map.view?.app;
    if (!app) return;
    const menu = this.createStyledMenu(app);
    const cur = this.map.pageTheme || {};
    const activePreset = cur.preset || DEFAULT_THEME_ID;
    for (const def of THEME_PRESETS) {
      menu.addItem(item => item
        .setTitle(`${activePreset === def.id ? '✓ ' : ''}${t(def.labelKey as any)}`)
        .onClick(() => this.map.setPageTheme({ preset: def.id === DEFAULT_THEME_ID ? undefined : def.id })));
    }
    menu.addSeparator();
    const activeLine: BranchLineStyle = cur.lineStyle || 'curve';
    for (const [style, key] of [['curve', 'Line curve'], ['polyline', 'Line polyline'], ['straight', 'Line straight']] as const) {
      menu.addItem(item => item
        .setTitle(`${activeLine === style ? '✓ ' : ''}${t(key as any)}`)
        .onClick(() => this.map.setPageTheme({ lineStyle: style })));
    }
    menu.addSeparator();
    const isRainbow = cur.rainbow !== false;
    menu.addItem(item => item
      .setTitle(`${isRainbow ? '✓ ' : ''}${t('Rainbow branches')}`)
      .onClick(() => this.map.setPageTheme({ rainbow: !isRainbow })));
    menu.showAtMouseEvent(event);
  }

  destroy() {
    this.map.viewHistory?.destroy();
    this.map.viewHistory = undefined;
    this.map.off('toolbarChange', this.update);
    this.map.off('mindMapChange', this.update);
    this.map.off('panelVisibilityChange', this.update);
    this.map.off('iconPanelVisibilityChange', this.update);
    this.map.appEl.removeEventListener('input', this.update);
    this.element.remove();
  }
}
