import MindMap from './mindmap';
import INode from './INode';
import { t } from '../lang/helpers';

/**
 * Collapsible lightweight SVG minimap docked above the bottom-right capsule.
 * Maps visible nodes as colored pills and shows the live viewport as a draggable red frame.
 */
export default class MindMapMinimap {
  element: HTMLElement;
  private doc: Document;
  private svg: SVGSVGElement;
  private nodesGroup: SVGGElement;
  private viewportRect: SVGRectElement;
  private rafId?: number;
  private dragMode: 'none' | 'jump' | 'frame' = 'none';
  private frameGrabOffset = { dx: 0, dy: 0 };
  private bounds = { minX: 0, minY: 0, width: 1000, height: 1000, scale: 0.1, offsetX: 0, offsetY: 0 };
  private vpBox = { x: 0, y: 0, w: 40, h: 30 };
  private readonly mapW = 204;
  private readonly mapH = 132;

  constructor(private map: MindMap, host: HTMLElement) {
    this.doc = host.ownerDocument;
    this.element = this.doc.createElement('div');
    this.element.className = 'mm-minimap';
    this.element.setAttribute('aria-label', t('View navigation'));
    this.element.hidden = true;

    const header = this.doc.createElement('div');
    header.className = 'mm-minimap-header';
    const title = this.doc.createElement('span');
    title.textContent = t('View navigation');
    const close = this.doc.createElement('button');
    close.type = 'button';
    close.className = 'mm-minimap-close';
    close.textContent = '×';
    close.setAttribute('aria-label', t('Close'));
    close.addEventListener('click', () => this.setVisible(false));
    header.append(title, close);

    const ns = 'http://www.w3.org/2000/svg';
    this.svg = this.doc.createElementNS(ns, 'svg');
    this.svg.setAttribute('width', String(this.mapW));
    this.svg.setAttribute('height', String(this.mapH));
    this.svg.setAttribute('viewBox', `0 0 ${this.mapW} ${this.mapH}`);
    this.svg.classList.add('mm-minimap-svg');

    this.nodesGroup = this.doc.createElementNS(ns, 'g');
    this.viewportRect = this.doc.createElementNS(ns, 'rect');
    this.viewportRect.classList.add('mm-minimap-viewport');
    this.svg.append(this.nodesGroup, this.viewportRect);

    this.svg.addEventListener('mousedown', this.onMouseDown);
    this.doc.addEventListener('mousemove', this.onMouseMove);
    this.doc.addEventListener('mouseup', this.onMouseUp);

    this.element.append(header, this.svg);
    host.appendChild(this.element);

    this.map.on('mindMapChange', this.scheduleRender);
    this.map.on('toolbarChange', this.scheduleRender);
    this.map.on('statusChange', this.scheduleRender);
    this.map.containerEL?.addEventListener('scroll', this.scheduleRender, { passive: true });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  toggle() {
    this.setVisible(this.element.hidden);
  }

  setVisible(visible: boolean) {
    this.element.hidden = !visible;
    if (visible) this.render();
    this.map.emit?.('minimapVisibilityChange', visible);
  }

  scheduleRender = () => {
    if (this.element.hidden) return;
    if (this.rafId !== undefined) return;
    const win = this.doc.defaultView;
    if (win?.requestAnimationFrame) {
      this.rafId = win.requestAnimationFrame(() => {
        this.rafId = undefined;
        this.render();
      });
    } else {
      this.render();
    }
  };

  render() {
    if (this.element.hidden || !this.map.root || !this.map.containerEL) return;
    const boxes: Array<{ x: number; y: number; width: number; height: number; isRoot: boolean; color: string }> = [];
    this.map.traverseAll((n: INode) => {
      if (!n.isShow()) return;
      const b = n.getBox();
      boxes.push({
        x: b.x,
        y: b.y,
        width: Math.max(8, b.width),
        height: Math.max(6, b.height),
        isRoot: !!n.data.isRoot,
        color: n.data.isRoot ? '#2563eb' : (n.stroke || '#64748b')
      });
    });
    if (!boxes.length) return;

    const vp = this.map.containerEL;
    const zoom = (this.map.mindScale || 100) / 100;
    const zOff = this.map.getZoomOffset?.() || { x: 0, y: 0 };
    const vpX = (vp.scrollLeft - zOff.x) / zoom;
    const vpY = (vp.scrollTop - zOff.y) / zoom;
    const vpW = (vp.clientWidth || 800) / zoom;
    const vpH = (vp.clientHeight || 600) / zoom;

    const pad = 80;
    const minX = Math.min(...boxes.map(b => b.x), vpX) - pad;
    const minY = Math.min(...boxes.map(b => b.y), vpY) - pad;
    const maxX = Math.max(...boxes.map(b => b.x + b.width), vpX + vpW) + pad;
    const maxY = Math.max(...boxes.map(b => b.y + b.height), vpY + vpH) + pad;
    const width = Math.max(240, maxX - minX);
    const height = Math.max(160, maxY - minY);
    const scale = Math.min((this.mapW - 12) / width, (this.mapH - 12) / height);
    const offsetX = (this.mapW - width * scale) / 2;
    const offsetY = (this.mapH - height * scale) / 2;
    this.bounds = { minX, minY, width, height, scale, offsetX, offsetY };

    const ns = 'http://www.w3.org/2000/svg';
    this.nodesGroup.textContent = '';
    for (const b of boxes) {
      const r = this.doc.createElementNS(ns, 'rect');
      r.setAttribute('x', ((b.x - minX) * scale + offsetX).toFixed(1));
      r.setAttribute('y', ((b.y - minY) * scale + offsetY).toFixed(1));
      r.setAttribute('width', Math.max(3, b.width * scale).toFixed(1));
      r.setAttribute('height', Math.max(2.2, b.height * scale).toFixed(1));
      r.setAttribute('rx', b.isRoot ? '2' : '1');
      r.setAttribute('fill', b.color);
      r.setAttribute('opacity', b.isRoot ? '0.95' : '0.78');
      this.nodesGroup.appendChild(r);
    }

    const rx = (vpX - minX) * scale + offsetX;
    const ry = (vpY - minY) * scale + offsetY;
    const rw = Math.max(12, vpW * scale);
    const rh = Math.max(10, vpH * scale);
    this.vpBox = { x: rx, y: ry, w: rw, h: rh };
    this.viewportRect.setAttribute('x', rx.toFixed(1));
    this.viewportRect.setAttribute('y', ry.toFixed(1));
    this.viewportRect.setAttribute('width', rw.toFixed(1));
    this.viewportRect.setAttribute('height', rh.toFixed(1));
  }

  private panToCanvasPoint(canvasCenterX: number, canvasCenterY: number) {
    const vp = this.map.containerEL;
    if (!vp) return;
    const zoom = (this.map.mindScale || 100) / 100;
    const zOff = this.map.getZoomOffset?.() || { x: 0, y: 0 };
    vp.scrollLeft = Math.max(0, canvasCenterX * zoom + zOff.x - (vp.clientWidth || 800) / 2);
    vp.scrollTop = Math.max(0, canvasCenterY * zoom + zOff.y - (vp.clientHeight || 600) / 2);
    this.render();
  }

  private onMouseDown = (evt: MouseEvent) => {
    if (evt.button !== 0) return;
    evt.preventDefault();
    evt.stopPropagation();
    const rect = this.svg.getBoundingClientRect();
    const mx = evt.clientX - rect.left;
    const my = evt.clientY - rect.top;
    const insideFrame =
      mx >= this.vpBox.x && mx <= this.vpBox.x + this.vpBox.w &&
      my >= this.vpBox.y && my <= this.vpBox.y + this.vpBox.h;
    if (insideFrame) {
      this.dragMode = 'frame';
      this.frameGrabOffset = {
        dx: mx - (this.vpBox.x + this.vpBox.w / 2),
        dy: my - (this.vpBox.y + this.vpBox.h / 2)
      };
      this.svg.classList.add('is-dragging');
    } else {
      this.dragMode = 'jump';
      const { minX, minY, scale, offsetX, offsetY } = this.bounds;
      this.panToCanvasPoint((mx - offsetX) / scale + minX, (my - offsetY) / scale + minY);
    }
  };

  private onMouseMove = (evt: MouseEvent) => {
    if (this.dragMode === 'none') return;
    evt.preventDefault();
    const rect = this.svg.getBoundingClientRect();
    const mx = evt.clientX - rect.left - (this.dragMode === 'frame' ? this.frameGrabOffset.dx : 0);
    const my = evt.clientY - rect.top - (this.dragMode === 'frame' ? this.frameGrabOffset.dy : 0);
    const { minX, minY, scale, offsetX, offsetY } = this.bounds;
    this.panToCanvasPoint((mx - offsetX) / scale + minX, (my - offsetY) / scale + minY);
  };

  private onMouseUp = () => {
    if (this.dragMode !== 'none') {
      this.dragMode = 'none';
      this.svg.classList.remove('is-dragging');
    }
  };

  destroy() {
    if (this.rafId !== undefined) this.doc.defaultView?.cancelAnimationFrame?.(this.rafId);
    this.doc.removeEventListener('mousemove', this.onMouseMove);
    this.doc.removeEventListener('mouseup', this.onMouseUp);
    this.map.off('mindMapChange', this.scheduleRender);
    this.map.off('toolbarChange', this.scheduleRender);
    this.map.off('statusChange', this.scheduleRender);
    this.map.containerEL?.removeEventListener('scroll', this.scheduleRender);
    this.element.remove();
  }
}
