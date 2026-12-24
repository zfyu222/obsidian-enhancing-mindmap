import { applyNodeStyle } from '../nodeStyles';
import { normalizeNodeNote, notePreviewSnippet } from './node-note';
import { NodeIconEntry, normalizeNodeIcons, renderIconSvg } from './node-icons';
import { enhanceInlineCodeCopy } from './inline-code-copy';
import { combineEditedNodeText, findMarkdownImages, IMAGE_DEFAULT_MAX_WIDTH, parseImageWidth, splitNodeTextForEdit } from './node-images';
import MindMap from './mindmap'
import {MarkdownRenderer,normalizePath,TFile,parseLinktext,resolveSubpath} from 'obsidian'
import {t} from '../lang/helpers'


export function keepLastIndex(dom:HTMLElement) {
    if ( window.getSelection ) { //ie11 10 9 ff safari
        dom.focus();  //ff
        var range = window.getSelection();
        range.selectAllChildren(dom);
        range.collapseToEnd();
    }
    // else if ( document.selection ) { //ie10 9 8 7 6 5
    //     var range = document.selection.createRange();
    //     range.moveToElementText(dom);
    //     range.collapse(false);
    //     range.select();
    // }
};

interface INode {
    id: string;
    text: string;
    note?: string;
    icons?: NodeIconEntry[];
    raw?: boolean;
    pid?:string;
    mdText?:string;
    isRoot?:Boolean;
    children?:INode[];
    isEdit?:boolean;

}

interface BOX {
    x: number;
    y: number;
    width:number;
    height:number;
    right?:number;
    bottom?:number;
}

export class INodeData implements INode{
    summaryMember?: boolean;
    relationMember?: boolean;
    graftMember?: boolean;
    stylePreset?: string;
    nodeStyle?: any;
    id:string;
    text:string;
    note?:string;
    raw?:boolean;
    pid?:string;
    mdText?:string;
    isRoot?:Boolean;
    children?:INodeData[]
    expanded?:boolean;
    isEdit?:boolean;
}

export default class Node {
    virtualSource?: Node;
    virtualGraft?: string;
    virtualRoot?: boolean;
    virtualPath?: string[];
    virtualPreview?: boolean;
    /** Detached source subtree loaded from another page; never laid out on the canvas. */
    foreign?: boolean;
    containEl:HTMLElement;
    contentEl:HTMLElement;
    box:BOX = {
        x:0,
        y:0,
        width:0,
        height:0
    };
    mindmap:MindMap;
    isExpand:boolean=true;
    isSelect:boolean = false;
    _oldText?:string;
    parent?:Node;
    //isRoot?:boolean;
    children:Node[]=[];
    boundingRect:any;
    direct?:string;
    isHide:boolean=false;
    stroke?:string;
    //isEdit:boolean=false;
    _barDom:HTMLElement=null;
    _noteDom:HTMLButtonElement=null;
    _iconsDom:HTMLElement=null;
    _addBtnDom:HTMLButtonElement=null;
    data:any
    constructor( data:INode,mindMap?:MindMap){
       this.data = data;
       this.mindmap = mindMap;
       this.initDom();
    }

    getId(){
        return this.data.id;
    }

    initDom(){
        this.containEl = document.createElement('div');
        this.containEl.classList.add('mm-node');
        this.containEl.setAttribute('contentEditable','false');
        this.containEl.setAttribute('tabIndex','-1');
        this.containEl.setAttribute('data-id',this.data.id);
        this.containEl.setAttribute('draggable','false');

        this._iconsDom = document.createElement('span');
        this._iconsDom.classList.add('mm-node-icons');
        this._iconsDom.setAttribute('draggable', 'false');
        this.containEl.appendChild(this._iconsDom);

        this.contentEl = document.createElement('div');
        this.contentEl.classList.add('mm-node-content');
        this.containEl.appendChild(this.contentEl);
        //this.containEl.textContent = this.data.text;
        this.initNodeBar();
        this.initNoteIndicator();
        this.initQuickAddButton();
        this.refreshIcons();

        if(this.data.isRoot){
            this.containEl.classList.add('mm-root');
            this.data.isRoot = true;
        }else{
            this.data.isRoot = false;
            this.containEl.classList.remove('mm-root');
        }
        this.parseText();
    }

    initNodeBar(){
        this._barDom = document.createElement('div')
        this._barDom.classList.add('mm-node-bar');
        this.containEl.appendChild(this._barDom);
    }

    initNoteIndicator(){
        this._noteDom = document.createElement('button');
        this._noteDom.type = 'button';
        this._noteDom.classList.add('mm-node-note-btn');
        this._noteDom.setAttribute('aria-label', t('Node note'));
        this._noteDom.setAttribute('draggable', 'false');
        this._noteDom.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';
        this.containEl.appendChild(this._noteDom);
        this.refreshNoteIndicator();
    }

    refreshNoteIndicator(){
        const note = normalizeNodeNote(this.data.note);
        if (note) this.data.note = note;
        else delete this.data.note;
        this.containEl.classList.toggle('mm-node-has-note', !!note);
        if (!this._noteDom) return;
        this._noteDom.hidden = !note;
        const snippet = notePreviewSnippet(note);
        const label = snippet ? `${t('Node note')}: ${snippet}` : t('Node note');
        this._noteDom.title = label;
        this._noteDom.setAttribute('aria-label', label);
    }

