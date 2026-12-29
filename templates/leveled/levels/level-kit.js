// Level Kit: loads, draws and plays levels made with Level Studio. No other files needed. Free to use in any game.
//
//   const level = await LevelKit.load('levels/one.level.json');
//   LevelKit.draw(ctx, level, cam);                 // cam is { x, y, w, h } in pixels: the part of the level to show
//   LevelKit.tileAt(level, 'main', 3, 9)            // tile number in a cell, 0 when empty
//   LevelKit.kindAt(level, 3, 9)                    // 'solid', 'oneway', 'hazard', 'ladder', 'water', 'coin' or 'none'
//   LevelKit.solidAt(level, px, py)                 // is there a wall at this pixel?
//   LevelKit.objects(level, 'enemy')                // objects of one type (or all): { type, name, x, y, props }, x and y in tiles
//
//   const game = LevelKit.play(level);              // a whole small game: walking, jumping, coins, enemies, doors
//   const events = LevelKit.step(game, { left, right, up, down, jump }, 1 / 60);   // always step by 1/60 of a second
//   const cam = LevelKit.camera(game, 320, 180);
(function (root) {
  'use strict';
  var KINDS = ['none', 'solid', 'oneway', 'hazard', 'ladder', 'water', 'coin'];
  var SOLID = 1, ONEWAY = 2, HAZARD = 3, LADDER = 4, WATER = 5, COIN = 6;
  // Speeds in pixels a second for 16-pixel tiles. Pass your own to play(level, { jump: 380 }).
  var FEEL = { run: 118, accel: 900, friction: 1100, air: 0.75, jump: 340, cut: 0.45, gravity: 1500, fall: 420, coyote: 0.1, buffer: 0.12, climb: 72, swim: 250, sink: 80, walk: 86, bounce: 230, enemy: 28 };

  // ----- loading and drawing -----
  function unpack(rows, w, h) {                       // "0*12 5 6*3" is twelve empty cells, one tile 5, three tiles 6
    var out = new Uint16Array(w * h);
    (rows || []).slice(0, h).forEach(function (row, y) {
      var x = 0;
      row.trim().split(/\s+/).forEach(function (part) { var m = part.split('*'), n = m.length > 1 ? +m[1] : 1; for (var i = 0; i < n && x < w; i++) out[y * w + x++] = +m[0] || 0; });
    });
    return out;
  }
  /** Turns the contents of a level file into a level. */
  function parse(data) {
    if (!data || data.format !== 'pocketstudio-level' || data.version !== 1) throw new Error('This is not a Level Studio file this kit can read.');
    var l = { name: data.name, mode: data.mode, width: data.width, height: data.height, tileSize: data.tileSize || 16, background: data.background, sheet: data.sheet, objects: data.objects || [], kinds: {}, cells: {}, view: {}, image: null };
    Object.keys(data.kinds || {}).forEach(function (k) { data.kinds[k].forEach(function (n) { l.kinds[n] = k; }); });
    ['background', 'main', 'foreground'].forEach(function (id) { var g = (data.layers || {})[id] || {}; l.cells[id] = unpack(g.rows, l.width, l.height); l.view[id] = { visible: g.visible !== false, opacity: g.opacity === undefined ? 1 : g.opacity }; });
    return l;
  }
  function picture(src) { return new Promise(function (ok, bad) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { bad(new Error('The tile picture ' + src + ' could not be loaded.')); }; i.src = src; }); }
  /** Loads a level file and its tile picture. */
  function load(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' could not be loaded.'); return r.json(); }).then(function (data) { var l = parse(data); return picture(l.sheet.image).then(function (i) { l.image = i; return l; }); }); }

  /** Draws the layers under and over the player. layers: 'back', 'front' or nothing for all. taken: cells not to draw (game.taken). */
  function draw(g, l, cam, layers, taken) {
    var T = l.tileSize, s = l.sheet, x0 = Math.max(0, Math.floor(cam.x / T)), y0 = Math.max(0, Math.floor(cam.y / T)), x1 = Math.min(l.width - 1, Math.floor((cam.x + cam.w) / T)), y1 = Math.min(l.height - 1, Math.floor((cam.y + cam.h) / T));
    g.imageSmoothingEnabled = false;
    ['background', 'main', 'foreground'].forEach(function (id) {
      if (!l.view[id].visible || (layers === 'back' && id === 'foreground') || (layers === 'front' && id !== 'foreground')) return;
      g.globalAlpha = l.view[id].opacity;
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
        var i = y * l.width + x, n = l.cells[id][i] - 1; if (n < 0 || (taken && id === 'main' && taken.has(i))) continue;
        g.drawImage(l.image, s.margin + (n % s.columns) * (T + s.spacing), s.margin + Math.floor(n / s.columns) * (T + s.spacing), T, T, Math.round(x * T - cam.x), Math.round(y * T - cam.y), T, T);
      }
      g.globalAlpha = 1;
    });
  }
  function tileAt(l, id, x, y) { return x < 0 || y < 0 || x >= l.width || y >= l.height ? 0 : l.cells[id][y * l.width + x]; }
  function kindAt(l, x, y) { return l.kinds[tileAt(l, 'main', x, y)] || 'none'; }
  function solidAt(l, px, py) { return kindAt(l, Math.floor(px / l.tileSize), Math.floor(py / l.tileSize)) === 'solid'; }
  function objects(l, type) { return l.objects.filter(function (o) { return !type || o.type === type || o.name === type; }).map(function (o) { return { type: o.type, name: o.name || '', x: o.x, y: o.y, props: o.props || {} }; }); }

  // ----- the game (the same rules as Play in Level Studio) -----
  function cell(p, tx, ty) { if (tx < 0 || tx >= p.w) return SOLID; if (ty < 0 || ty >= p.h) return p.level.mode === 'topdown' ? SOLID : 0; return p.kind[ty * p.w + tx]; }
  function under(p, x, y) { return cell(p, Math.floor(x / p.size), Math.floor(y / p.size)); }
  function hitsSolid(p, b) {
    var x1 = Math.floor((b.x + b.w - 0.001) / p.size), y1 = Math.floor((b.y + b.h - 0.001) / p.size);
    for (var ty = Math.floor(b.y / p.size); ty <= y1; ty++) for (var tx = Math.floor(b.x / p.size); tx <= x1; tx++) if (cell(p, tx, ty) === SOLID) return true;
    return false;
  }
  function overlap(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
  // Moves in steps shorter than a tile, so no speed can pass through a wall.
  function moveX(p, b, d) {
    var T = p.size, n = Math.max(1, Math.ceil(Math.abs(d) / Math.min(4, T / 2)));
    for (var i = 0; i < n; i++) { b.x += d / n; if (hitsSolid(p, b)) { b.x = d > 0 ? Math.floor((b.x + b.w - 0.001) / T) * T - b.w : (Math.floor(b.x / T) + 1) * T; return true; } }
    return false;
  }
  function moveY(p, b, d, floors) {
    var T = p.size, n = Math.max(1, Math.ceil(Math.abs(d) / Math.min(4, T / 2)));
    for (var i = 0; i < n; i++) {
      var feet = b.y + b.h; b.y += d / n;
      if (hitsSolid(p, b)) { b.y = d > 0 ? Math.floor((b.y + b.h - 0.001) / T) * T - b.h : (Math.floor(b.y / T) + 1) * T; return true; }
      if (d > 0 && floors) {
        var row = Math.floor((b.y + b.h - 0.001) / T), x1 = Math.floor((b.x + b.w - 0.001) / T);
        if (feet <= row * T + 0.001) for (var tx = Math.floor(b.x / T); tx <= x1; tx++) { var k = cell(p, tx, row); if (k === ONEWAY || (k === LADDER && cell(p, tx, row - 1) !== LADDER)) { b.y = row * T - b.h; return true; } }
      }
    }
    return false;
  }
  function startTile(l) {
    var s = l.objects.filter(function (o) { return o.type === 'start'; })[0]; if (s) return { x: s.x, y: s.y };
    for (var x = 0; x < l.width; x++) for (var y = l.height - 1; y > 0; y--) if (kindAt(l, x, y) === 'solid' && kindAt(l, x, y - 1) === 'none') return { x: x, y: y - 1 };
    return { x: 0, y: 0 };
  }
  function play(level, feel) {
    feel = Object.assign({}, FEEL, feel);
    var T = level.tileSize, s = T / 16, kind = new Uint8Array(level.width * level.height), st = startTile(level);
    for (var i = 0; i < kind.length; i++) kind[i] = Math.max(0, KINDS.indexOf(level.kinds[level.cells.main[i]] || 'none'));
    function things(t) { return objects(level).filter(function (o) { return o.type === t; }).map(function (o) { return { x: o.x * T, y: o.y * T, w: T, h: T, object: o, gone: false }; }); }
    var start = { x: st.x * T + 3 * s, y: st.y * T + 2 * s }, coins = things('coin');
    var p = {
      level: level, feel: feel, size: T, w: level.width, h: level.height, kind: kind, taken: new Set(), start: start, foes: [], coins: coins, doors: things('door'), signs: things('sign'),
      player: { x: start.x, y: start.y, w: 10 * s, h: 14 * s, vx: 0, vy: 0, face: 1, ground: false, climbing: false, swimming: false, coyote: 0, buffer: 0, jumping: false, held: true, drop: 0 },
      state: 'playing', wait: 0, time: 0, got: 0, total: coins.length, falls: 0, sign: '', exit: ''
    };
    kind.forEach(function (k) { if (k === COIN) p.total++; });
    p.foes = things('enemy').map(function (t) {
      var o = t.object, speed = typeof o.props.speed === 'number' ? Math.max(0, Math.min(20, o.props.speed)) * T : feel.enemy * s, below = cell(p, o.x, o.y + 1);
      return { x: o.x * T + 2 * s, y: o.y * T + 4 * s, w: 12 * s, h: 12 * s, speed: -speed, vertical: o.props.vertical === true, walks: level.mode === 'platformer' && (below === SOLID || below === ONEWAY), gone: false };
    });
    return p;
  }
  function approach(v, to, by) { return v < to ? Math.min(to, v + by) : Math.max(to, v - by); }

  function moveSide(p, k, dt) {
    var b = p.player, f = p.feel, s = p.size / 16;
    // Jump: a press just before landing counts (buffer), and so does one just after walking off an edge (coyote time).
    if (k.jump && !b.held) b.buffer = f.buffer; else b.buffer = Math.max(0, b.buffer - dt);
    b.held = !!k.jump; b.drop = Math.max(0, b.drop - dt);
    var cx = b.x + b.w / 2, below = under(p, cx, b.y + b.h + 1), onLadder = under(p, cx, b.y + b.h - 1) === LADDER || under(p, cx, b.y + b.h / 2) === LADDER;
    b.swimming = under(p, cx, b.y + b.h / 2) === WATER;
    if (b.climbing) { if (!onLadder && !(k.down && below === LADDER)) b.climbing = false; }
    else if ((k.up && onLadder && !b.jumping) || (k.down && (onLadder || below === LADDER))) { b.climbing = true; b.jumping = false; }
    var want = (k.right ? 1 : 0) - (k.left ? 1 : 0), top = f.run * s * (b.climbing ? 0.5 : b.swimming ? 0.7 : 1);
    if (want) b.face = want;
    b.vx = approach(b.vx, want * top, (want ? f.accel : f.friction) * s * (b.ground || b.climbing ? 1 : f.air) * dt);
    b.coyote = b.ground || b.climbing ? f.coyote : Math.max(0, b.coyote - dt);
    if (b.buffer > 0 && b.ground && k.down && below === ONEWAY) { b.drop = 0.2; b.buffer = 0; b.coyote = 0; b.ground = false; }
    else if (b.buffer > 0 && b.swimming) { b.vy = -f.swim * s; b.buffer = 0; b.jumping = false; b.climbing = false; }
    else if (b.buffer > 0 && b.coyote > 0) { b.vy = -f.jump * s; b.jumping = true; b.climbing = false; b.buffer = 0; b.coyote = 0; b.ground = false; }
    if (!k.jump && b.jumping && b.vy < 0) { b.vy *= f.cut; b.jumping = false; }      // letting go early makes a lower jump
    if (b.climbing) b.vy = ((k.down ? 1 : 0) - (k.up ? 1 : 0)) * f.climb * s;
    else if (b.swimming) b.vy = Math.min(f.sink * s, b.vy + f.gravity * s * 0.35 * dt);
    else b.vy = Math.min(f.fall * s, b.vy + f.gravity * s * dt);
    if (moveX(p, b, b.vx * dt)) b.vx = 0;
    var down = b.vy > 0, hit = moveY(p, b, b.vy * dt, !b.climbing && b.drop <= 0);
    if (hit) { b.vy = 0; if (down) { b.jumping = false; b.climbing = false; } }
    b.ground = hit && down;
  }
  function moveTop(p, k, dt) {
    var b = p.player, f = p.feel, s = p.size / 16;
    b.swimming = under(p, b.x + b.w / 2, b.y + b.h / 2) === WATER;
    var dx = (k.right ? 1 : 0) - (k.left ? 1 : 0), dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
    if (dx) b.face = dx;
    if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
    var top = f.walk * s * (b.swimming ? 0.5 : 1);
    b.vx = approach(b.vx, dx * top, f.friction * s * dt); b.vy = approach(b.vy, dy * top, f.friction * s * dt);
    if (moveX(p, b, b.vx * dt)) b.vx = 0;
    if (moveY(p, b, b.vy * dt, false)) b.vy = 0;
  }
  /** One step of the game. Returns what happened, for sounds: jump, coin, stomp, hurt, back, door. game.state is 'playing', 'dead' or 'won'. */
  function step(p, k, dt) {
    var out = [], b = p.player, T = p.size, s = T / 16;
    if (p.state === 'won') return out;
    if (p.state === 'dead') {
      p.wait -= dt;
      if (p.wait <= 0) { Object.assign(b, { x: p.start.x, y: p.start.y, vx: 0, vy: 0, ground: false, climbing: false, swimming: false, coyote: 0, buffer: 0, jumping: false, held: true, drop: 0 }); p.state = 'playing'; out.push('back'); }
      return out;
    }
    p.time += dt;
    var flying = b.jumping, falling = b.vy;
    if (p.level.mode === 'topdown') moveTop(p, k, dt); else moveSide(p, k, dt);
    if (b.jumping && !flying) out.push('jump');
    // Tiles the body touches. Things that hurt use a smaller box, so a near miss is a miss.
    var hurt = p.level.mode === 'platformer' && b.y > p.h * T + T;
    for (var ty = Math.floor(b.y / T); ty <= Math.floor((b.y + b.h - 0.001) / T); ty++) for (var tx = Math.floor(b.x / T); tx <= Math.floor((b.x + b.w - 0.001) / T); tx++) {
      var kind = cell(p, tx, ty);
      if (kind === COIN) { p.kind[ty * p.w + tx] = 0; p.taken.add(ty * p.w + tx); p.got++; out.push('coin'); }
      if (kind === HAZARD && overlap({ x: b.x + 2 * s, y: b.y + 3 * s, w: b.w - 4 * s, h: b.h - 4 * s }, { x: tx * T + s, y: ty * T + 3 * s, w: T - 2 * s, h: T - 5 * s })) hurt = true;
    }
    p.coins.forEach(function (c) { if (!c.gone && overlap(b, c)) { c.gone = true; p.got++; out.push('coin'); } });
    p.foes.forEach(function (e) {
      if (e.gone) return;
      if (e.vertical) { if (moveY(p, e, e.speed * dt, false)) e.speed = -e.speed; if (e.y < 0) { e.y = 0; e.speed = Math.abs(e.speed); } if (e.y + e.h > p.h * T) { e.y = p.h * T - e.h; e.speed = -Math.abs(e.speed); } }
      else {
        var edge = e.speed < 0 ? e.x + e.speed * dt : e.x + e.w + e.speed * dt, floor = under(p, edge, e.y + e.h + 2);
        if ((e.walks && floor !== SOLID && floor !== ONEWAY) || moveX(p, e, e.speed * dt)) e.speed = -e.speed;
      }
      if (overlap(b, e)) {
        if (p.level.mode === 'platformer' && falling > 0 && b.y + b.h - e.y < 9 * s) { e.gone = true; b.vy = -p.feel.bounce * s; b.jumping = false; b.ground = false; out.push('stomp'); }
        else hurt = true;
      }
    });
    p.sign = '';
    p.signs.forEach(function (g) { if (overlap(b, g)) p.sign = String(g.object.props.text === undefined ? '' : g.object.props.text); });
    if (hurt) { p.state = 'dead'; p.wait = 0.7; p.falls++; p.sign = ''; out.push('hurt'); return out; }
    for (var i = 0; i < p.doors.length; i++) {
      var d = p.doors[i]; if (!overlap(b, { x: d.x + T / 4, y: d.y, w: T / 2, h: d.h })) continue;
      var need = (typeof d.object.props.coins === 'number' ? d.object.props.coins : 0) - p.got;
      if (need > 0) p.sign = need + (need === 1 ? ' more coin opens this door' : ' more coins open this door');
      else { p.state = 'won'; p.exit = String(d.object.props.to === undefined ? '' : d.object.props.to); out.push('door'); return out; }
    }
    return out;
  }
  /** The part of the level to show, w by h pixels with the player in the middle, kept inside the map. */
  function camera(p, w, h) {
    var b = p.player;
    function at(c, v, m) { return m <= v ? (m - v) / 2 : Math.max(0, Math.min(m - v, c - v / 2)); }
    return { x: at(b.x + b.w / 2, w, p.w * p.size), y: at(b.y + b.h / 2, h, p.h * p.size), w: w, h: h };
  }
  root.LevelKit = { version: 1, FEEL: FEEL, KINDS: KINDS, load: load, parse: parse, picture: picture, draw: draw, tileAt: tileAt, kindAt: kindAt, solidAt: solidAt, objects: objects, play: play, step: step, camera: camera };
})(typeof window === 'undefined' ? globalThis : window);
