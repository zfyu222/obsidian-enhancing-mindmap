const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,deps={}){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{module,exports:module.exports,require:id=>deps[id]||{},console,setTimeout,clearTimeout});return module.exports;}
const graftsModel=load('src/grafts/model.ts'),selection=load('src/mindmap/selection.ts');
const clip=load('src/mindmap/clipboard.ts',{'./selection':selection,'../grafts/model':graftsModel});
const serialize=require('./pages-serialize.cjs');
let sequence=0;const uuid=()=>`id-${++sequence}`;
class Node{
 constructor(data,map){this.data=data;this.mindmap=map;this.children=[];this.isExpand=true;this.containEl={classList:{add(){},remove(){}},setAttribute(){},remove(){},focus(){},title:''};this.contentEl={};}
 getId(){return this.data.id}getData(){return{...this.data}}getLevel(){return this.parent?this.parent.getLevel()+1:0}
 refreshBox(){}clearCacheData(){}setPosition(){}setText(text){this.data.text=text}show(){this.isHide=false}hide(){this.isHide=true}isShow(){return !this.isHide}
 expand(){if(this.virtualSource)this.mindmap.grafts.rememberExpansion(this,true);this.isExpand=true}collapse(){if(this.virtualSource)this.mindmap.grafts.rememberExpansion(this,false);this.isExpand=false}select(preserve=false){if(!preserve)this.mindmap.setSelectedNodes([this]);this.mindmap.selectNode=this}unSelect(){}cancelEdit(){this.data.isEdit=false}
 addChild(n,index=-1){this.children.splice(index<0?this.children.length:index,0,n);n.parent=this}removeChild(n){const i=this.children.indexOf(n);this.children.splice(i,1);return i}
 edit(){this._oldText=this.data.text;this.data.isEdit=true;this.contentEl.innerText=this.data.text;this.mindmap.editNode=this}
}
const commands=load('src/mindmap/Cmds.ts',{'./selection':selection,'./INode':{default:Node}});
const History=load('src/mindmap/History.ts').default;
const Exec=load('src/mindmap/Execute.ts',{'./History':{default:History},'./Cmds':commands,'./INode':{default:Node},'../MindMapView':{uuid},'../lang/helpers':{t:x=>x}}).default;
const Summaries=load('src/summary/manager.ts',{'./markdown':{summaryMarkdown:()=>''},'../mindmap/INode':{default:Node},'obsidian':{Notice:class{}},'../MindMapView':{uuid},'../lang/helpers':{t:x=>x}}).default;
const Grafts=load('src/grafts/manager.ts',{'./model':graftsModel,'../mindmap/INode':{default:Node},'../mindmap/Cmds':commands,'../nodeStyles':{applyNodeStyle(){}},'obsidian':{Notice:class{}},'../MindMapView':{uuid},'../lang/helpers':{t:x=>x}}).default;
const MindMap=load('src/mindmap/mindmap.ts',{'../pages/serialize':serialize,'./selection':selection,'./clipboard':clip,'../MindMapView':{uuid}}).default;

/** `map` is the active page; its source node lives on a detached foreign page. */
function fixture(){
 const map=Object.create(MindMap.prototype);
 Object.assign(map,{exec:new Exec(),setting:{headLevel:1},selectedNodes:[],_menuDom:{style:{}},emit(){},refresh(){if(this.grafts)this.grafts.withTrees(()=>{});},contentEL:{contains(){return false},appendChild(){}},appEl:{focus(){}},edgeGroup:{group(){return{clear(){}}}}});
 map.root=new Node({id:'root',text:'Root',isRoot:true},map);
 map.summaries=new Summaries(map);map.grafts=new Grafts(map);
 const add=(text,parent=map.root)=>{const node=new Node({id:uuid(),text},map);parent.addChild(node);return node};
 const b=add('B');
 const foreignRoot=new Node({id:'f-root',text:'Foreign',isRoot:true},map);
 const f=add2('f-a','Foreign A',foreignRoot),f1=add2('f-a1','Foreign child',f);
 function add2(id,text,parent){const node=new Node({id,text},map);parent.addChild(node);return node}
 map.foreignNodes=()=>[foreignRoot,f,f1];
 return {map,b,f,f1,foreignRoot,add};
}