    setNote(note?: string){
        const clean = normalizeNodeNote(note);
        if (clean) this.data.note = clean;
        else delete this.data.note;
        this.refreshNoteIndicator();
    }

    initQuickAddButton(){
        this._addBtnDom = document.createElement('button');
        this._addBtnDom.type = 'button';
        this._addBtnDom.classList.add('mm-node-add-btn');
        this._addBtnDom.setAttribute('draggable', 'false');
        this._addBtnDom.setAttribute('aria-label', t('Add child'));
        this._addBtnDom.title = `${t('Add child')} (Tab)`;
        this._addBtnDom.textContent = '+';
        this.containEl.appendChild(this._addBtnDom);
    }

    refreshIcons(){
        const icons = normalizeNodeIcons(this.data.icons);
        if (icons) this.data.icons = icons;
        else delete this.data.icons;
        this.containEl.classList.toggle('mm-node-has-icons', !!icons?.length);
        if (!this._iconsDom) return;
        this._iconsDom.innerHTML = '';
        this._iconsDom.hidden = !icons?.length;
        if (!icons?.length) return;
        for (const entry of icons) {
            const span = document.createElement('span');
            span.classList.add('mm-node-icon');
            span.dataset.iconId = entry.id;
            span.innerHTML = renderIconSvg(entry);
            this._iconsDom.appendChild(span);
        }
    }

    setIcons(icons?: NodeIconEntry[]){
        const clean = normalizeNodeIcons(icons);
        if (clean) this.data.icons = clean;
        else delete this.data.icons;
        this.refreshIcons();
        this.refreshBox();
    }

    setRaw(raw: boolean){
        if (raw) this.data.raw = true;
        else delete this.data.raw;
        this.containEl.classList.toggle('mm-node-raw', !!raw);
    }

    parseText(){
        MarkdownRenderer.renderMarkdown( this.data.text ,this.contentEl,this.mindmap.path||"",null).then(()=>{
            if (typeof enhanceInlineCodeCopy === 'function') enhanceInlineCodeCopy(this.contentEl);
            if (this.data.stylePreset || this.data.nodeStyle || Object.keys(this.mindmap?.setting?.defaultNodeStyle || {}).length) applyNodeStyle(this, this.mindmap?.setting?.nodeStylePresets || [], this.mindmap?.setting?.defaultNodeStyle);
            this.data.mdText = this.contentEl.innerHTML;
            this.refreshBox();
            this.mindmap&&this.mindmap.emit('initNode',{});
            this._delay();
        });

    }

    private _editImages?: { mode: 'split' | 'raw'; embeds: string[]; position: 'above' | 'below' };
    private _editImageStrip?: HTMLElement;

    resolveImageUrl(target: string): string {
        const clean = String(target || '').trim();
        if (!clean) return '';
        if (/^(https?:|data:|app:|capacitor:|file:)/i.test(clean)) return clean;
        const app = this.mindmap?.view?.app;
        if (!app) return '';
        const parsed = parseLinktext(clean);
        const candidates = [parsed.path];
        try {
            const decoded = decodeURI(parsed.path);
            if (decoded && decoded !== parsed.path) candidates.push(decoded);
        } catch (_) {}
        for (const candidate of candidates) {
            let file: any = app.metadataCache?.getFirstLinkpathDest?.(candidate, this.mindmap.path || '');
            if (!file && candidate) {
                file = app.vault?.getAbstractFileByPath?.(normalizePath(candidate));
            }
            if (file && file.extension !== 'md' && typeof app.vault?.getResourcePath === 'function') {
                return app.vault.getResourcePath(file);
            }
        }
        return '';
    }

    isEditImageTarget(target: EventTarget | null): boolean {
        return !!this._editImageStrip && !!target && this._editImageStrip.contains(target as Node);
    }

    getEditFullText(): string {
        const raw = this.contentEl.innerText.replace(/\r\n?/g, '\n');
        if (this._editImages && this._editImages.mode === 'split') {
            return combineEditedNodeText(this._editImages.embeds, raw, this._editImages.position);
        }
        return raw.trim() || '';
    }

    private clearEditImageStrip() {
        this._editImageStrip?.remove();
        this._editImageStrip = undefined;
        this.containEl?.classList?.remove?.('mm-edit-has-images');
        this.contentEl?.removeAttribute?.('data-placeholder');
    }

