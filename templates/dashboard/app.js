(function () {
  'use strict';

  var SERVICES = ['api-gateway', 'checkout', 'search', 'auth', 'media', 'billing'];
  var REGIONS = ['North America', 'Europe', 'Asia Pacific', 'South America', 'Africa'];
  var WEIGHTS = [0.38, 0.27, 0.22, 0.08, 0.05];
  var RANGE_KEY = 'dashboard.range.v1';
  var LEVELS = ['low', 'med', 'high'];

  var state = { days: 14, seed: 42, rows: [], sort: { key: 'time', dir: -1 }, filter: '' };

  // Seeded PRNG (mulberry32) so the same seed always produces the same data.
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function sum(list) { return list.reduce(function (a, b) { return a + b; }, 0); }
  function fmt(n) { return Number(n).toLocaleString(); }
  function fmtTime(ms) {
    return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function makeSeries(days, rand) {
    var out = [], base = 42000;
    for (var i = 0; i < days; i++) {
      var wave = Math.sin(i / 2.3) * 0.12;
      out.push(Math.round(base * (1 + wave) * (0.85 + rand() * 0.3)));
      base += (rand() - 0.42) * 900;
    }
    return out;
  }
  function makeRows(rand, count) {
    var now = Date.now(), rows = [];
    for (var i = 0; i < count; i++) {
      var level = Math.floor(rand() * 3);
      rows.push({
        id: 'INC-' + (1040 + i),
        time: now - Math.floor(rand() * 72) * 3600000,
        service: SERVICES[Math.floor(rand() * SERVICES.length)],
        level: level,
        severity: LEVELS[level],
        status: rand() < 0.4 ? 'open' : 'resolved'
      });
    }
    return rows;
  }
  function makeStats(rand) {
    return {
      err: 0.4 + rand() * 0.9, errChange: (rand() - 0.5) * 30,
      p95: 190 + Math.round(rand() * 70), latChange: (rand() - 0.5) * 20,
      uptime: 99.85 + rand() * 0.14, upChange: (rand() - 0.5) * 0.05
    };
  }

  function renderKpis(series, stats) {
    var half = Math.floor(series.length / 2) || 1;
    var prior = sum(series.slice(0, half)) / half;
    var recent = sum(series.slice(half)) / Math.max(1, series.length - half);
    var reqChange = ((recent - prior) / prior) * 100;
    var cards = [
      { label: 'Requests', value: fmt(sum(series)), change: reqChange, goodWhenUp: true },
      { label: 'Error rate', value: stats.err.toFixed(2) + '%', change: stats.errChange, goodWhenUp: false },
      { label: 'p95 latency', value: stats.p95 + ' ms', change: stats.latChange, goodWhenUp: false },
      { label: 'Uptime', value: stats.uptime.toFixed(2) + '%', change: stats.upChange, goodWhenUp: true }
    ];
    var box = $('#kpis');
    box.innerHTML = '';
    cards.forEach(function (c) {
      var card = el('div', 'kpi');
      card.appendChild(el('div', 'label', c.label));
      card.appendChild(el('div', 'value', c.value));
      var good = (c.change >= 0) === c.goodWhenUp;
      card.appendChild(el('div', 'delta ' + (good ? 'up' : 'down'), (c.change >= 0 ? '▲ ' : '▼ ') + Math.abs(c.change).toFixed(1) + '% vs prior half'));
      box.appendChild(card);
    });
  }

  function drawChart(series) {
    var W = 600, H = 260, L = 52, R = 12, T = 14, B = 30;
    var n = series.length;
    var max = Math.max.apply(null, series) * 1.08;
    var min = Math.min.apply(null, series) * 0.92;
    function x(i) { return L + (n === 1 ? 0 : (i * (W - L - R)) / (n - 1)); }
    function y(v) { return T + (1 - (v - min) / (max - min)) * (H - T - B); }
    var pts = series.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); });
    var area = L + ',' + (H - B) + ' ' + pts.join(' ') + ' ' + x(n - 1).toFixed(1) + ',' + (H - B);
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Requests per day line chart">';
    for (var g = 0; g <= 4; g++) {
      var gv = min + ((max - min) * g) / 4;
      svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(gv).toFixed(1) + '" y2="' + y(gv).toFixed(1) + '" stroke="#2a3558"/>';
      svg += '<text x="' + (L - 8) + '" y="' + (y(gv) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#97a3c2">' + Math.round(gv / 1000) + 'k</text>';
    }
    var step = Math.max(1, Math.ceil(n / 7));
    for (var i = 0; i < n; i += step) {
      svg += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="#97a3c2">D' + (i + 1) + '</text>';
    }
    svg += '<polygon points="' + area + '" fill="rgba(94,234,212,.12)"/>';
    svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#5eead4" stroke-width="2.5" stroke-linejoin="round"/>';
    series.forEach(function (v, i) {
      svg += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="4" fill="#0d1220" stroke="#5eead4" stroke-width="2"><title>Day ' + (i + 1) + ': ' + fmt(v) + ' requests</title></circle>';
    });
    svg += '</svg>';
    $('#chart').innerHTML = svg;
  }

  function renderRegions(rand) {
    var total = 0, shares = WEIGHTS.map(function (w) {
      var s = w * (0.9 + rand() * 0.2);
      total += s;
      return s;
    });
    var list = $('#regions');
    list.innerHTML = '';
    REGIONS.forEach(function (name, i) {
      var pct = (shares[i] / total) * 100;
      var li = el('li', 'bar-row');
      var meta = el('div', 'bar-meta');
      meta.appendChild(el('span', '', name));
      meta.appendChild(el('span', 'muted', pct.toFixed(1) + '%'));
      var track = el('div', 'bar-track');
      var fill = el('div', 'bar-fill');
      fill.style.width = pct.toFixed(1) + '%';
      track.appendChild(fill);
      li.appendChild(meta);
      li.appendChild(track);
      list.appendChild(li);
    });
  }

  function renderTable() {
    var q = state.filter.trim().toLowerCase();
    var key = state.sort.key, dir = state.sort.dir;
    var list = state.rows.filter(function (r) {
      if (!q) return true;
      return r.id.toLowerCase().indexOf(q) >= 0 || r.service.indexOf(q) >= 0 || r.status.indexOf(q) >= 0 || r.severity.indexOf(q) >= 0;
    });
    list.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (typeof va === 'string') return va.localeCompare(vb) * dir;
      return (va - vb) * dir;
    });
    var tbody = $('#rows');
    tbody.innerHTML = '';
    if (!list.length) {
      var empty = el('tr', 'empty-row');
      var cell = el('td', '', 'No incidents match “' + state.filter + '”.');
      cell.colSpan = 4;
      empty.appendChild(cell);
      tbody.appendChild(empty);
    }
    list.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', '', fmtTime(r.time)));
      tr.appendChild(el('td', '', r.service));
      tr.appendChild(el('td', 'sev-' + r.severity, r.severity));
      var st = el('td');
      st.appendChild(el('span', 'tag ' + r.status, r.status));
      tr.appendChild(st);
      tbody.appendChild(tr);
    });
    $('#rowCount').textContent = 'Showing ' + list.length + ' of ' + state.rows.length + ' incidents. Sorted by ' + key + (dir > 0 ? ' ascending' : ' descending') + '.';
    document.querySelectorAll('.sort').forEach(function (b) {
      var active = b.getAttribute('data-sort') === key;
      b.textContent = b.getAttribute('data-sort').replace(/^./, function (c) { return c.toUpperCase(); }) + (active ? (dir > 0 ? ' ↑' : ' ↓') : '');
      b.setAttribute('aria-sort', active ? (dir > 0 ? 'ascending' : 'descending') : 'none');
    });
  }

  function renderAll() {
    var series = makeSeries(state.days, rng(state.seed));
    var stats = makeStats(rng(state.seed + 99));
    renderKpis(series, stats);
    drawChart(series);
    renderRegions(rng(state.seed + 3));
    renderTable();
    $('#updated').textContent = 'Last updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' · seed ' + state.seed;
  }

  function loadRange() {
    try {
      var v = parseInt(localStorage.getItem(RANGE_KEY), 10);
      if (v === 7 || v === 14 || v === 30) return v;
    } catch (e) {}
    return 14;
  }
  function saveRange(v) {
    try { localStorage.setItem(RANGE_KEY, String(v)); } catch (e) {}
  }

  function init() {
    state.days = loadRange();
    $('#range').value = String(state.days);
    state.rows = makeRows(rng(state.seed + 7), 40);
    $('#range').addEventListener('change', function (e) {
      state.days = parseInt(e.target.value, 10) || 14;
      saveRange(state.days);
      renderAll();
    });
    $('#refresh').addEventListener('click', function () {
      state.seed += 1;
      state.rows = makeRows(rng(state.seed + 7), 40);
      renderAll();
    });
    $('#filter').addEventListener('input', function (e) {
      state.filter = e.target.value;
      renderTable();
    });
    document.querySelectorAll('.sort').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        state.sort = state.sort.key === key ? { key: key, dir: -state.sort.dir } : { key: key, dir: key === 'time' ? -1 : 1 };
        renderTable();
      });
    });
    renderAll();
  }

  init();
})();
