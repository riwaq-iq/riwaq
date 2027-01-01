/* Riwaq v133 — browser port of the supplied Python ASCII fireworks scene.
   The scene is drawn on Canvas so it can use the signed-in user's name at runtime. */
(() => {
  'use strict';
  const W = 720, H = 740, LOOP = 17.8;
  const GOLD = '#ffd18a', WARM = '#fff2d5';
  const COLORS = ['#ff294d', '#29d9ff', '#40ff78', '#c47bff', '#ffc247', '#ff55bd', '#547aff'];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const seeded = (seed) => { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; };

  function textPoints(text, y, fontSize, maxWidth, seed) {
    const source = document.createElement('canvas');
    source.width = W; source.height = 150;
    const c = source.getContext('2d', { willReadFrequently: true });
    const isArabic = /[\u0600-\u06ff]/.test(text);
    c.clearRect(0, 0, W, 150);
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.direction = isArabic ? 'rtl' : 'ltr';
    let size = fontSize;
    c.font = `900 ${size}px Impact, "Arial Black", system-ui, sans-serif`;
    while (c.measureText(text).width > maxWidth && size > 18) {
      size -= 2; c.font = `900 ${size}px Impact, "Arial Black", system-ui, sans-serif`;
    }
    c.fillText(text, W / 2, 75);
    const data = c.getImageData(0, 0, W, 150).data;
    const points = [], random = seeded(seed);
    for (let py = 8; py < 142; py += 5) {
      for (let px = 5; px < W - 5; px += 5) {
        if (data[(py * W + px) * 4 + 3] > 130 && random() > .12) points.push({ x: px, y: py - 75 + y, q: random(), a: random() * Math.PI * 2 });
      }
    }
    if (points.length > 250) {
      const stride = Math.ceil(points.length / 250);
      return points.filter((_, index) => index % stride === 0);
    }
    return points;
  }

  function makeScene(name) {
    const random = seeded(2027);
    const stars = Array.from({ length: 190 }, () => ({ x: random() * W, y: random() * 600, p: random() * 6.28, a: .08 + random() * .32 }));
    const buildings = [];
    let x = -4;
    while (x < W) {
      const width = 16 + random() * 22;
      let height = 20 + random() * 52;
      if (Math.abs(x + width / 2 - 360) / 360 > .82) height += random() * 34;
      const windows = [];
      for (let yy = 640 - 4; yy > 640 - height; yy -= 6)
        for (let xx = x + 3; xx < x + width - 2; xx += 5)
          if (random() < .5) windows.push({ x: xx, y: yy, c: random() < .7 ? '#e8b95f' : '#82b9ef', a: .3 + random() * .6 });
      buildings.push({ x, width, height, windows }); x += width + 2;
    }
    const rain = Array.from({ length: 220 }, () => {
      const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 205;
      return { x: Math.cos(a) * r * 1.05, y: Math.sin(a) * r, q: random(), phase: random() * 6.28 };
    });
    const shells = [];
    const addShell = (sx, sy, delay, size, color, count = 36, life = 1.7) => {
      const dirs = Array.from({ length: count }, () => {
        const z = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
        return { x: r * Math.cos(a), y: z, phase: random() * 6.28 };
      });
      shells.push({ x: sx, y: sy, delay, size, color, dirs, life });
    };
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + .4, q = 35 + 75 * ((i * 5 % 8) / 8);
      addShell(360 + q * Math.cos(a), 345 + q * Math.sin(a), .55 + i * .12, 46, COLORS[i % COLORS.length]);
    }
    for (let i = 0; i < 24; i++) {
      const a = i * 2.39996, q = 200 * Math.sqrt((i + 3) / 27);
      addShell(360 + q * Math.cos(a), 345 + q * Math.sin(a), 1.7 + random() * 1.5, 38 + random() * 20, WARM, 52, 1.2);
    }
    const side = [[110,198,6.09,1],[610,198,6.95,0],[360,190,7.37,3],[82,345,7.8,2],[638,345,8.23,5],[215,192,8.65,4],[505,192,9.08,6],[360,190,9.51,5],[105,198,9.93,0],[615,198,9.93,1],[235,192,10.79,2],[485,192,10.79,3],[360,190,11.22,4],[82,345,11.64,1],[638,345,11.64,0]];
    side.forEach(([sx, sy, delay, color]) => addShell(sx, sy, delay, sy < 300 ? 54 : 44, COLORS[color], 36, 1.7));
    return {
      stars, buildings, rain, shells,
      title: textPoints('2027', 345, 210, 470, 11),
      happy: textPoints('HAPPY NEW YEAR', 500, 65, 650, 12),
      user: textPoints(name || 'RIWAQ STUDENT', 585, 47, 610, 13),
      bridge: Array.from({ length: 145 }, (_, i) => ({ x: i * 5, u: (i * 5 - 360) / 210 })),
    };
  }

  function mount(canvas, rawName) {
    if (!(canvas instanceof HTMLCanvasElement)) return () => {};
    const name = String(rawName || 'RIWAQ STUDENT').trim().slice(0, 48);
    const scene = makeScene(name);
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) return () => {};
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let frame = 0, stopped = false, started = performance.now(), last = 0;
    const glyphs = ['*', '+', '.', ':', 'o', 'x'];

    function particle(x, y, color, alpha = 1, size = 8, glyph = '+', glow = 8) {
      if (alpha <= .015) return;
      ctx.globalAlpha = clamp(alpha); ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = glow;
      ctx.font = `700 ${size}px "Cascadia Mono", Consolas, monospace`;
      ctx.fillText(glyph, x, y);
    }
    function drawCity(t) {
      for (const star of scene.stars) {
        const a = star.a * (.6 + .4 * Math.sin(t * 2 + star.p));
        particle(star.x, star.y, '#b9d7ff', a, 7, '.', 0);
      }
      for (const b of scene.buildings) {
        ctx.fillStyle = 'rgba(12,18,34,.92)'; ctx.fillRect(b.x, 640 - b.height, b.width, b.height);
        for (const w of b.windows) particle(w.x, w.y, w.c, w.a * (.8 + .2 * Math.sin(t * 3 + w.x)), 7, '.', 0);
      }
      ctx.strokeStyle = 'rgba(105,160,220,.66)'; ctx.lineWidth = 1.4;
      [150, 570].forEach(tx => {
        ctx.beginPath(); ctx.moveTo(tx - 5, 638); ctx.lineTo(tx - 5, 552); ctx.moveTo(tx + 5, 638); ctx.lineTo(tx + 5, 552); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(tx - 12, 552); ctx.lineTo(tx, 545); ctx.lineTo(tx + 12, 552); ctx.stroke();
      });
      ctx.beginPath();
      for (let i = 0; i < scene.bridge.length; i++) {
        const p = scene.bridge[i], sag = 14 + 72 * p.u * p.u;
        if (Math.abs(p.u) <= 1) { if (!i) ctx.moveTo(p.x, 640 - sag); else ctx.lineTo(p.x, 640 - sag); }
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(93,145,204,.55)'; ctx.fillRect(0, 640, W, 2);
    }
    function drawRocket(t) {
      const progress = (t - 2.4) / 1.2;
      if (progress < 0 || progress > 1.03) return;
      const y0 = 634, y1 = 345;
      const pos = (u) => y0 + (y1 - y0) * (1 - Math.pow(1 - clamp(u), 1.35));
      for (let i = 45; i >= 0; i--) {
        const k = i / 46, u = progress - i * .0042;
        const wobble = Math.sin(t * 30 + i * 1.7) * k * 5;
        particle(360 + wobble, pos(u) + k * 34, k > .55 ? '#ff8a32' : '#fff1cf', (1 - k) ** 1.4 * 1.8, 8, glyphs[i % glyphs.length], 10);
      }
      particle(360, pos(progress), '#fff', 1, 14, '*', 22);
    }
    function drawCentralBurst(age) {
      const spread = 1 - Math.exp(-1.7 * age);
      const life = 1 - ease((age - 1.5) / 1.3);
      if (life <= 0) return;
      for (let i = 0; i < 120; i++) {
        const a = i * 2.399963 + age * .35, z = ((i % 31) / 31) * 2 - 1;
        const r = Math.sqrt(1 - z * z), dist = (30 + (i % 17) * 11) * spread;
        const x = 360 + Math.cos(a) * r * dist, y = 345 + Math.sin(a) * r * dist + age * age * 5;
        particle(x, y, i % 7 === 0 ? '#fff' : COLORS[i % COLORS.length], life * (.65 + .35 * Math.sin(tick * 14 + i)), i % 7 === 0 ? 12 : 8, glyphs[i % glyphs.length], 14);
      }
    }
    function drawShells(age) {
      for (const shell of scene.shells) {
        const dt = age - shell.delay;
        if (dt <= 0 || dt > shell.life) continue;
        const spread = 1 - Math.exp(-3.2 * dt), fade = 1 - ease((dt - shell.life * .45) / (shell.life * .55));
        shell.dirs.forEach((dir, i) => {
          const x = shell.x + dir.x * shell.size * spread * (.8 + .2 * Math.sin(i * 1.7)) * (1 - .12 * (i % 7));
          const y = shell.y + dir.y * shell.size * spread + 16 * dt * dt;
          particle(x, y, shell.color, fade * (.62 + .38 * Math.sin(tick * 22 + dir.phase)), 8, glyphs[i % glyphs.length], 11);
        });
      }
    }
    function drawRain(age) {
      const a = age - 2.6;
      if (a <= -1.2) return;
      scene.rain.forEach((p, i) => {
        const on = ease((a + 1.2) / 1.3 - p.q * .3);
        const off = 1 - ease((a - 1.9 - p.phase * .12) / .9);
        const fall = (Math.max(a + .6, 0) - (1 - Math.exp(-.9 * Math.max(a + .6, 0))) / .9) * (62 + 26 * p.q);
        const x = 360 + p.x * (1 + .05 * Math.max(a, 0)), y = 345 + p.y + fall;
        if (y < 632) for (let j = 0; j < 3; j++) particle(x, y - j * 5, j ? '#f7ad43' : '#fff0c7', on * off * (1 - j / 6) * (.6 + .4 * Math.sin(tick * 13 + p.phase)), j ? 7 : 9, j ? '|' : '*', 8);
      });
    }
    function drawText(points, start, color, t, seed) {
      const dt = t - start;
      if (dt <= 0) return;
      points.forEach((p, i) => {
        const g = ease((dt - p.q * .35) / .75);
        const angle = p.a + i * .17;
        const sx = p.x + Math.cos(angle) * (seed === 11 ? 230 : 80);
        const sy = seed === 11 ? 395 + Math.sin(angle) * 190 : 400 + p.q * 110;
        const curl = Math.sin(g * Math.PI) * 26;
        const x = sx + (p.x - sx) * g + Math.cos(angle) * curl;
        const y = sy + (p.y - sy) * g + Math.sin(angle) * curl;
        const wave = Math.exp(-Math.pow((p.x - ((dt * 420) % 1500 - 150)) / 45, 2)) * .9;
        const flicker = .82 + .18 * Math.sin(t * 9 + p.a);
        particle(x, y, color, (.35 + .65 * g) * flicker * (1 + wave) * ease(dt / .25), seed === 11 ? 9 : 8, glyphs[(i + Math.floor(t * 5)) % glyphs.length], 9);
      });
    }
    let tick = 0;
    function draw(t) {
      tick = t;
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#05070e'); sky.addColorStop(.78, '#080c18'); sky.addColorStop(1, '#101a2b');
      ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      drawCity(t); drawRocket(t);
      if (t >= 3.6) {
        const age = t - 3.6;
        const flash = Math.exp(-age * 7);
        if (flash > .02) { const glow = ctx.createRadialGradient(360,345,0,360,345,230); glow.addColorStop(0,`rgba(255,239,198,${flash * .85})`); glow.addColorStop(1,'rgba(255,190,80,0)'); ctx.fillStyle=glow; ctx.fillRect(100,85,520,520); }
        drawCentralBurst(age); drawShells(age); drawRain(age);
        drawText(scene.title, 8.7, GOLD, t, 11);
        drawText(scene.happy, 10.4, WARM, t, 12);
        drawText(scene.user, 11.2, '#ffd98f', t, 13);
      }
      // Water reflection under the skyline.
      ctx.save(); ctx.beginPath(); ctx.rect(0, 648, W, H - 648); ctx.clip();
      for (let y = 654; y < H; y += 7) {
        for (let x = 4; x < W; x += 9) {
          const glow = Math.max(0, Math.sin(t * 3.2 + x * .05 + y * .03));
          const alpha = .08 + glow * .22;
          ctx.fillStyle = `rgba(${Math.round(80 + glow * 150)},${Math.round(95 + glow * 100)},${Math.round(145 + glow * 70)},${alpha})`;
          ctx.fillRect(x + Math.sin(t + y) * 2, y, 2 + glow * 3, 1.5);
        }
      }
      ctx.restore();
      const fade = 1 - ease((t - 16.7) / 1.1);
      if (fade < 1) { ctx.fillStyle = `rgba(5,7,14,${1 - fade})`; ctx.fillRect(0, 0, W, H); }
    }
    function loop(now) {
      if (stopped) return;
      if (document.hidden) { frame = requestAnimationFrame(loop); return; }
      if (reduced) { draw(12.2); return; }
      const t = ((now - started) / 1000) % LOOP;
      last = t;
      draw(t); frame = requestAnimationFrame(loop);
    }
    const onVisibility = () => { if (!document.hidden && !stopped && !reduced) { started = performance.now() - last * 1000; } };
    document.addEventListener('visibilitychange', onVisibility);
    frame = requestAnimationFrame(loop);
    return () => { stopped = true; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', onVisibility); };
  }
  window.RiwaqNewYearScene = Object.freeze({ mount });
})();
