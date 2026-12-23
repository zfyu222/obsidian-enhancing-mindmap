import Node from './INode'
import MindMap from './mindmap';
import randomColor  from 'randomcolor';
import { branchDashArray } from '../nodeStyles';
import { normalizeLayoutDirection } from './layout-config';
import { getThemePreset } from './theme-config';

export default class Layout {
    layoutName='mindmap';
    direct:string='';
    root:Node;
    mind?:MindMap;
    levelDis:number = 40;
    nodeDis:number = 8;
    firstLevelDis:number = 80;
    firstNodeDis:number = 20;
    svgDom?:any;
    isCache:boolean = true;
    lefts:Node[]=[];
    rights:Node[]=[];
    colors:string[]=[];
    lineWidth=2;
    constructor(node:Node,direct?:string,colors?:string[]){
       this.root = node||null;
       this.mind = node?.mindmap||null;
       this.direct = normalizeLayoutDirection(direct);
       this.colors=colors||[];
      
       if (!this.svgDom) this.svgDom = this.mind.edgeGroup.group();

       this.layout();
    }

 

    setDirect() {
        var me = this;
        var len = this.root.children.length;
        var root = this.root;
        this.rights = [];
        this.lefts= [];
        if (this.direct == 'right') {
            this.rights = root.children;

            this.rights.forEach(r => {
                this._setDirect(r, 'right')
                
            })

        } else if (this.direct == 'left') {
            this.lefts = root.children;
            this.lefts.forEach(r => {
                this._setDirect(r, 'left')
            });

        } else if (this.direct == 'clockwise') {
            root.children.forEach(function (child, i) {
                if (i < len / 2) {
                    me.rights.push(child);
                    me._setDirect(child, 'right');
                } else {
                    me.lefts.push(child);
                    me._setDirect(child, 'left');
                }
            });
            me.lefts.reverse();
        }
        
        else {

            root.children.forEach(function (child, i) {
                if (i < len / 2) {
                    me.rights.push(child);
                    me._setDirect(child, 'right');
                } else {
                    me.lefts.push(child);
                    me._setDirect(child, 'left');
                }
            });
        }
        this.mind?.summaries?.pinSides(root.children, this.direct);
        root.children.forEach(child => this._setDirect(child, child.direct));
        this.rights = root.children.filter(n => n.direct === 'right');
        this.lefts = root.children.filter(n => n.direct === 'left');
        if (this.direct === 'clockwise') this.lefts.reverse();
    }

    _setDirect(n:Node, direct:string) {
        n.stroke='';
        n.direct = direct;
        var flag = n.containEl.classList.contains('mm-node-second');
     
        // Layout owns direction/level/leaf/fold classes, not selection, editing or presets.
        n.containEl.classList.remove('mm-node-left', 'mm-node-right', 'mm-node-second', 'mm-node-leaf', 'mm-node-collapse');
        n.containEl.classList.add('mm-node');
        n.containEl.classList.add('mm-node-' + direct);
        
        if (n.isLeaf() && !n.containEl.classList.contains('mm-node-leaf')) {
            n.containEl.classList.add('mm-node-leaf');
        } else {
            if (n.containEl.classList.contains('mm-node-leaf')) {
                n.containEl.classList.remove('mm-node-leaf')
            }
        }

        if(n.getLevel()==1){
            n.containEl.classList.add('mm-node-second');
            n.refreshBox();
        }

        if(flag){
            n.refreshBox();
        }

        if(!n.isExpand){
            n.containEl.classList.add('mm-node-collapse');
        }
        
        n.children.forEach(c => {
            this._setDirect(c, direct)
        });
        
    }