    private renderEditImageStrip() {
        this.clearEditImageStrip();
        if (!this._editImages || !this._editImages.embeds.length) return;
        const doc = this.containEl.ownerDocument || document;
        const strip = doc.createElement('div');
        strip.className = 'mm-node-edit-images';
        strip.setAttribute('contenteditable', 'false');
        this._editImages.embeds.forEach((embed, idx) => {
            const parsed = findMarkdownImages(embed)[0];
            const item = doc.createElement('div');
            item.className = 'mm-edit-img-item';
            const src = parsed ? this.resolveImageUrl(parsed.target) : '';
            if (src) {
                const img = doc.createElement('img');
                img.src = src;
                img.alt = parsed?.alt || parsed?.target || '';
                img.setAttribute('draggable', 'false');
                if (parsed?.width) {
                    img.style.width = `${parsed.width}px`;
                    img.style.height = 'auto';
                    img.style.maxWidth = 'none';
                } else {
                    img.style.width = '';
                    img.style.height = 'auto';
                    img.style.maxWidth = `${IMAGE_DEFAULT_MAX_WIDTH}px`;
                    img.style.maxHeight = '260px';
                    img.style.objectFit = 'contain';
                }
                const onLoad = () => {
                    this.clearCacheData();
                    this.refreshBox();
                    this.mindmap?.emit('renderEditNode', {});
                };
                img.onload = onLoad;
                img.onerror = onLoad;
                img.title = t('View image');
                img.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
                img.addEventListener('click', e => {
                    e.preventDefault(); e.stopPropagation();
                    this.mindmap?.openImageLightbox?.(img);
                });
                item.appendChild(img);
            } else {
                const fallback = doc.createElement('span');
                fallback.className = 'mm-edit-img-fallback';
                fallback.textContent = parsed?.target || embed;
                item.appendChild(fallback);
            }
            if (this._editImages?.mode === 'split') {
                const removeBtn = doc.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'mm-edit-img-remove';
                removeBtn.textContent = '×';
                removeBtn.title = t('Remove image');
                removeBtn.setAttribute('aria-label', t('Remove image'));
                removeBtn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
                removeBtn.addEventListener('click', e => {
                    e.preventDefault(); e.stopPropagation();
                    if (!this._editImages) return;
                    this._editImages.embeds.splice(idx, 1);
                    if (!this._editImages.embeds.length) this._editImages = undefined;
                    this.renderEditImageStrip();
                    this.clearCacheData();
                    this.refreshBox();
                    this.mindmap?.emit('renderEditNode', {});
                    this.contentEl.focus();
                });
                item.appendChild(removeBtn);
            }
            strip.appendChild(item);
        });
        if (this._editImages.position === 'below') {
            this.contentEl.insertAdjacentElement('afterend', strip);
        } else {
            this.contentEl.insertAdjacentElement('beforebegin', strip);
        }
        this._editImageStrip = strip;
        this.containEl?.classList?.add?.('mm-edit-has-images');
        this.contentEl.setAttribute('data-placeholder', t('Continue adding text...'));
    }

    appendPastedImagesInEdit(embeds: string[]) {
        if (!this.data.isEdit || !embeds.length) return;
        const body = this.contentEl.innerText.replace(/\r\n?/g, '\n');
        if (!this._editImages) {
            const position = body.trim().length > 0 ? 'below' : 'above';
            this._editImages = { mode: 'split', embeds: [...embeds], position };
        } else if (this._editImages.mode === 'split') {
            this._editImages.embeds.push(...embeds);
        } else {
            const suffix = embeds.join('\n');
            this.contentEl.innerText = body.trim() ? `${body.replace(/\n+$/, '')}\n${suffix}` : suffix;
            this._editImages.embeds.push(...embeds);
        }
        this.renderEditImageStrip();
        this.clearCacheData();
        this.refreshBox();
        this.mindmap?.emit('renderEditNode', {});
        this.contentEl.focus();
        keepLastIndex(this.contentEl);
    }

    hydrateRenderedImages() {
        if (typeof this.contentEl?.querySelectorAll !== 'function') return;
        const doc = this.contentEl.ownerDocument || document;
        const embeds = Array.from(this.contentEl.querySelectorAll('.internal-embed')) as HTMLElement[];
        embeds.forEach((el) => {
            if (el.querySelector('img') || el.querySelector('.markdown-embed')) return;
            const src = el.getAttribute('src');
            if (typeof src !== 'string') return;
            const url = this.resolveImageUrl(src);
            if (!url) return;
            el.textContent = '';
            const img = doc.createElement('img');
            img.src = url;
            if (el.hasAttribute('width')) img.setAttribute('width', el.getAttribute('width')!);
            if (el.hasAttribute('alt')) img.setAttribute('alt', el.getAttribute('alt')!);
            el.appendChild(img);
            el.classList.add('image-embed', 'is-loaded');
        });

        const parsedImages = findMarkdownImages(this.data.text);
        const imgs = Array.from(this.contentEl.querySelectorAll('img')).filter(
            (img) => !img.closest('.markdown-embed')
        ) as HTMLImageElement[];

        let needsRelayout = false;
        imgs.forEach((img, idx) => {
            img.setAttribute('draggable', 'false');
            const parsed = parsedImages[idx];
            const embedParent = img.parentElement?.classList?.contains('internal-embed') ? img.parentElement : null;
            const width =
                parsed?.width ||
                parseImageWidth(embedParent?.getAttribute?.('width')) ||
                parseImageWidth(img.getAttribute('width')) ||
                parseImageWidth(img.getAttribute('alt'));
            if (width) {
                img.style.width = `${width}px`;
                img.style.height = 'auto';
                img.style.maxWidth = 'none';
            } else {
                img.style.removeProperty('width');
                img.style.height = 'auto';
                img.style.maxWidth = `${IMAGE_DEFAULT_MAX_WIDTH}px`;
            }

            let wrap = img.closest('.mm-img-wrap') as HTMLElement | null;
            if (!wrap) {
                if (embedParent) {
                    wrap = embedParent;
                    wrap.classList.add('mm-img-wrap');
                } else {
                    wrap = doc.createElement('span');
                    wrap.className = 'mm-img-wrap';
                    img.parentNode?.insertBefore(wrap, img);
                    wrap.appendChild(img);
                }
            }
            wrap.dataset.mmImgIndex = String(idx);
            if (!wrap.querySelector('.mm-img-zoom-btn')) {
                const zoomBtn = doc.createElement('button');
                zoomBtn.type = 'button';
                zoomBtn.className = 'mm-img-zoom-btn';
                zoomBtn.title = t('View image');
                zoomBtn.setAttribute('aria-label', t('View image'));
                zoomBtn.innerHTML =
                    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                    '<path d="M12.5 3.5H16.5V7.5M16.5 3.5L11.5 8.5M7.5 16.5H3.5V12.5M3.5 16.5L8.5 11.5"/></svg>';
                wrap.appendChild(zoomBtn);
            }
            if (!wrap.querySelector('.mm-img-resize-handle')) {
                const handle = doc.createElement('span');
                handle.className = 'mm-img-resize-handle';
                handle.dataset.mmImgIndex = String(idx);
                handle.title = t('Drag to resize image; double-click to reset');
                const badge = doc.createElement('span');
                badge.className = 'mm-img-size-badge';
                wrap.append(handle, badge);
            } else {
                const handle = wrap.querySelector('.mm-img-resize-handle') as HTMLElement | null;
                if (handle) handle.dataset.mmImgIndex = String(idx);
            }

            if (!img.dataset.mmImgBound) {
                img.dataset.mmImgBound = '1';
                const onLoad = () => {
                    this.clearCacheData();
                    this.refreshBox();
                    this.mindmap && this.mindmap.emit('renderEditNode', {});
                };
                img.onload = onLoad;
                img.onerror = onLoad;
                if (img.complete && img.naturalWidth > 0) needsRelayout = true;
            }
        });
        if (needsRelayout) {
            this.clearCacheData();
            this.refreshBox();
            this.mindmap && this.mindmap.emit('renderEditNode', {});
        }
    }

