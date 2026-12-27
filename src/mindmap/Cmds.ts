import INode from './INode'
import MindMap  from './mindmap';
import { selectionRoots, containsNode } from './selection';
import { LayoutDirection } from './layout-config';
import { normalizeNodeNote } from './node-note';
import { NodeIconEntry } from './node-icons';
import { PageThemeConfig } from './theme-config';

export abstract class Command {
    name:string;
    mind?:any;
    viewOnly = false;
    constructor(name:string) {
        this.name = name;
    }
    execute(): boolean {return false}
    undo() {}
    redo() {
        this.execute();
    }
    refresh(mind?:any){
            var m = mind||this.mind;
            if(m){
                m.emit('renderEditNode',{});
                if (!this.viewOnly) m.emit('mindMapChange',{});
            }
    }
}

export class AddNode extends Command {
    virtualParent?: INode;
    node:INode;
    parent:INode = null;
    mind:MindMap =null;
    index:number = -1;
    edit = true;
    editTimer?: ReturnType<typeof setTimeout>;
    constructor(node:INode, parent:INode, mind?:MindMap) {
        super('addNode');
        this.node = node;
        this.parent = parent;
        this.mind = mind||this.node.mindmap;
    }
    execute():boolean {
        if (this.virtualParent) this.virtualParent.expand();
        if (this.index > -1) {
            this.mind.addNode(this.node, this.parent, this.index);   //add node to position of parent children
        } else {
            this.mind.addNode(this.node, this.parent);
        }
        this.node.refreshBox();
        this.refresh();
        this.mind.clearSelectNode();
        clearTimeout(this.editTimer);
        if (!this.edit) return true;
        this.editTimer = setTimeout(()=>{
            if (this.mind.getNodeById(this.node.getId()) !== this.node) return;
            const parent = this.virtualParent && this.mind.getNodeById(this.virtualParent.getId());
            const editor = parent?.children.find(child => child.virtualSource === this.node) || this.node;
            if (this.mind.view?.outline?.active) {
                this.mind.setSelectedNodes([editor], editor, false);
                return;
            }
            editor.select();
            editor.edit();
        },0);
        return true; //exit with no error
    }

    undo() {
        clearTimeout(this.editTimer);
        var p = this.node.parent;
        this.mind.clearSelectNode();
        this.index = this.mind.removeNode(this.node);
        this.refresh();
        if (p && !p.foreign) p.select();
        else if (this.virtualParent && this.mind.getNodeById(this.virtualParent.getId())) this.virtualParent.select();
    }
}


export class RemoveNode extends Command {
    node:INode;
    parent:INode = null;
    mind:MindMap =null;
    index:number = -1;
    constructor(node:INode, mind?:MindMap) {
        super('removeNode');
        this.node = node;
        this.parent = this.node.parent||null;
        this.mind = mind||this.node.mindmap;
    }
    execute():boolean {
        if(this.node.data.isRoot == true && !this.node.data.summaryRoot){
            return false;
        }
        this.node.clearCacheData();
        this.mind.clearSelectNode();
        this.index = this.mind.removeNode(this.node);
        this.refresh();
        this.parent && this.parent.select();
        return true; //exit with no error
    }

    undo() {
        this.mind.addNode(this.node, this.parent, this.index);
        this.node.clearCacheData();
        this.node.refreshBox();
        this.mind.clearSelectNode();
        this.refresh();
        setTimeout(()=>{
            this.node.select();
        },0)
    }
}


export class ChangeNodeText extends Command {
    node:INode;
    oldText:string;
    text:string;
    isFirst:boolean;
    constructor(node:INode, oldText:string, text:string) {
        super('changeNodeText');
        this.node = node;
        this.oldText = oldText;
        this.text = text;
        this.isFirst = true;
    }
    execute():boolean {
        //if(!this.isFirst){
            this.node.setText(this.text);
        //}
        this.node.refreshBox();
        this.node.clearCacheData();
        this.refresh(this.node.mindmap);
        return true; //exit with no error
    }
    undo() {
        this.node.setText(this.oldText);
        this.node.clearCacheData();
        this.node.refreshBox();
        this.refresh(this.node.mindmap);
        this.isFirst =false;
    }
}

