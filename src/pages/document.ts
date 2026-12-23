import { extractRelations, relationsMarkdown, RelationData } from '../relations/model';
import { extractSummaries, summaryMarkdown, SummaryData } from '../summary/markdown';
import { extractPageLayout, layoutMarkdown, LayoutDirection } from '../mindmap/layout-config';
import { extractPageTheme, themeMarkdown, PageThemeConfig } from '../mindmap/theme-config';
import { extractBoundaries, boundariesMarkdown, BoundaryData } from '../boundaries/model';
import { cleanPageName, composePage, composeSinglePage, newPageId, PageMeta, serializePages, splitPages } from './model';

export interface PageState {
  meta: PageMeta;
  /** Full page block source; unloaded pages are written back untouched. */
  content: string;
  tree: string;
  relations: { entries: RelationData[]; preserved: string; raw: string };
  summaries: { entries: SummaryData[]; preserved: string; raw: string };
  layout: { direct?: LayoutDirection; preserved: string; raw: string };
  layoutDirect?: LayoutDirection;
  boundaries?: { entries: BoundaryData[]; preserved: string; raw: string };
  theme?: { config?: PageThemeConfig; preserved: string; raw: string };
  relationsMarkdown: string;
  summariesMarkdown: string;
  layoutMarkdown: string;
  boundariesMarkdown?: string;
  themeMarkdown?: string;
  data?: any;
}

export interface PageSnapshot {
  tree: string;
  relationsMarkdown: string;
  summariesMarkdown: string;
  layoutMarkdown?: string;
  boundariesMarkdown?: string;
  themeMarkdown?: string;
  relations: PageState['relations'];
  summaries: PageState['summaries'];
  layout?: PageState['layout'];
  layoutDirect?: LayoutDirection;
  boundaries?: PageState['boundaries'];
  theme?: PageState['theme'];
}

/**
 * The page set of one note. Keeps per-page source so pages that were never opened
 * are not rewritten, and turns the file into a single document on save.
 */
export class PageDocument {
  pages: PageState[] = [];
  activePageId = '';
  marked = false;
  error = '';

  /** `pagesSource` is the document body after file-wide grafts were removed. */
  constructor(pagesSource: string, keepActiveId = '', nameFor = (index: number) => `Page ${index + 1}`) {
    const split = splitPages(pagesSource);
    this.marked = split.marked;
    this.error = split.error;
    this.pages = split.pages.map((chunk, index) => {
      const theme = typeof extractPageTheme === 'function' ? extractPageTheme(chunk.body) : { main: chunk.body, config: undefined, preserved: '', raw: '' };
      const boundaries = typeof extractBoundaries === 'function' ? extractBoundaries(theme.main) : { main: theme.main, entries: [], preserved: '', raw: '' };
      const layout = extractPageLayout(boundaries.main);
      const relations = extractRelations(layout.main);
      const summaries = extractSummaries(relations.main);
      return {
        // An unnamed page still needs a marker name once the note becomes multi-page.
        meta: { id: chunk.meta.id, name: cleanPageName(chunk.meta.name) || nameFor(index) },
        content: chunk.body,
        tree: summaries.main,
        relations: { entries: relations.entries, preserved: relations.preserved, raw: relations.raw },
        summaries: { entries: summaries.entries, preserved: summaries.preserved, raw: summaries.raw },
        layout: { direct: layout.direct, preserved: layout.preserved, raw: layout.raw },
        layoutDirect: layout.direct,
        boundaries: { entries: boundaries.entries, preserved: boundaries.preserved, raw: boundaries.raw },
        theme: { config: theme.config, preserved: theme.preserved, raw: theme.raw },
        relationsMarkdown: relations.preserved || relationsMarkdown(relations.entries),
        summariesMarkdown: summaries.preserved || summaryMarkdown(summaries.entries),
        layoutMarkdown: layout.preserved || layoutMarkdown(layout.direct),
        boundariesMarkdown: boundaries.preserved || (typeof boundariesMarkdown === 'function' ? boundariesMarkdown(boundaries.entries) : ''),
        themeMarkdown: theme.preserved || (typeof themeMarkdown === 'function' ? themeMarkdown(theme.config) : '')
      };
    });
    this.activePageId = this.pages.some(page => page.meta.id === keepActiveId) ? keepActiveId : this.pages[0].meta.id;
  }