    _delay(){
           //parse md
           this.contentEl.findAll(".internal-embed").forEach(async (el) => {
            const src = el.getAttribute("src");
            if(typeof src ==='string'){
                var pathObj=parseLinktext(src);
                var fileData ='';
               if(this.mindmap&&this.mindmap.view){
                    var f = this.mindmap.view.app.metadataCache.getFirstLinkpathDest(pathObj.path,this.mindmap.path);
                    if(f instanceof TFile&&f.extension ==='md'){
                         fileData = await this.mindmap.view.app.vault.adapter.read(f.path);
                         var markdownEmbed = document.createElement('div');
                         markdownEmbed.classList.add('markdown-embed');
                        //  var  markdownHead = document.createElement('div');
                        //  markdownHead.classList.add('markdown-embed-title');
                        //  markdownHead.innerText=f.basename;
                         markdownEmbed.setAttribute('data-name',f.path);
                         var markdownContent = document.createElement('div');
                         markdownContent.classList.add('markdown-embed-content');
                         var markdownPreview = document.createElement('div');
                         markdownPreview.classList.add('markdown-preview-view');
                         markdownContent.appendChild(markdownPreview);
                         var markdownLink = document.createElement('div');
                         markdownLink.classList.add('markdown-embed-link');
                         markdownLink.setAttribute('aria-label','Open link');
                         markdownLink.innerHTML = `<a data-href="${src}" href="${src}" class="internal-link" target="_blank" rel="noopener"><svg viewBox="0 0 100 100" class="link" width="20" height="20"><path fill="currentColor" stroke="currentColor" d="M74,8c-4.8,0-9.3,1.9-12.7,5.3l-10,10c-2.9,2.9-4.7,6.6-5.1,10.6C46,34.6,46,35.3,46,36c0,2.7,0.6,5.4,1.8,7.8l3.1-3.1 C50.3,39.2,50,37.6,50,36c0-3.7,1.5-7.3,4.1-9.9l10-10c2.6-2.6,6.2-4.1,9.9-4.1s7.3,1.5,9.9,4.1c2.6,2.6,4.1,6.2,4.1,9.9 s-1.5,7.3-4.1,9.9l-10,10C71.3,48.5,67.7,50,64,50c-1.6,0-3.2-0.3-4.7-0.8l-3.1,3.1c2.4,1.1,5,1.8,7.8,1.8c4.8,0,9.3-1.9,12.7-5.3 l10-10C90.1,35.3,92,30.8,92,26s-1.9-9.3-5.3-12.7C83.3,9.9,78.8,8,74,8L74,8z M62,36c-0.5,0-1,0.2-1.4,0.6l-24,24 c-0.5,0.5-0.7,1.2-0.6,1.9c0.2,0.7,0.7,1.2,1.4,1.4c0.7,0.2,1.4,0,1.9-0.6l24-24c0.6-0.6,0.8-1.5,0.4-2.2C63.5,36.4,62.8,36,62,36 z M36,46c-4.8,0-9.3,1.9-12.7,5.3l-10,10c-3.1,3.1-5,7.2-5.2,11.6c0,0.4,0,0.8,0,1.2c0,4.8,1.9,9.3,5.3,12.7 C16.7,90.1,21.2,92,26,92s9.3-1.9,12.7-5.3l10-10C52.1,73.3,54,68.8,54,64c0-2.7-0.6-5.4-1.8-7.8l-3.1,3.1 c0.5,1.5,0.8,3.1,0.8,4.7c0,3.7-1.5,7.3-4.1,9.9l-10,10C33.3,86.5,29.7,88,26,88s-7.3-1.5-9.9-4.1S12,77.7,12,74 c0-3.7,1.5-7.3,4.1-9.9l10-10c2.6-2.6,6.2-4.1,9.9-4.1c1.6,0,3.2,0.3,4.7,0.8l3.1-3.1C41.4,46.6,38.7,46,36,46L36,46z"></path></svg></a>`

                         el.appendChild(markdownEmbed);
                        //  markdownEmbed.appendChild(markdownHead);
                         markdownEmbed.appendChild(markdownContent);
                         markdownEmbed.appendChild(markdownLink);

                        if(pathObj.subpath){
                            var metacache = this.mindmap.view.app.metadataCache.getFileCache(f);
                            var t=resolveSubpath(metacache,pathObj.subpath);
                         //   console.log(t);
                            if(t&&t.start&&t.end){
                              var md =fileData.substring(t.start.offset,t.end.offset);
                             // console.log(md)
                            }else if(t&&t.start&&!t.end){
                                var md = fileData.substr(t.start.offset);
                            }else{
                                var md = fileData||'';
                            }
                        }else{
                            var md=fileData||'';
                        }

                        if(md){
                            MarkdownRenderer.renderMarkdown(md,markdownPreview,this.mindmap.path||"",null).then(()=>{
                               // this.data.mdText = this.editDom.innerHTML;
                                this.refreshBox();
                                //this._delay();
                                this.mindmap&&this.mindmap.emit('renderEditNode',{node:this});
                            });
                        }

                    }
               }
            }
          });
         // Hydrate image embeds & resize handles immediately, then run a fallback pass for async embeds/code/mathjax
         this.hydrateRenderedImages();
         setTimeout(()=>{
            if (this.data.isEdit) return;
            this.hydrateRenderedImages();

            //Possible causes of delay,code mathjax
            var dom =this.contentEl.querySelector('code')|| this.contentEl.querySelector('.MathJax');
            if(dom){
                setTimeout(()=>{
                    this.clearCacheData();
                    this.refreshBox();
                    this.mindmap&&this.mindmap.emit('renderEditNode',{});
                },100);
            }
         },100)
    }

