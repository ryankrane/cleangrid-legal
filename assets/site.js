// The home page, and the small time tool in some guides. Everything here is an extra: the pages read the same without it.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const base = new URL('.', document.currentScript.src).href;
  document.documentElement.classList.add('js');
  const pressed = el => el.getAttribute('aria-pressed') === 'true';
  const press = (el, on) => el.setAttribute('aria-pressed', on);

  /* ---- The wall ---- */
  if ($('.wall')) {
  const wall = $('.wall'), h1 = $('h1', wall), title = h1.innerHTML;
  const [status, hint] = [$('.bar b'), $('.bar span')], quiet = $('.bar .quiet'), go = $('.bar .go'), say = $('.wall .sr'), end = $('.end');
  const tiles = $$('.tile', wall);
  const shown = () => tiles.filter(t => t.offsetParent);
  const here = () => shown().filter(t => !t.classList.contains('gone'));
  const drags = matchMedia('(hover: hover)').matches;
  let busy = false;

  function paint() {
    const left = here(), picked = left.filter(pressed), all = shown().length;
    const clear = !left.length;
    if (busy) return;
    if (clear && !wall.classList.contains('clear')) {
      // The empty cells blink in a wave, starting in the middle
      const box = wall.getBoundingClientRect(), low = shown().filter(t => t.getBoundingClientRect().top > h1.getBoundingClientRect().bottom);
      const away = h1.getBoundingClientRect().bottom < 40, one = low[0].getBoundingClientRect();
      const mid = away ? one.top + one.height * 1.5 + 2 : box.y + box.height / 2;
      shown().forEach(t => { const b = t.getBoundingClientRect(); t.style.setProperty('--d', (Math.hypot(b.x + b.width / 2 - innerWidth / 2, b.y + b.height / 2 - mid) / Math.hypot(innerWidth / 2, box.height / 2) * .45).toFixed(2) + 's'); });
      h1.innerHTML = 'Nothing to<br>see here.';
      // Scrolled past the headline, as on most phones? Then the ending plays where the visitor is.
      // The words take the middle row, with a row of squares above and below.
      // On wide screens only one row sits below, so the headline comes back into view instead.
      if (away && innerWidth >= 1024) h1.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
      else if (away) {
        end.hidden = false;
        end.style.top = mid - box.top - end.offsetHeight / 2 + 'px';
      }
    } else if (!clear) { h1.innerHTML = title; end.hidden = true; }
    $('.next .undo', wall).hidden = !clear;
    wall.classList.toggle('clear', clear);
    dock();
    status.textContent = clear ? 'All clear' : picked.length ? `${picked.length} selected` : `${left.length} reposts`;
    hint.textContent = clear ? 'Feels better already' : left.length < all && !picked.length ? `${all - left.length} removed` : drags ? 'Drag across to pick more' : 'Tap to pick more';
    quiet.hidden = clear;
    quiet.disabled = false;
    quiet.textContent = picked.length === left.length ? 'Deselect' : 'Select all';
    const back = !picked.length && left.length < all;
    go.classList.toggle('back', back);
    go.innerHTML = back ? 'Put back' : picked.length ? `Remove<i> (${picked.length})</i>` : 'Remove';
    go.disabled = !back && !picked.length;
  }

  function fall(tile, i) {
    const art = $('.art', tile);
    press(tile, false);
    tile.setAttribute('aria-disabled', true);
    tile.classList.add('gone');
    if (calm.matches) return;
    tile.classList.add('falling');
    const drop = wall.getBoundingClientRect().bottom - tile.getBoundingClientRect().top + 80;
    const turn = (i % 2 ? 1 : -1) * (14 + Math.random() * 34), side = (Math.random() - .5) * 90;
    art.animate([
      { transform: 'scale(.93)', easing: 'cubic-bezier(.3,0,.6,1)' },
      { transform: `scale(1.02) rotate(${turn * -.12}deg)`, offset: .16, easing: 'cubic-bezier(.55,.05,.9,.6)' },
      { transform: `translate(${side}px,${drop}px) rotate(${turn}deg)` },
    ], { duration: 620 + drop * .55 }).finished.then(() => tile.classList.remove('falling'), () => {});
  }

  async function remove() {
    const list = here().filter(pressed);
    busy = true;
    quiet.disabled = go.disabled = true;
    const pace = Math.max(85, 260 - list.length * 9);
    for (const [i, tile] of list.entries()) {
      status.textContent = `${i + 1} of ${list.length}`;
      hint.textContent = 'One at a time';
      fall(tile, i);
      if (i < list.length - 1) await wait(calm.matches ? 0 : pace);
    }
    await wait(calm.matches ? 0 : 500);
    busy = false;
    paint();
    say.textContent = here().length ? `${list.length} removed, ${here().length} left.` : 'All clear. Nothing to see here.';
    (end.hidden ? go : $('.button', end)).focus({ preventScroll: true });
  }

  async function putBack() {
    const list = shown().filter(t => t.classList.contains('gone'));
    list.forEach((tile, i) => {
      tile.classList.remove('gone', 'falling');
      tile.removeAttribute('aria-disabled');
      if (!calm.matches) $('.art', tile).animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 380, delay: i * 28, easing: 'cubic-bezier(.3,1.4,.6,1)', fill: 'backwards' });
    });
    paint();
    say.textContent = 'Everything is back.';
  }

  const set = (tile, on) => { if (!busy && tile && !tile.classList.contains('gone') && pressed(tile) !== on) { press(tile, on); paint(); } };
  let drag = null, skipClick = false;
  const cells = $('.cells');
  cells.addEventListener('pointerdown', e => {
    const tile = e.target.closest('.tile');
    if (!tile || e.button) return;
    skipClick = false;
    drag = { tile, on: !pressed(tile), x: e.clientX, live: e.pointerType === 'mouse' };
    if (drag.live) { e.preventDefault(); tile.focus({ preventScroll: true }); set(tile, drag.on); skipClick = true; }
  });
  addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.live) { if (Math.abs(e.clientX - drag.x) < 10) return; drag.live = skipClick = true; set(drag.tile, drag.on); }
    set(document.elementFromPoint(e.clientX, e.clientY)?.closest('.tile'), drag.on);
  });
  ['pointerup', 'pointercancel'].forEach(n => addEventListener(n, () => { drag = null; }));
  cells.addEventListener('click', e => {
    const tile = e.target.closest('.tile');
    if (tile && !(skipClick && e.detail)) set(tile, !pressed(tile));
    skipClick = false;
  });
  // One Tab stop for the whole wall, then the arrow keys
  tiles.forEach((t, i) => { t.tabIndex = i ? -1 : 0; });
  cells.addEventListener('keydown', e => {
    const list = shown(), at = list.indexOf(document.activeElement);
    const cols = getComputedStyle(cells).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (at < 0 || !step) return;
    e.preventDefault();
    const next = list[Math.max(0, Math.min(list.length - 1, at + step))];
    list[at].tabIndex = -1; next.tabIndex = 0; next.focus();
  });
  $$('.undo', wall).forEach(b => { b.onclick = () => { const inEnd = !end.hidden; putBack(); if (!inEnd) $('.next a', wall).focus({ preventScroll: true }); else go.focus({ preventScroll: true }); }; });
  quiet.onclick = () => { const l = here(), on = !l.every(pressed); l.forEach(t => press(t, on)); paint(); };
  go.onclick = () => go.classList.contains('back') ? putBack() : remove();
  // The bar waits until it wouldn't cover the words
  const last = $('.next', wall);
  const bar = $('.bar');
  const dock = () => {
    // Measured against the bar itself: Safari's innerHeight can include the area behind its toolbar
    const tight = last.getBoundingClientRect().bottom - wall.getBoundingClientRect().top > bar.offsetTop - 8, wide = innerWidth >= 1024;
    bar.classList.toggle('side', tight && wide);
    bar.classList.toggle('away', !busy && (!end.hidden || (tight && !wide)));
  };
  addEventListener('scroll', dock, { passive: true });
  addEventListener('resize', () => {
    // More columns can bring more tiles. On a cleared wall they are gone too.
    if (wall.classList.contains('clear')) here().forEach(t => { press(t, false); t.classList.add('gone'); t.setAttribute('aria-disabled', true); });
    dock(); busy || paint();
  });
  paint(); dock();

  }

  /* ---- How long by hand ---- */
  if ($('#count')) {
  const range = $('#count'), pace = $('#seconds'), canvas = $('.byhand canvas'), pen = canvas.getContext('2d');
  const spanish = document.documentElement.lang === 'es', word = $('.slide').dataset.items;
  const number = n => n.toLocaleString(spanish ? 'es-MX' : 'en-US');
  const amount = () => { const v = 10 * 300 ** (range.value / 100); return v < 100 ? Math.round(v / 5) * 5 : v < 1000 ? Math.round(v / 25) * 25 : Math.round(v / 100) * 100; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function time(n) {
    const sec = n * +pace.value, m = Math.round(sec / 60), h = Math.floor(m / 60);
    if (sec < 60) return plural(sec, spanish ? 'segundo' : 'second');
    return [h && plural(h, spanish ? 'hora' : 'hour'), m % 60 && plural(m % 60, spanish ? 'minuto' : 'minute')]
      .filter(Boolean).join(spanish ? ' y ' : ' ');
  }
  function draw() {
    const n = amount(), ratio = Math.min(2, devicePixelRatio), w = canvas.clientWidth, h = canvas.clientHeight;
    range.style.setProperty('--p', range.value + '%');
    pace.style.setProperty('--p', (pace.value - pace.min) / (pace.max - pace.min) * 100 + '%');
    range.setAttribute('aria-valuetext', `${number(n)} ${word}, ${time(n)}`);
    pace.setAttribute('aria-valuetext', `${pace.value} ${spanish ? 'segundos' : 'seconds'}, ${time(n)}`);
    $$('[data-seconds], .slide output').forEach(e => { e.textContent = pace.value; });
    $$('[data-n]').forEach(e => { e.textContent = number(n); });
    $$('[data-t]').forEach(e => { e.textContent = time(n); });
    if (canvas.width !== w * ratio) { canvas.width = w * ratio; canvas.height = h * ratio; }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, w, h);
    // As many rows as give the largest 4:5 tiles
    let tw = 0, cols = 1;
    for (let rows = 1; rows <= n; rows++) {
      const c = Math.ceil(n / rows), size = Math.min(w / c, h / rows * .8);
      if (size < tw) break;
      tw = size; cols = c;
    }
    const th = tw * 1.25;
    if (n > 60) tw = w / cols;
    const gap = Math.min(2, tw * .1), W = Math.max(1, Math.round((tw - gap) * ratio)), H = Math.max(1, Math.round((th - gap) * ratio));
    if (seconds) {
      const left = Math.max(0, n - done);
      told.textContent = left ? `${seconds} seconds in the demo. Allow extra time for scrolling. ${number(left)} to go.`
        : `${seconds} seconds. You did them all by hand. Impressive, and a little worrying.`;
    }
    if (!sprite.naturalWidth) return;
    if (small.size !== `${W} ${H}`) {
      small = Array.from({ length: 24 }, (_, i) => {
        const c = document.createElement('canvas'), x = c.getContext('2d');
        c.width = W; c.height = H; x.imageSmoothingQuality = 'high';
        x.drawImage(sprite, i % 6 * 320, (i / 6 | 0) * 400, 320, 400, 0, 0, W, H);
        return c;
      });
      small.size = `${W} ${H}`;
    }
    let seed = 7, before = 0;
    pen.strokeStyle = '#0095f6';
    for (let i = 0; i < n; i++) {
      seed = seed * 16807 % 2147483647;
      before = n <= 24 ? i * 7 % 24 : (before + 1 + seed % 22) % 24;
      const x = i % cols * tw, y = (i / cols | 0) * th;
      if (i < done) pen.strokeRect(x + .5, y + .5, tw - gap - 1, th - gap - 1);
      else pen.drawImage(small[before], x, y, tw - gap, th - gap);
    }
  }
  const sprite = new Image();
  let small = [], done = 0, seconds;
  sprite.onload = draw;
  sprite.onerror = () => { sprite.onerror = null; sprite.src = base + 'wall.webp'; };
  new IntersectionObserver((e, io) => { if (e[0].isIntersecting) { io.disconnect(); sprite.src = base + 'wall.avif'; } }, { rootMargin: '600px' }).observe(canvas);

  // Do one by hand, against the clock
  const hand = $('.hand'), told = $('.h-say');
  if (hand) {
  const open = $('.h-open'), share = $('.h-share'), sheet = $('.h-sheet');
  const clock = $('.h-clock');
  let since = 0, ticking = 0;
  const elapsed = () => ((performance.now() - since) / 1000).toFixed(1);
  open.onclick = async () => {
    since = performance.now(); open.hidden = true; clock.hidden = false;
    hand.classList.add('open', 'load');
    const tick = () => { clock.textContent = elapsed() + ' s'; };
    tick(); ticking = setInterval(tick, 100);
    await wait(1100); // a video takes a moment to load
    hand.classList.remove('load'); share.hidden = false; share.focus({ preventScroll: true });
  };
  share.onclick = () => { share.hidden = true; sheet.hidden = false; $('button', sheet).focus({ preventScroll: true }); };
  $('button', sheet).onclick = () => {
    const took = elapsed();
    clearInterval(ticking); clock.hidden = true;
    done++;
    const art = $('.art', hand);
    if (!calm.matches) art.animate([{ transform: 'translateY(100%) rotate(12deg)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1)' });
    art.style.setProperty('--i', (9 + done * 5) % 24);
    hand.classList.remove('open'); sheet.hidden = true; open.hidden = false; $('span', open).textContent = 'Open the next'; open.focus({ preventScroll: true });
    seconds = +took; draw();
  };
  }
  range.addEventListener('input', draw);
  pace.addEventListener('input', draw);
  draw();
  let width = 0; // only a new width needs a new drawing, and an unstyled canvas can't grow by itself
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w !== width && getComputedStyle(canvas).display !== 'inline') { width = w; draw(); } }).observe(canvas);

  }

  /* ---- The app, working ---- */
  if ($('.phone')) {
  const phone = $('.phone'), grid = $('.p-grid', phone), pbar = $('.p-bar', phone), run = $('.p-run', phone), hist = $('.p-hist', phone);
  const tabs = $$('.p-tabs button', phone), words = [['repost', 'reposts'], ['like', 'likes'], ['favorite', 'favorites']];
  const captions = JSON.parse(phone.dataset.captions);
  const CHECK = $('.check', grid).outerHTML;
  const fresh = () => [0, 1, 2].map(t => Array.from({ length: 12 }, (_, i) => (i * (t ? 5 : 1) + t * 7) % 24));
  let lists, picked, gone, tab, turn = 0, paused;
  const behind = ['.p-top', '.p-id', '.p-tabs', '.p-line', '.p-grid', '.p-bar'].map(q => $(q, phone)), news = $('.sr', phone);
  let touched = false; // once the visitor uses the phone, scrolling leaves it alone
  const focus = el => { if (touched && el) el.focus({ preventScroll: true }); };
  const home = () => focus($('.p-grid button', phone) || tabs[tab]);

  const kind = n => words[tab][n === 1 ? 0 : 1];
  const art = i => `<span class="art" style="--i:${i}"></span>`;
  function refresh(rebuild) {
    const list = lists[tab];
    if (rebuild) grid.innerHTML = list.map(i => `<button type="button" data-i="${i}" aria-pressed="${picked.has(i)}" aria-label="${captions[i]}">${art(i)}${CHECK}</button>`).join('')
      || `<p class="p-empty"><b>No ${kind(2)} left</b>${tab ? '' : 'Your Reposts tab is empty.'}</p>`;
    else $$('button', grid).forEach(b => press(b, picked.has(+b.dataset.i)));
    $('.p-found', phone).textContent = `${list.length} ${kind(list.length)} found`;
    $('.p-line button', phone).textContent = picked.size && picked.size === list.length ? 'Deselect' : 'Select All';
    $('.p-left', phone).textContent = list.length; $('.p-left+span', phone).textContent = kind(list.length);
    $('.p-gone', phone).textContent = gone.length;
    $('.p-who', phone).textContent = list.length;
    $('.p-line button', phone).hidden = !list.length;
    const over = run.classList.contains('up') || hist.classList.contains('up');
    behind.forEach(el => { el.inert = over; });
    pbar.classList.toggle('up', picked.size > 0 && !run.classList.contains('up') && !hist.classList.contains('up'));
    $('b', pbar).textContent = `${picked.size} selected`;
    $('button', pbar).textContent = `Remove (${picked.size})`;
    tabs.forEach((b, i) => press(b, i === tab));
  }
  function reset() { turn++; lists = fresh(); picked = new Set(); gone = []; tab = 0; run.classList.remove('up'); hist.classList.remove('up'); refresh(true); }

  // One tile shrinks away, then the rest slide together
  async function leave(i) {
    const me = turn, gonner = $(`[data-i="${i}"]`, grid);
    if (gonner && !calm.matches) { gonner.classList.add('out'); await wait(200); if (me !== turn) return; }
    const was = new Map($$('button', grid).map(b => [b.dataset.i, b.getBoundingClientRect()]));
    refresh(true);
    if (!calm.matches) $$('button', grid).forEach(b => {
      const a = was.get(b.dataset.i), z = b.getBoundingClientRect();
      if (a && (a.x !== z.x || a.y !== z.y)) b.animate([{ transform: `translate(${a.x - z.x}px,${a.y - z.y}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.3,1,.4,1)' });
    });
  }
  async function clean() {
    const me = ++turn, jobs = [...picked], total = jobs.length, strip = $('.p-strip', run), note = $('.p-note', run), [stop, main] = $$('.p-two button', run);
    let done = 0; paused = false;
    const show = () => { $('.p-num span', run).textContent = done; $('.p-num em', run).textContent = ` / ${total} removed`; $('.p-prog', run).style.setProperty('--v', done / total); };
    $('b', run).textContent = `Removing ${kind(2)}`;
    strip.innerHTML = ''; stop.disabled = main.disabled = stop.hidden = false; stop.textContent = 'Stop'; main.textContent = 'Pause';
    run.classList.add('up'); show(); refresh(); focus(main);
    news.textContent = `Removing ${total} ${kind(total)}.`;
    let halted = false;
    const finish = () => { if (me === turn) { turn++; run.classList.remove('up'); picked.clear(); refresh(true); home(); } };
    stop.onclick = () => { halted = true; paused = false; };
    main.onclick = () => { paused = !paused; main.textContent = paused ? 'Resume' : 'Pause'; note.textContent = paused ? 'Paused' : 'Pausing between items. Sped up for this demo.'; };
    note.textContent = 'Pausing between items. Sped up for this demo.';
    for (const i of jobs) {
      await wait(calm.matches ? 250 : 520 + Math.random() * 420);
      while (paused && me === turn) await wait(80);
      if (me !== turn) return;
      if (halted) break;
      done++; picked.delete(i); lists[tab] = lists[tab].filter(x => x !== i); gone.unshift([i, tab]);
      strip.insertAdjacentHTML('afterbegin', art(i)); show(); leave(i);
    }
    stop.disabled = main.disabled = true;
    if (!halted) {
      $('b', run).textContent = 'Checking'; note.textContent = 'Looking at your profile again';
      await wait(1100);
      if (me !== turn) return;
    }
    $('b', run).textContent = halted ? 'Stopped' : 'Done';
    note.textContent = halted ? `${done} removed. ${total - done} left as they were.` : `Checked. ${done === 1 ? 'It’s gone.' : `All ${done} are gone.`}`;
    news.textContent = note.textContent;
    stop.disabled = main.disabled = false; focus(main);
    stop.textContent = 'History'; main.textContent = 'Done';
    stop.onclick = () => { finish(); back = null; history(); focus($('.p-two button', hist)); }; main.onclick = finish;
  }
  let back = null; // the reposts chosen to be put back, or null while just looking
  function history() {
    turn++; run.classList.remove('up'); hist.classList.add('up'); refresh();
    const rows = back ? gone.filter(g => !g[1]) : gone, [close, main] = $$('.p-two button', hist);
    $('b', hist).textContent = back ? 'Put back reposts' : 'Removal history';
    $('ul', hist).innerHTML = rows.map(([i, t]) => `<li>${art(i)}<span>${captions[i]}<br><small>Removed ${words[t][0]}</small></span>${back ? `${CHECK}<button type="button" data-i="${i}" aria-pressed="${back.has(i)}" aria-label="${captions[i]}"></button>` : ''}</li>`).join('')
      || '<li><span></span><span>Nothing removed yet</span></li>';
    close.textContent = back ? 'Cancel' : 'Close';
    main.hidden = !gone.some(g => !g[1]);
    main.textContent = back ? `Put back (${back.size})` : 'Put back reposts';
    main.disabled = back && !back.size;
  }
  grid.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = +b.dataset.i; picked.has(i) ? picked.delete(i) : picked.add(i); refresh();
  });
  $('.p-line button', phone).onclick = () => { const l = lists[tab]; picked = picked.size === l.length ? new Set() : new Set(l); refresh(); };
  $('button', pbar).onclick = clean;
  $('.p-open', phone).onclick = () => { back = null; history(); focus($('.p-two button', hist)); };
  tabs.forEach((b, i) => { b.onclick = () => { tab = i; picked = new Set(); refresh(true); grid.scrollTop = 0; }; });
  const choose = () => { back = new Set(gone.filter(g => !g[1]).map(g => g[0])); history(); };
  hist.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i) {
      const i = +b.dataset.i; back.has(i) ? back.delete(i) : back.add(i); history();
      return focus($(`[data-i="${i}"]`, hist));
    }
    if (!b.classList.contains('main')) {
      if (back) { back = null; history(); return focus($('.p-two .main', hist)); }
      hist.classList.remove('up'); refresh(true); return home();
    }
    if (!back) { choose(); return focus(b); }
    const n = back.size;
    lists[0] = [...back, ...lists[0]]; gone = gone.filter(g => g[1] || !back.has(g[0]));
    back = null; tab = 0; hist.classList.remove('up'); refresh(true); home(); grid.scrollTop = 0;
    news.textContent = `${n} put back.`;
  });
  reset();

  const acts = [
    () => reset(),
    async () => { reset(); const me = turn; for (const i of [1, 2, 0, 5, 7]) { await wait(calm.matches ? 0 : 230); if (me !== turn) return; picked.add(i); refresh(); } },
    () => { reset(); [1, 2, 0, 5, 7].forEach(i => picked.add(i)); refresh(); clean(); },
    async () => { reset(); [1, 2, 0, 5, 7].forEach(i => { lists[0] = lists[0].filter(x => x !== i); gone.unshift([i, 0]); }); refresh(true); back = null; history(); const me = turn; await wait(1300); if (me === turn && !touched) choose(); },
  ];
  const steps = $$('.step'), demo = $('.demo');
  let on = 0;
  steps[0].classList.add('on');
  const go2 = i => {
    if (i === on) return;
    steps.forEach((s, k) => s.classList.toggle('on', k === i)); on = i; demo.dataset.step = i;
    if (!touched) acts[i]();
  };
  const watch = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && go2(Math.max(0, steps.indexOf(e.target)))),
    { rootMargin: matchMedia('(min-width:46rem)').matches ? '-50% 0px -49%' : '-72% 0px -27%' });
  steps.forEach(s => watch.observe(s));
  // Coming back to the top of the section always starts over
  new IntersectionObserver(([e]) => e.isIntersecting && go2(0), { rootMargin: '0px 0px -45%' }).observe($('h2', demo));
  const again = $$('.again');
  phone.addEventListener('click', e => { if (e.isTrusted && !touched) { touched = true; again.forEach(b => { b.hidden = false; }); } }, true);
  again.forEach((b, i) => { b.onclick = () => { touched = false; again.forEach(x => { x.hidden = true; }); steps[i].tabIndex = -1; steps[i].focus({ preventScroll: true }); go2(i); acts[i](); }; });

  }

  /* ---- The wordmark cringes when you come close ---- */
  const mark = $('.wordmark'), letters = $$('span', mark);
  let at = null, frame = 0, now = letters.map(() => 100);
  function squeeze() {
    const w = innerWidth, home = letters.map((_, i) => (i + .5) / letters.length * w);
    const near = home.map(x => at === null ? 0 : Math.exp(-(((x - at) / (w * .15)) ** 2)));
    const sum = near.reduce((a, b) => a + b, 0) / letters.length;
    let moving = false;
    now = now.map((v, i) => {
      const goal = 100 - near[i] * 50 + (at === null ? 0 : sum * 42), next = v + (goal - v) * .2;
      if (Math.abs(goal - next) > .1) moving = true;
      letters[i].style.setProperty('--w', next.toFixed(1) + '%');
      return next;
    });
    frame = moving ? requestAnimationFrame(squeeze) : 0;
  }
  const poke = x => { at = x; frame ||= requestAnimationFrame(squeeze); };
  if (!calm.matches) {
    mark.addEventListener('pointermove', e => poke(e.clientX));
    ['pointerleave', 'pointerup', 'pointercancel'].forEach(n => mark.addEventListener(n, () => poke(null)));
    // Once, when it first comes into view
    new IntersectionObserver(async ([e], io) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      for (let k = -1; k <= 11; k++) { poke(k / 10 * innerWidth); await wait(60); }
      poke(null);
    }, { threshold: .6 }).observe(mark);
  }
})();
