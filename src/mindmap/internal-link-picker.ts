import type { App, TFile } from 'obsidian';
import { t } from '../lang/helpers';

export const MAX_VISIBLE_LINK_FILES = 100;

export interface InternalLinkFileEntry {
  file: any;
  path: string;
  name: string;
  title: string;
  folder: string;
  extension: string;
  isMarkdown: boolean;
  isCurrent: boolean;
  mtime: number;
  recentRank: number;
}

export interface PickerAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface InternalLinkPickerOptions {
  app: App | any;
  sourcePath?: string;
  anchorRect?: PickerAnchorRect | null;
  onSelect: (entry: InternalLinkFileEntry, rawFiles: any[]) => void;
  onCancel?: () => void;
}

function getRawVaultFiles(app: any): any[] {
  const vault = app?.vault;
  if (!vault) return [];
  if (typeof vault.getFiles === 'function') {
    const files = vault.getFiles();
    if (Array.isArray(files)) return files;
  }
  if (typeof vault.getMarkdownFiles === 'function') {
    const mdFiles = vault.getMarkdownFiles();
    if (Array.isArray(mdFiles)) return mdFiles;
  }
  return [];
}

function dirnameFromPath(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx > 0 ? filePath.slice(0, idx) : '';
}

function basenameFromPath(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

function extensionFromName(file: any, name: string): string {
  if (typeof file?.extension === 'string' && file.extension.length > 0) {
    return file.extension.toLowerCase();
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

function compareEntries(a: InternalLinkFileEntry, b: InternalLinkFileEntry): number {
  if (a.isMarkdown !== b.isMarkdown) return a.isMarkdown ? -1 : 1;
  if (a.isCurrent !== b.isCurrent) return a.isCurrent ? 1 : -1;
  if (a.recentRank !== b.recentRank) return a.recentRank - b.recentRank;
  if (a.mtime !== b.mtime) return b.mtime - a.mtime;
  const titleCmp = a.title.localeCompare(b.title);
  if (titleCmp !== 0) return titleCmp;
  return a.path.localeCompare(b.path);
}

function isSubsequence(needle: string, haystack: string): boolean {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack.charCodeAt(hi) === needle.charCodeAt(ni)) ni++;
  }
  return ni === needle.length;
}

export function collectVaultLinkFiles(app: any, currentPath = ''): InternalLinkFileEntry[] {
  const rawFiles = getRawVaultFiles(app);
  const lastOpen: string[] = app?.workspace?.getLastOpenFiles?.() || [];
  const recentMap = new Map<string, number>();
  for (let i = 0; i < lastOpen.length; i++) {
    const p = lastOpen[i];
    if (typeof p === 'string' && p && !recentMap.has(p)) {
      recentMap.set(p, i);
    }
  }

  const seen = new Set<string>();
  const entries: InternalLinkFileEntry[] = [];
  for (let i = 0; i < rawFiles.length; i++) {
    const file = rawFiles[i];
    const filePath = typeof file?.path === 'string' ? file.path : '';
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);

    const name = typeof file?.name === 'string' && file.name ? file.name : basenameFromPath(filePath);
    const extension = extensionFromName(file, name);
    const isMarkdown = extension === 'md';
    const title = isMarkdown
      ? (typeof file?.basename === 'string' && file.basename ? file.basename : name.replace(/\.md$/i, ''))
      : name;
    const parentPath = file?.parent?.path;
    const folder = typeof parentPath === 'string' && parentPath && parentPath !== '/'
      ? parentPath
      : dirnameFromPath(filePath);
    const isCurrent = !!currentPath && filePath === currentPath;
    const mtime = Number(file?.stat?.mtime || 0);
    const recentRank = recentMap.has(filePath) ? recentMap.get(filePath)! : Number.POSITIVE_INFINITY;

    entries.push({
      file,
      path: filePath,
      name,
      title,
      folder,
      extension,
      isMarkdown,
      isCurrent,
      mtime,
      recentRank
    });
  }

  entries.sort(compareEntries);
  return entries;
}

