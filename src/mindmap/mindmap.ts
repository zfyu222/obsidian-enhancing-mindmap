import { NodeStylePreset, LocalNodeStyle, styleMarker, applyNodeStyle, findPreset, normalizeNodeStyle } from '../nodeStyles';
import StyleNodes, { ChangeNodeStyle } from './StyleNodes';
import { SetLayoutDirect, SetNodesExpansion, SetLevelExpansion, SetPageTheme } from './Cmds';
import { LayoutDirection, normalizeLayoutDirection } from './layout-config';
import { classifyDirectNodeDrop, computeDragPreviewGeometry, DragCandidate, DropType, resolveDropTarget } from './drag-drop';
import { appendPlainTextToNode, clampImageWidth, extractClipboardImages, extractPlainPasteText, setMarkdownImageWidth } from './node-images';
import ImageLightbox, { LightboxImageItem } from './image-lightbox';
import { PageThemeConfig, normalizePageTheme, THEME_PRESETS, DEFAULT_THEME_ID } from './theme-config';
import INode, { INodeData } from './INode'
import SummaryManager from '../summary/manager'
import RelationManager from '../relations/manager'
import BoundaryManager from '../boundaries/manager'
import GraftManager from '../grafts/manager'
import KeywordHighlighter from './keyword-highlights'
import ViewHistory from './view-history'
import TextFormatMenu, { editorSelection, insertNodeSnippet, insertPlainTextInEditor, replaceEditorRange, selectEditorOffsets } from './text-format'
import InternalLinkPicker, { formatInternalLink, PickerAnchorRect } from './internal-link-picker'
import NodeNotePopover, { NotePopoverMode } from './NodeNotePopover'
import MindMapSearchBar from './search-bar'
import ShortcutsModal from './shortcuts-modal'
import MindMapIconPanel from './icon-panel'
import MindMapMinimap from './minimap'
import MindMapStatusCapsule from './status-capsule'
import { normalizeNodeNote } from './node-note'
import { styleClipboard } from './style-clipboard';
import Layout from './Layout'
import { Notice, Platform } from 'obsidian'
import SVG from 'svg.js'
import { MindMapView } from '../MindMapView'
import { frontMatterKey, basicFrontmatter } from '../constants';
import Exec from './Execute'
import {uuid} from '../MindMapView'
import { serializeSubtree, serializeForest, parseSubtree, clipboardAction } from './clipboard'
import { selectionRoots, containsNode, selectionRect, intersectsRect } from './selection'
import { treeMarkdown } from '../pages/serialize'

import importXmind  from './import/xmindZen'
import jsZip from 'jszip'
import { t } from 'src/lang/helpers'

let deleteIcon = '<svg class="icon" width="16px" height="16.00px" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"><path  d="M799.2 874.4c0 34.4-28 62.4-62.368 62.4H287.2a62.496 62.496 0 0 1-62.4-62.4V212h574.4v662.4zM349.6 100c0-7.2 5.6-12.8 12.8-12.8h300c7.2 0 12.768 5.6 12.768 12.8v37.6H349.6V100z m636.8 37.6H749.6V100c0-48-39.2-87.2-87.2-87.2h-300a87.392 87.392 0 0 0-87.2 87.2v37.6H37.6C16.8 137.6 0 154.4 0 175.2s16.8 37.6 37.6 37.6h112v661.6A137.6 137.6 0 0 0 287.2 1012h449.6a137.6 137.6 0 0 0 137.6-137.6V212h112c20.8 0 37.6-16.8 37.6-37.6s-16.8-36.8-37.6-36.8zM512 824c20.8 0 37.6-16.8 37.6-37.6v-400c0-20.8-16.768-37.6-37.6-37.6-20.8 0-37.6 16.8-37.6 37.6v400c0 20.8 16.8 37.6 37.6 37.6m-175.2 0c20.8 0 37.6-16.8 37.6-37.6v-400c0-20.8-16.8-37.6-37.6-37.6s-37.6 16.8-37.6 37.6v400c0.8 20.8 17.6 37.6 37.6 37.6m350.4 0c20.8 0 37.632-16.8 37.632-37.6v-400c0-20.8-16.8-37.6-37.632-37.6-20.768 0-37.6 16.8-37.6 37.6v400c0 20.8 16.8 37.6 37.6 37.6" /></svg>';
let addIcon = '<svg class="icon" width="16px" height="16.00px" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"><path  d="M512 1024C230.4 1024 0 793.6 0 512S230.4 0 512 0s512 230.4 512 512-230.4 512-512 512z m0-960C265.6 64 64 265.6 64 512s201.6 448 448 448 448-201.6 448-448S758.4 64 512 64z"  /><path d="M800 544H224c-19.2 0-32-12.8-32-32s12.8-32 32-32h576c19.2 0 32 12.8 32 32s-12.8 32-32 32z"  /><path  d="M512 832c-19.2 0-32-12.8-32-32V224c0-19.2 12.8-32 32-32s32 12.8 32 32v576c0 19.2-12.8 32-32 32z"  /></svg>';
let tempDispLevel = 0;

interface Setting {
    viewHistoryIdleSeconds?: number;
    viewHistoryDistancePercent?: number;
    defaultNodeStyle?: LocalNodeStyle;
    nodeStylePresets?: NodeStylePreset[];
    theme?: string;
    canvasSize?: number;
    background?: string;
    fontSize?: number;
    color?: string,
    exportMdModel?: string,
    headLevel: number,
    layoutDirect: string,
    strokeArray?:any[],
    focusOnMove?: boolean,
    keepRawNodeMarkdown?: boolean
}

export default class MindMap {
    root: INode;
    status: string;
    appEl: HTMLElement;
    contentEL: HTMLElement;
    containerEL: HTMLElement;
    path?: string;
    editNode?: INode;
    selectNode?: INode;
    lastSelectedNode?: INode;
    // selectingNodes?:boolean;
    selectedNodes: INode[] = [];
    _dragNodes: INode[] = [];
    _selectionStart?: { x: number; y: number };
    _selectionBase: INode[] = [];
    _selectionMoved = false;
    _selectionOverlay?: HTMLElement;
    _panning = false;
    _panMoved = false;
    _spacePanHeld = false;
    _spacePanning = false;
    _spacePanDragged = false;
    _suppressContextUntil = 0;
    _suppressClickUntil = 0;
    private _pendingNodeClick?: { node: INode; x: number; y: number; emitted?: boolean };
    private _lastNodeSelectEmitAt = 0;
    _editorMouseDown = false;
    _editorDrag: { editor: HTMLElement; anchorNode?: Node; anchorOffset?: number; frame?: number; apply?: () => void } = null;
    _editorClickPending = false;
    setting: Setting;
    data: INodeData;
    drag?: boolean;
    startX?: number;
    startY?: number;
    dx?: number;
    dy?: number;
    mmLayout?: Layout;
    draw: any;
    edgeGroup: any;
    _nodeNum: number = 0;
    _tempNum: number = 0;
    private renderRefreshTimer?: ReturnType<typeof setTimeout>;
    private disposed = false;
    view?: MindMapView;
    /** Source subtrees that belong to other pages; used for cross-page graft projections. */
    foreignNodes?: () => any[];
    colors: string[] = [];
    _dragNode: INode;
    exec: Exec;
    private zoomOffset?: { x: number; y: number };
    private zoomScrollExtent?: HTMLElement;
    private _touchState?: {
        mode: 'pan' | 'pinch';
        startX: number;
        startY: number;
        lastX: number;
        lastY: number;
        moved: boolean;
        startDist: number;
        startScale: number;
        vx: number;
        vy: number;
        lastTime: number;
    };
    private _touchInertiaRaf?: number;
    mindScale = 100;
    timeOut: any = null;
    _indicateDom:HTMLElement;
    _menuDom:HTMLElement;
    _dragType:string='';
    _left:number;
    _top:number;
    dispLevel:number;
    isComposing = false;
    isFocused = true;
    summaries?: SummaryManager;
    relations?: RelationManager;
    boundaries?: BoundaryManager;
    grafts?: GraftManager;
    highlights?: KeywordHighlighter;
    viewHistory?: ViewHistory;
    summaryTransaction = false;
    textFormatMenu?: TextFormatMenu;
    internalLinkPicker?: InternalLinkPicker;
    notePopover?: NodeNotePopover;
    searchBar?: MindMapSearchBar;
    shortcutsModal?: ShortcutsModal;
    iconPanel?: MindMapIconPanel;
    minimap?: MindMapMinimap;
    statusCapsule?: MindMapStatusCapsule;
    private _dragPreviewSvg?: SVGGElement;
    private _dragTargetNode?: INode;
    private _dragAutoScrollRaf?: number;
    private _dragAutoScrollVel = { x: 0, y: 0 };
    pageTheme?: PageThemeConfig;
    themePreserved = '';
    focusedBranch: INode | null = null;
    formatBrushActive = false;
    pageLayoutDirect?: LayoutDirection;
    layoutPreserved = '';

    constructor(data: INodeData, containerEL: HTMLElement, setting?: Setting) {
        this.setting = Object.assign({
            theme: 'default',
            //canvasSize: 8000,
            canvasSize: 36000,
            fontSize: 16,
            background: 'transparent',
            color: 'inherit',
            exportMdModel: 'default',
            headLevel: 2,
            layoutDirect: ''
        }, setting || {});


        this.data = data;
        this.appEl = document.createElement('div');

        this.appEl.tabIndex = -1;
        this.appEl.classList.add('mm-mindmap');
        this.appEl.classList.add(`mm-theme-${this.setting.theme}`);
        this.appEl.style.overflow = "auto";


        this.contentEL = document.createElement('div');
        this.contentEL.style.position = "relative";
        this.contentEL.style.width = "100%";
        this.contentEL.style.height = "100%";
        this.appEl.appendChild(this.contentEL);
        this.draw = SVG(this.contentEL).size('100%', '100%');

        this.setAppSetting();
        containerEL.appendChild(this.appEl);
        this.containerEL = containerEL;


        //layout direct
        this._indicateDom = document.createElement('div');
        this._indicateDom.classList.add('mm-node-layout-indicate');
        this._indicateDom.style.display='none';

        //menu
        this._menuDom = document.createElement('div');
        this._menuDom.classList.add('mm-node-menu');
        this._menuDom.style.display='none';
        this.setMenuIcon();

        this.contentEL.appendChild(this._indicateDom);
        this.contentEL.appendChild(this._menuDom);

        //history
        this.exec = new Exec();

        // link line
        this.edgeGroup = this.draw.group();
        this.summaries = new SummaryManager(this);
        this.relations = new RelationManager(this);
        this.boundaries = new BoundaryManager(this);
        this.grafts = new GraftManager(this);
        this.highlights = new KeywordHighlighter(this);

        this.appClickFn = this.appClickFn.bind(this);
        this.appDragstart = this.appDragstart.bind(this);
        this.appDragend = this.appDragend.bind(this);
        this.appDragover = this.appDragover.bind(this);
        this.appDblclickFn = this.appDblclickFn.bind(this);
        this.appMouseOverFn = this.appMouseOverFn.bind(this);
        this.appDrop = this.appDrop.bind(this);
        this.appKeyup = this.appKeyup.bind(this);
        this.compositionStart = this.compositionStart.bind(this);
        this.compositionEnd = this.compositionEnd.bind(this);

        this.appKeydown = this.appKeydown.bind(this);
        this.appWheel = this.appWheel.bind(this);
        this.appTouchStart = this.appTouchStart.bind(this);
        this.appTouchMove = this.appTouchMove.bind(this);
        this.appTouchEnd = this.appTouchEnd.bind(this);
        this.appMouseMove = this.appMouseMove.bind(this);

        this.appMouseDown = this.appMouseDown.bind(this);
        this.appMouseUp = this.appMouseUp.bind(this);
        this.appContextMenu = this.appContextMenu.bind(this);
        this.appPaste = this.appPaste.bind(this);

        this.appFocusIn = this.appFocusIn.bind(this);
        this.appFocusOut = this.appFocusOut.bind(this);

        //custom event
        this.initNode = this.initNode.bind(this);
        this.renderEditNode = this.renderEditNode.bind(this);
        this.mindMapChange = this.mindMapChange.bind(this);

        this.initEvent();
        //this.center();
        this.dispLevel=0;
    }

    setMenuIcon(){
        var addNodeDom = document.createElement('span');
        var deleteNodeDom = document.createElement('span');
        addNodeDom.classList.add('mm-icon-add-node');
        deleteNodeDom.classList.add('mm-icon-delete-node');
        addNodeDom.innerHTML = addIcon;
        deleteNodeDom.innerHTML = deleteIcon;
        this._menuDom.appendChild(addNodeDom);
        this._menuDom.appendChild(deleteNodeDom);
    }

    setAppSetting() {
        this.appEl.style.width = `${this.setting.canvasSize}px`;
        this.appEl.style.height = `${this.setting.canvasSize}px`;
        this.contentEL.style.width = `100%`;
        this.contentEL.style.height = `100%`;
        //  this.contentEL.style.color=`${this.setting.color};`;
        this.contentEL.style.background = `${this.setting.background}`;
        this.contentEL.style.fontSize = `${this.setting.fontSize}px`;
    }
    //create node
    init(collapsedIds?: string[]) {
        var that = this;
        var data = this.data;
        var x = this.setting.canvasSize / 2 - 60;
        var y = this.setting.canvasSize / 2 - 200;

        function initNode(d: INodeData, isRoot: boolean, p?: INode) {
            that._nodeNum++;
            var n = new INode(d, that);
            // if (collapsedIds && collapsedIds.includes(n.getId())) {
            //     n.isExpand = false;
            // }
            // if (p && (!p.isExpand || p.isHide)) {
            //     n.isHide = true;
            // }

            that.contentEL.appendChild(n.containEl);
            if (isRoot) {
                n.setPosition(x, y);
                that.root = n;
                n.data.isRoot = true;
            } else {
                n.setPosition(0, 0);
                p.children.push(n);
                n.parent = p;
            }

            n.refreshBox();

            n.refreshBox();
            if (d.children && d.children.length) {
                d.children.forEach((dd: INodeData) => {
                    initNode(dd, false, n);
                });
            }
        }
        initNode(data, true);

    }

    traverseBF(callback: Function, node?: INode) {
        var array = [];
        array.push(node || this.root);
        var currentNode = array.shift();
        while (currentNode) {
            for (let i = 0, len = currentNode.children.length; i < len; i++) {
                array.push(currentNode.children[i]);
            }
            callback(currentNode);
            currentNode = array.shift();
        }
    }

    traverseDF(callback: Function, node?: INode, cbFirst?: boolean) {
        function recurse(currentNode: INode) {
            if (currentNode) {
                if (cbFirst) {
                    callback(currentNode);
                }
                if (currentNode.children) {
                    for (var i = 0, length = currentNode.children.length; i < length; i++) {
                        recurse(currentNode.children[i]);
                    }
                }
                if (!cbFirst) {
                    callback(currentNode);
                }
            }
        }
        recurse(node || this.root);

    }

    traverseAll(callback: Function) {
        this.traverseDF(callback, this.root, true);
        this.summaries?.all((node: INode) => callback(node));
        this.grafts?.all((node: INode) => callback(node));
    }

    getNodeById(id: string) {
        var snode: INode = null;
        this.traverseAll((n: INode) => {
            if (n.getId() == id) {
                snode = n;
            }
        });

        if (!snode) snode = this.foreignNodes?.().find((n: INode) => n.getId() == id) || null;
        return snode;
    }

    getSelectedNodes(): INode[] {
        return this.selectedNodes?.length ? this.selectedNodes.slice() : (this.selectNode ? [this.selectNode] : []);
    }

    getSelectedRoots(): INode[] {
        const roots = new Set(selectionRoots(this.getSelectedNodes()));
        const ordered: INode[] = [];
        this.traverseAll((node: INode) => { if (roots.has(node)) ordered.push(node); });
        return ordered;
    }

    setSelectedNodes(nodes: INode[], primary?: INode, focus = true) {
        if(this.relations?.selected){this.relations.selected='';this.relations.render();}
        if (this.editNode?.data.isEdit && (nodes.length !== 1 || nodes[0] !== this.editNode)) {
            this.editNode.cancelEdit();
            this.editNode = null;
        }
        this.getSelectedNodes().forEach(node => node.unSelect());
        this.selectedNodes = Array.from(new Set(nodes));
        this.selectNode = primary && this.selectedNodes.includes(primary) ? primary : this.selectedNodes[0];
        this.selectedNodes.forEach(node => {
            node.isSelect = true;
            node.containEl.setAttribute('draggable', 'true');
            node.containEl.classList.add('mm-node-select');
        });
        if (focus && this.selectNode) this.selectNode.select(true);
        this.emit('toolbarChange');
    }

    clearSelectNode() {
        this.lastSelectedNode = this.selectNode;
        this.getSelectedNodes().forEach(node => node.unSelect());
        this.selectedNodes = [];
        this.selectNode = null;
        if (this.editNode?.data.isEdit) this.editNode.cancelEdit();
        this.editNode = null;
        this.emit('toolbarChange');
    }

    deleteSelectedNodes(nodes = this.getSelectedRoots()) {
        if (nodes.some(node => node.data.isEdit)) return;
        this.execute('removeNodes', { nodes });
        this._menuDom.style.display = 'none';
    }

    initEvent() {
        this.appEl.addEventListener('click', this.appClickFn);
        this.appEl.addEventListener('contextmenu', this.appContextMenu, true);
        document.addEventListener('paste', this.appPaste, true);
        this.appEl.addEventListener('mouseover', this.appMouseOverFn);
        this.appEl.addEventListener('dblclick', this.appDblclickFn);
        this.appEl.addEventListener('dragstart', this.appDragstart);
        this.appEl.addEventListener('dragover', this.appDragover);
        this.appEl.addEventListener('dragend', this.appDragend);
        this.appEl.addEventListener('drop', this.appDrop);
        document.addEventListener('keyup', this.appKeyup);
        const keyHost = typeof window !== 'undefined' ? window : document;
        keyHost.addEventListener('keydown', this.appKeydown, true);
        document.addEventListener('compositionstart',this.compositionStart)
        document.addEventListener('compositionend',this.compositionEnd)
        this.containerEL.addEventListener('wheel', this.appWheel, { passive: false });
        this.containerEL.addEventListener('touchstart', this.appTouchStart, { passive: false });
        this.containerEL.addEventListener('touchmove', this.appTouchMove, { passive: false });
        this.containerEL.addEventListener('touchend', this.appTouchEnd);
        this.containerEL.addEventListener('touchcancel', this.appTouchEnd);

        if(Platform.isDesktop){
            this.appEl.addEventListener('mousedown', this.appMouseDown);
            document.addEventListener('mouseup', this.appMouseUp);
            window.addEventListener('blur', this.appMouseUp);
        }

        document.addEventListener('mousemove', this.appMouseMove);

        this.containerEL.addEventListener('focusin', this.appFocusIn);
        this.containerEL.addEventListener('focusout', this.appFocusOut);
        //custom event
        this.on('initNode', this.initNode);
        this.on('renderEditNode', this.renderEditNode);
        this.on('mindMapChange', this.mindMapChange);

    }

    removeEvent() {
        this.endNodeResize();
        this.endImageResize();
        this._imageLightbox?.destroy();
        this._imageLightbox = undefined;
        this.endEditorDrag();
        this.appEl.removeEventListener('click', this.appClickFn);
        this.appEl.removeEventListener('contextmenu', this.appContextMenu, true);
        document.removeEventListener('paste', this.appPaste, true);
        this.appEl.removeEventListener('dragstart', this.appDragstart);
        this.appEl.removeEventListener('dragover', this.appDragover);
        this.appEl.removeEventListener('dragend', this.appDragend);
        this.appEl.removeEventListener('dblClick', this.appDblclickFn);
        this.appEl.removeEventListener('mouseover', this.appMouseOverFn);
        this.appEl.removeEventListener('drop', this.appDrop);
        document.removeEventListener('keyup', this.appKeyup);
        const keyHost = typeof window !== 'undefined' ? window : document;
        keyHost.removeEventListener('keydown', this.appKeydown, true);
        document.removeEventListener('compositionstart',this.compositionStart)
        document.removeEventListener('compositionend',this.compositionEnd)

        this.containerEL.removeEventListener('wheel', this.appWheel);
        this.containerEL.removeEventListener('touchstart', this.appTouchStart);
        this.containerEL.removeEventListener('touchmove', this.appTouchMove);
        this.containerEL.removeEventListener('touchend', this.appTouchEnd);
        this.containerEL.removeEventListener('touchcancel', this.appTouchEnd);
        this.stopTouchInertia();
        this._touchState = undefined;
        this.zoomScrollExtent?.remove();
        this.zoomScrollExtent = undefined;

        if(Platform.isDesktop){
            this.appEl.removeEventListener('mousedown', this.appMouseDown);
            document.removeEventListener('mouseup', this.appMouseUp);
            window.removeEventListener('blur', this.appMouseUp);
        }

        document.removeEventListener('mousemove', this.appMouseMove);
        this._selectionOverlay?.remove();
        this._selectionStart = null;
        this._panning = false;

        this.containerEL.removeEventListener('focusin', this.appFocusIn);
        this.containerEL.removeEventListener('focusout', this.appFocusOut);

        this.off('initNode', this.initNode);
        this.off('renderEditNode', this.renderEditNode);
        this.off('mindMapChange', this.mindMapChange);
    }