    layout(node?:Node,direct?:string){
        const prevDirect = this.direct;
        const theme = this.mind?.pageTheme;
        this.levelDis = theme?.levelDis ?? 40;
        this.nodeDis = theme?.nodeDis ?? 8;
        this.firstLevelDis = Math.max(52, this.levelDis * 2);
        this.firstNodeDis = Math.max(12, this.nodeDis * 2);
        if(node) this.root = node;
        if(direct) this.direct = normalizeLayoutDirection(direct);
        if (prevDirect && prevDirect !== this.direct) {
            this.mind?.traverseAll?.((n: Node) => { n.boundingRect = null; });
            this.mind?.summaries?.items?.forEach((item: any) => { item.side = ''; });
        }
        this.setDirect();

        if(this.direct == 'right'){
           this.layoutRight();
        }else if(this.direct == 'left'){
           this.layoutLeft();
        }else{
           this.layoutMindMap()
        }

        this._dolayout();

        // balance layout
        this._doRefresh();

        if (this.mind?.grafts?.items.length) this.reserveGraftSpace(this.root);

        this.createLink();
    }

    // Repeated subtrees can have different rendered heights at different depths.
    // Pack complete visible branch bounds, then center each group on its parent.
    reserveGraftSpace(node: Node) {
        if (!node.isExpand || !node.isShow()) return;
        node.children.forEach(child => this.reserveGraftSpace(child));
        for (const side of ['left', 'right']) {
            const children = node.children.filter(child => child.isShow() && child.direct === side)
                .sort((a, b) => a.getBox().y - b.getBox().y);
            if (!children.length) continue;
            const gap = node === this.root ? this.firstNodeDis : this.nodeDis;
            let bottom = -Infinity;
            children.forEach(child => {
                const bounds = this.mind.getBoundingRect(child.getShowNodeList());
                const dy = Math.max(0, bottom + gap - bounds.y);
                if (dy) this.moveNode(child, 0, dy);
                bottom = bounds.bottom + dy;
            });
            const visible: Node[] = [];
            children.forEach(child => visible.push(...child.getShowNodeList()));
            const bounds = this.mind.getBoundingRect(visible), box = node.getBox();
            const dy = box.y + box.height / 2 - (bounds.y + bounds.height / 2);
            children.forEach(child => this.moveNode(child, 0, dy));
        }
        node.boundingRect = null;
    }

    layoutMindMap(){
         this.layoutRight();
         this.layoutLeft();
    }

    layoutRight(arr?:Node[],parent?:Node){
       var rights = arr||this.rights;
       var p = parent||this.root;
       var pos = p.getPosition();
       var box = p.getBox();
       var plevel = p.getLevel();
       if(plevel==0 ){
           var dis = this.firstLevelDis;
           var nodeDis = this.firstNodeDis;
       }else{
           var dis = this.levelDis;
           var nodeDis = this.nodeDis;
       }

       var {disHeight,height} = this._getNodesHeight(rights);
      
       var h = height / rights.length;
        if(plevel == 0 ){
             var next:number[] = [parseInt(pos.x + box.width + dis+''), parseInt(pos.y +  box.height/2  - disHeight / 2  +'')];
        }else if(plevel == 1){
            var next:number[] = [parseInt(pos.x + box.width + dis+''), parseInt(pos.y +  box.height/2  - disHeight / 2  - h/2 - this.lineWidth/2 +'')];
        }else{
            var next:number[] = [parseInt(pos.x + box.width + dis+''), parseInt(pos.y + box.height - disHeight / 2 - h/2 +'')];
        }

       rights.forEach((child) => {
           child.setPosition(next[0], next[1]);
           var childBox = child.getBox();
           next[1] += parseInt(childBox.height + nodeDis +'');
       });

       rights.forEach((item) => {
           if(item.isExpand){
               this.layoutRight(item.children,item);
           }
       });
       
    }

