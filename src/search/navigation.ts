import { extractSummaries } from '../summary/markdown';
import { extractRelations } from '../relations/model';
import { extractGrafts } from '../grafts/model';
import { splitPages } from '../pages/model';

export function isSearchResultState(state: any) {
    return !!state && typeof state.match?.content === 'string' && Array.isArray(state.match.matches);
}
export function linkSubpath(state: any): string {
    const path = state?.subpath;
    if (typeof path !== 'string' || !path.startsWith('#')) return '';
    const anchor = path.slice(1).trim();
    try { return decodeURIComponent(anchor); } catch { return anchor; }
}

type NavigationRequest = {line: number; content?: string} | {anchor: string};
export function searchRequest(state: any): NavigationRequest | null {
    if (!state || typeof state !== 'object') return null;
    if (isSearchResultState(state)) {
        const content=state.match.content;
        const match=state.match.matches.find((m:any)=>Array.isArray(m)&&Number.isInteger(m[0])&&Number.isInteger(m[1])&&m[0]>=0&&m[1]>=m[0]&&m[1]<=content.length);
        if(match)return {line:content.slice(0,match[0]).split('\n').length-1,content};
    }
    const anchor = linkSubpath(state);
    if (anchor) return {anchor};
    const line=state.startLoc?.line ?? state.line;
    return Number.isInteger(line)&&line>=0 ? {line,content:undefined as string|undefined} : null;
}
export function sourceNodeAtLine(raw: string, line: number, view: any): any {
    const body=view.getMdText(raw);if(!body)return null;
    const offset=raw.trimEnd().length-body.length;
    if(offset<0||raw.slice(offset,offset+body.length)!==body)return null;
    const base=raw.slice(0,offset).split('\n').length-1,global=line-base;if(global<0)return null;
    // Search results carry line numbers for the whole file; map them to their page first.
    const pages=splitPages(body).pages;
    const page=pages.find(item=>{const count=item.raw.split('\n').length;return global>=item.startLine&&global<item.startLine+count;})||pages[pages.length-1];
    if(!page)return null;
    const pageId=page.meta.id,local=global-page.startLine;
    let fence='', metadata=false;
    const masked=page.raw.split('\n').map((line:string,index:number)=>{
        const delimiter=/^\s*(`{3,}|~{3,})/.exec(line);
        if(delimiter){if(!fence)fence=delimiter[1][0];else if(delimiter[1][0]===fence)fence='';}
        const marker=!fence&&!delimiter&&(line.startsWith('<!-- mm:relations ')||line.startsWith('<!-- mm:grafts '));
        if(marker&&index===local)metadata=true;
        return marker?'':line;
    }).join('\n');
    if(metadata)return null;
    const summaries=extractSummaries(masked),main=view.mdToData(summaries.main,true);
    let found:any=null;
    const visit=(node:any,path:number[])=>{
        if(local>=node.sourceStartLine&&node.sourceStartLine>=0&&local<node.sourceEndLine)found={kind:'main',path,node,main,pageId};
        (node.children||[]).forEach((child:any,index:number)=>visit(child,[...path,index]));
    };visit(main,[]);
    if(found)return found;
    if(!summaries.raw||summaries.preserved)return null;
    const start=masked.slice(0,masked.length-summaries.raw.length).split('\n').length-1;
    if(local<start)return null;
    const entries=new Map(summaries.entries.map(item=>[item.id,item]));
    let current:any=null,entry:any=null,paths:number[][]=[],counts=new Map<string,number>();fence='';
    const lines=summaries.raw.split('\n');
    for(let index=0;index<lines.length && start+index<=local;index++){
        const text=lines[index];
        if(!fence){
            const heading=/^### .*<!-- mm:summary (\{.*\}) -->\s*$/.exec(text);
            const item=/^( *)- (.*)$/.exec(text);
            if(heading){
                try{const id=JSON.parse(heading[1]).id;entry=entries.get(id);current=entry?{kind:'summary',summaryId:id,path:[],node:entry.root,main,pageId,summaryRoot:entry.root}:null;paths=[];counts=new Map();}catch(_){current=null;}
            }else if(item&&entry){
                const depth=item[1].length/2,parent=depth?paths[depth-1]:[];
                if(!parent){current=null;continue;}
                const key=parent.join('.'),next=counts.get(key)||0;counts.set(key,next+1);
                const path=[...parent,next];paths[depth]=path;paths.length=depth+1;
                let node=entry.root;path.forEach(i=>node=node?.children[i]);
                current=node?{kind:'summary',summaryId:entry.id,path,node,main,pageId,summaryRoot:entry.root}:null;
            }else if(text.startsWith('<!-- mm:summaries:')||text==='## 概括子树区'){current=null;}
            if((heading||item)&&current){const delimiter=/^\s*(`{3,}|~{3,})/.exec(current.node.text);if(delimiter)fence=delimiter[1][0];continue;}
        }
        const delimiter=/^\s*(`{3,}|~{3,})/.exec(text);if(delimiter){if(!fence)fence=delimiter[1][0];else if(delimiter[1][0]===fence)fence='';}
    }
    return current;
}
export function sameSourceTree(a:any,b:any):boolean {
    return !!a&&!!b&&a.text===b.text&&(a.children||[]).length===(b.children||[]).length&&(a.children||[]).every((child:any,index:number)=>sameSourceTree(child,b.children[index]));
}
// Link targets are relative to the whole file, not the active page. Inspect the
// live tree for unsaved edits, and the parsed data of other pages without opening them.
export function resolveOutlineLink(view: any, anchor: string): any {
    const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase();
    const title = (value: string) => normalize(value.split('\n', 1)[0]
        .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => label || target)
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/<\/?(?:span|u|em|strong|b|i)\b[^>]*>/gi, '')
        .replace(/(\*\*|__|~~|==|\x60|\*)(.+?)\1/g, '$2'));
    const block = anchor.startsWith('^') ? anchor.slice(1) : '';
    const parts = anchor.split('#').map(title);
    const fullTitle = title(anchor);
    if (!fullTitle || anchor === '^') return null;
    type Hit = {pageId?: string; live?: any};
    const hits: Hit[] = [];
    const scan = (root: any, page: any, live: boolean) => {
        const ancestors: string[] = [];
        const stack = [{node: root, depth: 0}];
        while (stack.length) {
            const {node, depth} = stack.pop()!;
            if (node.virtualSource) continue;
            const data = live ? node.data : node;
            const id = live ? node.getId() : data.id;
            let match = id === block && !!block;
            if (!block) {
                ancestors.length = depth;
                ancestors.push(title(data.text || ''));
                // Match an explicit ancestor chain as a suffix, e.g. #方案#同步.
                const offset = ancestors.length - parts.length;
                match = ancestors[depth] === fullTitle ||
                    (offset >= 0 && parts.every((part, i) => !!part && ancestors[offset + i] === part));
            }
            if (match) hits.push({pageId: page?.meta.id, live: live ? node : undefined});
            if (hits.length > 1) return;
            for (let i = node.children.length - 1; i >= 0; i--)
                stack.push({node: node.children[i], depth: depth + 1});
        }
    };
    const scanActive = () => {
        scan(view.mindmap.root, null, true);
        for (const item of view.mindmap.summaries?.items || []) if (item.root) scan(item.root, null, true);
    };
    scanActive();
    for (const page of view.pages || []) {
        if (page.meta.id === view.activePageId || hits.length > 1) continue;
        if (block && !page.data && !page.content.includes(block)) continue;
        scan(view.pageData(page), page, false);
        for (const item of page.summaries.entries) scan(item.root, page, false);
    }
    if (!hits.length && block) {
        // Obsidian also supports a block ID on a separate continuation line.
        const line = view.app?.metadataCache?.getFileCache(view.file)?.blocks?.[block]?.position?.end?.line;
        const source = Number.isInteger(line) ? view.data.split('\n')[line]?.trimEnd() : '';
        if (source?.endsWith('^' + block)) return resolveSearchNode(view, {line});
    }
    if (hits.length !== 1) return null;
    if (hits[0].live) return hits[0].live;
    view.setActivePage(hits[0].pageId);
    // Unmarked summary children receive runtime IDs only when their page opens.
    hits.splice(0);
    scanActive();
    return hits.length === 1 ? hits[0].live : null;
}

export function resolveSearchNode(view:any,request:NonNullable<ReturnType<typeof searchRequest>>): any {
    if ('anchor' in request) return resolveOutlineLink(view, request.anchor);
    const raw=request.content ?? view.data,target=sourceNodeAtLine(raw,request.line,view);if(!target)return null;
    // A hit on another page must be shown there before the node can be selected.
    if(typeof view.setActivePage==='function'&&target.pageId&&view.activePageId&&target.pageId!==view.activePageId)view.setActivePage(target.pageId);
    const map=view.mindmap;if(!map?.root)return null;
    const stable=target.kind==='summary'||target.node.summaryMember||target.node.expanded===false;
    if(stable){const matches:any[]=[];map.traverseAll((node:any)=>{if(node.getId()===target.node.id)matches.push(node);});if(matches.length===1)return matches[0];}
    let node=target.kind==='summary'?map.summaries?.items.find((item:any)=>item.id===target.summaryId)?.root:map.root;
    const pageContent=typeof view.activePage==='function'?view.activePage()?.content:undefined;
    const currentBody=pageContent!==undefined?extractSummaries(extractRelations(pageContent).main):extractSummaries(extractRelations(extractGrafts(view.getMdText(view.data)).main).main);
    const currentTree=target.kind==='summary'?currentBody.entries.find(entry=>entry.id===target.summaryId)?.root:view.mdToData(currentBody.main,true);
    if(raw.replace(/\r\n/g,'\n')===view.data.replace(/\r\n/g,'\n')||sameSourceTree(target.kind==='summary'?target.summaryRoot:target.main,currentTree)){
        target.path.forEach((index:number)=>node=node?.children[index]);
        if(node?.data.text.trim()===target.node.text.trim())return node;
    }
    const matches:any[]=[];map.traverseAll((node:any)=>{if(!node.virtualSource&&node.data.text.trim()===target.node.text.trim())matches.push(node);});
    return matches.length===1?matches[0]:null;
}
/** Use screen rectangles so centering honors the current zoom and transform origin. */
export function centerSearchNode(map:any,node:any) {
    const viewport=map.containerEL,box=node.containEl.getBoundingClientRect(),bounds=viewport.getBoundingClientRect();
    viewport.scrollLeft+=box.left+box.width/2-(bounds.left+(viewport.clientLeft||0)+viewport.clientWidth/2);
    viewport.scrollTop+=box.top+box.height/2-(bounds.top+(viewport.clientTop||0)+viewport.clientHeight/2);
}
export class SearchNavigation {
    pending?:{request:NonNullable<ReturnType<typeof searchRequest>>;file:string};
    private cleanup:(()=>void)[]=[];
    constructor(private view:any){}
    stop(){this.cleanup.splice(0).forEach(fn=>fn());}
    clear(){this.pending=undefined;this.stop();}
    beginRender(){this.stop();if(this.pending?.file&&this.pending.file!==this.view.file?.path)this.pending=undefined;}
    receive(state:any){const request=searchRequest(state);if(!request)return;this.stop();this.pending={request,file:this.view.file?.path||''};this.flush();}
    flush(){
        const view=this.view,map=view.mindmap,pending=this.pending;
        if(!pending||!view.searchReady||!map?.root)return;
        this.pending=undefined;if(pending.file&&pending.file!==view.file?.path)return;
        if(map.isComposing)return;
        view.outline?.commit();
        map.finishEditingForHistory();
        const node=resolveSearchNode(view,pending.request);
        if(!node) {
            if ('anchor' in pending.request) view.unresolvedLink?.();
            return;
        }
        // resolveSearchNode may switch to the page that owns the hit.
        const active=view.mindmap;if(!active)return;
        active.relations?.cancel();active.textFormatMenu?.close();
        const expand=(n:any)=>{const parents:any[]=[];for(let p=n.parent;p;p=p.parent)parents.unshift(p);parents.forEach(p=>{if(!p.isExpand)p.expand();});};
        expand(node);
        if(node.data.summaryTree){const item=active.summaries?.items.find((entry:any)=>entry.id===node.data.summaryTree);item?.memberIds.forEach((id:string)=>{const member=active.getNodeById(id);if(member)expand(member);});}
        const panel=view.panel;if(panel?.element.classList.contains('mm-mobile-panel')&&!panel.element.hidden)panel.toggle();
        if (view.outline?.active) {
            active.refresh();
            active.setSelectedNodes([node], node, false);
            view.outline.reveal(node, 'center');
            return;
        }
        active.refresh();active.setSelectedNodes([node],node);centerSearchNode(active,node);
        const file=view.file?.path;
        const center=()=>{if(view.mindmap===active&&view.file?.path===file&&active.getNodeById(node.getId())===node)centerSearchNode(active,node);};
        const doc=active.appEl.ownerDocument,win=doc?.defaultView;
        if(win){const frame=win.requestAnimationFrame(center);this.cleanup.push(()=>win.cancelAnimationFrame(frame));}
        for(const delay of [120,400]){const timer=setTimeout(center,delay);this.cleanup.push(()=>clearTimeout(timer));}
        const stop=()=>this.stop();for(const event of ['pointerdown','wheel','keydown']){active.appEl.addEventListener(event,stop,true);this.cleanup.push(()=>active.appEl.removeEventListener(event,stop,true));}
    }
}