  active(): PageState {
    return this.pages.find(page => page.meta.id === this.activePageId) || this.pages[0];
  }

  find(id: string): PageState | undefined {
    return this.pages.find(page => page.meta.id === id);
  }

  setActive(id: string): boolean {
    if (id === this.activePageId || !this.find(id)) return false;
    this.activePageId = id;
    return true;
  }

  capture(id: string, snapshot: PageSnapshot) {
    const page = this.find(id);
    if (!page) return;
    page.tree = snapshot.tree;
    page.relationsMarkdown = snapshot.relationsMarkdown;
    page.summariesMarkdown = snapshot.summariesMarkdown;
    page.layoutDirect = snapshot.layoutDirect;
    page.layout = snapshot.layout || { direct: snapshot.layoutDirect, preserved: '', raw: '' };
    page.layoutMarkdown = snapshot.layoutMarkdown ?? (page.layout.preserved || layoutMarkdown(page.layoutDirect));
    if (snapshot.boundaries) page.boundaries = snapshot.boundaries;
    if (snapshot.boundariesMarkdown !== undefined) page.boundariesMarkdown = snapshot.boundariesMarkdown;
    if (snapshot.theme) page.theme = snapshot.theme;
    if (snapshot.themeMarkdown !== undefined) page.themeMarkdown = snapshot.themeMarkdown;
    page.relations = snapshot.relations;
    page.summaries = snapshot.summaries;
    page.content = composePage(page.tree, page.relationsMarkdown, page.summariesMarkdown, page.layoutMarkdown, page.boundariesMarkdown || '', page.themeMarkdown || '');
    page.data = undefined;
  }

  add(name: string, tree: string): PageState {
    const meta: PageMeta = { id: newPageId(), name: cleanPageName(name) || name };
    const page: PageState = {
      meta, content: tree, tree,
      relations: { entries: [], preserved: '', raw: '' },
      summaries: { entries: [], preserved: '', raw: '' },
      layout: { direct: undefined, preserved: '', raw: '' },
      layoutDirect: undefined,
      relationsMarkdown: '', summariesMarkdown: '', layoutMarkdown: ''
    };
    this.pages.push(page);
    this.marked = true;
    this.activePageId = meta.id;
    return page;
  }

  rename(id: string, name: string): boolean {
    const page = this.find(id);
    const clean = cleanPageName(name);
    if (!page || !clean || clean === page.meta.name) return false;
    page.meta.name = clean;
    this.marked = true;
    return true;
  }

  /** Move a page so it ends up at `toIndex` in the final order; ids, content and the active page are untouched. */
  move(id: string, toIndex: number): boolean {
    const from = this.pages.findIndex(page => page.meta.id === id);
    if (from < 0 || toIndex < 0 || toIndex >= this.pages.length || from === toIndex) return false;
    const [page] = this.pages.splice(from, 1);
    this.pages.splice(toIndex, 0, page);
    this.marked = true;
    return true;
  }

  remove(id: string): PageState | undefined {
    if (this.pages.length <= 1) return undefined;
    const index = this.pages.findIndex(page => page.meta.id === id);
    if (index < 0) return undefined;
    const [page] = this.pages.splice(index, 1);
    if (this.activePageId === id) this.activePageId = this.pages[Math.max(0, index - 1)].meta.id;
    return page;
  }

  /** Single-page notes keep their original section order; multi-page notes move grafts last. */
  compose(grafts: string): string {
    if (this.pages.length === 1 && !this.marked) {
      const page = this.pages[0];
      return composeSinglePage(page.tree, page.relationsMarkdown, grafts, page.summariesMarkdown, page.layoutMarkdown, page.boundariesMarkdown || '', page.themeMarkdown || '');
    }
    return [serializePages(this.pages.map(page => ({ meta: page.meta, content: page.content })), true), grafts.trim()].filter(Boolean).join('\n\n');
  }
}
