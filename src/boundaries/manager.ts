import { Menu, Notice } from 'obsidian';
import { uuid } from '../MindMapView';
import { t } from '../lang/helpers';
import { BoundaryData, boundariesMarkdown } from './model';

const DEFAULT_BOUNDARY_COLOR = '#3b82f6';
const BOUNDARY_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#64748b'];

export default class BoundaryManager {
  items: BoundaryData[] = [];
  preserved = '';
  selected = '';
  svg?: SVGGElement;
  private editor?: HTMLInputElement;

  constructor(public map: any) {}

  snapshot(): BoundaryData[] {
    return this.items.map(b => ({ ...b, members: b.members.slice() }));
  }

  restore(items: BoundaryData[]) {
    this.items = items.map(b => ({ ...b, members: b.members.slice() }));
    this.selected = '';
    this.syncMarkers();
  }

  load(entries: BoundaryData[], preserved = '', original = '') {
    this.selected = '';
    this.preserved = preserved;
    this.items = entries.map(b => ({ ...b, members: b.members.slice() }));
    const ids = new Map<string, number>();
    this.map.traverseAll((n: any) => ids.set(n.getId(), (ids.get(n.getId()) || 0) + 1));
    if (this.items.some(b => b.members.some(id => ids.get(id) !== 1))) {
      this.preserved = original || boundariesMarkdown(entries);
      this.items = [];
    }
    this.syncMarkers();
    this.render();
  }

  syncMarkers() {
    if (this.preserved) return;
    const ids = new Set<string>();
    this.items.forEach(b => b.members.forEach(id => ids.add(id)));
    this.map.traverseAll((node: any) => {
      if (ids.has(node.getId())) node.data.boundaryMember = true;
      else delete node.data.boundaryMember;
    });
  }

  reconcile() {
    if (this.preserved) return;
    this.items = this.items
      .map(b => ({ ...b, members: b.members.filter(id => !!this.map.getNodeById(id)) }))
      .filter(b => b.members.length > 0);
    if (!this.items.some(b => b.id === this.selected)) this.selected = '';
    this.syncMarkers();
  }

  markdown(): string {
    return this.preserved || boundariesMarkdown(this.items);
  }

  cancel() {
    this.closeEditor();
    this.selected = '';
    this.render();
    this.map.emit('toolbarChange');
  }

  canCreate(): boolean {
    if (this.preserved || !this.map.root) return false;
    const roots = this.map.getSelectedRoots().filter((n: any) => !n.virtualSource);
    if (!roots.length) return false;
    if (roots.length === 1) return true;
    const parent = roots[0].parent;
    return !!parent && roots.every((n: any) => n.parent === parent);
  }

  create() {
    if (this.preserved || this.map.isComposing || !this.canCreate()) return;
    this.map.finishEditingForHistory();
    const roots = this.map.getSelectedRoots().filter((n: any) => !n.virtualSource);
    const members = roots.map((n: any) => n.getId());
    const key = members.slice().sort().join(',');
    if (this.items.some(b => b.members.slice().sort().join(',') === key)) {
      new Notice(t('Boundary already exists'));
      return;
    }
    const entry: BoundaryData = { id: uuid(), members, color: DEFAULT_BOUNDARY_COLOR, style: 'dashed' };
    const manager = this;
    this.map.exec.history.execute({
      name: 'addBoundary',
      execute() {
        manager.items.push({ ...entry, members: entry.members.slice() });
        manager.selected = entry.id;
        manager.syncMarkers();
        manager.render();
        return true;
      },
      undo() {
        manager.items = manager.items.filter(b => b.id !== entry.id);
        if (manager.selected === entry.id) manager.selected = '';
        manager.syncMarkers();
        manager.render();
      },
      redo() { this.execute(); }
    } as any);
    this.map.emit('toolbarChange');
  }

  remove(id = this.selected) {
    if (this.preserved || this.map.isComposing) return;
    const idx = this.items.findIndex(b => b.id === id);
    if (idx < 0) return;
    const removed = { ...this.items[idx], members: this.items[idx].members.slice() };
    const manager = this;
    this.map.exec.history.execute({
      name: 'removeBoundary',
      execute() {
        manager.items = manager.items.filter(b => b.id !== removed.id);
        if (manager.selected === removed.id) manager.selected = '';
        manager.syncMarkers();
        manager.render();
        return true;
      },
      undo() {
        manager.items.splice(Math.min(idx, manager.items.length), 0, { ...removed, members: removed.members.slice() });
        manager.selected = removed.id;
        manager.syncMarkers();
        manager.render();
      },
      redo() { this.execute(); }
    } as any);
    this.map.emit('toolbarChange');
  }

