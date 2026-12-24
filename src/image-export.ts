/** Flatten transparent canvas layers over the same ancestor backgrounds the user sees. */
export function exportBackground(element: HTMLElement) {
  const layers: HTMLElement[] = [];
  for (let current: HTMLElement | null = element; current; current = current.parentElement) layers.unshift(current);
  const canvas = element.ownerDocument.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 1, 1);
  const win = element.ownerDocument.defaultView!;
  layers.forEach(layer => {
    context.fillStyle = win.getComputedStyle(layer).backgroundColor;
    context.fillRect(0, 0, 1, 1);
  });
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${red}, ${green}, ${blue})`;
}

import { selectionRoots } from './mindmap/selection';

/** Capture a cropped copy so exporting never moves the live graph or its viewport. */
export function imageSnapshot(map: any, options?: { nodes?: any[] }) {
  const boxes: any[] = [];
  let allowedIds: Set<string> | null = null;
  if (options?.nodes?.length) {
    const roots = selectionRoots(options.nodes);
    allowedIds = new Set<string>();
    const visit = (node: any) => {
      if (!node || !node.isShow()) return;
      allowedIds!.add(node.getId());
      boxes.push(node.getBox());
      (node.children || []).forEach(visit);
    };
    roots.forEach(visit);
  } else {
    map.traverseAll((node: any) => { if (node.isShow()) boxes.push(node.getBox()); });
    const svg = map.contentEL.querySelector('svg');
    if (svg) {
      const box = svg.getBBox();
      if (box.width || box.height) boxes.push(box);
    }
  }
  if (!boxes.length) throw new Error('Empty mind map');
  const pad = allowedIds ? 40 : 60;
  const left = Math.min(...boxes.map(box => box.x)) - pad;
  const top = Math.min(...boxes.map(box => box.y)) - pad;
  const width = Math.ceil(Math.max(...boxes.map(box => box.x + box.width)) - left + pad);
  const height = Math.ceil(Math.max(...boxes.map(box => box.y + box.height)) - top + pad);
  const background = exportBackground(map.contentEL);
  const host = map.contentEL.ownerDocument.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-100000px', top: '0', pointerEvents: 'none' });
  const crop = host.ownerDocument.createElement('div');
  Object.assign(crop.style, { position: 'relative', overflow: 'hidden', width: `${width}px`, height: `${height}px`,
    background });
  const clone = map.contentEL.cloneNode(true) as HTMLElement;
  // Its background color is already flattened into the crop, including any alpha.
  Object.assign(clone.style, { position: 'absolute', left: `${-left}px`, top: `${-top}px`,
    width: `${map.contentEL.offsetWidth}px`, height: `${map.contentEL.offsetHeight}px`, transform: 'none', backgroundColor: 'transparent' });
  if (allowedIds) {
    clone.querySelectorAll('.mm-node').forEach(el => {
      const id = el.getAttribute('data-id') || '';
      if (!allowedIds!.has(id)) el.remove();
    });
    clone.querySelectorAll('[data-branch-node]').forEach(el => {
      const childId = el.getAttribute('data-branch-node') || '';
      const parentId = el.getAttribute('data-branch-parent') || '';
      if (!allowedIds!.has(childId) || !allowedIds!.has(parentId)) el.remove();
    });
    clone.querySelectorAll('.mm-relations, .mm-graft-links, .mm-summaries-svg').forEach(el => el.remove());
  }
  const sourceMap = new Map<string, HTMLImageElement>();
  const sourceImages = map.contentEL.querySelectorAll('img') as NodeListOf<HTMLImageElement>;
  sourceImages.forEach((img, i) => sourceMap.set(`${img.getAttribute('src') || ''}::${i}`, img));
  const images: HTMLImageElement[] = [];
  const cloneImages = clone.querySelectorAll('img');
  if (allowedIds) {
    cloneImages.forEach(image => {
      const src = image.getAttribute('src') || '';
      const source = Array.from(sourceImages).find(s => (s.getAttribute('src') || '') === src && s.getClientRects().length);
      if (!source) return;
      const style = source.ownerDocument.defaultView!.getComputedStyle(source);
      image.style.width = style.width;
      image.style.height = style.height;
      image.removeAttribute('srcset');
      image.loading = 'eager';
      image.src = source.currentSrc || source.src;
      images.push(image);
    });
  } else {
    cloneImages.forEach((image, index) => {
      const source = sourceImages[index];
      if (!source?.getClientRects().length) return;
      const style = source.ownerDocument.defaultView!.getComputedStyle(source);
      // A fresh offscreen clone has no intrinsic size until decoding finishes.
      image.style.width = style.width;
      image.style.height = style.height;
      image.removeAttribute('srcset');
      image.loading = 'eager';
      image.src = source.currentSrc || source.src;
      images.push(image);
    });
  }
  clone.querySelectorAll('.mm-node-select, .mm-edit-node, .mm-search-match, .mm-search-current').forEach(el =>
    el.classList.remove('mm-node-select', 'mm-edit-node', 'mm-search-match', 'mm-search-current'));
  clone.querySelectorAll('.mm-node-resize, .mm-img-resize-handle, .mm-img-zoom-btn, .mm-img-size-badge, .mm-node-menu, .mm-node-layout-indicate, .mm-selection-rectangle, .mm-drag-preview, .mm-graft-bar').forEach(el => el.remove());
  crop.appendChild(clone);
  host.appendChild(crop);
  map.containerEL.appendChild(host);
  return { element: crop, width, height, background,
    ready: async () => { await Promise.all(images.map(image => image.decode())); },
    remove: () => host.remove() };
}

export function imageFilename(path: string, pageName: string, format: string) {
  const base = path.split('/').pop()!.replace(/\.md$/i, '');
  const page = pageName ? '-' + pageName : '';
  return (base + page).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/[. ]+$/, '') + '.' + format;
}
