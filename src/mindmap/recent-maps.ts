import { App, TFile } from 'obsidian';
import { frontMatterKey } from '../constants';
import { t } from '../lang/helpers';
import type { MindMapView } from '../MindMapView';

export interface RecentMindMapEntry {
  file: TFile;
  path: string;
  title: string;
  folder: string;
  isCurrent: boolean;
}

const MAX_RECENT = 15;

export function isMindMapFile(app: App, file: TFile): boolean {
  const fm = app?.metadataCache?.getFileCache?.(file)?.frontmatter;
  return !!(fm && fm[frontMatterKey]);
}

export function collectRecentMindMaps(
  app: App,
  recentPaths: string[] = [],
  currentPath = ''
): RecentMindMapEntry[] {
  const seen = new Set<string>();
  const entries: RecentMindMapEntry[] = [];

  const pushFile = (file: TFile | null | undefined, requireFrontmatter = true) => {
    if (!file || !file.path || seen.has(file.path)) return;
    if (requireFrontmatter && !isMindMapFile(app, file)) return;
    seen.add(file.path);
    const parentPath = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
    entries.push({
      file,
      path: file.path,
      title: file.basename || file.name?.replace(/\.md$/i, '') || file.path,
      folder: parentPath,
      isCurrent: file.path === currentPath
    });
  };

  // 1. Explicitly tracked recent mind maps (MRU order)
  for (const p of recentPaths || []) {
    if (entries.length >= MAX_RECENT) break;
    const f = app?.vault?.getAbstractFileByPath?.(p) as TFile | null;
    if (f && 'extension' in f) pushFile(f, false);
  }

  // 2. Obsidian workspace recently opened files that are mind maps
  const lastOpen: string[] = (app?.workspace as any)?.getLastOpenFiles?.() || [];
  for (const p of lastOpen) {
    if (entries.length >= MAX_RECENT) break;
    const f = app?.vault?.getAbstractFileByPath?.(p) as TFile | null;
    if (f && 'extension' in f) pushFile(f, true);
  }

  // 3. Remaining vault mind map files sorted by most recently modified
  if (entries.length < MAX_RECENT) {
    const mdFiles: TFile[] = app?.vault?.getMarkdownFiles?.() || [];
    const maps = mdFiles
      .filter(f => !seen.has(f.path) && isMindMapFile(app, f))
      .sort((a, b) => (b.stat?.mtime || 0) - (a.stat?.mtime || 0));
    for (const f of maps) {
      if (entries.length >= MAX_RECENT) break;
      pushFile(f, false);
    }
  }

  return entries;
}

/**
 * Tencent-Docs inspired top-left Recent Mind Maps switcher replacing Back/Forward arrows.
 * Clicking opens a modern dropdown listing recent mind maps; clicking an entry opens it in a new tab.
 */
export default class RecentMindMapsMenu {
  trigger: HTMLButtonElement;
  private doc: Document;
  private popover: HTMLElement | null = null;

