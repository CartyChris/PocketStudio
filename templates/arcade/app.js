(function () {
  'use strict';

  var W = 360, H = 480, BEST_KEY = 'stardodge.best.v1';
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  var ui = {
    score: document.getElementById('score'),
    lives: document.getElementById('lives'),
    best: document.getElementById('best'),
    overlay: document.getElementById('overlay'),
    title: document.querySelector('#overlay h1'),
    msg: document.getElementById('msg'),
    start: document.getElementById('start'),
    pause: document.getElementById('pause'),
    left: document.getElementById('left'),
    right: document.getElementById('right')
  };

  var state = 'ready';            // ready | playing | paused | over
  var best = loadBest();
  var score = 0, lives = 3, level = 1;
  var player = { x: W / 2, y: H - 46, w: 46, h: 20, speed: 320 };
  var hazards = [], stars = [], bursts = [];
  var spawnHazardIn = 0, spawnStarIn = 0, hitFlash = 0;
  var keyDir = 0, holdDir = 0, pointerX = null;
  var bgStars = [];
  for (var i = 0; i < 48; i++) {
    bgStars.push({ x: Math.random() * W, y: Math.random() * H, s: 10 + Math.random() * 40, r: 0.4 + Math.random() * 1.2 });
  }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function loadBest() {
    try {
      var v = parseInt(localStorage.getItem(BEST_KEY), 10);
      return isFinite(v) && v > 0 ? v : 0;
    } catch (e) { return 0; }
  }
  function saveBest() {
    try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {}
  }

  function reset() {
    score = 0; lives = 3; level = 1;
    player.x = W / 2;
    hazards = []; stars = []; bursts = [];
    spawnHazardIn = 0.8; spawnStarIn = 0.5; hitFlash = 0;
  }

  function showOverlay(title, msg, button) {
    ui.title.textContent = title;
    ui.msg.textContent = msg;
    ui.start.textContent = button;
    ui.overlay.hidden = false;
  }
  function hideOverlay() { ui.overlay.hidden = true; }
  function setState(s) { state = s; updateHud(); }
  function updateHud() {
    ui.score.textContent = String(score);
    ui.lives.textContent = String(lives);
    ui.best.textContent = String(best);
    ui.pause.textContent = state === 'paused' ? 'Resume' : 'Pause';
    ui.pause.disabled = state === 'ready' || state === 'over';
  }

  function start() {
    reset();
    setState('playing');
    hideOverlay();
  }
  function togglePause() {
    if (state === 'playing') {
      setState('paused');
      showOverlay('Paused', 'Take a breath. Resume when you are ready.', 'Resume');
    } else if (state === 'paused') {
      setState('playing');
      hideOverlay();
    }
  }
  function gameOver() {
    var newBest = score > 0 && score > best;
    if (newBest) { best = score; saveBest(); }
    setState('over');
    showOverlay('Game over', 'Score ' + score + (newBest ? ' — new best!' : '.') + ' Play again?', 'Play again');
  }

  function hitsPlayer(x, y, r) {
    var left = player.x - player.w / 2, right = player.x + player.w / 2;
    var top = player.y - player.h / 2, bottom = player.y + player.h / 2;
    var nx = Math.max(left, Math.min(x, right));
    var ny = Math.max(top, Math.min(y, bottom));
    var dx = x - nx, dy = y - ny;
    return dx * dx + dy * dy <= r * r;
  }
  function burst(x, y, color, count) {
    for (var i = 0; i < count; i++) {
      var a = rand(0, Math.PI * 2), sp = rand(60, 200);
      bursts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: rand(0.3, 0.6), color: color });
    }
  }

  function update(dt) {
    level = 1 + Math.floor(score / 120);

    // Movement: drag target wins, then held buttons and keys.
    if (pointerX !== null) {
      var dx = pointerX - player.x;
      var step = player.speed * dt;
      player.x += Math.max(-step, Math.min(step, dx));
    } else {
      player.x += (keyDir + holdDir) * player.speed * dt;
    }
    player.x = Math.max(player.w / 2, Math.min(W - player.w / 2, player.x));

    // Spawning gets faster as the level rises.
    spawnHazardIn -= dt;
    if (spawnHazardIn <= 0) {
      hazards.push({ x: rand(16, W - 16), y: -18, r: rand(9, 15), v: 130 + level * 16 + rand(0, 60), rot: 0 });
      spawnHazardIn = Math.max(0.28, 1.05 - level * 0.07) * rand(0.7, 1.3);
    }
    spawnStarIn -= dt;
    if (spawnStarIn <= 0) {
      stars.push({ x: rand(18, W - 18), y: -16, v: 110 + level * 10 + rand(0, 40), spin: rand(0, 6) });
      spawnStarIn = rand(0.9, 1.6);
    }

    for (var i = hazards.length - 1; i >= 0; i--) {
      var h = hazards[i];
      h.y += h.v * dt;
      h.rot += dt * 3;
      if (hitsPlayer(h.x, h.y, h.r)) {
        hazards.splice(i, 1);
        lives -= 1;
        hitFlash = 0.5;
        burst(h.x, h.y, '#fb7185', 14);
        updateHud();
        if (lives <= 0) { gameOver(); return; }
        continue;
      }
      if (h.y - h.r > H) hazards.splice(i, 1);
    }

    for (var j = stars.length - 1; j >= 0; j--) {
      var s = stars[j];
      s.y += s.v * dt;
      s.spin += dt * 4;
      if (hitsPlayer(s.x, s.y, 10)) {
        stars.splice(j, 1);
        score += 10;
        burst(s.x, s.y, '#fbbf24', 10);
        updateHud();
        continue;
      }
      if (s.y - 12 > H) stars.splice(j, 1);
    }

    for (var k = bursts.length - 1; k >= 0; k--) {
      var b = bursts[k];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 260 * dt;
      if (b.life <= 0) bursts.splice(k, 1);
    }

    bgStars.forEach(function (st) {
      st.y += st.s * dt;
      if (st.y > H) { st.y = 0; st.x = Math.random() * W; }
    });
    hitFlash = Math.max(0, hitFlash - dt);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1020');
    g.addColorStop(1, '#170e2b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(200,215,255,.7)';
    bgStars.forEach(function (st) {
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    });

    // Player ship (blinks when hit).
    var blink = hitFlash > 0 && Math.floor(hitFlash * 20) % 2 === 0;
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.shadowColor = blink ? '#fb7185' : '#5eead4';
    ctx.shadowBlur = 16;
    ctx.fillStyle = blink ? '#fb7185' : '#5eead4';
    ctx.beginPath();
    ctx.moveTo(0, -player.h / 2 - 6);
    ctx.lineTo(player.w / 2, player.h / 2);
    ctx.lineTo(-player.w / 2, player.h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    hazards.forEach(function (h) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.rot);
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.moveTo(0, -h.r); ctx.lineTo(h.r, 0); ctx.lineTo(0, h.r); ctx.lineTo(-h.r, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });

    stars.forEach(function (s) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.spin);
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      for (var p = 0; p < 10; p++) {
        var r = p % 2 === 0 ? 10 : 4.5;
        var a = -Math.PI / 2 + (p * Math.PI) / 5;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });

    bursts.forEach(function (b) {
      ctx.globalAlpha = Math.max(0, b.life / 0.6);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function bindHold(btn, dir) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      holdDir = dir;
      btn.classList.add('active');
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
      if (state === 'ready' || state === 'over') start();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
      btn.addEventListener(type, function () {
        if (holdDir === dir) holdDir = 0;
        btn.classList.remove('active');
      });
    });
  }

  function toLogicalX(e) {
    var r = canvas.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * W;
  }
  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    if (state === 'ready' || state === 'over') start();
    if (state === 'playing') pointerX = toLogicalX(e);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (pointerX !== null && state === 'playing') pointerX = toLogicalX(e);
  });
  function endPointer() { pointerX = null; }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keyDir = -1; e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keyDir = 1; e.preventDefault(); }
    else if (k === ' ' || k === 'p' || k === 'P') {
      e.preventDefault();
      if (state === 'playing' || state === 'paused') togglePause();
      else start();
    } else if (k === 'Enter' && (state === 'ready' || state === 'over')) {
      start();
    }
  });
  document.addEventListener('keyup', function (e) {
    var k = e.key;
    if ((k === 'ArrowLeft' || k === 'a' || k === 'A') && keyDir === -1) keyDir = 0;
    if ((k === 'ArrowRight' || k === 'd' || k === 'D') && keyDir === 1) keyDir = 0;
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && state === 'playing') togglePause();
  });

  ui.start.addEventListener('click', function () {
    if (state === 'paused') togglePause();
    else start();
  });
  ui.pause.addEventListener('click', togglePause);
  bindHold(ui.left, -1);
  bindHold(ui.right, 1);

  var last = 0;
  function frame(now) {
    var dt = last ? Math.min(0.033, (now - last) / 1000) : 0;
    last = now;
    if (state === 'playing') update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  reset();
  setState('ready');
  showOverlay('Star Dodge', 'Catch the stars. Avoid the red diamonds. You have three lives.', 'Start');
  requestAnimationFrame(frame);
})();
