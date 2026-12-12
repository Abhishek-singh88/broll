export function cursorInitScript(options = { cursor: true }) {
  if (window.__brollCursorInitialized) return;
  window.__brollCursorInitialized = true;

  const enableCursor = options?.cursor !== false;
  const STYLE_ID = 'broll-cursor-styles';
  const CURSOR_ID = 'broll-cursor';
  const CAPTION_ID = 'broll-caption';
  const KEYHUD_ID = 'broll-keyhud';

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${CURSOR_ID} {
        position: fixed;
        top: 0;
        left: 0;
        width: 24px;
        height: 24px;
        pointer-events: none;
        z-index: 2147483647;
        transform: translate3d(-100px, -100px, 0);
        transition: opacity 0.15s ease;
        opacity: 0;
        filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.35));
        will-change: transform;
      }

      .broll-ripple {
        position: fixed;
        top: 0;
        left: 0;
        width: 12px;
        height: 12px;
        margin-left: -6px;
        margin-top: -6px;
        border-radius: 9999px;
        border: 2px solid rgba(59, 130, 246, 0.9);
        background: rgba(59, 130, 246, 0.22);
        pointer-events: none;
        z-index: 2147483646;
        animation: broll-ripple 480ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        will-change: transform, opacity;
      }

      @keyframes broll-ripple {
        0% {
          transform: scale(0.5);
          opacity: 0.95;
        }
        100% {
          transform: scale(3.4);
          opacity: 0;
        }
      }

      #${CAPTION_ID} {
        position: fixed;
        left: 50%;
        bottom: 24px;
        transform: translate3d(-50%, 8px, 0);
        background: rgba(15, 23, 42, 0.88);
        color: #f8fafc;
        border: 1px solid rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(8px);
        padding: 8px 18px;
        border-radius: 999px;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        font-weight: 500;
        letter-spacing: 0.01em;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4);
        pointer-events: none;
        z-index: 2147483645;
        opacity: 0;
        transition: opacity 0.2s ease, transform 0.2s ease;
        max-width: 80vw;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      #${CAPTION_ID}.visible {
        opacity: 1;
        transform: translate3d(-50%, 0, 0);
      }

      #${KEYHUD_ID} {
        position: fixed;
        right: 24px;
        bottom: 24px;
        background: rgba(15, 23, 42, 0.9);
        color: #f8fafc;
        border: 1px solid rgba(255, 255, 255, 0.22);
        border-bottom-width: 3px;
        backdrop-filter: blur(8px);
        padding: 7px 14px;
        border-radius: 9px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.4);
        pointer-events: none;
        z-index: 2147483645;
        opacity: 0;
        transform: translate3d(0, 8px, 0) scale(0.95);
        transition: opacity 0.15s ease, transform 0.15s ease;
      }

      #${KEYHUD_ID}.visible {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureCursorElement() {
    injectStyles();
    if (!enableCursor) return null;
    let cursor = document.getElementById(CURSOR_ID);
    if (!cursor && document.body) {
      cursor = document.createElement('div');
      cursor.id = CURSOR_ID;
      cursor.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M4.5 3.5L19.5 11.2L12.6 13.4L9.8 20.2L4.5 3.5Z"
            fill="#111827"
            stroke="#FFFFFF"
            stroke-width="1.75"
            stroke-linejoin="round"
          />
        </svg>
      `;
      document.body.appendChild(cursor);
    }
    return cursor;
  }

  function formatKeyLabel(key) {
    const map = {
      Enter: '⏎ Enter',
      Escape: 'Esc',
      Tab: '⇥ Tab',
      Backspace: '⌫ Backspace',
      Space: '␣ Space',
      ArrowUp: '↑',
      ArrowDown: '↓',
      ArrowLeft: '←',
      ArrowRight: '→',
    };
    if (map[key]) return map[key];
    return String(key).replace(/\+/g, ' + ');
  }

  let keyTimer = null;

  window.__brollSetCaption = (text) => {
    if (!document.body) return;
    injectStyles();
    let el = document.getElementById(CAPTION_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = CAPTION_ID;
      document.body.appendChild(el);
    }
    if (text && String(text).trim()) {
      el.textContent = String(text).trim();
      el.classList.add('visible');
    } else {
      el.classList.remove('visible');
    }
  };

  window.__brollShowKey = (key) => {
    if (!document.body || !key) return;
    injectStyles();
    let el = document.getElementById(KEYHUD_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = KEYHUD_ID;
      document.body.appendChild(el);
    }
    el.textContent = formatKeyLabel(key);
    el.classList.add('visible');
    if (keyTimer) clearTimeout(keyTimer);
    keyTimer = setTimeout(() => {
      el.classList.remove('visible');
    }, 900);
  };

  let lastX = -100;
  let lastY = -100;

  if (enableCursor) {
    window.addEventListener(
      'mousemove',
      (event) => {
        lastX = event.clientX;
        lastY = event.clientY;
        const cursor = ensureCursorElement();
        if (cursor) {
          cursor.style.opacity = '1';
          cursor.style.transform = `translate3d(${lastX}px, ${lastY}px, 0)`;
        }
      },
      { passive: true, capture: true }
    );

    window.addEventListener(
      'mousedown',
      (event) => {
        if (!document.body) return;
        ensureCursorElement();
        const x = typeof event.clientX === 'number' ? event.clientX : lastX;
        const y = typeof event.clientY === 'number' ? event.clientY : lastY;

        const ripple = document.createElement('div');
        ripple.className = 'broll-ripple';
        ripple.style.left = `${x}px`;
        ripple.style.top = `${y}px`;
        document.body.appendChild(ripple);

        ripple.addEventListener(
          'animationend',
          () => {
            ripple.remove();
          },
          { once: true }
        );
        setTimeout(() => {
          if (ripple.parentNode) ripple.remove();
        }, 550);
      },
      { passive: true, capture: true }
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureCursorElement, { once: true });
  } else {
    ensureCursorElement();
  }
}
