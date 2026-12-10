// Token Radar — renders the board, its sorting and filtering, and the detail view.
// All data arrives as window.RADAR from data.js. The page never fetches
// anything, so it renders identically offline and online.
(function () {
  'use strict';

  var R = window.RADAR;
  if (!R || !Array.isArray(R.rows)) {
    document.getElementById('rows').innerHTML =
      '<tr><td colspan="7">No radar data. Run the entry program to write data.js.</td></tr>';
    return;
  }

  var rows = R.rows.slice();
  var live = R.live || [];

  /* ---------- small formatters ---------- */
  function money(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function mult(n) {
    return '×' + n.toFixed(2);
  }
  function ageText(days) {
    if (days === null || days === undefined) return '—';
    if (days < 365) return days + 'd';
    return (days / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function stat(v, label) {
    return '<div class="stat"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>';
  }

  /* ---------- header ---------- */
  document.getElementById('asof').textContent = R.as_of || '—';
  document.getElementById('modelver').textContent = R.model_version || '—';
  var top = rows[0];
  document.getElementById('stats').innerHTML =
    stat(rows.length, 'board rows') +
    stat(R.watchlist_size, 'on the watchlist') +
    stat(R.early_size, 'early finds below the floor') +
    stat(mult(R.median_multiple), 'median comps multiple') +
    stat(top ? money(top.implied_value_usd) : '—', 'top implied value');

  /* ---------- controls and state ---------- */
  var qEl = document.getElementById('q');
  var catEl = document.getElementById('cat');
  var watchEl = document.getElementById('watch');
  var sortEl = document.getElementById('sort');
  var countEl = document.getElementById('count');
  var rowsEl = document.getElementById('rows');
  var emptyEl = document.getElementById('empty');
  var detailEl = document.getElementById('detail');

  var cats = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) === -1) cats.push(r.category);
  });
  cats.sort();
  catEl.innerHTML = '<option value="">All categories</option>' +
    cats.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');

  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    cat: params.get('cat') || '',
    watch: params.get('watch') === '1',
    sort: params.get('sort') || 'implied',
    detail: params.get('detail') || '',
  };
  qEl.value = state.q;
  catEl.value = state.cat;
  watchEl.checked = state.watch;
  sortEl.value = state.sort;

  function syncUrl() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.cat) p.set('cat', state.cat);
    if (state.watch) p.set('watch', '1');
    if (state.sort && state.sort !== 'implied') p.set('sort', state.sort);
    if (state.detail) p.set('detail', state.detail);
    var s = p.toString();
    history.replaceState(null, '', s ? '?' + s : window.location.pathname);
  }

  /* ---------- the board ---------- */
  var SORTS = {
    implied: function (a, b) { return a.rank - b.rank; },
    rank: function (a, b) { return a.rank - b.rank; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
    age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
  };
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 &&
          r.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var by = SORTS[state.sort] || SORTS.implied;
    return list.sort(by);
  }

  function render() {
    var list = filtered();
    countEl.textContent = list.length + ' of ' + rows.length + ' protocols';
    emptyEl.hidden = list.length > 0;
    rowsEl.innerHTML = list.map(function (r) {
      var g = r.change_7d;
      var cls = g === null ? '' : g >= 0 ? 'up' : 'down';
      var chains = (r.chains || []).slice(0, 3).join(', ');
      return '<tr data-slug="' + esc(r.slug) + '"' +
        (state.detail === r.slug ? ' class="selected"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<div class="psub">' + esc(r.slug) +
        (r.category ? ' · ' + esc(r.category) : '') +
        (chains ? ' · ' + esc(chains) : '') + '</div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + pct(g) + '</td>' +
        '<td class="num">' + mult(r.comps_multiple) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num val">' + money(r.implied_value_usd) + '</td></tr>';
    }).join('');
    renderDetail();
  }

  /* ---------- detail view ---------- */
  function renderDetail() {
    if (!state.detail) { detailEl.hidden = true; detailEl.innerHTML = ''; return; }
    var r = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].slug === state.detail) { r = rows[i]; break; }
    }
    if (!r) { detailEl.hidden = true; detailEl.innerHTML = ''; return; }
    var base = r.tvl_usd * r.comps_multiple;
    var steps = (r.farm_steps || []).map(function (s) {
      return '<li>' + esc(s) + '</li>';
    }).join('');
    detailEl.innerHTML =
      '<div class="detail-card"><button class="detail-close" id="dclose">Close ✕</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' <small>' + esc(r.slug) + '</small></h2>' +
      '<p class="detail-meta">' + esc(r.category || 'Uncategorised') + ' · ' +
      esc((r.chains || []).join(', ') || 'no chains listed') +
      ' · first tracked ' + esc(r.listed_at || 'unknown') +
      ' · records no token</p>' +
      '<div class="working">' +
      '<div><b>' + money(r.tvl_usd) + '</b><span>TVL</span>' +
      '<div class="eq">snapshot value</div></div>' +
      '<div><b>' + mult(r.comps_multiple) + '</b><span>Comps multiple</span>' +
      '<div class="eq">blended from ' + r.comps_peers + ' priced peers · ' +
      esc(r.comps_basis) + '</div></div>' +
      '<div><b>' + mult(r.growth_multiplier) + ' · ' + mult(r.tenure_multiplier) + '</b>' +
      '<span>Growth · tenure</span><div class="eq">' + pct(r.change_7d) +
      ' over 7d · ' + ageText(r.age_days) + ' running</div></div>' +
      '<div><b>' + money(r.implied_value_usd) + '</b><span>Implied value</span>' +
      '<div class="eq">' + money(r.tvl_usd) + ' × ' + mult(r.comps_multiple) + ' × ' +
      mult(r.growth_multiplier) + ' × ' + mult(r.tenure_multiplier) + '</div></div>' +
      '</div>' +
      '<p class="why">' + esc(r.why || '') + '</p>' +
      '<ol class="farm">' + steps + '</ol></div>';
    detailEl.hidden = false;
    document.getElementById('dclose').addEventListener('click', function () {
      state.detail = ''; syncUrl(); render();
    });
  }

  /* ---------- live comps table ---------- */
  document.getElementById('liverows').innerHTML = live.map(function (p) {
    return '<tr><td><span class="pname">' + esc(p.name) + '</span>' +
      '<div class="psub">' + esc(p.slug) + '</div></td>' +
      '<td>' + esc(p.category || '—') + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + money(p.mcap_usd) + '</td>' +
      '<td class="num">' + (p.mcap_tvl === null ? '—' : mult(p.mcap_tvl)) + '</td></tr>';
  }).join('');

  /* ---------- events ---------- */
  qEl.addEventListener('input', function () { state.q = qEl.value; syncUrl(); render(); });
  catEl.addEventListener('change', function () { state.cat = catEl.value; syncUrl(); render(); });
  watchEl.addEventListener('change', function () { state.watch = watchEl.checked; syncUrl(); render(); });
  sortEl.addEventListener('change', function () { state.sort = sortEl.value; syncUrl(); render(); });
  rowsEl.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    state.detail = state.detail === slug ? '' : slug;
    syncUrl(); render();
    if (state.detail) detailEl.scrollIntoView({ block: 'nearest' });
  });

  render();
})();