export class MoveNode extends Command {
    data:any={};
    node:INode;
    oldParent:INode;
    parent:INode;
    newParent?:INode;
    dropNode?:INode;
    type?:string;
    index:number = -1;
    constructor(data:any) {
        super('moveNode');
        this.data = data;
        if (this.data.type.indexOf('child') > -1) {
            this.node = this.data.node;
            this.oldParent = this.data.oldParent;
            this.parent = this.data.parent;
        } else {
            this.node = this.data.node;
            this.oldParent = this.node.parent;
            this.dropNode = this.data.dropNode;
            this.newParent = this.dropNode.parent;
            this.type = this.data.direct;
        }
    }

    execute():boolean {
        this.node.mindmap.clearSelectNode();
        if (this.data.type.indexOf('child') > -1) {
            if (this.oldParent) {
                this.index = this.oldParent.removeChild(this.node)
            }
            this.parent.addChild(this.node);
            this.node.mindmap.traverseBF((n:INode) => {
                n.boundingRect = null;
                n.stroke = ''
            }, this.node);

            this.node.clearCacheData();
            this.oldParent.clearCacheData();
            this.refresh(this.node.mindmap);
            this.node.select();
        } else {

            if (this.oldParent) {
                this.index = this.oldParent.removeChild(this.node);
            }
            this.node.mindmap.traverseBF((n:INode) => {
                n.boundingRect = null;
                n.stroke = ''
            }, this.node);

            this.oldParent.clearCacheData();
            var dropNodeIndex = this.newParent.children.indexOf(this.dropNode);

            if (this.type == 'top' || this.type == 'left') {
                this.newParent.addChild(this.node, dropNodeIndex)
            }
            else {
                this.newParent.addChild(this.node, dropNodeIndex + 1);
            }

            this.node.clearCacheData();
            this.refresh(this.node.mindmap);
            this.node.select();
        }
        return true; //exit with no error
    }

    undo() {
        this.node.mindmap.clearSelectNode();
        if (this.data.type.indexOf('child') > -1) {
            this.parent.removeChild(this.node);
            if (this.oldParent) {
                this.oldParent.addChild(this.node, this.index);
            }

            this.node.mindmap.traverseBF((n:INode) => {
                n.boundingRect = null;
                n.stroke = ''
            }, this.node);

            this.parent.clearCacheData();
            this.node.clearCacheData();
            this.refresh(this.node.mindmap);
            this.node.select();
        }
        else {
            this.newParent.removeChild(this.node);
            this.dropNode.clearCacheData();
            this.oldParent.addChild(this.node, this.index);
            this.node.clearCacheData();
            this.refresh(this.node.mindmap);
            this.node.select();
        }
    }
}


export class MovePos extends Command {
    node:INode;
    oldPos:any;
    newPos:any;
    constructor(node:INode, oldPos:any, newPos:any) {
        super('movePos');
        this.node = node;
        this.oldPos = oldPos;
        this.newPos = newPos;
    }

    execute():boolean {
        this.node.setPosition(this.newPos.x, this.newPos.y);
        this.refresh(this.node.mindmap);
        return true; //exit with no error
    }

    undo() {
        this.node.setPosition(this.oldPos.x, this.oldPos.y);
        this.refresh(this.node.mindmap);
    }
}

export class CollapseNode extends Command{
   node:INode;
   viewOnly = true;
   constructor(node:INode){
       super('collapseNOde')
       this.node = node;
       this.node.mindmap.clearSelectNode();

       this.node.refreshBox();
   }
   execute(){
       this.node.clearCacheData();
       this.node.collapse();
       this.refresh(this.node.mindmap);
       this.node.select();
       return true; //exit with no error
   }
   undo(){
    this.node.clearCacheData();
    this.node.expand();
    this.refresh(this.node.mindmap);
    this.node.select();
   }
}