  constructor(private view: MindMapView, fallbackHost?: HTMLElement) {
    const hostEl = (view.containerEl?.querySelector?.('.view-header-left') as HTMLElement | null) || fallbackHost || view.contentEl;
    this.doc = hostEl.ownerDocument;
    this.trigger = this.doc.createElement('button');
    this.trigger.type = 'button';
    this.trigger.className = 'mm-recent-trigger clickable-icon';
    this.trigger.title = t('Recent mind maps');
    this.trigger.setAttribute('aria-label', t('Recent mind maps'));
    this.trigger.setAttribute('aria-haspopup', 'menu');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.innerHTML =
      '<svg class="mm-recent-home-icon" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
      '<path d="M12 3.2 3.5 10.4a1 1 0 0 0 .65 1.76H6v7.34a1 1 0 0 0 1 1h3.5v-5.2a1.5 1.5 0 0 1 3 0v5.2H17a1 1 0 0 0 1-1v-7.34h1.85a1 1 0 0 0 .65-1.76L12 3.2Z"/>' +
      '</svg>' +
      '<svg class="mm-recent-caret" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>' +
      '</svg>';
    this.trigger.addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); });
    this.trigger.addEventListener('click', e => {
      e.stopPropagation();
      this.toggle();
    });

    // Clean any stale trigger before mounting
    hostEl.querySelectorAll?.('.mm-recent-trigger').forEach(el => el.remove());
    if (hostEl.firstChild) hostEl.insertBefore(this.trigger, hostEl.firstChild);
    else hostEl.appendChild(this.trigger);
  }

  toggle() {
    if (this.popover) this.close();
    else this.open();
  }

  open() {
    this.close();
    const pop = this.doc.createElement('div');
    pop.className = 'mm-recent-popover';
    pop.setAttribute('role', 'menu');

    // Quick create new mind map (matching Tencent Docs "+ 新建")
    const createBtn = this.doc.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'mm-recent-action';
    createBtn.innerHTML =
      '<span class="mm-recent-action-icon" aria-hidden="true">+</span>' +
      `<span>${t('Create new mindmap')}</span>`;
    createBtn.addEventListener('click', () => {
      this.close();
      const folder = this.view.app?.fileManager?.getNewFileParent?.(this.view.file?.path || '');
      void this.view.plugin?.newMindMap?.(folder || undefined, true);
    });
    pop.appendChild(createBtn);

    const divider = this.doc.createElement('div');
    divider.className = 'mm-recent-divider';
    pop.appendChild(divider);

    const sectionTitle = this.doc.createElement('div');
    sectionTitle.className = 'mm-recent-section-title';
    sectionTitle.textContent = t('Recent mind maps');
    pop.appendChild(sectionTitle);

    const list = this.doc.createElement('div');
    list.className = 'mm-recent-list';
    const entries = collectRecentMindMaps(
      this.view.app,
      this.view.plugin?.settings?.recentMindMaps || [],
      this.view.file?.path || ''
    );

    if (!entries.length) {
      const empty = this.doc.createElement('div');
      empty.className = 'mm-recent-empty';
      empty.textContent = t('No other recent mind maps');
      list.appendChild(empty);
    } else {
      for (const entry of entries) {
        const item = this.doc.createElement('button');
        item.type = 'button';
        item.className = 'mm-recent-item' + (entry.isCurrent ? ' is-current' : '');
        item.title = entry.path;

        const badge = this.doc.createElement('span');
        badge.className = 'mm-recent-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML =
          '<svg viewBox="0 0 18 18" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">' +
          '<circle cx="4.5" cy="9" r="2" fill="currentColor" stroke="none"/>' +
          '<path d="M6.5 9h3.5M10 9l3-3.5M10 9l3 3.5"/>' +
          '<circle cx="14" cy="5.5" r="1.4" fill="currentColor" stroke="none"/>' +
          '<circle cx="14" cy="12.5" r="1.4" fill="currentColor" stroke="none"/>' +
          '</svg>';

        const info = this.doc.createElement('span');
        info.className = 'mm-recent-info';
        const titleEl = this.doc.createElement('span');
        titleEl.className = 'mm-recent-title';
        titleEl.textContent = entry.title;
        info.appendChild(titleEl);
        if (entry.folder) {
          const folderEl = this.doc.createElement('span');
          folderEl.className = 'mm-recent-folder';
          folderEl.textContent = entry.folder;
          info.appendChild(folderEl);
        }

        item.append(badge, info);
        if (entry.isCurrent) {
          const tag = this.doc.createElement('span');
          tag.className = 'mm-recent-current-tag';
          tag.textContent = t('Current');
          item.appendChild(tag);
        }

        item.addEventListener('click', () => {
          this.close();
          if (entry.isCurrent) return;
          void this.openInNewTab(entry.file);
        });
        list.appendChild(item);
      }
    }
    pop.appendChild(list);

    this.doc.body.appendChild(pop);
    this.positionPopover(pop);
    this.popover = pop;
    this.trigger.setAttribute('aria-expanded', 'true');
    this.doc.addEventListener('mousedown', this.onDocDown, true);
    this.doc.addEventListener('keydown', this.onDocKey, true);
  }

  async openInNewTab(file: TFile) {
    const ws: any = this.view.app?.workspace;
    if (!ws) return;
    const leaf = typeof ws.getLeaf === 'function' ? ws.getLeaf('tab') : ws.getUnpinnedLeaf?.();
    if (leaf?.openFile) {
      await leaf.openFile(file);
    }
  }

  private positionPopover(pop: HTMLElement) {
    const rect = this.trigger.getBoundingClientRect?.();
    if (!rect || (!rect.width && !rect.height)) return;
    const left = Math.max(8, Math.min(rect.left, (this.doc.defaultView?.innerWidth || 1200) - 292));
    const top = Math.max(8, rect.bottom + 6);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  private onDocDown = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (this.popover && target && (this.popover.contains(target) || this.trigger.contains(target))) return;
    this.close();
  };

  private onDocKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  close() {
    this.doc.removeEventListener('mousedown', this.onDocDown, true);
    this.doc.removeEventListener('keydown', this.onDocKey, true);
    this.popover?.remove();
    this.popover = null;
    this.trigger.setAttribute('aria-expanded', 'false');
  }

  destroy() {
    this.close();
    this.trigger.remove();
  }
}
