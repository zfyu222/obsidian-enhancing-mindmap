import type { Menu } from 'obsidian';

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Compute side-by-side submenu placement beside the parent menu card.
 * Prefers opening to the right; flips cleanly to the left when near the right viewport edge
 * (such as the top-right ellipsis "..." pane menu), never stacking on top of the parent menu.
 */
export function computeSubmenuPosition(
  parentRect: RectLike,
  triggerRect: RectLike | null,
  subRect: { width: number; height: number },
  vw: number,
  vh: number,
  gap = 6
): { left: number; top: number; side: 'left' | 'right' } {
  const margin = 8;
  const subW = Math.max(subRect.width || 0, 180);
  const subH = Math.max(subRect.height || 0, 40);
  const rightX = parentRect.right + gap;
  const leftX = parentRect.left - subW - gap;

  let left: number;
  let side: 'left' | 'right';
  if (rightX + subW <= vw - margin) {
    left = rightX;
    side = 'right';
  } else if (leftX >= margin) {
    left = leftX;
    side = 'left';
  } else {
    const spaceRight = vw - parentRect.right;
    const spaceLeft = parentRect.left;
    if (spaceLeft >= spaceRight) {
      side = 'left';
      left = Math.max(margin, leftX);
    } else {
      side = 'right';
      left = Math.min(Math.max(margin, vw - subW - margin), rightX);
    }
  }

  const anchorTop = triggerRect && triggerRect.height > 0 ? triggerRect.top - 6 : parentRect.top;
  const maxTop = Math.max(margin, vh - subH - margin);
  const top = Math.max(margin, Math.min(anchorTop, maxTop));
  return { left: Math.round(left), top: Math.round(top), side };
}

function findTriggerItem(parentDom: HTMLElement, explicit?: HTMLElement | null): HTMLElement | null {
  if (explicit && parentDom.contains(explicit)) return explicit;
  return (
    (parentDom.querySelector('.menu-item.selected') as HTMLElement | null) ||
    (parentDom.querySelector('.menu-item.is-selected') as HTMLElement | null) ||
    (parentDom.querySelector('.menu-item:hover') as HTMLElement | null)
  );
}

/**
 * Apply unified white card classes and position a submenu DOM node cleanly beside its parent menu.
 * Guards against Obsidian re-writing overlapping inline coordinates on hover/reposition.
 */
export function positionSubmenuDom(
  subDom: HTMLElement,
  parentDom: HTMLElement,
  triggerDom?: HTMLElement | null
) {
  if (!subDom || !parentDom || subDom === parentDom) return;
  subDom.classList.add('mm-pane-menu', 'mm-pane-submenu');

  const doc = subDom.ownerDocument;
  const win = doc?.defaultView;
  const apply = () => {
    if (!subDom.isConnected || !parentDom.isConnected) return false;
    const parentRect = parentDom.getBoundingClientRect?.();
    const subRect = subDom.getBoundingClientRect?.();
    if (!parentRect || !subRect || parentRect.width <= 0) return false;
    const trigger = findTriggerItem(parentDom, triggerDom);
    const triggerRect = trigger?.getBoundingClientRect?.() || null;
    const vw = doc.documentElement?.clientWidth || win?.innerWidth || 1280;
    const vh = doc.documentElement?.clientHeight || win?.innerHeight || 800;
    const pos = computeSubmenuPosition(parentRect, triggerRect, subRect, vw, vh, 6);
    const curLeft = parseFloat(subDom.style.left);
    const curTop = parseFloat(subDom.style.top);
    const nextSide = pos.side;
    if (
      Math.abs(curLeft - pos.left) >= 1 ||
      Math.abs(curTop - pos.top) >= 1 ||
      subDom.dataset.mmSide !== nextSide ||
      subDom.style.right !== 'auto'
    ) {
      subDom.style.left = `${pos.left}px`;
      subDom.style.top = `${pos.top}px`;
      subDom.style.right = 'auto';
      subDom.style.bottom = 'auto';
      subDom.dataset.mmSide = nextSide;
      return true;
    }
    return false;
  };

  apply();
  if (typeof win?.requestAnimationFrame === 'function') {
    win.requestAnimationFrame(() => apply());
  }

  // Defend against Obsidian overwriting inline left/top with overlapping coordinates
  const anySub = subDom as any;
  if (!anySub.__mmStyleGuard && typeof MutationObserver !== 'undefined') {
    const guard = new MutationObserver(() => {
      if (!subDom.isConnected || !parentDom.isConnected) {
        guard.disconnect();
        delete anySub.__mmStyleGuard;
        return;
      }
      if (apply()) guard.takeRecords();
    });
    guard.observe(subDom, { attributes: true, attributeFilter: ['style'] });
    anySub.__mmStyleGuard = guard;
  }
}

function getSubmenu(item: any): any {
  return item?.subMenu || item?.submenu || null;
}

function disableNativeAndStyle(menuObj: any, isSubmenu: boolean) {
  if (!menuObj || typeof menuObj !== 'object') return;
  if (typeof menuObj.setUseNativeMenu === 'function') {
    try { menuObj.setUseNativeMenu(false); } catch (_) {}
  } else {
    menuObj.useNativeMenu = false;
  }
  const dom: HTMLElement | undefined = menuObj.dom;
  if (dom?.classList) {
    dom.classList.add('mm-pane-menu');
    if (isSubmenu) dom.classList.add('mm-pane-submenu');
  }
}