test('a graft whose source is on another page loads, renders only at the target and keeps its own page text',()=>{
 const {map,b,f,f1,foreignRoot}=fixture();
 const entry={id:'g-1',source:'f-a',target:b.getId()};
 map.grafts.load([entry]);map.grafts.sync();
 assert.equal(map.grafts.preserved,'');
 assert.equal(map.grafts.items.length,1);
 const mirror=map.grafts.roots[0].node;
 assert.equal(mirror.virtualSource,f);
 assert.equal(mirror.children[0].virtualSource,f1);
 assert.equal(map.grafts.roots[0].target,b);
 assert.equal(b.children.length,0);
 // The active page never gains the foreign text; the source page keeps its own identity.
 const raw=map.getMarkdown();
 assert.ok(raw.includes('"source":"f-a"'));
 assert.ok(!raw.includes('Foreign child'));
 assert.equal(f.data.graftMember,true);
 assert.ok(serialize.treeMarkdown(foreignRoot,2).includes('<!-- mm:node {"id":"f-a"} -->'));
});

test('editing a cross-page projection writes the detached source and shares the page history',()=>{
 const {map,b,f}=fixture();
 map.grafts.load([{id:'g-1',source:'f-a',target:b.getId()}]);map.grafts.sync();
 const mirror=map.grafts.roots[0].node;
 const count=map.exec.history.undos.length;
 map.execute('changeNodeText',{node:mirror,oldText:'Foreign A',text:'Changed'});
 assert.equal(f.data.text,'Changed');
 assert.equal(map.exec.history.undos.length,count+1);
 assert.equal(mirror.data.text,'Changed');
 map.undo();
 assert.equal(f.data.text,'Foreign A');
 assert.equal(mirror.data.text,'Foreign A');
});

test('cross-page cycles and chains are refused with the whole document graph',()=>{
 const {map,b,f,f1}=fixture();
 map.grafts.create('f-a',b.getId());
 assert.equal(map.grafts.items.length,1);
 // B now projects the foreign subtree, so grafting its descendant back under B is cyclic.
 map.grafts.create(b.getId(),'f-a1');
 assert.equal(map.grafts.items.length,1);
 // A node that exists on no page is rejected instead of being silently accepted.
 map.grafts.create('missing',b.getId());
 assert.equal(map.grafts.items.length,1);
 // Loading a link whose source page is gone marks the metadata as damaged instead of
 // dropping the reference.
 map.foreignNodes=()=>[];
 map.grafts.load([{id:'g-1',source:'f-a',target:b.getId()}]);
 assert.equal(map.grafts.items.length,0);
 assert.ok(map.grafts.preserved.includes('mm:grafts'));
});