export class ExpandNode extends Command{
    node:INode;
    viewOnly = true;
    constructor(node:INode){
        super('collapseNOde')
        this.node = node;
        this.node.mindmap.clearSelectNode();
        this.node.refreshBox();
    }
    execute(){
        this.node.clearCacheData();
        this.node.expand();
        this.refresh(this.node.mindmap);
        this.node.select();
        return true; //exit with no error
    }
    undo(){
     this.node.clearCacheData();
     this.node.collapse();
     this.refresh(this.node.mindmap);
     this.node.select();
    }
 }


 export class PasteNode extends Command {
    node: INode;
    data: any[];
    firstNode: INode;
    firstNodes: INode[] = [];
    wasExpanded: boolean;
    constructor(node: INode, data: any[], public virtualParent?: INode) {
        super('pasteNode');
        this.node = node;
        this.data = data;
        this.mind = node.mindmap;
        this.wasExpanded = node.isExpand;
    }

    execute(): boolean {
        this.firstNodes = [];
        if (this.virtualParent) this.virtualParent.expand();
        else if (!this.node.isExpand) this.node.expand();
        const nodes = new Map<string, INode>();
        this.data.forEach((original: any, i: number) => {
            // INode mutates its data; keep the command payload intact for redo.
            const d = JSON.parse(JSON.stringify(original));
            const n = new INode(d, this.mind);
            const parent = d.pid == null ? this.node : nodes.get(d.pid);
            if (d.pid == null) this.firstNodes.push(n);
            d.pid = parent.getId();
            this.mind.addNode(n, parent);
            nodes.set(d.id, n);
            if (i === 0) this.firstNode = n;
            n.setPosition(0, 0);
            n.refreshBox();
        });
        this.node.clearCacheData();
        this.refresh();
        return true;
    }

    undo() {
        if (this.firstNode) {
            let selected = this.mind.selectNode;
            while (selected) {
                if (this.firstNodes.indexOf(selected) >= 0) {
                    this.mind.clearSelectNode();
                    this.node.select();
                    break;
                }
                selected = selected.parent;
            }
            this.firstNodes.forEach(node => this.mind.removeNode(node));
            if (!this.wasExpanded && !this.virtualParent) this.node.collapse();
            this.node.clearCacheData();
            this.refresh();
        }
    }
}

export class RemoveNodes extends Command {
    entries: { node: INode; parent: INode; index: number }[];
    constructor(nodes: INode[]) {
        super('removeNodes');
        const roots = selectionRoots(nodes).filter(node => (!!node.parent && !node.data.isRoot) || node.data.summaryRoot);
        this.entries = roots.map(node => ({ node, parent: node.parent, index: node.parent?.children.indexOf(node) ?? -1 }));
        this.mind = roots[0]?.mindmap;
    }
    execute(): boolean {
        if (!this.entries.length) return false;
        this.mind.clearSelectNode();
        this.entries.forEach(({ node }) => this.mind.removeNode(node));
        (this.entries[0].parent || this.mind.root).select();
        this.refresh();
        return true;
    }
    undo() {
        // Original order is significant when restoring siblings to the same parent.
        this.entries.slice().sort((a, b) => a.index - b.index).forEach(({ node, parent, index }) => this.mind.addNode(node, parent, index));
        this.mind.setSelectedNodes(this.entries.map(entry => entry.node));
        this.refresh();
    }
}