    select(preserveSelection = false){
        if (!preserveSelection && this.mindmap?.setSelectedNodes) {
            this.mindmap.setSelectedNodes([this], this);
            return;
        }
        this.isSelect = true;
        this.containEl.setAttribute('draggable','true');
        //if(this.mindmap.view.plugin.settings.focusOnMove) {
            this.containEl.focus(); // set the dom to be focused
        //}
        Object.assign(window,{
            myNode:this
        });
        if(!this.containEl.classList.contains('mm-node-select')){
            this.containEl.classList.add('mm-node-select')
        }
        this.mindmap.selectNode=this;
    }

    unSelect(){
        this.isSelect = false;
        this.containEl.setAttribute('draggable','false');
        if(this.containEl.classList.contains('mm-node-select')){
            this.containEl.classList.remove('mm-node-select')
        }
    }

    edit(){
        this.clearEditImageStrip();
        this.contentEl.innerText='';
        this._oldText = this.data.text;
        const split = splitNodeTextForEdit(this.data.text);
        if (split.images.length) {
            this._editImages = { mode: split.mode, embeds: split.images.map(m => m.raw), position: split.position };
            this.contentEl.innerText = split.bodyText;
            this.renderEditImageStrip();
        } else {
            this._editImages = undefined;
            this.contentEl.innerText = this.data.text;
        }
        this.containEl.setAttribute('draggable', 'false');
        this.contentEl.setAttribute('contentEditable','true');
        this.contentEl.focus();
        this.mindmap.editNode = this;
        this.data.isEdit = true;
        keepLastIndex(this.contentEl);

        if (this.contentEl.innerText == t('Sub title')) {
            this.selectText();
        }

        if(!this.containEl.classList.contains('mm-edit-node')){
            this.containEl.classList.add('mm-edit-node')
        }
        if (this._editImages) {
            this.clearCacheData();
            this.refreshBox();
            this.mindmap.emit('renderEditNode', {});
        }
        this.mindmap.emit('editStateChange', { editing: true, node: this });
        this.mindmap.emit('toolbarChange');
    }

    selectText() {
        var text = this.contentEl;
        // if (document.body.createTextRange) {
        //     var range = document.body.createTextRange();
        //     range.moveToElementText(text);
        //     range.select();
        // }
        if (window.getSelection) {
            var selection = window.getSelection();
            var range = document.createRange();
            range.selectNodeContents(text);
            selection.removeAllRanges();
            selection.addRange(range);
        }
    }


    insertText(i_str_1: string) {
        // Replace regular spaces with non-breaking spaces
        const formattedText = i_str_1.replace(/ /g, '\u00A0');

        // Get selection and Create new text
        let l_selection = window.getSelection();
        let l_selectedText = l_selection.toString();

        l_selectedText = formattedText+l_selectedText;

        // Create a new selection range
        let range = l_selection.getRangeAt(0);
        range.deleteContents();
        let textNode = document.createTextNode(l_selectedText);
        range.insertNode(textNode);

        // Unselect modified text
        // l_selection.removeAllRanges();
        // Move the cursor to the end of the inserted text
        // range.setStartAfter(textNode);
        // range.setEndAfter(textNode);

        // Clear the selection and apply the cursor at the end
        l_selection.removeAllRanges();
        l_selection.addRange(range);
    }


