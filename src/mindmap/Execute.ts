import History from './History'
import * as cmd from './Cmds'
import { uuid } from '../MindMapView'
import {t} from '../lang/helpers'
import INode from './INode'

interface DataProps {
    node?:INode,
    parent?:INode,
    virtualParent?:INode,
    oldParent?:INode,

    //change node text
    text?:string,
    oldText?:string,
    edit?:boolean,
    note?:string,
    oldNote?:string,
    raw?:boolean,

    //change root position
    oldPos?:{
        x:number,
        y:number
    },
    newPos?:{
        x:number,
        y:number
    },

    // Add command to history
    inHistory?:boolean,
    index?:number,

    data?:any,
    nodes?:INode[],
    dropNode?:INode,
    type?:string,
    delta?:number,
    changes?:Array<{ node: INode; oldText: string; newText: string }>,
    iconChanges?:Array<{ node: INode; oldIcons?: any[]; newIcons?: any[] }>,
};

export default class Exec{
    history:History = new History(100);
    execute(name:string,data?:DataProps){
        var l_return = null;
        switch(name){
            case 'addChildNode':
            case 'addSiblingNode':
                if(data){
                    var d = {
                        id: uuid(),
                        text: data.text ?? t('Sub title')
                    }
                    var parent:INode = data.parent;
                    var node = new INode(d,parent.mindmap);
                    const command = new cmd.AddNode(node, data.parent, parent.mindmap);
                    command.virtualParent = data.virtualParent;
                    command.edit = data.edit !== false;
                    if (data.index !== undefined) command.index = data.index;
                    this.history.execute(command);
                    l_return = node;
                }
                break;
            case 'deleteNodeAndChild':
                if(data){
                    var node =data.node;
                    this.history.execute(new cmd.RemoveNode(node, node.mindmap));
                }
                break;
            case 'deleteNodeExcludeChild':
                break;
            case 'changeNodeText':
                if(data){
                    this.history.execute(new cmd.ChangeNodeText(data.node, data.oldText, data.text));
                }
                break;
            case 'setNodeNote':
                if(data?.node){
                    this.history.execute(new cmd.SetNodeNote(data.node, data.oldNote, data.note));
                }
                break;
            case 'setNodeRaw':
                if(data?.node){
                    this.history.execute(new cmd.SetNodeRaw(data.node, !!data.raw));
                }
                break;
            case 'moveNode':
                console.log("inHistory:");
                console.log(data.inHistory);
                if(data.inHistory === undefined || data.inHistory == true) {
                    if(data){
                    this.history.execute(new cmd.MoveNode(data));
                }
                } else {// inHistory == false
                    if(data){
                        (new cmd.MoveNode(data)).execute();
                    }
                }
            break;
            case 'movePosition':
                if(data){
                    this.history.execute(new cmd.MovePos(data.node,data.oldPos,data.newPos));
                }
               break
            case 'expandNode':
                if(data){
                    this.history.execute(new cmd.ExpandNode(data.node));
                }
                break;
            case 'collapseNode':
                if(data){
                    this.history.execute(new cmd.CollapseNode(data.node));
                }
            break
            case 'pasteNode':
                this.history.execute(new cmd.PasteNode(data.node,data.data,data.virtualParent));
                break;
            case 'removeNodes':
                this.history.execute(new cmd.RemoveNodes(data.nodes));
                break;
            case 'moveNodes':
                this.history.execute(new cmd.MoveNodes(data.nodes, data.dropNode, data.type));
                break;
            case 'insertParentNode':
                if (data?.parent && data?.nodes?.length) {
                    const wrapper = new INode({ id: uuid(), text: data.text ?? t('Sub title') }, data.parent.mindmap);
                    const command = new cmd.InsertParentNode(wrapper, data.parent, data.nodes, data.parent.mindmap);
                    command.edit = data.edit !== false;
                    this.history.execute(command);
                    l_return = wrapper;
                }
                break;
            case 'reorderSiblingNode':
                if (data?.node && typeof data.delta === 'number') {
                    this.history.execute(new cmd.ReorderSiblingNode(data.node, data.delta, data.node.mindmap));
                }
                break;
            case 'batchChangeNodeText':
                if (data?.changes?.length) {
                    const mind = data.changes[0].node.mindmap;
                    this.history.execute(new cmd.BatchChangeNodeText(data.changes, mind));
                }
                break;
            case 'setNodeIcons':
                if (data?.iconChanges?.length) {
                    const mind = data.iconChanges[0].node.mindmap;
                    this.history.execute(new cmd.SetNodeIcons(data.iconChanges, mind));
                }
                break;
       }

       return l_return;
    }


    undo(){
        this.history.undo()
    }

    redo(){
        this.history.redo()
    }
}
