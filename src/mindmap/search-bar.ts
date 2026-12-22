import MindMap from './mindmap';
import INode from './INode';
import { t } from '../lang/helpers';

export interface SearchMatch {
  node: INode;
}

export function findMatchingNodes(
  nodes: INode[],
  query: string,
  options: { caseSensitive?: boolean } = {}
): INode[] {
  if (!query) return [];
  const needle = options.caseSensitive ? query : query.toLowerCase();
  const matched: INode[] = [];
  for (const node of nodes) {
    if (node.virtualSource) continue;
    const text = String(node.data?.text ?? '');
    const haystack = options.caseSensitive ? text : text.toLowerCase();
    if (haystack.includes(needle)) matched.push(node);
  }
  return matched;
}

export function replaceAllText(
  text: string,
  query: string,
  replacement: string,
  options: { caseSensitive?: boolean } = {}
): string {
  if (!query) return text;
  const flags = options.caseSensitive ? 'g' : 'gi';
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, flags), () => replacement);
}

/** Floating Ctrl/Cmd+F search & replace bar for the active mind map page. */
export default class MindMapSearchBar {
  element: HTMLElement;
  private doc: Document;
  private searchInput: HTMLInputElement;
  private replaceInput: HTMLInputElement;
  private replaceRow: HTMLElement;
  private toggleReplaceBtn: HTMLButtonElement;
  private caseBtn: HTMLButtonElement;
  private countEl: HTMLElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private replaceOneBtn: HTMLButtonElement;
  private replaceAllBtn: HTMLButtonElement;
  private matches: INode[] = [];
  private activeIndex = -1;
  private caseSensitive = false;
  private replaceVisible = false;