    setSelectedText(i_str_1: string, i_str_2: string, i_check: boolean, i_set_as_suffix:boolean, i_select_str: boolean) {
        let l_str_len = i_str_1.length

        // Get selection and Create new text
        let l_selection = window.getSelection();
        let l_selectedText = l_selection.toString();

        // Remove leading space(s)
        let l_leadingSpace = false;
        while (l_selectedText.substring(0,1) == " ") {
            l_selectedText = l_selectedText.substring(1);
            l_leadingSpace = true;
        }

        // Remove trailing space(s)
        let l_trailingSpace = false;
        while (l_selectedText.substring(l_selectedText.length-1) == " ") {
            l_selectedText = l_selectedText.substring(0,l_selectedText.length-1);
            l_trailingSpace = true;
        }

        if(i_check)
        {// Check in case the pre-/suf-fix must be substracted
            if( (l_selectedText.substring(0,l_str_len) == i_str_1)  ||
                (l_selectedText.substring(0,l_str_len) == i_str_2)  )
            {// Prefix must be substracted, bold first
                l_selectedText = l_selectedText.substring(l_str_len); // Remove leading prefix

                if( (l_selectedText.substring(l_selectedText.length-l_str_len) == i_str_1)  ||
                    (l_selectedText.substring(l_selectedText.length-l_str_len) == i_str_2)  )
                {// Suffix must be substracted
                    l_selectedText = l_selectedText.substring(0,l_selectedText.length-l_str_len);
                }
                // else: no trailing prefix
            }
            else if(    (l_selectedText.substring(1,1+l_str_len) == i_str_1)    ||
                        (l_selectedText.substring(1,1+l_str_len) == i_str_2)    )
            {// Prefix must be substracted, italic (?) first
                l_selectedText = l_selectedText[0] + l_selectedText.substring(1+l_str_len); // Remove prefix

                if( (l_selectedText.slice(-l_str_len-1, -1) == i_str_1)   ||
                    (l_selectedText.slice(-l_str_len-1, -1) == i_str_2)   )
                {// Suffix must be substracted
                    l_selectedText = l_selectedText.substring(0,l_selectedText.length-1-l_str_len) +
                        l_selectedText.slice(-1);
                }
                // else: no trailing prefix
            }
            else if(    (l_selectedText.substring(2,2+l_str_len) == i_str_1)  ||
                        (l_selectedText.substring(2,2+l_str_len) == i_str_2)  )
            {// Prefix must be substracted, highlight (?) first
                l_selectedText = l_selectedText.substring(0,l_str_len) + l_selectedText.substring(4); // Remove prefix

                if( (l_selectedText.slice(-2, -2-l_str_len) == i_str_1) ||
                    (l_selectedText.slice(-2, -2-l_str_len) == i_str_2) )
                {// Suffix must be substracted
                    l_selectedText = l_selectedText.substring(0,l_selectedText.length-2-l_str_len) +
                    l_selectedText.slice(-2);
                }
                // else: no trailing prefix
            }
            else {// No pre-/suf-fix: add it
                l_selectedText = i_str_1+l_selectedText;
                if(i_set_as_suffix)
                {   l_selectedText = l_selectedText+i_str_1; }
            }
        }
        else {// No need to check: add the string
            l_selectedText = i_str_1+l_selectedText;
            if(i_set_as_suffix)
            {   l_selectedText = l_selectedText+i_str_1; }
        }

        // Add a leading/trailing space if needed
        if (l_leadingSpace) {
            l_selectedText = (" "+l_selectedText);
        }
        if (l_trailingSpace) {
            l_selectedText = (l_selectedText+" ");
        }


        // Create a new selection range
        let range = l_selection.getRangeAt(0);
        range.deleteContents();
        let textNode = document.createTextNode(l_selectedText);
        range.insertNode(textNode);

        if (!i_select_str) {
            // Unselect modified text
            // l_selection.removeAllRanges();
            // Move the cursor to the end of the inserted text
            range.setStartAfter(textNode);
            range.setEndAfter(textNode);

            // Clear the selection and apply the cursor at the end
            l_selection.removeAllRanges();
            l_selection.addRange(range);
        }
    }