function attachSubmenuWrappers(menuObj: any, parentMenuObj?: any, triggerItem?: any, visited = new Set<any>()) {
  if (!menuObj || typeof menuObj !== 'object' || visited.has(menuObj)) return;
  visited.add(menuObj);
  const isSub = !!parentMenuObj;
  disableNativeAndStyle(menuObj, isSub);

  if (isSub && !menuObj.__mmSubShowWrapped) {
    menuObj.__mmSubShowWrapped = true;
    const origShowAtPos = typeof menuObj.showAtPosition === 'function' ? menuObj.showAtPosition.bind(menuObj) : null;
    if (origShowAtPos) {
      menuObj.showAtPosition = function (...args: any[]) {
        disableNativeAndStyle(menuObj, true);
        attachSubmenuWrappers(menuObj, parentMenuObj, triggerItem);
        const res = origShowAtPos(...args);
        if (menuObj.dom && parentMenuObj?.dom) {
          positionSubmenuDom(menuObj.dom, parentMenuObj.dom, triggerItem?.dom);
        }
        return res;
      };
    }
  }

  const items: any[] | undefined = menuObj.items;
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const sub = getSubmenu(item);
      if (sub) attachSubmenuWrappers(sub, menuObj, item, visited);
      if (typeof item.setSubmenu === 'function' && !item.__mmSetSubWrapped) {
        item.__mmSetSubWrapped = true;
        const origSetSub = item.setSubmenu.bind(item);
        item.setSubmenu = function (...args: any[]) {
          const created = origSetSub(...args);
          const targetSub = created || getSubmenu(item);
          if (targetSub) attachSubmenuWrappers(targetSub, menuObj, item);
          return created;
        };
      }
    }
  }
}

function startBodySubmenuObserver(rootMenu: any) {
  const rootDom: HTMLElement | undefined = rootMenu?.dom;
  const doc = rootDom?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!rootDom || !doc?.body || typeof MutationObserver === 'undefined') return;
  if (rootMenu.__mmBodyObserver) {
    try { rootMenu.__mmBodyObserver.disconnect(); } catch (_) {}
  }

  const openStack: HTMLElement[] = [rootDom];
  const pruneStack = () => {
    for (let i = openStack.length - 1; i >= 0; i--) {
      if (!openStack[i].isConnected) openStack.splice(i, 1);
    }
  };
  const cleanup = () => {
    try { observer.disconnect(); } catch (_) {}
    if (rootMenu.__mmBodyObserver === observer) delete rootMenu.__mmBodyObserver;
  };

  const handleAddedMenu = (node: HTMLElement) => {
    if (!rootDom.isConnected) {
      cleanup();
      return;
    }
    if (node === rootDom) return;
    pruneStack();
    const parentDom = openStack[openStack.length - 1] || rootDom;
    if (!parentDom.isConnected) {
      cleanup();
      return;
    }
    positionSubmenuDom(node, parentDom);
    if (!openStack.includes(node)) openStack.push(node);
  };

  const observer = new MutationObserver(mutations => {
    let sawRootRemoved = false;
    for (const m of mutations) {
      m.removedNodes.forEach(n => {
        if (n === rootDom) sawRootRemoved = true;
        const el = n as HTMLElement;
        if ((el as any)?.__mmStyleGuard) {
          try { (el as any).__mmStyleGuard.disconnect(); } catch (_) {}
          delete (el as any).__mmStyleGuard;
        }
      });
      m.addedNodes.forEach(n => {
        const el = n as HTMLElement;
        if (el?.nodeType === 1 && el.classList?.contains('menu')) {
          handleAddedMenu(el);
        }
      });
    }
    pruneStack();
    if (sawRootRemoved || !rootDom.isConnected) cleanup();
  });

  observer.observe(doc.body, { childList: true });
  rootMenu.__mmBodyObserver = observer;

  if (typeof rootMenu.onHide === 'function' && !rootMenu.__mmHideHooked) {
    rootMenu.__mmHideHooked = true;
    rootMenu.onHide(() => cleanup());
  }
}

/**
 * Unify any Obsidian Menu and all its nested submenus (including those added later by core/plugins):
 * - Forces DOM card rendering (disables macOS native gray NSMenu)
 * - Applies consistent Tencent-Docs white card `.mm-pane-menu` styling to main menu & submenus
 * - Positions all submenus cleanly beside their parent card (left/right flip), never overlapping it
 */
export function unifyMenu(menu: Menu): Menu {
  const m: any = menu;
  if (!m || typeof m !== 'object') return menu;
  attachSubmenuWrappers(m);

  if (!m.__mmUnifiedWrapped) {
    m.__mmUnifiedWrapped = true;
    const wrapShow = (methodName: 'showAtPosition' | 'showAtMouseEvent') => {
      const orig = typeof m[methodName] === 'function' ? m[methodName].bind(m) : null;
      if (!orig) return;
      m[methodName] = function (...args: any[]) {
        attachSubmenuWrappers(m);
        const res = orig(...args);
        startBodySubmenuObserver(m);
        return res;
      };
    };
    wrapShow('showAtPosition');
    wrapShow('showAtMouseEvent');
  }
  return menu;
}
