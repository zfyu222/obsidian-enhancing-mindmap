import { t } from '../lang/helpers';

export interface LightboxImageItem {
  src: string;
  alt?: string;
}

export const LIGHTBOX_MIN_SCALE = 0.25;
export const LIGHTBOX_MAX_SCALE = 4;

export function clampLightboxScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.round(Math.max(LIGHTBOX_MIN_SCALE, Math.min(LIGHTBOX_MAX_SCALE, scale)) * 100) / 100;
}

export function stepLightboxIndex(index: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, index + delta));
}

/**
 * Fullscreen modal image lightbox matching Tencent-Docs / WPS presentation:
 * dark translucent backdrop, centered high-res image, left/right nav chevrons,
 * wheel zoom, drag pan, double-click zoom toggle, and Esc/backdrop dismissal.
 */
export default class ImageLightbox {
  private overlay: HTMLElement | null = null;
  private imgEl: HTMLImageElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private zoomLabel: HTMLButtonElement | null = null;
  private counterEl: HTMLElement | null = null;
  private items: LightboxImageItem[] = [];
  private index = 0;
  private scale = 1;
  private tx = 0;
  private ty = 0;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragBaseX = 0;
  private dragBaseY = 0;
  private dragMoved = false;
  private cleanupFns: Array<() => void> = [];

  constructor(private doc: Document) {}

  get isOpen(): boolean {
    return !!this.overlay;
  }

  open(items: LightboxImageItem[], startIndex = 0) {
    const valid = (items || []).filter(item => item && item.src);
    if (!valid.length) return;
    this.close();
    this.items = valid;
    this.index = Math.max(0, Math.min(valid.length - 1, startIndex));
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;

    const doc = this.doc;
    const win = doc.defaultView;
    const overlay = doc.createElement('div');
    overlay.className = 'mm-lightbox-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('View image'));

    const stage = doc.createElement('div');
    stage.className = 'mm-lightbox-stage';

    const img = doc.createElement('img');
    img.className = 'mm-lightbox-img';
    img.setAttribute('draggable', 'false');
    stage.appendChild(img);

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mm-lightbox-close';
    closeBtn.title = `${t('Close')} (Esc)`;
    closeBtn.setAttribute('aria-label', t('Close'));
    closeBtn.innerHTML =
      '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
      '<path d="M5 5l10 10M15 5L5 15"/></svg>';
    closeBtn.addEventListener('click', e => { e.stopPropagation(); this.close(); });

    const prevBtn = doc.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'mm-lightbox-nav mm-lightbox-prev';
    prevBtn.title = t('Previous image');
    prevBtn.setAttribute('aria-label', t('Previous image'));
    prevBtn.innerHTML =
      '<svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M12.5 4.5L7 10l5.5 5.5"/></svg>';
    prevBtn.addEventListener('click', e => { e.stopPropagation(); this.go(-1); });

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'mm-lightbox-nav mm-lightbox-next';
    nextBtn.title = t('Next image');
    nextBtn.setAttribute('aria-label', t('Next image'));
    nextBtn.innerHTML =
      '<svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M7.5 4.5L13 10l-5.5 5.5"/></svg>';
    nextBtn.addEventListener('click', e => { e.stopPropagation(); this.go(1); });

    const toolbar = doc.createElement('div');
    toolbar.className = 'mm-lightbox-toolbar';
    toolbar.addEventListener('click', e => e.stopPropagation());

    const zoomOutBtn = doc.createElement('button');
    zoomOutBtn.type = 'button';
    zoomOutBtn.className = 'mm-lightbox-btn';
    zoomOutBtn.textContent = '−';
    zoomOutBtn.title = t('Zoom out');
    zoomOutBtn.addEventListener('click', () => this.setScale(this.scale - 0.25));

    const zoomLabel = doc.createElement('button');
    zoomLabel.type = 'button';
    zoomLabel.className = 'mm-lightbox-btn mm-lightbox-zoom-label';
    zoomLabel.title = t('Reset zoom');
    zoomLabel.addEventListener('click', () => this.resetView());

    const zoomInBtn = doc.createElement('button');
    zoomInBtn.type = 'button';
    zoomInBtn.className = 'mm-lightbox-btn';
    zoomInBtn.textContent = '+';
    zoomInBtn.title = t('Zoom in');
    zoomInBtn.addEventListener('click', () => this.setScale(this.scale + 0.25));

    const counter = doc.createElement('span');
    counter.className = 'mm-lightbox-counter';

    toolbar.append(zoomOutBtn, zoomLabel, zoomInBtn, counter);
    overlay.append(stage, closeBtn, prevBtn, nextBtn, toolbar);

    overlay.addEventListener('click', e => {
      if (this.dragMoved) { this.dragMoved = false; return; }
      if (e.target === overlay || e.target === stage) this.close();
    });

    overlay.addEventListener('wheel', e => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      this.setScale(this.scale + delta);
    }, { passive: false });