    setSelectedText_italic() {
        // Get selection and Create new text
        let l_selection = window.getSelection();
        let l_selectedText = l_selection.toString();

        // Remove leading space(s)
        let l_leadingSpace = false;
        while (l_selectedText.substring(0,1) == " ") {
            l_selectedText = l_selectedText.substring(1);
            l_leadingSpace = true;
        }

        // Remove trailing space(s)
        let l_trailingSpace = false;
        while (l_selectedText.substring(l_selectedText.length-1) == " ") {
            l_selectedText = l_selectedText.substring(0,l_selectedText.length-1);
            l_trailingSpace = true;
        }

        {// Check in case the pre-/suf-fix must be substracted
            if( (   (   (l_selectedText.substring(0,1)=="*")   ||
                        (l_selectedText.substring(0,1)=="_")    )   &&
                    (l_selectedText.substring(0,2)!="**")           &&
                    (l_selectedText.substring(0,2)!="__")           )   ||
                (l_selectedText.substring(0,3)=="***")                  ||
                (l_selectedText.substring(0,3)=="_**")                  ||
                (l_selectedText.substring(0,3)=="__*")                  ||
                (l_selectedText.substring(0,3)=="___")                  ||
                (l_selectedText.substring(0,3)=="**_")                  ||
                (l_selectedText.substring(0,3)=="*__")                  )
            {// Already italic
                if(l_selectedText.slice(0, 3).includes("_")) {
                    // Replace only the first "_" in the first 3 chars (that make the italic)
                    l_selectedText = l_selectedText.slice(0, 3).replace('_', '') + l_selectedText.slice(3);
                    // Replace only the first "_" in the LAST 3 chars (that make the italic)
                    l_selectedText = l_selectedText.slice(0, -3) + l_selectedText.slice(-3).replace('_', '');
                }
                else{// A "*" is making the italic
                    l_selectedText = l_selectedText.slice(0, 3).replace('*', '') + l_selectedText.slice(3);
                    l_selectedText = l_selectedText.slice(0, -3) + l_selectedText.slice(-3).replace('*', '');
                }
            }
            else {// No pre-/suf-fix: add it
                l_selectedText = "_"+l_selectedText+"_";
                // Used to use "*" to allow bold/italic change in whatever order
                // However "***" is not displayed as bold + italic, so use _ for italic and * for bold
            }
        }

        // Add a leading/trailing space if needed
        if (l_leadingSpace) {
            l_selectedText = (" "+l_selectedText);
        }
        if (l_trailingSpace) {
            l_selectedText = (l_selectedText+" ");
        }

        // Create a new selection range
        let range = l_selection.getRangeAt(0);
        range.deleteContents();
        let textNode = document.createTextNode(l_selectedText);
        range.insertNode(textNode);

        // Unselect modified text
        //selection.removeAllRanges();
    }


    cancelEdit(){
        console.log("CancelEdit");
        var text = this.getEditFullText();
        this.clearEditImageStrip();
        this._editImages = undefined;
        this.data.text = text;
        this.contentEl.innerText = '';

        MarkdownRenderer.renderMarkdown(text,this.contentEl,this.mindmap.path||"",null).then(()=>{
            if (typeof enhanceInlineCodeCopy === 'function') enhanceInlineCodeCopy(this.contentEl);
            this.data.mdText = this.contentEl.innerHTML;
            this.hydrateRenderedImages();
            this.clearCacheData();
            this.refreshBox();
            this.mindmap?.emit('renderEditNode', {});
            this._delay();
        });

        if(text != this._oldText){
            this.mindmap.execute('changeNodeText',{
                node:this,
                text,
                oldText:this._oldText
            });
         }

        this.contentEl.setAttribute('contentEditable','false');
        this.containEl.setAttribute('draggable', this.isSelect ? 'true' : 'false');
        this.data.isEdit = false;
        if (this.mindmap.editNode === this) this.mindmap.editNode = null;

        if(this.containEl.classList.contains('mm-edit-node')){
            this.containEl.classList.remove('mm-edit-node')
        }
        this.mindmap.emit('editStateChange', { editing: false, node: this });
        this.mindmap.emit('toolbarChange');

    }

    getLevel() {
        var level = 0, parent = this.parent;

        if(!this.data.isRoot){
            level++;
            while (parent && !parent.data.isRoot) {
                level++;
                parent = parent.parent;
            }
        }
        return level;
    }


    getIndex() {
        var l_index = 0;
        if(!this.data.isRoot)
        { l_index = this.parent.children.indexOf(this); }
        return l_index;
    }


    getChildren(){
        return this.children;
    }

    setPosition(x:number,y:number){
        this.box.x=x;
        this.box.y=y;
        this.containEl.style.left = x + 'px';
        this.containEl.style.top = y + 'px';
    }

    getPosition(){
        return {
            x:this.box.x,
            y:this.box.y
        }
    }

    getDimensions(){
        return {
            x:this.box.width,
            y:this.box.height
        }
    }

    move(dx:number, dy:number) {
        var p = this.getPosition();
        this.setPosition(p.x + dx, p.y + dy);
    }

    getData(){
        return JSON.parse(JSON.stringify(this.data))
    }

    refreshBox(){
        this.box = this.getDomBox();
    }

    getBox(){
        return {...{},...this.box};
    }

    getCBox(){
        return {...{},...this.box};
    }

    getDomBox(){
        var t = parseInt(this.containEl.style.top);
        var l = parseInt(this.containEl.style.left);
        var w = Math.ceil(this.contentEl.offsetWidth);
        var h = Math.ceil(this.contentEl.offsetHeight);
        if (this._editImageStrip) {
            const cw = Math.ceil(this.containEl.offsetWidth || 0);
            const ch = Math.ceil(this.containEl.offsetHeight || 0);
            if (cw > w) w = cw;
            if (ch > h) h = ch;
        }

        return {
            x: l,
            y: t,
            width: w,
            height: h,
            th:0,
            bh:0
        }
    }

    getShowNodeList(){
        var list = [];
        (function getList(node:Node) {
            if (node.isShow()) {
                list.push(node);
            }
            node.children.forEach((n) => {
                getList(n);
            });
        })(this);

        return list;
    }

