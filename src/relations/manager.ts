import { Menu, Notice } from 'obsidian';
import { uuid } from '../MindMapView';
import { t } from '../lang/helpers';
import { RelationData, relationsMarkdown, relationCurve } from './model';

const RELATION_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#64748b'];

export default class RelationManager {
    items: RelationData[] = []; preserved = ''; pending = ''; selected = ''; svg?: SVGGElement;
    private labelEditor?: HTMLInputElement;
    private draggingHandle?: {
        id: string;
        which: 'cp1' | 'cp2';
        startClientX: number;
        startClientY: number;
        initial: { dx: number; dy: number };
        before: { dx: number; dy: number } | undefined;
        scale: number;
    };
    constructor(public map: any) {}
    snapshot() { return this.items.map(link=>({...link, ...(link.cp1?{cp1:{...link.cp1}}:{}), ...(link.cp2?{cp2:{...link.cp2}}:{})})); }
    restore(links: RelationData[]) { this.items = links.map(link=>({...link, ...(link.cp1?{cp1:{...link.cp1}}:{}), ...(link.cp2?{cp2:{...link.cp2}}:{})})); this.selected=''; this.pending=''; this.syncMarkers(); }
    load(entries: RelationData[], preserved = '', original = '') {
        this.pending='';this.selected='';this.preserved=preserved;this.items=entries.map(link=>({...link, ...(link.cp1?{cp1:{...link.cp1}}:{}), ...(link.cp2?{cp2:{...link.cp2}}:{})}));
        const ids = new Map<string,number>();this.map.traverseAll((n:any)=>ids.set(n.getId(),(ids.get(n.getId())||0)+1));
        if (this.items.some(link=>ids.get(link.from)!==1 || ids.get(link.to)!==1)) { this.preserved=original || relationsMarkdown(entries);this.items=[]; }
        if (this.preserved) { const referenced=new Set<string>();entries.forEach(link=>{referenced.add(link.from);referenced.add(link.to);});this.map.traverseAll((n:any)=>{if(n.data.summaryMember||referenced.has(n.getId()))n.data.relationMember=true;});new Notice(t('Invalid relation data preserved')); }
        this.syncMarkers();this.render();
    }
    syncMarkers() {
        if (this.preserved) return;
        const ids=new Set<string>();this.items.forEach(link=>{ids.add(link.from);ids.add(link.to);});
        this.map.traverseAll((node:any)=>{if(ids.has(node.getId()))node.data.relationMember=true;else delete node.data.relationMember;});
    }
    reconcile(command?: any) {
        if (this.preserved) return;
        if (command?.name==='pasteNode' && command.data?.relations) this.items.push(...command.data.relations.map((link:RelationData)=>({...link})));
        this.items=this.items.filter(link=>this.map.getNodeById(link.from)&&this.map.getNodeById(link.to));
        if(this.pending && !this.map.getNodeById(this.pending))this.pending='';
        if(!this.items.some(link=>link.id===this.selected))this.selected='';
        this.syncMarkers();
    }
    markdown() { return this.preserved || relationsMarkdown(this.items); }
    cancel() { this.closeLabelEditor(); this.pending='';this.selected='';this.render();this.map.emit('toolbarChange'); }
    begin() {
        if (this.preserved || this.map.isComposing) return;
        this.map.grafts?.cancel();
        if(this.pending){this.cancel();return;}
        this.map.finishEditingForHistory(); const nodes=this.map.getSelectedNodes();
        if(nodes.length===2){this.create(nodes[0].getId(),nodes[1].getId());return;}
        if(nodes.length!==1)return;
        this.pending=nodes[0].getId();this.selected='';this.map.emit('toolbarChange');new Notice(t('Click the target node; click blank space or Escape to cancel'));
    }
    create(from: string, to: string) {
        this.pending='';
        from = this.map.grafts?.original(this.map.getNodeById(from))?.getId() || from;
        to = this.map.grafts?.original(this.map.getNodeById(to))?.getId() || to;
        if (this.preserved || this.map.isComposing || from===to || !this.map.getNodeById(from) || !this.map.getNodeById(to)) {this.map.emit('toolbarChange');return;}
        if(this.items.some(link=>link.from===from&&link.to===to)){new Notice(t('Relation already exists'));this.map.emit('toolbarChange');return;}
        const link={id:uuid(),from,to},manager=this;
        this.map.exec.history.execute({name:'addRelation',execute(){manager.items.push({...link});return true;},undo(){manager.items=manager.items.filter(item=>item.id!==link.id);},redo(){this.execute();}} as any);
    }
    remove() {
        if(this.preserved || this.map.isComposing)return;
        this.map.finishEditingForHistory(); const link=this.items.find(item=>item.id===this.selected);if(!link)return;
        const manager=this;
        const copy = { ...link, ...(link.cp1 ? { cp1: { ...link.cp1 } } : {}), ...(link.cp2 ? { cp2: { ...link.cp2 } } : {}) };
        this.map.exec.history.execute({name:'removeRelation',execute(){manager.items=manager.items.filter(item=>item.id!==copy.id);manager.selected='';return true;},undo(){manager.items.push({...copy});},redo(){this.execute();}} as any);
    }
    updateLink(id: string, patch: Partial<Pick<RelationData, 'label' | 'cp1' | 'cp2' | 'lineStyle' | 'arrow' | 'color'>>) {
        if (this.preserved || this.map.isComposing) return;
        const link = this.items.find(item => item.id === id);
        if (!link) return;
        const clone = (l: RelationData) => ({
            label: l.label,
            cp1: l.cp1 ? { ...l.cp1 } : undefined,
            cp2: l.cp2 ? { ...l.cp2 } : undefined,
            lineStyle: l.lineStyle,
            arrow: l.arrow,
            color: l.color
        });
        const before = clone(link);
        const after = { ...before, ...patch };
        if (after.label !== undefined && !after.label.trim()) after.label = undefined;
        if (JSON.stringify(before) === JSON.stringify(after)) return;
        const manager = this;
        const applyFields = (target: RelationData, src: ReturnType<typeof clone>) => {
            if (src.label) target.label = src.label; else delete target.label;
            if (src.cp1) target.cp1 = { ...src.cp1 }; else delete target.cp1;
            if (src.cp2) target.cp2 = { ...src.cp2 }; else delete target.cp2;
            if (src.lineStyle) target.lineStyle = src.lineStyle; else delete target.lineStyle;
            if (src.arrow) target.arrow = src.arrow; else delete target.arrow;
            if (src.color) target.color = src.color; else delete target.color;
        };
        this.map.exec.history.execute({
            name: 'updateRelation',
            execute() {
                const cur = manager.items.find(item => item.id === id);
                if (!cur) return false;
                applyFields(cur, after);
                manager.render();
                return true;
            },
            undo() {
                const cur = manager.items.find(item => item.id === id);
                if (!cur) return;
                applyFields(cur, before);
                manager.render();
            },
            redo() { this.execute(); }
        } as any);
    }
    select(id: string) {
        if(this.map.isComposing)return;
        this.map.finishEditingForHistory();this.map.clearSelectNode();this.selected=id;this.pending='';
        this.render();this.map.appEl.focus({preventScroll:true});this.map.emit('toolbarChange');
    }
    private openLabelEditor(link: RelationData, x: number, y: number) {
        this.closeLabelEditor();
        const doc = this.map.contentEL?.ownerDocument;
        if (!doc) return;
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'mm-inline-label-input';
        input.value = link.label || '';
        input.placeholder = t('Relation label');
        input.style.left = `${x - 60}px`;
        input.style.top = `${y - 14}px`;
        const commit = () => {
            if (this.labelEditor !== input) return;
            const val = input.value.trim();
            this.closeLabelEditor();
            this.updateLink(link.id, { label: val || undefined });
        };
        input.addEventListener('keydown', (e: KeyboardEvent) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            else if (e.key === 'Escape') { e.preventDefault(); this.closeLabelEditor(); }
        });
        input.addEventListener('blur', commit);
        this.map.contentEL.appendChild(input);
        this.labelEditor = input;
        input.focus();
        input.select();
    }
    private closeLabelEditor() {
        if (this.labelEditor) { this.labelEditor.remove(); this.labelEditor = undefined; }
    }
    private showContextMenu(link: RelationData, evt: MouseEvent, mid: { x: number; y: number }) {
        const app = this.map.view?.app;
        if (!app) return;
        evt.preventDefault(); evt.stopPropagation();
        this.select(link.id);
        const menu = new Menu(app);
        (menu as any).setUseNativeMenu?.(false);
        (menu as any).dom?.classList?.add('mm-pane-menu');
        menu.addItem(item => item.setTitle(t('Edit relation label')).onClick(() => this.openLabelEditor(link, mid.x, mid.y)));
        menu.addItem(item => item.setTitle(t(link.lineStyle === 'solid' ? 'Dashed line' : 'Solid line'))
            .onClick(() => this.updateLink(link.id, { lineStyle: link.lineStyle === 'solid' ? 'dashed' : 'solid' })));
        menu.addItem(item => item.setTitle(t('Arrow: end')).onClick(() => this.updateLink(link.id, { arrow: 'end' })));
        menu.addItem(item => item.setTitle(t('Arrow: both')).onClick(() => this.updateLink(link.id, { arrow: 'both' })));
        menu.addItem(item => item.setTitle(t('Arrow: none')).onClick(() => this.updateLink(link.id, { arrow: 'none' })));
        if (link.cp1 || link.cp2) {
            menu.addItem(item => item.setTitle(t('Reset curve')).onClick(() => this.updateLink(link.id, { cp1: undefined, cp2: undefined })));
        }
        menu.addSeparator();
        RELATION_COLORS.forEach(hex => {
            menu.addItem(item => item.setTitle(`${link.color === hex ? '✓ ' : ''}${t('Color')} ${hex}`)
                .onClick(() => this.updateLink(link.id, { color: hex })));
        });
        menu.addSeparator();
        menu.addItem(item => item.setTitle(t('Delete relation line')).onClick(() => this.remove()));
        menu.showAtMouseEvent(evt);
    }
    private startHandleDrag(link: RelationData, which: 'cp1' | 'cp2', evt: MouseEvent) {
        evt.preventDefault(); evt.stopPropagation();
        const doc = this.map.contentEL?.ownerDocument;
        if (!doc) return;
        const existing = link[which];
        this.draggingHandle = {
            id: link.id,
            which,
            startClientX: evt.clientX,
            startClientY: evt.clientY,
            initial: existing ? { ...existing } : { dx: 0, dy: 0 },
            before: existing ? { ...existing } : undefined,
            scale: (this.map.mindScale || 100) / 100
        };
        const onMove = (e: MouseEvent) => {
            const drag = this.draggingHandle;
            if (!drag) return;
            const cur = this.items.find(i => i.id === drag.id);
            if (!cur) return;
            cur[drag.which] = {
                dx: Math.round(drag.initial.dx + (e.clientX - drag.startClientX) / drag.scale),
                dy: Math.round(drag.initial.dy + (e.clientY - drag.startClientY) / drag.scale)
            };
            this.render();
        };
        const onUp = () => {
            doc.removeEventListener('mousemove', onMove);
            doc.removeEventListener('mouseup', onUp);
            const drag = this.draggingHandle;
            this.draggingHandle = undefined;
            if (!drag) return;
            const cur = this.items.find(i => i.id === drag.id);
            if (!cur) return;
            const next = cur[drag.which] ? { ...cur[drag.which]! } : undefined;
            // Revert before committing through history so undo restores exact prior curve.
            if (drag.before) cur[drag.which] = { ...drag.before };
            else delete cur[drag.which];
            this.updateLink(drag.id, { [drag.which]: next });
        };
        doc.addEventListener('mousemove', onMove);
        doc.addEventListener('mouseup', onUp);
    }
    render() {
        const host=this.map.contentEL?.querySelector?.('svg'),doc=this.map.contentEL?.ownerDocument;if(!host||!doc)return;
        if(!this.svg || this.svg.parentNode!==host){this.svg=doc.createElementNS('http://www.w3.org/2000/svg','g');this.svg.classList.add('mm-relations');host.appendChild(this.svg);}
        this.svg.textContent='';
        this.items.forEach(link=>{
            const from=this.map.getNodeById(link.from),to=this.map.getNodeById(link.to);
            if(!from?.isShow()||!to?.isShow())return;
            const curve=relationCurve(from.getBox(),to.getBox(),link);
            const isSelected = this.selected===link.id;
            const group=doc.createElementNS(host.namespaceURI,'g');group.setAttribute('data-relation-id',link.id);group.setAttribute('class','mm-relation'+(isSelected?' is-selected':''));
            const path=(d:string,cls:string)=>{const p=doc.createElementNS(host.namespaceURI,'path');p.setAttribute('d',d);p.setAttribute('class',cls);group.appendChild(p);return p;};
            const lineEl = path(curve.path,'mm-relation-line');
            if (link.color) lineEl.style.stroke = link.color;
            if (link.lineStyle === 'solid') lineEl.style.strokeDasharray = 'none';
            if (curve.arrow) {
                const arr = path(curve.arrow,'mm-relation-arrow');
                if (link.color) arr.style.fill = link.color;
            }
            if (curve.startArrow) {
                const sArr = path(curve.startArrow,'mm-relation-arrow');
                if (link.color) sArr.style.fill = link.color;
            }
            const hit=path(curve.path,'mm-relation-hit');hit.setAttribute('tabindex','0');hit.setAttribute('role','button');hit.setAttribute('aria-label',t('Relation line'));
            hit.addEventListener('mousedown',(e:MouseEvent)=>{e.preventDefault();e.stopPropagation();});
            hit.addEventListener('click',(e:MouseEvent)=>{e.preventDefault();e.stopPropagation();this.select(link.id);});
            hit.addEventListener('dblclick',(e:MouseEvent)=>{e.preventDefault();e.stopPropagation();this.select(link.id);this.openLabelEditor(link, curve.mid.x, curve.mid.y);});
            hit.addEventListener('contextmenu',(e:MouseEvent)=>this.showContextMenu(link, e, curve.mid));
            hit.addEventListener('keydown',(e:KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();this.select(link.id);}});

            if (link.label) {
                const labelGroup = doc.createElementNS(host.namespaceURI, 'g');
                labelGroup.setAttribute('class', 'mm-relation-label-group');
                const estW = Math.max(28, link.label.length * 10 + 16);
                const bg = doc.createElementNS(host.namespaceURI, 'rect');
                bg.setAttribute('x', String(curve.mid.x - estW / 2));
                bg.setAttribute('y', String(curve.mid.y - 10));
                bg.setAttribute('width', String(estW));
                bg.setAttribute('height', '20');
                bg.setAttribute('rx', '10');
                bg.setAttribute('class', 'mm-relation-label-bg');
                if (link.color) bg.style.stroke = link.color;
                const txt = doc.createElementNS(host.namespaceURI, 'text');
                txt.setAttribute('x', String(curve.mid.x));
                txt.setAttribute('y', String(curve.mid.y + 4));
                txt.setAttribute('text-anchor', 'middle');
                txt.setAttribute('class', 'mm-relation-label-text');
                txt.textContent = link.label;
                labelGroup.append(bg, txt);
                labelGroup.addEventListener('mousedown', (e: MouseEvent) => e.stopPropagation());
                labelGroup.addEventListener('click', (e: MouseEvent) => { e.stopPropagation(); this.select(link.id); });
                labelGroup.addEventListener('dblclick', (e: MouseEvent) => { e.stopPropagation(); this.openLabelEditor(link, curve.mid.x, curve.mid.y); });
                labelGroup.addEventListener('contextmenu', (e: MouseEvent) => this.showContextMenu(link, e, curve.mid));
                group.appendChild(labelGroup);
            }

            if (isSelected) {
                const drawTangent = (anchor: { x: number; y: number }, ctrl: { x: number; y: number }, which: 'cp1' | 'cp2') => {
                    const guide = doc.createElementNS(host.namespaceURI, 'line');
                    guide.setAttribute('x1', String(anchor.x)); guide.setAttribute('y1', String(anchor.y));
                    guide.setAttribute('x2', String(ctrl.x)); guide.setAttribute('y2', String(ctrl.y));
                    guide.setAttribute('class', 'mm-relation-guide');
                    group.appendChild(guide);
                    const dot = doc.createElementNS(host.namespaceURI, 'circle');
                    dot.setAttribute('cx', String(ctrl.x)); dot.setAttribute('cy', String(ctrl.y));
                    dot.setAttribute('r', '5');
                    dot.setAttribute('class', 'mm-relation-handle');
                    dot.addEventListener('mousedown', (e: MouseEvent) => this.startHandleDrag(link, which, e));
                    group.appendChild(dot);
                };
                drawTangent(curve.start, curve.c1, 'cp1');
                drawTangent(curve.end, curve.c2, 'cp2');
            }
            this.svg!.appendChild(group);
        });
    }
    clear(){this.closeLabelEditor();this.svg?.remove();this.svg=undefined;this.items=[];this.pending='';this.selected='';}
}
