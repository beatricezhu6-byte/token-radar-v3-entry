// Token Radar — renders the board, its sorting and filtering, and the detail view.
// The whole dataset arrives as window.RADAR from data.js. The page never
// fetches anything, so it renders the same offline as online.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA || !Array.isArray(DATA.rows)) {
    document.getElementById('rows').innerHTML =
      '<tr><td colspan="7">No radar data. Run the entry program to write data.js.</td></tr>';
    return;
  }

  var board = DATA.rows.slice();
  var comps = DATA.live || [];

  /* ---------- controls, state and the header ---------- */
  var searchInput = document.getElementById('q');
  var categorySelect = document.getElementById('cat');
  var watchToggle = document.getElementById('watch');
  var sortSelect = document.getElementById('sort');
  var countLabel = document.getElementById('count');
  var rowsBody = document.getElementById('rows');
  var emptyNote = document.getElementById('empty');
  var detailPanel = document.getElementById('detail');

  var categories = [];
  board.forEach(function (row) {
    if (row.category && categories.indexOf(row.category) === -1) categories.push(row.category);
  });
  categories.sort();
  categorySelect.innerHTML = '<option value="">All categories</option>' +
    categories.map(function (c) {
      return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
    }).join('');

  var query = new URLSearchParams(window.location.search);
  var state = {
    q: query.get('q') || '',
    cat: query.get('cat') || '',
    watch: query.get('watch') === '1',
    sort: query.get('sort') || 'implied',
    detail: query.get('detail') || '',
  };
  searchInput.value = state.q;
  categorySelect.value = state.cat;
  watchToggle.checked = state.watch;
  sortSelect.value = state.sort;

  function pushState() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.cat) p.set('cat', state.cat);
    if (state.watch) p.set('watch', '1');
    if (state.sort && state.sort !== 'implied') p.set('sort', state.sort);
    if (state.detail) p.set('detail', state.detail);
    var s = p.toString();
    history.replaceState(null, '', s ? '?' + s : window.location.pathname);
  }

  /* ---------- header stats ---------- */
  document.getElementById('asof').textContent = DATA.as_of || '—';
  document.getElementById('modelver').textContent = DATA.model_version || '—';
  var leader = board[0];
  document.getElementById('stats').innerHTML =
    statCard(board.length, 'board rows') +
    statCard(DATA.watchlist_size, 'on the watchlist') +
    statCard(DATA.early_size, 'early finds below the floor') +
    statCard(fmtMult(DATA.median_multiple), 'median comps multiple') +
    statCard(leader ? fmtMoney(leader.implied_value_usd) : '—', 'top implied value');

  /* ---------- small formatters ---------- */
  function fmtMoney(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtMult(n) {
    return '×' + n.toFixed(2);
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return '—';
    if (days < 365) return days + 'd';
    return (days / 365).toFixed(1) + 'y';
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function statCard(v, label) {
    return '<div class="stat"><b>' + escapeHtml(v) + '</b><span>' + escapeHtml(label) + '</span></div>';
  }

  /* ---------- the board ---------- */
  var SORTERS = {
    implied: function (a, b) { return a.rank - b.rank; },
    rank: function (a, b) { return a.rank - b.rank; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
    age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
  };
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var list = board.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 &&
          r.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var by = SORTERS[state.sort] || SORTERS.implied;
    return list.sort(by);
  }

  function renderBoard() {
    var list = visibleRows();
    countLabel.textContent = list.length + ' of ' + board.length + ' protocols';
    emptyNote.hidden = list.length > 0;
    rowsBody.innerHTML = list.map(function (r) {
      var g = r.change_7d;
      var cls = g === null ? '' : g >= 0 ? 'up' : 'down';
      var chains = (r.chains || []).slice(0, 3).join(', ');
      return '<tr data-slug="' + escapeHtml(r.slug) + '"' +
        (state.detail === r.slug ? ' class="selected"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + escapeHtml(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<div class="psub">' + escapeHtml(r.slug) +
        (r.category ? ' · ' + escapeHtml(r.category) : '') +
        (chains ? ' · ' + escapeHtml(chains) : '') + '</div></td>' +
        '<td class="num">' + fmtMoney(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + fmtPct(g) + '</td>' +
        '<td class="num">' + fmtMult(r.comps_multiple) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num val">' + fmtMoney(r.implied_value_usd) + '</td></tr>';
    }).join('');
    showDetail();
  }

  /* ---------- detail view ---------- */
  function showDetail() {
    if (!state.detail) { detailPanel.hidden = true; detailPanel.innerHTML = ''; return; }
    var r = null;
    for (var i = 0; i < board.length; i++) {
      if (board[i].slug === state.detail) { r = board[i]; break; }
    }
    if (!r) { detailPanel.hidden = true; detailPanel.innerHTML = ''; return; }
    var base = r.tvl_usd * r.comps_multiple;
    var steps = (r.farm_steps || []).map(function (s) {
      return '<li>' + escapeHtml(s) + '</li>';
    }).join('');
    detailPanel.innerHTML =
      '<div class="detail-card"><button class="detail-close" id="dclose">Close ✕</button>' +
      '<h2>#' + r.rank + ' ' + escapeHtml(r.name) + ' <small>' + escapeHtml(r.slug) + '</small></h2>' +
      '<p class="detail-meta">' + escapeHtml(r.category || 'Uncategorised') + ' · ' +
      escapeHtml((r.chains || []).join(', ') || 'no chains listed') +
      ' · first tracked ' + escapeHtml(r.listed_at || 'unknown') +
      ' · records no token</p>' +
      '<div class="working">' +
      '<div><b>' + fmtMoney(r.tvl_usd) + '</b><span>TVL</span>' +
      '<div class="eq">snapshot value</div></div>' +
      '<div><b>' + fmtMult(r.comps_multiple) + '</b><span>Comps multiple</span>' +
      '<div class="eq">blended from ' + r.comps_peers + ' priced peers · ' +
      escapeHtml(r.comps_basis) + '</div></div>' +
      '<div><b>' + fmtMult(r.growth_multiplier) + ' · ' + fmtMult(r.tenure_multiplier) + '</b>' +
      '<span>Growth · tenure</span><div class="eq">' + fmtPct(r.change_7d) +
      ' over 7d · ' + fmtAge(r.age_days) + ' running</div></div>' +
      '<div><b>' + fmtMoney(r.implied_value_usd) + '</b><span>Implied value</span>' +
      '<div class="eq">' + fmtMoney(r.tvl_usd) + ' × ' + fmtMult(r.comps_multiple) + ' × ' +
      fmtMult(r.growth_multiplier) + ' × ' + fmtMult(r.tenure_multiplier) + '</div></div>' +
      '</div>' +
      '<p class="why">' + escapeHtml(r.why || '') + '</p>' +
      '<ol class="farm">' + steps + '</ol></div>';
    detailPanel.hidden = false;
    document.getElementById('dclose').addEventListener('click', function () {
      state.detail = ''; pushState(); renderBoard();
    });
  }

  /* ---------- live comps table ---------- */
  document.getElementById('liverows').innerHTML = comps.map(function (p) {
    return '<tr><td><span class="pname">' + escapeHtml(p.name) + '</span>' +
      '<div class="psub">' + escapeHtml(p.slug) + '</div></td>' +
      '<td>' + escapeHtml(p.category || '—') + '</td>' +
      '<td class="num">' + fmtMoney(p.tvl_usd) + '</td>' +
      '<td class="num">' + fmtMoney(p.mcap_usd) + '</td>' +
      '<td class="num">' + (p.mcap_tvl === null ? '—' : fmtMult(p.mcap_tvl)) + '</td></tr>';
  }).join('');

  /* ---------- events ---------- */
  searchInput.addEventListener('input', function () { state.q = searchInput.value; pushState(); renderBoard(); });
  categorySelect.addEventListener('change', function () { state.cat = categorySelect.value; pushState(); renderBoard(); });
  watchToggle.addEventListener('change', function () { state.watch = watchToggle.checked; pushState(); renderBoard(); });
  sortSelect.addEventListener('change', function () { state.sort = sortSelect.value; pushState(); renderBoard(); });
  rowsBody.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    state.detail = state.detail === slug ? '' : slug;
    pushState(); renderBoard();
    if (state.detail) detailPanel.scrollIntoView({ block: 'nearest' });
  });

  renderBoard();
})();
