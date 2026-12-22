import MindMap from './mindmap/mindmap';
import { t } from './lang/helpers';
import ViewHistory from './mindmap/view-history';

/** Lives outside the scrolling/scaling canvas. All edits use the graph history. */
export default class MindMapToolbar {
  element: HTMLElement;
  buttons: Record<string, HTMLButtonElement> = {};
  update = () => {
    const map = this.map;
    const ready = !!map.root;
    if (this.buttons.viewBack) {
      this.buttons.viewBack.disabled = !ready || !map.viewHistory?.canBack;
      this.buttons.viewForward.disabled = !ready || !map.viewHistory?.canForward;
    }
    const roots = ready ? map.getSelectedRoots() : [];
    if (this.buttons.graft) {
      this.buttons.graft.disabled = !map.grafts || !!map.grafts.preserved || (!map.grafts.pending && map.getSelectedNodes().length !== 1);
      this.buttons.graft.setAttribute('aria-pressed', String(!!map.grafts?.pending));
      this.buttons.removeGraft.disabled = !map.getSelectedNodes().some(node => !!node.virtualGraft);
    }
    if (this.buttons.summary) {
      const validation = ready ? map.summaries?.validation() : null;
      this.buttons.summary.disabled = !validation || !!validation.error || !!map.summaries?.preserved;
      this.buttons.summary.title = (validation?.error ? t(validation.error as any) : t('Add summary'));
    }
    if(this.buttons.relation){const count=ready?map.getSelectedNodes().length:0;this.buttons.relation.disabled=!map.relations || !!map.relations.preserved || (!map.relations.pending && count!==1 && count!==2);this.buttons.relation.setAttribute('aria-pressed',String(!!map.relations?.pending));this.buttons.removeRelation.disabled=!map.relations?.selected;}
    this.buttons.child.disabled = !ready;
    this.buttons.sibling.disabled = !map.selectNode?.parent;
    this.buttons.delete.disabled = !roots.some(node => !node.data.isRoot || node.data.summaryRoot);
    const editor = map.editNode || map.selectNode;
    const draft = !!editor?.data.isEdit && editor.contentEl.textContent !== editor.data.text;
    this.buttons.undo.disabled = !map.exec.history.undos.length && !draft;
    this.buttons.redo.disabled = !map.exec.history.redos.length;
    this.buttons.zoomOut.disabled = !ready || map.mindScale <= 20;
    this.buttons.zoomIn.disabled = !ready || map.mindScale >= 300;
    this.buttons.reset.disabled = !ready;
    this.buttons.reset.textContent = `${Math.round(map.mindScale)}%`;
    this.buttons.center.disabled = !ready;
    if (this.buttons.fit) this.buttons.fit.disabled = !ready;
    if (this.buttons.search) this.buttons.search.disabled = !ready;
    if (this.buttons.panel) {
      const open = !!map.view?.panel && !map.view.panel.element.hidden;
      this.buttons.panel.setAttribute('aria-pressed', String(open));
    }
  };