    getSiblings() {
        if (this.parent) {
            return this.parent.children.filter(item => item != this);
        } else {
            return [];
        }
    }


    getPreviousSibling() {
        var returnedNode = (this as Node);

        if (this.parent) {
            var searchedIdx = this.getIndex()-1;
            if(searchedIdx < 0)
            {// This is the first sibling -> return the last one.
                searchedIdx = this.parent.children.length-1;
            }
            // else: searchedIdx already set.

            // Search the sibling
            var sibs = this.getSiblings();
            sibs.forEach((sib) => {
                if (sib.getIndex() == searchedIdx) {
                    returnedNode = sib;
                }
                // else: not the previous sibling
            })
        }
        // else: no node to search

        return returnedNode;
    }

    getNextSibling() {
        var returnedNode = (this as Node);

        if (this.parent) {
            var searchedIdx = this.getIndex()+1;

            if(searchedIdx >= this.parent.children.length)
            {// This is the last sibling -> return the first one.
                searchedIdx = 0;
            }
            // else: searchedIdx already set.

            // Search the sibling
            var sibs = this.getSiblings();
            sibs.forEach((sib) => {
                if (sib.getIndex() == searchedIdx) {
                    returnedNode = sib;
                }
                // else: not the next sibling
            })
        }
        // else: no node to search

        return returnedNode;
    }

    getAllNextSiblings() {
        if (this.parent) {
            // Return all the next siblings
            return this.parent.children.filter(item => item.getIndex() > this.getIndex());
        } else {
            return [];
        }
    }


    getFirstSibling() {
        var returnedNode = (this as Node);
        var searchedIdx = 0;

        // Search the sibling
        var sibs = this.getSiblings();
        sibs.forEach((sib) => {
            if (sib.getIndex() == searchedIdx) {
                returnedNode = sib;
            }
            // else: not the next sibling
        })

        return returnedNode;
    }

    getLastSibling() {
        var returnedNode = (this as Node);
        var searchedIdx = this.parent.children.length-1;

        // Search the sibling
        var sibs = this.getSiblings();
        sibs.forEach((sib) => {
            if (sib.getIndex() == searchedIdx) {
                returnedNode = sib;
            }
            // else: not the next sibling
        })

        return returnedNode;
    }


    isLeaf() {
        return !this.children.length
    }


    isShow() {
        return !this.isHide;
    }

    show(){
        this.containEl.style.display="block";
        this.isHide=false
    }

    hide(){
        this.containEl.style.display="none";
        this.isHide=true
    }

    clearCacheData(){
        var anchor:Node = this;
        while(anchor){
            anchor.boundingRect=null;
            anchor = anchor.parent;
        }
    }

    addChild(node:Node, i?:number) {
        if (this.children.indexOf(node) == -1) {
            if (i > -1) {
                if (i > this.children.length) i = this.children.length;
                this.children.splice(i, 0, node);
            } else {
                this.children.push(node);
            }
            node.parent = this;
        }
    }

    removeChild(child:Node) {
        var index = this.children.indexOf(child);
        if (index > -1) {
            this.children.splice(index, 1);
        }
        return index;
    }

    setText(text:string) {
        this.data.text = text;
        this.contentEl.innerHTML='';
        this.parseText();
    }

    removeLineBreak() {
        var l_newText = this.data.text.replace('<br>', ' ');
        this.mindmap.execute('changeNodeText',{
            node:this,
            text:l_newText,
            oldText:this.data.text
        });
    }

    countDescendants(): number {
        let count = 0;
        const stack = this.children ? this.children.slice() : [];
        while (stack.length) {
            const current = stack.pop();
            if (!current) continue;
            count++;
            if (current.children?.length) {
                for (let i = 0; i < current.children.length; i++) stack.push(current.children[i]);
            }
        }
        return count;
    }

    updateCollapseBadge() {
        if (!this._barDom) return;
        if (!this.isExpand && this.children?.length) {
            const count = this.countDescendants();
            const label = count > 99 ? '99+' : String(count);
            this._barDom.textContent = label;
            this._barDom.dataset.count = label;
            this._barDom.classList.add('mm-bar-has-count');
        } else {
            this._barDom.textContent = '';
            delete this._barDom.dataset.count;
            this._barDom.classList.remove('mm-bar-has-count');
        }
    }

    expand(){
        if (this.virtualSource) this.mindmap.grafts?.rememberExpansion(this, true);
        this.isExpand =true;
        function show(node:Node) {
            node.show();
            node.refreshBox();
            node.boundingRect = null;
            if (node.isExpand) {
                node.children.forEach(c => {
                    show(c)
                });
            }
        };
        show(this);
        if(this.containEl.classList.contains('mm-node-collapse')){
            this.containEl.classList.remove('mm-node-collapse')
        }
        this.updateCollapseBadge();
    }

    collapse(){
        if (this.virtualSource) this.mindmap.grafts?.rememberExpansion(this, false);

        this.isExpand = false;
        function hide(node:Node) {
            node.hide();
            if (node.isExpand) {
                node.children.forEach(c => {
                    hide(c);
                });
            }
        };

        this.children.forEach((c:Node) => {
            hide(c);
        });

        if(!this.containEl.classList.contains('mm-node-collapse')){
            this.containEl.classList.add('mm-node-collapse')
        }
        this.updateCollapseBadge();
    }



}
