import { saveExport } from './save-export';
import { standaloneHtml } from './html-export';
import { imageSnapshot, imageFilename } from './image-export';
import { exportXMindBlob } from './xmind-export';
import MindMapPanel from './MindMapPanel';
import { SearchNavigation } from './search/navigation';
import { extractRelations, relationsMarkdown } from './relations/model';
import { extractGrafts, GraftData } from './grafts/model';
import { extractSummaries, findDroppedStructuralLines, prepareMainMarkdown, remapParsedLines, sourceNodeContent, summaryMarkdown } from './summary/markdown';
import { dedentMarkdownBlock, flattenMarkdownTree, hasMarkdownTreeSyntax } from './mindmap/markdown-paste';
import { extractPageLayout, layoutMarkdown } from './mindmap/layout-config';
import { themeMarkdown } from './mindmap/theme-config';
import { unifyMenu } from './mindmap/unified-menu';
import { boundariesMarkdown } from './boundaries/model';
import {
  HoverParent,
  FileManager,
  HoverPopover,
  Menu,
  TextFileView,
  WorkspaceLeaf,
  TFile,
  Notice,
  Platform,
  parseLinktext
} from "obsidian";

import MindMapPlugin from './main'
import { FRONT_MATTER_REGEX } from './constants'
import MindMap from "./mindmap/mindmap";
import INode, { INodeData } from './mindmap/INode'
import MindMapToolbar from './MindMapToolbar';
import MindMapOutline from './MindMapOutline';
import MindMapSearchBar from './mindmap/search-bar';
import ShortcutsModal from './mindmap/shortcuts-modal';
import MindMapIconPanel from './mindmap/icon-panel';
import MindMapMinimap from './mindmap/minimap';
import MindMapStatusCapsule from './mindmap/status-capsule';
import RecentMindMapsMenu from './mindmap/recent-maps';
import PageTabs from './PageTabs';
import { composePage } from './pages/model';
import { PageDocument, PageState } from './pages/document';
import { treeMarkdown } from './pages/serialize';
import { Transformer } from './markmapLib/markmap-lib';
import randomColor from "randomcolor";
import { t } from './lang/helpers'

// import domtoimage from './domtoimage.js'
import domtoimage from './dom-to-image-more.js'

export function uuid(): string {
  function S4() {
    return (((1 + Math.random()) * 0x10000) | 0).toString(16).substring(1);
  }
  return (S4() + S4() + '-' + S4() + '-' + S4());
}
const transformer = new Transformer();

const imageExtensions: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif'
};
const supportedImageExtensions = [...Object.values(imageExtensions), 'jpeg'];

export const mindmapViewType = "mindmapView";
export const mindmapIcon = "blocks";

export type { PageState } from './pages/document';

function transformParsedNode(mapData: any, prepared: ReturnType<typeof prepareMainMarkdown>, includeSource = false): INodeData {
  var flag = true;
  if (mapData.t == 'blockquote') {
    if (mapData.c?.[0]) {
      mapData = mapData.c[0];
      flag = false;
      mapData.v = '> ' + (mapData.v ?? '');
    } else {
      flag = false;
      mapData.v = '> ' + (mapData.v ?? '');
    }
  }
  // Multiple Markdown lists may remain as structural wrappers in Markmap.
  const flattenLists = (nodes: any[]): any[] => nodes.reduce((out: any[], node: any) =>
    out.concat(['bullet_list', 'ordered_list'].includes(node.t) ? flattenLists(node.c || []) : [node]), []);
  mapData.c = flattenLists(mapData.c || []);
  const source = sourceNodeContent(mapData, prepared);
  const marker = { text: source.text, id: source.stableId };
  mapData.v = marker.text;
  const regexResult = /^(?:.* )?\^([a-z0-9\-]+)$/gim.exec(mapData.v);
  const id = source.foldedId || (!['heading', 'list_item'].includes(mapData.t) && regexResult != null ? regexResult[1] : null)

  var map: INodeData = {
    ...(includeSource ? {sourceStartLine: mapData.t === 'root' ? -1 : (mapData.p?.lines?.[0] ?? -1), sourceEndLine: (source as any).endLine ?? mapData.p?.lines?.[1] ?? -1} : {}),
    id: marker.id || id || uuid(),
    summaryMember: !!marker.id,
    stylePreset: prepared.styles.get(mapData.p?.lines?.[0])?.name,
    nodeStyle: prepared.styles.get(mapData.p?.lines?.[0])?.overrides,
    ...(prepared.icons?.get(mapData.p?.lines?.[0])?.length ? { icons: prepared.icons.get(mapData.p?.lines?.[0]) } : {}),
    ...(source.note ? { note: source.note } : {}),
    ...(source.raw ? { raw: true } : {}),
    text: id ? mapData.v.replace(new RegExp(` ?\\^${id}$`, 'im'), '') : mapData.v,
    children: [],
    expanded: true
  };

  if (flag && mapData.c && mapData.c.length) {
    mapData.c.forEach((data: any) => {
      map.children.push(transformParsedNode(data, prepared, includeSource));
    });
  }

  return map;
}

export class MindMapView extends TextFileView implements HoverParent {
  plugin: MindMapPlugin;
  hoverPopover: HoverPopover | null;
  id: string = (this.leaf as any).id;
  mindmap: MindMap | null;
  toolbar: MindMapToolbar | null;
  outline: MindMapOutline | null;
  private outlineMode = Platform.isMobile;
  private splitOutlineSuspendedByPanel = false;
  panel: MindMapPanel | null;
  pageTabs: PageTabs | null;
  recentMapsMenu: RecentMindMapsMenu | null = null;
  pageDocument: PageDocument | null = null;
  /** Source node of a graft whose target may be chosen on another page. */
  pendingGraftSource = '';
  private pendingGraftMeta: { sourceId: string; pageId: string; pageName: string; text: string } | null = null;
  private pendingFocusNodeId = '';
  private graftBar: HTMLElement | null = null;
  private pageErrorShown = false;
  private docUndoStack: Array<{ data: string; activePageId: string }> = [];
  private docRedoStack: Array<{ data: string; activePageId: string }> = [];
  private sessionUndoSnapshots: Array<{ data: string; activePageId: string }> = [];
  private sessionRedoSnapshots: Array<{ data: string; activePageId: string }> = [];
  private recentSavedDocs: Array<{ text: string; at: number }> = [];
  private historyFilePath = '';
  private lastSyncedData = '';
  private restoringDocHistory = false;
  private foreignTrees?: Map<string, INode>;
  private foreignBaselines?: Map<string, string>;
  private graftDocument = { entries: [] as GraftData[], preserved: '', raw: '', main: '' };
  colors: string[] = [];
  timeOut: any = null;
  fileCache: any;
  firstInit: boolean = true;
  yamlString:string=''
  searchNavigation: SearchNavigation;
  searchReady = false;
  private renderGeneration = 0;
  private initTimer?: ReturnType<typeof setTimeout>;
  private imagePicker?: HTMLInputElement;

  getViewType() {
    return mindmapViewType;
  }
  getIcon() {
    return mindmapIcon;
  }

  getDisplayText() {
    return this.file?.basename || "mindmap";
  }

  setColors() {
    var colors:any[] = []
    try{
      if( this.plugin.settings.strokeArray){
         //colors = this.plugin.settings.strokeArray.split(',')
         colors = this.plugin.settings.strokeArray;
      }
    }catch(err){
       console.log(err,'stroke array is error');
    }

    this.colors = this.colors.concat(colors);

    for (var i = 0; i < 50; i++) {
      this.colors.push(randomColor());
    }
  }

  /** Compatibility alias for the old command implementation. */
  exportToSvg() { return this.exportToHtml(); }
  exportToHtml() { return this.exportImage('html', 1); }

  private exportingImage = false;

  private applyUnifiedMenuStyle(menu: Menu) {
    unifyMenu(menu);
  }

  showImageExportMenu(event: MouseEvent) {
    const menu = new Menu(this.app);
    this.applyUnifiedMenuStyle(menu);
    const hasBranchSelection = !!this.mindmap?.getSelectedRoots().some(n => !n.data.isRoot);
    menu.addItem(item => item
      .setTitle(t('Copy image to clipboard'))
      .onClick(() => { void this.copyImageToClipboard(2, false); }));
    if (hasBranchSelection) {
      menu.addItem(item => item
        .setTitle(t('Copy selected branch as image'))
        .onClick(() => { void this.copyImageToClipboard(2, true); }));
      menu.addItem(item => item
        .setTitle(`${t('Export selected branch to PNG')} (2×)`)
        .onClick(() => { void this.exportImage('png', 2, true); }));
    }
    menu.addSeparator();
    (['png', 'jpeg'] as const).forEach(format => {
      [1, 2, 4].forEach(scale => menu.addItem(item => item
        .setTitle(`${t(format === 'png' ? 'Export to PNG' : 'Export to JPEG')} (${scale}×)`)
        .onClick(() => { void this.exportImage(format, scale); })));
    });
    menu.addItem(item => item.setTitle(t('Export to html')).onClick(() => { void this.exportToHtml(); }));
    menu.addItem(item => item.setTitle(t('Export to SVG')).onClick(() => { void this.exportImage('svg', 1); }));
    menu.addItem(item => item.setTitle(t('Export to PDF')).onClick(() => { void this.exportToPdf(); }));
    menu.addItem(item => item.setTitle(t('Export to XMind')).onClick(() => { void this.exportToXmind(); }));
    menu.showAtMouseEvent(event);
  }