export class MoveNodes extends Command {
    entries: { node: INode; parent: INode; index: number; direct: string }[];
    drop: INode;
    type: string;
    destination: INode;
    expanded: boolean;
    constructor(nodes: INode[], drop: INode, type: string) {
        super('moveNodes');
        this.drop = drop;
        this.type = type;
        const roots = selectionRoots(nodes);
        this.entries = roots.map(node => ({ node, parent: node.parent, index: node.parent?.children.indexOf(node), direct: node.direct }));
        this.destination = type.indexOf('child') >= 0 ? drop : drop.parent;
        this.expanded = this.destination?.isExpand;
        this.mind = drop.mindmap;
    }
    execute(): boolean {
        if (!this.entries.length || !this.destination || this.entries.some(({ node }) => !node.parent || containsNode(node, this.drop))) return false;
        this.mind.clearSelectNode();
        this.entries.forEach(({ node }) => this.mind.removeNode(node));
        const child = this.type.indexOf('child') >= 0;
        let index = child ? this.destination.children.length : this.destination.children.indexOf(this.drop) + (this.type === 'top' || this.type === 'left' ? 0 : 1);
        this.destination.expand();
        this.entries.forEach(({ node }) => {
            this.mind.addNode(node, this.destination, index++);
            if (child && this.type.split('-')[1]) node.direct = this.type.split('-')[1];
            this.mind.traverseBF((n: INode) => { n.boundingRect = null; n.stroke = ''; }, node);
        });
        this.mind.setSelectedNodes(this.entries.map(entry => entry.node));
        this.refresh();
        return true;
    }
    undo() {
        this.mind.clearSelectNode();
        this.entries.forEach(({ node }) => this.mind.removeNode(node));
        this.entries.slice().sort((a, b) => a.index - b.index).forEach(({ node, parent, index, direct }) => {
            this.mind.addNode(node, parent, index);
            node.direct = direct;
            this.mind.traverseBF((n: INode) => { n.boundingRect = null; n.stroke = ''; }, node);
        });
        if (!this.expanded) this.destination.collapse();
        this.mind.setSelectedNodes(this.entries.map(entry => entry.node));
        this.refresh();
    }
}

export class SetNodeNote extends Command {
    node: INode;
    oldNote?: string;
    note?: string;
    constructor(node: INode, oldNote?: string, note?: string) {
        super('setNodeNote');
        this.node = node;
        this.oldNote = normalizeNodeNote(oldNote);
        this.note = normalizeNodeNote(note);
    }
    execute(): boolean {
        if (this.oldNote === this.note) return false;
        this.node.setNote(this.note);
        this.node.mindmap?.grafts?.reconcile?.();
        this.node.mindmap?.notePopover?.syncNode(this.node);
        this.refresh(this.node.mindmap);
        return true;
    }
    undo() {
        this.node.setNote(this.oldNote);
        this.node.mindmap?.grafts?.reconcile?.();
        this.node.mindmap?.notePopover?.syncNode(this.node);
        this.refresh(this.node.mindmap);
    }
}

export class SetNodeRaw extends Command {
    node: INode;
    oldRaw: boolean;
    raw: boolean;
    constructor(node: INode, raw: boolean) {
        super('setNodeRaw');
        this.node = node;
        this.oldRaw = !!node.data.raw;
        this.raw = !!raw;
    }
    execute(): boolean {
        if (this.oldRaw === this.raw) return false;
        this.node.setRaw(this.raw);
        this.node.mindmap?.grafts?.reconcile?.();
        this.refresh(this.node.mindmap);
        return true;
    }
    undo() {
        this.node.setRaw(this.oldRaw);
        this.node.mindmap?.grafts?.reconcile?.();
        this.refresh(this.node.mindmap);
    }
}

export class SetLayoutDirect extends Command {
    mind: MindMap;
    before?: LayoutDirection;
    after?: LayoutDirection;
    constructor(mind: MindMap, before?: LayoutDirection, after?: LayoutDirection) {
        super('setLayoutDirect');
        this.mind = mind;
        this.before = before;
        this.after = after;
    }
    execute(): boolean {
        if (this.before === this.after) return false;
        this.mind.pageLayoutDirect = this.after;
        this.mind.traverseAll?.((n: INode) => { n.boundingRect = null; });
        this.refresh(this.mind);
        return true;
    }
    undo() {
        this.mind.pageLayoutDirect = this.before;
        this.mind.traverseAll?.((n: INode) => { n.boundingRect = null; });
        this.refresh(this.mind);
    }
}

