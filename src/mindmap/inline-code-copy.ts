const COPY_ICON_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>';
const CHECK_ICON_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.5l3 3 6.6-6.8"/></svg>';

export async function copyInlineCodeText(text: string, doc?: Document | null): Promise<boolean> {
  if (!text) return false;
  const win = doc?.defaultView || (typeof window !== 'undefined' ? window : undefined);
  const clip = (win as any)?.navigator?.clipboard || (typeof navigator !== 'undefined' ? navigator.clipboard : undefined);
  if (clip && typeof clip.writeText === 'function') {
    try {
      await clip.writeText(text);
      return true;
    } catch (_) {}
  }
  if (doc?.body && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
    try {
      const ta = doc.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      doc.body.appendChild(ta);
      ta.select();
      const ok = doc.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (_) {}
  }
  return false;
}

/**
 * Decorate inline <code> elements (outside <pre>) inside a rendered Markdown container
 * with a compact, unobtrusive quick-copy icon button.
 */
export function enhanceInlineCodeCopy(container?: HTMLElement | null): number {
  if (!container || typeof container.querySelectorAll !== 'function') return 0;
  const doc = container.ownerDocument;
  if (!doc) return 0;
  const codes = Array.from(container.querySelectorAll('code')) as HTMLElement[];
  let count = 0;

  for (const code of codes) {
    if (!code || code.closest?.('pre')) continue;
    if (code.parentElement?.classList?.contains('mm-inline-code-wrap') || String(code.parentElement?.className || '').includes('mm-inline-code-wrap')) continue;
    const rawText = code.textContent || '';
    if (!rawText.trim()) continue;

    const parent = code.parentNode;
    if (!parent) continue;

    const wrap = doc.createElement('span');
    wrap.className = 'mm-inline-code-wrap';
    wrap.classList?.add('mm-inline-code-wrap');

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'mm-inline-code-copy-btn';
    btn.innerHTML = COPY_ICON_SVG;

    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    btn.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      void copyInlineCodeText(rawText, doc).then(ok => {
        if (!ok) return;
        btn.classList.add('is-copied');
        btn.innerHTML = CHECK_ICON_SVG;
        if (resetTimer !== undefined) clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          btn.classList.remove('is-copied');
          btn.innerHTML = COPY_ICON_SVG;
          resetTimer = undefined;
        }, 1200);
      });
    });

    parent.insertBefore(wrap, code);
    wrap.appendChild(code);
    wrap.appendChild(btn);
    count++;
  }
  return count;
}