  exportToPng(scale: number) { return this.exportImage('png', scale); }
  exportToJpeg(scale: number) { return this.exportImage('jpeg', scale); }

  async exportToXmind() {
    const map = this.mindmap;
    if (!map?.root || this.exportingImage) return;
    this.exportingImage = true;
    try {
      this.commitDraft();
      this.captureActivePage();
      const sheets = this.pages.map(page => {
        const isActive = page.meta.id === this.activePageId;
        const root = isActive ? map.root : this.pageData(page);
        return {
          id: page.meta.id,
          title: page.meta.name || 'Canvas',
          root,
          relations: isActive ? map.relations?.snapshot() : page.relations.entries,
          boundaries: isActive ? map.boundaries?.snapshot() : page.boundaries?.entries,
        };
      });
      const blob = await exportXMindBlob(sheets);
      const sourcePath = this.file?.path || map.path || 'mindmap.md';
      const filename = imageFilename(sourcePath, '', 'xmind');
      const saved = await saveExport(this.app, filename, 'xmind', blob);
      if (saved) new Notice(`${t('XMind exported')}: ${saved}`);
    } catch (error) {
      console.error('XMind export failed', error);
      new Notice(`${t('Export failed')}: ${error instanceof Error ? error.message : error}`);
    } finally {
      this.exportingImage = false;
    }
  }

  async exportToPdf() {
    const map = this.mindmap;
    if (!map?.root || this.exportingImage) return;
    this.exportingImage = true;
    let snapshot: ReturnType<typeof imageSnapshot> | undefined;
    try {
      map.finishEditingForHistory();
      snapshot = imageSnapshot(map);
      await snapshot.ready();
      const options = { scale: 2, quality: 1, bgcolor: snapshot.background,
        filter: (node: Node) => node.nodeType !== 1 || node.ownerDocument!.defaultView!.getComputedStyle(node as Element).display !== 'none' };
      const dataUrl = await domtoimage.toPng(snapshot.element, options);
      snapshot.remove();
      snapshot = undefined;
      const doc = this.contentEl.ownerDocument;
      const iframe = doc.createElement('iframe');
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      doc.body.appendChild(iframe);
      const idoc = iframe.contentDocument!;
      idoc.open();
      idoc.write(`<!doctype html><html><head><style>@page{size:landscape;margin:10mm}body{margin:0;display:flex;align-items:center;justify-content:center;background:${snapshot?.background || '#fff'}}img{max-width:100%;max-height:100vh;object-fit:contain}</style></head><body><img src="${dataUrl}"></body></html>`);
      idoc.close();
      const win = iframe.contentWindow!;
      setTimeout(() => {
        win.focus();
        win.print();
        setTimeout(() => iframe.remove(), 2000);
      }, 150);
    } catch (error) {
      console.error('PDF export failed', error);
      new Notice(`${t('Export failed')}: ${error instanceof Error ? error.message : error}`);
    } finally {
      snapshot?.remove();
      this.exportingImage = false;
    }
  }

