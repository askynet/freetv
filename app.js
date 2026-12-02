/* freeTV — browser / Android TV player for the iptv-org public stream list. */
(() => {
  'use strict';

  const API = 'https://iptv-org.github.io/api/';
  const PAGE = 60;                 // cards rendered per batch
  const START_TIMEOUT = 15000;     // ms before a silent stream is treated as dead
  const OSD_HIDE = 4500;
  const QUICK = ['news', 'sports', 'movies', 'music', 'kids', 'documentary'];
  const CAT_ICON = {
    animation: '🎨', auto: '🚗', business: '💼', classic: '🎞️', comedy: '😂', cooking: '🍳', culture: '🎭',
    documentary: '🌍', education: '🎓', entertainment: '🎉', family: '👨‍👩‍👧', general: '📺', kids: '🧸',
    legislative: '🏛️', lifestyle: '✨', movies: '🎬', music: '🎵', news: '📰', outdoor: '🏕️', relax: '🌿',
    religious: '🙏', science: '🔬', series: '🍿', shop: '🛍️', sports: '⚽', travel: '✈️', weather: '⛅',
    public: '🏛️', interactive: '🕹️', animals: '🐾',
  };
  const catIcon = id => CAT_ICON[id] || '📺';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- persistent prefs (best effort; falls back to the old OpenTV keys) ----------
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('freetv.' + k) ?? localStorage.getItem('opentv.' + k); return v ? JSON.parse(v) : d; }
      catch { return d; }
    },
    set(k, v) { try { localStorage.setItem('freetv.' + k, JSON.stringify(v)); } catch {} },
  };
  const favs = new Set(store.get('favs', []));
  let recent = store.get('recent', []);

  // ---------- state ----------
  const state = { view: 'all', category: null, country: null, query: '' };
  let items = [], byId = new Map(), categories = new Map(), countries = new Map(), catCounts = new Map();
  let filtered = [], rendered = 0, goodPicks = [];

  // ---------- data ----------
  async function getJSON(name) {
    const r = await fetch(API + name + '.json');
    if (!r.ok) throw new Error(name + ': HTTP ' + r.status);
    return r.json();
  }

  async function load() {
    const [streams, channels, logos, cats, ctry] = await Promise.all(
      ['streams', 'channels', 'logos', 'categories', 'countries'].map(getJSON));

    cats.forEach(c => categories.set(c.id, c.name));
    ctry.forEach(c => countries.set(c.code, c));

    const chMap = new Map(channels.map(c => [c.id, c]));
    const logoMap = new Map();
    for (const l of logos) {
      const prev = logoMap.get(l.channel);
      const score = (l.feed ? 0 : 2) + (l.in_use ? 1 : 0);   // prefer the main, in-use logo
      if (!prev || score > prev.score) logoMap.set(l.channel, { url: l.url, score });
    }

    const secure = location.protocol === 'https:';
    const grouped = new Map();
    for (const s of streams) {
      const ch = s.channel ? chMap.get(s.channel) : null;
      if (ch && (ch.is_nsfw || (ch.categories || []).includes('xxx'))) continue;
      const id = ch ? ch.id : 'u:' + s.title;
      let it = grouped.get(id);
      if (!it) {
        it = {
          id,
          name: ch ? ch.name : s.title,
          country: ch ? ch.country : null,
          cats: ch ? ch.categories || [] : [],
          logo: ch ? (logoMap.get(ch.id) || {}).url : null,
          streams: [],
        };
        it.search = (it.name + ' ' + (ch ? (ch.alt_names || []).join(' ') : '')).toLowerCase();
        grouped.set(id, it);
      }
      it.streams.push({
        url: s.url, quality: s.quality, labels: s.labels || [],
        needsHeaders: !!(s.referrer || s.user_agent),
        mixed: secure && s.url.startsWith('http:'),
      });
    }

    for (const it of grouped.values()) {
      it.maxQ = Math.max(0, ...it.streams.map(x => qn(x.quality)));
      sortStreams(it);
    }
    items = Array.from(grouped.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    byId = new Map(items.map(i => [i.id, i]));
    for (const it of items) for (const c of it.cats) catCounts.set(c, (catCounts.get(c) || 0) + 1);
    goodPicks = items.filter(i => i.logo && i.cats.length && !i.streams[0].mixed && !i.streams[0].needsHeaders &&
      !i.streams[0].labels.some(l => /geo|not 24/i.test(l)));
  }

  // ---------- genre / country dropdowns ----------
  let ddKind = null, ddReturn = null;

  // counts respect the other dropdown, e.g. genres available in the chosen country
  function ddOptions(kind) {
    if (kind === 'category') {
      const counts = new Map();
      for (const it of items) if (!state.country || it.country === state.country) for (const c of it.cats) counts.set(c, (counts.get(c) || 0) + 1);
      return [...counts].filter(([id]) => categories.has(id))
        .sort((a, b) => categories.get(a[0]).localeCompare(categories.get(b[0])))
        .map(([id, n]) => ({ id, icon: catIcon(id), label: categories.get(id), n }));
    }
    const counts = new Map();
    for (const it of items) if (it.country && (!state.category || it.cats.includes(state.category))) counts.set(it.country, (counts.get(it.country) || 0) + 1);
    return [...counts].filter(([c]) => countries.has(c))
      .sort((a, b) => countries.get(a[0]).name.localeCompare(countries.get(b[0]).name))
      .map(([id, n]) => ({ id, icon: countries.get(id).flag || '🏳️', label: countries.get(id).name, n }));
  }

  function openDropdown(btn) {
    const kind = btn.dataset.kind;
    if (ddKind === kind) return closeDropdown();
    closeDropdown(false);
    ddKind = kind;
    ddReturn = btn;
    btn.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    const panel = $('#ddPanel');
    const f = $('#ddFilter');
    f.value = '';
    f.placeholder = kind === 'country' ? 'Type a country…' : 'Type a genre…';
    renderDropdown();
    panel.hidden = false;
    // place the panel under its button, kept inside the window
    const main = $('#main').getBoundingClientRect(), r = btn.getBoundingClientRect();
    panel.style.top = (r.bottom - main.top + 8) + 'px';
    panel.style.left = Math.max(16, Math.min(r.left - main.left, main.width - panel.offsetWidth - 16)) + 'px';
    ($('.dd-item.active', panel) || $('.dd-item', panel)).focus();
  }

  function renderDropdown() {
    const list = $('#ddList');
    const q = $('#ddFilter').value.trim().toLowerCase();
    const kind = ddKind, cur = state[kind];
    list.textContent = '';
    const add = (o, cls) => {
      const b = el('button', 'dd-item' + (cls ? ' ' + cls : '') + (o.id === cur ? ' active' : ''));
      b.setAttribute('role', 'option');
      b.append(el('span', 'ico', o.icon), el('span', 'lbl', o.label));
      if (o.n != null) b.append(el('span', 'n', o.n.toLocaleString()));
      b.onclick = () => { closeDropdown(); setFilter(kind, o.id); };
      list.append(b);
    };
    if (!q) add({ id: null, icon: kind === 'country' ? '🌍' : '🎭', label: kind === 'country' ? 'All countries' : 'All genres' }, 'all');
    const opts = ddOptions(kind).filter(o => !q || o.label.toLowerCase().includes(q));
    opts.forEach(o => add(o));
    if (!opts.length) list.append(el('div', 'dd-empty', 'Nothing matches'));
  }

  function closeDropdown(refocus = true) {
    if (!ddKind) return;
    $('#ddPanel').hidden = true;
    $$('.dd-btn').forEach(b => { b.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); });
    ddKind = null;
    if (refocus && ddReturn) ddReturn.focus();
  }

  function updateDropdownLabels() {
    const g = $('#ddGenre'), c = $('#ddCountry');
    const cat = state.category, ctry = state.country && countries.get(state.country);
    $('.dd-ico', g).textContent = cat ? catIcon(cat) : '🎭';
    $('.dd-lbl', g).textContent = cat ? categories.get(cat) : 'All genres';
    g.classList.toggle('set', !!cat);
    $('.dd-ico', c).textContent = ctry ? (ctry.flag || '🏳️') : '🌍';
    $('.dd-lbl', c).textContent = ctry ? ctry.name : 'All countries';
    c.classList.toggle('set', !!ctry);
  }

  function setFilter(key, val) {
    state[key] = val;
    if (val && state.view !== 'all') setView('all', false);
    applyFilters();
  }
  function setView(view, apply = true) {
    state.view = view;
    $$('.nav-item').forEach(x => x.classList.toggle('active', x.dataset.view === view));
    if (apply) applyFilters();
  }



  // ---------- hero ----------
  function renderHero() {
    const nCountries = new Set(items.map(i => i.country).filter(Boolean)).size;
    const stats = $('#heroStats');
    stats.textContent = '';
    stats.append(el('b', '', items.length.toLocaleString()), ' live channels from ', el('b', '', nCountries + ' countries'),
      ' — no sign-up, no subscription, just press play.');
    $('#search').placeholder = `Search ${items.length.toLocaleString()} channels…`;

    const q = $('#quickPicks');
    q.textContent = '';
    for (const id of QUICK) {
      if (!categories.has(id)) continue;
      const t = el('button', 'quick-tile');
      t.append(el('span', 'qi', catIcon(id)), el('span', 'qn', categories.get(id)), el('span', 'qc', `${(catCounts.get(id) || 0).toLocaleString()} channels`));
      t.onclick = () => { setFilter('category', id); $('.card')?.focus(); };
      q.append(t);
    }
    updateResume();
  }
  // "Your favorites" and "Recently watched" rows on the start screen
  function renderHomeRows() {
    const box = $('#homeRows');
    box.textContent = '';
    if ($('#hero').hidden) return;
    const rows = [
      ['⭐ Your favorites', 'fav', [...favs].reverse().map(id => byId.get(id)).filter(Boolean)],
      ['🕘 Recently watched', 'recent', recent.map(id => byId.get(id)).filter(Boolean)],
    ];
    for (const [title, view, list] of rows) {
      if (!list.length) continue;
      const row = el('section', 'home-row');
      const head = el('div', 'row-head');
      head.append(el('h2', 'grid-title', title));
      if (list.length > 6) {
        const all = el('button', 'see-all', `See all ${list.length} ›`);
        all.onclick = () => { setView(view); $('.card')?.focus(); };
        head.append(all);
      }
      const track = el('div', 'row-track');
      list.slice(0, 20).forEach((it, i) => track.append(card(it, i, list)));
      row.append(head, track);
      box.append(row);
    }
  }

  function updateResume() {
    const last = recent.map(id => byId.get(id)).find(Boolean);
    const b = $('#btnResume');
    b.hidden = !last;
    if (last) b.textContent = `▶ Continue: ${last.name}`;
  }

  // ---------- grid ----------
  function applyFilters() {
    const q = state.query.trim().toLowerCase();
    let src = items;
    if (state.view === 'fav') src = items.filter(i => favs.has(i.id));
    else if (state.view === 'recent') src = recent.map(id => byId.get(id)).filter(Boolean);
    filtered = src.filter(i =>
      (!state.category || i.cats.includes(state.category)) &&
      (!state.country || i.country === state.country) &&
      (!q || i.search.includes(q)));

    const home = state.view === 'all' && !state.category && !state.country && !q;
    $('#hero').hidden = !home;
    renderHomeRows();
    const c = state.country && countries.get(state.country);
    const parts = [];
    if (state.category) parts.push(`${catIcon(state.category)} ${categories.get(state.category)}`);
    if (c) parts.push(`${c.flag || ''} ${c.name}`);
    $('#gridTitle').textContent =
      q ? `Results for “${state.query.trim()}”` :
      state.view === 'fav' ? '⭐ My favorites' :
      state.view === 'recent' ? '🕘 Recently watched' :
      parts.length ? parts.join('  ·  ') : '📺 All channels';
    $('#count').textContent = `${filtered.length.toLocaleString()} channels`;
    updateDropdownLabels();

    const grid = $('#grid');
    grid.textContent = '';
    $('#scroller').scrollTop = 0;
    rendered = 0;
    renderMore();
    if (!filtered.length) {
      setStatus(state.view === 'fav' ? ['⭐', 'No favorites yet — open a channel and press ☆ to save it here.']
        : state.view === 'recent' ? ['🕘', 'Nothing watched yet. Go find something good!']
        : ['🔭', 'No channels match. Try another search or filter.']);
    } else setStatus(null);
  }

  function renderMore() {
    const grid = $('#grid');
    $('.more', grid)?.remove();
    const frag = document.createDocumentFragment();
    const end = Math.min(filtered.length, rendered + PAGE);
    for (let i = rendered; i < end; i++) frag.append(card(filtered[i], i));
    rendered = end;
    if (rendered < filtered.length) {
      const more = el('button', 'more', `Show more · ${(filtered.length - rendered).toLocaleString()} to go`);
      more.onclick = () => { const idx = rendered; renderMore(); grid.children[idx]?.focus(); };
      frag.append(more);
      moreObserver.observe(more);
    }
    grid.append(frag);
  }
  // auto-load when the "show more" button scrolls into view
  const moreObserver = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
      moreObserver.unobserve(e.target);
      const hadFocus = document.activeElement === e.target;
      const idx = rendered;
      renderMore();
      if (hadFocus) $('#grid').children[idx]?.focus();
    }
  }, { root: null, rootMargin: '400px' });

  const hue = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
  function placeholder(it) {
    const h = hue(it.name);
    const p = el('span', 'ph', initials(it.name));
    p.style.background = `linear-gradient(135deg, hsl(${h} 70% 45%), hsl(${(h + 50) % 360} 75% 35%))`;
    return p;
  }

  function card(it, idx, src = filtered) {
    const b = el('button', 'card');
    b.dataset.id = it.id;
    b.dataset.idx = idx;
    const logo = el('div', 'logo');
    if (it.logo) {
      const img = new Image();
      img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.referrerPolicy = 'no-referrer';
      img.src = it.logo;
      img.onerror = () => { img.remove(); logo.append(placeholder(it)); };
      logo.append(img);
    } else logo.append(placeholder(it));
    const c = it.country && countries.get(it.country);
    const q = it.maxQ;
    const genre = it.cats[0] && categories.get(it.cats[0]);
    b.append(logo, el('div', 'name', it.name),
      el('div', 'meta', [c ? `${c.flag} ${c.name}` : '', genre].filter(Boolean).join(' · ') || 'Live channel'),
      el('span', 'live', 'LIVE'));
    if (q >= 720) b.append(el('span', 'q', q >= 1080 ? 'FHD' : 'HD'));
    if (favs.has(it.id)) b.append(el('span', 'fav', '★'));
    b.onclick = () => openPlayer(src, idx);
    return b;
  }
  const initials = n => n.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'TV';

  function setStatus(msg) {
    const s = $('#status');
    s.hidden = !msg;
    s.textContent = '';
    if (msg) s.append(el('span', 'big', msg[0]), msg[1]);
  }

  // ---------- streaming quality (data saver by default, like YouTube's "Auto/Data saver") ----------
  // Each mode caps the resolution adaptive streams may climb to. Lower = less data, less buffering.
  const QUALITY = [
    { id: 'low',      label: 'Low',        height: 360,  kbps: 900 },
    { id: 'saver',    label: 'Saver',      height: 480,  kbps: 1500 },
    { id: 'balanced', label: 'Balanced',   height: 720,  kbps: 3500 },
    { id: 'high',     label: 'High',       height: 1080, kbps: 8000 },
  ];
  if (/[?&]debug\b/.test(location.search)) window.freetvDebug = () => hls && ({ levels: hls.levels.map(l => l.height || Math.round(l.bitrate / 1000) + 'k'), cap: hls.autoLevelCapping, current: hls.currentLevel, quality: quality.id });
  let quality = QUALITY.find(q => q.id === store.get('quality', 'saver')) || QUALITY[1];
  const qn = q => parseInt(q, 10) || 0;

  // Among a channel's sources prefer: the best one that fits the cap → one just above it (e.g. 540p
  // for a 480p cap) → unknown/adaptive ones → the rest, smallest first. Sources that can't work in
  // a browser always go last.
  function sortStreams(it) {
    const cap = quality.height;
    const rank = x => { const q = qn(x.quality); return !q ? 2 : q <= cap ? 0 : q <= cap * 1.5 ? 1 : 3; };
    const within = (a, b) => rank(a) === 0 ? qn(b.quality) - qn(a.quality) : qn(a.quality) - qn(b.quality);
    it.streams.sort((a, b) => (a.mixed - b.mixed) || (a.needsHeaders - b.needsHeaders) || (rank(a) - rank(b)) || within(a, b));
  }

  // index of the highest hls.js level allowed by a height cap (levels are sorted low → high bitrate)
  function capIndex(levels, mode) {
    // also never fetch more pixels than the screen can show
    const screenH = Math.max(360, Math.ceil((video.clientHeight || 720) * (window.devicePixelRatio || 1)));
    const maxH = Math.min(mode.height, screenH);
    let idx = 0;
    levels.forEach((l, i) => {
      const fits = l.height ? l.height <= maxH : l.bitrate <= mode.kbps * 1000;
      if (fits) idx = i;
    });
    return idx;
  }

  function applyCap(mode) {
    if (!hls || !hls.levels || !hls.levels.length) return;
    hls.autoLevelCapping = capIndex(hls.levels, mode);
  }

  function setQuality(mode, announce = true) {
    quality = mode;
    store.set('quality', mode.id);
    stallCap = null;
    applyCap(mode);
    updateQualityBtn();
    if (announce) toast(`⚙ Quality: ${mode.label} — up to ${mode.height}p`);
  }

  function updateQualityBtn() {
    $('#btnQuality').textContent = `⚙ ${quality.label}`;
    $('#btnQuality').title = `Streaming quality: ${quality.label} (up to ${quality.height}p). Press to change.`;
    if (cur) updateOsd();
  }

  // Poor network: if playback stalls 3 times within a minute, step down one level for this channel.
  let stalls = [], stallCap = null, everPlayed = false;
  function onStall() {
    if (!hls || !everPlayed || !hls.levels || hls.levels.length < 2) return;
    const now = Date.now();
    stalls = stalls.filter(t => now - t < 60000).concat(now);
    if (stalls.length < 3) return;
    stalls = [];
    const capNow = hls.autoLevelCapping === -1 ? hls.levels.length - 1 : hls.autoLevelCapping;
    const target = Math.min(capNow, Math.max(0, hls.currentLevel)) - 1;
    if (target < 0) return;
    stallCap = target;
    hls.autoLevelCapping = target;
    hls.nextLevel = -1;  // stay in automatic mode
    const h = hls.levels[target].height;
    toast(`📶 Slow connection — lowering quality${h ? ' to ' + h + 'p' : ''} to keep playing`);
  }

  // ---------- player ----------
  const video = $('#video');
  const player = $('#player');
  let hls = null, cur = null, curIdx = -1, srcIdx = 0, token = 0, startTimer = 0, osdTimer = 0, toastTimer = 0, list = [];

  function openPlayer(channelList, idx) {
    list = channelList.slice();          // channel up/down walks this list
    player.hidden = false;
    initAds();
    playAt(idx);
    showOsd();
    $('#btnClose').focus();
  }

  function playAt(idx) {
    if (!list.length) return;
    curIdx = (idx + list.length) % list.length;
    cur = list[curIdx];
    recent = [cur.id, ...recent.filter(id => id !== cur.id)].slice(0, 40);
    store.set('recent', recent);
    sortStreams(cur);
    playSource(0);
  }

  function stopPlayback() {
    token++;
    clearTimeout(startTimer);
    endAd();
    lastCT = null;
    if (hls) { hls.destroy(); hls = null; }
    video.removeAttribute('src');
    video.load();
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.hidden = true, 3000);
  }

  function playSource(i) {
    stopPlayback();
    const my = token;
    srcIdx = i;
    const s = cur.streams[i];
    stalls = []; stallCap = null; everPlayed = false;
    updateQualityBtn();
    $('#playerError').hidden = true;
    $('#spinner').hidden = false;

    const fail = (why) => { if (my === token) nextSource(why); };
    startTimer = setTimeout(() => fail('timeout'), START_TIMEOUT);

    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl');
    const isFile = /\.(mp4|webm|ogg)(\?|$)/i.test(s.url);
    if (!isFile && window.Hls && Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3,
        // start low and climb only when the connection proves it can keep up (fast start, fewer stalls)
        abrEwmaDefaultEstimate: quality.kbps * 1000 * 0.5,
        abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,
        maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 30,
        liveSyncDurationCount: 4,                   // sit a bit further behind live edge → more cushion
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { applyCap(quality); updateQualityBtn(); });
      hls.on(Hls.Events.LEVEL_SWITCHED, updateQualityBtn);
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !d._recovered) { d._recovered = true; hls.recoverMediaError(); return; }
        fail(d.details);
      });
      hls.loadSource(s.url);
      hls.attachMedia(video);
    } else if (isFile || nativeHls) {
      video.src = s.url;
    } else {
      fail('unsupported');
      return;
    }
    video.play().catch(err => {
      if (my !== token) return;
      if (err && err.name === 'NotAllowedError') { video.muted = true; video.play().catch(() => {}); }
    });
  }

  function nextSource() {
    if (srcIdx + 1 < cur.streams.length) {
      toast(`Source ${srcIdx + 1} is down — trying source ${srcIdx + 2} of ${cur.streams.length}…`);
      return playSource(srcIdx + 1);
    }
    stopPlayback();
    $('#spinner').hidden = true;
    let hint = 'It may be offline right now or blocked in your region.';
    if (cur.streams.every(x => x.mixed)) hint = 'This stream uses plain http, which browsers block on https pages. Open freeTV over http to watch it.';
    else if (cur.streams.every(x => x.needsHeaders)) hint = 'This stream needs special headers that browsers can’t send.';
    const box = $('#playerError');
    box.textContent = '';
    box.append(el('span', 'big', '📡'), el('b', '', `${cur.name} is off the air`), el('div', '', hint),
      el('div', 'osd-meta', 'Press ▲ / ▼ to flip to another channel.'));
    box.hidden = false;
    showOsd(true);
  }

  video.addEventListener('playing', () => { clearTimeout(startTimer); $('#spinner').hidden = true; everPlayed = true; });
  video.addEventListener('waiting', () => { $('#spinner').hidden = false; onStall(); });
  video.addEventListener('error', () => { if (!hls) nextSource(); });

  function updateOsd() {
    const s = cur.streams[srcIdx];
    const c = cur.country && countries.get(cur.country);
    $('#osdName').textContent = cur.name;
    const lvl = hls && hls.levels && hls.levels[hls.currentLevel];
    const playing = lvl && lvl.height ? `▶ ${lvl.height}p` : s.quality;
    $('#osdMeta').textContent = [`CH ${curIdx + 1}`, c ? `${c.flag} ${c.name}` : '', playing, ...s.labels,
      cur.streams.length > 1 ? `source ${srcIdx + 1}/${cur.streams.length}` : ''].filter(Boolean).join(' · ');
    const logo = $('#osdLogo');
    if (cur.logo) { logo.src = cur.logo; logo.hidden = false; } else { logo.removeAttribute('src'); logo.hidden = true; }
    $('#btnFav').textContent = favs.has(cur.id) ? '★' : '☆';
    $('#btnSource').hidden = cur.streams.length < 2;
  }

  function showOsd(stay) {
    const osd = $('#osd');
    osd.classList.remove('hide');
    clearTimeout(osdTimer);
    if (!stay) osdTimer = setTimeout(() => { if ($('#playerError').hidden) osd.classList.add('hide'); }, OSD_HIDE);
  }
  const osdHidden = () => $('#osd').classList.contains('hide');

  function closePlayer() {
    stopPlayback();
    player.hidden = true;
    $('#toast').hidden = true;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    updateResume();
    if (state.view === 'recent' || state.view === 'fav') applyFilters();
    else renderHomeRows();   // favorites / recently watched may have changed
    const c = cur && $(`.card[data-id="${CSS.escape(cur.id)}"]`);
    (c || $('#btnSurprise:not([hidden])') || $('.card') || $('#search')).focus();
  }

  function toggleFav() {
    if (!cur) return;
    const on = !favs.has(cur.id);
    on ? favs.add(cur.id) : favs.delete(cur.id);
    store.set('favs', [...favs]);
    updateOsd();
    toast(on ? `⭐ Added ${cur.name} to favorites` : `Removed ${cur.name} from favorites`);
    $$(`.card[data-id="${CSS.escape(cur.id)}"]`).forEach(c => { $('.fav', c)?.remove(); if (on) c.append(el('span', 'fav', '★')); });
  }

  $('#btnPrev').onclick = () => { playAt(curIdx - 1); showOsd(); };
  $('#btnNext').onclick = () => { playAt(curIdx + 1); showOsd(); };
  $('#btnSource').onclick = () => { playSource((srcIdx + 1) % cur.streams.length); showOsd(); };
  $('#btnFav').onclick = () => { toggleFav(); showOsd(); };
  $('#btnQuality').onclick = () => { setQuality(QUALITY[(QUALITY.indexOf(quality) + 1) % QUALITY.length]); showOsd(); };
  $('#btnClose').onclick = closePlayer;
  $('#btnFull').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else (player.requestFullscreen || player.webkitRequestFullscreen)?.call(player);
  };
  player.addEventListener('mousemove', () => showOsd());
  player.addEventListener('click', e => { if (e.target === video || e.target === player) showOsd(); });

  $('#btnSurprise').onclick = () => {
    const pool = goodPicks.length ? goodPicks : items;
    const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, 50);
    openPlayer(shuffled, 0);
  };
  $('#btnResume').onclick = () => {
    const l = recent.map(id => byId.get(id)).filter(Boolean);
    if (l.length) openPlayer(l, 0);
  };

  // ---------- ads: small banner after 2–3 min of watching ----------
  const ADS = Object.assign({ enabled: false, firstAfterSec: [120, 180], repeatEverySec: 600, showForSec: 30,
    provider: 'house', google: {}, fallbackToHouse: true, house: [] }, window.FREETV_ADS || {});
  const adTest = /[?&]adtest\b/.test(location.search);
  const rand = ([a, b]) => a + Math.random() * (b - a);
  let watched = 0, lastCT = null, nextAdAt = adTest ? 5 : rand(ADS.firstAfterSec);
  let adShowing = false, adTimer = 0, houseIdx = 0;
  let imaReady = false, adDisplay = null, adsLoader = null, adsManager = null;
  const adLog = (...a) => { if (adTest) console.info('[freeTV ads]', ...a); };
  if (adTest) window.freetvAds = () => ({ watched: Math.round(watched), nextAdAt: Math.round(nextAdAt), adShowing, imaReady, provider: ADS.provider });

  if (ADS.enabled && ADS.provider === 'google') {
    const s = document.createElement('script');
    s.src = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
    s.async = true;
    s.onload = () => { imaReady = !!(window.google && google.ima); };
    document.head.append(s);   // if an ad blocker stops this, house ads are used instead
  }

  // IMA must be initialised inside a user gesture — opening a channel is one.
  function initAds() {
    if (!imaReady || adDisplay) return;
    adDisplay = new google.ima.AdDisplayContainer($('#adContainer'), video);
    adDisplay.initialize();
    adsLoader = new google.ima.AdsLoader(adDisplay);
    adsLoader.addEventListener(google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, onAdsManager);
    adsLoader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError);
  }

  // count real playing time, across channel switches
  video.addEventListener('timeupdate', () => {
    const t = video.currentTime;
    if (lastCT != null && !video.paused && !player.hidden) {
      const d = t - lastCT;
      if (d > 0 && d < 10) watched += d;   // ignore big jumps (seeks, stream resyncs)
    }
    lastCT = t;
    if (ADS.enabled && !adShowing && watched >= nextAdAt) {
      nextAdAt = ADS.repeatEverySec ? watched + (adTest ? 30 : ADS.repeatEverySec) : Infinity;
      showAd();
    }
  });

  function showAd() {
    adShowing = true;
    adLog('show ad, provider', ADS.provider, 'ima ready', imaReady && !!adsLoader);
    if (ADS.provider === 'google' && imaReady && adsLoader) requestGoogleAd();
    else if (ADS.provider === 'house' || ADS.fallbackToHouse) showHouseAd();
    else adShowing = false;
  }

  function requestGoogleAd() {
    const box = $('#adContainer');
    const req = new google.ima.AdsRequest();
    req.adTagUrl = ADS.google.adTagUrl + (/correlator=$/.test(ADS.google.adTagUrl) ? Date.now() : '');
    req.linearAdSlotWidth = req.nonLinearAdSlotWidth = box.clientWidth;
    req.linearAdSlotHeight = box.clientHeight;
    req.nonLinearAdSlotHeight = box.clientHeight;
    req.forceNonLinearFullSlot = false;
    box.classList.add('active');
    adsLoader.requestAds(req);
  }

  function onAdsManager(e) {
    adLog('google ad loaded');
    const settings = new google.ima.AdsRenderingSettings();
    settings.restoreCustomPlaybackStateOnAdBreakComplete = true;
    adsManager = e.getAdsManager(video, settings);
    const E = google.ima.AdEvent.Type;
    adsManager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError);
    adsManager.addEventListener(E.CONTENT_PAUSE_REQUESTED, () => video.pause());   // only if a full video ad is served
    adsManager.addEventListener(E.CONTENT_RESUME_REQUESTED, () => video.play().catch(() => {}));
    [E.USER_CLOSE, E.ALL_ADS_COMPLETED, E.SKIPPED].forEach(t => adsManager.addEventListener(t, endAd));
    const box = $('#adContainer');
    try {
      adsManager.init(box.clientWidth, box.clientHeight, google.ima.ViewMode.NORMAL);
      adsManager.start();
      clearTimeout(adTimer);
      adTimer = setTimeout(endAd, ADS.showForSec * 1000);
    } catch { onAdError(); }
  }

  function onAdError(e) {
    adLog('google ad error', e && e.getError ? e.getError().toString() : e);
    const wasShowing = adShowing;
    endAd();
    if (wasShowing && ADS.fallbackToHouse && !player.hidden) { adShowing = true; showHouseAd(); }
  }

  function showHouseAd() {
    adLog('house ad');
    const list = ADS.house || [];
    if (!list.length) { adShowing = false; return; }
    const ad = list[houseIdx++ % list.length];
    const b = $('#adBanner');
    b.textContent = '';
    if (ad.image) { const i = new Image(); i.src = ad.image; i.alt = ''; b.append(i); }
    const txt = el('div', 'ad-text');
    txt.append(el('b', '', ad.title || ''), el('span', '', ad.text || ''));
    const close = el('button', 'ad-close', '✕');
    close.title = 'Close ad';
    close.onclick = e => { e.stopPropagation(); endAd(); };
    b.append(el('span', 'ad-tag', 'Ad'), txt, close);
    b.onclick = () => { if (ad.url) window.open(ad.url, '_blank', 'noopener'); };
    b.classList.toggle('link', !!ad.url);
    b.hidden = false;
    clearTimeout(adTimer);
    adTimer = setTimeout(endAd, ADS.showForSec * 1000);
  }

  function endAd() {
    clearTimeout(adTimer);
    if (adShowing) adLog('ad closed');
    if (adsManager) { try { adsManager.destroy(); } catch {} adsManager = null; }
    $('#adContainer').classList.remove('active');
    $('#adBanner').hidden = true;
    adShowing = false;
  }

  // ---------- remote-control / keyboard navigation ----------
  const KEY = {
    37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'enter', 23: 'enter',
    27: 'back', 8: 'back', 461: 'back', 10009: 'back', 4: 'back', 166: 'back',
    427: 'chup', 428: 'chdown', 33: 'chup', 34: 'chdown', 179: 'playpause', 415: 'playpause', 19: 'playpause',
  };
  const KEYNAME = { ArrowLeft: 'left', ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', Enter: 'enter',
    Escape: 'back', GoBack: 'back', BrowserBack: 'back', ChannelUp: 'chup', ChannelDown: 'chdown',
    PageUp: 'chup', PageDown: 'chdown', MediaPlayPause: 'playpause' };

  function focusables(scope) {
    return $$('button, input', scope).filter(e => !e.hidden && e.offsetParent !== null && !e.disabled);
  }

  function moveFocus(dir, scope) {
    const from = document.activeElement;
    const cands = focusables(scope);
    if (!from || from === document.body || !cands.includes(from)) { (cands.find(c => c.classList.contains('card')) || cands[0])?.focus(); return; }
    const r = from.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestScore = Infinity;
    for (const c of cands) {
      if (c === from) continue;
      const b = c.getBoundingClientRect();
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      let main, cross;
      if (dir === 'down')  { if (b.top < r.bottom - 4 || by <= cy) continue; main = b.top - r.bottom; cross = Math.abs(bx - cx); }
      if (dir === 'up')    { if (b.bottom > r.top + 4 || by >= cy) continue; main = r.top - b.bottom; cross = Math.abs(bx - cx); }
      if (dir === 'right') { if (b.left < r.right - 4 || bx <= cx) continue; main = b.left - r.right; cross = Math.abs(by - cy); }
      if (dir === 'left')  { if (b.right > r.left + 4 || bx >= cx) continue; main = r.left - b.right; cross = Math.abs(by - cy); }
      const score = Math.max(0, main) + cross * 2.5;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (best) {
      best.focus({ preventScroll: true });
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }

  document.addEventListener('keydown', e => {
    const k = KEYNAME[e.key] || KEY[e.keyCode];
    if (!k) return;
    const active = document.activeElement;
    const inInput = active && active.tagName === 'INPUT';

    if (!player.hidden) {
      if (k === 'back') { e.preventDefault(); adShowing ? endAd() : closePlayer(); return; }   // Back closes an ad first
      if (k === 'up' || k === 'chup') { e.preventDefault(); playAt(curIdx - 1); showOsd(); return; }
      if (k === 'down' || k === 'chdown') { e.preventDefault(); playAt(curIdx + 1); showOsd(); return; }
      if (k === 'playpause') { e.preventDefault(); video.paused ? video.play() : video.pause(); return; }
      if (osdHidden()) { e.preventDefault(); showOsd(); return; }   // first press just wakes the OSD
      showOsd();
      if (k === 'left' || k === 'right') { e.preventDefault(); moveFocus(k, $('.osd-actions')); }
      return;                                                       // Enter clicks the focused button natively
    }

    if (ddKind) {
      const panel = $('#ddPanel');
      if (k === 'back' && !(inInput && e.key === 'Backspace')) { e.preventDefault(); closeDropdown(); return; }
      if (inInput) {
        if (k === 'down' || k === 'enter') { e.preventDefault(); $('.dd-item', panel)?.focus(); }
        return;
      }
      if (['left', 'right', 'up', 'down'].includes(k)) {
        e.preventDefault();
        const before = document.activeElement;
        moveFocus(k, panel);
        if (k === 'up' && document.activeElement === before) $('#ddFilter').focus();   // top row -> filter box
      }
      return;
    }

    if (inInput) {
      const atStart = active.selectionStart === 0 && active.selectionEnd === 0;
      const atEnd = active.selectionStart === active.value.length;
      if (k === 'back' && e.key !== 'Escape' && e.keyCode !== 461 && e.keyCode !== 10009) return; // let Backspace delete
      if ((k === 'left' && !atStart) || (k === 'right' && !atEnd)) return;
      if (state.query !== active.value) { clearTimeout(searchTimer); state.query = active.value; applyFilters(); }
      if (k === 'down' || k === 'enter' || k === 'back') {
        e.preventDefault(); active.blur();
        ($('#hero:not([hidden]) button') || $('.card'))?.focus();
        return;
      }
    }
    if (k === 'left' || k === 'right' || k === 'up' || k === 'down') { e.preventDefault(); moveFocus(k, $('#app')); }
    else if (k === 'back') {
      e.preventDefault();
      if (state.category || state.country || state.query || state.view !== 'all') {
        state.category = state.country = null; state.query = ''; $('#search').value = '';
        setView('all');
        $('#search').focus({ preventScroll: true });
      }
    }
  });

  // ---------- wiring ----------
  // the logo takes you back to the start: no search, no filters
  $('#brand').onclick = () => {
    state.category = state.country = null; state.query = ''; $('#search').value = '';
    setView('all');
    $('#search').focus({ preventScroll: true });
  };
  $$('.dd-btn').forEach(b => b.onclick = e => { e.stopPropagation(); openDropdown(b); });
  $('#ddFilter').addEventListener('input', renderDropdown);
  $('#ddPanel').addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => closeDropdown(false));
  let searchTimer = 0;
  $('#search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.query = e.target.value; applyFilters(); }, 200);
  });

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  load().then(() => {
    renderHero();
    applyFilters();
    $('#splash').classList.add('gone');
    setTimeout(() => $('#splash')?.remove(), 700);   // free it entirely on low-end TVs
    $('#search').focus({ preventScroll: true });   // start on the search bar
  }).catch(err => {
    $('#splashMsg').textContent = 'Couldn’t reach the channel list (' + err.message + '). Check your connection and reload.';
    $('.splash-bar').hidden = true;
  });
})();