function loadViewFixture(initialMarkdown){
 const pagesModel=load('src/pages/model.ts');
 const relationsModel=load('src/relations/model.ts');
 const styles=load('src/nodeStyles.ts');
 const nodeNote=load('src/mindmap/node-note.ts');
 const rawNode=load('src/mindmap/raw-node.ts');
 const summaryMarkdown=load('src/summary/markdown.ts',{'../nodeStyles':styles,'../mindmap/node-note':nodeNote,'../mindmap/raw-node':rawNode});
 const layoutConfig=load('src/mindmap/layout-config.ts');
 const themeConfig=load('src/mindmap/theme-config.ts');
 const boundariesModel=load('src/boundaries/model.ts');
 const documentModule=load('src/pages/document.ts',{
  '../relations/model':relationsModel,
  '../summary/markdown':summaryMarkdown,
  '../mindmap/layout-config':layoutConfig,
  '../mindmap/theme-config':themeConfig,
  '../boundaries/model':boundariesModel,
  './model':pagesModel
 });
 const View=load('src/MindMapView.ts',{
  obsidian:{TextFileView:class{},Notice:class{},Platform:{isMobile:false},Menu:class{}},
  './constants':{mindmapViewType:'mindmapView',MD_FORMAT:'md'},
  './mindmap/mindmap':{default:MindMap},
  './mindmap/INode':{default:Node},
  './markmapLib/markmap-lib':{Transformer:class{}},
  './grafts/model':graftsModel,
  './relations/model':relationsModel,
  './summary/markdown':summaryMarkdown,
  './mindmap/layout-config':layoutConfig,
  './mindmap/theme-config':themeConfig,
  './boundaries/model':boundariesModel,
  './pages/document':documentModule,
  './pages/model':pagesModel,
  './pages/serialize':serialize,
  './lang/helpers':{t:x=>x}
 }).MindMapView;

 // Simple deterministic parser honoring <!-- mm:node {"id":"..."} -->
 let gen=0;
 function parseTree(md){
  const lines=md.split('\n').filter(l=>l.trim());
  let root=null;
  for(const line of lines){
   const m=/<!-- mm:node (\{[^}]+\}) -->/.exec(line);
   const explicitId=m?JSON.parse(m[1]).id:null;
   const text=line.replace(/<!-- mm:node \{[^}]+\} -->/,'').replace(/^(#+\s+|-\s+)/,'').trim();
   const item={id:explicitId||`auto-${++gen}`,text,children:[]};
   if(!root){item.isRoot=true;root=item;}
   else root.children.push(item);
  }
  return root||{id:`auto-${++gen}`,text:'Empty',isRoot:true,children:[]};
 }

 function buildMap(data,view){
  const map=Object.create(MindMap.prototype);
  Object.assign(map,{
   exec:new Exec(),setting:{headLevel:1,keepRawNodeMarkdown:false},selectedNodes:[],_menuDom:{style:{}},
   emit(name){if(name==='mindMapChange')view.saveDocument();},
   refresh(){if(this.grafts)this.grafts.withTrees(()=>{});},
   contentEL:{contains(){return false},appendChild(){}},
   appEl:{focus(){},addEventListener(){}},
   edgeGroup:{group(){return{clear(){}}}},
   view
  });
  const make=(d,parent)=>{
   const n=new Node({...d,children:undefined},map);
   if(parent)parent.addChild(n);
   (d.children||[]).forEach(c=>make(c,n));
   return n;
  };
  map.root=make(data);
  map.summaries=new Summaries(map);
  map.grafts=new Grafts(map);
  map.getTreeMarkdown=()=>serialize.treeMarkdown(map.root,1,false);
  map.centerOnNode=node=>{view._centered=node.getId();};
  return map;
 }

 const view=Object.create(View.prototype);
 Object.assign(view,{
  plugin:{settings:{headLevel:1,keepRawNodeMarkdown:false}},
  data:initialMarkdown,
  yamlString:'',
  pendingGraftSource:'',
  pendingGraftMeta:null,
  pendingFocusNodeId:'',
  graftBar:null,
  graftDocument:{entries:[],preserved:'',raw:'',main:''},
  requestSave(){},
  getFrontMatter(){return '';},
  getMdText(d){return d;},
  mdToData(tree){return parseTree(tree);},
  commitDraft(){},
  toolbar:{update(){}},
  pageTabs:{render(){}}
 });
 view.renderActivePage=function(){
  this.foreignTreeMap().clear();
  const page=this.activePage();
  const mindData=this.pageData(page);
  this.mindmap=buildMap(mindData,this);
  this.mindmap.pageTheme=page.theme?.config?{...page.theme.config}:undefined;
  this.mindmap.themePreserved=page.theme?.preserved||'';
  this.mindmap.boundaries={
   items:page.boundaries?.entries||[],
   preserved:page.boundaries?.preserved||'',
   snapshot(){return this.items.slice();},
   markdown(){return this.preserved||boundariesModel.boundariesMarkdown(this.items);}
  };
  this.attachForeignTrees(page);
  this.mindmap.grafts.load(this.graftDocument.entries,this.graftDocument.preserved,this.graftDocument.raw);
  const pending=this.pendingGraftSource||'';
  if(pending){
   const exists=this.mindmap.grafts.originals().some(n=>n.getId()===pending);
   if(exists)this.mindmap.grafts.pending=pending;
   else{this.pendingGraftSource='';this.pendingGraftMeta=null;}
  }
  this.mindmap.refresh();
  const focusId=this.pendingFocusNodeId;this.pendingFocusNodeId='';
  const target=focusId?this.mindmap.getNodeById(focusId):null;
  if(target&&!target.foreign){target.select();this.mindmap.centerOnNode(target);}
 };
 view.loadPages();
 view.renderActivePage();
 return view;
}