  constructor(private map: MindMap, host: HTMLElement) {
    this.doc = host.ownerDocument;
    this.element = this.doc.createElement('div');
    this.element.className = 'mm-search-bar';
    this.element.setAttribute('role', 'search');
    this.element.setAttribute('aria-label', t('Find in map'));
    this.element.hidden = true;

    const row1 = this.doc.createElement('div');
    row1.className = 'mm-search-row';

    this.toggleReplaceBtn = this.makeBtn('▸', t('Toggle replace'), () => {
      this.setReplaceVisible(!this.replaceVisible);
    }, 'mm-search-toggle-replace');

    this.searchInput = this.doc.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.className = 'mm-search-input';
    this.searchInput.placeholder = t('Find in map...');
    this.searchInput.setAttribute('aria-label', t('Find in map'));
    this.searchInput.addEventListener('input', () => this.refreshMatches(true));
    this.searchInput.addEventListener('keydown', this.handleInputKeydown);

    this.countEl = this.doc.createElement('span');
    this.countEl.className = 'mm-search-count';
    this.countEl.textContent = '0/0';

    this.caseBtn = this.makeBtn('Aa', t('Case sensitive'), () => {
      this.caseSensitive = !this.caseSensitive;
      this.caseBtn.setAttribute('aria-pressed', String(this.caseSensitive));
      this.refreshMatches(true);
    }, 'mm-search-case');
    this.caseBtn.setAttribute('aria-pressed', 'false');

    this.prevBtn = this.makeBtn('↑', t('Previous match'), () => this.step(-1));
    this.nextBtn = this.makeBtn('↓', t('Next match'), () => this.step(1));
    const closeBtn = this.makeBtn('×', t('Close'), () => this.close(), 'mm-search-close');

    row1.append(this.toggleReplaceBtn, this.searchInput, this.countEl, this.caseBtn, this.prevBtn, this.nextBtn, closeBtn);

    this.replaceRow = this.doc.createElement('div');
    this.replaceRow.className = 'mm-search-row mm-search-replace-row';
    this.replaceRow.hidden = true;

    this.replaceInput = this.doc.createElement('input');
    this.replaceInput.type = 'text';
    this.replaceInput.className = 'mm-search-input';
    this.replaceInput.placeholder = t('Replace with...');
    this.replaceInput.setAttribute('aria-label', t('Replace with...'));
    this.replaceInput.addEventListener('keydown', this.handleReplaceKeydown);

    this.replaceOneBtn = this.makeBtn(t('Replace'), t('Replace'), () => this.replaceCurrent(), 'mm-search-action');
    this.replaceAllBtn = this.makeBtn(t('Replace all'), t('Replace all'), () => this.replaceAll(), 'mm-search-action');

    this.replaceRow.append(this.replaceInput, this.replaceOneBtn, this.replaceAllBtn);
    this.element.append(row1, this.replaceRow);
    host.appendChild(this.element);

    this.map.on('mindMapChange', this.handleMapChange);
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  private makeBtn(text: string, title: string, onClick: () => void, cls = 'mm-search-btn'): HTMLButtonElement {
    const btn = this.doc.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = text;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.addEventListener('click', onClick);
    return btn;
  }

  private setReplaceVisible(visible: boolean) {
    this.replaceVisible = visible;
    this.replaceRow.hidden = !visible;
    this.toggleReplaceBtn.textContent = visible ? '▾' : '▸';
    this.toggleReplaceBtn.setAttribute('aria-expanded', String(visible));
  }

  open(withReplace = false) {
    this.map.finishEditingForHistory();
    this.element.hidden = false;
    if (withReplace) this.setReplaceVisible(true);
    this.searchInput.focus({ preventScroll: true });
    this.searchInput.select();
    this.refreshMatches(false);
  }

  close() {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.clearHighlights();
    this.matches = [];
    this.activeIndex = -1;
    this.map.focusAfterHistory();
  }

  private handleMapChange = () => {
    if (!this.element.hidden) this.refreshMatches(false);
  };

  private handleInputKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.step(event.shiftKey ? -1 : 1);
    }
  };

  private handleReplaceKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.ctrlKey || event.metaKey) this.replaceAll();
      else this.replaceCurrent();
    }
  };

  private collectNodes(): INode[] {
    const nodes: INode[] = [];
    if (!this.map.root) return nodes;
    this.map.traverseAll((node: INode) => {
      if (!node.virtualSource) nodes.push(node);
    });
    return nodes;
  }

  private clearHighlights() {
    for (const node of this.matches) {
      node.containEl?.classList.remove('mm-search-match', 'mm-search-current');
    }
    this.map.appEl?.querySelectorAll('.mm-search-match, .mm-search-current').forEach((el: Element) => {
      el.classList.remove('mm-search-match', 'mm-search-current');
    });
  }

  refreshMatches(jumpToFirst: boolean) {
    const prevNode = this.matches[this.activeIndex];
    this.clearHighlights();
    const query = this.searchInput.value;
    this.matches = findMatchingNodes(this.collectNodes(), query, { caseSensitive: this.caseSensitive });
    for (const node of this.matches) {
      node.containEl?.classList.add('mm-search-match');
    }
    if (!this.matches.length) {
      this.activeIndex = -1;
      this.updateUI();
      return;
    }
    if (!jumpToFirst && prevNode) {
      const preserved = this.matches.indexOf(prevNode);
      this.activeIndex = preserved >= 0 ? preserved : 0;
    } else {
      this.activeIndex = 0;
    }
    this.updateUI();
    if (jumpToFirst) this.focusMatch(this.activeIndex);
    else this.markActive();
  }

  step(delta: 1 | -1) {
    if (!this.matches.length) {
      this.refreshMatches(true);
      return;
    }
    const len = this.matches.length;
    this.activeIndex = ((this.activeIndex < 0 ? 0 : this.activeIndex) + delta + len) % len;
    this.focusMatch(this.activeIndex);
  }

  private markActive() {
    for (const node of this.matches) node.containEl?.classList.remove('mm-search-current');
    const active = this.matches[this.activeIndex];
    if (active) active.containEl?.classList.add('mm-search-current');
    this.updateUI();
  }

  private focusMatch(index: number) {
    const target = this.matches[index];
    if (!target) return;
    // Expand collapsed ancestors so hidden matches become visible immediately.
    let expandedAny = false;
    let cursor = target.parent;
    while (cursor) {
      if (!cursor.isExpand) {
        cursor.expand();
        expandedAny = true;
      }
      cursor = cursor.parent;
    }
    if (expandedAny) this.map.refresh();
    this.map.setSelectedNodes([target], target, false);
    this.map.centerOnNode(target);
    this.markActive();
  }

  private replaceCurrent() {
    const query = this.searchInput.value;
    const active = this.matches[this.activeIndex];
    if (!query || !active) return;
    const oldText = String(active.data.text || '');
    const newText = replaceAllText(oldText, query, this.replaceInput.value, { caseSensitive: this.caseSensitive });
    if (newText !== oldText) {
      this.map.execute('changeNodeText', { node: active, oldText, text: newText });
    }
    this.refreshMatches(false);
    if (this.matches.length) this.focusMatch(this.activeIndex);
  }

  private replaceAll() {
    const query = this.searchInput.value;
    if (!query || !this.matches.length) return;
    const replacement = this.replaceInput.value;
    const changes: Array<{ node: INode; oldText: string; newText: string }> = [];
    for (const node of this.matches) {
      const oldText = String(node.data.text || '');
      const newText = replaceAllText(oldText, query, replacement, { caseSensitive: this.caseSensitive });
      if (newText !== oldText) changes.push({ node, oldText, newText });
    }
    if (!changes.length) return;
    this.map.execute('batchChangeNodeText', { changes });
    this.refreshMatches(false);
  }

  private updateUI() {
    const total = this.matches.length;
    const current = total && this.activeIndex >= 0 ? this.activeIndex + 1 : 0;
    this.countEl.textContent = `${current}/${total}`;
    const empty = total === 0;
    this.prevBtn.disabled = empty;
    this.nextBtn.disabled = empty;
    this.replaceOneBtn.disabled = empty;
    this.replaceAllBtn.disabled = empty;
  }

  destroy() {
    this.map.off('mindMapChange', this.handleMapChange);
    this.clearHighlights();
    this.element.remove();
  }
}