  constructor(private map: MindMap, host: HTMLElement, showOutline?: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'mm-toolbar';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', t('Mind map toolbar'));
    host.insertBefore(this.element, host.firstChild);
    // Keep the node editor/selection intact until the click commits its command.
    this.element.addEventListener('mousedown', event => {
      if (event.button === 0) event.preventDefault();
    });
    // Inline SVG keeps icons available on older Obsidian versions as well.
    const icons: Record<string, string> = {
      outline: '<path d="M8 5h12M11 12h9M14 19h6M4 5h.01M7 12h.01M10 19h.01"/>',
      viewBack: '<path d="m11 5-7 7 7 7M4 12h16"/>',
      viewForward: '<path d="m13 5 7 7-7 7M4 12h16"/>',
      graft: '<rect x="2" y="3" width="7" height="5" rx="1"/><path d="M5 8v10h7M9 5h8v6" stroke-dasharray="3 2"/><rect x="13" y="15" width="8" height="6" rx="1"/>',
      removeGraft: '<path d="M5 4v14h8M13 8l7-6m-7 0 7 6" stroke-dasharray="3 2"/><rect x="13" y="15" width="8" height="6" rx="1"/>',
      relation: '<path d="M3 17C8 2 16 22 21 7m-5 0h5v5" stroke-dasharray="3 3"/>',
      removeRelation: '<path d="M3 17C8 2 16 22 21 7m-5 0h5v5M4 3l5 5m0-5L4 8"/>',
      summary: '<path d="M6 3q5 0 5 5v8q0 5-5 5m5-9h4"/><rect x="15" y="8" width="6" height="8" rx="1"/>',
      child: '<rect x="3" y="3" width="8" height="6" rx="1"/><path d="M7 9v8h5m5-4v8m-4-4h8"/>',
      sibling: '<rect x="3" y="3" width="8" height="6" rx="1"/><path d="M3 13h8m-4-4v12m10-12v8m-4-4h8"/>',
      delete: '<path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6m4-6v6"/>',
      undo: '<path d="M9 4 4 9l5 5M4 9h9a7 7 0 0 1 7 7v4"/>',
      redo: '<path d="m15 4 5 5-5 5m5-5h-9a7 7 0 0 0-7 7v4"/>',
      zoomOut: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6"/>',
      zoomIn: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
      exportImage: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1"/><path d="m3 17 6-6 4 4 3-3 5 5"/>',
      panel: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M15 4v16"/>',
      center: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="3"/>',
      fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9l-5-5m11 5 5-5m-5 11 5 5M9 15l-5 5"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
      shortcuts: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9M12 17h.01"/>'
    };
    const button = (id: string, label: string, title: string, action: (event: MouseEvent) => void) => {
      const el = document.createElement('button');
      el.type = 'button';
      if (icons[id]) {
        el.classList.add('mm-toolbar-icon');
        el.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[id]}</svg>`;
      } else {
        el.textContent = label;
      }
      el.title = title;
      el.setAttribute('aria-label', title);
      el.dataset.action = id;
      el.addEventListener('click', event => {
        if (!map.root || map.isComposing) return;
        action(event);
        this.update();
        if (id !== 'outline' && id !== 'viewBack' && id !== 'viewForward' && id !== 'exportImage' && id !== 'search' && id !== 'shortcuts' && !map.editNode?.data.isEdit) map.focusAfterHistory();
      });
      this.buttons[id] = el;
      this.element.appendChild(el);
    };
    if (showOutline) button('outline', t('Outline view'), t('Outline view'), showOutline);
    button('viewBack', t('Previous viewing position'), t('Previous viewing position'), () => map.viewHistory?.go(-1));
    button('viewForward', t('Next viewing position'), t('Next viewing position'), () => map.viewHistory?.go(1));
    button('relation', t('Add relation line'), t('Add relation line'), () => map.relations?.begin());
    button('graft', t('Graft virtual branch'), t('Graft virtual branch'), () => map.grafts?.begin());
    button('removeGraft', t('Detach virtual branch'), t('Detach virtual branch'), () => map.grafts?.removeSelected());
    button('removeRelation', t('Delete relation line'), t('Delete relation line'), () => map.relations?.remove());
    button('summary', t('Add summary'), t('Add summary'), () => map.summaries?.create());
    button('child', t('Add child'), `${t('Add child')} (Tab)`, () => {
      map.finishEditingForHistory();
      const parent = map.selectNode || map.root;
      if (!parent.isExpand) parent.expand();
      map.execute('addChildNode', { parent });
    });
    button('sibling', t('Add sibling'), `${t('Add sibling')} (Enter)`, () => {
      map.finishEditingForHistory();
      const node = map.selectNode;
      if (node?.parent) map.execute('addSiblingNode', {
        parent: node.parent, index: node.parent.children.indexOf(node) + 1
      });
    });
    button('delete', t('Delete nodes'), `${t('Delete nodes')} (Delete)`, () => {
      map.finishEditingForHistory();
      map.deleteSelectedNodes(map.getSelectedRoots().filter(node => !node.data.isRoot || node.data.summaryRoot));
    });
    button('undo', t('Undo'), t('Undo'), () => map.undo());
    button('redo', t('Redo'), t('Redo'), () => map.redo());
    button('zoomOut', '−', t('Zoom out'), () => map.scale(map.mindScale - 10));
    button('reset', '100%', t('Reset zoom'), () => map.scale(100));
    button('zoomIn', '+', t('Zoom in'), () => map.scale(map.mindScale + 10));
    button('center', t('Center map'), t('Center map'), () => map.center());
    button('fit', t('Fit map to viewport'), `${t('Fit map to viewport')} (Shift+1)`, () => map.fitToViewport());
    button('search', t('Find in map'), `${t('Find in map')} (Ctrl/Cmd+F)`, () => map.searchBar?.open(false));
    button('exportImage', t('Export map'), t('Export map'), event => map.view?.showImageExportMenu(event));
    button('shortcuts', t('Keyboard shortcuts'), `${t('Keyboard shortcuts')} (?)`, () => map.shortcutsModal?.toggle());
    button('panel', t('Mind map panel'), t('Toggle mind map panel'), () => map.view?.panel?.toggle());
    map.viewHistory = new ViewHistory(map);
    map.on('toolbarChange', this.update);
    map.on('mindMapChange', this.update);
    map.on('panelVisibilityChange', this.update);
    map.appEl.addEventListener('input', this.update);
    this.update();
  }

  destroy() {
    this.map.viewHistory?.destroy();
    this.map.viewHistory = undefined;
    this.map.off('toolbarChange', this.update);
    this.map.off('mindMapChange', this.update);
    this.map.off('panelVisibilityChange', this.update);
    this.map.appEl.removeEventListener('input', this.update);
    this.element.remove();
  }
}