export function filterVaultLinkFiles(entries: InternalLinkFileEntry[], query: string): InternalLinkFileEntry[] {
  const trimmed = String(query || '').trim();
  if (!trimmed) return entries.slice();

  const q = trimmed.toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ entry: InternalLinkFileEntry; score: number }> = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const titleLower = entry.title.toLowerCase();
    const pathLower = entry.path.toLowerCase();
    let score = -1;

    if (titleLower === q) {
      score = 0;
    } else if (titleLower.indexOf(q) === 0) {
      score = 1;
    } else if (titleLower.indexOf(q) !== -1) {
      score = 2;
    } else if (pathLower.indexOf(q) !== -1) {
      score = 3;
    } else if (tokens.length > 1 && tokens.every(tok => pathLower.indexOf(tok) !== -1)) {
      score = 4;
    } else if (isSubsequence(q, titleLower)) {
      score = 5;
    } else if (isSubsequence(q, pathLower)) {
      score = 6;
    }

    if (score >= 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    const ae = a.entry;
    const be = b.entry;
    if (ae.isMarkdown !== be.isMarkdown) return ae.isMarkdown ? -1 : 1;
    if (ae.isCurrent !== be.isCurrent) return ae.isCurrent ? 1 : -1;
    if (ae.recentRank !== be.recentRank) return ae.recentRank - be.recentRank;
    if (ae.mtime !== be.mtime) return be.mtime - ae.mtime;
    if (ae.path.length !== be.path.length) return ae.path.length - be.path.length;
    return ae.path.localeCompare(be.path);
  });

  return scored.map(item => item.entry);
}

export function formatInternalLink(app: any, file: TFile | any, sourcePath = '', allFiles?: any[]): string {
  const manager = app?.fileManager;
  if (manager && typeof manager.generateMarkdownLink === 'function') {
    const generated = manager.generateMarkdownLink(file, sourcePath);
    if (typeof generated === 'string' && generated.trim()) {
      return generated.trim();
    }
  }

  const filePath = typeof file?.path === 'string' ? file.path : '';
  if (!filePath) return '';

  const name = typeof file?.name === 'string' && file.name ? file.name : basenameFromPath(filePath);
  const extension = extensionFromName(file, name);
  if (extension !== 'md') {
    return `[[${filePath}]]`;
  }

  const pathWithoutMd = filePath.replace(/\.md$/i, '');
  const basename = typeof file?.basename === 'string' && file.basename ? file.basename : name.replace(/\.md$/i, '');
  const baseLower = basename.toLowerCase();
  let duplicate = false;
  if (Array.isArray(allFiles)) {
    let count = 0;
    for (let i = 0; i < allFiles.length; i++) {
      const other = allFiles[i];
      const otherPath = typeof other?.path === 'string' ? other.path : '';
      if (!otherPath) continue;
      const otherName = typeof other?.name === 'string' && other.name ? other.name : basenameFromPath(otherPath);
      if (extensionFromName(other, otherName) !== 'md') continue;
      const otherBase = typeof other?.basename === 'string' && other.basename
        ? other.basename
        : otherName.replace(/\.md$/i, '');
      if (otherBase.toLowerCase() === baseLower) {
        count++;
        if (count > 1) {
          duplicate = true;
          break;
        }
      }
    }
  }

  return duplicate ? `[[${pathWithoutMd}]]` : `[[${basename}]]`;
}

export function computePickerPosition(
  anchor: PickerAnchorRect | null,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8
): { left: number; top: number } {
  const vw = Math.max(0, viewport.width || 0);
  const vh = Math.max(0, viewport.height || 0);
  const width = Math.max(0, size.width || 0);
  const height = Math.max(0, size.height || 0);
  const maxLeft = Math.max(margin, vw - width - margin);
  const maxTop = Math.max(margin, vh - height - margin);

  if (!anchor || vw < 520) {
    const left = Math.max(margin, Math.min((vw - width) / 2, maxLeft));
    const top = Math.max(margin, Math.min(Math.min(72, Math.max(margin, (vh - height) / 4)), maxTop));
    return { left: Math.round(left), top: Math.round(top) };
  }

  let left = anchor.left;
  let top = anchor.bottom + 4;
  if (top + height > vh - margin) {
    const spaceAbove = anchor.top - margin - 4;
    const spaceBelow = vh - margin - anchor.bottom - 4;
    if (anchor.top - height - 4 >= margin || spaceAbove > spaceBelow) {
      top = anchor.top - height - 4;
    }
  }

  left = Math.max(margin, Math.min(left, maxLeft));
  top = Math.max(margin, Math.min(top, maxTop));
  return { left: Math.round(left), top: Math.round(top) };
}

function isImeCompositionKey(e: KeyboardEvent): boolean {
  return !!(e.isComposing || (e as any).keyCode === 229 || e.key === 'Process');
}

function isCoarsePointer(doc: Document): boolean {
  const win = doc?.defaultView;
  if (!win || typeof win.matchMedia !== 'function') return false;
  try {
    return !!win.matchMedia('(pointer: coarse)')?.matches;
  } catch (_) {
    return false;
  }
}

export default class InternalLinkPicker {
  element: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private clearBtn: HTMLButtonElement | null = null;
  private listEl: HTMLElement | null = null;
  private footerEl: HTMLElement | null = null;
  private allEntries: InternalLinkFileEntry[] = [];
  private rawFiles: any[] = [];
  private visibleEntries: InternalLinkFileEntry[] = [];
  private itemButtons: HTMLButtonElement[] = [];
  private activeIndex = 0;
  private anchorRect: PickerAnchorRect | null = null;
  private onSelect?: (entry: InternalLinkFileEntry, rawFiles: any[]) => void;
  private onCancel?: () => void;
  private chosen = false;