  async copyImageToClipboard(scale = 2, selectionOnly = false) {
    const map = this.mindmap;
    if (!map?.root || this.exportingImage) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      new Notice(t('Clipboard image copy is not supported in this environment'));
      return;
    }
    this.exportingImage = true;
    let snapshot: ReturnType<typeof imageSnapshot> | undefined;
    try {
      map.finishEditingForHistory();
      const selectedNodes = selectionOnly ? map.getSelectedNodes() : undefined;
      snapshot = imageSnapshot(map, selectedNodes?.length ? { nodes: selectedNodes } : undefined);
      if (snapshot.width * scale > 32767 || snapshot.height * scale > 32767 ||
          snapshot.width * snapshot.height * scale * scale > 64000000) {
        throw new Error(t('Image too large; use a lower resolution or fold branches'));
      }
      await snapshot.ready();
      const options = { scale, quality: 1, bgcolor: snapshot.background,
        filter: (node: Node) => node.nodeType !== 1 || node.ownerDocument!.defaultView!.getComputedStyle(node as Element).display !== 'none' };
      const dataUrl = await domtoimage.toPng(snapshot.element, options);
      snapshot.remove();
      snapshot = undefined;
      const blob = this.dataURLtoBlob(dataUrl);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      new Notice(t('Image copied to clipboard'));
    } catch (error) {
      console.error('Mind map clipboard copy failed', error);
      new Notice(`${t('Image export failed')}: ${error instanceof Error ? error.message : error}`);
    } finally {
      snapshot?.remove();
      this.exportingImage = false;
    }
  }

  async exportImage(format: 'png' | 'jpeg' | 'html' | 'svg', scale: number, selectionOnly = false) {
    const map = this.mindmap;
    if (!map?.root || this.exportingImage) return;
    this.exportingImage = true;
    let snapshot: ReturnType<typeof imageSnapshot> | undefined;
    try {
      map.finishEditingForHistory();
      const sourcePath = this.file?.path || map.path;
      const pageName = this.pages.length > 1 ? this.pageDocument.active().meta.name : '';
      const filename = imageFilename(sourcePath, pageName, format);
      const selectedNodes = selectionOnly ? map.getSelectedNodes() : undefined;
      snapshot = imageSnapshot(map, selectedNodes?.length ? { nodes: selectedNodes } : undefined);
      // Bound canvas memory; a failed export must leave the original graph usable.
      if (format !== 'html' && format !== 'svg' && (snapshot.width * scale > 32767 || snapshot.height * scale > 32767 ||
          snapshot.width * snapshot.height * scale * scale > 64000000)) {
        throw new Error(t('Image too large; use a lower resolution or fold branches'));
      }
      await snapshot.ready();
      const options = { scale, quality: 1, bgcolor: snapshot.background,
        filter: (node: Node) => node.nodeType !== 1 || node.ownerDocument!.defaultView!.getComputedStyle(node as Element).display !== 'none' };
      let html = '', dataUrl = '';
      if (format === 'html') {
        const title = imageFilename(sourcePath, pageName, 'html').slice(0, -5);
        await domtoimage.toSvg(snapshot.element, { ...options, width: snapshot.width, height: snapshot.height, onclone: (clone: HTMLElement) => {
          html = standaloneHtml(clone, title, snapshot.width, snapshot.height, {
            fit: t('Fit to window'), reset: t('Reset zoom'), zoomIn: t('Zoom in'), zoomOut: t('Zoom out')
          });
        } } as unknown as Parameters<typeof domtoimage.toSvg>[1]);
        if (!html) throw new Error('HTML export did not produce a document');
      } else if (format === 'svg') {
        dataUrl = await domtoimage.toSvg(snapshot.element, { ...options, width: snapshot.width, height: snapshot.height });
      } else {
        dataUrl = await (format === 'png' ? domtoimage.toPng(snapshot.element, options) : domtoimage.toJpeg(snapshot.element, options));
      }
      snapshot.remove();
      snapshot = undefined;
      let data: Blob;
      if (format === 'html') {
        data = new Blob([html], { type: 'text/html;charset=utf-8' });
      } else if (format === 'svg') {
        const svgMarkup = dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')
          ? decodeURIComponent(dataUrl.slice('data:image/svg+xml;charset=utf-8,'.length))
          : dataUrl;
        data = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      } else {
        data = this.dataURLtoBlob(dataUrl);
      }
      const path = await saveExport(this.app, filename, format, data);
      if (!path) return;
      new Notice(`${t(format === 'html' ? 'HTML exported' : 'Image exported')}: ${path}`);
    } catch (error) {
      console.error('Mind map export failed', error);
      new Notice(`${t(format === 'html' ? 'HTML export failed' : 'Image export failed')}: ${error instanceof Error ? error.message : error}`);
    } finally {
      snapshot?.remove();
      this.exportingImage = false;
    }
  }

  dataURLtoBlob(dataUrl: string) {
    var arr = dataUrl.split(','), mime = arr[0].match(/:(.*?);/)[1],
      bstr = atob(arr[1]), n = bstr.length, u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  }

  mindMapChange() {
    this.saveDocument();
  }

  private foreignTreeMap(): Map<string, INode> {
    if (!this.foreignTrees) this.foreignTrees = new Map();
    return this.foreignTrees;
  }

  get pages() {
    return this.pageDocument?.pages || [];
  }

  get activePageId() {
    return this.pageDocument?.activePageId || '';
  }

  /** Capture every loaded page and write the whole document once. */
  saveDocument(captureLive = true) {
    if (!this.mindmap || !this.pageDocument) return;
    const prevData = this.data || this.lastSyncedData || '';
    const prevPageId = this.activePageId;
    this.yamlString = this.getFrontMatter();
    if (captureLive) {
      this.captureActivePage();
      this.captureForeignPages();
    } else {
      this.captureGraftDocument();
    }
    this.data = this.yamlString + this.pageDocument.compose(this.mindmap.grafts?.markdown() || '');
    this.lastSyncedData = this.data;
    this.rememberSavedDoc(this.data);
    if (captureLive && !this.restoringDocHistory && prevData &&
        this.normalizeDocForCompare(prevData) !== this.normalizeDocForCompare(this.data)) {
      if (!this.sessionUndoSnapshots) this.sessionUndoSnapshots = [];
      if (!this.sessionRedoSnapshots) this.sessionRedoSnapshots = [];
      const tr = this.mindmap.exec?.history?.transition || 'none';
      if (tr === 'undo') {
        this.sessionUndoSnapshots.pop();
        this.sessionRedoSnapshots.push({ data: prevData, activePageId: prevPageId });
        if (this.sessionRedoSnapshots.length > 100) this.sessionRedoSnapshots.shift();
      } else if (tr === 'redo') {
        this.sessionRedoSnapshots.pop();
        this.sessionUndoSnapshots.push({ data: prevData, activePageId: prevPageId });
        if (this.sessionUndoSnapshots.length > 100) this.sessionUndoSnapshots.shift();
      } else {
        const last = this.sessionUndoSnapshots[this.sessionUndoSnapshots.length - 1];
        if (!last || this.normalizeDocForCompare(last.data) !== this.normalizeDocForCompare(prevData)) {
          this.sessionUndoSnapshots.push({ data: prevData, activePageId: prevPageId });
          if (this.sessionUndoSnapshots.length > 100) this.sessionUndoSnapshots.shift();
        }
        this.sessionRedoSnapshots.length = 0;
        if (this.docRedoStack?.length) this.docRedoStack.length = 0;
      }
    }
    try {
      this.requestSave();
    } catch (err) {
      console.log(err);
      new Notice(`${t("Save fail")}`);
    }
  }

  private normalizeDocText(value: string): string {
    return (value ?? '').replace(/\r\n/g, '\n');
  }

  private normalizeDocForCompare(value: string): string {
    return this.normalizeDocText(value).trimEnd();
  }

  private rememberSavedDoc(data: string) {
    const norm = this.normalizeDocForCompare(data);
    if (!norm) return;
    if (!this.recentSavedDocs) this.recentSavedDocs = [];
    const now = Date.now();
    this.recentSavedDocs = this.recentSavedDocs.filter(item => now - item.at < 10000);
    this.recentSavedDocs.push({ text: norm, at: now });
    if (this.recentSavedDocs.length > 16) this.recentSavedDocs.shift();
  }

  private isRecentSelfSave(data: string): boolean {
    if (!this.recentSavedDocs?.length) return false;
    const now = Date.now();
    this.recentSavedDocs = this.recentSavedDocs.filter(item => now - item.at < 10000);
    const norm = this.normalizeDocForCompare(data);
    return this.recentSavedDocs.some(item => item.text === norm);
  }

  private flushSessionHistoryToDocument() {
    if (!this.sessionUndoSnapshots?.length) return;
    if (!this.docUndoStack) this.docUndoStack = [];
    for (const snap of this.sessionUndoSnapshots) {
      const prev = this.docUndoStack[this.docUndoStack.length - 1];
      if (!prev || this.normalizeDocForCompare(prev.data) !== this.normalizeDocForCompare(snap.data)) {
        this.docUndoStack.push(snap);
        if (this.docUndoStack.length > 100) this.docUndoStack.shift();
      }
    }
    this.sessionUndoSnapshots.length = 0;
    if (this.sessionRedoSnapshots?.length) this.sessionRedoSnapshots.length = 0;
  }

  private currentDocumentSnapshot(): { data: string; activePageId: string } {
    if (this.mindmap?.root && this.pageDocument) {
      this.yamlString = this.getFrontMatter();
      this.captureActivePage();
      this.captureForeignPages();
      const data = this.yamlString + this.pageDocument.compose(this.mindmap.grafts?.markdown() || '');
      return { data, activePageId: this.activePageId };
    }
    return { data: this.data || this.lastSyncedData || '', activePageId: this.activePageId };
  }

  private pushDocumentUndo(snapshot: { data: string; activePageId: string }) {
    this.flushSessionHistoryToDocument();
    if (!snapshot?.data) return;
    if (!this.docUndoStack) this.docUndoStack = [];
    if (!this.docRedoStack) this.docRedoStack = [];
    const norm = this.normalizeDocForCompare(snapshot.data);
    const prev = this.docUndoStack[this.docUndoStack.length - 1];
    if (prev && this.normalizeDocForCompare(prev.data) === norm) return;
    this.docUndoStack.push({ data: snapshot.data, activePageId: snapshot.activePageId || '' });
    if (this.docUndoStack.length > 100) this.docUndoStack.shift();
    this.docRedoStack.length = 0;
  }

  clearDocumentRedo() {
    if (this.docRedoStack?.length) this.docRedoStack.length = 0;
  }

  canUndoDocument(): boolean {
    return (this.docUndoStack?.length || 0) > 0;
  }

  canRedoDocument(): boolean {
    return (this.docRedoStack?.length || 0) > 0;
  }

  undoDocument(): boolean {
    if (!this.docUndoStack?.length) return false;
    const current = this.currentDocumentSnapshot();
    const target = this.docUndoStack.pop()!;
    if (!this.docRedoStack) this.docRedoStack = [];
    if (this.sessionRedoSnapshots?.length) {
      for (const snap of this.sessionRedoSnapshots) {
        this.docRedoStack.push(snap);
        if (this.docRedoStack.length > 100) this.docRedoStack.shift();
      }
      this.sessionRedoSnapshots.length = 0;
    }
    this.docRedoStack.push(current);
    if (this.docRedoStack.length > 100) this.docRedoStack.shift();
    if (this.sessionUndoSnapshots?.length) this.sessionUndoSnapshots.length = 0;
    this.restoreDocumentSnapshot(target);
    return true;
  }

  redoDocument(): boolean {
    if (!this.docRedoStack?.length) return false;
    const current = this.currentDocumentSnapshot();
    const target = this.docRedoStack.pop()!;
    if (!this.docUndoStack) this.docUndoStack = [];
    this.docUndoStack.push(current);
    if (this.docUndoStack.length > 100) this.docUndoStack.shift();
    if (this.sessionUndoSnapshots?.length) this.sessionUndoSnapshots.length = 0;
    if (this.sessionRedoSnapshots?.length) this.sessionRedoSnapshots.length = 0;
    this.restoreDocumentSnapshot(target);
    return true;
  }

  private restoreDocumentSnapshot(snapshot: { data: string; activePageId: string }) {
    this.restoringDocHistory = true;
    try {
      this.data = snapshot.data;
      this.lastSyncedData = snapshot.data;
      this.rememberSavedDoc(snapshot.data);
      this.yamlString = this.getFrontMatter();
      this.loadPages();
      if (snapshot.activePageId && this.pageDocument?.find(snapshot.activePageId)) {
        this.pageDocument.setActive(snapshot.activePageId);
      }
      this.renderActivePage();
      try {
        this.requestSave?.();
      } catch (err) {
        console.log(err);
      }
    } finally {
      this.restoringDocHistory = false;
    }
  }

  getActivePageMarkdown(): string {
    if (!this.mindmap?.root || !this.pageDocument) return '';
    this.captureActivePage();
    const page = this.activePage();
    if (!page) return '';
    return composePage(page.tree, page.relationsMarkdown, page.summariesMarkdown, page.layoutMarkdown);
  }

  applyFullTextMarkdown(rawInput: string): { ok: boolean; error?: string } {
    if (!this.mindmap || !this.pageDocument) return { ok: false, error: t('Save fail') };
    const normalized = (rawInput ?? '').replace(/\r\n/g, '\n');
    const trimmed = normalized.trim();
    if (!trimmed) return { ok: false, error: t('Outline text cannot be empty') };
    const fmMatch = /^\ufeff?---\n[\s\S]*?\n---(?:\n|$)/.exec(normalized);
    const hasFrontMatter = !!fmMatch;
    const body = (hasFrontMatter ? normalized.slice(fmMatch[0].length) : normalized).trim();
    if (!body) return { ok: false, error: t('Outline text cannot be empty') };
    const isFullDocument = hasFrontMatter || /^<!-- mm:page /m.test(body) || /^<!-- mm:grafts /m.test(body);
    const beforeSnapshot = this.currentDocumentSnapshot();
    try {
      if (isFullDocument) {
        const nextGrafts = extractGrafts(body);
        const nextDoc = new PageDocument(nextGrafts.main, this.activePageId, index => `${t('Page')} ${index + 1}`);
        if (nextDoc.error) return { ok: false, error: t('Invalid page marker preserved') };
        if (!nextDoc.pages.length || !nextDoc.active()?.tree.trim()) {
          return { ok: false, error: t('Outline text cannot be empty') };
        }
        // Validate active page tree before replacing state.
        const dropError = this.validateParsedTree(nextDoc.active().tree);
        if (dropError) return { ok: false, error: dropError };
        this.pushDocumentUndo(beforeSnapshot);
        if (hasFrontMatter) this.yamlString = fmMatch[0].trimEnd() + '\n\n';
        this.graftDocument = nextGrafts;
        this.pageDocument = nextDoc;
        this.foreignTreeMap().clear();
        this.foreignBaselineMap().clear();
        this.renderActivePage();
        this.saveDocument(false);
        return { ok: true };
      }

      const layout = extractPageLayout(body);
      const relations = extractRelations(layout.main);
      const summaries = extractSummaries(relations.main);
      const nextTree = summaries.main.trim();
      if (!nextTree) return { ok: false, error: t('Outline text cannot be empty') };
      // Validate before replacing the live page.
      const dropError = this.validateParsedTree(nextTree);
      if (dropError) return { ok: false, error: dropError };
      const page = this.activePage();
      if (!page) return { ok: false, error: t('Save fail') };
      this.pushDocumentUndo(beforeSnapshot);
      const hasRelations = !!relations.raw || !!relations.preserved;
      const hasSummaries = !!summaries.raw || !!summaries.preserved;
      const hasLayout = !!layout.raw || !!layout.preserved;
      this.pageDocument.capture(page.meta.id, {
        tree: nextTree,
        relationsMarkdown: hasRelations ? (relations.preserved || relationsMarkdown(relations.entries)) : page.relationsMarkdown,
        summariesMarkdown: hasSummaries ? (summaries.preserved || summaryMarkdown(summaries.entries)) : page.summariesMarkdown,
        layoutMarkdown: hasLayout ? (layout.preserved || layoutMarkdown(layout.direct)) : page.layoutMarkdown,
        relations: hasRelations ? { entries: relations.entries, preserved: relations.preserved, raw: relations.raw } : page.relations,
        summaries: hasSummaries ? { entries: summaries.entries, preserved: summaries.preserved, raw: summaries.raw } : page.summaries,
        layout: hasLayout ? { direct: layout.direct, preserved: layout.preserved, raw: layout.raw } : page.layout,
        layoutDirect: hasLayout ? layout.direct : page.layoutDirect
      });
      this.renderActivePage();
      this.saveDocument(false);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private validateParsedTree(tree: string): string | null {
    const parsed = this.mdToData(tree, true);
    if (typeof findDroppedStructuralLines !== 'function') return null;
    const dropped = findDroppedStructuralLines(tree.replace(/\r\n/g, '\n'), parsed);
    if (!dropped.length) return null;
    const preview = dropped.slice(0, 5).map(n => `L${n + 1}`).join(', ') + (dropped.length > 5 ? ` (+${dropped.length - 5})` : '');
    return `${t('Unparsed outline lines')} (${preview})`;
  }

  /** Text being edited is a draft until committed; page switches must keep it. */
  private commitDraft() {
    this.outline?.commit();
    if (this.mindmap?.root) this.mindmap.finishEditingForHistory();
  }

  private setOutlineMode(active: boolean) {
    if (active && this.outlineMode) {
      if (this.splitOutlineSuspendedByPanel) {
        this.panel?.hide();
        this.mindmap?.iconPanel?.hide?.();
      }
      if (this.outline?.splitCollapsed) {
        this.outline.setSplitCollapsed(false);
      }
      return;
    }
    if (!this.mindmap?.root || this.outlineMode === active || this.outline?.composing || this.mindmap.isComposing) return;
    this.splitOutlineSuspendedByPanel = false;
    this.commitDraft();
    this.outlineMode = active;
    if (active && !this.outline) this.createOutline();
    this.outline?.setActive(active);
    if (active) {
      this.outline.reveal();
    } else {
      this.mindmap.refresh();
      this.mindmap.fitToViewport?.();
    }
  }

  private createOutline() {
    this.outline = new MindMapOutline(this.mindmap, this, this.mindmap.containerEL.parentElement, () => this.setOutlineMode(false));
  }

  async saveBeforeMarkdownView() {
    this.commitDraft();
    await this.save();
  }

  private captureActivePage() {
    const map = this.mindmap, page = this.activePage();
    if (!map?.root || !page || !this.pageDocument) return;
    const pendingSnapshot = this.pendingGraftSource ? this.snapshotNodeData(map.root) : null;
    this.pageDocument.capture(page.meta.id, {
      tree: map.getTreeMarkdown(),
      relationsMarkdown: map.relations?.markdown() || '',
      summariesMarkdown: map.summaries?.markdown() || '',
      layoutMarkdown: map.layoutPreserved || layoutMarkdown(map.pageLayoutDirect),
      boundariesMarkdown: map.boundaries?.markdown() || '',
      themeMarkdown: map.themePreserved || themeMarkdown(map.pageTheme),
      relations: { entries: map.relations?.snapshot() || [], preserved: map.relations?.preserved || '', raw: page.relations.raw },
      summaries: { entries: map.summaries?.data() || [], preserved: map.summaries?.preserved || '', raw: page.summaries.raw },
      layout: { direct: map.pageLayoutDirect, preserved: map.layoutPreserved || '', raw: page.layout.raw },
      layoutDirect: map.pageLayoutDirect,
      boundaries: { entries: map.boundaries?.snapshot() || [], preserved: map.boundaries?.preserved || '', raw: page.boundaries?.raw || '' },
      theme: { config: map.pageTheme, preserved: map.themePreserved || '', raw: page.theme?.raw || '' }
    });
    // Keep the live in-memory node IDs while a cross-page graft source from this page
    // is pending, so switching pages can still resolve a source that has no mm:node yet.
    if (pendingSnapshot && this.hasNode(pendingSnapshot, this.pendingGraftSource)) {
      page.data = pendingSnapshot;
    }
    this.captureGraftDocument();
  }

  private captureGraftDocument() {
    const grafts = this.mindmap?.grafts;
    if (!grafts || typeof grafts.snapshot !== 'function') return;
    const entries = grafts.preserved ? [] : grafts.snapshot();
    this.graftDocument = {
      entries,
      preserved: grafts.preserved || '',
      raw: grafts.markdown?.() || '',
      main: this.graftDocument?.main || ''
    };
  }

  private snapshotNodeData(node: INode): INodeData {
    const data: any = { ...node.data, id: node.getId() };
    if (node.data.nodeStyle) data.nodeStyle = { ...node.data.nodeStyle };
    if (node.data.icons) data.icons = node.data.icons.map((ic: any) => ({ ...ic }));
    data.children = (node.children || []).map(child => this.snapshotNodeData(child));
    return data;
  }

  /**
   * A foreign page is only rebuilt when the current page projects one of its nodes,
   * and only when its content actually changed; untouched pages keep their source.
   */
  private captureForeignPages() {
    const baselines = this.foreignBaselineMap();
    this.foreignTreeMap().forEach((root, pageId) => {
      const page = this.pages.find(item => item.meta.id === pageId);
      if (!page) return;
      const next = treeMarkdown(root, this.plugin.settings.headLevel, !!this.plugin.settings.keepRawNodeMarkdown);
      if (baselines.get(pageId) === next) return;
      page.tree = next;
      page.content = composePage(
        page.tree,
        page.relationsMarkdown,
        page.summariesMarkdown,
        page.layoutMarkdown,
        page.boundariesMarkdown || '',
        page.themeMarkdown || ''
      );
      page.data = undefined;
      baselines.set(pageId, next);
    });
  }

  private foreignBaselineMap(): Map<string, string> {
    if (!this.foreignBaselines) this.foreignBaselines = new Map();
    return this.foreignBaselines;
  }

  private findForeignPageId(nodeId: string): string {
    for (const [pageId, root] of this.foreignTreeMap().entries()) {
      const stack: INode[] = [root];
      while (stack.length) {
        const cur = stack.pop()!;
        if (cur.getId() === nodeId) return pageId;
        cur.children?.forEach(c => stack.push(c));
      }
    }
    return '';
  }

  /** The graft source may live on another page, so the pending id outlives the map. */
  graftPendingChanged(id: string) {
    this.pendingGraftSource = id || '';
    if (!this.pendingGraftSource) {
      this.pendingGraftMeta = null;
    } else {
      const node = this.mindmap?.getNodeById?.(this.pendingGraftSource);
      const source = this.mindmap?.grafts?.original(node) || node;
      if (source) {
        const pageId = source.foreign ? this.findForeignPageId(source.getId()) : this.activePageId;
        const page = this.pageDocument?.find(pageId) || this.activePage();
        const rawText = String(source.data?.text || '').split('\n', 1)[0].trim();
        this.pendingGraftMeta = {
          sourceId: source.getId(),
          pageId: page?.meta.id || pageId || '',
          pageName: page?.meta.name || '',
          text: rawText || '...'
        };
      }
    }
    this.syncGraftBar();
  }

  syncGraftBar() {
    const bar = this.graftBar;
    if (!bar) return;
    const pending = this.pendingGraftSource;
    bar.textContent = '';
    bar.hidden = !pending;
    if (!pending) return;
    const meta = this.pendingGraftMeta;
    const label = document.createElement('span');
    label.className = 'mm-graft-bar-text';
    const rawName = meta?.text || '...';
    const shortName = rawName.length > 24 ? rawName.slice(0, 24) + '…' : rawName;
    const pagePrefix = meta?.pageName && this.pages.length > 1 ? `[${meta.pageName}] ` : '';
    label.textContent = `${t('Grafting')}: ${pagePrefix}${shortName} — ${t('Click target node (switch tabs for cross-page)')}`;
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mm-graft-bar-cancel';
    cancelBtn.textContent = `${t('Cancel')} (Esc)`;
    cancelBtn.addEventListener('click', () => {
      if (this.mindmap?.grafts) this.mindmap.grafts.cancel();
      else this.graftPendingChanged('');
    });
    bar.append(label, cancelBtn);
  }

  /** Jump from a virtual node (same-page or cross-page) to its real source node. */
  goToGraftSource(node: INode) {
    const source = this.mindmap?.grafts?.original(node) || node;
    if (!source) return;
    const sourceId = source.getId();
    if (!source.foreign) {
      let cur = source.parent;
      let expanded = false;
      while (cur) {
        if (!cur.isExpand) { cur.expand(); expanded = true; }
        cur = cur.parent;
      }
      if (expanded) this.mindmap?.refresh();
      source.select();
      this.mindmap?.smoothCenterOnNode?.(source) || this.mindmap?.centerOnNode?.(source);
      return;
    }
    const pageId = this.findForeignPageId(sourceId) || this.findPageWithNode(sourceId)?.meta.id || '';
    if (!pageId || pageId === this.activePageId) return;
    this.pendingFocusNodeId = sourceId;
    this.setActivePage(pageId);
  }

  activePage(): PageState | undefined {
    return this.pageDocument?.active();
  }

  pageData(page: PageState): INodeData {
    if (!page.data) {
      page.data = this.mdToData(page.tree);
      page.data.isRoot = true;
    }
    return page.data;
  }

  setActivePage(id: string) {
    if (!this.pageDocument || id === this.activePageId || !this.pageDocument.find(id)) return;
    this.commitDraft();
    this.flushSessionHistoryToDocument();
    this.captureActivePage();
    this.captureForeignPages();
    this.pageDocument.setActive(id);
    this.renderActivePage();
  }

  addPage() {
    if (!this.mindmap || !this.pageDocument) return;
    this.commitDraft();
    const beforeSnapshot = this.currentDocumentSnapshot();
    this.pushDocumentUndo(beforeSnapshot);
    const name = `${t('Page')} ${this.pages.length + 1}`;
    this.pageDocument.add(name, `# ${name}`);
    this.renderActivePage();
    this.saveDocument(false);
  }

  renamePage(id: string, name: string) {
    const beforeSnapshot = this.currentDocumentSnapshot();
    if (!this.pageDocument?.rename(id, name)) return;
    this.pushDocumentUndo(beforeSnapshot);
    this.pageTabs?.render();
    this.saveDocument(false);
    this.toolbar?.update();
  }

  /** Reorder a page tab; `toIndex` is the final position. One undo step, saved like rename/delete. */
  movePage(id: string, toIndex: number) {
    if (!this.pageDocument) return;
    const from = this.pages.findIndex(page => page.meta.id === id);
    if (from < 0 || from === toIndex || toIndex < 0 || toIndex >= this.pages.length) return;
    this.commitDraft();
    const beforeSnapshot = this.currentDocumentSnapshot();
    if (!this.pageDocument.move(id, toIndex)) return;
    this.pushDocumentUndo(beforeSnapshot);
    this.pageTabs?.render();
    this.saveDocument(false);
  }

  deletePage(id: string) {
    if (!this.pageDocument) return;
    if (this.pages.length <= 1) {
      new Notice(t('Keep at least one page'));
      return;
    }
    const page = this.pageDocument.find(id);
    if (!page) return;
    this.commitDraft();
    const beforeSnapshot = this.currentDocumentSnapshot();
    this.pushDocumentUndo(beforeSnapshot);
    this.removeGraftLinksOf(page);
    this.pageDocument.remove(id);
    this.foreignTreeMap().delete(id);
    this.renderActivePage();
    this.saveDocument(false);
  }

  /** Links to a removed page cannot survive because their endpoints are gone. */
  private removeGraftLinksOf(page: PageState) {
    const map = this.mindmap;
    if (!map?.grafts?.items.length) return;
    const ids = new Set<string>();
    const visit = (node: any) => { ids.add(node.id); (node.children || []).forEach(visit); };
    visit(this.pageData(page));
    const before = map.grafts.items.length;
    map.grafts.items = map.grafts.items.filter(link => !ids.has(link.source) && !ids.has(link.target));
    if (map.grafts.items.length !== before) {
      map.grafts.sync();
      this.captureGraftDocument();
      this.toolbar?.update();
      new Notice(t('Virtual branches from the removed page were deleted'));
    }
    if (this.pendingGraftSource && ids.has(this.pendingGraftSource)) {
      this.pendingGraftSource = '';
      this.pendingGraftMeta = null;
      this.syncGraftBar();
    }
  }

  getFrontMatter() {
    const match = /^\ufeff?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(this.data || '');
    if (match) {
      return match[0].trimEnd() + '\n\n';
    }
    return '---\n\n';
  }

  constructor(leaf: WorkspaceLeaf, plugin: MindMapPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.searchNavigation = new SearchNavigation(this);
    this.setColors();

    this.fileCache = {
      'frontmatter': {
        'mindmap-plugin': 'basic'
      }
    }

  }


  async onClose() {
    if (this.outline?.commit() && this.file) await this.save();
    this.searchReady=false;this.renderGeneration++;clearTimeout(this.initTimer);this.searchNavigation.clear();
    this.outline?.destroy();
    this.outline = null;
    this.panel?.destroy();
    this.panel = null;
    this.toolbar?.destroy();
    this.toolbar = null;
    this.pageTabs?.destroy();
    this.pageTabs = null;
    this.foreignTreeMap().clear();
    // Remove draggables from render, as the DOM has already detached
    //this.plugin.removeView(this);
    if (this.mindmap) {
      this.mindmap.clear();
      this.contentEl.innerHTML = '';
      this.mindmap = null;
    }


  }

  async onUnloadFile(file: TFile) {
    this.outline?.commit();
    this.outline?.destroy();
    this.outline = null;
    await super.onUnloadFile(file);
  }

  clear() {
    this.searchReady = false;
    this.renderGeneration++;
    clearTimeout(this.initTimer);
    this.searchNavigation.clear();
    this.outline?.destroy();
    this.outline = null;
    this.panel?.destroy();
    this.panel = null;
    this.toolbar?.destroy();
    this.toolbar = null;
    this.pageTabs?.destroy();
    this.pageTabs = null;
    this.recentMapsMenu?.destroy();
    this.recentMapsMenu = null;
    this.foreignTreeMap().clear();
    this.foreignBaselineMap().clear();
    this.pageDocument = null;
    this.pageErrorShown = false;
    this.pendingGraftSource = '';
    this.pendingGraftMeta = null;
    this.pendingFocusNodeId = '';
    this.graftBar = null;
    this.yamlString = '';
    if (this.mindmap) {
      this.mindmap.clear();
      this.contentEl.innerHTML = '';
      this.mindmap = null;
    }
  }

  getViewData() {
    return this.data;
  }

  setViewData(data: string, clear = false) {
    const filePath = this.file?.path || '';
    const sameFile = !!filePath && filePath === this.historyFilePath;
    const prevData = this.lastSyncedData || this.data || '';
    const prevPageId = this.activePageId;
    if (!clear && sameFile && !this.restoringDocHistory && this.mindmap?.root &&
        this.normalizeDocForCompare(data) === this.normalizeDocForCompare(prevData)) {
      this.data = data;
      this.lastSyncedData = data;
      return;
    }
    if (!this.restoringDocHistory) {
      if (!sameFile) {
        this.docUndoStack = [];
        this.docRedoStack = [];
        this.sessionUndoSnapshots = [];
        this.sessionRedoSnapshots = [];
        this.recentSavedDocs = [];
        this.historyFilePath = filePath;
      } else if (prevData && this.normalizeDocForCompare(data) !== this.normalizeDocForCompare(prevData)) {
        // Flush any in-map undo steps before recording the external content update so nothing is lost.
        this.flushSessionHistoryToDocument();
        this.pushDocumentUndo({ data: prevData, activePageId: prevPageId });
      }
    }
    if (clear) this.clear();
    this.data = data;
    this.lastSyncedData = data;
    if (filePath) this.plugin?.recordRecentMindMap?.(filePath);
    this.yamlString = this.getFrontMatter();
    this.loadPages();
    this.renderActivePage();
  }

  /** Splits the file into pages; metadata is scoped per page except file-wide grafts. */
  private loadPages() {
    const body = this.getMdText(this.data).replace(/\r\n/g, '\n');
    this.graftDocument = extractGrafts(body);
    this.pageDocument = new PageDocument(this.graftDocument.main, this.activePageId, index => `${t('Page')} ${index + 1}`);
    if (this.pageDocument.error && !this.pageErrorShown) {
      this.pageErrorShown = true;
      new Notice(t('Invalid page marker preserved'));
    }
    if (!this.pageDocument.error) this.pageErrorShown = false;
    this.foreignTreeMap().clear();
  }

  private renderActivePage() {
    if (this.sessionUndoSnapshots?.length) this.sessionUndoSnapshots.length = 0;
    if (this.sessionRedoSnapshots?.length) this.sessionRedoSnapshots.length = 0;
    const currentHighlights = this.mindmap?.path === this.file?.path ? this.mindmap?.highlights : undefined;
    const highlightState = currentHighlights && {keywords: currentHighlights.keywords.slice(), wholeWord: currentHighlights.wholeWord, colors: currentHighlights.keywords.map(keyword => currentHighlights.color(keyword))};
    const prevSplit = !!this.outline?.splitMode;
    const prevSplitCollapsed = !!this.outline?.splitCollapsed;
    const generation=++this.renderGeneration;this.searchReady=false;clearTimeout(this.initTimer);this.searchNavigation.beginRender();
    this.outline?.destroy();
    this.outline = null;
    this.panel?.destroy();
    this.panel = null;
    this.toolbar?.destroy();
    this.toolbar = null;
    this.pageTabs?.destroy();
    this.pageTabs = null;
    this.recentMapsMenu?.destroy();
    this.recentMapsMenu = null;
    this.foreignTreeMap().clear();

    if (this.mindmap) {
      this.mindmap.clear();
      this.contentEl.innerHTML = '';
      this.mindmap = null;
    }

    const page = this.activePage();
    const mindData = this.pageData(page);

    this.contentEl.innerHTML = '';
    this.contentEl.classList.add('mm-view');
    const viewport = document.createElement('div');
    viewport.className = 'mm-viewport';
    const body = document.createElement('div'); body.className = 'mm-view-body';
    this.contentEl.appendChild(body); body.appendChild(viewport);
    this.plugin.installTextPresetStyles?.(body.ownerDocument);
    this.mindmap = new MindMap(mindData, viewport, this.plugin.settings);
    this.mindmap.view = this;
    if (this.mindmap.exec?.history) {
      this.mindmap.exec.history.onExecute = () => this.clearDocumentRedo();
    }
    this.mindmap.pageLayoutDirect = page.layoutDirect;
    this.mindmap.layoutPreserved = page.layout.preserved;
    this.mindmap.pageTheme = page.theme?.config ? { ...page.theme.config } : undefined;
    this.mindmap.themePreserved = page.theme?.preserved || '';
    if (page.layout.preserved) new Notice(t('Invalid layout data preserved'));
    if (highlightState) this.mindmap.highlights?.set(highlightState.keywords, highlightState.wholeWord, highlightState.colors);
    this.toolbar = new MindMapToolbar(this.mindmap, this.contentEl, () => this.setOutlineMode(true));
    this.recentMapsMenu = new RecentMindMapsMenu(this, this.toolbar.element);
    this.pageTabs = new PageTabs(this, this.contentEl, body);
    this.panel = new MindMapPanel(this.mindmap, body, () => {
      const settings = (this.app as any).setting;
      settings.open(); settings.openTabById(this.plugin.manifest.id);
    }, Platform.isMobile);
    this.splitOutlineSuspendedByPanel = false;
    const syncSplitOutlineForDrawers = () => {
      const anyRightDrawerOpen = (!!this.panel && !this.panel.element.hidden) || !!this.mindmap?.iconPanel?.isOpen;
      if (anyRightDrawerOpen) {
        if (this.outline?.isSplitActive) {
          this.splitOutlineSuspendedByPanel = true;
          this.outline.setTemporarilyHidden(true);
        }
      } else if (this.splitOutlineSuspendedByPanel) {
        this.splitOutlineSuspendedByPanel = false;
        if (this.outline?.isSplitActive) {
          this.outline.setTemporarilyHidden(false);
        }
      }
    };
    this.mindmap.on?.('panelVisibilityChange', syncSplitOutlineForDrawers);
    this.mindmap.on?.('iconPanelVisibilityChange', syncSplitOutlineForDrawers);
    this.mindmap.iconPanel = new MindMapIconPanel(this.mindmap, body, Platform.isMobile);
    this.mindmap.minimap = new MindMapMinimap(this.mindmap, body);
    this.mindmap.statusCapsule = new MindMapStatusCapsule(this, this.mindmap, body);
    this.mindmap.searchBar = new MindMapSearchBar(this.mindmap, body);
    this.mindmap.shortcutsModal = new ShortcutsModal(body, () => this.mindmap?.focusAfterHistory());
    const focusBar = document.createElement('div');
    focusBar.className = 'mm-focus-bar';
    focusBar.hidden = true;
    body.appendChild(focusBar);
    const graftBar = document.createElement('div');
    graftBar.className = 'mm-graft-bar';
    graftBar.hidden = true;
    body.appendChild(graftBar);
    this.graftBar = graftBar;
    this.mindmap.on?.('focusBranchChange', () => {
      const target = this.mindmap?.focusedBranch;
      focusBar.textContent = '';
      focusBar.hidden = !target;
      if (!target) return;
      const chain: INode[] = [];
      let cur: INode | undefined = target;
      while (cur) { chain.unshift(cur); cur = cur.parent; }
      chain.forEach((n, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'mm-focus-sep';
          sep.textContent = '›';
          focusBar.appendChild(sep);
        }
        const crumb = document.createElement('button');
        crumb.type = 'button';
        crumb.className = 'mm-focus-crumb' + (idx === chain.length - 1 ? ' is-current' : '');
        const label = String(n.data?.text || '').split('\n', 1)[0].trim() || '...';
        crumb.textContent = label.length > 24 ? label.slice(0, 24) + '…' : label;
        crumb.addEventListener('click', () => {
          if (idx === 0) this.mindmap?.exitFocusBranch();
          else if (idx < chain.length - 1) this.mindmap?.focusBranch(n);
        });
        focusBar.appendChild(crumb);
      });
      const exitBtn = document.createElement('button');
      exitBtn.type = 'button';
      exitBtn.className = 'mm-focus-exit';
      exitBtn.textContent = `${t('Exit focus')} (Esc)`;
      exitBtn.addEventListener('click', () => this.mindmap?.exitFocusBranch());
      focusBar.appendChild(exitBtn);
    });
    if (this.outlineMode) {
      this.createOutline();
      if (prevSplit) this.outline.splitMode = true;
      this.outline.setActive(true);
      if (prevSplit && prevSplitCollapsed) this.outline.setSplitCollapsed(true);
    }
    this.mindmap.colors = this.colors;
    const finish = () => {
      if (generation !== this.renderGeneration) return;
      this.mindmap.path = this.file?.path;
      this.attachForeignTrees(page);
      this.mindmap.init();
      this.mindmap.summaries.load(page.summaries.entries, page.summaries.preserved, page.summaries.raw);
      this.mindmap.relations.load(page.relations.entries, page.relations.preserved, page.relations.raw);
      this.mindmap.boundaries?.load(page.boundaries?.entries || [], page.boundaries?.preserved || '', page.boundaries?.raw || '');
      this.mindmap.grafts.load(this.graftDocument.entries, this.graftDocument.preserved, this.graftDocument.raw);
      const pending = this.pendingGraftSource || '';
      if (pending) {
        const exists = this.mindmap.grafts.originals().some((n: any) => n.getId() === pending);
        if (exists) {
          this.mindmap.grafts.pending = pending;
        } else {
          this.pendingGraftSource = '';
          this.pendingGraftMeta = null;
        }
      }
      this.syncGraftBar();
      this.mindmap.refresh();
      const focusNodeId = this.pendingFocusNodeId;
      this.pendingFocusNodeId = '';
      const focusTarget = focusNodeId ? this.mindmap.getNodeById(focusNodeId) : null;
      if (focusTarget && !focusTarget.foreign) {
        let cur = focusTarget.parent;
        let expanded = false;
        while (cur) {
          if (!cur.isExpand) { cur.expand(); expanded = true; }
          cur = cur.parent;
        }
        if (expanded) this.mindmap.refresh();
        focusTarget.select();
        this.mindmap.centerOnNode?.(focusTarget);
      } else {
        this.mindmap.fitToViewport?.();
      }
      this.mindmap.view = this;
      this.toolbar?.update();
      this.pageTabs?.render();
      this.panel?.update();
      this.outline?.render();
      this.searchReady=true;this.searchNavigation.flush();
    };
    if (this.firstInit) {
      this.initTimer = setTimeout(() => {
        if (generation !== this.renderGeneration) return;
        const view = this.leaf?.view as MindMapView;
        if (view?.file) {
          this.fileCache = this.app.metadataCache.getFileCache(view.file);
          this.yamlString = this.getFrontMatter();
        }
        finish();
        this.firstInit = false;
      }, 100);
    } else {
      const view = this.leaf.view as MindMapView;
      this.fileCache = this.app.metadataCache.getFileCache(view.file);
      this.yamlString = this.getFrontMatter();
      finish();
    }
  }

  /**
   * A graft projection needs its source subtree even when the source lives on another
   * page. Those nodes stay detached from the canvas; only their mirrors are drawn.
   */
  private attachForeignTrees(active: PageState) {
    const map = this.mindmap;
    if (!map) return;
    this.foreignTreeMap().clear();
    this.foreignBaselineMap().clear();
    map.foreignNodes = () => this.foreignNodeList();
    const local = new Set<string>();
    const collect = (node: any) => { local.add(String(node?.id || '')); (node?.children || []).forEach(collect); };
    collect(active.data);
    const needed = new Set<string>();
    const entries: GraftData[] = this.graftDocument.entries;
    // Load every foreign page referenced by any graft endpoint (source OR target) so
    // whole-document validation succeeds on source pages, target pages, and chains.
    entries.forEach(entry => {
      if (!local.has(entry.source)) needed.add(entry.source);
      if (!local.has(entry.target)) needed.add(entry.target);
    });
    const pending = this.pendingGraftSource || '';
    if (pending && !local.has(pending)) needed.add(pending);
    if (!needed.size) return;
    const pages = new Map<string, PageState>();
    needed.forEach(id => {
      const page = this.findPageWithNode(id);
      if (page && page !== active) pages.set(page.meta.id, page);
    });
    pages.forEach(page => this.buildForeignTree(page));
  }

  private foreignNodeList(): any[] {
    const nodes: any[] = [];
    const visit = (node: any) => { nodes.push(node); node.children.forEach(visit); };
    this.foreignTreeMap().forEach(root => visit(root));
    return nodes;
  }

  private findPageWithNode(id: string): PageState | undefined {
    const cached = this.pages.find(page => page.data && this.hasNode(page.data, id));
    if (cached) return cached;
    const candidates = this.pages.filter(page => page.tree.includes(id));
    for (const page of candidates) if (this.hasNode(this.pageData(page), id)) return page;
    for (const page of this.pages) {
      if (candidates.includes(page) || page.data) continue;
      if (this.hasNode(this.pageData(page), id)) return page;
    }
    return undefined;
  }

  private hasNode(data: any, id: string): boolean {
    if (!data) return false;
    if (String(data.id) === id) return true;
    return (data.children || []).some((child: any) => this.hasNode(child, id));
  }

  private isLocalNode(id: string): boolean {
    const map = this.mindmap;
    if (!map?.root) return false;
    let found = false;
    map.traverseAll((node: any) => { if (node.getId() === id) found = true; });
    return found;
  }

  private buildForeignTree(page: PageState) {
    const map = this.mindmap;
    if (!map) return;
    const make = (data: INodeData, parent?: INode): INode => {
      const node = new INode({ ...data, children: undefined, isRoot: !parent } as INodeData, map);
      node.foreign = true;
      if (parent) { parent.children.push(node); node.parent = parent; }
      (data.children || []).forEach(child => make(child, node));
      return node;
    };

    const root = make(this.pageData(page));
    this.foreignTreeMap().set(page.meta.id, root);
    this.foreignBaselineMap().set(page.meta.id, treeMarkdown(root, this.plugin.settings.headLevel, !!this.plugin.settings.keepRawNodeMarkdown));
  }

  unresolvedLink() {
    new Notice(t('No unique linked node'));
  }

  setEphemeralState(state: any) {
    super.setEphemeralState(state);
    this.searchNavigation.receive(state);
  }

  onunload() {
    this.outline?.destroy();
    this.outline = null;
    this.searchReady=false;this.renderGeneration++;clearTimeout(this.initTimer);this.searchNavigation.clear();
    this.panel?.destroy();
    this.panel = null;
    this.toolbar?.destroy();
    this.toolbar = null;
    this.pageTabs?.destroy();
    this.pageTabs = null;
    this.recentMapsMenu?.destroy();
    this.recentMapsMenu = null;
    this.foreignTreeMap().clear();
    this.app.workspace.offref("quick-preview");
    this.app.workspace.offref("resize");

    if (this.mindmap) {
      this.mindmap.clear();
      this.contentEl.innerHTML = '';
      this.mindmap = null;
    }

    this.plugin.setMarkdownView(this.leaf);


  }

  onload() {
    super.onload();
    const appAny: any = this.app;
    const ScopeCtor = appAny?.scope?.constructor;
    if (!(this as any).scope && typeof ScopeCtor === 'function') {
      (this as any).scope = new ScopeCtor(appAny.scope);
    }
    const scope = (this as any).scope;
    scope?.register?.(['Mod'], 'f', (evt?: KeyboardEvent) => {
      if (this.mindmap?.root && !this.outlineMode) {
        evt?.preventDefault?.();
        this.mindmap.searchBar?.open(false);
        return false;
      }
    });
    scope?.register?.(['Mod'], 'h', (evt?: KeyboardEvent) => {
      if (this.mindmap?.root && !this.outlineMode) {
        evt?.preventDefault?.();
        this.mindmap.searchBar?.open(true);
        return false;
      }
    });
    const isUnrelatedTextTarget = (evt?: KeyboardEvent) => {
      const target = (evt?.target || document.activeElement) as HTMLElement | null;
      if (!target) return false;
      const isText = target.isContentEditable || !!target.closest?.('input, textarea, [contenteditable="true"]');
      return isText && !this.mindmap?.isNodeEditorTarget?.(target);
    };
    scope?.register?.(['Mod'], 'z', (evt?: KeyboardEvent) => {
      if (evt?.defaultPrevented || !this.mindmap?.root || this.outlineMode || isUnrelatedTextTarget(evt)) return;
      evt?.preventDefault?.();
      this.mindmap.undo();
      return false;
    });
    scope?.register?.(['Mod', 'Shift'], 'z', (evt?: KeyboardEvent) => {
      if (evt?.defaultPrevented || !this.mindmap?.root || this.outlineMode || isUnrelatedTextTarget(evt)) return;
      evt?.preventDefault?.();
      this.mindmap.redo();
      return false;
    });
    scope?.register?.(['Mod'], 'y', (evt?: KeyboardEvent) => {
      if (evt?.defaultPrevented || !this.mindmap?.root || this.outlineMode || isUnrelatedTextTarget(evt)) return;
      evt?.preventDefault?.();
      this.mindmap.redo();
      return false;
    });
    this.registerEvent(
      this.app.workspace.on("quick-preview", (file, data) => this.onQuickPreview(file, data), this)
    );
  }

  onQuickPreview(file: TFile, data: string) {
    if (!this.file || file !== this.file) return;
    if (this.normalizeDocForCompare(data) === this.normalizeDocForCompare(this.data)) return;
    if (this.isRecentSelfSave(data)) return;
    this.fileCache = this.app.metadataCache.getFileCache(file);
    this.setViewData(data, false);
  }

  updateMindMap() {
    if (this.mindmap) {
      if(Platform.isDesktopApp){
        this.mindmap.center();
      }
    }
  }

  async onFileMetadataChange(file: TFile) {
    if (!this.file || file !== this.file) return;
    const targetFile = this.file;
    const generation = this.renderGeneration;
    try {
      const md = await this.app.vault.adapter.read(file.path);
      if (generation !== this.renderGeneration || this.file !== targetFile) return;
      this.onQuickPreview(file, md);
    } catch (_) {
      // File may have been moved or deleted while metadata refreshed.
    }
  }

  pickImages(onPick: (files: File[]) => void) {
    this.imagePicker?.remove();
    const input = this.contentEl.ownerDocument.createElement('input');
    this.imagePicker = input;
    input.type = 'file';
    input.accept = [...Object.keys(imageExtensions), ...supportedImageExtensions.map(ext => `.${ext}`)].join(',');
    input.multiple = true;
    input.hidden = true;
    const cleanup = () => {
      input.remove();
      if (this.imagePicker === input) this.imagePicker = undefined;
    };
    input.addEventListener('cancel', cleanup, { once: true });
    input.addEventListener('change', () => {
      const current = input.isConnected;
      const files = Array.from(input.files || []);
      cleanup();
      if (current && files.length) onPick(files);
    }, { once: true });
    this.contentEl.append(input);
    // The mobile WebView needs this click within the original user gesture.
    input.click();
  }

  async saveImageAttachment(image: Blob): Promise<string> {
    const filenameExtension = 'name' in image ? (image as File).name.split('.').pop()?.toLowerCase() : undefined;
    const genericType = !image.type || image.type === 'application/octet-stream' || image.type.startsWith('image/');
    const extension = imageExtensions[image.type] ||
      (genericType && supportedImageExtensions.includes(filenameExtension) ? filenameExtension : undefined);
    if (!extension) throw new Error('Unsupported image type');
    const prefix = 'name' in image ? 'Image' : 'Pasted-image';
    const filename = `${prefix}-${Date.now()}-${uuid()}.${extension}`;
    const manager = this.app.fileManager as FileManager & {
      getAvailablePathForAttachment?: (filename: string, sourcePath: string) => Promise<string>;
    };
    if (!manager.getAvailablePathForAttachment) throw new Error('Image attachments require Obsidian 1.5.7 or later');
    const sourcePath = this.file?.path || '';
    const path = await manager.getAvailablePathForAttachment(filename, sourcePath);
    const file = await this.app.vault.createBinary(path, await image.arrayBuffer());
    return '!' + manager.generateMarkdownLink(file, sourcePath);
  }

  renderImageEmbeds(container: HTMLElement, sourcePath: string) {
    for (const embed of Array.from(container.querySelectorAll<HTMLElement>('.internal-embed[src]'))) {
      if (embed.querySelector('img')) continue;
      const { path } = parseLinktext(embed.getAttribute('src'));
      const file = this.app.metadataCache.getFirstLinkpathDest(path, sourcePath);
      if (!file || !supportedImageExtensions.includes(file.extension.toLowerCase())) continue;
      const image = container.ownerDocument.createElement('img');
      image.src = this.app.vault.getResourcePath(file);
      image.alt = embed.getAttribute('alt') || file.basename;
      for (const attribute of ['width', 'height']) {
        if (embed.hasAttribute(attribute)) image.setAttribute(attribute, embed.getAttribute(attribute));
      }
      embed.replaceChildren(image);
      embed.classList.add('image-embed', 'is-loaded');
    }
  }

  getMdText(str: string) {
    var md = str.trim().replace(FRONT_MATTER_REGEX, '');
    return md.trim();
  }

  parseMarkdownPaste(text: string): any[] | null {
    if (!hasMarkdownTreeSyntax(text)) return null;
    const dedented = dedentMarkdownBlock(text);
    if (!dedented) return null;
    const prepared = prepareMainMarkdown(dedented);
    const { root } = transformer.transform(prepared.text);
    remapParsedLines?.(root, prepared);
    const data = transformParsedNode(root, prepared, false);
    const topNodes = root.t === 'root' && !data.text ? (data.children || []) : [data];
    const flattened = flattenMarkdownTree(topNodes, uuid);
    return flattened.length ? flattened : null;
  }

  mdToData(str: string, includeSource = false) {
    const prepared = prepareMainMarkdown(str.replace(/\r\n/g, '\n'));
    if (str) {
      const { root } = transformer.transform(prepared.text);
      remapParsedLines?.(root, prepared);
      const data = transformParsedNode(root, prepared, includeSource);
      // A list-only document with one top-level item has that item as its map root.
      if (root.t === 'root' && !data.text && data.children?.length === 1) return data.children[0];
      return data;

    } else {
      return {
        id: uuid(),
        text: this.app.workspace.getActiveFile()?.basename || `${t('Untitled mindmap')}`
      }
    }
  }


  openVersionSnapshots() {
    const app: any = this.app;
    const filePath = this.file?.path || '';
    const recovery = app?.internalPlugins?.getPluginById?.('file-recovery')?.instance;
    if (recovery) {
      if (typeof recovery.openModal === 'function') {
        recovery.openModal(filePath || undefined);
        this.prefillSnapshotFilter(filePath);
        return;
      }
      if (typeof recovery.showSnapshots === 'function') {
        recovery.showSnapshots(filePath || undefined);
        this.prefillSnapshotFilter(filePath);
        return;
      }
    }
    if (typeof app?.commands?.executeCommandById === 'function' && app.commands.executeCommandById('file-recovery:open')) {
      this.prefillSnapshotFilter(filePath);
      return;
    }
    new Notice(t('File recovery snapshots unavailable'));
  }

  private prefillSnapshotFilter(filePath: string) {
    const doc = this.contentEl?.ownerDocument || (typeof document !== 'undefined' ? document : undefined);
    if (!doc) return;
    const enhanceModal = () => {
      const containers = doc.querySelectorAll?.('.modal-container');
      if (containers && containers.length) {
        const top = containers[containers.length - 1] as HTMLElement;
        top.classList?.add('mm-tech-modal-host');
        if (filePath) {
          const input = top.querySelector('input[type="search"], input[type="text"], .search-input-container input') as HTMLInputElement | null;
          if (input && !input.value) {
            input.value = filePath;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      }
    };
    setTimeout(enhanceModal, 40);
    setTimeout(enhanceModal, 140);
  }

  private dedupeAndEnhancePaneMenu(menu: Menu) {
    const items: any[] = (menu as any)?.items;
    if (!Array.isArray(items)) return;
    const seen = new Set<string>();
    const filtered: any[] = [];
    let hasVersionHistory = false;
    for (const item of items) {
      const isSep = !item || item.type === 'separator' || (!item.titleEl && !item.title && !item.callback);
      if (isSep) {
        if (filtered.length && !filtered[filtered.length - 1].__isSep) {
          item.__isSep = true;
          filtered.push(item);
        }
        continue;
      }
      const rawTitle = String(item.title ?? item.titleEl?.textContent ?? '').trim();
      const key = rawTitle.toLowerCase();
      if (key && seen.has(key)) {
        item.dom?.remove?.();
        continue;
      }
      if (key) seen.add(key);
      if (rawTitle === '打开版本历史' || key === 'open version history' || key === 'view version history') {
        hasVersionHistory = true;
        if (typeof item.onClick === 'function') {
          item.onClick(() => this.openVersionSnapshots());
        } else {
          item.callback = () => this.openVersionSnapshots();
        }
      }
      filtered.push(item);
    }
    while (filtered.length && filtered[filtered.length - 1].__isSep) filtered.pop();
    filtered.forEach(it => { if (it && '__isSep' in it) delete it.__isSep; });
    items.length = 0;
    items.push(...filtered);
    if (!hasVersionHistory) {
      menu.addItem(item => item
        .setTitle(t('Open version history'))
        .setIcon('history')
        .onClick(() => this.openVersionSnapshots()));
    }
  }

  onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    if (source === 'more-options' || source === 'tab-header') {
      menu.addItem((item) => {
        item
          .setTitle(`${t("Open as markdown")}`)
          .setIcon("document")
          .onClick(() => {
            this.plugin.mindmapFileModes[this.id || this.file.path] = "markdown";
            this.plugin.setMarkdownView(this.leaf);
          });
      });
      this.dedupeAndEnhancePaneMenu(menu);
      this.applyUnifiedMenuStyle(menu);
    }
  }

  private fullscreenActive = false;

  get isFullscreen(): boolean {
    return this.fullscreenActive;
  }

  toggleFullscreen() {
    this.setFullscreen(!this.fullscreenActive);
  }

  setFullscreen(active: boolean) {
    if (this.fullscreenActive === active) return;
    this.fullscreenActive = active;
    this.contentEl?.classList?.toggle('mm-fullscreen', active);
    const doc = this.contentEl?.ownerDocument;
    if (active) {
      try {
        if (doc && !doc.fullscreenElement && typeof (this.contentEl as any)?.requestFullscreen === 'function') {
          void (this.contentEl as any).requestFullscreen().catch(() => {});
        }
      } catch (_) {}
    } else {
      try {
        if (doc?.fullscreenElement === this.contentEl && typeof doc.exitFullscreen === 'function') {
          void doc.exitFullscreen().catch(() => {});
        }
      } catch (_) {}
    }
    this.mindmap?.emit?.('fullscreenChange', active);
  }

}