export class SetNodesExpansion extends Command {
    mind: MindMap;
    viewOnly = true;
    nodes: INode[];
    expand: boolean;
    previousSelected: INode[];
    previousSelect?: INode;
    constructor(mind: MindMap, nodes: INode[], expand: boolean) {
        super(expand ? 'expandAllNodes' : 'collapseAllNodes');
        this.mind = mind;
        this.nodes = nodes;
        this.expand = expand;
        this.previousSelected = mind.getSelectedNodes().slice();
        this.previousSelect = mind.selectNode;
    }
    execute(): boolean {
        if (!this.nodes.length) return false;
        if (this.expand) {
            this.nodes.forEach(node => {
                node.clearCacheData();
                node.expand();
            });
        } else {
            for (let i = this.nodes.length - 1; i >= 0; i--) {
                const node = this.nodes[i];
                node.clearCacheData();
                node.collapse();
            }
            if (this.mind.root && !this.mind.root.isExpand) this.mind.root.expand();
            const current = this.mind.selectNode;
            if (current && !current.isShow()) {
                let target: INode = current;
                while (target && !target.isShow() && target.parent) target = target.parent;
                if (!target || !target.isShow()) target = this.mind.root;
                if (target) this.mind.setSelectedNodes([target], target, false);
            }
        }
        this.refresh(this.mind);
        return true;
    }
    undo() {
        if (this.expand) {
            for (let i = this.nodes.length - 1; i >= 0; i--) {
                const node = this.nodes[i];
                node.clearCacheData();
                node.collapse();
            }
        } else {
            this.nodes.forEach(node => {
                node.clearCacheData();
                node.expand();
            });
        }
        this.refresh(this.mind);
        const restored = this.previousSelected.filter(node => this.mind.getNodeById(node.getId()) === node && node.isShow());
        if (restored.length) {
            const primary = this.previousSelect && restored.includes(this.previousSelect) ? this.previousSelect : restored[0];
            this.mind.setSelectedNodes(restored, primary, false);
        } else if (this.mind.root) {
            this.mind.setSelectedNodes([this.mind.root], this.mind.root, false);
        }
    }
}

export class SetLevelExpansion extends Command {
    mind: MindMap;
    viewOnly = true;
    changes: Array<{ node: INode; before: boolean; after: boolean }>;
    previousSelected: INode[];
    previousSelect?: INode;
    constructor(mind: MindMap, changes: Array<{ node: INode; before: boolean; after: boolean }>) {
        super('setLevelExpansion');
        this.mind = mind;
        this.changes = changes;
        this.previousSelected = mind.getSelectedNodes().slice();
        this.previousSelect = mind.selectNode;
    }
    private applyState(useAfter: boolean) {
        for (const item of this.changes) {
            const expand = useAfter ? item.after : item.before;
            if (expand) {
                item.node.clearCacheData();
                item.node.expand();
            }
        }
        for (let i = this.changes.length - 1; i >= 0; i--) {
            const item = this.changes[i];
            const expand = useAfter ? item.after : item.before;
            if (!expand) {
                item.node.clearCacheData();
                item.node.collapse();
            }
        }
        if (this.mind.root && !this.mind.root.isExpand) this.mind.root.expand();
        // Defensive guard: ensure expanded descendants inside a collapsed ancestor never stay visible.
        const hideSubtree = (cur: INode) => {
            cur.hide?.();
            if (cur.children?.length) {
                for (let i = 0; i < cur.children.length; i++) hideSubtree(cur.children[i]);
            }
        };
        for (const item of this.changes) {
            const expand = useAfter ? item.after : item.before;
            if (!expand || typeof item.node.hide !== 'function') continue;
            let ancestor = item.node.parent;
            let hiddenByAncestor = false;
            while (ancestor) {
                if (!ancestor.isExpand) { hiddenByAncestor = true; break; }
                ancestor = ancestor.parent;
            }
            if (hiddenByAncestor) hideSubtree(item.node);
        }
        this.refresh(this.mind);
    }
    execute(): boolean {
        if (!this.changes.length) return false;
        this.applyState(true);
        const current = this.mind.selectNode;
        if (current && !current.isShow()) {
            let target: INode = current;
            while (target && !target.isShow() && target.parent) target = target.parent;
            if (!target || !target.isShow()) target = this.mind.root;
            if (target) this.mind.setSelectedNodes([target], target, false);
        }
        return true;
    }
    undo() {
        this.applyState(false);
        const restored = this.previousSelected.filter(node => this.mind.getNodeById(node.getId()) === node && node.isShow());
        if (restored.length) {
            const primary = this.previousSelect && restored.includes(this.previousSelect) ? this.previousSelect : restored[0];
            this.mind.setSelectedNodes(restored, primary, false);
        } else if (this.mind.root) {
            this.mind.setSelectedNodes([this.mind.root], this.mind.root, false);
        }
    }
}

