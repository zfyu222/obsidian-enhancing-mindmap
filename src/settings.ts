import { NodeStylePreset, LocalNodeStyle } from './nodeStyles';
import type { TextPreset } from './mindmap/text-presets';
export class MindMapSettings {
    viewHistoryIdleSeconds = 5;
    viewHistoryDistancePercent = 25;
    defaultNodeStyle: LocalNodeStyle = {};
    nodeStylePresets: NodeStylePreset[] = [];
    textStylePresets: TextPreset[] = [];
    theme:string = 'dark';
    canvasSize:number = 8000;
    background:string = 'transparent';
    fontSize:number = 16;
    headLevel:number = 2;
    layout:string="mindmap";
    layoutDirect:string = 'right'
    layoutDirectMigratedToRight?:boolean = true;
    color?:string;
    exportMdModel?:string;
    //strokeArray?:string=''
    strokeArray?:any[];
    focusOnMove:boolean;
    keepRawNodeMarkdown:boolean = true;
    recentMindMaps?: string[];
}
