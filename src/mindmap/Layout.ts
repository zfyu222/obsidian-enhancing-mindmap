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

        } else if (this.direct == 'down' || this.direct == 'timeline' || this.direct == 'fishbone') {
            this.rights = root.children;
            this.rights.forEach(r => {
                this._setDirect(r, this.direct === 'down' ? 'down' : 'right');
            });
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

        if (this.direct == 'down') {
           this.layoutDown();
           this.createLink();
           return;
        } else if (this.direct == 'timeline') {
           this.layoutTimeline();
           this.createLink();
           return;
        } else if (this.direct == 'fishbone') {
           this.layoutFishbone();
           this.createLink();
           return;
        } else if(this.direct == 'right'){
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

    layoutDown() {
        const root = this.root;
        const hGap = Math.max(18, Math.round(this.nodeDis * 2));
        const vGap = Math.max(36, Math.round(this.levelDis * 1.1));
        const widthCache = new Map<Node, number>();
        const measureWidth = (node: Node): number => {
            const box = node.getBox();
            if (!node.isExpand || !node.children.length) {
                widthCache.set(node, box.width);
                return box.width;
            }
            const visible = node.children.filter(c => c.isShow());
            if (!visible.length) {
                widthCache.set(node, box.width);
                return box.width;
            }
            const total = visible.reduce((sum, c) => sum + measureWidth(c), 0) + hGap * (visible.length - 1);
            const w = Math.max(box.width, total);
            widthCache.set(node, w);
            return w;
        };
        const place = (node: Node, centerX: number, topY: number) => {
            const box = node.getBox();
            node.setPosition(Math.round(centerX - box.width / 2), Math.round(topY));
            if (!node.isExpand || !node.children.length) return;
            const visible = node.children.filter(c => c.isShow());
            if (!visible.length) return;
            const childTotal = visible.reduce((sum, c) => sum + (widthCache.get(c) || c.getBox().width), 0) + hGap * (visible.length - 1);
            let cursorX = centerX - childTotal / 2;
            const nextY = topY + box.height + vGap;
            for (const child of visible) {
                const cw = widthCache.get(child) || child.getBox().width;
                place(child, cursorX + cw / 2, nextY);
                cursorX += cw + hGap;
            }
        };
        measureWidth(root);
        const rootPos = root.getPosition();
        const rootBox = root.getBox();
        place(root, rootPos.x + rootBox.width / 2, rootPos.y);
    }

    layoutTimeline() {
        const root = this.root;
        const rootBox = root.getBox();
        const spineY = rootBox.y + rootBox.height / 2;
        const hGap = Math.max(48, Math.round(this.levelDis * 1.4));
        const vGap = Math.max(26, Math.round(this.nodeDis * 2.2));
        const childGapX = Math.max(28, Math.round(this.levelDis * 0.85));
        const childGapY = Math.max(8, this.nodeDis);

        const placeRightSubtree = (node: Node, x: number, y: number, growUp: boolean): { width: number; height: number } => {
            const box = node.getBox();
            node.setPosition(Math.round(x), Math.round(y));
            if (!node.isExpand || !node.children.length) return { width: box.width, height: box.height };
            const visible = node.children.filter(c => c.isShow());
            if (!visible.length) return { width: box.width, height: box.height };
            let curY = growUp ? y - childGapY : y + box.height + childGapY;
            let maxW = box.width;
            let totalH = box.height;
            for (const c of visible) {
                const cb = c.getBox();
                const cy = growUp ? curY - cb.height : curY;
                const sub = placeRightSubtree(c, x + childGapX, cy, growUp);
                maxW = Math.max(maxW, childGapX + sub.width);
                totalH += childGapY + sub.height;
                curY = growUp ? curY - sub.height - childGapY : curY + sub.height + childGapY;
            }
            return { width: maxW, height: totalH };
        };

        let cursorX = rootBox.x + rootBox.width + hGap;
        const milestones = root.isExpand ? root.children.filter(c => c.isShow()) : [];
        milestones.forEach((m, idx) => {
            const mb = m.getBox();
            const upper = idx % 2 === 0;
            const my = upper ? spineY - vGap - mb.height : spineY + vGap;
            const sub = placeRightSubtree(m, cursorX, my, upper);
            cursorX += Math.max(mb.width, sub.width) + hGap;
        });
    }

    layoutFishbone() {
        const root = this.root;
        const rootBox = root.getBox();
        const spineY = rootBox.y + rootBox.height / 2;
        const boneGapX = Math.max(90, Math.round(this.levelDis * 2.4));
        const boneLenY = Math.max(64, Math.round(this.levelDis * 1.7));
        const subGapY = Math.max(12, Math.round(this.nodeDis * 1.4));

        const bones = root.isExpand ? root.children.filter(c => c.isShow()) : [];
        let cursorX = rootBox.x - boneGapX;
        bones.forEach((bone, idx) => {
            const upper = idx % 2 === 0;
            const bb = bone.getBox();
            const bx = cursorX - bb.width - 28;
            const by = upper ? spineY - boneLenY - bb.height : spineY + boneLenY;
            bone.setPosition(Math.round(bx), Math.round(by));

            let subMaxW = 0;
            const placeSubs = (parent: Node, startY: number, depth: number) => {
                if (!parent.isExpand || !parent.children.length) return startY;
                const vis = parent.children.filter(c => c.isShow());
                let curY = startY;
                for (const c of vis) {
                    const cb = c.getBox();
                    const t = Math.min(0.85, Math.max(0.15, Math.abs(curY - spineY) / Math.max(1, boneLenY)));
                    const ribX = cursorX - t * 44;
                    const cx = ribX - cb.width - 20 - (depth - 1) * 18;
                    c.setPosition(Math.round(cx), Math.round(curY));
                    subMaxW = Math.max(subMaxW, cursorX - cx);
                    curY = upper ? curY - cb.height - subGapY : curY + cb.height + subGapY;
                    curY = placeSubs(c, curY, depth + 1);
                }
                return curY;
            };
            const firstSubY = upper ? spineY - 26 - 18 : spineY + 26;
            placeSubs(bone, firstSubY, 1);
            cursorX -= Math.max(boneGapX, bb.width + subMaxW + 48);
        });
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

        if (this.direct === 'down' || this.direct === 'timeline' || this.direct === 'fishbone') {
            this.createSpecialLinks();
            return;
        }

		createLine(root);
    }

    private createSpecialLinks() {
        const root = this.root;
        const lineWidth = this.lineWidth;
        const lineStyle = this.mind?.pageTheme?.lineStyle || 'curve';

        if (this.direct === 'down') {
            const drawOrg = (parent: Node) => {
                if (!parent.isExpand || !parent.children.length) return;
                const pBox = parent.getBox();
                const x1 = Math.round(pBox.x + pBox.width / 2);
                const y1 = Math.round(pBox.y + pBox.height);
                parent.children.forEach(child => {
                    if (!child.isShow()) return;
                    const stroke = parent.stroke || child.stroke || '#3b82f6';
                    child.stroke = stroke;
                    const cBox = child.getBox();
                    const x2 = Math.round(cBox.x + cBox.width / 2);
                    const y2 = Math.round(cBox.y);
                    const midY = Math.round((y1 + y2) / 2);
                    const d = lineStyle === 'straight'
                        ? `M${x1} ${y1} L${x2} ${y2}`
                        : lineStyle === 'polyline'
                            ? `M${x1} ${y1} L${x1} ${midY} L${x2} ${midY} L${x2} ${y2}`
                            : `M${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
                    const p = this.svgDom.path(d).stroke({ color: stroke, width: lineWidth, linecap: 'round', linejoin: 'round', dasharray: branchDashArray(parent.data.nodeStyle, child.data.nodeStyle) }).fill('none');
                    p.attr?.({ 'data-branch-node': child.getId(), 'data-branch-parent': parent.getId() });
                    drawOrg(child);
                });
            };
            drawOrg(root);
            return;
        }

        if (this.direct === 'timeline') {
            const rBox = root.getBox();
            const spineY = Math.round(rBox.y + rBox.height / 2);
            const milestones = root.isExpand ? root.children.filter(c => c.isShow()) : [];
            if (milestones.length) {
                const last = milestones[milestones.length - 1].getBox();
                const spineEndX = Math.round(last.x + last.width + 24);
                const spine = this.svgDom.path(`M${Math.round(rBox.x + rBox.width)} ${spineY} L${spineEndX} ${spineY}`).stroke({ color: '#3b82f6', width: lineWidth + 1.5, linecap: 'round' }).fill('none');
                spine.attr?.({ 'data-branch-node': root.getId(), 'data-branch-parent': root.getId() });
            }
            const drawSub = (parent: Node) => {
                if (!parent.isExpand) return;
                const pBox = parent.getBox();
                parent.children.forEach(c => {
                    if (!c.isShow()) return;
                    c.stroke = parent.stroke;
                    const cBox = c.getBox();
                    const x1 = Math.round(pBox.x + 12);
                    const y1 = Math.round(pBox.y + pBox.height / 2);
                    const x2 = Math.round(cBox.x);
                    const y2 = Math.round(cBox.y + cBox.height / 2);
                    const p = this.svgDom.path(`M${x1} ${y1} L${x1} ${y2} L${x2} ${y2}`).stroke({ color: c.stroke || '#3b82f6', width: lineWidth, linecap: 'round', linejoin: 'round' }).fill('none');
                    p.attr?.({ 'data-branch-node': c.getId(), 'data-branch-parent': parent.getId() });
                    drawSub(c);
                });
            };
            milestones.forEach(m => {
                const mBox = m.getBox();
                const mx = Math.round(mBox.x + 16);
                const my = mBox.y < spineY ? Math.round(mBox.y + mBox.height) : Math.round(mBox.y);
                const p = this.svgDom.path(`M${mx} ${spineY} L${mx} ${my}`).stroke({ color: m.stroke || '#3b82f6', width: lineWidth + 0.5, linecap: 'round' }).fill('none');
                p.attr?.({ 'data-branch-node': m.getId(), 'data-branch-parent': root.getId() });
                drawSub(m);
            });
            return;
        }

        if (this.direct === 'fishbone') {
            const rBox = root.getBox();
            const spineY = Math.round(rBox.y + rBox.height / 2);
            const bones = root.isExpand ? root.children.filter(c => c.isShow()) : [];
            if (bones.length) {
                const minX = Math.min(...bones.map(b => b.getBox().x)) - 36;
                const spine = this.svgDom.path(`M${Math.round(minX)} ${spineY} L${Math.round(rBox.x)} ${spineY}`).stroke({ color: '#3b82f6', width: lineWidth + 2, linecap: 'round' }).fill('none');
                spine.attr?.({ 'data-branch-node': root.getId(), 'data-branch-parent': root.getId() });
            }
            const drawFishSubs = (parent: Node) => {
                if (!parent.isExpand) return;
                parent.children.forEach(c => {
                    if (!c.isShow()) return;
                    c.stroke = parent.stroke;
                    const cBox = c.getBox();
                    const pBox = parent.getBox();
                    const y = Math.round(cBox.y + cBox.height / 2);
                    const p = this.svgDom.path(`M${Math.round(cBox.x + cBox.width)} ${y} L${Math.round(pBox.x + pBox.width + 18)} ${y}`).stroke({ color: c.stroke || '#3b82f6', width: lineWidth, linecap: 'round' }).fill('none');
                    p.attr?.({ 'data-branch-node': c.getId(), 'data-branch-parent': parent.getId() });
                    drawFishSubs(c);
                });
            };
            bones.forEach(bone => {
                const bBox = bone.getBox();
                const attachX = Math.round(bBox.x + bBox.width + 44);
                const tipX = Math.round(bBox.x + bBox.width);
                const tipY = Math.round(bBox.y + bBox.height / 2);
                const p = this.svgDom.path(`M${attachX} ${spineY} L${tipX} ${tipY}`).stroke({ color: bone.stroke || '#3b82f6', width: lineWidth + 0.6, linecap: 'round' }).fill('none');
                p.attr?.({ 'data-branch-node': bone.getId(), 'data-branch-parent': root.getId() });
                drawFishSubs(bone);
            });
        }
    }

    

}
