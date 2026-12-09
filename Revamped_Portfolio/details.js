/**
 * Portfolio details — vertical gallery + full-screen viewer
 *
 * - Natural scrolling: Lenis smooths mouse-wheel/trackpad only (defaults: lerp 0.1);
 *   touch keeps the phone's own momentum. Off entirely for reduced motion.
 * - Tiles reveal once as they arrive (opacity + short rise, CSS transitions, compositor only).
 * - Reels play while at least half on screen; a "Pause reels" button stops them (WCAG 2.2.2).
 * - Click/Enter opens a viewer that grows out of the tile: arrows / swipe to move,
 *   swipe down or Esc to close, focus returns to the tile.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = (n) => String(n).padStart(2, '0');

  /* ── Smooth wheel scrolling ── */
  let lenis = null;
  if (!reduceMotion && typeof window.Lenis === 'function') {
    lenis = new window.Lenis({ lerp: 0.1, wheelMultiplier: 1, touchMultiplier: 1, smoothWheel: true, syncTouch: false });
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
  const scrollToY = (y, immediate) => {
    if (lenis) lenis.scrollTo(y, { immediate: !!immediate, force: true });
    else window.scrollTo({ top: y, behavior: immediate || reduceMotion ? 'auto' : 'smooth' });
  };

  /* ── One scroll handler for header, counter, progress, back-to-top ── */
  const header = document.querySelector('.detail-header');
  const scrollBtn = document.querySelector('.scroll-top');
  const counter = document.querySelector('.img-counter');
  const barWrap = document.querySelector('.gallery-progress');
  const bar = document.querySelector('.gallery-progress-bar');
  const reelsToggle = document.querySelector('.reels-toggle');
  const gallery = document.querySelector('.gallery');
  const grid = document.querySelector('.gallery-grid');
  const items = grid ? Array.from(grid.querySelectorAll('.g-item')) : [];
  const total = items.length;

  let lastY = window.scrollY;
  let centres = [];          // page-y of each tile's centre (sorted, rows share a value)
  let gTop = 0, gHeight = 1;

  function measure() {
    if (!grid) return;
    const y = window.scrollY;
    centres = items.map((it) => { const r = it.getBoundingClientRect(); return r.top + y + r.height / 2; });
    const g = grid.getBoundingClientRect();
    gTop = g.top + y;
    gHeight = Math.max(1, g.height);
  }

  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = window.scrollY, vh = window.innerHeight;
      if (header) header.classList.toggle('is-hidden', y > 150 && y > lastY && !root.classList.contains('viewer-open'));
      if (scrollBtn) scrollBtn.classList.toggle('is-visible', y > 400);
      lastY = y;
      if (!grid) return;
      const inGallery = y + vh > gTop + 40 && y < gTop + gHeight - vh * 0.25;
      if (barWrap) barWrap.classList.toggle('is-active', inGallery);
      if (counter) counter.classList.toggle('is-active', inGallery);
      if (reelsToggle) reelsToggle.classList.toggle('is-active', inGallery);
      if (bar) bar.style.transform = 'scaleX(' + clamp((y + vh - gTop) / gHeight, 0, 1).toFixed(4) + ')';
      if (counter) {
        const line = y + vh * 0.6;
        let n = 0;
        while (n < centres.length && centres[n] <= line) n++;
        counter.textContent = pad(clamp(n, 1, total)) + ' / ' + pad(total);
      }
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { measure(); onScroll(); }, 120); });
  window.addEventListener('load', () => { measure(); onScroll(); });
  measure(); onScroll();

  if (scrollBtn) scrollBtn.addEventListener('click', () => scrollToY(0));
  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      const target = id.length > 1 && document.querySelector(id);
      if (target) { e.preventDefault(); scrollToY(target.getBoundingClientRect().top + window.scrollY - 80); }
    });
  });

  if (!grid) return;

  /* ── Reel covers load only as they near the screen, then fade in like images ── */
  const posterVids = items.map((it) => it.querySelector('video[data-poster]')).filter(Boolean);
  function loadPoster(v) {
    const src = v.getAttribute('data-poster');
    const it = v.closest('.g-item');
    const im = new Image();
    im.decoding = 'async';
    im.onload = im.onerror = () => { v.poster = src; it.classList.add('is-loaded'); };
    im.src = src;
    v.removeAttribute('data-poster');
  }
  if (posterVids.length) {
    if ('IntersectionObserver' in window) {
      const posterIO = new IntersectionObserver((entries) => {
        entries.forEach((e) => { if (e.isIntersecting) { posterIO.unobserve(e.target); loadPoster(e.target); } });
      }, { rootMargin: '900px 0px' });
      posterVids.forEach((v) => posterIO.observe(v));
    } else posterVids.forEach(loadPoster);
  }

  /* ── Fade each creative in once decoded ── */
  items.forEach((it) => {
    const img = it.querySelector('img');
    if (!img) { if (!it.querySelector('video[data-poster]')) it.classList.add('is-loaded'); return; }
    const done = () => it.classList.add('is-loaded');
    if (img.complete && img.naturalWidth) done();
    else { img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true }); }
  });

  /* ── Load images ahead of the visitor ──
     Tiles start as loading="lazy" (sizes are in the HTML, so nothing jumps).
     Once the page has opened:
     1) anything within ~2 screens below is fetched straight away;
     2) the rest download quietly in order, two at a time,
        unless the visitor has data saver on or a slow (2G/3G) connection. */
  let pending = items.map((it) => it.querySelector('img[loading="lazy"]')).filter(Boolean);
  const eager = (img) => { img.loading = 'eager'; };
  function startLookAhead() {
    if (!('IntersectionObserver' in window)) return;
    const aheadIO = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        aheadIO.unobserve(e.target);
        eager(e.target);
        pending = pending.filter((x) => x !== e.target);
      });
    }, { rootMargin: '0px 0px 200% 0px' });
    pending.forEach((img) => aheadIO.observe(img));
  }
  function preloadRest() {
    const conn = navigator.connection;
    if (conn && (conn.saveData || /(^|-)(2g|3g)$/.test(conn.effectiveType || ''))) return;
    let running = 0;
    const next = () => {
      while (running < 2 && pending.length) {
        const img = pending.shift();
        if (img.complete && img.naturalWidth) continue;
        running += 1;
        const done = () => { running -= 1; next(); };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        eager(img);
      }
    };
    next();
  }
  // both start after the page has opened, so the first screen gets the whole connection
  const afterOpen = () => { startLookAhead(); setTimeout(preloadRest, 600); };
  if (document.readyState === 'complete') afterOpen();
  else window.addEventListener('load', afterOpen, { once: true });

  /* ── Reveal once, staggered within a row ── */
  if ('IntersectionObserver' in window && !reduceMotion) {
    const revealIO = new IntersectionObserver((entries) => {
      const arriving = entries.filter((e) => e.isIntersecting).map((e) => e.target)
        .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); });
      arriving.forEach((el, i) => {
        el.style.setProperty('--d', Math.min(i, 5) * 70 + 'ms');
        el.classList.add('is-in');
        revealIO.unobserve(el);
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
    items.forEach((el) => revealIO.observe(el));
  } else {
    items.forEach((el) => el.classList.add('is-in'));
  }

  /* ── Reels: play while ≥ 50% visible ── */
  const reels = items.filter((it) => it.classList.contains('g-item--video')).map((it) => it.querySelector('video'));
  let reelsPaused = reduceMotion;
  try { if (localStorage.getItem('reelsPaused') === '1') reelsPaused = true; } catch (e) { /* private mode */ }
  const onScreen = new Set();
  const timers = new Map();

  function playReel(v) {
    if (reelsPaused || root.classList.contains('viewer-open')) return;
    clearTimeout(timers.get(v));
    const hold = v.closest('.g-item').hasAttribute('data-cover') ? 1200 : 0;   // let a designed cover be seen first
    timers.set(v, setTimeout(() => {
      if (!onScreen.has(v) || reelsPaused) return;
      if (v.hasAttribute('data-poster')) loadPoster(v);
      v.preload = 'auto';
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    }, hold));
  }
  function pauseReel(v) { clearTimeout(timers.get(v)); v.pause(); }

  if (reels.length && 'IntersectionObserver' in window) {
    const playIO = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const v = e.target;
        if (e.intersectionRatio >= 0.5) { onScreen.add(v); playReel(v); }
        else { onScreen.delete(v); pauseReel(v); }
      });
    }, { threshold: [0, 0.5] });
    reels.forEach((v) => playIO.observe(v));
  }

  function renderToggle() {
    if (!reelsToggle) return;
    reelsToggle.classList.toggle('is-paused', reelsPaused);
    reelsToggle.setAttribute('aria-pressed', String(reelsPaused));
    reelsToggle.querySelector('span').textContent = reelsPaused ? 'Play reels' : 'Pause reels';
  }
  if (reelsToggle) {
    renderToggle();
    reelsToggle.addEventListener('click', () => {
      reelsPaused = !reelsPaused;
      try { localStorage.setItem('reelsPaused', reelsPaused ? '1' : '0'); } catch (e) { /* ignore */ }
      if (reelsPaused) reels.forEach(pauseReel); else onScreen.forEach(playReel);
      renderToggle();
    });
  }

  /* ============================================
     Viewer
     ============================================ */
  const dlg = document.querySelector('.viewer');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  const stage = dlg.querySelector('.viewer-stage');
  const bg = dlg.querySelector('.viewer-bg');
  const countEl = dlg.querySelector('.viewer-count');
  const EASE_OPEN = 'cubic-bezier(0.32, 0.72, 0, 1)';
  const EASE_CLOSE = 'cubic-bezier(0.4, 0, 0.2, 1)';
  const EASE_IN = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const dur = (ms) => (reduceMotion ? Math.min(ms, 150) : ms);

  let idx = -1, media = null, opener = null, busy = false, closing = false;

  function dataFor(i) {
    const it = items[i];
    const v = it.querySelector('video');
    if (v) return { type: 'video', src: v.currentSrc || v.getAttribute('src'), poster: v.getAttribute('poster') || v.getAttribute('data-poster'),
      w: +v.getAttribute('width'), h: +v.getAttribute('height'), label: it.querySelector('.g-open').getAttribute('aria-label') };
    const img = it.querySelector('img');
    return { type: 'img', src: img.currentSrc || img.getAttribute('src'), alt: img.getAttribute('alt') || '',
      w: +img.getAttribute('width'), h: +img.getAttribute('height') };
  }
  function thumbOf(i) { return items[i].querySelector('img, video'); }

  function fitRect(d) {
    const s = stage.getBoundingClientRect();
    const k = Math.min(s.width / d.w, s.height / d.h);
    const w = d.w * k, h = d.h * k;
    return { left: s.left + (s.width - w) / 2, top: s.top + (s.height - h) / 2, width: w, height: h };
  }
  function place(el, d) {
    const r = fitRect(d);
    Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    return r;
  }
  function makeMedia(d) {
    let el;
    if (d.type === 'video') {
      el = document.createElement('video');
      el.src = d.src;
      if (d.poster) el.poster = d.poster;
      el.controls = true; el.playsInline = true; el.loop = true; el.autoplay = !reduceMotion;
      el.setAttribute('aria-label', d.label || 'Reel');
    } else {
      el = new Image();
      el.src = d.src; el.alt = d.alt; el.decoding = 'async'; el.draggable = false;
    }
    el.className = 'viewer-media';
    return el;
  }
  function ready(el) {
    if (el.tagName !== 'IMG' || !el.decode) return Promise.resolve();
    return Promise.race([el.decode().catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
  }
  function flipFrom(rectFrom, rectTo) {
    const sx = rectFrom.width / rectTo.width, sy = rectFrom.height / rectTo.height;
    return 'translate(' + (rectFrom.left - rectTo.left) + 'px,' + (rectFrom.top - rectTo.top) + 'px) scale(' + sx + ',' + sy + ')';
  }
  function updateCount() { countEl.textContent = pad(idx + 1) + ' / ' + pad(total); }
  function preloadNeighbours() {
    [1, -1].forEach((dir) => {
      const d = dataFor((idx + dir + total) % total);
      if (d.type === 'img') { const im = new Image(); im.decoding = 'async'; im.src = d.src; }
    });
  }

  function open(i, btn) {
    if (dlg.open) return;
    idx = i; opener = btn; closing = false;
    reels.forEach(pauseReel);
    root.classList.add('viewer-open');
    if (lenis) lenis.stop();
    dlg.showModal();
    const d = dataFor(i);
    media = makeMedia(d);
    const to = place(media, d);
    stage.appendChild(media);
    updateCount();
    const thumb = thumbOf(i);
    const from = thumb.getBoundingClientRect();
    thumb.style.visibility = 'hidden';
    dlg.classList.add('is-open');
    bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(360), easing: 'ease-out', fill: 'forwards' });
    if (reduceMotion) media.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur(150) });
    else media.animate([{ transform: flipFrom(from, to) }, { transform: 'none' }], { duration: 520, easing: EASE_OPEN });
    preloadNeighbours();
  }

  function go(dir, fromDrag) {
    if (busy || !dlg.open || closing) return;
    busy = true;
    const old = media;
    const startT = old.style.transform || 'none';
    const n = (idx + dir + total) % total;
    const d = dataFor(n);
    const el = makeMedia(d);
    place(el, d);
    el.style.opacity = '0';
    stage.appendChild(el);
    const dist = Math.min(140, window.innerWidth * 0.14);
    if (old.tagName === 'VIDEO') old.pause();
    old.animate([{ transform: startT, opacity: fromDrag ? old.style.opacity || 1 : 1 },
                 { transform: 'translateX(' + (-dir * dist * (reduceMotion ? 0 : 1)) + 'px)', opacity: 0 }],
                { duration: dur(220), easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
       .finished.then(() => old.remove(), () => old.remove());
    media = el; idx = n; updateCount();
    ready(el).then(() => {
      el.style.opacity = '';
      el.animate([{ transform: 'translateX(' + (dir * dist * (reduceMotion ? 0 : 1)) + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                 { duration: dur(380), easing: EASE_IN })
        .finished.then(() => { busy = false; }, () => { busy = false; });
    });
    preloadNeighbours();
  }

  function close() {
    if (!dlg.open || closing) return;
    closing = true;
    const it = items[idx];
    if (lenis) lenis.start();
    root.classList.remove('viewer-open');
    // bring the matching tile into view so the image can fly back to it
    let r = it.getBoundingClientRect();
    if (r.bottom < 60 || r.top > window.innerHeight - 60) {
      scrollToY(window.scrollY + r.top - (window.innerHeight - r.height) / 2, true);
      r = it.getBoundingClientRect();
    }
    it.classList.add('is-in');
    const thumb = thumbOf(idx);
    items.forEach((x) => { const t = x.querySelector('img, video'); if (t !== thumb) t.style.visibility = ''; });
    thumb.style.visibility = 'hidden';
    const to = thumb.getBoundingClientRect();
    const from = media.getBoundingClientRect();
    if (media.tagName === 'VIDEO') media.pause();
    dlg.classList.remove('is-open');
    bg.animate([{ opacity: parseFloat(getComputedStyle(bg).opacity) || 1 }, { opacity: 0 }], { duration: dur(300), easing: 'ease-in', fill: 'forwards' });
    const base = { left: parseFloat(media.style.left), top: parseFloat(media.style.top), width: parseFloat(media.style.width), height: parseFloat(media.style.height) };
    const anim = reduceMotion
      ? media.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur(150), fill: 'forwards' })
      : media.animate([{ transform: flipFrom(from, base) }, { transform: flipFrom(to, base) }], { duration: 380, easing: EASE_CLOSE, fill: 'forwards' });
    anim.finished.then(finish, finish);
    function finish() {
      thumb.style.visibility = '';
      bg.getAnimations().forEach((a) => a.cancel());
      bg.style.opacity = '';
      stage.replaceChildren();
      media = null;
      dlg.close();
      closing = false; busy = false;
      const btn = it.querySelector('.g-open');
      (btn || opener) && (btn || opener).focus({ preventScroll: true });
      onScreen.forEach(playReel);
    }
  }

  items.forEach((it, i) => {
    const btn = it.querySelector('.g-open');
    btn.addEventListener('click', () => open(i, btn));
  });
  dlg.querySelector('.viewer-close').addEventListener('click', close);
  dlg.querySelector('.viewer-prev').addEventListener('click', () => go(-1));
  dlg.querySelector('.viewer-next').addEventListener('click', () => go(1));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  });
  bg.addEventListener('click', close);
  stage.addEventListener('click', (e) => { if (e.target === stage) close(); });
  window.addEventListener('resize', () => {
    if (dlg.open && media && !closing) {
      const d = dataFor(idx);
      place(media, d);
    }
  });

  /* Swipe: sideways to move, down to close. Follows the finger, springs back if short. */
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (!media || busy || closing || e.button > 0) return;
    if (media.tagName === 'VIDEO' && e.target === media) return;   // leave video controls alone
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, dy: 0, axis: null };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || !media) return;
    drag.dx = e.clientX - drag.x; drag.dy = e.clientY - drag.y;
    if (!drag.axis && Math.hypot(drag.dx, drag.dy) > 8) drag.axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? 'x' : 'y';
    if (drag.axis === 'x') {
      media.style.transform = 'translateX(' + drag.dx + 'px)';
      media.style.opacity = String(1 - Math.min(0.5, Math.abs(drag.dx) / 900));
    } else if (drag.axis === 'y' && drag.dy > 0) {
      const k = 1 - Math.min(0.25, drag.dy / 1600);
      media.style.transform = 'translate(' + drag.dx * 0.4 + 'px,' + drag.dy + 'px) scale(' + k + ')';
      bg.getAnimations().forEach((a) => a.cancel());
      bg.style.opacity = String(1 - Math.min(0.85, drag.dy / 500));
    }
  });
  function endDrag() {
    if (!drag || !media) { drag = null; return; }
    const { dx, dy, axis, t } = drag;
    const v = Math.abs(axis === 'x' ? dx : dy) / Math.max(1, performance.now() - t);
    drag = null;
    if (axis === 'x' && (Math.abs(dx) > 70 || v > 0.5)) { go(dx < 0 ? 1 : -1, true); return; }
    if (axis === 'y' && (dy > 110 || (dy > 30 && v > 0.6))) { close(); return; }
    const cur = media.style.transform || 'none';
    media.style.transform = ''; media.style.opacity = '';
    media.animate([{ transform: cur }, { transform: 'none' }], { duration: dur(320), easing: EASE_IN });
    bg.style.opacity = '';
    bg.animate([{ opacity: parseFloat(getComputedStyle(bg).opacity) || 1 }, { opacity: 1 }], { duration: dur(200), fill: 'forwards' });
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
})();