export class InsertParentNode extends Command {
    mind: MindMap;
    parent: INode;
    wrapper: INode;
    targets: INode[];
    indices: number[];
    insertIndex: number;
    edit = true;
    private editTimer?: ReturnType<typeof setTimeout>;
    constructor(wrapper: INode, parent: INode, targets: INode[], mind: MindMap) {
        super('insertParentNode');
        this.wrapper = wrapper;
        this.parent = parent;
        this.targets = targets.slice();
        this.indices = targets.map(node => parent.children.indexOf(node));
        this.insertIndex = Math.min(...this.indices);
        this.mind = mind;
    }
    execute(): boolean {
        if (!this.targets.length || this.indices.some(i => i < 0)) return false;
        this.parent.clearCacheData();
        if (!this.parent.isExpand) this.parent.expand();
        this.wrapper.parent = this.parent;
        this.wrapper.children = [];
        this.wrapper.direct = this.targets[0].direct;
        this.wrapper.isExpand = true;
        if (this.wrapper.containEl && !this.wrapper.containEl.parentNode) {
            this.mind.contentEL.appendChild(this.wrapper.containEl);
        }
        for (const target of this.targets) {
            const idx = this.parent.children.indexOf(target);
            if (idx >= 0) this.parent.children.splice(idx, 1);
            this.wrapper.addChild(target);
        }
        const safeIdx = Math.max(0, Math.min(this.insertIndex, this.parent.children.length));
        this.parent.children.splice(safeIdx, 0, this.wrapper);
        this.mind.setSelectedNodes([this.wrapper], this.wrapper, false);
        this.mind.grafts?.reconcile?.();
        this.refresh(this.mind);
        if (this.edit) {
            clearTimeout(this.editTimer);
            this.editTimer = setTimeout(() => {
                this.editTimer = undefined;
                if (this.mind.getNodeById(this.wrapper.getId()) === this.wrapper) this.wrapper.edit();
            }, 60);
        }
        return true;
    }
    undo() {
        clearTimeout(this.editTimer);
        this.editTimer = undefined;
        if (this.wrapper.data.isEdit) this.wrapper.cancelEdit();
        this.parent.clearCacheData();
        const wrapIdx = this.parent.children.indexOf(this.wrapper);
        if (wrapIdx >= 0) this.parent.children.splice(wrapIdx, 1);
        this.wrapper.children = [];
        this.wrapper.parent = null;
        this.wrapper.containEl?.remove();
        // Re-insert targets in ascending original index order
        const pairs = this.targets.map((node, i) => ({ node, idx: this.indices[i] })).sort((a, b) => a.idx - b.idx);
        for (const { node, idx } of pairs) {
            node.parent = this.parent;
            const pos = Math.max(0, Math.min(idx, this.parent.children.length));
            this.parent.children.splice(pos, 0, node);
        }
        this.mind.setSelectedNodes(this.targets, this.targets[0], false);
        this.mind.grafts?.reconcile?.();
        this.refresh(this.mind);
    }
}