    img.addEventListener('dblclick', e => {
      e.stopPropagation();
      if (this.scale > 1.05) this.resetView();
      else this.setScale(2);
    });

    img.addEventListener('mousedown', e => {
      if (e.button !== 0 || this.scale <= 1) return;
      e.preventDefault();
      e.stopPropagation();
      this.dragging = true;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragBaseX = this.tx;
      this.dragBaseY = this.ty;
      img.classList.add('is-dragging');
    });

    const onMouseMove = (e: MouseEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.dragMoved = true;
      this.tx = this.dragBaseX + dx;
      this.ty = this.dragBaseY + dy;
      this.applyTransform();
    };

    const onMouseUp = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.imgEl?.classList.remove('is-dragging');
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!this.overlay) return;
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        this.close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        this.go(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        this.go(1);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault(); e.stopPropagation();
        this.setScale(this.scale + 0.25);
      } else if (e.key === '-') {
        e.preventDefault(); e.stopPropagation();
        this.setScale(this.scale - 0.25);
      } else if (e.key === '0') {
        e.preventDefault(); e.stopPropagation();
        this.resetView();
      }
    };

    const keyHost: EventTarget = win || doc;
    keyHost.addEventListener('keydown', onKeyDown as EventListener, true);
    doc.addEventListener('mousemove', onMouseMove);
    doc.addEventListener('mouseup', onMouseUp);
    this.cleanupFns = [
      () => keyHost.removeEventListener('keydown', onKeyDown as EventListener, true),
      () => doc.removeEventListener('mousemove', onMouseMove),
      () => doc.removeEventListener('mouseup', onMouseUp)
    ];

    this.overlay = overlay;
    this.imgEl = img;
    this.prevBtn = prevBtn;
    this.nextBtn = nextBtn;
    this.zoomLabel = zoomLabel;
    this.counterEl = counter;

    doc.body.appendChild(overlay);
    this.renderCurrent();
  }

  private renderCurrent() {
    const item = this.items[this.index];
    if (!item || !this.imgEl) return;
    this.imgEl.src = item.src;
    this.imgEl.alt = item.alt || '';
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();
    if (this.prevBtn) this.prevBtn.hidden = this.index <= 0;
    if (this.nextBtn) this.nextBtn.hidden = this.index >= this.items.length - 1;
    if (this.counterEl) {
      this.counterEl.hidden = this.items.length <= 1;
      this.counterEl.textContent = `${this.index + 1} / ${this.items.length}`;
    }
  }

  private setScale(next: number) {
    this.scale = clampLightboxScale(next);
    if (this.scale <= 1) {
      this.tx = 0;
      this.ty = 0;
    }
    this.applyTransform();
  }

  private resetView() {
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.applyTransform();
  }

  private applyTransform() {
    if (this.imgEl) {
      this.imgEl.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
      this.imgEl.classList.toggle('is-zoomed', this.scale > 1);
    }
    if (this.zoomLabel) {
      this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    }
  }

  go(delta: number) {
    const next = stepLightboxIndex(this.index, delta, this.items.length);
    if (next === this.index) return;
    this.index = next;
    this.renderCurrent();
  }

  close() {
    this.dragging = false;
    this.cleanupFns.forEach(fn => fn());
    this.cleanupFns = [];
    this.overlay?.remove();
    this.overlay = null;
    this.imgEl = null;
    this.prevBtn = null;
    this.nextBtn = null;
    this.zoomLabel = null;
    this.counterEl = null;
  }

  destroy() {
    this.close();
  }
}