test('cross-page graft works end-to-end when source has no prior mm:node ID, survives switching back to source page and 3rd page, preserves source theme/boundaries, and jumps to source',()=>{
 const initial=[
  '<!-- mm:page {"id":"pg-1","name":"Page 1"} -->',
  '# Root 1',
  '- Source A',
  '<!-- mm:boundaries {"version":1,"items":[{"id":"b-1","members":["keep-1"]}]} -->',
  '<!-- mm:theme {"version":1,"preset":"business-blue"} -->',
  '',
  '<!-- mm:page {"id":"pg-2","name":"Page 2"} -->',
  '# Root 2',
  '- Target B',
  '',
  '<!-- mm:page {"id":"pg-3","name":"Page 3"} -->',
  '# Root 3',
  '- Node C'
 ].join('\n');
 const view=loadViewFixture(initial);
 const sourceA=view.mindmap.root.children[0];
 const sourceId=sourceA.getId();
 assert.ok(!view.activePage().tree.includes(sourceId),'source starts without persisted mm:node');

 // 1. Begin grafting Source A on Page 1 and switch to Page 2.
 sourceA.select();
 view.mindmap.grafts.begin();
 assert.equal(view.pendingGraftSource,sourceId);
 assert.equal(view.pendingGraftMeta.pageName,'Page 1');
 assert.equal(view.pendingGraftMeta.text,'Source A');

 view.setActivePage('pg-2');
 assert.equal(view.activePageId,'pg-2');
 assert.equal(view.mindmap.grafts.pending,sourceId,'pending source survives switch to Page 2');
 assert.ok(view.mindmap.foreignNodes().some(n=>n.getId()===sourceId),'Page 1 attached with original in-memory source ID');

 // 2. Click Target B on Page 2 to complete cross-page graft.
 const targetB=view.mindmap.root.children[0];
 view.mindmap.grafts.create(view.mindmap.grafts.pending,targetB.getId());
 assert.equal(view.pendingGraftSource,'');
 assert.equal(view.mindmap.grafts.items.length,1);
 assert.equal(view.mindmap.grafts.roots.length,1);
 assert.equal(view.mindmap.grafts.roots[0].node.virtualSource.getId(),sourceId);
 assert.equal(view.mindmap.grafts.roots[0].node.virtualSource.foreign,true);
 // Saved document persists source mm:node on Page 1, keeps boundaries/theme, and writes mm:grafts.
 assert.ok(view.data.includes(`<!-- mm:node {"id":"${sourceId}"} -->`));
 assert.ok(view.data.includes('<!-- mm:boundaries'));
 assert.ok(view.data.includes('<!-- mm:theme {"version":1,"preset":"business-blue"} -->'));
 assert.ok(view.data.includes(`"source":"${sourceId}"`));

 // 3. Switch back to source page (Page 1): grafts must stay valid (not preserved/damaged).
 view.setActivePage('pg-1');
 assert.equal(view.mindmap.grafts.preserved,'','source page loads target foreign page and keeps grafts valid');
 assert.equal(view.mindmap.grafts.items.length,1);
 assert.equal(view.mindmap.root.children[0].data.graftMember,true);

 // 4. Switch to unrelated Page 3: grafts must still validate cleanly without corruption.
 view.setActivePage('pg-3');
 assert.equal(view.mindmap.grafts.preserved,'','unrelated 3rd page keeps grafts valid');
 assert.equal(view.mindmap.grafts.items.length,1);
 assert.equal(view.mindmap.grafts.roots.length,0,'unrelated page does not project grafts targeting other pages');

 // 5. Switch to Page 2, edit the virtual branch, verify source Page 1 updates and jump back to source.
 view.setActivePage('pg-2');
 assert.equal(view.mindmap.grafts.roots.length,1);
 const mirror=view.mindmap.grafts.roots[0].node;
 view.mindmap.execute('changeNodeText',{node:mirror,oldText:'Source A',text:'Source A Updated'});
 assert.ok(view.data.includes('- Source A Updated'));
 assert.ok(view.data.includes('<!-- mm:theme {"version":1,"preset":"business-blue"} -->'),'editing foreign source preserves its theme');

 view.goToGraftSource(mirror);
 assert.equal(view.activePageId,'pg-1');
 assert.equal(view._centered,sourceId);
 assert.equal(view.mindmap.root.children[0].data.text,'Source A Updated');
});

test('cancelling a pending cross-page graft after switching pages leaves source page unmodified',()=>{
 const initial=[
  '<!-- mm:page {"id":"pg-1","name":"Page 1"} -->',
  '# Root 1',
  '- Plain Node',
  '',
  '<!-- mm:page {"id":"pg-2","name":"Page 2"} -->',
  '# Root 2',
  '- Target'
 ].join('\n');
 const view=loadViewFixture(initial);
 const plain=view.mindmap.root.children[0];
 plain.select();
 view.mindmap.grafts.begin();
 view.setActivePage('pg-2');
 // Round-trip back to Page 1 still preserves pending until explicitly cancelled.
 view.setActivePage('pg-1');
 assert.equal(view.mindmap.grafts.pending,plain.getId());
 view.mindmap.grafts.cancel();
 assert.equal(view.pendingGraftSource,'');
 assert.equal(view.pageDocument.find('pg-1').tree,'# Root 1\n- Plain Node');
});