    initNode(evt: CustomEvent) {
        this._tempNum++;
        // Original, summary and virtual nodes finish rendering independently.
        // Batch their completion notifications instead of laying out once per
        // notification after the original-tree counter reaches its threshold.
        if (this.disposed || this.renderRefreshTimer !== undefined) return;
        this.renderRefreshTimer = setTimeout(() => {
            this.renderRefreshTimer = undefined;
            if (!this.disposed) this.refresh();
        }, 0);
    }

    renderEditNode(evt: CustomEvent) {
        if (this.summaryTransaction) return;
        var node = evt.detail.node || null;
        node?.clearCacheData();
        this.refresh();
    }

    mindMapChange() {
        if (this.summaryTransaction) return;
        //console.log(this.view)
        this.view?.mindMapChange();
    }
    appFocusIn(evt: FocusEvent){
        setTimeout(() => {
            if (this.containerEL.contains(evt.relatedTarget as Node)) return;
            this.isFocused = true;
        }, 100);
    }
    appFocusOut(evt: FocusEvent){
        if (this.containerEL.contains(evt.relatedTarget as Node)) return;
        this.isFocused = false;
    }
    appKeydown(e: KeyboardEvent) {
        if (this._nodeResize) {
            if (e.key === 'Escape') { e.preventDefault(); this.endNodeResize(); }
            else e.preventDefault();
            return;
        }
        if (this._imageResize) {
            if (e.key === 'Escape') { e.preventDefault(); this.endImageResize(false); }
            else e.preventDefault();
            return;
        }
        if (this.internalLinkPicker?.isOpen) return;
        if (!this.view || this.view.app.workspace.getActiveViewOfType(MindMapView) !== this.view) return;
        const target = e.target as HTMLElement;
        const key = e.key.toLowerCase();
        const mod = e.ctrlKey || e.metaKey;
        const isZ = key === 'z' || e.code === 'KeyZ';
        const isY = key === 'y' || e.code === 'KeyY';
        const historyKey = mod && !e.altKey && (isZ || (isY && !e.shiftKey));
        const findKey = mod && !e.altKey && !e.shiftKey && (key === 'f' || key === 'h' || e.code === 'KeyF' || e.code === 'KeyH');
        const globalMapKey = findKey ||
            (mod && !e.altKey && e.shiftKey && key === 'f') ||
            (mod && !e.altKey && !e.shiftKey && (key === '0' || key === '=' || key === '+' || key === '-' || key === '/' || e.code === 'Slash')) ||
            (!mod && !e.altKey && (key === '?' || (e.shiftKey && (key === '!' || e.code === 'Digit1'))));
        const inView = !!(target && (this.containerEL?.contains?.(target) || this.view?.contentEl?.contains?.(target)));
        const inSearchBar = !!(target && typeof target.closest === 'function' && target.closest('.mm-search-bar'));
        const pageTarget = !target || target === document.body || target === document.documentElement ||
            (typeof target.closest === 'function' && !!target.closest('.workspace-leaf'));
        if (target ? !inView && !((historyKey || globalMapKey) && pageTarget) : !this.isFocused && !historyKey && !globalMapKey) return;
        if (e.defaultPrevented || this.isComposing || e.isComposing || e.keyCode === 229 || e.key === 'Process') return;
        const node = this.selectNode;
        const editing = !!(node?.data.isEdit || this.editNode?.data.isEdit);
        const textTarget = target && (target.isContentEditable ||
            (typeof target.closest === 'function' && target.closest('input, textarea, [contenteditable="true"]')));
        // Allow Cmd/Ctrl+F/H even when focused inside the search bar or editing a node?
        // In search bar, re-focus & select search input; in external Obsidian inputs, do not hijack.
        if (findKey && (!textTarget || inSearchBar)) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            this.searchBar?.open(key === 'h' || e.code === 'KeyH');
            return;
        }
        // Node editors share map history; unrelated text fields keep their own shortcuts.
        if (textTarget && !this.isNodeEditorTarget(target)) return;
        const consume = () => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
        };
        if (key === 'escape' && this.drag) { consume(); this.clearDragVisuals(); this.drag = false; this._dragNodes = []; return; }
        if (key === 'escape' && this.grafts?.pending) { consume(); this.grafts.cancel(); return; }
        if (key === 'escape' && this.formatBrushActive) { consume(); this.formatBrushActive = false; this.containerEL?.classList?.remove('mm-format-brush'); this.emit('toolbarChange'); return; }
        if (key === 'escape' && this.boundaries?.selected) { consume(); this.boundaries.cancel(); return; }
        if (!editing && (key === 'delete' || key === 'backspace') && this.boundaries?.selected) { consume(); this.boundaries.remove(); return; }
        if (key === 'escape' && !editing && this.view?.isFullscreen) { consume(); this.view.setFullscreen(false); return; }
        if (key === 'escape' && !editing && this.focusedBranch) { consume(); this.exitFocusBranch(); return; }
        const relationHit=target?.closest?.('.mm-relation-hit');
        if(relationHit && (key==='enter'||key===' '))return; // The path's own keyboard handler selects the line.
        if(relationHit && (key==='delete'||key==='backspace')){
            consume();this.relations?.select(relationHit.parentElement.getAttribute('data-relation-id'));this.relations?.remove();return;
        }
        if (key === 'escape' && (this.relations?.pending || this.relations?.selected)) {consume();this.relations.cancel();return;}
        if (!editing && (key === 'delete' || key === 'backspace') && this.relations?.selected) {consume();this.relations.remove();return;}
        const action = clipboardAction(e, editing);
        if (action && (node || (action === 'paste' && this.root))) {
            consume();
            if (action === 'copy') void this.copyToClipboard();
            else if (action === 'cut') void this.cutSelectedNodes();
            else void this.pasteFromClipboard();
            return;
        }
        if (historyKey) {
            consume();
            if (isY || e.shiftKey) this.redo();
            else this.undo();
            return;
        }
        // Global map shortcuts when not editing text
        if (!editing) {
            if (mod && !e.altKey && !e.shiftKey && key === 'f') {
                consume();
                this.searchBar?.open(false);
                return;
            }
            if (mod && !e.altKey && !e.shiftKey && key === 'h') {
                consume();
                this.searchBar?.open(true);
                return;
            }
            if (mod && e.shiftKey && !e.altKey && key === 'f') {
                consume();
                this.fitToViewport();
                return;
            }
            if (mod && !e.altKey && !e.shiftKey && key === 'a') {
                consume();
                this.selectAllVisibleNodes();
                return;
            }
            if (mod && !e.altKey && !e.shiftKey && (key === '/' || e.code === 'Slash' || e.code === 'NumpadDivide')) {
                consume();
                this.toggleCollapseSelected();
                return;
            }
            if (mod && !e.altKey && (key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
                consume();
                this.scale(100);
                return;
            }
            if (mod && !e.altKey && (key === '=' || key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) {
                consume();
                this.scale(this.mindScale + 10);
                return;
            }
            if (mod && !e.altKey && (key === '-' || key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract')) {
                consume();
                this.scale(this.mindScale - 10);
                return;
            }
            if (!mod && !e.altKey && e.shiftKey && (key === '!' || e.code === 'Digit1')) {
                consume();
                this.fitToViewport();
                return;
            }
            if (!mod && !e.altKey && key === '?') {
                consume();
                this.shortcutsModal?.toggle();
                return;
            }
            if (!mod && e.altKey && !e.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
                consume();
                this.reorderSelectedNode(key === 'arrowup' ? -1 : 1);
                return;
            }
            if (!mod && e.altKey && !e.shiftKey && key === 'f') {
                consume();
                if (this.focusedBranch && this.focusedBranch === node) this.exitFocusBranch();
                else if (node && !node.data.isRoot) this.focusBranch(node);
                return;
            }
            if (!mod && e.altKey && !e.shiftKey && /^[1-9]$/.test(key)) {
                consume();
                this.expandToLevel(Number(key));
                return;
            }
            if (!mod && !e.altKey && e.shiftKey && key === 'tab' && node?.parent && !node.data.isRoot && !node.data.summaryRoot && !node.virtualSource) {
                consume();
                this.insertParentNode();
                return;
            }
            if (!mod && !e.altKey && e.shiftKey && key === 'enter' && node?.parent) {
                consume();
                this.execute('addSiblingNode', {
                    parent: node.parent,
                    index: node.parent.children.indexOf(node)
                });
                if (this._menuDom) this._menuDom.style.display = 'none';
                return;
            }
            if (!mod && !e.altKey && !e.shiftKey && key === ' ') {
                consume();
                if (!e.repeat) {
                    this._spacePanHeld = true;
                    this._spacePanDragged = false;
                    this.containerEL?.classList?.add('mm-space-pan');
                }
                return;
            }
        }
        if (mod || e.altKey || e.shiftKey || !node) return;
        if (key === 'tab' || key === 'insert' || key === 'enter') {
            consume();
            if (editing) {
                node.cancelEdit();
                this.editNode = null;
                node.select();
                return;
            }
            if (key === 'enter') {
                if (!node.parent) return;
                this.execute('addSiblingNode', {
                    parent: node.parent,
                    index: node.parent.children.indexOf(node) + 1
                });
            } else {
                if (!node.isExpand) node.expand();
                this.execute('addChildNode', { parent: node });
            }
            if (this._menuDom) this._menuDom.style.display = 'none';
        } else if (!editing && key === 'f2') {
            consume();
            node.edit();
            if (this._menuDom) this._menuDom.style.display = 'none';
        } else if (!editing && (key === 'delete' || key === 'backspace') && (!node.data.isRoot || node.data.summaryRoot)) {
            consume();
            this.deleteSelectedNodes();
        }
    }

     compositionStart(e: KeyboardEvent) {

        this.isComposing = true;
     }
     compositionEnd(e: KeyboardEvent) {

        this.isComposing = false;
     }

    clearSpacePan() {
        this._spacePanHeld = false;
        this._spacePanning = false;
        this._spacePanDragged = false;
        this.containerEL?.classList?.remove('mm-space-pan', 'mm-space-panning');
    }

    appKeyup(e: KeyboardEvent) {
        if (e.key === ' ' && this._spacePanHeld) {
            const dragged = this._spacePanDragged;
            this.clearSpacePan();
            if (!dragged && this.selectNode && !this.selectNode.data.isEdit && !this.isComposing) {
                e.preventDefault();
                this.selectNode.edit();
                if (this._menuDom) this._menuDom.style.display = 'none';
            }
            return;
        }
        if (!this.isFocused) return; // Check if Mindmap is in focus or not
        var keyCode = e.keyCode || e.which || e.charCode;
        var ctrlKey = e.ctrlKey || e.metaKey;
        var shiftKey = e.shiftKey;
        var altKey = e.altKey;

        // if (ctrlKey) {                         // Shift -> Selecting
        //     // Ctrl -> selecting
        //     this.selectingNodes = true;
        // } else {
        //     this.selectingNodes = false;
        // }

        if (!ctrlKey && !shiftKey && !altKey) { // NO SPECIAL KEY
            // Enter
            // if (keyCode == 13 || e.key =='Enter') {
            //     var node = this.selectNode;
            //     e.preventDefault();
            //     e.stopPropagation();
            //     if(node) {// A node is selected
            //         if (!node.data.isEdit) {// Not editing a node => Add sibling node
            //             if (!node.isExpand) {
            //                 node.expand();
            //             }
            //             if (!node.parent) return;
            //             node.mindmap.execute('addSiblingNode', {
            //                 parent: node.parent
            //             });
            //             this._menuDom.style.display='none';
            //         }
            //         else {// Editing mode => end edit mode
            //             //node.cancelEdit();

            //             this.clearSelectNode();
            //             node.select();
            //             node.mindmap.editNode=null;
            //             //this.selectNode.unSelect();
            //         }
            //     }
            //     //else: no node selected: nothing to do
            // }

            //delete
            // if (keyCode == 46 || e.key == 'Delete' || e.key == 'Backspace') {
            //     var node = this.selectNode;
            //     if (node && !node.data.isRoot && !node.data.isEdit) {
            //         e.preventDefault();
            //         e.stopPropagation();
            //         node.mindmap.execute("deleteNodeAndChild", { node });
            //         this._menuDom.style.display='none';
            //     }
            //     //else: Deletion makes no sense
            // }


            // Tab / Insert
            // if (keyCode == 9 || keyCode == 45 || e.key == 'Tab') {
            //     e.preventDefault();
            //     e.stopPropagation();
            //     var node = this.selectNode;
            //     if(node) {
            //         if (!node.data.isEdit) {// Not editing
            //             if (!node.isExpand) {
            //                 node.expand();
            //             }
            //             node.mindmap.execute("addChildNode", { parent: node });
            //             this._menuDom.style.display='none';
            //         } else{
            //             // this.selectNode.unSelect();
            //             this.clearSelectNode();
            //             node.select();
            //             node.mindmap.editNode=null;
            //         }
            //     }
            //     //else: no node selected -> nothing to do
            // }

                // Escape
            if (keyCode == 27) {
                e.preventDefault();
                e.stopPropagation();

                var node = this.selectNode;
                if (node && node.data.isEdit) {
                    node.select();
                    node.mindmap.editNode = null;
                    node.cancelEdit();
                    this.undo();
                    //this.selectNode.unSelect();
                }
            }

            // up
            if (keyCode == 38 || e.key == 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();

                var node = this.selectNode;
                if( node && !node.data.isEdit )
                {
                    var l_selectedNode = node;
                    while(  (this.selectNode == node)       &&
                            (l_selectedNode != this.root)   )
                    {
                        this._selectNode(l_selectedNode, "up");
                        l_selectedNode = l_selectedNode.parent;
                    }
                }
            }

            if (keyCode == 40 || e.key == 'ArrowDown') {
                e.preventDefault();
                e.stopPropagation();

                var node = this.selectNode;
                if( node && !node.data.isEdit )
                {
                    var l_selectedNode = node;
                    while(  (this.selectNode == node)       &&
                            (l_selectedNode != this.root)   )
                    {
                        this._selectNode(l_selectedNode, "down");
                        l_selectedNode = l_selectedNode.parent;
                    }
                }
            }

            if (keyCode == 39 || e.key == 'ArrowRight') {
                e.preventDefault();
                e.stopPropagation();

                var node = this.selectNode;
                if (node && !node.data.isEdit) {
                    var rootPos = this.root.getPosition();
                    var nodePos = node.getPosition();
                    if(rootPos.x > nodePos.x)
                    {// Node on left side of the mindmap
                        node.unSelect();
                        node.parent.select();
                    }
                    else
                    {
                        var node = this.selectNode;
                        node.mindmap.execute('expandNode', {
                            node
                        });
                        this._selectNode(node, "right");
                    }
                }
            }

            if (keyCode == 37 || e.key == 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();

                var node = this.selectNode;
                if (node && !node.data.isEdit) {
                    var rootPos = this.root.getPosition();
                    var nodePos = node.getPosition();
                    if(rootPos.x < nodePos.x)
                    {// Node on right side of the mindmap
                        node.unSelect();
                        node.parent.select();
                    }
                    else
                    {
                        var node = this.selectNode;
                        node.mindmap.execute('expandNode', {
                            node
                        });
                        this._selectNode(node, "left");
                    }
                }
            }

            // Home : Select root node
            if (keyCode == 36) {
                e.preventDefault();
                e.stopPropagation();

                if( (!this.selectNode)          ||
                    (!this.selectNode.data.isEdit)   )
                {// No edition: select root node
                    if(this.selectNode)
                    { this.selectNode.unSelect(); }
                    this.root.select();
                    this.center();
                }
            }
        }


        if (ctrlKey && !shiftKey && !altKey) {  // CTRL KEY
            /*//ctr + /  (or Ctrl + NumpadDivide) toggle expand node
            // if ((keyCode == 191) || (keyCode == 111)) {
            //     var node = this.selectNode;
            //     this._toggleExpandNode(node);
            // }
            if ((keyCode == 191) || (keyCode == 111)) {
                var node = this.selectNode;
                if (node && !node.data.isEdit) {
                    if (node.isExpand) {
                        node.mindmap.execute('collapseNode', {
                            node
                        })
                    } else {
                        node.mindmap.execute('expandNode', {
                            node
                        })
                    }
                }
            }*/

            // Ctrl + B => Bold
            // if (keyCode == 66) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     if(this.selectNode) {
            //         var l_prefix_1 = "**";
            //         var l_prefix_2 = "__";
            //         var node = this.selectNode;

            //         if(node.data.isEdit)
            //         {// A node is edited: set in bold only the selected part
            //             var l_check_prefix = true;
            //             node.setSelectedText(l_prefix_1, l_prefix_2, l_check_prefix);
            //         }

            //         else
            //         {// Set in bold the whole node
            //             this._formatNode(node, l_prefix_1, l_prefix_2);
            //             e.preventDefault();
            //             e.stopPropagation();
            //         }

            //         this.refresh();
            //         this.scale(this.mindScale);
            //     }
            //     //else: no node selected: nothing to do
            // }


            // Ctrl + I => Italic
            // if (keyCode == 73) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     if(this.selectNode) {
            //         var node = this.selectNode;

            //         if(node.data.isEdit)
            //         {// A node is edited: set in italics only the selected part
            //             node.setSelectedText_italic();
            //         }

            //         else
            //         {// Set in italics the whole node
            //             var text = node.data.text;
            //             if( (  ((text.substring(0,1)=="*") ||
            //                     (text.substring(0,1)=="_") )        &&
            //                 (text.substring(0,2)!="**")             &&
            //                 (text.substring(0,2)!="__")             )   ||
            //                 (text.substring(0,3)=="***")                ||
            //                 (text.substring(0,3)=="___")                )
            //             {// Already italic
            //                 text = text.substring(1); // Remove leading * / _

            //                 if( (text.substring(text.length-1)=="*") ||
            //                     (text.substring(text.length-1)=="_") )   {
            //                     // Remove trailing * / _
            //                     text = text.substring(0,text.length-1);
            //                 }
            //                 // else: no trailing *
            //             }
            //             else {// Not in italic
            //                 text = "*"+text+"*"; // Use "*" to allow bold/italic change in whatever order
            //             }

            //             // Set in node text
            //             node.data.oldText = node.data.text;
            //             node.setText(text);
            //             e.preventDefault();
            //             e.stopPropagation();
            //         }

            //         this.refresh();
            //         this.scale(this.mindScale);
            //     }
            //     //else: no node selected: nothing to do
            // }


            // ctrl + E  center mindmap view
            // if (keyCode == 69) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     //this.center();
            //     this.centerOnNode(this.selectNode);
            // }


            // ctrl + Up: Move one node above
            // if (keyCode == 38 || e.key == 'ArrowUp') {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(!node)
            //     {// No node selected: select root node
            //         this.root.select();
            //         node = this.selectNode;
            //     }
            //     else if((!node.data.isEdit)  &&
            //             (!node.data.isRoot)  )
            //     {// The node can be moved
            //         var type='top';
            //         if(node.getIndex() == 0)
            //         {// First sibling: move BELOW "previous" (=last) node
            //             type='down';
            //         }
            //         //else: no special treatment
            //         this.moveNode(node, node.getPreviousSibling(), type);
            //     }
            //     this.centerOnNode(this.selectNode);
            // }


            // // Ctrl + Down: Move one step below
            // if (keyCode == 40 || e.key == 'ArrowDown') {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(!node)
            //     {// No node selected: select root node
            //         this.root.select();
            //         node = this.selectNode;
            //     }
            //     else if((!node.data.isEdit)  &&
            //             (!node.data.isRoot)  )
            //     {// The node can be moved
            //         var type='down';
            //         if(node.getIndex() == node.parent.children.length-1)
            //         {// Last sibling: move ABOVE "next" (=first) node
            //             type='top';
            //         }
            //         //else: no special treatment
            //         this.moveNode(node, node.getNextSibling(), type);
            //     }
            //     this.centerOnNode(this.selectNode);
            // }


            // // Ctrl + Left
            // if (keyCode == 37 || e.key == 'ArrowLeft') {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(!node)
            //     {// No node selected: select root node
            //         this.root.select();
            //         node = this.selectNode;
            //     }
            //     else {// Move current node as parent/child depending on the position
            //         var rootPos = this.root.getPosition();
            //         var nodePos = node.getPosition();
            //         if(rootPos.x < nodePos.x)
            //         {
            //             this._moveAsParent(node);
            //         }
            //         else
            //         {
            //             this._moveAsChild(node, node.getPreviousSibling());
            //         }
            //     }
            //     this.centerOnNode(this.selectNode);
            // }


            // // Ctrl + Right
            // if (keyCode == 39 || e.key == 'ArrowRight') {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(!node)
            //     {// No node selected
            //         this.root.select();
            //         node = this.selectNode;
            //     }
            //     else {
            //         var rootPos = this.root.getPosition();
            //         var nodePos = node.getPosition();
            //         if(rootPos.x < nodePos.x)
            //         {
            //             // this.selectedNodes.forEach((n:INode) => {
            //             //     this._moveAsChild(n);
            //             // });
            //             this._moveAsChild(node, node.getPreviousSibling());
            //         }
            //         else
            //         {
            //             this._moveAsParent(node);
            //         }
            //     }
            //     this.centerOnNode(this.selectNode);
            // }


            // // Ctrl + J: Join with following node
            // if (keyCode == 74) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(node)
            //     {  this.joinWithFollowingNode(node); }
            //     // else: No node selected: nothing to do
            // }



            // Ctrl + Home : Select root node
            if (keyCode == 36) {
                e.preventDefault();
                e.stopPropagation();

                if( (!this.selectNode)              ||
                    (!this.selectNode.data.isEdit)  )
                {// No edition: select root node
                    if(this.selectNode && !this.selectNode.data.isRoot)
                    {
                        this.selectNode.unSelect();
                        this.root.select();
                    }
                    this.center();
                }
            }
        }


        if (ctrlKey && shiftKey && !altKey) {   // CTRL + SHIFT key
            // //Shift + Ctrl + space: toggle expand node
            // if (keyCode == 32) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(node)
            //     { this._toggleExpandNode(node); }
            // }


            // Ctrl + Shift + Z => Old text
            // if (keyCode == 90) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(node) {
            //         // var text = (node.data.oldText as string);
            //         var text = (node.data.oldText);
            //         node.setText(text);
            //         e.preventDefault();
            //         e.stopPropagation();
            //         console.log(text+" / "+node.data.text);
            //     }
            // }


            // Ctrl + Shift + Home : Center map
            // if (keyCode == 36) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     this.center();
            // }

        }


        if (altKey && !ctrlKey && !shiftKey) {          // Alt key

            // Alt + H => Highlight
            // if (keyCode == 72) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     if(this.selectNode) {// There is a node selected: format
            //         var l_prefix_1 = "==";
            //         var l_prefix_2 = l_prefix_1;
            //         var node = this.selectNode;

            //         if(node.data.isEdit)
            //         {// A node is edited: set in bold only the selected part
            //             var l_check_prefix = true;
            //             node.setSelectedText(l_prefix_1, l_prefix_2, l_check_prefix);
            //         }

            //         else
            //         {// Set in bold the whole node
            //             this._formatNode(node, l_prefix_1, l_prefix_2);
            //             e.preventDefault();
            //             e.stopPropagation();
            //         }
            //     }
            //     //else: no node selected: nothing to do
            // }


            // Alt + é => Strike through
            // if (keyCode == 50) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     if(this.selectNode) {// There is a node selected: format
            //         var l_prefix_1 = "~~";
            //         var l_prefix_2 = l_prefix_1;
            //         var node = this.selectNode;

            //         if(node.data.isEdit)
            //         {// A node is edited: set in bold only the selected part
            //             var l_check_prefix = true;
            //             node.setSelectedText(l_prefix_1, l_prefix_2, l_check_prefix);
            //         }

            //         else
            //         {// Set in bold the whole node
            //             this._formatNode(node, l_prefix_1, l_prefix_2);
            //             e.preventDefault();
            //             e.stopPropagation();
            //         }
            //     }
            //     //else: no node selected: nothing to do
            // }


            // Alt + Home : Node info in console
            // if (keyCode == 36) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     var node = this.selectNode;
            //     if(node) {
            //         console.log("Node idx: "+node.getIndex());
            //         console.log("Previous node idx: "+node.getPreviousSibling().getIndex());
            //         console.log("Next node idx: "+node.getNextSibling().getIndex());
            //         console.log("Node pos: x="+node.getPosition().x+" / y="+node.getPosition().y);
            //         console.log("Node dim: x="+node.getDimensions().x+" / y="+node.getDimensions().y);
            //         console.log("Canvas: "+this.setting.canvasSize);
            //         console.log("Disp scroll: x="+this.containerEL.scrollLeft+" / y="+this.containerEL.scrollTop);
            //         console.log("Disp client: x="+this.containerEL.clientWidth+" / y="+this.containerEL.clientHeight);

            //         //node.setText
            //     }
            // }


            // // Alt + PageUp: collapse one level from max displayed level
            // if (keyCode == 33) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     node = this.selectNode;
            //     if( (node)                                                  &&
            //         (this.getMaxNodeDisplayedLevel(node)>node.getLevel())   )
            //     {// Collapse only if current selected node would not be hidden
            //         this.setChildrenDisplayedLevel(this.getMaxNodeDisplayedLevel(node)-1);
            //         this.refresh();
            //         this.scale(this.mindScale);
            //         this.selectNode.select();
            //     }
            // }


            // // Alt + PageDn: expand one level
            // if (keyCode == 34) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     node = this.selectNode;
            //     if(node) {
            //         this.setChildrenDisplayedLevel(this.getMaxNodeDisplayedLevel(node)+1);
            //         this.refresh();
            //         this.scale(this.mindScale);
            //         this.selectNode.select();
            //     }
            // }


        }


        if (altKey && !ctrlKey && shiftKey) {           // Alt + Shift key

            // Alt + Shift + PageUp: collapse one level from current node
            // if (keyCode == 33) {
            //     if(this.selectNode) {
            //         this.setDisplayedLevel(this.selectNode.getLevel()-1);
            //         this.refresh();
            //         this.selectNode.parent.select();
            //     }
            // }


            // Alt + PageDn: expand one level
            // if (keyCode == 34) {
            //     if(this.selectNode) {
            //         this.setDisplayedLevel(this.selectNode.getLevel()+1);
            //         this.refresh();
            //         this.selectNode.select();
            //     }
            // }

        }


        if (altKey && ctrlKey && !shiftKey) {           // Alt + Ctrl key
            // Alt + Ctrl + S: Select node's text
            // if (keyCode == 83) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     let node = this.selectNode;
            //     if(node) {
            //         node.edit();
            //         node.selectText();
            //     }
            // }


        }


        if (altKey && ctrlKey && shiftKey) {            // Alt + Ctrl+ Shift key
            // None
            // if (keyCode == xx) {
            //     e.preventDefault();
            //     e.stopPropagation();

            //     let node = this.selectNode;
            //     if(node) {
            //         TBD
            //     }
            // }
        }


    }
    _hierarchySelectNode(node: INode, direct: string){
        if (!node) {
            return;
        }
        var viewportWidth = this.containerEL.clientWidth;
        var viewportHeight = this.containerEL.clientHeight;
        var diagonalViewport = Math.sqrt(viewportWidth * viewportWidth + viewportHeight * viewportHeight);
        const MAX_PARENT_DISTANCE = diagonalViewport / 5;
        var waitNode: INode = null;
        var nodePos = node.getPosition();
        // var mind = this;
        var rootPos = this.root.getPosition();
        var rootDirect = rootPos.x > nodePos.x ? 'right' : 'left';

        if (node === this.root) {
            waitNode = this.__selectChildren(node,direct);
            if (waitNode) {
                this.clearSelectNode();
                waitNode.select();
                return;
            }
        };

        if(direct === 'up'){
            if(node.parent){
                var indexOfNode = node.parent.children.indexOf(node);
                if (indexOfNode === 0 ) {
                    var parentPos = node.parent.getPosition();
                    var dx = Math.abs(parentPos.x - nodePos.x);
                    var dy = Math.abs(parentPos.y - nodePos.y);
                    var dis = Math.sqrt(dx * dx + dy * dy);
                    if(dis > MAX_PARENT_DISTANCE){
                        this._selectNode(node,direct);
                        return;
                    }
                    waitNode = node.parent;
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }else if (indexOfNode > 0){
                    waitNode = node.parent.children[indexOfNode - 1];
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }
            }
            this._selectNode(node,direct);
        }
        else if(direct === 'down'){
            if(node.parent){
                var indexOfNode = node.parent.children.indexOf(node);
                if (indexOfNode === (node.parent.children.length - 1) ) {
                    var parentPos = node.parent.getPosition();
                    var dx = Math.abs(parentPos.x - nodePos.x);
                    var dy = Math.abs(parentPos.y - nodePos.y);
                    var dis = Math.sqrt(dx * dx + dy * dy);
                    if(dis > MAX_PARENT_DISTANCE){
                        this._selectNode(node,direct);
                        return;
                    }
                    waitNode = node.parent;
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }else if (indexOfNode < (node.parent.children.length - 1)){
                    waitNode = node.parent.children[indexOfNode + 1];
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }
            }
            this._selectNode(node,direct);
        }
        else if(direct === 'right') {
            if(rootDirect === 'right' && node.parent){
                waitNode = node.parent;
                this.clearSelectNode();
                waitNode.select();
                return;
            }else{
                waitNode = this.__selectChildren(node,direct);
                if (waitNode) {
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }
            }
            // this._selectNode(node,direct);
        }
        else if(direct === 'left') {
            if(rootDirect === 'left' && node.parent){
                waitNode = node.parent;
                this.clearSelectNode();
                waitNode.select();
                return;
            }else{
                waitNode = this.__selectChildren(node,direct);
                if (waitNode) {
                    this.clearSelectNode();
                    waitNode.select();
                    return;
                }
            }
            // this._selectNode(node,direct);
        }
    }

    __selectChildren(node: INode, direct: string){
        if (!node) return;
        if (!node.isExpand) return;
        var minDis: number;
        var waitNode: INode = null;
        var pos = node.getPosition();
        if (node.children) {
            node.children.forEach(n => {
                var p = n.getPosition();
                var dx = Math.abs(p.x - pos.x);
                var dy = Math.abs(p.y - pos.y);
                var dis = Math.sqrt(dx * dx + dy * dy);
                var _helper = ()=>{
                    if (minDis) {
                        if (minDis > dis) {
                            minDis = dis;
                            waitNode = n;
                        }
                    } else {
                        minDis = dis;
                        waitNode = n;
                    }
                }
                switch (direct) {
                    case "right":
                        if (p.x > pos.x) _helper()
                        break;
                    case "left":
                        if (p.x < pos.x) _helper()
                        break;
                    case "up":
                        if (p.y < pos.y) _helper()
                        break;
                    case "down":
                        if (p.y > pos.y) _helper()
                        break;
                }
            });
        }
        return waitNode;
    }

    _formatNode(node: INode, i_prefix_1: string, i_prefix_2: string) {
        var text = node.data.text;

        if( (text.substring(0,2) == i_prefix_1)  ||
            (text.substring(0,2) == i_prefix_2)  )
        {// Prefix must be substracted, bold first
            text = text.substring(2); // Remove leading prefix

            if( (text.substring(text.length-2) == i_prefix_1)  ||
                (text.substring(text.length-2) == i_prefix_2)  )
            {// Suffix must be substracted
                text = text.substring(0,text.length-2);
            }
            // else: no trailing prefix
        }

        else if(    (text.substring(1,3) == i_prefix_1)  ||
                    (text.substring(1,3) == i_prefix_2)  )
        {// Prefix must be substracted, italic (?) first
            text = text[0] + text.substring(3); // Remove prefix

            if( (text.slice(-3, -1) == i_prefix_1)   ||
                (text.slice(-3, -1) == i_prefix_2)   )
            {// Suffix must be substracted
                text = text.substring(0,text.length-3) +
                text.slice(-1);
            }
            // else: no trailing prefix
        }

        else if(    (text.substring(2,4) == i_prefix_1)  ||
                    (text.substring(2,4) == i_prefix_2)  )
        {// Prefix must be substracted, highlight (?) first
            text = text.substring(0,2) + text.substring(4); // Remove prefix

            if( (text.slice(-4, -2) == i_prefix_1)   ||
                (text.slice(-4, -2) == i_prefix_2)   )
            {// Suffix must be substracted
                text = text.substring(0,text.length-4) +
                text.slice(-2);
            }
            // else: no trailing prefix
        }

        else {// No pre-/suf-fix: add it
            text = i_prefix_1+text+i_prefix_1;
        }

        // Set the text in the node
        node.mindmap.execute('changeNodeText',{
            node:node,
            text:text,
            oldText:node.data.text
        });
        // node.data.oldText = node.data.text;
        // node.setText(text);
        node.select();
    }


    _moveAsParent(node: INode) {
        if( (!node.data.isEdit)     &&
            (!node.data.isRoot)     &&
            (node.getLevel() > 1)   )
        {// The node can be moved
            this.moveNode(node, node.parent, 'down');
        }

        return;
    }


    _moveAsChild(movedNode: INode, newParentNode: INode) {
        if( (!movedNode.data.isEdit)  &&
            (!movedNode.data.isRoot)  )
        {// The node can be moved
            this.moveNode(movedNode, newParentNode, 'child-right');
        }


        return;
    }


    _toggleExpandNode(node: INode) {
        if (node && !node.data.isEdit) {
            if (node.isExpand) {
                node.mindmap.execute('collapseNode', {
                    node
                });
            }
            else {
                node.mindmap.execute('expandNode', {
                    node
                });
            }
        }

        return;
    }


    _selectNode(node: INode, direct: string) {
        if (!node) {
            return;
        }

        var minDis: number;
        var waitNode: INode = null;
        var pos = node.getPosition();
        var rootPos = this.root.getPosition();
        var level = node.getLevel();
        var mind = this;


        mind.traverseDF((n: INode) => {
            var p = n.getPosition();
            var l = n.getLevel();
            var dx = Math.abs(p.x - pos.x);
            var dy = Math.abs(p.y - pos.y);
            var dis = Math.sqrt(dx * dx + dy * dy);
            switch (direct) {
                case "right":
                    if( ((pos.x>this.root.getPosition().x)  &&
                         (l == level+1)                     )   ||
                        ((pos.x<this.root.getPosition().x)  &&
                         (l == level-1)                     )   ||
                        ((level == 0)                       &&
                         l==1)                                  )
                    {// The tested node is at the correct level
                        if( (n == node.parent) || (node == n.parent) )
                        {// Move only within same lineage
                            if (p.x > pos.x) {
                                if (minDis) {
                                    if (minDis > dis) {
                                        minDis = dis;
                                        waitNode = n;
                                    }
                                } else {
                                    minDis = dis;
                                    waitNode = n;
                                }
                            }
                        }
                    }
                    break;
                case "left":
                    if( ((pos.x>this.root.getPosition().x)  &&
                         (l == level-1)                     )   ||
                        ((pos.x<this.root.getPosition().x)  &&
                         (l == level+1)                     )   ||
                         ((level == 0)                      &&
                          l==1)                                 )
                    {// The tested node is at the correct level
                        if( (n == node.parent) || (node == n.parent) )
                        {// Move only within same lineage
                            if (p.x < pos.x) {
                                if (minDis) {
                                    if (minDis > dis) {
                                        minDis = dis;
                                        waitNode = n;
                                    }
                                } else {
                                    minDis = dis;
                                    waitNode = n;
                                }
                            }
                        }
                    }
                    break;
                case "up":
                    if( (n.isShow())                &&
                        (((pos.x<rootPos.x) &&
                          (p.x<rootPos.x)   )   ||
                         ((pos.x>rootPos.x) &&
                          (p.x>rootPos.x)   )   )   )
                    {// Move only on shown nodes + on the same side of the root
                        if (p.y < pos.y) {
                            if(level == l)
                            {
                                if (minDis) {
                                    if (minDis > dis) {
                                        minDis = dis;
                                        waitNode = n;
                                    }
                                } else {
                                    minDis = dis;
                                    waitNode = n;
                                }
                            }
                        }
                    }
                    break;
                case "down":
                    if( (n.isShow())                &&
                        (((pos.x<rootPos.x) &&
                          (p.x<rootPos.x)   )   ||
                         ((pos.x>rootPos.x) &&
                          (p.x>rootPos.x)   )   )   )
                    {// Move only on shown nodes + on the same side of the root
                        if (p.y > pos.y) {
                            if(level == l)
                            {
                                if (minDis) {
                                    if (minDis > dis) {
                                        minDis = dis;
                                        waitNode = n;
                                    }
                                } else {
                                    minDis = dis;
                                    waitNode = n;
                                }
                            }
                        }
                    }
                    break;
            }
        });

        if (waitNode) {
            mind.clearSelectNode();
            waitNode.select();
        }
    }

    isNodeEditorTarget(target: EventTarget | null): boolean {
        const node = this.editNode || this.selectNode;
        return !!node?.data.isEdit && !!target && (!!node.contentEl?.contains?.(target as Node) || !!node.isEditImageTarget?.(target));
    }

    appClickFn(evt: MouseEvent) {
        // A drag that began in the editor may produce a click on its ancestor
        // when released outside. It still belongs to native text selection.
        if (this._editorClickPending) {
            this._editorClickPending = false;
            return;
        }
        // Leave browser caret placement and text selection inside the editor untouched,
        // but still allow clicking an editing node to reopen the Format-Style panel if collapsed.
        if (this.isNodeEditorTarget(evt.target)) {
            const editingNode = this.editNode || this.selectNode;
            if (editingNode && Date.now() - (this._lastNodeSelectEmitAt || 0) > 80) {
                this._lastNodeSelectEmitAt = Date.now();
                this.emit('nodeSelectClick', editingNode);
            }
            return;
        }
        if (Date.now() < this._suppressClickUntil) { this._suppressClickUntil = 0; evt.preventDefault(); return; }
        var targetEl = evt.target as HTMLElement;
        if (this.grafts?.pending && targetEl && !targetEl.closest('a, .mm-node-bar, .mm-node-menu, .mm-node-note-btn')) {
            const element = targetEl.closest('.mm-node');
            if (element) {
                const target = this.grafts.original(this.getNodeById(element.getAttribute('data-id')));
                evt.preventDefault(); evt.stopPropagation(); this.grafts.create(this.grafts.pending, target.getId()); return;
            }
            this.grafts.cancel();
        }
        if(this.relations?.pending && targetEl && !targetEl.closest('a, .mm-node-bar, .mm-node-menu, .mm-node-note-btn')) {
            const element=targetEl.closest('.mm-node');
            if(element){evt.preventDefault();evt.stopPropagation();this.relations.create(this.relations.pending,element.getAttribute('data-id'));return;}
            this.relations.cancel();
        }
        if(this.relations?.selected)this.relations.cancel();
        if(this.boundaries?.selected)this.boundaries.cancel();

        if (targetEl) {
            if (targetEl.closest('.copy-code-button, .mm-inline-code-copy-btn')) return;

            const zoomBtn = targetEl.closest('.mm-img-zoom-btn') as HTMLElement | null;
            if (zoomBtn) {
                evt.preventDefault();
                evt.stopPropagation();
                const img = zoomBtn.closest('.mm-img-wrap')?.querySelector('img') as HTMLImageElement | null;
                if (img) this.openImageLightbox(img);
                return;
            }

            if (targetEl.closest('.mm-node-add-btn')) {
                evt.preventDefault();
                evt.stopPropagation();
                const ownerEl = targetEl.closest('.mm-node');
                const owner = ownerEl && this.getNodeById(ownerEl.getAttribute('data-id'));
                if (owner) {
                    this.finishEditingForHistory();
                    if (!owner.isExpand) owner.expand();
                    this.execute('addChildNode', { parent: owner });
                }
                return;
            }

            if (targetEl.closest('.mm-node-icons')) {
                evt.preventDefault();
                evt.stopPropagation();
                const ownerEl = targetEl.closest('.mm-node');
                const owner = ownerEl && this.getNodeById(ownerEl.getAttribute('data-id'));
                if (owner) {
                    this.setSelectedNodes([owner], owner);
                    this.iconPanel?.open('icon');
                }
                return;
            }

            const internalLinkEl = (targetEl.tagName === 'A' && (targetEl.hasClass?.('internal-link') || targetEl.classList?.contains('internal-link')))
                ? targetEl
                : (targetEl.closest?.('a.internal-link') as HTMLElement | null);
            if (internalLinkEl) {
                evt.preventDefault();
                const href = internalLinkEl.getAttr?.('data-href') ||
                    internalLinkEl.getAttribute?.('data-href') ||
                    internalLinkEl.getAttr?.('href') ||
                    internalLinkEl.getAttribute?.('href');
                if (href) {
                    this.view.app.workspace.openLinkText(
                        href,
                        this.view.file?.path || this.path || '',
                        evt.ctrlKey || evt.metaKey
                    );
                }
            }

            if (targetEl.closest('.mm-node-note-btn')) {
                evt.preventDefault();
                evt.stopPropagation();
                const noteBtn = targetEl.closest('.mm-node-note-btn') as HTMLElement;
                const noteNodeEl = targetEl.closest('.mm-node');
                const noteNode = noteNodeEl && this.getNodeById(noteNodeEl.getAttribute('data-id'));
                if (noteNode) {
                    this.setSelectedNodes([noteNode], noteNode);
                    this.openNodeNote(noteNode, 'preview', noteBtn);
                }
                return;
            }

            if (targetEl.hasClass('mm-node-bar')) {
                evt.preventDefault();
                evt.stopPropagation();
                var id = targetEl.closest('.mm-node').getAttribute('data-id');
                var node = this.getNodeById(id);

                if (node.isExpand) {
                    node.mindmap.execute('collapseNode', {
                        node
                    });
                } else {
                    node.mindmap.execute('expandNode', {
                        node
                    });
                }
                return
            }

            if(targetEl.closest('.mm-node-menu')){
                 if(targetEl.closest('.mm-icon-add-node')){
                      var selectNode = this.selectNode;
                      if(selectNode){
                         selectNode.mindmap.execute("addChildNode", { parent: selectNode });
                         this._menuDom.style.display='none';
                      }
                 }

                 if(targetEl.closest('.mm-icon-delete-node')){
                    var selectNode = this.selectNode;
                    if(selectNode){
                       this.deleteSelectedNodes();
                       this._menuDom.style.display='none';
                    }
                 }
                 return;
            }

            if (targetEl.closest('.mm-node')) {
                var id = targetEl.closest('.mm-node').getAttribute('data-id');
                var node = this.getNodeById(id);
                if (this.formatBrushActive && node) {
                    this.formatBrushActive = false;
                    this.containerEL?.classList?.remove('mm-format-brush');
                    this.setSelectedNodes([node], node, false);
                    this.pasteNodeStyle([node]);
                    this.emit('toolbarChange');
                    this._menuDom.style.display = 'none';
                    return;
                }
                if (evt.ctrlKey || evt.metaKey || evt.shiftKey) {
                    const selected = this.getSelectedNodes();
                    this.setSelectedNodes(selected.includes(node) ? selected.filter(n => n !== node) : [...selected, node], node);
                } else {
                    this.setSelectedNodes([node], node);
                }
                if (node && Date.now() - (this._lastNodeSelectEmitAt || 0) > 80) {
                    this._lastNodeSelectEmitAt = Date.now();
                    this.emit('nodeSelectClick', node);
                }
                this._pendingNodeClick = undefined;
                this._menuDom.style.display = 'none';
            } else {
                this.clearSelectNode();
                this.formatBrushActive = false;
                this.containerEL?.classList?.remove('mm-format-brush');
                this.appEl.focus({ preventScroll: true });
                this._menuDom.style.display='none';
                this.emit('canvasBlankClick');
                this.emit('toolbarChange');
            }
        }
    }

    appDragstart(evt: DragEvent) {
        if (this._nodeResize || this._imageResize || (evt.target as HTMLElement)?.closest?.('.mm-node-resize, .mm-img-resize-handle, .mm-img-zoom-btn, .mm-node-note-btn')) { evt.preventDefault(); return; }
        if (this.isNodeEditorTarget(evt.target)) return;
        const element = (evt.target as HTMLElement)?.closest('.mm-node');
        if (!element) return;
        evt.stopPropagation();
        const node = this.getNodeById(element.getAttribute('data-id'));
        if (!this.getSelectedNodes().includes(node)) this.setSelectedNodes([node], node);
        this._dragNodes = this.getSelectedRoots();
        if (this._dragNodes.some(node => node.virtualSource)) { evt.preventDefault(); new Notice(t('Move virtual branch structure at the source')); return; }
        if (!this._dragNodes.length || this._dragNodes.some(n => !n.parent || n.data.isEdit)) { evt.preventDefault(); return; }
        this._dragNode = node;
        this._dragNodes.forEach(n => n.containEl?.classList?.add('mm-node-dragging'));
        this.drag = true;
        this.startX = evt.pageX;
        this.startY = evt.pageY;
        if (this._indicateDom) this._indicateDom.style.display = 'none';
        evt.dataTransfer?.setData('text/plain', serializeForest(this._dragNodes));
        if (evt.dataTransfer) evt.dataTransfer.effectAllowed = 'copyMove';
    }

    clearDragVisuals() {
        this._dragNodes?.forEach(n => n.containEl?.classList?.remove('mm-node-dragging'));
        this.contentEL?.querySelectorAll?.('.mm-node-dragging')?.forEach((el: Element) => el.classList.remove('mm-node-dragging'));
        if (this._dragTargetNode) {
            this._dragTargetNode.containEl?.classList?.remove('mm-drop-child', 'mm-drop-top', 'mm-drop-down');
            this._dragTargetNode = undefined;
        }
        this._dragType = '';
        if (this._indicateDom) this._indicateDom.style.display = 'none';
        this._dragPreviewSvg?.remove();
        this._dragPreviewSvg = undefined;
        this._dragAutoScrollVel = { x: 0, y: 0 };
        if (this._dragAutoScrollRaf !== undefined) {
            cancelAnimationFrame(this._dragAutoScrollRaf);
            this._dragAutoScrollRaf = undefined;
        }
    }

    private clientToCanvasPoint(clientX: number, clientY: number): { x: number; y: number } | null {
        const rect = this.contentEL?.getBoundingClientRect?.();
        if (!rect || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
        const scale = (this.mindScale || 100) / 100 || 1;
        return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
    }

    private buildDragCandidate(node: INode, dropType?: string): DragCandidate {
        const box = node.getBox();
        const direct = node.direct || 'right';
        const isRoot = !node.parent || !!node.data?.isRoot;
        const cand: DragCandidate = {
            id: node.getId(),
            box,
            direct,
            isRoot,
            parentId: node.parent?.getId?.(),
            parentBox: node.parent?.getBox?.()
        };
        if (node.parent?.children?.length) {
            const sameSide = node.parent.children.filter(c => c.isShow() && !c.virtualSource && (c.direct || 'right') === direct);
            const idx = sameSide.indexOf(node);
            if (idx > 0) cand.prevSiblingBox = sameSide[idx - 1].getBox();
            if (idx >= 0 && idx < sameSide.length - 1) cand.nextSiblingBox = sameSide[idx + 1].getBox();
        }
        if (node.isExpand && node.children?.length) {
            const side = dropType?.includes('-') ? dropType.split('-')[1] : (isRoot ? (this.effectiveLayoutDirect() === 'left' ? 'left' : this.effectiveLayoutDirect() === 'down' ? 'down' : 'right') : direct);
            const visChildren = node.children.filter(c => c.isShow() && !c.virtualSource && (!isRoot || (c.direct || 'right') === side));
            if (visChildren.length) cand.lastChildBox = visChildren[visChildren.length - 1].getBox();
        }
        return cand;
    }

    private collectDragCandidates(): { candidates: DragCandidate[]; byId: Map<string, INode> } {
        const candidates: DragCandidate[] = [];
        const byId = new Map<string, INode>();
        const dragSummary = this._dragNodes[0]?.data?.summaryTree || '';
        const visit = (node: INode) => {
            if (!node || !node.isShow() || node.virtualSource || node.foreign) return;
            if ((node.data?.summaryTree || '') !== dragSummary) return;
            if (this._dragNodes.some(root => containsNode(root, node))) return;
            byId.set(node.getId(), node);
            candidates.push(this.buildDragCandidate(node));
            if (node.isExpand && node.children?.length) {
                node.children.forEach(visit);
            }
        };
        if (dragSummary) {
            const summaryItem = this.summaries?.items?.find((item: any) => item.id === dragSummary);
            if (summaryItem?.root) visit(summaryItem.root);
        } else if (this.root) {
            visit(this.root);
        }
        return { candidates, byId };
    }

    private resolveCanvasDrop(evt: any): { node: INode; type: DropType; candidate?: DragCandidate } | null {
        const targetEl = (evt?.target as HTMLElement)?.closest?.('.mm-node');
        if (targetEl) {
            const node = this.getNodeById(targetEl.getAttribute('data-id'));
            if (!node || node.virtualSource || node.foreign) return null;
            if (this._dragNodes.some(root => containsNode(root, node))) return null;
            const type = (this._getDragType(node, evt.clientX, evt.clientY) || 'child') as DropType;
            const candidate = typeof node.getBox === 'function' ? this.buildDragCandidate(node, type) : undefined;
            return { node, type, candidate };
        }
        const pt = this.clientToCanvasPoint(evt?.clientX, evt?.clientY);
        if (!pt) return null;
        const { candidates, byId } = this.collectDragCandidates();
        const resolved = resolveDropTarget(candidates, pt, this.effectiveLayoutDirect());
        if (!resolved) return null;
        const node = byId.get(resolved.targetId);
        if (!node) return null;
        return { node, type: resolved.type, candidate: this.buildDragCandidate(node, resolved.type) };
    }

    private updateDragAutoScroll(clientX: number, clientY: number) {
        if (!this.containerEL?.getBoundingClientRect) return;
        const rect = this.containerEL.getBoundingClientRect();
        const edge = 56;
        const maxSpeed = 14;
        let vx = 0, vy = 0;
        if (clientX < rect.left + edge) vx = -Math.ceil(((rect.left + edge - clientX) / edge) * maxSpeed);
        else if (clientX > rect.right - edge) vx = Math.ceil(((clientX - (rect.right - edge)) / edge) * maxSpeed);
        if (clientY < rect.top + edge) vy = -Math.ceil(((rect.top + edge - clientY) / edge) * maxSpeed);
        else if (clientY > rect.bottom - edge) vy = Math.ceil(((clientY - (rect.bottom - edge)) / edge) * maxSpeed);
        this._dragAutoScrollVel = { x: vx, y: vy };
        if ((vx || vy) && this._dragAutoScrollRaf === undefined && typeof requestAnimationFrame === 'function') {
            const step = () => {
                if (!this.drag || (!this._dragAutoScrollVel.x && !this._dragAutoScrollVel.y)) {
                    this._dragAutoScrollRaf = undefined;
                    return;
                }
                this.containerEL.scrollLeft += this._dragAutoScrollVel.x;
                this.containerEL.scrollTop += this._dragAutoScrollVel.y;
                this._dragAutoScrollRaf = requestAnimationFrame(step);
            };
            this._dragAutoScrollRaf = requestAnimationFrame(step);
        }
    }

    private renderDragPreview(targetNode: INode, dragType: DropType, candidate?: DragCandidate) {
        if (this._dragTargetNode && this._dragTargetNode !== targetNode) {
            this._dragTargetNode.containEl?.classList?.remove('mm-drop-child', 'mm-drop-top', 'mm-drop-down');
        }
        this._dragTargetNode = targetNode;
        targetNode.containEl?.classList?.remove('mm-drop-child', 'mm-drop-top', 'mm-drop-down');
        if (dragType.includes('child')) targetNode.containEl?.classList?.add('mm-drop-child');

        const svgHost = this.contentEL?.querySelector?.('svg');
        const doc = this.contentEL?.ownerDocument;
        if (!svgHost || !doc || !this._dragNode) return;
        if (!this._dragPreviewSvg || this._dragPreviewSvg.parentNode !== svgHost) {
            this._dragPreviewSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
            this._dragPreviewSvg.classList.add('mm-drag-preview');
            svgHost.appendChild(this._dragPreviewSvg);
        }
        this._dragPreviewSvg.textContent = '';
        const ns = svgHost.namespaceURI;
        const cand = candidate || this.buildDragCandidate(targetNode, dragType);
        const geom = computeDragPreviewGeometry(cand, dragType);

        if (geom.curvePath) {
            const path = doc.createElementNS(ns, 'path');
            path.setAttribute('d', geom.curvePath);
            path.setAttribute('class', 'mm-drag-preview-branch');
            this._dragPreviewSvg.appendChild(path);
        }

        if (geom.mode === 'child' && geom.ghostBox) {
            const g = geom.ghostBox;
            const rect = doc.createElementNS(ns, 'rect');
            rect.setAttribute('x', String(g.x));
            rect.setAttribute('y', String(g.y));
            rect.setAttribute('width', String(g.width));
            rect.setAttribute('height', String(g.height));
            rect.setAttribute('rx', '7');
            rect.setAttribute('ry', '7');
            rect.setAttribute('class', 'mm-drag-ghost-box');
            this._dragPreviewSvg.appendChild(rect);

            const label = doc.createElementNS(ns, 'text');
            label.setAttribute('x', String(g.x + g.width / 2));
            label.setAttribute('y', String(g.y + g.height / 2 + 4));
            label.setAttribute('text-anchor', 'middle');
            label.setAttribute('class', 'mm-drag-ghost-label');
            const count = this._dragNodes.length;
            const rawText = count > 1
                ? `${count}`
                : String(this._dragNode.data?.text || '').split('\n', 1)[0].trim();
            label.textContent = rawText ? (rawText.length > 8 ? rawText.slice(0, 8) + '…' : rawText) : '…';
            this._dragPreviewSvg.appendChild(label);
        } else if (geom.mode === 'sibling' && geom.slotRect) {
            const s = geom.slotRect;
            const pill = doc.createElementNS(ns, 'rect');
            pill.setAttribute('x', String(s.x));
            pill.setAttribute('y', String(s.y));
            pill.setAttribute('width', String(s.width));
            pill.setAttribute('height', String(s.height));
            pill.setAttribute('rx', '3');
            pill.setAttribute('ry', '3');
            pill.setAttribute('class', 'mm-drag-slot-pill');
            this._dragPreviewSvg.appendChild(pill);

            if (geom.anchorDot) {
                const dot = doc.createElementNS(ns, 'circle');
                dot.setAttribute('cx', String(geom.anchorDot.x));
                dot.setAttribute('cy', String(geom.anchorDot.y));
                dot.setAttribute('r', '4.5');
                dot.setAttribute('class', 'mm-drag-slot-dot');
                this._dragPreviewSvg.appendChild(dot);
            }
        }
    }

    appDragend(evt: MouseEvent) {
        const pending = this._pendingNodeClick;
        this._pendingNodeClick = undefined;
        this.drag = false;
        this.clearDragVisuals();
        this._dragNodes = [];
        this._menuDom.style.display = 'none';
        if (pending && Math.hypot((evt?.clientX || 0) - pending.x, (evt?.clientY || 0) - pending.y) < 10 && !this.formatBrushActive) {
            if (Date.now() - (this._lastNodeSelectEmitAt || 0) > 80) {
                this._lastNodeSelectEmitAt = Date.now();
                this.emit('nodeSelectClick', pending.node);
            }
        }
    }

    appDragover(evt: MouseEvent) {
        evt.preventDefault();
        evt.stopPropagation();
        var x = evt.clientX;
        var y = evt.clientY;
        if (this._indicateDom) this._indicateDom.style.display = 'none';

        if (this.drag) {
            this.dx = x - this.startX;
            this.dy = y - this.startY;
            this.updateDragAutoScroll(x, y);
        }

        if (this.drag && this._dragNodes.length) {
            const resolved = this.resolveCanvasDrop(evt);
            if (resolved) {
                this._dragType = resolved.type;
                this.renderDragPreview(resolved.node, resolved.type, resolved.candidate);
                return;
            }
        }
        if (this._dragTargetNode) {
            this._dragTargetNode.containEl?.classList?.remove('mm-drop-child', 'mm-drop-top', 'mm-drop-down');
            this._dragTargetNode = undefined;
        }
        this._dragType = '';
        this._dragPreviewSvg?.remove();
        this._dragPreviewSvg = undefined;
    }

    _getDragType(node: INode, x: number, y: number) {
        if (!node) return;
        const rect = node.contentEl?.getBoundingClientRect?.();
        if (!rect) return 'child';
        return classifyDirectNodeDrop(
            {
                box: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
                direct: node.direct || 'right',
                isRoot: !node.parent || !!node.data?.isRoot
            },
            { x, y },
            this.effectiveLayoutDirect()
        );
    }

    appDrop(evt: any) {
        if (this.drag && this._dragNodes.length) {
            let resolved = this.resolveCanvasDrop(evt);
            if (!resolved && this._dragTargetNode && this._dragType) {
                resolved = { node: this._dragTargetNode, type: this._dragType as DropType };
            }
            if (resolved) {
                evt.preventDefault();
                const { node: dropNode, type } = resolved;
                if (!this._dragNodes.some(root => containsNode(root, dropNode))) {
                    if (evt.ctrlKey || evt.metaKey) {
                        this.pasteNode(this.copyForest(this._dragNodes), dropNode);
                    } else {
                        this.execute('moveNodes', { nodes: this._dragNodes, dropNode, type });
                    }
                }
            }
        }
        this.drag = false;
        this.clearDragVisuals();
        this._dragNodes = [];
        this._suppressClickUntil = Date.now() + 150;

        var files = evt.dataTransfer?.files || [];
            if(files.length){
                  var f = files[0];
                  if(f.name.toLowerCase().endsWith('.xmind')){
                   try{
                       var me = this;
                       var reader = new FileReader();
                       reader.onload=()=>{
                            jsZip.loadAsync(reader.result).then((e)=>{
                               var files = e.files;
                               for (var k in files) {
                                  if (k == "content.json") {
                                   files[k].async("text").then((res) => {
                                     var mindData = JSON.parse(res);
                                       var data:any = importXmind(mindData[0]);



                                       me.clearNode();
                                       me.data = data.basicData;
                                       me.init();
                                       setTimeout(()=>{
                                           me.center();
                                           me.mindMapChange();
                                       },100);
                                   });
                                 }
                               }
                            })
                       }
                       reader.readAsArrayBuffer(f);
                   }catch(err){
                      new Notice('Parse xmind error')
                   }
                  }


       }

        this._indicateDom.style.display = 'none'
        this._menuDom.style.display = 'none';
    }

    appMouseOverFn(evt: MouseEvent) {
        const targetEl = evt.target as HTMLElement;

        if (targetEl.tagName !== "A") return;

        if (targetEl.hasClass("internal-link")) {
            this.view.app.workspace.trigger("hover-link", {
                event: evt,
                source: frontMatterKey,
                hoverParent: this.view,
                targetEl,
                linktext: targetEl.getAttr("href"),
                sourcePath: this.view.file.path,
            });
        }
    }

    endEditorDrag(apply = false) {
        const drag = this._editorDrag;
        if (!drag) return;
        if (drag.frame != null) drag.editor.ownerDocument.defaultView.cancelAnimationFrame(drag.frame);
        if (apply) drag.apply?.();
        this._editorDrag = null;
    }

    // Keep native editing inside the box; project outside drags onto the nearest text row.
    extendEditorDrag(evt: MouseEvent) {
        const drag = this._editorDrag;
        const node = this.editNode || this.selectNode;
        if (!drag || !node?.data.isEdit || node.contentEl !== drag.editor || !(evt.buttons & 1)) {
            this.endEditorDrag();
            return;
        }
        const editor = drag.editor, doc = editor.ownerDocument;
        if (drag.frame != null) doc.defaultView.cancelAnimationFrame(drag.frame);
        drag.apply = null;
        const selection = doc.getSelection();
        if (!selection || !editor.contains(selection.anchorNode)) return;
        // mousedown's default action establishes the native anchor before the first move.
        if (!drag.anchorNode) {
            drag.anchorNode = selection.anchorNode;
            drag.anchorOffset = selection.anchorOffset;
        }
        if (!editor.contains(drag.anchorNode)) { this.endEditorDrag(); return; }
        const bounds = editor.getBoundingClientRect();
        if (evt.clientX >= bounds.left && evt.clientX <= bounds.right &&
            evt.clientY >= bounds.top && evt.clientY <= bounds.bottom) return;
        const walker = doc.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        const range = doc.createRange();
        let text: Node, row: DOMRect = null, distance = Infinity;
        while ((text = walker.nextNode())) {
            range.selectNodeContents(text);
            for (const rect of Array.from(range.getClientRects())) {
                if (!rect.height || !rect.width) continue;
                const dy = Math.max(rect.top - evt.clientY, evt.clientY - rect.bottom, 0);
                const dx = Math.max(rect.left - evt.clientX, evt.clientX - rect.right, 0);
                const score = dy * 100000 + dx;
                if (score < distance) { distance = score; row = rect; }
            }
        }
        if (!row) return;
        const x = Math.max(row.left + 0.1, Math.min(row.right - 0.1, evt.clientX));
        const y = (row.top + row.bottom) / 2;
        const caretDoc = doc as Document & {
            caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number };
            caretRangeFromPoint?: (x: number, y: number) => Range;
        };
        const position = caretDoc.caretPositionFromPoint?.(x, y);
        const caret = position ? null : caretDoc.caretRangeFromPoint?.(x, y);
        const focusNode = position?.offsetNode || caret?.startContainer;
        const focusOffset = position ? position.offset : caret?.startOffset;
        if (!focusNode || !editor.contains(focusNode)) return;
        evt.preventDefault();
        drag.apply = () => {
            if (this._editorDrag === drag && node.data.isEdit && editor.isConnected && editor.contains(drag.anchorNode) && editor.contains(focusNode))
                selection.setBaseAndExtent(drag.anchorNode, drag.anchorOffset, focusNode, focusOffset);
        };
        drag.apply();
        // Apply after Chromium finishes its native mousemove selection update.
        drag.frame = doc.defaultView.requestAnimationFrame(drag.apply);
    }

    private _nodeResize?: {node: INode; x: number; width: number; value: number; scale: number; direction: number; left: number};
    private _imageLightbox?: ImageLightbox;

    openImageLightbox(targetImg: HTMLImageElement | LightboxImageItem) {
        if (!targetImg) return;
        const doc = this.contentEL?.ownerDocument || document;
        if (!this._imageLightbox) this._imageLightbox = new ImageLightbox(doc);
        const imgs = Array.from(this.contentEL?.querySelectorAll?.('.mm-img-wrap > img, .mm-edit-img-item > img') || [])
            .filter((img: any) => !img.closest?.('.markdown-embed') && img.src) as HTMLImageElement[];
        const items: LightboxImageItem[] = [];
        let startIndex = -1;
        imgs.forEach((img) => {
            if (img === targetImg) startIndex = items.length;
            items.push({ src: img.src, alt: img.alt || '' });
        });
        if (startIndex < 0) {
            const targetSrc = (targetImg as any).src || '';
            if (!targetSrc) return;
            const bySrc = items.findIndex(item => item.src === targetSrc);
            if (bySrc >= 0) {
                startIndex = bySrc;
            } else {
                startIndex = items.length;
                items.push({ src: targetSrc, alt: (targetImg as any).alt || '' });
            }
        }
        this._imageLightbox.open(items, startIndex);
    }
    private _imageResize?: {node: INode; img: HTMLImageElement; wrap: HTMLElement; badge: HTMLElement | null; index: number; startX: number; startWidth: number; value: number; scale: number; origStyleWidth: string; origMaxWidth: string};
    private endImageResize(commit = false) {
        const drag = this._imageResize;
        if (!drag) return;
        this._imageResize = undefined;
        drag.wrap.classList.remove('is-resizing');
        if (drag.badge) drag.badge.textContent = '';
        this._suppressClickUntil = Date.now() + 200;
        if (commit && drag.value !== drag.startWidth) {
            const source = this.grafts?.original(drag.node) || drag.node;
            const nextText = setMarkdownImageWidth(source.data.text, drag.index, drag.value);
            if (nextText !== source.data.text) {
                this.execute('changeNodeText', { node: source, oldText: source.data.text, text: nextText });
            }
        } else if (!commit) {
            drag.img.style.width = drag.origStyleWidth;
            drag.img.style.maxWidth = drag.origMaxWidth;
            drag.node.boundingRect = null;
            drag.node.refreshBox();
            drag.node.clearCacheData();
        }
        this.focusAfterHistory();
    }
    private endNodeResize(commit = false) {
        const drag = this._nodeResize;
        if (!drag) return;
        this._nodeResize = undefined;
        drag.node.containEl.style.left = drag.left + 'px';
        applyNodeStyle(drag.node, this.setting.nodeStylePresets || [], this.setting.defaultNodeStyle);
        this._suppressClickUntil = Date.now() + 200;
        if (commit && drag.value !== drag.width) {
            const original = this.grafts?.original(drag.node) || drag.node;
            this.exec.history.execute(new ChangeNodeStyle(this, [original], {width: drag.value}));
        }
        this.focusAfterHistory();
    }
    appMouseMove(evt: MouseEvent) {
        if (this._imageResize) {
            const drag = this._imageResize;
            const next = clampImageWidth(drag.startWidth + (evt.clientX - drag.startX) / drag.scale);
            drag.value = next;
            drag.img.style.width = `${next}px`;
            drag.img.style.height = 'auto';
            drag.img.style.maxWidth = 'none';
            if (drag.badge) drag.badge.textContent = `${next} px`;
            drag.node.boundingRect = null;
            drag.node.refreshBox();
            drag.node.clearCacheData();
            evt.preventDefault(); return;
        }
        if (this._nodeResize) {
            const drag = this._nodeResize;
            drag.value = Math.max(80, Math.min(4000, Math.round(drag.width + drag.direction * (evt.clientX - drag.x) / drag.scale)));
            drag.node.contentEl.style.width = drag.value + 'px';
            drag.node.contentEl.style.maxWidth = drag.value + 'px';
            if (drag.direction === -1) drag.node.containEl.style.left = (drag.left + drag.width - drag.value) + 'px';
            drag.node.boundingRect = null; drag.node.refreshBox(); drag.node.clearCacheData();
            evt.preventDefault(); return;
        }
        if (this._editorMouseDown) { this.extendEditorDrag(evt); return; }
        if (this._spacePanning) {
            this.containerEL.scrollLeft = this._left - (evt.clientX - this.startX);
            this.containerEL.scrollTop = this._top - (evt.clientY - this.startY);
            return;
        }
        if (this._panning) {
            if (!this._panMoved && Math.abs(evt.clientX - this.startX) + Math.abs(evt.clientY - this.startY) < 4) return;
            this._panMoved = true;
            this.containerEL.scrollLeft = this._left - (evt.clientX - this.startX);
            this.containerEL.scrollTop = this._top - (evt.clientY - this.startY);
            return;
        }
        if (this._selectionStart) {
            if (Math.abs(evt.clientX - this._selectionStart.x) + Math.abs(evt.clientY - this._selectionStart.y) < 4 && !this._selectionMoved) return;
            this._selectionMoved = true;
            const bounds = this.containerEL.getBoundingClientRect();
            const rect = selectionRect(this._selectionStart.x, this._selectionStart.y,
                Math.max(bounds.left, Math.min(bounds.right, evt.clientX)),
                Math.max(bounds.top, Math.min(bounds.bottom, evt.clientY)));
            if (!this._selectionOverlay) {
                this._selectionOverlay = document.createElement('div');
                this._selectionOverlay.className = 'mm-selection-rectangle';
                document.body.appendChild(this._selectionOverlay);
            }
            Object.assign(this._selectionOverlay.style, { display: 'block', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.right - rect.left}px`, height: `${rect.bottom - rect.top}px` });
            const selected: INode[] = [];
            this.traverseAll((node: INode) => {
                const box = node.containEl.getBoundingClientRect();
                if (node.isShow() && intersectsRect(bounds, box) && intersectsRect(rect, box)) selected.push(node);
            });
            this.setSelectedNodes([...this._selectionBase, ...selected], undefined, false);
        }
    }

    appMouseDown(evt: MouseEvent) {
        const imgHandle = (evt.target as HTMLElement)?.closest?.('.mm-img-resize-handle') as HTMLElement;
        if (imgHandle && evt.button === 0 && !this.isComposing) {
            const element = imgHandle.closest('.mm-node');
            const wrap = imgHandle.closest('.mm-img-wrap') as HTMLElement;
            const img = wrap?.querySelector('img') as HTMLImageElement | null;
            const node = element ? this.getNodeById(element.getAttribute('data-id')) : null;
            if (!node || !img || node.data.isEdit) return;
            evt.preventDefault(); evt.stopPropagation();
            this._editorClickPending = false; this._editorMouseDown = false; this.endEditorDrag();
            this.finishEditingForHistory(); this.setSelectedNodes([node], node);
            const scale = (this.mindScale || 100) / 100 || 1;
            const rectW = img.getBoundingClientRect?.().width;
            const startWidth = Math.round((rectW ? rectW / scale : 0) || img.offsetWidth || img.naturalWidth || 200);
            const badge = wrap.querySelector('.mm-img-size-badge') as HTMLElement | null;
            wrap.classList.add('is-resizing');
            if (badge) badge.textContent = `${startWidth} px`;
            this._imageResize = {
                node,
                img,
                wrap,
                badge,
                index: Number(imgHandle.dataset.mmImgIndex) || 0,
                startX: evt.clientX,
                startWidth,
                value: startWidth,
                scale,
                origStyleWidth: img.style.width,
                origMaxWidth: img.style.maxWidth
            };
            return;
        }
        const handle = (evt.target as HTMLElement)?.closest?.('.mm-node-resize') as HTMLElement;
        if (handle && evt.button === 0 && !this.isComposing) {
            const element = handle.closest('.mm-node');
            const node = this.getNodeById(element.getAttribute('data-id'));
            if (!node || node.data.isEdit) return;
            evt.preventDefault(); evt.stopPropagation();
            this._editorClickPending = false; this._editorMouseDown = false; this.endEditorDrag();
            this.finishEditingForHistory(); this.setSelectedNodes([node], node);
            const width = node.contentEl.offsetWidth;
            this._nodeResize = {node, x: evt.clientX, width, value: width,
                scale: (this.mindScale || 100) / 100, direction: handle.dataset.edge === 'left' ? -1 : 1, left: parseFloat(node.containEl.style.left) || 0};
            return;
        }
        this._editorClickPending = false;
        this._editorMouseDown = evt.button === 0 && this.isNodeEditorTarget(evt.target);
        this.endEditorDrag();
        if (this._editorMouseDown) {
            const editor = (this.editNode || this.selectNode).contentEl;
            if (editor.ownerDocument) this._editorDrag = { editor };
            return;
        }
        const target = evt.target as HTMLElement;
        this._pendingNodeClick = undefined;
        if (target.closest('.mm-node-menu, .mm-node-bar, .mm-node-note-btn, .mm-node-add-btn, .mm-node-icons, .mm-img-zoom-btn, .copy-code-button, .mm-inline-code-copy-btn, a, input, textarea, [contenteditable="true"]')) return;
        if (evt.button === 2) {
            const content = target.closest('.mm-node-content');
            const selection = content?.ownerDocument?.defaultView?.getSelection();
            const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
            if (content && range && content.contains(range.startContainer) && content.contains(range.endContainer)) return;
            evt.preventDefault();
            this._panning = true;
            this._panMoved = false;
            this._suppressContextUntil = 0;
            this.startX = evt.clientX;
            this.startY = evt.clientY;
            this._left = this.containerEL.scrollLeft;
            this._top = this.containerEL.scrollTop;
            return;
        }
        if (evt.button !== 0) return;
        if (this._spacePanHeld) {
            evt.preventDefault();
            this._spacePanning = true;
            this._spacePanDragged = true;
            this.containerEL?.classList?.add('mm-space-panning');
            this.startX = evt.clientX;
            this.startY = evt.clientY;
            this._left = this.containerEL.scrollLeft;
            this._top = this.containerEL.scrollTop;
            return;
        }
        const element = target.closest('.mm-node');
        if (element) {
            const node = this.getNodeById(element.getAttribute('data-id'));
            if (node && !this.formatBrushActive && !this.relations?.pending && !this.grafts?.pending) {
                this._pendingNodeClick = { node, x: evt.clientX, y: evt.clientY };
            }
            if (!evt.ctrlKey && !evt.metaKey && !evt.shiftKey && !this.getSelectedNodes().includes(node)) this.setSelectedNodes([node], node);
            return;
        }
        evt.preventDefault();
        this._selectionBase = evt.ctrlKey || evt.metaKey || evt.shiftKey ? this.getSelectedNodes() : [];
        this.clearSelectNode();
        this._selectionStart = { x: evt.clientX, y: evt.clientY };
        this._selectionMoved = false;
        this._menuDom.style.display = 'none';
    }

    appMouseUp(evt: MouseEvent | FocusEvent) {
        if (this._imageResize && (evt.type === 'blur' || (evt as MouseEvent).button === 0)) { this.endImageResize(evt.type !== 'blur'); return; }
        if (this._nodeResize && (evt.type === 'blur' || (evt as MouseEvent).button === 0)) { this.endNodeResize(evt.type !== 'blur'); return; }
        if (evt.type === 'blur' || (evt as MouseEvent).button === 0) this.endEditorDrag(evt.type !== 'blur');
        if (evt.type === 'blur') {
            this._editorMouseDown = false;
            this._editorClickPending = false;
            this._pendingNodeClick = undefined;
            this.clearSpacePan();
        } else if ((evt as MouseEvent).button === 0 && this._spacePanning) {
            this._spacePanning = false;
            this._pendingNodeClick = undefined;
            this.containerEL?.classList?.remove('mm-space-panning');
            this._suppressClickUntil = Date.now() + 150;
            return;
        } else if ((evt as MouseEvent).button === 0 && this._editorMouseDown) {
            this._editorMouseDown = false;
            this._editorClickPending = true;
        } else if ((evt as MouseEvent).button === 0 && this._pendingNodeClick) {
            const pending = this._pendingNodeClick;
            this._pendingNodeClick = undefined;
            const me = evt as MouseEvent;
            const moved = Math.hypot((me.clientX || 0) - pending.x, (me.clientY || 0) - pending.y);
            if (!this.drag && moved < 8 && !this.formatBrushActive && !this.relations?.pending && !this.grafts?.pending) {
                if (Date.now() - (this._lastNodeSelectEmitAt || 0) > 80) {
                    this._lastNodeSelectEmitAt = Date.now();
                    this.emit('nodeSelectClick', pending.node);
                }
            }
        }
        if (this._selectionStart && (evt.type === 'blur' || (evt as MouseEvent).button === 0)) {
            if (this._selectionMoved) this._suppressClickUntil = Date.now() + 150;
            this._selectionStart = null;
            if (this._selectionOverlay) this._selectionOverlay.style.display = 'none';
            if (this.selectNode) this.selectNode.select(true);
        }
        if (this._panning && (evt.type === 'blur' || (evt as MouseEvent).button === 2)) {
            if (this._panMoved) this._suppressContextUntil = Date.now() + 500;
            this._panning = false;
        }
    }

    appContextMenu(evt: MouseEvent) {
        if (this._panMoved || Date.now() < this._suppressContextUntil) {
            evt.preventDefault();
            evt.stopImmediatePropagation();
            return;
        }
        // On macOS, trackpad two-finger click fires contextmenu before mouseup.
        // Only right-button dragging (_panMoved) should suppress the context menu.
        if (this._panning) this._panning = false;
        const target = evt.target as Element;
        const onNode = !!(target?.closest?.('.mm-node') && !target.closest?.('.mm-node-bar, .mm-node-note-btn, .mm-node-resize, .mm-img-resize-handle, .mm-img-zoom-btn'));
        if (!this.isNodeEditorTarget(evt.target) && !onNode) { this.textFormatMenu?.close(); return; }
        if (!this.textFormatMenu) this.textFormatMenu = new TextFormatMenu(this);
        if (this.textFormatMenu.show(evt)) {
            evt.preventDefault();
            evt.stopImmediatePropagation();
        }
    }

    appDblclickFn(evt: MouseEvent) {
        if (this.isNodeEditorTarget(evt.target)) return;
        if (evt.target instanceof HTMLElement) {

            if (evt.target.closest('.mm-img-resize-handle')) {
                evt.preventDefault();
                evt.stopPropagation();
                const handle = evt.target.closest('.mm-img-resize-handle') as HTMLElement;
                const nodeEl = handle.closest('.mm-node');
                const node = nodeEl ? this.getNodeById(nodeEl.getAttribute('data-id')) : null;
                if (node && !node.data.isEdit) {
                    const source = this.grafts?.original(node) || node;
                    const idx = Number(handle.dataset.mmImgIndex) || 0;
                    const nextText = setMarkdownImageWidth(source.data.text, idx, undefined);
                    if (nextText !== source.data.text) {
                        this.execute('changeNodeText', { node: source, oldText: source.data.text, text: nextText });
                    }
                }
                return;
            }
            const clickedImg = evt.target.closest('.mm-img-wrap > img') as HTMLImageElement | null;
            if (clickedImg) {
                evt.preventDefault();
                evt.stopPropagation();
                this.openImageLightbox(clickedImg);
                return;
            }
            if (evt.target.hasClass('mm-node-bar') || evt.target.closest('.mm-node-note-btn')) {
                evt.preventDefault();
                evt.stopPropagation();
                return;
            }
            if (evt.target.closest('.mm-node') instanceof HTMLElement) {
                var id = evt.target.closest('.mm-node').getAttribute('data-id');
                const node = this.getNodeById(id);
                this.setSelectedNodes([node]);
                if (node) this.smoothCenterOnNode(node);
                if (!this.editNode || (this.editNode && this.editNode != this.selectNode)) {
                    this.selectNode?.edit();
                    this.editNode = this.selectNode;
                    this._menuDom.style.display='none';
                }
            }
        }
    }

    stopTouchInertia() {
        if (this._touchInertiaRaf !== undefined && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(this._touchInertiaRaf);
        }
        this._touchInertiaRaf = undefined;
    }

    private isTouchControlTarget(target: EventTarget | null): boolean {
        if (this.isNodeEditorTarget(target)) return true;
        const el = (typeof (target as any)?.closest === 'function' ? target : (target as any)?.parentElement) as Element | null;
        if (!el || typeof el.closest !== 'function') return false;
        return !!el.closest('input, textarea, select, [contenteditable="true"], .mm-node-note-popover, .mm-node-menu, .mm-context-menu');
    }

    panBy(dx: number, dy: number) {
        if (!dx && !dy) return;
        const vp = this.containerEL;
        if (!vp) return;
        const curOx = this.zoomOffset?.x || 0;
        const curOy = this.zoomOffset?.y || 0;
        const targetLeft = vp.scrollLeft - curOx - dx;
        const targetTop = vp.scrollTop - curOy - dy;
        const hasScrollX = (vp.scrollWidth || 0) > (vp.clientWidth || 0);
        const hasScrollY = (vp.scrollHeight || 0) > (vp.clientHeight || 0);
        const maxLeft = hasScrollX ? (vp.scrollWidth - vp.clientWidth) : Math.max(0, targetLeft);
        const maxTop = hasScrollY ? (vp.scrollHeight - vp.clientHeight) : Math.max(0, targetTop);
        const nextScrollLeft = Math.max(0, Math.min(maxLeft, targetLeft));
        const nextScrollTop = Math.max(0, Math.min(maxTop, targetTop));
        let nextOx = nextScrollLeft - targetLeft;
        let nextOy = nextScrollTop - targetTop;
        const boundX = Math.max(Math.abs(curOx), (vp.clientWidth || 360) * 0.6);
        const boundY = Math.max(Math.abs(curOy), (vp.clientHeight || 640) * 0.6);
        nextOx = Math.max(-boundX, Math.min(boundX, nextOx));
        nextOy = Math.max(-boundY, Math.min(boundY, nextOy));
        vp.scrollLeft = nextScrollLeft;
        vp.scrollTop = nextScrollTop;
        const hasOffset = Math.abs(nextOx) > 0.25 || Math.abs(nextOy) > 0.25;
        if (hasOffset || this.zoomOffset) {
            this.zoomOffset = hasOffset ? { x: nextOx, y: nextOy } : undefined;
            const s = (this.mindScale || 100) / 100;
            const tr = this.zoomOffset ? `translate(${this.zoomOffset.x}px, ${this.zoomOffset.y}px) ` : '';
            this.appEl.style.transform = `${tr}scale(${s})`;
        }
        this.emit('statusChange');
        this.viewHistory?.changed();
    }

    private startTouchInertia(vx: number, vy: number) {
        if (typeof requestAnimationFrame !== 'function') return;
        const maxV = 2.6;
        const speed = Math.hypot(vx, vy);
        if (speed <= 0.18) return;
        if (speed > maxV) {
            const ratio = maxV / speed;
            vx *= ratio;
            vy *= ratio;
        }
        let curVx = vx;
        let curVy = vy;
        let lastTime = Date.now();
        const step = () => {
            if (this.disposed) {
                this._touchInertiaRaf = undefined;
                return;
            }
            const now = Date.now();
            const dt = Math.min(32, Math.max(1, now - lastTime));
            lastTime = now;
            const decay = Math.pow(0.92, dt / 16);
            curVx *= decay;
            curVy *= decay;
            if (Math.hypot(curVx, curVy) < 0.04) {
                this._touchInertiaRaf = undefined;
                return;
            }
            this.panBy(curVx * dt, curVy * dt);
            this._touchInertiaRaf = requestAnimationFrame(step);
        };
        this._touchInertiaRaf = requestAnimationFrame(step);
    }

    appTouchStart(evt: TouchEvent) {
        this.stopTouchInertia();
        const touches = evt.touches;
        if (!touches || !touches.length) return;
        if (touches.length >= 2) {
            if (this.isNodeEditorTarget(evt.target)) return;
            evt.preventDefault();
            const t1 = touches[0];
            const t2 = touches[1];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            this._touchState = {
                mode: 'pinch',
                startX: midX,
                startY: midY,
                lastX: midX,
                lastY: midY,
                moved: true,
                startDist: Math.max(1, dist),
                startScale: this.mindScale || 100,
                vx: 0,
                vy: 0,
                lastTime: Date.now()
            };
            return;
        }
        if (this.isTouchControlTarget(evt.target)) return;
        const t = touches[0];
        this._touchState = {
            mode: 'pan',
            startX: t.clientX,
            startY: t.clientY,
            lastX: t.clientX,
            lastY: t.clientY,
            moved: false,
            startDist: 0,
            startScale: this.mindScale || 100,
            vx: 0,
            vy: 0,
            lastTime: Date.now()
        };
    }

    appTouchMove(evt: TouchEvent) {
        const touches = evt.touches;
        if (!touches || !touches.length) return;
        if (touches.length >= 2) {
            if (this.isNodeEditorTarget(evt.target)) return;
            evt.preventDefault();
            const t1 = touches[0];
            const t2 = touches[1];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            if (!this._touchState || this._touchState.mode !== 'pinch') {
                this._touchState = {
                    mode: 'pinch',
                    startX: midX,
                    startY: midY,
                    lastX: midX,
                    lastY: midY,
                    moved: true,
                    startDist: Math.max(1, dist),
                    startScale: this.mindScale || 100,
                    vx: 0,
                    vy: 0,
                    lastTime: Date.now()
                };
                return;
            }
            const dx = midX - this._touchState.lastX;
            const dy = midY - this._touchState.lastY;
            if (dx || dy) this.panBy(dx, dy);
            if (this._touchState.startDist > 8 && dist > 8) {
                const nextScale = this._touchState.startScale * (dist / this._touchState.startDist);
                this.scale(nextScale, { clientX: midX, clientY: midY });
            }
            this._touchState.lastX = midX;
            this._touchState.lastY = midY;
            this._touchState.moved = true;
            this._touchState.lastTime = Date.now();
            return;
        }
        const st = this._touchState;
        if (!st) return;
        const t = touches[0];
        if (st.mode === 'pinch') {
            evt.preventDefault();
            st.mode = 'pan';
            st.lastX = t.clientX;
            st.lastY = t.clientY;
            st.vx = 0;
            st.vy = 0;
            st.lastTime = Date.now();
            return;
        }
        if (!st.moved) {
            if (Math.hypot(t.clientX - st.startX, t.clientY - st.startY) < 6) return;
            st.moved = true;
            st.lastX = t.clientX;
            st.lastY = t.clientY;
            st.lastTime = Date.now();
            evt.preventDefault();
            return;
        }
        evt.preventDefault();
        const now = Date.now();
        const dx = t.clientX - st.lastX;
        const dy = t.clientY - st.lastY;
        const dt = Math.max(1, now - st.lastTime);
        st.vx = st.vx * 0.45 + (dx / dt) * 0.55;
        st.vy = st.vy * 0.45 + (dy / dt) * 0.55;
        st.lastX = t.clientX;
        st.lastY = t.clientY;
        st.lastTime = now;
        this.panBy(dx, dy);
    }

    appTouchEnd(evt: TouchEvent) {
        const st = this._touchState;
        if (!st) return;
        const touches = evt.touches;
        if (touches && touches.length >= 2) {
            const t1 = touches[0];
            const t2 = touches[1];
            st.mode = 'pinch';
            st.startDist = Math.max(1, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
            st.startScale = this.mindScale || 100;
            st.lastX = (t1.clientX + t2.clientX) / 2;
            st.lastY = (t1.clientY + t2.clientY) / 2;
            st.moved = true;
            st.vx = 0;
            st.vy = 0;
            return;
        }
        if (touches && touches.length === 1) {
            const t = touches[0];
            st.mode = 'pan';
            st.lastX = t.clientX;
            st.lastY = t.clientY;
            st.vx = 0;
            st.vy = 0;
            st.lastTime = Date.now();
            return;
        }
        this._touchState = undefined;
        if (st.moved) {
            this._suppressClickUntil = Date.now() + 260;
            if (st.mode === 'pan' && evt.type !== 'touchcancel' && (Date.now() - st.lastTime) < 90) {
                this.startTouchInertia(st.vx, st.vy);
            }
        }
    }

    appWheel(evt: WheelEvent) {
        this.stopTouchInertia();
        if (evt.defaultPrevented) return;
        const unit = evt.deltaMode === 2 ? (this.containerEL.clientHeight || 600) :
            evt.deltaMode === 1 ? 16 : 1;

        if (evt.ctrlKey || evt.metaKey) {
            const delta = evt.deltaY * unit;
            if (!delta) return;
            evt.preventDefault();
            // macOS trackpad pinch sends continuous small deltaY pixels with ctrlKey=true;
            // discrete mouse wheels send larger notches.
            const isTrackpadPinch = evt.ctrlKey && !evt.metaKey && evt.deltaMode === 0 && Math.abs(delta) < 60;
            const factor = isTrackpadPinch
                ? Math.exp(-delta * 0.012)
                : Math.exp(-Math.max(-180, Math.min(180, delta)) * 0.0018);
            this.scale(this.mindScale * factor, { clientX: evt.clientX, clientY: evt.clientY });
            return;
        }

        // Two-finger smooth pan (no modifier): absorb any residual zoomOffset cleanly,
        // otherwise let native hardware-accelerated trackpad momentum scroll run.
        if (this.zoomOffset && (Math.abs(this.zoomOffset.x) > 0.25 || Math.abs(this.zoomOffset.y) > 0.25)) {
            const dx = (evt.deltaX || 0) * unit;
            const dy = (evt.deltaY || 0) * unit;
            if (!dx && !dy) return;
            const vp = this.containerEL;
            const curX = this.zoomOffset.x;
            const curY = this.zoomOffset.y;
            let nextX = curX;
            let nextY = curY;
            let scrollDx = dx;
            let scrollDy = dy;
            if (curX > 0 && dx > 0) {
                const take = Math.min(curX, dx);
                nextX -= take;
                scrollDx -= take;
            } else if (curX < 0 && dx < 0) {
                const take = Math.min(-curX, -dx);
                nextX += take;
                scrollDx += take;
            }
            if (curY > 0 && dy > 0) {
                const take = Math.min(curY, dy);
                nextY -= take;
                scrollDy -= take;
            } else if (curY < 0 && dy < 0) {
                const take = Math.min(-curY, -dy);
                nextY += take;
                scrollDy += take;
            }
            if (nextX !== curX || nextY !== curY) {
                evt.preventDefault();
                this.zoomOffset = (Math.abs(nextX) > 0.25 || Math.abs(nextY) > 0.25) ? { x: nextX, y: nextY } : undefined;
                const s = (this.mindScale || 100) / 100;
                const tr = this.zoomOffset ? `translate(${this.zoomOffset.x}px, ${this.zoomOffset.y}px) ` : '';
                this.appEl.style.transform = `${tr}scale(${s})`;
                if (scrollDx) vp.scrollLeft = Math.max(0, vp.scrollLeft + scrollDx);
                if (scrollDy) vp.scrollTop = Math.max(0, vp.scrollTop + scrollDy);
                this.emit('statusChange');
            }
        }
    }

    clearNode() {
        this.clearSelectNode();
        this._dragNodes = [];
        this._selectionStart = null;
        if (this._selectionOverlay) this._selectionOverlay.style.display = 'none';
        //delete node
        this.traverseBF((n: INode) => {
            this.contentEL.removeChild(n.containEl);
        });

        //delete line
        if (this.mmLayout) {
            this.mmLayout.svgDom?.clear();
        }

    }

    clear() {
        this.viewHistory?.destroy();
        this.disposed = true;
        this.highlights?.destroy();
        clearTimeout(this.renderRefreshTimer);
        this.renderRefreshTimer = undefined;
        this.grafts?.clear();
        this.textFormatMenu?.close();
        this.internalLinkPicker?.close();
        this.internalLinkPicker = undefined;
        this.notePopover?.close(false);
        this.searchBar?.destroy();
        this.searchBar = undefined;
        this.shortcutsModal?.destroy();
        this.shortcutsModal = undefined;
        this.iconPanel?.destroy();
        this.iconPanel = undefined;
        this.minimap?.destroy();
        this.minimap = undefined;
        this.statusCapsule?.destroy();
        this.statusCapsule = undefined;
        this.clearDragVisuals();
        this.clearSpacePan();
        this.focusedBranch = null;
        this.boundaries?.clear();
        this.relations?.clear();
        this.summaries?.clear();
        this.clearNode();
        this.removeEvent();
        this.draw?.clear();
    }
    //get node list rect point
    getBoundingRect(list: INode[]) {
        var box = {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            right: 0,
            bottom: 0
        };
        list.forEach((item, i) => {
            var b = item.getBox();
           // console.log(b.x,b.y);
            if (i == 0) {
                box.x = b.x;
                box.y = b.y;
                box.right = b.x + b.width;
                box.bottom = b.y + b.height;
            } else {
                if (b.x < box.x) {
                    box.x = b.x
                }
                if (b.y < box.y) {
                    box.y = b.y
                }
                if (b.x + b.width > box.right) {
                    box.right = b.x + b.width;
                }
                if (b.y + b.height > box.bottom) {
                    box.bottom = b.y + b.height;
                }
            }
        });

        box.width = box.right - box.x;
        box.height = box.bottom - box.y;

        return box;
    }

    moveNode(dragNode: INode, dropNode: INode, type:string, setInHistory: boolean = true) {

        if (dragNode == dropNode || dragNode.data.isRoot) {
            return
        }

        var flag = false;
        var p = dropNode.parent;
        while (p) {
            if (p == dragNode) {
                flag = true;
                break;
            }
            p = p.parent;
        }
        if (flag) {  //parent  can not change to child
            return;
        }

        dropNode.clearCacheData();
        dragNode.clearCacheData();

        if (type == 'right' || type == 'left'){
            if (!dropNode.isExpand) {
                dropNode.expand();
            }
        }

        if (type == 'top' || type == 'left' ||type == 'down' || type == 'right') {
            this.execute('moveNode', { type: 'siblings', node: dragNode, oldParent: dragNode.parent, dropNode, direct: type, inHistory: setInHistory})
        }
        else if (type.indexOf('child') > -1) {
            var typeArr = type.split('-');
            if (typeArr[1]) {
                this.execute('moveNode', { type: 'child', node: dragNode, oldParent: dragNode.parent, parent: dropNode, direct: typeArr[1] })
            }
            else {
                this.execute('moveNode', { type: 'child', node: dragNode, oldParent: dragNode.parent, parent: dropNode });
            }
        }

       // this.execute('moveNode', { type: 'child', node: dragNode, oldParent: dragNode.parent, parent: dropNode })
    }


    // Move all the current node's siblings as this node's children
    moveAllSiblingsAsChildren(node: INode) {
        node = this.grafts?.original(node) || node;
        var sibs = node.getSiblings();
        sibs.forEach((sib) => {
            this._moveAsChild(sib, node);
        })

        return;
    }


    // Move the current node's next siblings as this node's children
    moveNextSiblingsAsChildren(node: INode) {
        node = this.grafts?.original(node) || node;
        var sibs = node.getAllNextSiblings();
        sibs.forEach((sib) => {
            this._moveAsChild(sib, node);
        })

        return;
    }


    // Join the current node with the following node
    joinWithFollowingNode(node: INode, in_asCitation: Boolean) {
        node = this.grafts?.original(node) || node;
        let joinedNode = node.getNextSibling();

        // Set node's text, except for the starting emoticon and finishing link (if any)
        const emoticonRegex = /^[\u263a-\u27bf\u{1f300}-\u{1f9ff}]/u;
        // Regex to match links with the link pattern [🔗](...)
        // [🔗] is constant and (...) is any content inside parentheses.
        const linkRegex = /\[🔗\]\(.*\.pdf\)/g;
        const pageRegex = / \(p\. \d+\)$/;
        // Remove the emoticon and links from the text
        let node_text = (node.data.text)
            .replace(linkRegex, "")        // Remove all links of the form [🔗](...)
            .trimEnd()                     // Trim ending whitespace
            .replace(pageRegex, "")        // Remove last page of the form (p. ...)
        let joinedText = joinedNode.data.text
            .replace(emoticonRegex, "")    // Remove starting emoticon
            .trimStart();                  // Trim leading whitespace

        let l_middle_text = " "
        if (in_asCitation)
        { l_middle_text += "(…)"
        }
        l_middle_text += "<br>"
        node.setText(node_text + l_middle_text + joinedText);

        // let joinedText = joinedNode.data.text.replace(emoticonRegex, "").trimStart();
        // node.setText(node.data.text + " (…) " + joinedText);
        // node.setText(node.data.text + " (…) " + joinedNode.data.text);


        if(!joinedNode.isLeaf())
        {// The joined node has children: copy them to the current node
            joinedNode.children.forEach((n) => {
                //this._moveAsChild(n, node);
                let copiedNode = this.copyNode(n);
                this.selectNode.unSelect();
                node.select();
                this.pasteNode(copiedNode);
            });
        }

        // Delete joined node
        this.removeNode(joinedNode);
        this.grafts?.reconcile();

        this.clearSelectNode();
        this.refresh();
        this.scale(this.mindScale);
        node.select();
    }

    //execute cmd , store history
    execute(name: string, data?: any) {
        if (this.grafts && data) {
            if (name === 'removeNodes' && this.grafts.removeNodes(data.nodes)) return;
            data = { ...data };
            if ((name === 'addChildNode' || name === 'addSiblingNode') && data.parent?.virtualSource) data.virtualParent = data.parent;
            if (name === 'pasteNode' && data.node?.virtualSource) data.virtualParent = data.node;
            for (const key of ['node', 'parent', 'dropNode', 'oldParent', 'newParent']) {
                if (key === 'node' && (name === 'collapseNode' || name === 'expandNode')) continue;
                if (data[key]) data[key] = this.grafts.original(data[key]);
            }
            if (data.nodes) data.nodes = Array.from(new Set(data.nodes.map((node: INode) => this.grafts.original(node))));
        }
        const result = this.exec.execute(name, data);
        this.emit('toolbarChange');
        return result;
    }
    applyStylePreset(name?: string) {
        if (this.isComposing || (name && !findPreset(this.setting.nodeStylePresets || [], name))) return;
        this.finishEditingForHistory();
        const nodes = Array.from(new Set(this.getSelectedNodes().map(node => this.grafts?.original(node) || node)));
        if (!nodes.length) return;
        this.exec.history.execute(new StyleNodes(this, nodes, name));
        this.emit('toolbarChange');
    }
    applyLocalNodeStyle(patch?: any) {
        if (this.isComposing) return;
        this.finishEditingForHistory();
        const nodes = Array.from(new Set(this.getSelectedNodes().map(node => this.grafts?.original(node) || node)));
        if (nodes.length) this.exec.history.execute(new ChangeNodeStyle(this, nodes, patch));
        this.emit('toolbarChange');
    }
    copyNodeStyle(node?: INode) {
        if (this.isComposing || !node || this.getNodeById(node.getId()) !== node) return false;
        const source = this.grafts?.original(node) || node;
        styleClipboard.node = {preset: source.data.stylePreset, local: normalizeNodeStyle(source.data.nodeStyle)};
        this.emit('toolbarChange');
        return true;
    }
    pasteNodeStyle(targets: INode[]) {
        const style = styleClipboard.node;
        if (this.isComposing || !style) return;
        const nodes = [...new Set(targets.filter(node => this.getNodeById(node.getId()) === node)
            .map(node => this.grafts?.original(node) || node))];
        if (!nodes.length) return;
        this.finishEditingForHistory();
        this.exec.history.execute(new StyleNodes(this, nodes, style.preset, style.local));
        this.emit('toolbarChange');
    }
    effectiveLayoutDirect(): LayoutDirection {
        return normalizeLayoutDirection(this.pageLayoutDirect || this.setting?.layoutDirect);
    }
    setLayoutDirect(direct?: LayoutDirection) {
        if (this.isComposing || this.layoutPreserved) return;
        const next = direct ? normalizeLayoutDirection(direct) : undefined;
        if (this.pageLayoutDirect === next) return;
        this.finishEditingForHistory();
        this.exec.history.execute(new SetLayoutDirect(this, this.pageLayoutDirect, next));
        this.emit('toolbarChange');
    }
    private isMainRootNode(node: INode): boolean {
        return node === this.root || (!!node.data?.isRoot && !node.data?.summaryRoot);
    }
    private getExpandableChildren(node: INode): INode[] {
        const result: INode[] = [];
        const seen = new Set<INode>();
        const push = (child?: INode) => {
            if (!child || seen.has(child)) return;
            seen.add(child);
            result.push(child);
        };
        if (node?.children?.length) node.children.forEach(push);
        if (this.grafts?.roots?.length) {
            this.grafts.roots.forEach(root => {
                if (root.target === node) push(root.node);
            });
        }
        return result;
    }
    private hasExpandableChildren(node: INode): boolean {
        return node.children.length > 0 || !!this.grafts?.roots?.some(root => root.target === node);
    }
    getNodeExpansionMetrics(node: INode): {
        hasChildren: boolean;
        maxDepth: number;
        maxVisibleDepth: number;
        maxExpandableSteps: number;
        maxCollapsibleSteps: number;
    } {
        if (!node) {
            return { hasChildren: false, maxDepth: 0, maxVisibleDepth: 0, maxExpandableSteps: 0, maxCollapsibleSteps: 0 };
        }
        const subtreeHeight = (cur: INode, visited: Set<INode>): number => {
            if (!cur || visited.has(cur)) return 0;
            visited.add(cur);
            const children = this.getExpandableChildren(cur);
            if (!children.length) return 0;
            let best = 0;
            for (let i = 0; i < children.length; i++) {
                const h = 1 + subtreeHeight(children[i], visited);
                if (h > best) best = h;
            }
            return best;
        };
        const maxDepth = subtreeHeight(node, new Set());
        let maxVisibleDepth = 0;
        let maxExpandableSteps = 0;
        const visitedVisible = new Set<INode>();
        const walkVisible = (cur: INode, depth: number) => {
            if (!cur || visitedVisible.has(cur)) return;
            visitedVisible.add(cur);
            const children = this.getExpandableChildren(cur);
            if (!children.length) return;
            if (!cur.isExpand) {
                const steps = subtreeHeight(cur, new Set());
                if (steps > maxExpandableSteps) maxExpandableSteps = steps;
                return;
            }
            if (depth + 1 > maxVisibleDepth) maxVisibleDepth = depth + 1;
            for (let i = 0; i < children.length; i++) {
                walkVisible(children[i], depth + 1);
            }
        };
        walkVisible(node, 0);
        const minDepth = this.isMainRootNode(node) ? 1 : 0;
        const maxCollapsibleSteps = Math.max(0, maxVisibleDepth - minDepth);
        return {
            hasChildren: maxDepth > 0,
            maxDepth,
            maxVisibleDepth,
            maxExpandableSteps,
            maxCollapsibleSteps
        };
    }
    expandNodeChildrenLevels(node: INode, levels?: number): boolean {
        if (this.isComposing || !node || !this.hasExpandableChildren(node)) return false;
        if (levels !== undefined && levels !== Infinity && (!Number.isInteger(levels) || levels < 1)) return false;
        const targetLevels = levels === undefined ? Infinity : levels;
        this.finishEditingForHistory();
        const changes: Array<{ node: INode; before: boolean; after: boolean }> = [];
        const seen = new Set<INode>();
        const expandFromFrontier = (cur: INode, remaining: number) => {
            if (!cur || seen.has(cur)) return;
            const children = this.getExpandableChildren(cur);
            if (!children.length) return;
            seen.add(cur);
            if (remaining > 0) {
                if (!cur.isExpand) changes.push({ node: cur, before: cur.isExpand, after: true });
                const nextRemaining = remaining === Infinity ? Infinity : remaining - 1;
                for (let i = 0; i < children.length; i++) {
                    expandFromFrontier(children[i], nextRemaining);
                }
            } else {
                if (cur.isExpand) changes.push({ node: cur, before: cur.isExpand, after: false });
            }
        };
        const visited = new Set<INode>();
        const findFrontiers = (cur: INode) => {
            if (!cur || visited.has(cur)) return;
            visited.add(cur);
            const children = this.getExpandableChildren(cur);
            if (!children.length) return;
            if (!cur.isExpand) {
                expandFromFrontier(cur, targetLevels);
                return;
            }
            for (let i = 0; i < children.length; i++) {
                findFrontiers(children[i]);
            }
        };
        findFrontiers(node);
        if (!changes.length) return false;
        this.exec.history.execute(new SetLevelExpansion(this, changes));
        this.emit('toolbarChange');
        return true;
    }
    collapseNodeChildrenLevels(node: INode, levels?: number): boolean {
        if (this.isComposing || !node || !this.hasExpandableChildren(node)) return false;
        if (levels !== undefined && levels !== Infinity && (!Number.isInteger(levels) || levels < 1)) return false;
        const metrics = this.getNodeExpansionMetrics(node);
        if (metrics.maxCollapsibleSteps <= 0) return false;
        const minDepth = this.isMainRootNode(node) ? 1 : 0;
        const targetDepth = (levels === undefined || levels === Infinity)
            ? minDepth
            : Math.max(minDepth, metrics.maxVisibleDepth - levels);
        this.finishEditingForHistory();
        const changes: Array<{ node: INode; before: boolean; after: boolean }> = [];
        const visited = new Set<INode>();
        const walk = (cur: INode, depth: number) => {
            if (!cur || visited.has(cur)) return;
            visited.add(cur);
            const children = this.getExpandableChildren(cur);
            if (!children.length || !cur.isExpand) return;
            if (depth >= targetDepth) {
                changes.push({ node: cur, before: true, after: false });
            }
            for (let i = 0; i < children.length; i++) {
                walk(children[i], depth + 1);
            }
        };
        walk(node, 0);
        if (!changes.length) return false;
        this.exec.history.execute(new SetLevelExpansion(this, changes));
        this.emit('toolbarChange');
        return true;
    }
    private expandableNodes(expand: boolean): INode[] {
        if (!this.root) return [];
        const nodes: INode[] = [];
        this.traverseAll((node: INode) => {
            if (!this.hasExpandableChildren(node)) return;
            if (expand) {
                if (!node.isExpand) nodes.push(node);
            } else if (node !== this.root && !node.data.isRoot && !node.data.summaryRoot && node.isExpand) {
                nodes.push(node);
            }
        });
        return nodes;
    }
    canExpandAllNodes(): boolean {
        return this.expandableNodes(true).length > 0;
    }
    canCollapseAllNodes(): boolean {
        return this.expandableNodes(false).length > 0;
    }
    expandAllNodes() {
        if (this.isComposing || !this.root) return;
        this.finishEditingForHistory();
        const nodes = this.expandableNodes(true);
        if (!nodes.length) return;
        this.exec.history.execute(new SetNodesExpansion(this, nodes, true));
        this.emit('toolbarChange');
    }
    collapseAllNodes() {
        if (this.isComposing || !this.root) return;
        this.finishEditingForHistory();
        const nodes = this.expandableNodes(false);
        if (!nodes.length) return;
        this.exec.history.execute(new SetNodesExpansion(this, nodes, false));
        this.emit('toolbarChange');
    }
    expandToLevel(level: number) {
        if (this.isComposing || !this.root || !Number.isInteger(level) || level < 1) return;
        this.finishEditingForHistory();
        const changes: Array<{ node: INode; before: boolean; after: boolean }> = [];
        const visit = (node: INode, depth: number) => {
            if (!node) return;
            if (node.children?.length) {
                const desired = depth < level;
                if (node.isExpand !== desired) {
                    changes.push({ node, before: node.isExpand, after: desired });
                }
                node.children.forEach(child => visit(child, depth + 1));
            }
        };
        visit(this.root, 0);
        if (!changes.length) return;
        this.exec.history.execute(new SetLevelExpansion(this, changes));
        this.emit('toolbarChange');
    }
    selectAllVisibleNodes() {
        if (!this.root || this.isComposing) return;
        const visible: INode[] = [];
        this.traverseAll((node: INode) => {
            if (node.isShow()) visible.push(node);
        });
        if (visible.length) this.setSelectedNodes(visible, this.selectNode && visible.includes(this.selectNode) ? this.selectNode : visible[0], false);
    }
    toggleCollapseSelected() {
        if (!this.root || this.isComposing) return;
        const targets = this.getSelectedRoots().filter(n => n.children?.length && !n.data.isRoot);
        if (!targets.length) return;
        this.finishEditingForHistory();
        const shouldExpand = targets.some(n => !n.isExpand);
        const nodes = targets.filter(n => n.isExpand !== shouldExpand);
        if (!nodes.length) return;
        this.exec.history.execute(new SetNodesExpansion(this, nodes, shouldExpand));
        this.emit('toolbarChange');
    }
    insertParentNode() {
        if (!this.root || this.isComposing) return;
        this.finishEditingForHistory();
        const roots = this.getSelectedRoots().filter(n => n.parent && !n.data.isRoot && !n.data.summaryRoot && !n.virtualSource);
        if (!roots.length) return;
        const parent = roots[0].parent;
        if (!parent || roots.some(n => n.parent !== parent)) return;
        this.execute('insertParentNode', { parent, nodes: roots });
        if (this._menuDom) this._menuDom.style.display = 'none';
    }
    reorderSelectedNode(delta: -1 | 1) {
        if (!this.root || this.isComposing) return;
        const node = this.selectNode;
        if (!node?.parent || node.data.isRoot || node.data.summaryRoot || node.virtualSource) return;
        this.finishEditingForHistory();
        this.execute('reorderSiblingNode', { node, delta });
        if (this.setting.focusOnMove) this.centerOnNode(node);
    }
    fitToViewport() {
        if (!this.root || !this.containerEL) return;
        const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
        const focusIds = this.focusedBranch ? this.focusedSubtreeIds() : null;
        this.traverseAll((n: INode) => {
            if (n.isShow() && (!focusIds || focusIds.has(n.getId()))) boxes.push(n.getBox());
        });
        if (!boxes.length) { this.center(); return; }
        const minX = Math.min(...boxes.map(b => b.x));
        const minY = Math.min(...boxes.map(b => b.y));
        const maxX = Math.max(...boxes.map(b => b.x + b.width));
        const maxY = Math.max(...boxes.map(b => b.y + b.height));
        const contentW = Math.max(1, maxX - minX);
        const contentH = Math.max(1, maxY - minY);
        const vpW = this.containerEL.clientWidth || 800;
        const vpH = this.containerEL.clientHeight || 600;
        const pad = 64;
        const rawScale = Math.min((vpW - pad) / contentW, (vpH - pad) / contentH) * 100;
        const nextScale = Math.max(20, Math.min(100, Math.floor(rawScale)));
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const s = nextScale / 100;
        this.setScaleOrigin(0, 0);
        this.scale(nextScale, undefined, { anchor: false });
        const desiredLeft = cx * s - vpW / 2;
        const desiredTop = cy * s - vpH / 2;
        this.preserveZoomScrollExtent(desiredLeft + vpW, desiredTop + vpH);
        this.containerEL.scrollLeft = Math.max(0, desiredLeft);
        this.containerEL.scrollTop = Math.max(0, desiredTop);
        const rx = this.containerEL.scrollLeft - desiredLeft;
        const ry = this.containerEL.scrollTop - desiredTop;
        if (Math.abs(rx) > 0.25 || Math.abs(ry) > 0.25) {
            this.zoomOffset = { x: rx, y: ry };
            this.appEl.style.transform = `translate(${rx}px, ${ry}px) scale(${s})`;
        }
        this.emit('statusChange');
    }
    applyThemeClasses() {
        const preset = this.pageTheme?.preset || DEFAULT_THEME_ID;
        const targets = [this.appEl, this.containerEL].filter(Boolean);
        for (const el of targets) {
            for (const def of THEME_PRESETS) el.classList.remove(`mm-theme-${def.id}`);
            el.classList.add(`mm-theme-${preset}`);
        }
    }
    setPageTheme(patch: Partial<PageThemeConfig> | undefined) {
        if (this.isComposing || this.themePreserved || !this.root) return;
        this.finishEditingForHistory();
        const before = this.pageTheme ? { ...this.pageTheme } : undefined;
        const merged = patch ? normalizePageTheme({ ...(before || {}), ...patch }) : undefined;
        this.exec.history.execute(new SetPageTheme(this, before, merged));
        this.emit('toolbarChange');
    }
    toggleFormatBrush() {
        if (this.isComposing || !this.root) return;
        if (this.formatBrushActive) {
            this.formatBrushActive = false;
            this.containerEL?.classList?.remove('mm-format-brush');
            this.emit('toolbarChange');
            return;
        }
        const nodes = this.getSelectedNodes();
        if (nodes.length === 1 && this.copyNodeStyle(nodes[0])) {
            this.formatBrushActive = true;
            this.containerEL?.classList?.add('mm-format-brush');
            new Notice(t('Format brush active; click target node or press Esc'));
            this.emit('toolbarChange');
        } else if (styleClipboard.node && nodes.length) {
            this.pasteNodeStyle(nodes);
        }
    }
    private focusedSubtreeIds(): Set<string> {
        const ids = new Set<string>();
        if (!this.focusedBranch) return ids;
        const visit = (n: INode) => {
            if (!n) return;
            ids.add(n.getId());
            (n.children || []).forEach(visit);
        };
        visit(this.focusedBranch);
        return ids;
    }
    applyFocusVisibility() {
        if (this.focusedBranch && this.getNodeById(this.focusedBranch.getId()) !== this.focusedBranch) {
            this.focusedBranch = null;
        }
        const active = !!this.focusedBranch;
        const ids = active ? this.focusedSubtreeIds() : null;
        this.traverseAll?.((n: INode) => {
            n.containEl?.classList?.toggle('mm-focus-dimmed', !!ids && !ids.has(n.getId()));
        });
        this.containerEL?.classList?.toggle('mm-focus-mode', active);
        this.emit('focusBranchChange', this.focusedBranch);
    }
    focusBranch(node?: INode | null) {
        if (!node || node.data.isRoot || !this.root) { this.exitFocusBranch(); return; }
        this.finishEditingForHistory();
        this.focusedBranch = node;
        let cur = node.parent;
        while (cur) { if (!cur.isExpand) cur.expand(); cur = cur.parent; }
        this.refresh();
        this.setSelectedNodes([node], node, false);
        this.fitToViewport();
    }
    exitFocusBranch() {
        if (!this.focusedBranch) return;
        const prev = this.focusedBranch;
        this.focusedBranch = null;
        this.applyFocusVisibility();
        if (prev && this.getNodeById(prev.getId()) === prev) this.centerOnNode(prev);
    }
    countRealNodes(): number {
        let count = 0;
        if (!this.root) return 0;
        this.traverseDF((n: INode) => { if (!n.virtualSource) count++; }, this.root, true);
        return count;
    }
    refreshNodeStyles() {
        if (!this.root) return;
        this.traverseAll((node: INode) => applyNodeStyle(node, this.setting.nodeStylePresets || [], this.setting.defaultNodeStyle));
        this.refresh();
        this.emit('toolbarChange');
    }
    openNodeNote(node?: INode, mode?: NotePopoverMode, anchorEl?: HTMLElement) {
        const target = node || this.selectNode;
        if (!target || this.isComposing) return;
        this.finishEditingForHistory();
        if (!this.notePopover) this.notePopover = new NodeNotePopover(this);
        this.notePopover.open(target, mode, anchorEl);
    }

    openInternalLinkPicker(node?: INode, anchorRect?: PickerAnchorRect | null): boolean {
        const target = node || this.selectNode || this.root;
        if (!target || this.disposed || this.isComposing || this.getNodeById(target.getId()) !== target) return false;
        const app = this.view?.app;
        if (!app?.vault) {
            return insertNodeSnippet(this, target, '[[]]', { focusEdit: true, cursorOffset: 2 });
        }
        this.finishEditingForHistory();
        this.setSelectedNodes([target], target, false);
        const doc = this.containerEL?.ownerDocument || document;
        if (!this.internalLinkPicker) this.internalLinkPicker = new InternalLinkPicker(doc);
        const sourcePath = this.view?.file?.path || this.path || '';
        const rect = anchorRect || target.containEl?.getBoundingClientRect?.() || null;
        this.internalLinkPicker.open({
            app,
            sourcePath,
            anchorRect: rect,
            onSelect: (entry, rawFiles) => {
                if (this.disposed || this.isComposing || this.getNodeById(target.getId()) !== target) return;
                const source = this.grafts?.original(target) || target;
                if (this.getNodeById(source.getId()) !== source) return;
                const currentSourcePath = this.view?.file?.path || this.path || '';
                const link = formatInternalLink(app, entry.file, currentSourcePath, rawFiles);
                if (!link) return;
                insertNodeSnippet(this, target, link);
                this.focusAfterHistory();
            },
            onCancel: () => {
                if (!this.disposed) this.focusAfterHistory();
            }
        });
        return true;
    }

    deleteNodeNote(node?: INode) {
        const target = node || this.selectNode;
        if (!target || this.isComposing) return;
        const source = this.grafts?.original(target) || target;
        const before = normalizeNodeNote(source.data.note);
        if (!before) return;
        this.finishEditingForHistory();
        if (this.notePopover?.node === source) this.notePopover.close(false);
        this.execute('setNodeNote', { node: source, oldNote: before, note: undefined });
        this.focusAfterHistory();
    }

    setNodeRaw(node: INode, raw: boolean) {
        if (!node || this.isComposing || this.getNodeById(node.getId()) !== node) return;
        const source = this.grafts?.original(node) || node;
        this.finishEditingForHistory();
        this.execute('setNodeRaw', { node: source, raw: !!raw });
        this.focusAfterHistory();
    }

    finishEditingForHistory() {
        const editor = this.editNode || (this.selectNode?.data.isEdit ? this.selectNode : null);
        if (editor?.data.isEdit) editor.cancelEdit();
        this.editNode = null;
    }

    focusAfterHistory() {
        if (this.selectNode) this.selectNode.select(true);
        else this.appEl.focus({ preventScroll: true });
    }

    canUndo(): boolean {
        return !!this.exec?.history?.canUndo?.() || !!this.view?.canUndoDocument?.();
    }

    canRedo(): boolean {
        return !!this.exec?.history?.canRedo?.() || !!this.view?.canRedoDocument?.();
    }

    undo() {
        this.textFormatMenu?.close();
        this.finishEditingForHistory();
        const hasCmdUndo = typeof this.exec?.history?.canUndo === 'function' ? this.exec.history.canUndo() : true;
        if (hasCmdUndo) {
            this.exec.undo();
            this.emit('toolbarChange');
            this.focusAfterHistory();
        } else if (!this.view?.undoDocument?.()) {
            this.emit('toolbarChange');
        }
        console.log("Undo");
    }

    redo() {
        this.textFormatMenu?.close();
        this.finishEditingForHistory();
        const hasCmdRedo = typeof this.exec?.history?.canRedo === 'function' ? this.exec.history.canRedo() : true;
        if (hasCmdRedo) {
            this.exec.redo();
            this.emit('toolbarChange');
            this.focusAfterHistory();
        } else if (!this.view?.redoDocument?.()) {
            this.emit('toolbarChange');
        }
        console.log("Redo");
    }

    addNode(node: INode, parent?: INode, index = -1) {
        if (parent) {
            // Nodes under a source from another page are persisted there, not drawn here.
            node.foreign = !!parent.foreign;
            parent.addChild(node, index);
            if (parent.direct) {
                node.direct = parent.direct;
            }
            this._addNodeDom(node);
            node.clearCacheData();
        }
    }

    _addNodeDom(node: INode) {
        if (node.foreign) return;
        this.traverseBF((n: INode) => {
            if (!this.contentEL.contains(n.containEl)) {
                this.contentEL.appendChild(n.containEl);
            }
        }, node);
    }

    removeNode(node: INode) {
        if (node.data.summaryRoot) return this.summaries.removeRoot(node);
        if (node.parent) {
            var p = node.parent;
            var i = node.parent.removeChild(node);
            this._removeChildDom(node);
            p.clearCacheData();
            return i;
        } else {
            this._removeChildDom(node);
            return -1;
        }

    }

    _removeChildDom(node: INode) {
        this.traverseBF((n: INode) => {
            if (this.contentEL.contains(n.containEl)) {
                this.contentEL.removeChild(n.containEl);
            }
        }, node);
    }

    //layout
    layout() {
        const direct = this.effectiveLayoutDirect();
        if (!this.mmLayout) {
            this.mmLayout = new Layout(this.root, direct, this.colors);
            // Select and center on the mindmap's root when opening it
            this.root.select();
            this.centerOnNode(this.root);
            return;
        }

        this.mmLayout.layout(this.root, direct);

    }

    refresh() {
        if (this.disposed) return;
        if (this.summaryTransaction) return;
        // A synchronous command refresh also satisfies pending render work.
        clearTimeout(this.renderRefreshTimer);
        this.renderRefreshTimer = undefined;
        const layout = () => { this.layout(); this.summaries?.layout(); };
        if (this.grafts) this.grafts.withTrees(layout); else layout();
        this.ensureCanvasBounds();
        this.applyThemeClasses();
        this.traverseAll?.((node: INode) => node.updateCollapseBadge?.());
        this.boundaries?.reconcile();
        this.boundaries?.render();
        this.grafts?.renderSourceLinks();
        this.relations?.render();
        this.highlights?.refresh();
        this.applyFocusVisibility();
        this.emit('statusChange');
        if (this.notePopover?.isOpen() && this.notePopover.node && !this.getNodeById(this.notePopover.node.getId())) {
            this.notePopover.close(false);
        }
        this.viewHistory?.seed();
        this.view?.outline?.queueRender();
    }

    emit(name: string, data?: any) {
        if (!this.appEl?.dispatchEvent) return;
        const evt = typeof CustomEvent === 'function'
            ? new CustomEvent(name, { detail: data || {} })
            : { type: name, detail: data || {} } as any;
        this.appEl.dispatchEvent(evt);
    }

    on(name: string, fn: any) {
        this.appEl.addEventListener(name, fn);
    }

    off(name: string, fn: any) {
        if (name && fn) {
            this.appEl.removeEventListener(name, fn);
        }
    }

    /**
     * Dynamically expand/compact the scroll surface around visible map content so
     * nodes never hit hard canvas walls and small maps never float in an oversized void.
     */
    ensureCanvasBounds() {
        if (!this.root || !this.appEl?.style || !this.containerEL) return;
        const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
        this.traverseAll?.((n: INode) => { if (n.isShow()) boxes.push(n.getBox()); });
        if (!boxes.length) return;
        const vpW = this.containerEL.clientWidth || 1000;
        const vpH = this.containerEL.clientHeight || 700;
        const margin = Math.max(Math.round(Math.max(vpW, vpH) * 0.85), 900);
        let minX = Math.min(...boxes.map(b => b.x));
        let minY = Math.min(...boxes.map(b => b.y));
        let maxX = Math.max(...boxes.map(b => b.x + b.width));
        let maxY = Math.max(...boxes.map(b => b.y + b.height));

        // Shift coordinate origin if nodes approach the top/left border (prevent clipping)
        const shiftX = minX < margin * 0.45 ? Math.round(margin - minX) : 0;
        const shiftY = minY < margin * 0.45 ? Math.round(margin - minY) : 0;
        if (shiftX || shiftY) {
            const rootPos = this.root.getPosition();
            this.root.setPosition(rootPos.x + shiftX, rootPos.y + shiftY);
            const relayout = () => { this.layout(); this.summaries?.layout(); };
            if (this.grafts) this.grafts.withTrees(relayout); else relayout();
            const z = (this.mindScale || 100) / 100;
            this.containerEL.scrollLeft = Math.max(0, this.containerEL.scrollLeft + shiftX * z);
            this.containerEL.scrollTop = Math.max(0, this.containerEL.scrollTop + shiftY * z);
            minX += shiftX; maxX += shiftX;
            minY += shiftY; maxY += shiftY;
        }
        const targetW = Math.max(Math.ceil(maxX + margin), vpW * 2);
        const targetH = Math.max(Math.ceil(maxY + margin), vpH * 2);
        this.appEl.style.width = `${targetW}px`;
        this.appEl.style.height = `${targetH}px`;
    }

    smoothCenterOnNode(node: INode) {
        if (!node || !this.containerEL) return;
        const vp = this.containerEL;
        const vpRect = vp.getBoundingClientRect?.();
        const nodeRect = node.containEl?.getBoundingClientRect?.();
        let targetLeft: number;
        let targetTop: number;
        if (vpRect && nodeRect && vpRect.width > 0 && vpRect.height > 0 && (nodeRect.width > 0 || nodeRect.height > 0)) {
            const dx = (nodeRect.left + nodeRect.width / 2) - (vpRect.left + vpRect.width / 2);
            const dy = (nodeRect.top + nodeRect.height / 2) - (vpRect.top + vpRect.height / 2);
            if (Math.hypot(dx, dy) < 6) return;
            targetLeft = Math.max(0, vp.scrollLeft + dx);
            targetTop = Math.max(0, vp.scrollTop + dy);
        } else {
            const box = node.getBox();
            const z = (this.mindScale || 100) / 100;
            const w = vp.clientWidth || 800;
            const h = vp.clientHeight || 600;
            targetLeft = Math.max(0, (box.x + box.width / 2) * z - w / 2);
            targetTop = Math.max(0, (box.y + box.height / 2) * z - h / 2);
        }
        if (typeof vp.scrollTo === 'function') {
            vp.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' });
        } else {
            vp.scrollLeft = targetLeft;
            vp.scrollTop = targetTop;
        }
    }

    center(smooth = false) {
        if (!this.root || !this.containerEL) return;
        this._setMindScalePointer(this.root);
        const s = (this.mindScale || 100) / 100;
        const w = this.containerEL.clientWidth || 800;
        const h = this.containerEL.clientHeight || 600;
        const box = this.root.getBox();
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        this.setScaleOrigin(0, 0);
        this.scale(this.mindScale, undefined, { anchor: false });
        const targetLeft = Math.max(0, cx * s - w / 2);
        const targetTop = Math.max(0, cy * s - h / 2);
        if (smooth && typeof this.containerEL.scrollTo === 'function') {
            this.containerEL.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' });
        } else {
            this.containerEL.scrollLeft = targetLeft;
            this.containerEL.scrollTop = targetTop;
        }
        this.emit('statusChange');
    }


    centerOnNode(node: INode, smooth = false) {
        if (node == null) {
            this.center(smooth);
            return;
        }
        if (!this.containerEL) return;
        let cur = node.parent;
        let expanded = false;
        while (cur) {
            if (!cur.isExpand) {
                cur.expand();
                expanded = true;
            }
            cur = cur.parent;
        }
        if (expanded) this.refresh();
        const box = node.getBox();
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const s = (this.mindScale || 100) / 100;
        const vp = this.containerEL;
        const w = vp.clientWidth || 800;
        const h = vp.clientHeight || 600;
        this.setScaleOrigin(0, 0);
        this.scale(this.mindScale, undefined, { anchor: false });
        const desiredLeft = cx * s - w / 2;
        const desiredTop = cy * s - h / 2;
        this.preserveZoomScrollExtent(desiredLeft + w, desiredTop + h);
        const targetLeft = Math.max(0, desiredLeft);
        const targetTop = Math.max(0, desiredTop);
        if (smooth && typeof vp.scrollTo === 'function') {
            vp.scrollTo({ left: targetLeft, top: targetTop, behavior: 'smooth' });
        } else {
            vp.scrollLeft = targetLeft;
            vp.scrollTop = targetTop;
        }
        const rx = targetLeft - desiredLeft;
        const ry = targetTop - desiredTop;
        if (Math.abs(rx) > 0.25 || Math.abs(ry) > 0.25) {
            this.zoomOffset = { x: rx, y: ry };
            this.appEl.style.transform = `translate(${rx}px, ${ry}px) scale(${s})`;
        }
        this.emit('statusChange');
    }


    _resetMaxDisplayedLevel() {
        this.dispLevel = 0;
        return;
    }


    _getMaxDisplayedLevel(node: INode)
    {// Returns the highest displayed level.
     // Use getMaxDisplayedLevel (without _).
        if( (node.getLevel() > tempDispLevel)   &&
            (node.isShow())                     )
        {// Displayed node with higher level
            tempDispLevel = node.getLevel();
        }

        if(!node.isLeaf())
        {// The node has children
            node.children.forEach((n) => {
                this._getMaxDisplayedLevel(n);
            });
        }

        return;
    }


    getMaxDisplayedLevel()
    {// Returns the highest displayed level.
        tempDispLevel = 0;
        this._getMaxDisplayedLevel(this.root);
        this.dispLevel = tempDispLevel;

        return this.dispLevel;
    }


    getMaxNodeDisplayedLevel(node: INode)
    {// Returns the highest displayed level.
        tempDispLevel = 0;
        this._getMaxDisplayedLevel(node);

        return tempDispLevel;
    }


    _setDisplayedLevel(node: INode, level:number)
    {// Display nodes whose level is <= number
        var currentLevel = 0;

        if( (node.getLevel()<level) )
        {// Current level is to be displayed
            node.expand();
            if(!node.isLeaf())
            {// The node has children
                node.children.forEach((n) => {
                    this._setDisplayedLevel(n, level);
                });
            }
        }
        else{
            node.collapse();
        }

        return;
    }


    setDisplayedLevel(level:number)
    {// Display nodes whose level is <= number
        var currentLevel = 0;

        if(level>0) {
            var minLevel = 0;

            this.root.expand();
            this.root.children.forEach((n) => {
                this._setDisplayedLevel(n, level);
            });
        }
        else
        {
            this.root.collapse();
        }

        return;
    }


    setChildrenDisplayedLevel(level:number)
    {// Display children nodes whose level is <= number
        var currentLevel = 0;
        let node = this.selectNode;

        if(level>0 && node) {
            var minLevel = 0;

            if(node.getLevel() == level)
            {// Max required displayed level is node level
                node.mindmap.execute('collapseNode', {
                    node
                });
            }
            else
            {// Expand to required level
                node.expand();
                node.children.forEach((n) => {
                    this._setDisplayedLevel(n, level);
                });
            }
        }
        else
        {
            this.root.collapse();
        }

        this.scale(this.mindScale);

        return;
    }

    _setMindScalePointer(node: INode) {
        if (node) {
            var rbox = node.getBox();
            this.setScaleOrigin(rbox.x + rbox.width / 2, rbox.y + rbox.height / 2);
            if(!node.isSelect){
                this.clearSelectNode();
                node.select();
            }
        }
    }

    setScaleOrigin(x: number, y: number) {
        this.appEl.style.transformOrigin = `${x}px ${y}px`;
        this.zoomOffset = undefined;
        this.zoomScrollExtent?.remove();
        this.zoomScrollExtent = undefined;
    }

    getTreeMarkdown() {
        return treeMarkdown(this.root, this.setting.headLevel, !!this.setting.keepRawNodeMarkdown);
    }

    getMarkdown() {
        return [this.getTreeMarkdown(), this.relations?.markdown(), this.grafts?.markdown(), this.summaries?.markdown()].filter(Boolean).join('\n\n');
    }

    getZoomOffset(): { x: number; y: number } {
        return this.zoomOffset ? { ...this.zoomOffset } : { x: 0, y: 0 };
    }

    private preserveZoomScrollExtent(minRight?: number, minBottom?: number) {
        const viewport = this.containerEL;
        if (!viewport?.ownerDocument) return;
        const right = Math.max(Math.abs(viewport.scrollLeft) + (viewport.clientWidth || 0), minRight || 0);
        const bottom = Math.max(viewport.scrollTop + (viewport.clientHeight || 0), minBottom || 0);
        if (!this.zoomScrollExtent) {
            this.zoomScrollExtent = viewport.ownerDocument.createElement('span');
            this.zoomScrollExtent.className = 'mm-zoom-scroll-extent';
            viewport.appendChild(this.zoomScrollExtent);
        }
        // Retain the visible right and bottom edges when the transformed canvas shrinks.
        this.zoomScrollExtent.style.insetInlineStart = `${Math.max(0, right - 1)}px`;
        this.zoomScrollExtent.style.top = `${Math.max(0, bottom - 1)}px`;
    }

    scale(num: number, pointer?: { clientX: number; clientY: number }, opts?: { anchor?: boolean }) {
        num = Math.max(20, Math.min(400, num));
        const shouldAnchor = opts?.anchor !== false;
        const vp = this.containerEL;
        const vpRect = vp?.getBoundingClientRect?.();
        const appRect = this.appEl?.getBoundingClientRect?.();
        const hasRealVp = !!(vpRect && (vpRect.width > 0 || vpRect.height > 0));

        if (shouldAnchor && vp && appRect && (pointer || hasRealVp)) {
            const oldScale = (this.mindScale || 100) / 100;
            const newScale = num / 100;
            if (Math.abs(num - this.mindScale) < 1e-6) return;
            const anchorX = pointer ? pointer.clientX : (vpRect.left + (vp.clientLeft || 0) + vpRect.width / 2);
            const anchorY = pointer ? pointer.clientY : (vpRect.top + (vp.clientTop || 0) + vpRect.height / 2);
            // Unscaled canvas coordinate directly under the anchor point.
            const cx = (anchorX - appRect.left) / oldScale;
            const cy = (anchorY - appRect.top) / oldScale;
            const relX = anchorX - (vpRect?.left || 0) - (vp.clientLeft || 0);
            const relY = anchorY - (vpRect?.top || 0) - (vp.clientTop || 0);
            const desiredLeft = cx * newScale - relX;
            const desiredTop = cy * newScale - relY;

            this.mindScale = num;
            this.appEl.style.transformOrigin = '0px 0px';
            this.appEl.style.transform = `scale(${newScale})`;
            if (newScale < oldScale || desiredLeft + (vp.clientWidth || 0) > (vp.scrollWidth || 0) || desiredTop + (vp.clientHeight || 0) > (vp.scrollHeight || 0)) {
                this.preserveZoomScrollExtent(desiredLeft + (vp.clientWidth || 0), desiredTop + (vp.clientHeight || 0));
            }
            vp.scrollLeft = Math.max(0, desiredLeft);
            vp.scrollTop = Math.max(0, desiredTop);
            const rx = vp.scrollLeft - desiredLeft;
            const ry = vp.scrollTop - desiredTop;
            if (Math.abs(rx) > 0.25 || Math.abs(ry) > 0.25) {
                this.zoomOffset = { x: rx, y: ry };
                this.appEl.style.transform = `translate(${rx}px, ${ry}px) scale(${newScale})`;
            } else {
                this.zoomOffset = undefined;
            }
            this.emit('toolbarChange');
            this.emit('statusChange');
            this.viewHistory?.changed();
            return;
        }

        this.mindScale = num;
        const offset = this.zoomOffset;
        const translation = offset ? `translate(${offset.x}px, ${offset.y}px) ` : '';
        this.appEl.style.transform = `${translation}scale(${num / 100})`;
        this.emit('toolbarChange');
        this.emit('statusChange');
        this.viewHistory?.changed();
    }

    setScale(type: string) {
        if (type == "up") {
            var n = this.mindScale + 10;
        } else {
            var n = this.mindScale - 10;
        }
        this.scale(n);

        if (this.timeOut) {
            clearTimeout(this.timeOut)
        }

        this.timeOut = setTimeout(() => {
            new Notice(`${Math.round(this.mindScale)} %`);
        }, 600);
    }

    copyForest(nodes: INode[]): string { return serializeForest(nodes, this.summaries?.data(), this.relations?.snapshot(), this.grafts?.snapshot()); }

    copyNode(node?: INode): string {
        return this.copyForest(node ? [node] : this.getSelectedRoots());
    }

    async cutSelectedNodes(): Promise<void> {
        const nodes = this.getSelectedRoots();
        if (!nodes.length || nodes.some(node => (!node.parent && !node.data.summaryRoot) || node.data.isEdit) || this.editNode?.data.isEdit) return;
        try {
            const text = this.copyForest(nodes);
            await navigator.clipboard.writeText(text);
            // A delayed clipboard write must not remove nodes edited or detached meanwhile.
            if (nodes.every(node => this.canPasteTo(node)) && this.copyForest(nodes) === text) this.deleteSelectedNodes(nodes);
        } catch (_) {
            new Notice('Unable to cut mind map nodes to the clipboard.');
        }
    }

    async copyToClipboard(node?: INode): Promise<boolean> {
        if (!(node || this.getSelectedRoots().length) || node?.data.isEdit || this.editNode?.data.isEdit) return false;
        try {
            await navigator.clipboard.writeText(this.copyNode(node));
            return true;
        } catch (_) {
            new Notice('Unable to copy mind map nodes to the clipboard.');
            return false;
        }
    }

    canPasteTo(target: INode): boolean {
        return !!target && this.getNodeById(target.getId()) === target &&
            !target.data.isEdit && !this.editNode?.data.isEdit &&
            this.view?.app.workspace.getActiveViewOfType(MindMapView) === this.view;
    }

    appPaste(evt: ClipboardEvent) {
        const element = evt.target as HTMLElement;
        if (evt.defaultPrevented) return;
        const data = evt.clipboardData;
        if (!data) return;
        const images = extractClipboardImages(data);
        const editorNode = this.editNode?.data.isEdit ? this.editNode : (this.selectNode?.data.isEdit ? this.selectNode : null);
        if (editorNode && this.isNodeEditorTarget(element)) {
            if (images.length) {
                evt.preventDefault(); evt.stopImmediatePropagation();
                void this.pasteImagesIntoEditor(editorNode, images);
                return;
            }
            const rawText = data.getData('text/plain');
            const html = rawText ? '' : (data.getData('text/html') || '');
            if (rawText || html) {
                let plain = '';
                if (rawText && parseSubtree(rawText, uuid)) {
                    plain = extractPlainPasteText(rawText, parseSubtree);
                } else if (rawText) {
                    plain = rawText.replace(/\r\n?/g, '\n');
                } else if (html) {
                    const doc = editorNode.contentEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
                    if (doc?.createElement) {
                        const tpl = doc.createElement('template');
                        tpl.innerHTML = html;
                        plain = (tpl.content.textContent || '').replace(/\r\n?/g, '\n');
                    }
                }
                if (typeof insertPlainTextInEditor === 'function') {
                    evt.preventDefault(); evt.stopImmediatePropagation();
                    if (plain) insertPlainTextInEditor(this, editorNode, plain);
                    return;
                }
            }
        }
        if (!this.canPasteTo(this.selectNode || this.root) ||
            (element ? !this.containerEL.contains(element) : !this.isFocused) ||
            element?.closest('input, textarea, [contenteditable="true"]')) return;
        const text = data.getData('text/plain');
        if (!text && !images.length) return;
        evt.preventDefault(); evt.stopImmediatePropagation();
        void this.pasteContent(text, images, this.selectNode || this.root);
    }

    async pasteImagesIntoEditor(node: INode, images: Blob[]): Promise<void> {
        if (!node?.data.isEdit || !this.view?.saveImageAttachment || !images.length) return;
        try {
            const embeds: string[] = [];
            for (const image of images) {
                if (!node.data.isEdit || this.getNodeById(node.getId()) !== node) return;
                embeds.push(await this.view.saveImageAttachment(image));
            }
            if (!embeds.length || !node.data.isEdit || this.getNodeById(node.getId()) !== node) return;
            node.appendPastedImagesInEdit(embeds);
        } catch (_) {
            new Notice(t('Unable to save image attachment'));
        }
    }

    async pasteFromClipboard(): Promise<void> {
        const target = this.selectNode || this.root;
        if (!this.canPasteTo(target)) return;
        try {
            let text = '';
            const images: Blob[] = [];
            const clipboard = navigator.clipboard as typeof navigator.clipboard & {
                read?: () => Promise<Array<{ types: string[], getType(type: string): Promise<Blob> }>>;
            };
            if (clipboard.read) {
                try {
                    for (const item of await clipboard.read()) {
                        if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text();
                        const imageType = item.types.find(type => type.startsWith('image/'));
                        if (imageType) images.push(await item.getType(imageType));
                    }
                } catch (_) { text = await clipboard.readText(); }
            } else text = await clipboard.readText();
            await this.pasteContent(text, images, target);
        } catch (_) {
            new Notice('Unable to paste clipboard content into the mind map.');
        }
    }

    async copyEditorSelection(node: INode, saved: { text: string; start: number; end: number }, editing: boolean): Promise<boolean> {
        if (!node || this.getNodeById(node.getId()) !== node || !!node.data.isEdit !== editing) return false;
        const current = node.contentEl.innerText.replace(/\r\n/g, '\n');
        if (current !== saved.text) return false;
        const selected = saved.text.slice(saved.start, saved.end);
        try {
            await navigator.clipboard.writeText(selected);
            if (editing) {
                node.contentEl.focus?.();
                try { selectEditorOffsets(node.contentEl, saved.start, saved.end); } catch (_) {}
            }
            return true;
        } catch (_) {
            return false;
        }
    }

    async cutEditorSelection(node: INode, saved: { text: string; start: number; end: number }): Promise<boolean> {
        if (!node || this.isComposing || this.getNodeById(node.getId()) !== node || !node.data.isEdit) return false;
        const current = node.contentEl.innerText.replace(/\r\n/g, '\n');
        if (current !== saved.text) return false;
        const selected = saved.text.slice(saved.start, saved.end);
        try {
            await navigator.clipboard.writeText(selected);
            return replaceEditorRange(this, node, saved, '');
        } catch (_) {
            return false;
        }
    }

    async pasteIntoEditorSelection(node: INode, saved: { text: string; start: number; end: number }, plainOnly = false): Promise<boolean> {
        if (!node || this.isComposing || this.getNodeById(node.getId()) !== node || !node.data.isEdit) return false;
        try {
            let text = '';
            const images: Blob[] = [];
            const clipboard = navigator.clipboard as typeof navigator.clipboard & {
                read?: () => Promise<Array<{ types: string[]; getType(type: string): Promise<Blob> }>>;
            };
            if (!plainOnly && typeof clipboard?.read === 'function') {
                try {
                    for (const item of await clipboard.read()) {
                        if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text();
                        const imageType = item.types.find(type => type.startsWith('image/'));
                        if (imageType) images.push(await item.getType(imageType));
                    }
                } catch (_) {
                    if (typeof clipboard?.readText === 'function') text = await clipboard.readText();
                }
            } else if (typeof clipboard?.readText === 'function') {
                text = await clipboard.readText();
            } else if (typeof clipboard?.read === 'function') {
                for (const item of await clipboard.read()) {
                    if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text();
                }
            }

            if (this.getNodeById(node.getId()) !== node || !node.data.isEdit) return false;
            if (!plainOnly && images.length) {
                await this.pasteImagesIntoEditor(node, images);
                return true;
            }
            const plain = extractPlainPasteText(text, parseSubtree);
            if (!plain) {
                new Notice(t('Clipboard has no text'));
                return false;
            }
            return replaceEditorRange(this, node, saved, plain);
        } catch (_) {
            new Notice('Unable to paste clipboard content into the mind map.');
            return false;
        }
    }

    async pastePlainTextFromClipboard(targetNode?: INode): Promise<void> {
        const target = targetNode || this.selectNode || this.root;
        if (!target || this.getNodeById(target.getId()) !== target) return;
        this.finishEditingForHistory();
        if (!this.canPasteTo(target)) return;
        try {
            let rawText = '';
            const clipboard = navigator.clipboard as typeof navigator.clipboard & {
                read?: () => Promise<Array<{ types: string[]; getType(type: string): Promise<Blob> }>>;
            };
            if (typeof clipboard?.readText === 'function') {
                rawText = await clipboard.readText();
            } else if (typeof clipboard?.read === 'function') {
                for (const item of await clipboard.read()) {
                    if (item.types.includes('text/plain')) {
                        rawText += await (await item.getType('text/plain')).text();
                    }
                }
            }
            const plain = extractPlainPasteText(rawText, parseSubtree);
            if (!plain) {
                new Notice(t('Clipboard has no text'));
                return;
            }
            if (!this.canPasteTo(target)) return;
            const source = this.grafts?.original(target) || target;
            const nextText = appendPlainTextToNode(source.data.text, plain);
            if (nextText !== source.data.text) {
                this.execute('changeNodeText', { node: source, oldText: source.data.text, text: nextText });
            }
        } catch (_) {
            new Notice('Unable to paste clipboard content into the mind map.');
        }
    }

    async pasteContent(text: string, images: Blob[], target: INode): Promise<void> {
        if (!this.canPasteTo(target)) return;
        // Internal node data takes precedence over other clipboard representations.
        if (this.pasteNode(text, target)) return;
        const markdownNodes = this.view?.parseMarkdownPaste?.(text);
        const data: any[] = markdownNodes?.length
            ? markdownNodes
            : text.replace(/\r\n?/g, '\n').split('\n').filter(line => line.trim().length > 0)
                .map(content => ({ id: uuid(), pid: null, text: content, isRoot: false, isEdit: false, expanded: true, isExpand: true }));
        try {
            for (const image of images) {
                if (!this.canPasteTo(target)) return;
                data.push({ id: uuid(), pid: null, text: await this.view.saveImageAttachment(image), isRoot: false, isEdit: false, expanded: true, isExpand: true });
            }
            if (!data.length || !this.canPasteTo(target)) return;
            this.execute('pasteNode', { node: target, data });
        } catch (_) {
            new Notice('Unable to save clipboard image. No nodes were pasted.');
        }
    }

    pasteNode(text: string, node: INode = this.selectNode): boolean {
        if (!node || node.data.isEdit) return false;
        const data = parseSubtree(text, uuid);
        if (!data) return false;
        this.execute('pasteNode', { node, data });
        return true;
    }

}