    layoutLeft(arr?:Node[],parent?:Node){
        var lefts = arr||this.lefts;
        var p = parent||this.root;
        var pos = p.getPosition();
        var box = p.getBox();
        var plevel = p.getLevel();
        if(plevel==0){
            var dis = this.firstLevelDis;
            var nodeDis = this.firstNodeDis;
        }else{
            var dis = this.levelDis;
            var nodeDis = this.nodeDis;
        }
        var  {disHeight,height} = this._getNodesHeight(lefts);
        var h = height / lefts.length;
        if(plevel==0){
            var next = [parseInt(pos.x - dis+''), parseInt(pos.y + box.height/2  - disHeight / 2 +'')];
        }else if(plevel == 1 ){
            var next = [parseInt(pos.x - dis+''), parseInt(pos.y + box.height/2  - disHeight / 2  - h/2 - this.lineWidth/2  +'')];
        }else{
           var next = [parseInt(pos.x - dis+''), parseInt(pos.y + box.height - disHeight / 2 - h/2 +'')];
        }

       // var next = [parseInt(pos.x - dis+''), parseInt(pos.y - disHeight / 2 +'')];
        lefts.forEach((child) => {
            var childBox = child.getBox();
            child.setPosition(parseInt(next[0] - childBox.width+''), parseInt(next[1]+''));
            next[1] += childBox.height + nodeDis;
        });

        lefts.forEach((item) => {
            if(item.isExpand){
              this.layoutLeft(item.children,item)
            }
        });

    }

    _getNodesHeight(nodes:Node[]){
        if (nodes[0] && nodes[0].getLevel() == 1) {
            var dis = this.firstNodeDis;
        } else {
            var dis = this.nodeDis;
        }
        var h = 0;
        var h1 = 0;
        if(nodes.length==1){
            var h =nodes[0].getBox().height;
            return {
                disHeight:h,
                height:h
            };
        }
        nodes.forEach((item, index) => {
            var height = item.getBox().height;
            h += height;
            h1 += height;
            if (index != nodes.length - 1) {
                h += dis;
            }
        });
        return {
            disHeight:h,
            height:h1
        };
    }

    _doRefresh() {
        var root = this.root;
        var rootPos = root.getPosition();
        var rootBox = root.getBox();
        var center = rootPos.y + rootBox.height / 2;
        var rights = this.rights;
        var lefts = this.lefts;
        if (rights.length >= 2) {
            var firstNode = rights[0];
            var lastNode = rights[rights.length - 1];

            var firstPos = firstNode.getPosition();
            var lastPos = lastNode.getPosition();
            var lastBox = lastNode.getBox();
            var dis1 = lastPos.y + lastBox.height - center;
            var dis2 = center - firstPos.y;
            if (Math.abs(dis1) != Math.abs(dis2)) {
                var dy = Math.abs(Math.abs(dis1) - Math.abs(dis2)) / 2 +'';
                if (Math.abs(dis1) > Math.abs(dis2)) {
                    rights.forEach(c => {
                        this.moveNode(c, 0, -parseInt(dy))
                    });
                } else {
                    rights.forEach(c => {
                        this.moveNode(c, 0, parseInt(dy))
                    });
                }
            }
        }

        if (lefts.length >= 2) {
            var firstNode = lefts[0];
            var lastNode = lefts[lefts.length - 1];

            var firstPos = firstNode.getPosition();
            var lastPos = lastNode.getPosition();
            var lastBox = lastNode.getBox();
            var dis1 = lastPos.y + lastBox.height - center;
            var dis2 = center - firstPos.y;
            if (Math.abs(dis1) != Math.abs(dis2)) {
                var dy = Math.abs(Math.abs(dis1) - Math.abs(dis2)) / 2 +'';
                if (Math.abs(dis1) > Math.abs(dis2)) {
                    lefts.forEach(c => {
                        this.moveNode(c, 0, -parseInt(dy))
                    });
                } else {
                    lefts.forEach(c => {
                        this.moveNode(c, 0, parseInt(dy))
                    });
                }
            }
        }
    }

    moveNode(node:Node, dx:number, dy:number) {
        node.move(dx, dy);
        node && node.children && node.children.forEach((child) => {
            this.moveNode(child, dx, dy);
        });
    }

    //fix 0.5 line width bug
    linePoint(arr:any[], lineWidth:number) {
        let num = 0;
        var func:Function;
        if (lineWidth % 2 == 1) {
            num = 0.5
            func = parseInt;
        }else{
            func = Math.ceil;
        }
        var p = arr.map((item:any) => {
            return [func(item[0]) + num, func(item[1]) + num]
        });
        return p;
    }

