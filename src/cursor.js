export function cursorInitScript() {
  if (window.__brollCursorInitialized) return;
  window.__brollCursorInitialized = true;

  const STYLE_ID = 'broll-cursor-styles';
  const CURSOR_ID = 'broll-cursor';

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
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureCursorElement() {
    injectStyles();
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

  let lastX = -100;
  let lastY = -100;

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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureCursorElement, { once: true });
  } else {
    ensureCursorElement();
  }
}