  updateBoundary(id: string, patch: Partial<Pick<BoundaryData, 'title' | 'color' | 'style'>>) {
    if (this.preserved || this.map.isComposing) return;
    const target = this.items.find(b => b.id === id);
    if (!target) return;
    const before = { title: target.title, color: target.color, style: target.style };
    const after = { ...before, ...patch };
    if (after.title !== undefined && !after.title.trim()) after.title = undefined;
    if (before.title === after.title && before.color === after.color && before.style === after.style) return;
    const manager = this;
    this.map.exec.history.execute({
      name: 'updateBoundary',
      execute() {
        const cur = manager.items.find(b => b.id === id);
        if (!cur) return false;
        Object.assign(cur, after);
        if (!cur.title) delete cur.title;
        manager.render();
        return true;
      },
      undo() {
        const cur = manager.items.find(b => b.id === id);
        if (!cur) return;
        Object.assign(cur, before);
        if (!cur.title) delete cur.title;
        manager.render();
      },
      redo() { this.execute(); }
    } as any);
  }

  select(id: string) {
    if (this.map.isComposing) return;
    this.map.finishEditingForHistory();
    this.map.clearSelectNode();
    this.selected = id;
    this.render();
    this.map.appEl.focus({ preventScroll: true });
    this.map.emit('toolbarChange');
  }

