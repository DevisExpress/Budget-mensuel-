(function () {
  'use strict';
  const view = document.getElementById('view'), nav = document.getElementById('nav');
  if (!view || !nav) return;
  const controls = () => Array.from(nav.querySelectorAll('button[data-page]'));
  const current = () => controls().find(b => b.classList.contains('active'));
  const modal = () => document.getElementById('sheet')?.classList.contains('open');
  const labels = {home:'Accueil', transactions:'Dépenses', planning:'Planification',
    analysis:'Analyse', savings:'Épargne', goals:'Objectifs', plus:'Plus'};
  const interactive = [
    'a', 'button', 'summary', 'input', 'select', 'textarea', 'label', '[contenteditable]',
    '[tabindex]', '[role=button]', '[role=link]', '[role=slider]', '[role=tab]', '[role=dialog]',
    'canvas', 'svg', 'img', '.clickable', '.exp-row', '.tx-row', '[data-swipe]',
    '[data-edit-tx]', '[data-go]', '[data-no-tab-swipe]'
  ].join(',');
  nav.setAttribute('aria-label', 'Navigation principale');
  for (const b of controls()) {
    const label = labels[b.dataset.page];
    if (label) b.setAttribute('aria-label', label);
    b.type = 'button';
  }
  function syncCurrent() {
    const selected = current();
    for (const b of controls()) {
      if (b === selected || (!selected && b.dataset.page === 'plus')) b.setAttribute('aria-current', selected ? 'page' : 'location');
      else b.removeAttribute('aria-current');
    }
  }
  syncCurrent();
  new MutationObserver(syncCurrent).observe(nav,{subtree:true,attributes:true,attributeFilter:['class']});
  nav.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || modal()) return;
    const tabs = controls(), i = tabs.indexOf(e.target);
    if (i < 0) return;
    const next = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:tabs.length-1}[e.key];
    if (typeof next !== 'number') return;
    e.preventDefault();
    tabs[Math.max(0,Math.min(next,tabs.length-1))]?.focus();
  });
  let start;
  function clear() { start = null; }
  function isInteractive(el) {
    if (!(el instanceof Element) || el.closest(interactive)) return true;
    for (let node = el; node && node !== view; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return true;
      // Existing app uses data-* delegated click actions on non-button cards.
      if (Array.from(node.attributes).some(a => a.name.startsWith('data-'))) return true;
    }
    return false;
  }
  view.addEventListener('touchstart', e => {
    clear();
    if (e.touches.length !== 1 || modal() || isInteractive(e.target)) return;
    const t = e.touches[0];
    const viewport = window.visualViewport;
    if ((viewport?.scale ?? 1) > 1.01 || t.clientX < 30 || t.clientX > innerWidth - 30) return;
    const tab = current();
    if (tab) start = {id:t.identifier, x:t.clientX, y:t.clientY, at:performance.now(), tab};
  }, {passive:true});
  view.addEventListener('touchmove', e => {
    if (!start) return;
    const t=e.touches[0];
    if (e.touches.length !== 1 || t.identifier !== start.id) return clear();
    const dx=Math.abs(t.clientX-start.x), dy=Math.abs(t.clientY-start.y);
    if (dy > 18 && dy >= dx) return clear();
    // Claim only a clearly horizontal move, leaving vertical scrolling and zoom native.
    const tabs=controls(), next=tabs[tabs.indexOf(start.tab)+(t.clientX<start.x?1:-1)];
    if (next && dx>=14 && dx>=dy*1.7 && e.cancelable) { e.preventDefault(); start.claimed=true; }
  }, {passive:false});
  view.addEventListener('touchcancel', clear, {passive:true});
  view.addEventListener('touchend', e => {
    if (!start) return;
    const s=start;
    clear();
    const t = e.changedTouches[0];
    if (e.touches.length || e.changedTouches.length !== 1 || !t || t.identifier !== s.id ||
        modal() || current() !== s.tab || performance.now()-s.at > 600) return;
    const dx=t.clientX-s.x,dy=t.clientY-s.y;
    if (Math.abs(dx)<68 || Math.abs(dy)>42 || Math.abs(dx)<Math.abs(dy)*1.7 ||
        t.clientX<24 || t.clientX>innerWidth-24) return;
    const tabs=controls(), dest=tabs[tabs.indexOf(s.tab)+(dx<0?1:-1)];
    // If the browser has already claimed the gesture, leave it entirely to the browser.
    if (!dest || (!s.claimed && !e.cancelable)) return;
    if (e.cancelable) e.preventDefault();
    dest.click();
  }, {passive:false});
})();