  constructor(private doc: Document) {}

  get isOpen(): boolean {
    return !!this.element;
  }

  open(options: InternalLinkPickerOptions) {
    this.close(false);
    this.chosen = false;
    this.onSelect = options.onSelect;
    this.onCancel = options.onCancel;
    this.anchorRect = options.anchorRect || null;
    this.rawFiles = getRawVaultFiles(options.app);
    this.allEntries = collectVaultLinkFiles(options.app, options.sourcePath || '');

    const doc = this.doc;
    const panel = doc.createElement('div');
    panel.className = 'mm-internal-link-picker';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t('Insert internal link'));
    panel.tabIndex = -1;

    const header = doc.createElement('div');
    header.className = 'mm-link-picker-header';

    const searchIcon = doc.createElement('span');
    searchIcon.className = 'mm-link-picker-search-icon';
    searchIcon.setAttribute('aria-hidden', 'true');
    searchIcon.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>';

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'mm-link-picker-input';
    input.placeholder = t('Search files to link...');
    input.setAttribute('aria-label', t('Search files to link...'));
    input.addEventListener('input', () => this.renderList(input.value));

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'mm-link-picker-clear';
    clearBtn.textContent = '×';
    clearBtn.hidden = true;
    clearBtn.setAttribute('aria-label', t('Clear search'));
    clearBtn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    clearBtn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      input.value = '';
      this.renderList('');
      input.focus?.();
    });

    header.append(searchIcon, input, clearBtn);

    const list = doc.createElement('div');
    list.className = 'mm-link-picker-list';
    list.setAttribute('role', 'listbox');

    const footer = doc.createElement('div');
    footer.className = 'mm-link-picker-footer';
    footer.hidden = true;

    panel.append(header, list, footer);

    this.element = panel;
    this.inputEl = input;
    this.clearBtn = clearBtn;
    this.listEl = list;
    this.footerEl = footer;

    this.renderList('');
    doc.body.appendChild(panel);
    this.position();

    doc.addEventListener('mousedown', this.onDocMouseDown, true);
    doc.addEventListener('keydown', this.onDocKeyDown, true);
    doc.addEventListener('scroll', this.onDocScroll, true);
    doc.defaultView?.addEventListener?.('resize', this.onResize);

    const vw = doc.documentElement?.clientWidth || doc.defaultView?.innerWidth || 1200;
    if (vw >= 520 && !isCoarsePointer(doc)) {
      input.focus?.({ preventScroll: true });
    } else {
      panel.focus?.({ preventScroll: true });
    }
  }

  private renderList(query: string) {
    const list = this.listEl;
    const footer = this.footerEl;
    if (!list || !footer) return;

    if (this.clearBtn) {
      this.clearBtn.hidden = !query;
    }

    const filtered = filterVaultLinkFiles(this.allEntries, query);
    const shown = filtered.slice(0, MAX_VISIBLE_LINK_FILES);
    this.visibleEntries = shown;
    this.itemButtons = [];
    this.activeIndex = 0;

    while (list.firstChild) {
      list.removeChild(list.firstChild);
    }

    if (!shown.length) {
      const empty = this.doc.createElement('div');
      empty.className = 'mm-link-picker-empty';
      empty.textContent = this.allEntries.length === 0 ? t('No files in vault') : t('No matching files');
      list.appendChild(empty);
      footer.hidden = true;
      footer.textContent = '';
      return;
    }

    const doc = this.doc;
    for (let i = 0; i < shown.length; i++) {
      const entry = shown[i];
      const item = doc.createElement('button');
      item.type = 'button';
      item.className = 'mm-link-picker-item' + (i === 0 ? ' is-active' : '');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      item.title = entry.path;
      item.dataset.mmPath = entry.path;

      const icon = doc.createElement('span');
      icon.className = 'mm-link-picker-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = entry.isMarkdown
        ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 1.75H4a1.25 1.25 0 0 0-1.25 1.25v10A1.25 1.25 0 0 0 4 14.25h8A1.25 1.25 0 0 0 13.25 13V5.5Z"/><path d="M9.25 1.75V5.75h4"/><path d="M5.5 8.5h5M5.5 11h3.5"/></svg>'
        : '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 1.75H4a1.25 1.25 0 0 0-1.25 1.25v10A1.25 1.25 0 0 0 4 14.25h8A1.25 1.25 0 0 0 13.25 13V5.5Z"/><path d="M9.25 1.75V5.75h4"/></svg>';

      const info = doc.createElement('span');
      info.className = 'mm-link-picker-info';
      const titleEl = doc.createElement('span');
      titleEl.className = 'mm-link-picker-title';
      titleEl.textContent = entry.title;
      info.appendChild(titleEl);
      if (entry.folder) {
        const folderEl = doc.createElement('span');
        folderEl.className = 'mm-link-picker-folder';
        folderEl.textContent = entry.folder;
        info.appendChild(folderEl);
      }

      item.append(icon, info);

      if (entry.isCurrent) {
        const tag = doc.createElement('span');
        tag.className = 'mm-link-picker-tag';
        tag.textContent = t('Current');
        item.appendChild(tag);
      } else if (!entry.isMarkdown && entry.extension) {
        const ext = doc.createElement('span');
        ext.className = 'mm-link-picker-ext';
        ext.textContent = entry.extension.toUpperCase();
        item.appendChild(ext);
      }

      const index = i;
      item.addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
      });
      item.addEventListener('mouseenter', () => this.setActiveIndex(index));
      item.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        this.choose(entry);
      });

      list.appendChild(item);
      this.itemButtons.push(item);
    }

    if (filtered.length > MAX_VISIBLE_LINK_FILES) {
      footer.hidden = false;
      footer.textContent = t('Showing {shown} of {total} files, type to filter')
        .replace('{shown}', String(shown.length))
        .replace('{total}', String(filtered.length));
    } else {
      footer.hidden = true;
      footer.textContent = '';
    }
  }

  private setActiveIndex(nextIndex: number, scroll = false) {
    if (!this.itemButtons.length) return;
    const count = this.itemButtons.length;
    const wrapped = ((nextIndex % count) + count) % count;
    const prevBtn = this.itemButtons[this.activeIndex];
    if (prevBtn) {
      prevBtn.classList.remove('is-active');
      prevBtn.setAttribute('aria-selected', 'false');
    }
    this.activeIndex = wrapped;
    const nextBtn = this.itemButtons[wrapped];
    if (nextBtn) {
      nextBtn.classList.add('is-active');
      nextBtn.setAttribute('aria-selected', 'true');
      if (scroll && typeof nextBtn.scrollIntoView === 'function') {
        nextBtn.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  private choose(entry: InternalLinkFileEntry) {
    if (this.chosen) return;
    this.chosen = true;
    const onSelect = this.onSelect;
    const rawFiles = this.rawFiles;
    this.close(false);
    if (onSelect) onSelect(entry, rawFiles);
  }

  private position() {
    if (!this.element) return;
    const rect = this.element.getBoundingClientRect?.();
    const size = {
      width: rect && rect.width ? rect.width : 320,
      height: rect && rect.height ? rect.height : 360
    };
    const vw = this.doc.documentElement?.clientWidth || this.doc.defaultView?.innerWidth || 1200;
    const vh = this.doc.documentElement?.clientHeight || this.doc.defaultView?.innerHeight || 800;
    const pos = computePickerPosition(this.anchorRect, size, { width: vw, height: vh }, 8);
    this.element.style.left = `${pos.left}px`;
    this.element.style.top = `${pos.top}px`;
  }

  private onDocMouseDown = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (this.element && target && typeof this.element.contains === 'function' && this.element.contains(target)) {
      return;
    }
    this.close(true);
  };

  private onDocScroll = (e: Event) => {
    const target = e.target as Node | null;
    if (this.element && target && typeof this.element.contains === 'function' && this.element.contains(target)) {
      return;
    }
    this.close(true);
  };

  private onDocKeyDown = (e: KeyboardEvent) => {
    if (!this.element || isImeCompositionKey(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      this.setActiveIndex(this.activeIndex + 1, true);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.setActiveIndex(this.activeIndex - 1, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const entry = this.visibleEntries[this.activeIndex];
      if (entry) this.choose(entry);
    }
  };

  private onResize = () => {
    this.position();
  };

  close(notifyCancel = false) {
    const wasOpen = !!this.element;
    const onCancel = this.onCancel;

    this.doc.removeEventListener('mousedown', this.onDocMouseDown, true);
    this.doc.removeEventListener('keydown', this.onDocKeyDown, true);
    this.doc.removeEventListener('scroll', this.onDocScroll, true);
    this.doc.defaultView?.removeEventListener?.('resize', this.onResize);

    this.element?.remove();
    this.element = null;
    this.inputEl = null;
    this.clearBtn = null;
    this.listEl = null;
    this.footerEl = null;
    this.allEntries = [];
    this.rawFiles = [];
    this.visibleEntries = [];
    this.itemButtons = [];
    this.activeIndex = 0;
    this.anchorRect = null;
    this.onSelect = undefined;
    this.onCancel = undefined;

    if (notifyCancel && wasOpen && onCancel) {
      onCancel();
    }
  }
}