  private openTitleEditor(entry: BoundaryData, x: number, y: number) {
    this.closeEditor();
    const doc = this.map.contentEL?.ownerDocument;
    if (!doc) return;
    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'mm-inline-label-input';
    input.value = entry.title || '';
    input.placeholder = t('Boundary title');
    input.style.left = `${x}px`;
    input.style.top = `${y - 12}px`;
    const commit = () => {
      if (this.editor !== input) return;
      const val = input.value.trim();
      this.closeEditor();
      this.updateBoundary(entry.id, { title: val || undefined });
    };
    input.addEventListener('keydown', (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.closeEditor(); }
    });
    input.addEventListener('blur', commit);
    this.map.contentEL.appendChild(input);
    this.editor = input;
    input.focus();
    input.select();
  }

  private closeEditor() {
    if (this.editor) {
      this.editor.remove();
      this.editor = undefined;
    }
  }

  private showContextMenu(entry: BoundaryData, evt: MouseEvent, boxX: number, boxY: number) {
    const app = this.map.view?.app;
    if (!app) return;
    evt.preventDefault();
    evt.stopPropagation();
    this.select(entry.id);
    const menu = new Menu(app);
    (menu as any).setUseNativeMenu?.(false);
    (menu as any).dom?.classList?.add('mm-pane-menu');
    menu.addItem(item => item.setTitle(t('Edit boundary title')).onClick(() => this.openTitleEditor(entry, boxX + 10, boxY)));
    menu.addItem(item => item.setTitle(t(entry.style === 'solid' ? 'Dashed border' : 'Solid border'))
      .onClick(() => this.updateBoundary(entry.id, { style: entry.style === 'solid' ? 'dashed' : 'solid' })));
    menu.addSeparator();
    BOUNDARY_COLORS.forEach(hex => {
      menu.addItem(item => item
        .setTitle(`${entry.color === hex ? '✓ ' : ''}${t('Color')} ${hex}`)
        .onClick(() => this.updateBoundary(entry.id, { color: hex })));
    });
    menu.addSeparator();
    menu.addItem(item => item.setTitle(t('Delete boundary')).onClick(() => this.remove(entry.id)));
    menu.showAtMouseEvent(evt);
  }

  private collectSubtreeBoxes(memberIds: string[]): Array<{ x: number; y: number; width: number; height: number }> {
    const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    const visit = (node: any) => {
      if (!node || !node.isShow()) return;
      boxes.push(node.getBox());
      if (node.isExpand) (node.children || []).forEach(visit);
    };
    for (const id of memberIds) {
      const node = this.map.getNodeById(id);
      if (node) visit(node);
    }
    return boxes;
  }

  render() {
    const host = this.map.contentEL?.querySelector?.('svg');
    const doc = this.map.contentEL?.ownerDocument;
    if (!host || !doc) return;
    if (!this.svg || this.svg.parentNode !== host) {
      this.svg = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
      this.svg.classList.add('mm-boundaries');
      host.insertBefore(this.svg, host.firstChild);
    }
    this.svg.textContent = '';
    for (const entry of this.items) {
      const boxes = this.collectSubtreeBoxes(entry.members);
      if (!boxes.length) continue;
      const padX = 16;
      const padY = 14;
      const minX = Math.min(...boxes.map(b => b.x)) - padX;
      const minY = Math.min(...boxes.map(b => b.y)) - padY;
      const maxX = Math.max(...boxes.map(b => b.x + b.width)) + padX;
      const maxY = Math.max(...boxes.map(b => b.y + b.height)) + padY;
      const width = maxX - minX;
      const height = maxY - minY;
      const color = entry.color || DEFAULT_BOUNDARY_COLOR;

      const group = doc.createElementNS(host.namespaceURI, 'g');
      group.setAttribute('data-boundary-id', entry.id);
      group.setAttribute('class', 'mm-boundary' + (this.selected === entry.id ? ' is-selected' : ''));

      const rect = doc.createElementNS(host.namespaceURI, 'rect');
      rect.setAttribute('x', String(minX));
      rect.setAttribute('y', String(minY));
      rect.setAttribute('width', String(width));
      rect.setAttribute('height', String(height));
      rect.setAttribute('rx', '12');
      rect.setAttribute('ry', '12');
      rect.setAttribute('fill', color);
      rect.setAttribute('fill-opacity', this.selected === entry.id ? '0.12' : '0.07');
      rect.setAttribute('stroke', color);
      rect.setAttribute('stroke-width', this.selected === entry.id ? '2.2' : '1.6');
      if (entry.style !== 'solid') rect.setAttribute('stroke-dasharray', '6 4');
      rect.setAttribute('class', 'mm-boundary-rect');
      rect.addEventListener('mousedown', (e: MouseEvent) => { e.stopPropagation(); });
      rect.addEventListener('click', (e: MouseEvent) => { e.stopPropagation(); this.select(entry.id); });
      rect.addEventListener('dblclick', (e: MouseEvent) => { e.stopPropagation(); this.openTitleEditor(entry, minX + 10, minY); });
      rect.addEventListener('contextmenu', (e: MouseEvent) => this.showContextMenu(entry, e, minX, minY));
      group.appendChild(rect);

      if (entry.title) {
        const pill = doc.createElementNS(host.namespaceURI, 'g');
        pill.setAttribute('class', 'mm-boundary-title-group');
        const text = doc.createElementNS(host.namespaceURI, 'text');
        text.setAttribute('x', String(minX + 14));
        text.setAttribute('y', String(minY + 3));
        text.setAttribute('fill', '#fff');
        text.setAttribute('font-size', '11');
        text.setAttribute('font-weight', '600');
        text.textContent = entry.title;
        const estWidth = Math.max(32, entry.title.length * 10 + 16);
        const bg = doc.createElementNS(host.namespaceURI, 'rect');
        bg.setAttribute('x', String(minX + 8));
        bg.setAttribute('y', String(minY - 10));
        bg.setAttribute('width', String(estWidth));
        bg.setAttribute('height', '18');
        bg.setAttribute('rx', '9');
        bg.setAttribute('fill', color);
        pill.appendChild(bg);
        pill.appendChild(text);
        pill.addEventListener('mousedown', (e: MouseEvent) => e.stopPropagation());
        pill.addEventListener('click', (e: MouseEvent) => { e.stopPropagation(); this.select(entry.id); });
        pill.addEventListener('dblclick', (e: MouseEvent) => { e.stopPropagation(); this.openTitleEditor(entry, minX + 10, minY); });
        pill.addEventListener('contextmenu', (e: MouseEvent) => this.showContextMenu(entry, e, minX, minY));
        group.appendChild(pill);
      }

      this.svg.appendChild(group);
    }
  }

  clear() {
    this.closeEditor();
    this.svg?.remove();
    this.svg = undefined;
    this.items = [];
    this.selected = '';
  }
}