    _dolayout(){
        var me = this;
        var mind = this.mind;

        mind.traverseDF((n:Node) => {
            if (n == me.root) return;

            if (!n.isExpand) {
                return
            }
           
            var box = n.getCBox();

            if (me.isCache && n.boundingRect) {
                var cbox = n.boundingRect;
            } else {
                var list = n.getShowNodeList();
                if (list.length) {
                     cbox = mind.getBoundingRect(list);
                }
            }

            if(!cbox) return;
         
            if (n.boundingRect && me.isCache) {
                var topDy = cbox.topDy,
                    downDy = cbox.downDy;
            } else {
                 topDy = Math.abs(cbox.y - box.y);
                 downDy = Math.abs(cbox.y + cbox.height - box.y - box.height);
                 cbox.topDy = topDy;
                 cbox.downDy = downDy;
                 n.boundingRect = cbox;
            }

            me._adjustNode(n, 0, topDy, downDy);
        });
    }



    _adjustNode(node:Node, dx:number, dy1:number, dy2:number) {
        if (!node) {
            return;
        }
        var direct = node.direct;
        if (node && node != this.root) {
            var sibs = node.getSiblings();
            var pos = node.getPosition();
            sibs.forEach((sib) => {
                if (sib.direct == direct) {
                    var sibPos = sib.getPosition();
                    if (sibPos.y > pos.y) {
                        this.moveNode(sib, dx, dy2);
                    } else {
                        this.moveNode(sib, dx, -dy1);
                    }
                }
            })

        }
    }

    refresh(node?:Node,direct?:string){
        this.layout(node,direct);
    }