export class ReorderSiblingNode extends Command {
    mind: MindMap;
    node: INode;
    parent: INode;
    fromIndex: number;
    toIndex: number;
    constructor(node: INode, delta: number, mind: MindMap) {
        super('reorderSiblingNode');
        this.node = node;
        this.parent = node.parent;
        this.mind = mind;
        this.fromIndex = this.parent ? this.parent.children.indexOf(node) : -1;
        this.toIndex = this.fromIndex + delta;
    }
    private move(from: number, to: number) {
        this.parent.clearCacheData();
        const [item] = this.parent.children.splice(from, 1);
        this.parent.children.splice(to, 0, item);
        this.mind.setSelectedNodes([this.node], this.node, false);
        this.mind.grafts?.reconcile?.();
        this.refresh(this.mind);
    }
    execute(): boolean {
        if (!this.parent || this.fromIndex < 0 || this.toIndex < 0 || this.toIndex >= this.parent.children.length || this.fromIndex === this.toIndex) {
            return false;
        }
        this.move(this.fromIndex, this.toIndex);
        return true;
    }
    undo() {
        if (!this.parent) return;
        this.move(this.toIndex, this.fromIndex);
    }
}

export class BatchChangeNodeText extends Command {
    mind: MindMap;
    changes: Array<{ node: INode; oldText: string; newText: string }>;
    constructor(changes: Array<{ node: INode; oldText: string; newText: string }>, mind: MindMap) {
        super('batchChangeNodeText');
        this.changes = changes.slice();
        this.mind = mind;
    }
    private apply(useNew: boolean) {
        for (const item of this.changes) {
            item.node.setText(useNew ? item.newText : item.oldText);
        }
        this.mind.grafts?.reconcile?.();
        this.refresh(this.mind);
    }
    execute(): boolean {
        if (!this.changes.length) return false;
        this.apply(true);
        return true;
    }
    undo() {
        this.apply(false);
    }
}

export class SetNodeIcons extends Command {
    mind: MindMap;
    changes: Array<{ node: INode; oldIcons?: NodeIconEntry[]; newIcons?: NodeIconEntry[] }>;
    constructor(changes: Array<{ node: INode; oldIcons?: NodeIconEntry[]; newIcons?: NodeIconEntry[] }>, mind: MindMap) {
        super('setNodeIcons');
        this.changes = changes.map(c => ({
            node: c.node,
            oldIcons: c.oldIcons ? c.oldIcons.map(i => ({ ...i })) : undefined,
            newIcons: c.newIcons ? c.newIcons.map(i => ({ ...i })) : undefined
        }));
        this.mind = mind;
    }
    private apply(useNew: boolean) {
        for (const item of this.changes) {
            item.node.setIcons?.(useNew ? item.newIcons : item.oldIcons);
        }
        this.mind.grafts?.reconcile?.();
        this.refresh(this.mind);
    }
    execute(): boolean {
        if (!this.changes.length) return false;
        this.apply(true);
        return true;
    }
    undo() {
        this.apply(false);
    }
}

export class SetPageTheme extends Command {
    mind: MindMap;
    before?: PageThemeConfig;
    after?: PageThemeConfig;
    constructor(mind: MindMap, before?: PageThemeConfig, after?: PageThemeConfig) {
        super('setPageTheme');
        this.mind = mind;
        this.before = before ? { ...before } : undefined;
        this.after = after ? { ...after } : undefined;
    }
    execute(): boolean {
        if (JSON.stringify(this.before || {}) === JSON.stringify(this.after || {})) return false;
        this.mind.pageTheme = this.after ? { ...this.after } : undefined;
        this.mind.applyThemeClasses?.();
        this.mind.traverseAll?.((n: INode) => { n.boundingRect = null; });
        this.refresh(this.mind);
        return true;
    }
    undo() {
        this.mind.pageTheme = this.before ? { ...this.before } : undefined;
        this.mind.applyThemeClasses?.();
        this.mind.traverseAll?.((n: INode) => { n.boundingRect = null; });
        this.refresh(this.mind);
    }
}