    createLink(){
        var me = this;
        this.svgDom && this.svgDom.clear();
        if (this.root.getChildren().length == 0) {
            return;
        }

		var dis = this.levelDis;
		var root = this.root;
        var lineWidth = this.lineWidth;

		var rootLevel = this.root.getLevel();


		function createLine(node:Node) {
			if (!node.isExpand) {
				return;
			}
			var children = node.getChildren();
			var pos = node.getPosition();
			var box = node.getBox();
			box.height = box.height + lineWidth;
         
			var level = node.getLevel();
			children.length && children.forEach(function (child) {
				var direct = child.direct;
				var childPos = child.getPosition();
				var childBox = {
					...child.getBox()
				};

				childBox.height = childBox.height + lineWidth;

				let _stroke =  node.stroke?node.stroke:(child.stroke?child.stroke:randomColor());

                if(!child.stroke){
                    child.stroke = _stroke;
                }

                child._barDom.style.backgroundColor = _stroke;
                child._barDom.style.borderColor = _stroke;

				if (level == rootLevel) {
					var from = {
						x: pos.x + box.width / 2,
						y: pos.y + box.height / 2
					};
				} else if (level == 1 + rootLevel) {
					if (direct == 'right') {
						 from = {
							x: pos.x + box.width,
							y: pos.y + box.height / 2
						};
					} else {
						 from = {
							x: pos.x,
							y: pos.y + box.height / 2
						}
					}

				} else {
					if (direct == 'right') {
						 from = {
							x: pos.x + box.width,
							y: pos.y + box.height
						};
					} else {
						 from = {
							x: pos.x,
							y: pos.y + box.height
						};
					}
				}

				if (level == rootLevel) {
					if (direct == 'right') {
						var to = {
							x: childPos.x,
							y: childBox.height / 2 + childPos.y
						};
					} else {
						 to = {
							x: childPos.x + childBox.width,
							y: childBox.height / 2 + childPos.y
						};
					}
				} else {
					if (direct == 'right') {
						 to = {
							x: childPos.x,
							y: childBox.height + childPos.y
						};
					} else {
						 to = {
							x: childPos.x + childBox.width,
							y: childBox.height + childPos.y
						};
					}
				}


				if (lineWidth % 2 == 1) {

					var x1 = parseInt(from.x+'') - 0.5;
					var x2 = parseInt(to.x+'') - 0.5;

					var y1 = parseInt(from.y+'') - 0.5;
					var y2 = parseInt(to.y+'') - 0.5;
				} else {
					var x1 = parseInt(from.x+'');
					var y1 = parseInt(from.y+'');
					var x2 = parseInt(to.x+'');
					var y2 = parseInt(to.y+'');
				}


				const line1 = me.svgDom.path().stroke({
					color: _stroke,
					width: level === rootLevel ? lineWidth + 1 : lineWidth,
					linecap: 'round',
					linejoin: 'round',
					dasharray: branchDashArray(node.data.nodeStyle, child.data.nodeStyle)
				}).fill('none');
				line1.attr?.({ 'data-branch-node': child.getId(), 'data-branch-parent': node.getId() });

				if (lineWidth % 2 == 1) {
					var x11 = parseInt(childPos.x+'') - 0.5;
					var x22 = parseInt(childPos.x + childBox.width+'') - 0.5;

					var y11 = y2;
					var y22 = y2;

				} else {
					var x11 = parseInt(childPos.x+'')
					var y11 = parseInt(childBox.height + childPos.y+'')
					var x22 = parseInt(childPos.x + childBox.width+'')
					var y22 = parseInt(childBox.height + childPos.y+'')
				}

				const lineStyle = me.mind?.pageTheme?.lineStyle || 'curve';
				if (level == rootLevel) {
					if (lineStyle === 'straight') {
						line1.plot(`M${x1} ${y1} L ${x2} ${y2}`);
					} else if (lineStyle === 'polyline') {
						const midX = Math.round((x1 + x2) / 2);
						line1.plot(`M${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`);
					} else {
						var cpx1 = parseInt(from.x+'') + (to.x - from.x) / 9;
						var cpy1 = parseInt(from.y+'') + (to.y - from.y) / 9 * 8;
						var cpx2 = parseInt(from.x + (to.x - from.x) / 9 * 8+'');
						var cpy2 = parseInt(to.y+'');
						var pathStr = `M${x1} ${y1}  C ${cpx1} ${cpy1}, ${cpx2} ${cpy2}, ${x2} ${y2}`;
						line1.plot(pathStr);
					}
				} else {
					const underline = me.svgDom.line(x11, y11, x22, y22).stroke({
						color: _stroke,
						width: lineWidth,
						linecap: 'miter',
						linejoin: 'miter'
					}).fill('none');
					underline.attr?.({ 'data-branch-node': child.getId(), 'data-branch-parent': child.getId() });

					if (lineStyle === 'straight') {
						line1.plot(`M${x1} ${y1} L ${x2} ${y2}`);
					} else if (lineStyle === 'polyline') {
						const midX = Math.round(direct === 'left' ? from.x - dis / 2 : from.x + dis / 2);
						line1.plot(`M${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`);
					} else {
						var cpx11 = { x: from.x + dis / 2, y: from.y };
						var cpx12 = { x: from.x + dis / 2, y: to.y };
						if (direct == 'left') {
							cpx11.x = from.x - dis / 2;
							cpx12.x = from.x - dis / 2;
						}
						cpx11.x = parseInt(cpx11.x+'');
						cpx11.y = parseInt(cpx11.y+'');
						cpx12.x = parseInt(cpx12.x+'');
						cpx12.y = parseInt(cpx12.y+'');
						var path = `M${x1} ${y1}  C ${cpx11.x} ${cpx11.y}, ${cpx12.x} ${cpx12.y}, ${x2} ${y2}`;
						line1.plot(path);
					}
				}

				createLine(child);
			});
		}


        //Set Node link Color using theme palette (or mono when rainbow is disabled)
        const themeCfg = this.mind?.pageTheme;
        const themeDef = typeof getThemePreset === 'function' ? getThemePreset(themeCfg?.preset) : undefined;
        const useThemePalette = (!!themeCfg?.preset || themeCfg?.rainbow === false) && !!themeDef;
        this.root.children.forEach((c:Node,i:number)=>{
            if (themeCfg?.rainbow === false && themeDef) {
                c.stroke = themeDef.monoColor;
            } else if (useThemePalette && themeDef) {
                c.stroke = themeDef.palette[i % themeDef.palette.length];
            } else {
                c.stroke = this.colors[i] || themeDef?.palette[i % themeDef.palette.length] || randomColor();
            }
        });

		createLine(root);
    }

    

}
