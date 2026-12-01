/* Small World - a little island explorer.
   Everything (world, art, sound) is generated in code: no external assets. */
'use strict';
(function () {
  // ================= constants =================
  var TILE = 32, W = 72, H = 72, CH = 8, SEED = 20261202, DAY = 300, TAU = Math.PI * 2;
  var DEEP = 0, SHALLOW = 1, SAND = 2, GRASS = 3, PATH = 4, ROCK = 5, CRACK = 6;
  var O_TREE = 1, O_HOUSE = 2, O_FOUNTAIN = 3, O_NPC = 4, O_LAMP = 5;
  var SAVE_KEY = 'smallworld_save_v1';
  var DIRS4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  // ================= helpers =================
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y) {
    var h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function makeNoise(seed) {
    var r = mulberry32(seed), N = 64, g = new Float32Array(N * N);
    for (var i = 0; i < N * N; i++) g[i] = r();
    return function (x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      var sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      var a = g[(yi & 63) * N + (xi & 63)], b = g[(yi & 63) * N + ((xi + 1) & 63)];
      var c = g[((yi + 1) & 63) * N + (xi & 63)], d = g[((yi + 1) & 63) * N + ((xi + 1) & 63)];
      var top = a + (b - a) * sx, bot = c + (d - c) * sx;
      return top + (bot - top) * sy;
    };
  }
  function fbm(n, x, y, oct) {
    var s = 0, a = 1, f = 1, t = 0;
    for (var i = 0; i < oct; i++) { s += a * n(x * f, y * f); t += a; a *= 0.5; f *= 2.03; }
    return s / t;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function shuffle(a, rng) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }
  function mix(h1, h2, t) {
    var a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16);
    var r = (a >> 16) + ((b >> 16) - (a >> 16)) * t, g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t,
      bl = (a & 255) + ((b & 255) - (a & 255)) * t;
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (bl | 0) + ')';
  }
  function isWater(t) { return t === DEEP || t === SHALLOW; }
  function isRock(t) { return t === ROCK || t === CRACK; }

  // ================= world generation =================
  function genWorld(seed) {
    var rng = mulberry32(seed);
    var nH = makeNoise(seed ^ 0x1234), nM = makeNoise(seed ^ 0x9876);
    var tile = new Uint8Array(W * H), obj = new Uint8Array(W * H), decor = new Uint8Array(W * H);
    function id(x, y) { return y * W + x; }
    function inb(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }
    var x, y, i, j, k;

    // --- terrain ---
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      var nx = (x + 0.5) / W * 2 - 1, ny = (y + 0.5) / H * 2 - 1;
      var e = fbm(nH, x * 0.07, y * 0.07, 4) + 0.36 - 0.72 * (nx * nx + ny * ny);
      if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3) e = 0;
      var t = e < 0.30 ? DEEP : e < 0.37 ? SHALLOW : e < 0.42 ? SAND : e < 0.86 ? GRASS : ROCK;
      k = id(x, y); tile[k] = t;
      if (t === GRASS) {
        var m = fbm(nM, x * 0.09 + 31, y * 0.09 + 17, 3), r = rng();
        if ((m > 0.56 && r < 0.6) || r < 0.025) obj[k] = O_TREE;
        else if (rng() < 0.07) decor[k] = 1 + Math.floor(rng() * 3);
      }
    }

    // --- village ---
    var cxm = W >> 1, cym = H >> 1, vx = cxm, vy = cym, best = -1e9;
    for (y = cym - 8; y <= cym + 8; y++) for (x = cxm - 8; x <= cxm + 8; x++) {
      var land = 0;
      for (j = -7; j <= 7; j++) for (i = -8; i <= 8; i++) if (tile[id(x + i, y + j)] >= SAND) land++;
      var sc = land - Math.hypot(x - cxm, y - cym) * 2;
      if (sc > best) { best = sc; vx = x; vy = y; }
    }
    for (j = -6; j <= 6; j++) for (i = -8; i <= 8; i++) { k = id(vx + i, vy + j); tile[k] = GRASS; obj[k] = 0; decor[k] = 0; }
    var plaza = { x0: vx - 3, x1: vx + 3, y0: vy - 2, y1: vy + 3 };
    for (y = plaza.y0; y <= plaza.y1; y++) for (x = plaza.x0; x <= plaza.x1; x++) tile[id(x, y)] = PATH;
    obj[id(vx - 1, vy - 1)] = obj[id(vx, vy - 1)] = obj[id(vx - 1, vy)] = obj[id(vx, vy)] = O_FOUNTAIN;
    var houses = [{ x: vx - 6, y: vy - 5, c: 0 }, { x: vx + 3, y: vy - 5, c: 1 }, { x: vx - 7, y: vy + 2, c: 2 }, { x: vx + 4, y: vy + 2, c: 3 }];
    houses.forEach(function (hs) { for (var b = 0; b < 2; b++) for (var a = 0; a < 3; a++) obj[id(hs.x + a, hs.y + b)] = O_HOUSE; });
    function setPath(x, y) {
      if (!inb(x, y)) return;
      var k = id(x, y), o = obj[k];
      if (o === O_HOUSE || o === O_FOUNTAIN || o === O_LAMP || o === O_NPC) return;
      if (tile[k] === GRASS || tile[k] === ROCK) { tile[k] = PATH; if (o === O_TREE) obj[k] = 0; decor[k] = 0; }
    }
    houses.forEach(function (hs) {
      var x = hs.x + 1, y = hs.y + 2, tx = clamp(x, plaza.x0, plaza.x1), ty = clamp(y, plaza.y0, plaza.y1);
      setPath(x, y);
      while (x !== tx) { x += Math.sign(tx - x); setPath(x, y); }
      while (y !== ty) { y += Math.sign(ty - y); setPath(x, y); }
    });
    var lamps = [{ x: vx - 2, y: vy - 2 }, { x: vx + 2, y: vy + 3 }];
    lamps.forEach(function (l) { obj[id(l.x, l.y)] = O_LAMP; });
    // roads leaving the village
    function road(sx, sy, dx, dy) {
      var x = sx, y = sy;
      for (var s = 0; s < 40; s++) {
        x += dx; y += dy;
        if (!inb(x, y)) break;
        var t = tile[id(x, y)];
        if (t === DEEP || t === SHALLOW || t === SAND) break;
        setPath(x, y);
        if (s > 3 && rng() < 0.18) {
          var px = dy !== 0 ? (rng() < 0.5 ? -1 : 1) : 0, py = dx !== 0 ? (rng() < 0.5 ? -1 : 1) : 0;
          if (inb(x + px, y + py)) { var t2 = tile[id(x + px, y + py)]; if (t2 === GRASS || t2 === ROCK || t2 === PATH) { setPath(x + px, y + py); x += px; y += py; } }
        }
      }
    }
    road(vx, vy - 2, 0, -1); road(vx, vy + 3, 0, 1); road(vx - 3, vy, -1, 0); road(vx + 3, vy, 1, 0);

    var npcs = [
      { id: 'elder', name: 'Elder', x: vx + 2, y: vy - 1 },
      { id: 'merchant', name: 'Merchant', x: vx - 3, y: vy + 1 },
      { id: 'kid', name: 'Kid', x: vx + 2, y: vy + 2 }
    ];
    npcs.forEach(function (n) { obj[id(n.x, n.y)] = O_NPC; });
    var start = { x: vx, y: vy + 2 };

    function walkable(k, boots, crack) {
      if (obj[k]) return false;
      var t = tile[k];
      return t === SAND || t === GRASS || t === PATH || (boots && t === SHALLOW) || (crack && t === CRACK);
    }
    function bfs(boots, crack) {
      var seen = new Uint8Array(W * H), q = new Int32Array(W * H), h = 0, tl = 0, s = id(start.x, start.y);
      seen[s] = 1; q[tl++] = s;
      while (h < tl) {
        var kk = q[h++], x = kk % W, y = (kk / W) | 0;
        for (var d = 0; d < 4; d++) {
          var nx = x + DIRS4[d][0], ny = y + DIRS4[d][1];
          if (!inb(nx, ny)) continue;
          var nk = id(nx, ny);
          if (seen[nk] || !walkable(nk, boots, crack)) continue;
          seen[nk] = 1; q[tl++] = nk;
        }
      }
      return seen;
    }
    var reach0 = bfs(false, false);
    function dV(x, y) { return Math.hypot(x - vx, y - vy); }

    // --- fisher on a beach ---
    var fisher = null, bd = 1e9;
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      k = id(x, y);
      if (!reach0[k] || tile[k] !== SAND || obj[k]) continue;
      var wet = false;
      for (i = 0; i < 4; i++) if (isWater(tile[id(x + DIRS4[i][0], y + DIRS4[i][1])])) wet = true;
      if (!wet || dV(x, y) < 9) continue;
      if (dV(x, y) < bd) { bd = dV(x, y); fisher = { x: x, y: y }; }
    }
    // --- miner by the rocks ---
    var miner = null; best = -1e9;
    for (y = 2; y < H - 2; y++) for (x = 2; x < W - 2; x++) {
      k = id(x, y);
      if (!reach0[k] || tile[k] !== GRASS || obj[k]) continue;
      var dd = dV(x, y);
      if (dd < 10 || (fisher && Math.hypot(x - fisher.x, y - fisher.y) < 8)) continue;
      var rc = 0;
      for (j = -1; j <= 1; j++) for (i = -1; i <= 1; i++) if (isRock(tile[id(x + i, y + j)])) rc++;
      if (rc < 2) continue;
      var s2 = rc * 2 - dd * 0.25;
      if (s2 > best) { best = s2; miner = { x: x, y: y }; }
    }
    if (!miner) {
      bd = 1e9;
      for (y = 2; y < H - 2; y++) for (x = 2; x < W - 2; x++) {
        k = id(x, y);
        if (!reach0[k] || tile[k] !== GRASS || obj[k]) continue;
        var d3 = Math.abs(dV(x, y) - 13);
        if (fisher && Math.hypot(x - fisher.x, y - fisher.y) < 8) continue;
        if (d3 < bd) { bd = d3; miner = { x: x, y: y }; }
      }
    }
    npcs.push({ id: 'fisher', name: 'Fisher', x: fisher.x, y: fisher.y });
    npcs.push({ id: 'miner', name: 'Miner', x: miner.x, y: miner.y });
    obj[id(fisher.x, fisher.y)] = O_NPC; obj[id(miner.x, miner.y)] = O_NPC;
    reach0 = bfs(false, false);

    // --- sealed cave ---
    var cave = null; best = -1e9;
    for (y = 6; y < H - 6; y++) for (x = 6; x < W - 6; x++) {
      if (!reach0[id(x, y)] || dV(x, y) < 12) continue;
      var ok = true;
      for (j = -3; j <= 3 && ok; j++) for (i = -3; i <= 3; i++) {
        k = id(x + i, y + j); var tt = tile[k];
        if (!(tt === GRASS || tt === SAND || tt === PATH) || (obj[k] && obj[k] !== O_TREE)) { ok = false; break; }
      }
      if (!ok) continue;
      if (npcs.some(function (n) { return Math.hypot(n.x - x, n.y - y) < 5; })) continue;
      var s3 = -Math.abs(Math.hypot(x - miner.x, y - miner.y) - 9) + rng() * 0.01;
      if (s3 > best) { best = s3; cave = { x: x, y: y }; }
    }
    for (j = -3; j <= 3; j++) for (i = -3; i <= 3; i++) {
      k = id(cave.x + i, cave.y + j);
      if (obj[k] === O_TREE) obj[k] = 0;
      decor[k] = 0;
      if (Math.abs(i) <= 2 && Math.abs(j) <= 2) tile[k] = Math.max(Math.abs(i), Math.abs(j)) === 2 ? ROCK : GRASS;
      else if (tile[k] === PATH) tile[k] = GRASS;
    }
    best = -1e9; var cd = DIRS4[0];
    DIRS4.forEach(function (d) { var dot = d[0] * (miner.x - cave.x) + d[1] * (miner.y - cave.y); if (dot > best) { best = dot; cd = d; } });
    cave.cx = cave.x + cd[0] * 2; cave.cy = cave.y + cd[1] * 2;
    tile[id(cave.cx, cave.cy)] = CRACK;
    reach0 = bfs(false, false);

    // --- little island off the coast ---
    var dirs8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    var islet = null;
    for (var di = 0; di < dirs8.length && !islet; di++) {
      var dx = dirs8[di][0], dy = dirs8[di][1], cx = vx, cy = vy, coast = null;
      for (var s = 0; s < 60; s++) {
        cx += dx; cy += dy;
        if (!inb(cx, cy)) break;
        if (isWater(tile[id(cx, cy)])) break;
        if (reach0[id(cx, cy)]) coast = { x: cx, y: cy };
      }
      if (!coast) continue;
      for (var dist = 7; dist <= 10 && !islet; dist++) {
        var ix = coast.x + Math.round(dx * dist * (dx && dy ? 0.75 : 1)), iy = coast.y + Math.round(dy * dist * (dx && dy ? 0.75 : 1));
        var good = true;
        for (j = -5; j <= 5 && good; j++) for (i = -5; i <= 5; i++) {
          if (i * i + j * j > 22) continue;
          var X = ix + i, Y = iy + j;
          if (X < 2 || Y < 2 || X >= W - 2 || Y >= H - 2 || !isWater(tile[id(X, Y)])) { good = false; break; }
        }
        if (good) islet = { x: ix, y: iy, coast: coast };
      }
    }
    if (islet) {
      for (j = -5; j <= 5; j++) for (i = -5; i <= 5; i++) {
        var rr = Math.sqrt(i * i + j * j); k = id(islet.x + i, islet.y + j);
        if (rr <= 1.5) tile[k] = GRASS; else if (rr <= 2.6) tile[k] = SAND; else if (rr <= 3.8 && tile[k] === DEEP) tile[k] = SHALLOW;
      }
      // 4-connected shallow walkway from the coast to the island
      var ax = islet.coast.x, ay = islet.coast.y, bx = islet.x, by = islet.y;
      var ddx = Math.abs(bx - ax), ddy = Math.abs(by - ay), sx = Math.sign(bx - ax), sy = Math.sign(by - ay), err = ddx - ddy;
      var carve = function (x, y) { var kk = id(x, y); if (tile[kk] === DEEP) tile[kk] = SHALLOW; else if (tile[kk] === ROCK) tile[kk] = SAND; if (obj[kk] === O_TREE) obj[kk] = 0; };
      carve(ax, ay);
      while (ax !== bx || ay !== by) {
        var e2 = 2 * err;
        if (e2 > -ddy) { err -= ddy; ax += sx; carve(ax, ay); }
        if (e2 < ddx) { err += ddx; ay += sy; carve(ax, ay); }
      }
      obj[id(islet.x + 1, islet.y - 1)] = O_TREE;
      var ang = Math.atan2(islet.y - vy, islet.x - vx);
      var names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
      islet.dirName = names[(Math.round(ang / (Math.PI / 4)) + 8) % 8];
    }
    reach0 = bfs(false, false);
    var reach1 = bfs(true, false), reachAll = bfs(true, true);

    // --- the sparkly tree ---
    var stree = null; best = -1e9;
    for (y = 2; y < H - 2; y++) for (x = 2; x < W - 2; x++) {
      if (obj[id(x, y)] !== O_TREE || dV(x, y) < 10) continue;
      var adj = false;
      for (i = 0; i < 4; i++) if (reach0[id(x + DIRS4[i][0], y + DIRS4[i][1])]) adj = true;
      if (!adj) continue;
      var tc = 0;
      for (j = -2; j <= 2; j++) for (i = -2; i <= 2; i++) if (obj[id(x + i, y + j)] === O_TREE) tc++;
      var s4 = tc + dV(x, y) * 0.15;
      if (s4 > best) { best = s4; stree = { x: x, y: y }; }
    }
    // --- buried treasure X ---
    var xmark = null; best = -1e9;
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      k = id(x, y);
      if (!reach0[k] || tile[k] !== SAND || obj[k]) continue;
      if (Math.hypot(x - fisher.x, y - fisher.y) < 8) continue;
      if (dV(x, y) > best) { best = dV(x, y); xmark = { x: x, y: y }; }
    }

    // --- collectibles ---
    var items = [], used = {};
    npcs.forEach(function (n) { for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) used[id(n.x + a, n.y + b)] = 1; });
    used[id(xmark.x, xmark.y)] = 1; used[id(start.x, start.y)] = 1; used[id(start.x - 1, start.y)] = 1;
    for (j = -3; j <= 3; j++) for (i = -3; i <= 3; i++) used[id(cave.x + i, cave.y + j)] = 1;
    function add(type, x, y, tag) { items.push({ id: items.length, type: type, x: x, y: y, tag: tag || null }); used[id(x, y)] = 1; }
    function spread(filter, n, minD) {
      var c = [];
      for (var yy = 1; yy < H - 1; yy++) for (var xx = 1; xx < W - 1; xx++) { var kk = id(xx, yy); if (!used[kk] && filter(xx, yy, kk)) c.push(kk); }
      shuffle(c, rng);
      var out = [];
      while (out.length < n && minD >= 1) {
        for (var q = 0; q < c.length && out.length < n; q++) {
          var kq = c[q]; if (used[kq]) continue;
          var px = kq % W, py = (kq / W) | 0;
          if (out.every(function (o) { var ox = o % W, oy = (o / W) | 0; return (ox - px) * (ox - px) + (oy - py) * (oy - py) >= minD * minD; })) { out.push(kq); used[kq] = 1; }
        }
        minD -= 1;
      }
      return out;
    }
    function treesAround(x, y) { var c = 0; for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) if (obj[id(x + a, y + b)] === O_TREE) c++; return c; }
    function inVillage(x, y) { return Math.abs(x - vx) <= 8 && Math.abs(y - vy) <= 6; }

    spread(function (x, y, k) { return reach0[k] && tile[k] === SAND && !obj[k]; }, 9, 6)
      .forEach(function (k) { add('shell', k % W, (k / W) | 0); });
    spread(function (x, y, k) { return reach0[k] && tile[k] === GRASS && !obj[k] && treesAround(x, y) >= 2 && dV(x, y) >= 6; }, 6, 5)
      .forEach(function (k) { add('mush', k % W, (k / W) | 0); });
    [houses[0], houses[1], houses[3]].forEach(function (hs) {
      var gx = hs.x + 1, gy = hs.y - 1, kk = id(gx, gy);
      if (reach0[kk] && !obj[kk] && !used[kk]) add('gem', gx, gy, 'hidden');
    });
    add('gem', cave.x - 1, cave.y - 1); add('gem', cave.x + 1, cave.y + 1);
    add('shard', cave.x, cave.y, 'cave');
    if (islet) {
      add('shard', islet.x, islet.y, 'islet');
      add('gem', islet.x - 2, islet.y); add('gem', islet.x + 2, islet.y + 1);
    }
    var gemsNow = items.filter(function (it) { return it.type === 'gem'; }).length;
    spread(function (x, y, k) { var t = tile[k]; return reach0[k] && !obj[k] && (t === GRASS || t === SAND || t === PATH) && !inVillage(x, y); }, 30 - gemsNow, 5)
      .forEach(function (k) { add('gem', k % W, (k / W) | 0); });

    var landTotal = 0;
    for (k = 0; k < W * H; k++) if (!isWater(tile[k])) landTotal++;

    return {
      tile: tile, obj: obj, decor: decor, vx: vx, vy: vy, houses: houses, lamps: lamps, npcs: npcs, items: items,
      cave: cave, islet: islet, stree: stree, xmark: xmark, start: start, reach0: reach0, reach1: reach1,
      reachAll: reachAll, landTotal: landTotal, isletDir: islet ? islet.dirName : 'east'
    };
  }

  var world = genWorld(SEED);

  // ================= game state =================
  var S;
  function freshState() {
    return {
      mode: 'title', px: world.start.x * TILE, py: world.start.y * TILE + 18, fx: 0, fy: -1, walk: 0,
      inv: { gem: 0, shell: 0, mush: 0, shard: 0 }, delivered: 0, boots: false, pickaxe: false,
      npc: { elder: 0, fisher: 0, miner: 0, merchant: 0, kid: 0 },
      found: { tree: false, islet: false, cave: false, dig: false, merchant: false },
      taken: {}, broken: false, dug: false, shaken: false, time: 0, won: false, hintIdx: 0,
      explored: new Uint8Array(W * H), tut: 9, muted: false, gemsTotal: 0
    };
  }
  S = freshState();
  var T = 0; // animation clock (seconds)

  function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
  function save() {
    if (S.mode === 'title') return;
    try {
      var ex = '';
      for (var i = 0; i < S.explored.length; i++) ex += S.explored[i] ? '1' : '0';
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1, px: S.px, py: S.py, inv: S.inv, delivered: S.delivered, boots: S.boots, pickaxe: S.pickaxe,
        npc: S.npc, found: S.found, taken: Object.keys(S.taken), broken: S.broken, dug: S.dug, shaken: S.shaken,
        time: S.time, won: S.won, hintIdx: S.hintIdx, explored: ex, muted: S.muted, gemsTotal: S.gemsTotal
      }));
    } catch (e) { /* storage unavailable */ }
  }
  window.saveGame = save;
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { }
    if (!raw) return false;
    try {
      var d = JSON.parse(raw), s = freshState();
      ['px', 'py', 'delivered', 'boots', 'pickaxe', 'broken', 'dug', 'shaken', 'time', 'won', 'hintIdx', 'muted', 'gemsTotal'].forEach(function (k) { if (d[k] !== undefined) s[k] = d[k]; });
      ['inv', 'npc', 'found'].forEach(function (k) { if (d[k]) for (var kk in d[k]) s[k][kk] = d[k][kk]; });
      (d.taken || []).forEach(function (t) { s.taken[t] = 1; });
      if (d.explored) for (var i = 0; i < d.explored.length && i < s.explored.length; i++) s.explored[i] = d.explored.charCodeAt(i) === 49 ? 1 : 0;
      s.tut = 0;
      S = s;
      applyWorldState();
      return true;
    } catch (e) { return false; }
  }
  function applyWorldState() {
    world.tile[world.cave.cy * W + world.cave.cx] = S.broken ? GRASS : CRACK;
    chunkCache.clear();
  }
  function newGame() {
    var muted = S.muted;
    S = freshState(); S.muted = muted; S.mode = 'play';
    applyWorldState();
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { }
    markExplored();
  }

  // ================= canvas & chunks =================
  var cv = document.getElementById('game'), ctx = cv.getContext('2d');
  var lightCv = document.createElement('canvas'), lctx = lightCv.getContext('2d');
  var cssW = 0, cssH = 0, dpr = 1, vs = 1, SC = 1, RF = 0;
  var chunkCache = new Map();
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = window.innerWidth; cssH = window.innerHeight;
    cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    vs = Math.max(0.8, Math.min(cssW, cssH) / (11 * TILE));
    SC = vs * dpr;
    var nRF = Math.min(2, SC);
    if (Math.abs(nRF - RF) > 0.01) { RF = nRF; chunkCache.clear(); }
    lightCv.width = cv.width; lightCv.height = cv.height;
  }

  function TT(x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? DEEP : world.tile[y * W + x]; }
  var BASE = {}; BASE[DEEP] = '#2d6fb3'; BASE[SHALLOW] = '#5bb3de'; BASE[SAND] = '#eed79e'; BASE[GRASS] = '#79c25b';
  BASE[PATH] = '#dcbb7e'; BASE[ROCK] = '#a7abb1'; BASE[CRACK] = '#a7abb1';
  var VAR = {};
  [DEEP, SHALLOW, SAND, GRASS, PATH, ROCK, CRACK].forEach(function (t) {
    var amp = isWater(t) ? [-0.006, 0, 0.004, 0.008] : [-0.025, -0.01, 0.005, 0.018];
    VAR[t] = amp.map(function (f) { return shade(BASE[t], f); });
  });
  var PRIO = {}; PRIO[DEEP] = 0; PRIO[SHALLOW] = 0; PRIO[SAND] = 1; PRIO[PATH] = 1.5; PRIO[GRASS] = 2; PRIO[ROCK] = 3; PRIO[CRACK] = 3;

  function getChunk(cx, cy) {
    var key = cy * 100 + cx, c = chunkCache.get(key);
    if (c) { chunkCache.delete(key); chunkCache.set(key, c); return c; }
    c = renderChunk(cx, cy);
    chunkCache.set(key, c);
    if (chunkCache.size > 24) chunkCache.delete(chunkCache.keys().next().value);
    return c;
  }
  function invalidateTile(tx, ty) {
    var cx = Math.floor(tx / CH), cy = Math.floor(ty / CH);
    for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) chunkCache.delete((cy + b) * 100 + cx + a);
  }
  function renderChunk(cx, cy) {
    var px = CH * TILE, c = document.createElement('canvas');
    c.width = c.height = Math.ceil(px * RF);
    var g = c.getContext('2d');
    g.setTransform(RF, 0, 0, RF, -cx * px * RF, -cy * px * RF);
    var x0 = cx * CH - 1, y0 = cy * CH - 1, x1 = x0 + CH + 1, y1 = y0 + CH + 1, x, y;
    for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) {
      var t = TT(x, y);
      g.fillStyle = VAR[t][(hash2(x, y) * 4) | 0];
      g.fillRect(x * TILE, y * TILE, TILE + 0.5, TILE + 0.5);
    }
    for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) overlayTile(g, x, y);
    return c;
  }
  function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function ell(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill(); }
  function rrect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }
  function bumps(g, X, Y, d, color) {
    g.fillStyle = color;
    for (var i = 0; i < 4; i++) {
      var r = 2.5 + hash2(X + i * 7, Y + d * 13) * 2.5, along = 4 + i * 8, bx, by;
      if (d === 0) { bx = X + along; by = Y; } else if (d === 1) { bx = X + TILE; by = Y + along; }
      else if (d === 2) { bx = X + along; by = Y + TILE; } else { bx = X; by = Y + along; }
      circ(g, bx, by, r);
    }
  }
  function overlayTile(g, x, y) {
    var t = TT(x, y), X = x * TILE, Y = y * TILE, h = hash2(x, y), d, n, i;
    if (isWater(t)) {
      for (d = 0; d < 4; d++) {
        n = TT(x + DIRS4[d][0], y + DIRS4[d][1]);
        if (t === SHALLOW && n === DEEP) {
          g.fillStyle = 'rgba(20,70,130,0.18)';
          if (d === 0) g.fillRect(X, Y, TILE, 4); else if (d === 1) g.fillRect(X + TILE - 4, Y, 4, TILE);
          else if (d === 2) g.fillRect(X, Y + TILE - 4, TILE, 4); else g.fillRect(X, Y, 4, TILE);
        }
        if (!isWater(n)) {
          g.fillStyle = 'rgba(255,255,255,0.5)';
          for (i = 0; i < 4; i++) {
            var a = 4 + i * 8 + hash2(x * 9 + i, y + d) * 3, o = 5 + hash2(x + i, y * 9 + d) * 2.5, fx, fy;
            if (d === 0) { fx = X + a; fy = Y + o; } else if (d === 1) { fx = X + TILE - o; fy = Y + a; }
            else if (d === 2) { fx = X + a; fy = Y + TILE - o; } else { fx = X + o; fy = Y + a; }
            circ(g, fx, fy, 1.6 + hash2(i, x + y) * 1.4);
          }
        }
      }
      if (t === DEEP && h < 0.3) {
        g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1.5; g.beginPath();
        var wx = X + 5 + hash2(x + 3, y) * 14, wy = Y + 8 + hash2(x, y + 3) * 16;
        g.moveTo(wx, wy); g.quadraticCurveTo(wx + 5, wy - 3, wx + 10, wy); g.stroke();
      }
    } else if (isRock(t)) {
      var sN = isRock(TT(x, y - 1)), sS = isRock(TT(x, y + 1)), sW = isRock(TT(x - 1, y)), sE = isRock(TT(x + 1, y));
      g.fillStyle = 'rgba(70,75,82,0.25)';
      g.fillRect(X + 5 + h * 15, Y + 6 + hash2(y, x) * 8, 4, 2); g.fillRect(X + 15 - h * 8, Y + 14 + h * 4, 5, 2);
      if (!sN) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(X, Y, TILE, 3); }
      if (!sW) { g.fillStyle = 'rgba(50,55,62,0.35)'; g.fillRect(X, Y, 2, TILE); }
      if (!sE) { g.fillStyle = 'rgba(50,55,62,0.35)'; g.fillRect(X + TILE - 2, Y, 2, TILE); }
      if (!sS) {
        g.fillStyle = '#6b7077'; g.fillRect(X, Y + TILE - 11, TILE, 11);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(X, Y + TILE - 11, TILE, 2);
        g.fillRect(X + 6 + h * 8, Y + TILE - 9, 2, 9); g.fillRect(X + 20 + h * 6, Y + TILE - 9, 2, 9);
      }
      if (t === CRACK) {
        g.strokeStyle = '#3a3e44'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
        g.moveTo(X + 9, Y + 3); g.lineTo(X + 15, Y + 10); g.lineTo(X + 11, Y + 15); g.lineTo(X + 19, Y + 22); g.lineTo(X + 16, Y + 29);
        g.moveTo(X + 15, Y + 10); g.lineTo(X + 23, Y + 8); g.moveTo(X + 11, Y + 15); g.lineTo(X + 5, Y + 19);
        g.stroke();
      }
    } else {
      // land: grass / sand / path
      if (t === SAND) {
        g.fillStyle = 'rgba(165,125,65,0.28)';
        for (i = 0; i < 3; i++) g.fillRect(X + hash2(x * 3 + i, y) * 29, Y + hash2(x, y * 3 + i) * 29, 2, 2);
      } else if (t === GRASS) {
        g.strokeStyle = 'rgba(40,110,40,0.45)'; g.lineWidth = 1.4;
        for (i = 0; i < 2; i++) {
          var gx = X + 5 + hash2(x * 5 + i, y * 2) * 20, gy = Y + 8 + hash2(x * 2, y * 5 + i) * 18;
          g.beginPath(); g.moveTo(gx - 3, gy - 4); g.lineTo(gx, gy); g.lineTo(gx + 3, gy - 4); g.stroke();
        }
      } else if (t === PATH) {
        g.fillStyle = 'rgba(140,105,60,0.3)';
        for (i = 0; i < 2; i++) ell(g, X + 6 + hash2(x * 7 + i, y) * 20, Y + 6 + hash2(x, y * 7 + i) * 20, 2.5, 1.6);
      }
      for (d = 0; d < 4; d++) {
        n = TT(x + DIRS4[d][0], y + DIRS4[d][1]);
        if (PRIO[n] < PRIO[t]) bumps(g, X, Y, d, VAR[t][(h * 4) | 0]);
      }
      if (isRock(TT(x, y - 1))) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(X, Y, TILE, 5); }
      var dc = (x >= 0 && y >= 0 && x < W && y < H) ? world.decor[y * W + x] : 0;
      if (dc && t === GRASS && !world.obj[y * W + x]) {
        var col = ['#ffffff', '#ffd84a', '#ff86b0'][dc - 1];
        for (i = 0; i < 2; i++) {
          var fx2 = X + 7 + hash2(x + i, y * 5) * 18, fy2 = Y + 7 + hash2(x * 5, y + i) * 18;
          g.fillStyle = col;
          for (var p = 0; p < 5; p++) circ(g, fx2 + Math.cos(p * TAU / 5) * 2.3, fy2 + Math.sin(p * TAU / 5) * 2.3, 1.7);
          g.fillStyle = '#f5a623'; circ(g, fx2, fy2, 1.3);
        }
      }
    }
  }

  // ================= sprites =================
  var LOOKS = {
    player: { body: '#e4572e', pants: '#33508a', hair: '#5b3a1f', skin: '#f3c79a', backpack: true, scarf: '#ffd166' },
    elder: { body: '#7b5ea7', pants: '#5a437f', hair: '#f2f2f2', skin: '#f0c59a', beard: true, robe: true, staff: true, phase: 0.3 },
    fisher: { body: '#3c7fc0', pants: '#2d4a6b', hair: '#6b4a2b', skin: '#e8b78a', hat: 'sou', phase: 1.2 },
    miner: { body: '#d9822b', pants: '#5b4a3a', hair: '#3b2a1e', skin: '#e3ad80', hat: 'helmet', phase: 2.1 },
    merchant: { body: '#2e9e72', pants: '#3d3d5c', hair: '#2b1d14', skin: '#c98e62', hat: 'fez', phase: 0.9 },
    kid: { body: '#f07fa8', pants: '#6c5fb0', hair: '#a0522d', skin: '#f6cfa6', scale: 0.8, pigtails: true, phase: 2.7 }
  };
  // face: 0 down, 1 right, 2 up, 3 left
  function drawPerson(g, x, y, o, face, walk, wading) {
    var moving = walk > 0, sc = o.scale || 1;
    var bob = moving ? -Math.abs(Math.sin(walk)) * 2 : Math.sin(T * 2 + (o.phase || 0)) * 0.7;
    g.save(); g.translate(x, y); g.scale(sc, sc);
    g.fillStyle = 'rgba(0,0,0,0.22)'; ell(g, 0, 0, 10, 4);
    var l1 = moving ? Math.max(0, Math.sin(walk)) * -2.5 : 0, l2 = moving ? Math.max(0, -Math.sin(walk)) * -2.5 : 0;
    if (!o.robe) {
      g.fillStyle = o.pants; g.fillRect(-6, -9 + l1, 5, 9); g.fillRect(1, -9 + l2, 5, 9);
      g.fillStyle = '#3a2a20'; g.fillRect(-6, -2 + l1, 5, 2.5); g.fillRect(1, -2 + l2, 5, 2.5);
    }
    g.translate(0, bob);
    if (o.staff) { g.strokeStyle = '#7a5230'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(12, 0); g.lineTo(12, -34); g.stroke(); g.fillStyle = '#9fd8ff'; circ(g, 12, -35, 3); }
    if (o.backpack && face !== 0) { g.fillStyle = '#8b5a2b'; rrect(g, face === 1 ? -11 : face === 3 ? 3 : -7, -22, face === 2 ? 14 : 8, 13, 3); g.fill(); }
    // body
    g.fillStyle = o.body;
    if (o.robe) { g.beginPath(); g.moveTo(-8, -22); g.lineTo(8, -22); g.lineTo(10, -1); g.lineTo(-10, -1); g.closePath(); g.fill(); }
    else { rrect(g, -8, -22, 16, 14, 5); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(-8, -12, 16, 2);
    // arms
    var sw = moving ? Math.sin(walk) * 2 : 0;
    g.fillStyle = o.body;
    if (face === 0 || face === 2) { g.fillRect(-11, -21 + sw, 3.5, 10); g.fillRect(7.5, -21 - sw, 3.5, 10); g.fillStyle = o.skin; circ(g, -9.3, -10 + sw, 2); circ(g, 9.3, -10 - sw, 2); }
    else { var ax = face === 1 ? -2 : -1.5; g.fillRect(ax, -21, 3.5, 10); g.fillStyle = o.skin; circ(g, ax + 1.7, -10, 2); }
    if (o.backpack && face === 0) { g.fillStyle = '#8b5a2b'; g.fillRect(-7, -22, 2.5, 10); g.fillRect(4.5, -22, 2.5, 10); }
    if (o.scarf) { g.fillStyle = o.scarf; rrect(g, -7, -23.5, 14, 4, 2); g.fill(); }
    // head
    var hx = face === 1 ? 1.5 : face === 3 ? -1.5 : 0;
    g.fillStyle = o.hair; circ(g, -hx * 0.6, -30.5, 8.4);
    if (o.pigtails) { circ(g, -9, -29, 3.2); circ(g, 9, -29, 3.2); }
    if (face !== 2) { g.fillStyle = o.skin; circ(g, hx, -28.3, 7); g.fillStyle = o.hair; g.beginPath(); g.arc(hx - (face === 1 ? 1.5 : face === 3 ? -1.5 : 0), -31, 7.6, Math.PI * 1.05, Math.PI * 1.95); g.fill(); }
    if (o.beard && face !== 2) { g.fillStyle = '#f4f4f4'; ell(g, hx, -22.5, 6, 5); }
    g.fillStyle = '#2b2b2b';
    if (face === 0) { circ(g, -2.8, -28, 1.2); circ(g, 2.8, -28, 1.2); }
    else if (face === 1) circ(g, 4.2, -28, 1.2);
    else if (face === 3) circ(g, -4.2, -28, 1.2);
    if (face === 0 && !o.beard) { g.fillStyle = 'rgba(230,110,110,0.35)'; circ(g, -4.5, -25.5, 1.6); circ(g, 4.5, -25.5, 1.6); }
    // hats
    if (o.hat === 'sou') { g.fillStyle = '#f2c230'; g.beginPath(); g.arc(0, -32, 8.5, Math.PI, 0); g.fill(); ell(g, 0, -32, 12, 3); }
    else if (o.hat === 'helmet') { g.fillStyle = '#f5c518'; g.beginPath(); g.arc(0, -32, 8.6, Math.PI, 0); g.fill(); g.fillRect(-10, -33, 20, 2.5); g.fillStyle = '#fff6b0'; circ(g, face === 3 ? -4 : face === 1 ? 4 : 0, -37, 2.3); }
    else if (o.hat === 'fez') { g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(-6, -35); g.lineTo(6, -35); g.lineTo(5, -42); g.lineTo(-5, -42); g.closePath(); g.fill(); }
    if (wading) {
      g.fillStyle = 'rgba(91,179,222,0.92)'; g.fillRect(-12, -7, 24, 8); ell(g, 0, -7, 12, 3);
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(0, -6, 13 + Math.sin(T * 6) * 1.5, 3.5, 0, 0, TAU); g.stroke();
    }
    g.restore();
  }
  var shakes = {};
  function drawTree(g, tx, ty) {
    var h = hash2(tx, ty), k = ty * W + tx, cx = tx * TILE + 16 + (h - 0.5) * 4, by = ty * TILE + 27, s = 0.92 + h * 0.2;
    var sh = shakes[k] && shakes[k] > T ? Math.sin(T * 50) * 2.5 : 0;
    g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, cx, by, 13 * s, 5 * s);
    g.fillStyle = '#7b4a2a'; g.fillRect(cx - 3.5, by - 15, 7, 15);
    cx += sh;
    g.fillStyle = '#2f7d36'; circ(g, cx, by - 27 * s, 16 * s);
    g.fillStyle = '#3f9442'; circ(g, cx - 6 * s, by - 31 * s, 11 * s); circ(g, cx + 6 * s, by - 29 * s, 11 * s);
    g.fillStyle = '#58b04f'; circ(g, cx - 3 * s, by - 35 * s, 8 * s);
    g.fillStyle = 'rgba(255,255,255,0.12)'; circ(g, cx - 6 * s, by - 37 * s, 4 * s);
  }
  var HOUSE_COLORS = [{ wall: '#f4e3c1', roof: '#c4483e' }, { wall: '#e9eef2', roof: '#3e6fb0' }, { wall: '#f1d9b5', roof: '#5d8a3a' }, { wall: '#f7e7d3', roof: '#8a5a9e' }];
  function windows(hs) { var x0 = hs.x * TILE, y0 = hs.y * TILE; return [[x0 + 12, y0 + 30], [x0 + 66, y0 + 30]]; }
  function drawHouse(g, hs) {
    var x0 = hs.x * TILE, y0 = hs.y * TILE, c = HOUSE_COLORS[hs.c];
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x0 + 2, y0 + 60, 96, 7);
    g.fillStyle = c.wall; g.fillRect(x0 + 4, y0 + 8, 88, 56);
    g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(x0 + 4, y0 + 56, 88, 8);
    windows(hs).forEach(function (w) {
      g.fillStyle = '#6b4a2b'; g.fillRect(w[0] - 2, w[1] - 2, 22, 19);
      g.fillStyle = '#bfe3f5'; g.fillRect(w[0], w[1], 18, 15);
      g.fillStyle = '#6b4a2b'; g.fillRect(w[0] + 8, w[1], 2, 15); g.fillRect(w[0], w[1] + 6.5, 18, 2);
    });
    g.fillStyle = '#7a4a26'; rrect(g, x0 + 39, y0 + 38, 18, 26, 3); g.fill();
    g.fillStyle = '#f2c94c'; circ(g, x0 + 53, y0 + 52, 1.6);
    g.fillStyle = '#8c5a3c'; g.fillRect(x0 + 68, y0 - 34, 10, 18);
    g.fillStyle = c.roof; g.beginPath(); g.moveTo(x0 - 6, y0 + 14); g.lineTo(x0 + 12, y0 - 24); g.lineTo(x0 + 84, y0 - 24); g.lineTo(x0 + 102, y0 + 14); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.13)'; g.lineWidth = 2;
    for (var i = 1; i < 4; i++) { var yy = y0 - 24 + i * 9.5, inset = 18 * (1 - i * 9.5 / 38); g.beginPath(); g.moveTo(x0 - 6 + inset + 2, yy); g.lineTo(x0 + 102 - inset - 2, yy); g.stroke(); }
    g.fillStyle = shade(c.roof, -0.3); g.fillRect(x0 - 6, y0 + 12, 108, 4);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(x0 + 12, y0 - 24); g.lineTo(x0 + 84, y0 - 24); g.lineTo(x0 + 82, y0 - 20); g.lineTo(x0 + 14, y0 - 20); g.closePath(); g.fill();
  }
  function starPath(g, x, y, R, r) {
    g.beginPath();
    for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
    g.closePath();
  }
  function drawFountain(g) {
    var fx = world.vx * TILE, fy = world.vy * TILE, d = S.delivered;
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, fx, fy + 21, 34, 9);
    g.fillStyle = '#8f96a0'; ell(g, fx, fy + 10, 32, 19);
    g.fillStyle = '#c3c9d1'; ell(g, fx, fy + 6, 32, 18);
    g.fillStyle = d > 0 ? '#62c1ee' : '#4c8fb5'; ell(g, fx, fy + 6, 26, 13);
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.2;
    var rp = (T * 0.6) % 1; g.beginPath(); g.ellipse(fx, fy + 6, 8 + rp * 16, 4 + rp * 8, 0, 0, TAU); g.stroke();
    g.fillStyle = '#b3b9c2'; g.fillRect(fx - 5, fy - 26, 10, 31); g.fillStyle = '#d4d9df'; g.fillRect(fx - 5, fy - 26, 3, 31);
    g.fillStyle = '#9aa1ab'; ell(g, fx, fy - 26, 9, 4);
    starPath(g, fx, fy - 38 + Math.sin(T * 2) * (d ? 1.5 : 0), 10, 4.5);
    g.fillStyle = mix('#7d838c', '#ffd84a', d / 5); g.fill(); g.strokeStyle = mix('#5d636b', '#d99a14', d / 5); g.lineWidth = 1.5; g.stroke();
    for (var i = 0; i < 5; i++) {
      var a = Math.PI * (0.12 + 0.76 * i / 4), sx = fx - Math.cos(a) * 29, sy = fy + 9 + Math.sin(a) * 15;
      g.fillStyle = i < d ? '#ffd84a' : '#5d636b'; starPath(g, sx, sy, 4, 1.8); g.fill();
    }
  }
  function drawLamp(g, l) {
    var x = l.x * TILE + 16, y = l.y * TILE + 26;
    g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, x, y, 7, 3);
    g.fillStyle = '#3d3f45'; g.fillRect(x - 2, y - 34, 4, 34); g.fillRect(x - 5, y - 3, 10, 3);
    g.fillStyle = darkness() > 0.05 ? '#ffe58a' : '#f3f0d6'; circ(g, x, y - 38, 5.5);
    g.strokeStyle = '#3d3f45'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - 38, 6, 0, TAU); g.stroke();
  }
  function drawItemShape(g, type, x, y, s) {
    g.save(); g.translate(x, y); g.scale(s, s);
    if (type === 'gem') {
      g.fillStyle = '#38c9d6'; g.beginPath(); g.moveTo(0, -9); g.lineTo(7, -3); g.lineTo(0, 9); g.lineTo(-7, -3); g.closePath(); g.fill();
      g.strokeStyle = '#167f8c'; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#b5f7fc'; g.beginPath(); g.moveTo(0, -9); g.lineTo(3, -3); g.lineTo(0, 2); g.lineTo(-3, -3); g.closePath(); g.fill();
    } else if (type === 'shell') {
      g.fillStyle = '#ffb4a2'; g.beginPath(); g.moveTo(0, 6); g.arc(0, 6, 11, Math.PI * 1.12, Math.PI * 1.88); g.closePath(); g.fill();
      g.strokeStyle = '#d9776a'; g.lineWidth = 1.2;
      for (var i = 0; i < 5; i++) { var a = Math.PI * (1.2 + i * 0.15); g.beginPath(); g.moveTo(0, 6); g.lineTo(Math.cos(a) * 10, 6 + Math.sin(a) * 10); g.stroke(); }
      g.fillStyle = '#e8907f'; g.fillRect(-3, 5, 6, 3);
    } else if (type === 'mush') {
      g.fillStyle = '#f4ead2'; g.fillRect(-3, -2, 6, 9);
      g.fillStyle = '#e2493b'; g.beginPath(); g.ellipse(0, -1, 9, 7.5, 0, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = '#fff'; circ(g, -4, -4, 1.6); circ(g, 2, -6, 1.4); circ(g, 4.5, -2.5, 1.2);
    } else if (type === 'shard') {
      starPath(g, 0, 0, 9, 4); g.fillStyle = '#ffd84a'; g.fill(); g.strokeStyle = '#d99a14'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.7)'; circ(g, -2, -3, 1.6);
    } else if (type === 'boots') {
      g.fillStyle = '#3c6fb0'; g.fillRect(-6, -8, 7, 11); g.fillRect(-6, 1, 12, 5); g.fillStyle = '#2a4f80'; g.fillRect(-6, 4, 12, 2);
    } else if (type === 'pick') {
      g.strokeStyle = '#8b5a2b'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-6, 8); g.lineTo(5, -6); g.stroke();
      g.strokeStyle = '#9aa1ab'; g.lineWidth = 3; g.beginPath(); g.arc(5, -6, 8, Math.PI * 0.95, Math.PI * 1.75); g.stroke();
    }
    g.restore();
  }

  // ================= sound =================
  var actx = null;
  function unlockAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    try { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); } catch (e) { actx = null; }
  }
  function sfx(type) {
    if (S.muted || !actx) return;
    var t0 = actx.currentTime;
    function tone(f, d, st, typ, vol, f2) {
      var o = actx.createOscillator(), gn = actx.createGain();
      o.type = typ || 'square'; o.frequency.setValueAtTime(f, t0 + st);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + st + d);
      gn.gain.setValueAtTime(vol || 0.05, t0 + st); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + st + d);
      o.connect(gn); gn.connect(actx.destination); o.start(t0 + st); o.stop(t0 + st + d + 0.02);
    }
    switch (type) {
      case 'gem': tone(988, 0.07, 0, 'square', 0.04); tone(1480, 0.12, 0.06, 'square', 0.04); break;
      case 'soft': tone(660, 0.08, 0, 'triangle', 0.08); tone(880, 0.1, 0.06, 'triangle', 0.07); break;
      case 'shard': [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.18, i * 0.08, 'triangle', 0.09); }); break;
      case 'item': [392, 523, 659, 784].forEach(function (f, i) { tone(f, 0.14, i * 0.07, 'square', 0.04); }); break;
      case 'talk': tone(520, 0.05, 0, 'square', 0.03); break;
      case 'tick': tone(760, 0.03, 0, 'square', 0.02); break;
      case 'bonk': tone(180, 0.12, 0, 'square', 0.05, 90); break;
      case 'shake': tone(220, 0.1, 0, 'triangle', 0.08, 120); tone(260, 0.1, 0.08, 'triangle', 0.06, 140); break;
      case 'break': tone(140, 0.25, 0, 'sawtooth', 0.07, 40); tone(90, 0.3, 0.05, 'square', 0.05, 30); break;
      case 'win': [523, 659, 784, 1047, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.22, i * 0.12, 'triangle', 0.1); }); break;
    }
  }

  // ================= particles & messages =================
  var parts = [], toasts = [];
  function burst(x, y, n, colors, o) {
    o = o || {};
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, sp = (o.speed || 60) * (0.4 + Math.random()), life = (o.life || 0.7) * (0.6 + Math.random() * 0.6);
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up || 30), g: o.g === undefined ? 120 : o.g, life: life, max: life, c: colors[i % colors.length], s: o.size || 3, star: !!o.star });
    }
  }
  function updateParticles(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }
  function toast(text) { toasts.push({ text: text, life: 2.8, max: 2.8 }); if (toasts.length > 3) toasts.shift(); }

  // ================= dialog =================
  var dialog = { active: false, q: [], cur: null, shown: 0, lines: null };
  function say(lines, done) {
    var items = lines.map(function (l) { return { name: l[0], text: l[1] }; });
    if (done) items[items.length - 1].done = done;
    dialog.q = dialog.q.concat(items);
    if (!dialog.active) startLine(dialog.q.shift());
    input.joy = null;
  }
  function startLine(l) { dialog.cur = l; dialog.shown = 0; dialog.active = true; dialog.lines = null; }
  function advance() {
    if (!dialog.cur) return;
    if (dialog.shown < dialog.cur.text.length) { dialog.shown = dialog.cur.text.length; return; }
    var cur = dialog.cur;
    if (dialog.q.length) startLine(dialog.q.shift()); else { dialog.cur = null; dialog.active = false; }
    sfx('tick');
    if (cur.done) cur.done();
  }

  // ================= gameplay =================
  function explorePct() {
    var c = 0;
    for (var k = 0; k < W * H; k++) if (S.explored[k] && !isWater(world.tile[k])) c++;
    return Math.min(100, Math.round(c / world.landTotal * 100));
  }
  function markExplored() {
    var tx = Math.floor(S.px / TILE), ty = Math.floor(S.py / TILE);
    for (var j = -6; j <= 6; j++) for (var i = -6; i <= 6; i++) {
      if (i * i + j * j > 40) continue;
      var x = tx + i, y = ty + j;
      if (x >= 0 && y >= 0 && x < W && y < H) S.explored[y * W + x] = 1;
    }
  }
  function solid(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return true;
    var k = ty * W + tx, t = world.tile[k];
    if (world.obj[k]) return true;
    if (t === DEEP || t === ROCK || t === CRACK) return true;
    if (t === SHALLOW && !S.boots) return true;
    return false;
  }
  function blockedAt(x, y) {
    var l = Math.floor((x - 8) / TILE), r = Math.floor((x + 8) / TILE), t = Math.floor((y - 7) / TILE), b = Math.floor((y + 2) / TILE);
    for (var ty = t; ty <= b; ty++) for (var tx = l; tx <= r; tx++) if (solid(tx, ty)) return true;
    return false;
  }
  function slide(axis, d) {
    for (var off = 1; off <= 10; off++) for (var s = -1; s <= 1; s += 2) {
      if (axis === 0) {
        if (!blockedAt(S.px + d, S.py + s * off)) { var m = s * Math.min(off, 1.5); if (!blockedAt(S.px, S.py + m)) S.py += m; return; }
      } else {
        if (!blockedAt(S.px + s * off, S.py + d)) { var m2 = s * Math.min(off, 1.5); if (!blockedAt(S.px + m2, S.py)) S.px += m2; return; }
      }
    }
  }
  function stepMove(dx, dy) {
    var steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4)), sx = dx / steps, sy = dy / steps;
    for (var i = 0; i < steps; i++) {
      if (sx) { if (!blockedAt(S.px + sx, S.py)) S.px += sx; else if (Math.abs(sy) < Math.abs(sx) * 0.7) slide(0, sx); }
      if (sy) { if (!blockedAt(S.px, S.py + sy)) S.py += sy; else if (Math.abs(sx) < Math.abs(sy) * 0.7) slide(1, sy); }
    }
  }
  function tileUnder() { return world.tile[Math.floor(S.py / TILE) * W + Math.floor(S.px / TILE)]; }
  var input = { joy: null, keys: {} };
  function movePlayer(dt) {
    var mx = 0, my = 0;
    if (input.joy) {
      var dx = input.joy.x - input.joy.ox, dy = input.joy.y - input.joy.oy, len = Math.hypot(dx, dy);
      if (len > 6) { var m0 = Math.min(1, (len - 6) / 36); mx = dx / len * m0; my = dy / len * m0; }
    }
    var k = input.keys;
    if (k.arrowleft || k.a) mx -= 1; if (k.arrowright || k.d) mx += 1; if (k.arrowup || k.w) my -= 1; if (k.arrowdown || k.s) my += 1;
    var m = Math.hypot(mx, my);
    if (m < 0.05) { S.walk = 0; return; }
    var mag = Math.min(1, m);
    S.fx = mx / m; S.fy = my / m;
    var wading = tileUnder() === SHALLOW, sp = (wading ? 80 : 128) * mag * dt;
    S.walk += dt * (wading ? 8 : 11) * Math.max(0.6, mag);
    stepMove(S.fx * sp, S.fy * sp);
  }
  function faceIndex(fx, fy) { return Math.abs(fx) > Math.abs(fy) ? (fx > 0 ? 1 : 3) : (fy > 0 ? 0 : 2); }
  function collect(it) {
    S.taken[it.id] = 1;
    var x = it.x * TILE + 16, y = it.y * TILE + 12;
    if (it.type === 'gem') {
      S.inv.gem++; S.gemsTotal++; sfx('gem'); burst(x, y, 10, ['#8ff3fa', '#38c9d6', '#ffffff'], { speed: 70 });
      toast('+1 Gem  (' + S.inv.gem + ')' + (it.tag === 'hidden' ? '  - a hidden one!' : ''));
    } else if (it.type === 'shell') {
      S.inv.shell++; sfx('soft'); burst(x, y, 8, ['#ffb4a2', '#ffffff'], { speed: 50 });
      toast('+1 Shell  (' + S.inv.shell + (S.npc.fisher < 2 ? '/6' : '') + ')');
    } else if (it.type === 'mush') {
      S.inv.mush++; sfx('soft'); burst(x, y, 8, ['#e2493b', '#ffffff'], { speed: 50 });
      toast('+1 Mushroom  (' + S.inv.mush + (S.npc.miner < 2 ? '/4' : '') + ')');
    } else if (it.type === 'shard') {
      gotShard(it.tag, x, y);
    }
  }
  function gotShard(tag, x, y) {
    S.inv.shard++; S.found[tag] = true; sfx('shard');
    burst(x, y, 24, ['#ffd84a', '#fff3b0', '#ffffff'], { speed: 90, life: 1, star: true, size: 4 });
    toast('Star Shard found! Bring it to the Elder.');
  }
  function pickups() {
    var px = S.px, py = S.py - 8;
    for (var i = 0; i < world.items.length; i++) {
      var it = world.items[i];
      if (S.taken[it.id]) continue;
      var ix = it.x * TILE + 16, iy = it.y * TILE + 16;
      if (Math.abs(ix - px) > 26 || Math.abs(iy - py) > 26) continue;
      if ((ix - px) * (ix - px) + (iy - py) * (iy - py) < 22 * 22) collect(it);
    }
  }
  function shakeTree(tx, ty) {
    shakes[ty * W + tx] = T + 0.45; sfx('shake');
    burst(tx * TILE + 16, ty * TILE - 6, 12, ['#3f9442', '#58b04f', '#2f7d36'], { speed: 50, g: 90, up: 10 });
    var st = world.stree;
    if (tx === st.x && ty === st.y && !S.shaken) { S.shaken = true; gotShard('tree', tx * TILE + 16, ty * TILE); toast('A Star Shard fell out of the tree!'); }
  }
  function doBreak() {
    if (!S.pickaxe) { sfx('bonk'); toast('This rock is cracked. A pickaxe could break it.'); return; }
    var c = world.cave;
    S.broken = true; world.tile[c.cy * W + c.cx] = GRASS; invalidateTile(c.cx, c.cy);
    sfx('break'); burst(c.cx * TILE + 16, c.cy * TILE + 16, 22, ['#8f96a0', '#c3c9d1', '#6b7077'], { speed: 90, size: 4 });
    toast('The rock crumbled! A hidden cave...');
  }
  function doDig() {
    if (!S.pickaxe) { sfx('bonk'); toast('Something is buried here... you need a tool to dig.'); return; }
    S.dug = true; var xm = world.xmark;
    burst(xm.x * TILE + 16, xm.y * TILE + 16, 16, ['#c9a86a', '#eed79e'], { speed: 70 });
    gotShard('dig', xm.x * TILE + 16, xm.y * TILE + 10);
    toast('You dug up a Star Shard!');
  }
  function findAction() {
    var px = S.px, py = S.py - 10, i, best = null, bd = 50;
    for (i = 0; i < world.npcs.length; i++) {
      var n = world.npcs[i], d = Math.hypot(n.x * TILE + 16 - px, n.y * TILE + 18 - py);
      if (d < bd) { bd = d; best = n; }
    }
    if (best) { var nb = best; return { label: 'Talk', fn: function () { talk(nb); } }; }
    function near(x, y, r) { return Math.hypot(x * TILE + 16 - px, y * TILE + 16 - py) < r; }
    var st = world.stree;
    if (near(st.x, st.y, 46)) return { label: 'Shake', fn: function () { shakeTree(st.x, st.y); } };
    var c = world.cave;
    if (!S.broken && near(c.cx, c.cy, 46)) return { label: 'Break', fn: doBreak };
    var xm = world.xmark;
    if (!S.dug && near(xm.x, xm.y, 30)) return { label: 'Dig', fn: doDig };
    if (Math.hypot(world.vx * TILE - px, world.vy * TILE - py) < 56) return {
      label: 'Look', fn: function () { toast(S.delivered >= 5 ? 'The Star Fountain shines brightly!' : 'The Star Fountain. ' + S.delivered + ' of 5 stars glow.'); }
    };
    var fx = Math.floor((S.px + S.fx * 22) / TILE), fy = Math.floor((S.py - 8 + S.fy * 22) / TILE);
    if (fx >= 0 && fy >= 0 && fx < W && fy < H && world.obj[fy * W + fx] === O_TREE) return { label: 'Shake', fn: function () { shakeTree(fx, fy); } };
    return null;
  }
  function elderHint() {
    var hs = [];
    if (!S.found.tree) hs.push('The Kid swears one tree in the forest sparkles at night.');
    if (!S.found.islet) hs.push('Something shiny fell on the little island to the ' + world.isletDir + '. The Fisher knows a way across.');
    if (!S.found.cave) hs.push('The Miner talks about a cave sealed behind cracked rock.');
    if (!S.found.dig) hs.push('Pirates once buried treasure on the far beach. Look for an X in the sand.');
    if (!S.found.merchant) hs.push('Our Merchant keeps a shard, but she only trades it for gems.');
    if (!hs.length) return 'Bring me the shards you carry!';
    var h = hs[S.hintIdx % hs.length]; S.hintIdx++;
    return h;
  }
  function talk(n) {
    sfx('talk');
    var st = S.npc[n.id], nm = n.name;
    function L(t) { return [nm, t]; }
    if (n.id === 'elder') {
      if (S.won) { say([L('Thank you, explorer. Small World shines again because of you.'), L('You have explored ' + explorePct() + '% of the island. Can you find every corner?')]); return; }
      if (st === 0) {
        S.npc.elder = 1;
        say([L('Ah, a new face! Welcome to Small World, little explorer.'),
          L('This Star Fountain kept our island bright for a hundred years. Last night a storm scattered its 5 Star Shards.'),
          L('Will you find them and bring them back to me? Talk to everyone in the village. They know this island well.')]);
        return;
      }
      if (S.inv.shard > 0) {
        var got = S.inv.shard; S.delivered += got; S.inv.shard = 0; sfx('shard');
        burst(world.vx * TILE, world.vy * TILE - 38, 30, ['#ffd84a', '#fff3b0', '#ffffff'], { speed: 100, life: 1.2, star: true, size: 4 });
        if (S.delivered >= 5) { say([L('The last shard! Look at the fountain...'), L('The Star Fountain shines again! Thank you, explorer. You saved Small World!')], win); }
        else say([L(got > 1 ? got + ' Star Shards! Wonderful!' : 'A Star Shard! Wonderful!'), L('The fountain glows brighter: ' + S.delivered + ' of 5. ' + elderHint())]);
        return;
      }
      say([L(S.delivered + ' of 5 shards restored. ' + elderHint())]);
    } else if (n.id === 'fisher') {
      if (st === 0) { S.npc.fisher = 1; say([L('Ahoy! The storm washed my lucky shells all over the beaches.'), L('Bring me 6 shells and I\'ll give you my old wading boots. With them you can walk through shallow water!')]); }
      else if (st === 1) {
        if (S.inv.shell >= 6) {
          S.inv.shell -= 6; S.boots = true; S.npc.fisher = 2; sfx('item');
          say([L('Six shells! A deal is a deal. Here, take my wading boots!'), ['', 'You got the Wading Boots! Now you can walk through light blue, shallow water.'], L('I once saw something shiny on the little island to the ' + world.isletDir + '.')]);
        } else say([L('You have ' + S.inv.shell + ' of 6 shells. Look along the sandy beaches!')]);
      } else say([L('Those boots suit you! The little island is to the ' + world.isletDir + '.')]);
    } else if (n.id === 'miner') {
      if (st === 0) { S.npc.miner = 1; say([L('Oof... I\'ve been digging all day and forgot my lunch.'), L('Bring me 4 mushrooms from the forest and I\'ll give you my spare pickaxe.')]); }
      else if (st === 1) {
        if (S.inv.mush >= 4) {
          S.inv.mush -= 4; S.pickaxe = true; S.npc.miner = 2; sfx('item');
          say([L('Mmm, forest mushrooms! Here, take my spare pickaxe.'), ['', 'You got the Pickaxe! Break cracked rocks and dig where an X marks the sand.'], L('There\'s a little cave sealed with cracked rock near here. I never had the energy to open it.')]);
        } else say([L('You have ' + S.inv.mush + ' of 4 mushrooms. They grow in the shade near trees.')]);
      } else say([L('Cracked rocks look different. Stand next to one and press A.')]);
    } else if (n.id === 'merchant') {
      if (st === 0) { S.npc.merchant = 1; say([L('Gems, gems, lovely gems! I collect them from all over the island.'), L('Bring me 20 gems and I\'ll trade you my most precious treasure: a glowing Star Shard!')]); }
      else if (st === 1) {
        if (S.inv.gem >= 20) {
          S.inv.gem -= 20; S.npc.merchant = 2; say([L('Twenty sparkling gems! A pleasure doing business. Here is the Star Shard.')], function () { gotShard('merchant', S.px, S.py - 30); });
        } else say([L('You have ' + S.inv.gem + ' of 20 gems. Keep exploring! Some gems like to hide behind houses.')]);
      } else say([L('Thanks again for the gems! Come back anytime.')]);
    } else if (n.id === 'kid') {
      S.npc.kid = 1;
      if (!S.found.tree) say([L('Psst! Wanna know a secret? One tree in the forest sparkles when it gets dark!'), L('If you find it, stand next to it and press A to shake it!')]);
      else say([L('You found the sparkly tree?! You\'re the best explorer ever!')]);
    }
  }
  var fwT = 0;
  function win() { S.won = true; S.mode = 'win'; sfx('win'); save(); }
  function fireworks(dt) {
    fwT -= dt;
    if (fwT <= 0) {
      fwT = 0.7 + Math.random() * 0.8;
      var cols = [['#ffd84a', '#fff3b0'], ['#ff86b0', '#ffd0e0'], ['#8ff3fa', '#ffffff'], ['#b8f28a', '#ffffff']][Math.floor(Math.random() * 4)];
      burst(world.vx * TILE + (Math.random() - 0.5) * 220, world.vy * TILE - 80 - Math.random() * 100, 28, cols, { speed: 110, g: 30, up: 0, life: 1.3, star: true, size: 3 });
    }
  }
  function pressA() {
    if (dialog.active) { advance(); return; }
    if (S.mode !== 'play') return;
    var a = findAction();
    if (a) a.fn();
  }

  // ================= update =================
  var action = null, saveT = 5, exploreT = 0, confirmT = 0, mapOpen = false;
  function update(dt) {
    T += dt;
    updateParticles(dt);
    for (var i = toasts.length - 1; i >= 0; i--) { toasts[i].life -= dt; if (toasts[i].life <= 0) toasts.splice(i, 1); }
    if (dialog.active && dialog.cur) dialog.shown = Math.min(dialog.cur.text.length, dialog.shown + dt * 55);
    if (confirmT > 0) confirmT -= dt;
    if (S.won) fireworks(dt);
    if (S.mode !== 'play' || mapOpen) return;
    S.time += dt;
    if (S.tut > 0) S.tut -= dt;
    if (!dialog.active) movePlayer(dt); else S.walk = 0;
    exploreT -= dt; if (exploreT <= 0) { exploreT = 0.25; markExplored(); }
    pickups();
    saveT -= dt; if (saveT <= 0) { saveT = 5; save(); }
    action = dialog.active ? null : findAction();
  }
  function darkness() {
    if (S.mode === 'title') return 0;
    var ph = (S.time / DAY) % 1, sun = Math.sin(ph * TAU) + 0.3;
    return clamp(-sun / 0.5, 0, 1) * 0.62;
  }

  // ================= draw =================
  var ui = [], cam = { x: 0, y: 0, ox: 0, oy: 0 };
  function draw() {
    var vw = cssW / vs, vh = cssH / vs, camX, camY;
    if (S.mode === 'title') { camX = world.vx * TILE - vw / 2 + Math.sin(T * 0.07) * 170; camY = world.vy * TILE - vh / 2 + Math.cos(T * 0.05) * 130; }
    else { camX = S.px - vw / 2; camY = S.py - 16 - vh / 2; }
    camX = vw >= W * TILE ? (W * TILE - vw) / 2 : clamp(camX, 0, W * TILE - vw);
    camY = vh >= H * TILE ? (H * TILE - vh) / 2 : clamp(camY, 0, H * TILE - vh);
    var ox = Math.round(-camX * SC), oy = Math.round(-camY * SC);
    cam.x = camX; cam.y = camY; cam.ox = ox; cam.oy = oy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BASE[DEEP]; ctx.fillRect(0, 0, cv.width, cv.height);
    var cs = CH * TILE, cx, cy;
    for (cy = Math.max(0, Math.floor(camY / cs)); cy <= Math.min(H / CH - 1, Math.floor((camY + vh) / cs)); cy++)
      for (cx = Math.max(0, Math.floor(camX / cs)); cx <= Math.min(W / CH - 1, Math.floor((camX + vw) / cs)); cx++) {
        var c = getChunk(cx, cy);
        var sx = ox + Math.floor(cx * cs * SC), sy = oy + Math.floor(cy * cs * SC);
        var ex = ox + Math.floor((cx + 1) * cs * SC), ey = oy + Math.floor((cy + 1) * cs * SC);
        ctx.drawImage(c, sx, sy, ex - sx + 1, ey - sy + 1);
      }
    ctx.setTransform(SC, 0, 0, SC, ox, oy);
    var tx0 = Math.max(0, Math.floor(camX / TILE) - 1), tx1 = Math.min(W - 1, Math.floor((camX + vw) / TILE) + 1);
    var ty0 = Math.max(0, Math.floor(camY / TILE) - 1), ty1 = Math.min(H - 1, Math.floor((camY + vh) / TILE) + 2);
    var x, y, k;
    // water shimmer
    ctx.lineWidth = 1.5;
    for (y = ty0; y <= ty1; y++) for (x = tx0; x <= tx1; x++) {
      if (!isWater(world.tile[y * W + x])) continue;
      var h = hash2(x * 3, y * 7);
      if (h > 0.22) continue;
      var a = Math.sin(T * 2 + h * 40);
      if (a < 0) continue;
      ctx.strokeStyle = 'rgba(255,255,255,' + (a * 0.28).toFixed(3) + ')';
      var wx = x * TILE + 6 + hash2(x, y * 3) * 16, wy = y * TILE + 8 + hash2(x * 5, y) * 16 + Math.sin(T + h * 9) * 1.5;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx + 8, wy); ctx.stroke();
    }
    // ground decals: the X
    var xm = world.xmark, xx = xm.x * TILE + 16, xy = xm.y * TILE + 16;
    if (S.dug) { ctx.fillStyle = '#9b7a45'; ell(ctx, xx, xy + 2, 11, 6); ctx.fillStyle = '#5e4524'; ell(ctx, xx, xy + 2, 8, 4); }
    else { ctx.strokeStyle = '#b5432f'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(xx - 8, xy - 8); ctx.lineTo(xx + 8, xy + 8); ctx.moveTo(xx + 8, xy - 8); ctx.lineTo(xx - 8, xy + 8); ctx.stroke(); ctx.lineCap = 'butt'; }
    // y-sorted objects
    var list = [];
    for (y = ty0; y <= ty1; y++) for (x = tx0; x <= tx1; x++) {
      k = y * W + x;
      if (world.obj[k] === O_TREE) list.push({ y: y * TILE + 27, t: 0, a: x, b: y });
    }
    world.houses.forEach(function (hs) { if (hs.x * TILE < camX + vw + 40 && (hs.x + 3) * TILE > camX - 40 && (hs.y - 1) * TILE < camY + vh && (hs.y + 2) * TILE > camY) list.push({ y: (hs.y + 2) * TILE, t: 1, o: hs }); });
    world.lamps.forEach(function (l) { list.push({ y: l.y * TILE + 26, t: 2, o: l }); });
    list.push({ y: world.vy * TILE + 26, t: 3 });
    world.npcs.forEach(function (n) { if (n.x >= tx0 - 1 && n.x <= tx1 + 1 && n.y >= ty0 && n.y <= ty1 + 1) list.push({ y: n.y * TILE + 26, t: 4, o: n }); });
    world.items.forEach(function (it) { if (!S.taken[it.id] && it.x >= tx0 && it.x <= tx1 && it.y >= ty0 && it.y <= ty1) list.push({ y: it.y * TILE + 24, t: 5, o: it }); });
    if (S.mode !== 'title') list.push({ y: S.py, t: 6 });
    list.sort(function (p, q) { return p.y - q.y; });
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.t === 0) drawTree(ctx, e.a, e.b);
      else if (e.t === 1) drawHouse(ctx, e.o);
      else if (e.t === 2) drawLamp(ctx, e.o);
      else if (e.t === 3) drawFountain(ctx);
      else if (e.t === 4) {
        var n = e.o, nx = n.x * TILE + 16, ny = n.y * TILE + 26, f = 0;
        var ddx = S.px - nx, ddy = S.py - ny;
        if (S.mode !== 'title' && ddx * ddx + ddy * ddy < 110 * 110) f = faceIndex(ddx, ddy);
        drawPerson(ctx, nx, ny, LOOKS[n.id], f, 0, false);
        if (needsTalk(n)) { ctx.fillStyle = '#ffd84a'; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', nx, ny - 48 + Math.sin(T * 4) * 2); ctx.textAlign = 'left'; }
      } else if (e.t === 5) {
        var it = e.o, ix = it.x * TILE + 16, iy = it.y * TILE + 16, bob = Math.sin(T * 3 + it.id) * 2;
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; ell(ctx, ix, iy + 9, 6, 2.5);
        if (it.type === 'shard') { var gl = ctx.createRadialGradient(ix, iy - 2 + bob, 0, ix, iy - 2 + bob, 20); gl.addColorStop(0, 'rgba(255,230,120,0.55)'); gl.addColorStop(1, 'rgba(255,230,120,0)'); ctx.fillStyle = gl; circ(ctx, ix, iy - 2 + bob, 20); }
        drawItemShape(ctx, it.type, ix, iy - 2 + bob, 1);
        if (it.type === 'gem' && ((T * 0.7 + it.id * 0.37) % 1) < 0.12) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; starPath(ctx, ix + 4, iy - 8 + bob, 3, 1); ctx.fill(); }
      } else if (e.t === 6) {
        drawPerson(ctx, S.px, S.py, LOOKS.player, faceIndex(S.fx, S.fy), S.walk, tileUnder() === SHALLOW);
      }
    }
    // particles
    parts.forEach(function (p) {
      ctx.globalAlpha = clamp(p.life / p.max * 1.5, 0, 1); ctx.fillStyle = p.c;
      if (p.star) { starPath(ctx, p.x, p.y, p.s, p.s * 0.45); ctx.fill(); } else ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    });
    ctx.globalAlpha = 1;
    // night
    var dk = darkness();
    if (dk > 0.01) drawNight(dk, camX, camY, vw, vh);
    drawGlows(dk);
    // UI
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ui = [];
    if (S.mode === 'title') drawTitle();
    else {
      drawHUD();
      if (dialog.active) drawDialog();
      if (mapOpen) drawMap();
      if (S.mode === 'win') drawWin();
    }
  }
  function needsTalk(n) {
    if (S.mode === 'title') return false;
    var st = S.npc[n.id];
    if (n.id === 'elder') return st === 0 || S.inv.shard > 0;
    if (n.id === 'fisher') return st === 0 || (st === 1 && S.inv.shell >= 6);
    if (n.id === 'miner') return st === 0 || (st === 1 && S.inv.mush >= 4);
    if (n.id === 'merchant') return st === 0 || (st === 1 && S.inv.gem >= 20);
    if (n.id === 'kid') return S.npc.elder > 0 && !S.found.tree && st === 0;
    return false;
  }
  function lightList() {
    var L = [{ x: S.px, y: S.py - 14, r: 130, a: 0.92 }];
    world.lamps.forEach(function (l) { L.push({ x: l.x * TILE + 16, y: l.y * TILE - 12, r: 110, a: 0.95 }); });
    L.push({ x: world.vx * TILE, y: world.vy * TILE - 10, r: 40 + S.delivered * 22, a: 0.85 });
    world.houses.forEach(function (hs) { windows(hs).forEach(function (w) { L.push({ x: w[0] + 9, y: w[1] + 8, r: 38, a: 0.6 }); }); });
    if (!S.shaken) L.push({ x: world.stree.x * TILE + 16, y: world.stree.y * TILE - 2, r: 36, a: 0.55 });
    world.items.forEach(function (it) { if (it.type === 'shard' && !S.taken[it.id]) L.push({ x: it.x * TILE + 16, y: it.y * TILE + 14, r: 44, a: 0.7 }); });
    return L;
  }
  function drawNight(dk, camX, camY, vw, vh) {
    var l = lctx;
    l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, lightCv.width, lightCv.height);
    l.fillStyle = 'rgba(8,14,44,' + dk.toFixed(3) + ')'; l.fillRect(0, 0, lightCv.width, lightCv.height);
    l.globalCompositeOperation = 'destination-out';
    lightList().forEach(function (L) {
      if (L.x < camX - L.r || L.x > camX + vw + L.r || L.y < camY - L.r || L.y > camY + vh + L.r) return;
      var sx = cam.ox + L.x * SC, sy = cam.oy + L.y * SC, r = L.r * SC;
      var gr = l.createRadialGradient(sx, sy, 0, sx, sy, r);
      gr.addColorStop(0, 'rgba(0,0,0,' + L.a + ')'); gr.addColorStop(0.5, 'rgba(0,0,0,' + (L.a * 0.6) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      l.fillStyle = gr; l.beginPath(); l.arc(sx, sy, r, 0, TAU); l.fill();
    });
    l.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(lightCv, 0, 0);
    ctx.setTransform(SC, 0, 0, SC, cam.ox, cam.oy);
  }
  function drawGlows(dk) {
    ctx.globalCompositeOperation = 'lighter';
    if (dk > 0.05) {
      world.lamps.forEach(function (l) { var x = l.x * TILE + 16, y = l.y * TILE - 12; var g = ctx.createRadialGradient(x, y, 0, x, y, 18); g.addColorStop(0, 'rgba(255,220,120,' + (dk * 0.9) + ')'); g.addColorStop(1, 'rgba(255,220,120,0)'); ctx.fillStyle = g; circ(ctx, x, y, 18); });
      ctx.fillStyle = 'rgba(255,200,90,' + (dk * 0.55) + ')';
      world.houses.forEach(function (hs) { windows(hs).forEach(function (w) { ctx.fillRect(w[0], w[1], 18, 15); }); });
    }
    if (S.delivered > 0) {
      var fx = world.vx * TILE, fy = world.vy * TILE - 38, r = 14 + S.delivered * 5 + Math.sin(T * 3) * 2;
      var g2 = ctx.createRadialGradient(fx, fy, 0, fx, fy, r); g2.addColorStop(0, 'rgba(255,220,100,' + (0.25 + S.delivered * 0.08) + ')'); g2.addColorStop(1, 'rgba(255,220,100,0)');
      ctx.fillStyle = g2; circ(ctx, fx, fy, r);
    }
    if (!S.shaken) {
      var st = world.stree, sx = st.x * TILE + 16, sy = st.y * TILE - 6, al = Math.min(0.9, 0.12 + dk * 1.4);
      for (var i = 0; i < 4; i++) {
        var ph = (T * 0.9 + i * 0.25) % 1, tw = Math.sin(ph * Math.PI);
        ctx.fillStyle = 'rgba(255,240,150,' + (al * tw).toFixed(3) + ')';
        starPath(ctx, sx + Math.cos(i * 1.7) * 11, sy + Math.sin(i * 2.3) * 8, 3.5 * tw + 0.5, 1.2); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ----- UI helpers -----
  function font(sz, bold) { return (bold ? 'bold ' : '') + sz + 'px system-ui, -apple-system, Roboto, sans-serif'; }
  function panel(x, y, w, h, r, fill) { ctx.fillStyle = fill; rrect(ctx, x, y, w, h, r); ctx.fill(); }
  function button(x, y, w, h, label, act, primary) {
    panel(x, y + 4, w, h, 14, 'rgba(0,0,0,0.25)');
    panel(x, y, w, h, 14, primary ? '#ffd84a' : '#fff6df');
    ctx.strokeStyle = '#5a3e22'; ctx.lineWidth = 3; rrect(ctx, x, y, w, h, 14); ctx.stroke();
    ctx.fillStyle = '#4a3218'; ctx.font = font(20, true); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1); ctx.textAlign = 'left';
    ui.push({ x: x, y: y, w: w, h: h, act: act });
  }
  function circleBtn(x, y, r, draw, act, alpha) {
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.fillStyle = 'rgba(20,30,45,0.5)'; circ(ctx, x, y, r);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    draw(x, y); ctx.globalAlpha = 1;
    ui.push({ cx: x, cy: y, r: r + 8, act: act });
  }
  function drawTitle() {
    var g = ctx.createLinearGradient(0, 0, 0, cssH);
    g.addColorStop(0, 'rgba(10,25,50,0.15)'); g.addColorStop(1, 'rgba(10,25,50,0.6)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cssW, cssH);
    var s = clamp(cssW / 380, 0.8, 1.6), cy = cssH * 0.3;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(Math.round(56 * s), true);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillText('Small World', cssW / 2 + 3, cy + 4);
    ctx.fillStyle = '#fff6df'; ctx.fillText('Small World', cssW / 2, cy);
    ctx.font = font(Math.round(18 * s), false); ctx.fillStyle = '#ffe9a8';
    ctx.fillText('a tiny island adventure', cssW / 2, cy + 46 * s);
    starPath(ctx, cssW / 2, cy - 58 * s + Math.sin(T * 2) * 4, 16 * s, 7 * s); ctx.fillStyle = '#ffd84a'; ctx.fill();
    ctx.textAlign = 'left';
    var bw = Math.min(260, cssW - 60), bh = 56, bx = (cssW - bw) / 2, by = cssH * 0.6;
    if (hasSave()) {
      button(bx, by, bw, bh, 'Continue', function () { if (load()) { S.mode = 'play'; } else newGame(); }, true);
      button(bx, by + 74, bw, bh, confirmT > 0 ? 'Tap again to restart' : 'New Game', function () { if (confirmT > 0) { confirmT = 0; newGame(); } else confirmT = 3; }, false);
    } else button(bx, by, bw, bh, 'Play', function () { newGame(); }, true);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = font(13); ctx.textAlign = 'center';
    ctx.fillText('Drag to walk  -  Tap A to talk & act', cssW / 2, cssH - 34); ctx.textAlign = 'left';
  }
  function drawHUD() {
    var pad = 10, y = pad + 20, x = pad + 10;
    ctx.font = font(15, true); ctx.textBaseline = 'middle';
    var entries = [['shard', S.delivered + '/5' + (S.inv.shard ? ' +' + S.inv.shard : '')], ['gem', '' + S.inv.gem], ['shell', '' + S.inv.shell], ['mush', '' + S.inv.mush]];
    var tools = (S.boots ? 1 : 0) + (S.pickaxe ? 1 : 0), wsum = 10;
    entries.forEach(function (e) { wsum += 22 + ctx.measureText(e[1]).width + 12; });
    wsum += tools * 26;
    panel(pad, pad, wsum, 40, 12, 'rgba(20,30,45,0.5)');
    entries.forEach(function (e) {
      drawItemShape(ctx, e[0], x + 9, y + (e[0] === 'shell' ? -2 : 0), e[0] === 'shard' ? 1 : 0.95);
      ctx.fillStyle = '#ffffff'; ctx.fillText(e[1], x + 22, y + 1);
      x += 22 + ctx.measureText(e[1]).width + 12;
    });
    if (S.boots) { drawItemShape(ctx, 'boots', x + 10, y, 1.1); x += 26; }
    if (S.pickaxe) { drawItemShape(ctx, 'pick', x + 10, y, 1.1); x += 26; }
    // top-right buttons
    circleBtn(cssW - 34, 34, 21, function (bx, by) {
      ctx.fillStyle = '#fff6df'; ctx.fillRect(bx - 11, by - 8, 22, 16);
      ctx.strokeStyle = '#5a3e22'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(bx - 4, by - 8); ctx.lineTo(bx - 4, by + 8); ctx.moveTo(bx + 4, by - 8); ctx.lineTo(bx + 4, by + 8); ctx.stroke();
      ctx.fillStyle = '#e4572e'; circ(ctx, bx + 1, by, 2.5);
    }, function () { mapOpen = !mapOpen; sfx('tick'); });
    circleBtn(cssW - 34, 84, 21, function (bx, by) {
      ctx.fillStyle = '#fff6df'; ctx.beginPath(); ctx.moveTo(bx - 10, by - 4); ctx.lineTo(bx - 5, by - 4); ctx.lineTo(bx + 1, by - 10); ctx.lineTo(bx + 1, by + 10); ctx.lineTo(bx - 5, by + 4); ctx.lineTo(bx - 10, by + 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 2;
      if (S.muted) { ctx.beginPath(); ctx.moveTo(bx + 4, by - 5); ctx.lineTo(bx + 11, by + 5); ctx.moveTo(bx + 11, by - 5); ctx.lineTo(bx + 4, by + 5); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(bx + 2, by, 6, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(bx + 2, by, 10, -0.8, 0.8); ctx.stroke(); }
    }, function () { S.muted = !S.muted; save(); });
    // A button
    if (!dialog.active && S.mode === 'play' && !mapOpen) {
      var ax = cssW - 74, ay = cssH - 100, pulse = action ? 1 + Math.sin(T * 6) * 0.04 : 1;
      circleBtn(ax, ay, 40 * pulse, function (bx, by) {
        ctx.fillStyle = action ? '#ffd84a' : 'rgba(255,255,255,0.75)'; ctx.font = font(30, true); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('A', bx, by + 2); ctx.textAlign = 'left';
      }, pressA, action ? 1 : 0.6);
      if (action) {
        ctx.font = font(15, true); var tw = ctx.measureText(action.label).width + 20;
        panel(ax - tw / 2, ay - 74, tw, 26, 13, 'rgba(20,30,45,0.7)');
        ctx.fillStyle = '#ffd84a'; ctx.textAlign = 'center'; ctx.fillText(action.label, ax, ay - 60); ctx.textAlign = 'left';
      }
    }
    // joystick
    if (input.joy) {
      var j = input.joy, dx = j.x - j.ox, dy = j.y - j.oy, len = Math.hypot(dx, dy), m = Math.min(len, 46);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; circ(ctx, j.ox, j.oy, 50);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(j.ox, j.oy, 50, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; circ(ctx, j.ox + (len ? dx / len * m : 0), j.oy + (len ? dy / len * m : 0), 22);
    }
    // tutorial
    if (S.tut > 0 && !dialog.active && !toasts.length) {
      ctx.globalAlpha = clamp(S.tut, 0, 1);
      ctx.font = font(15, true);
      var msg = 'Drag anywhere to walk. Tap A to talk.', mw = ctx.measureText(msg).width + 28;
      panel((cssW - mw) / 2, 118, mw, 34, 17, 'rgba(20,30,45,0.7)');
      ctx.fillStyle = '#fff6df'; ctx.textAlign = 'center'; ctx.fillText(msg, cssW / 2, 136); ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    }
    // toasts
    toasts.forEach(function (t, i) {
      ctx.globalAlpha = clamp(t.life / 0.4, 0, 1) * clamp((t.max - t.life) / 0.15, 0, 1);
      ctx.font = font(15, true);
      var tw2 = Math.min(cssW - 30, ctx.measureText(t.text).width + 28), ty2 = 118 + i * 38;
      panel((cssW - tw2) / 2, ty2, tw2, 30, 15, 'rgba(255,246,223,0.95)');
      ctx.fillStyle = '#4a3218'; ctx.textAlign = 'center'; ctx.fillText(t.text, cssW / 2, ty2 + 16, cssW - 44); ctx.textAlign = 'left';
    });
    ctx.globalAlpha = 1;
  }
  function wrap(text, maxW) {
    var words = text.split(' '), lines = [], cur = '';
    words.forEach(function (w) { var t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; });
    if (cur) lines.push(cur);
    return lines;
  }
  function drawDialog() {
    var d = dialog.cur; if (!d) return;
    var bw = Math.min(cssW - 24, 560), bx = (cssW - bw) / 2, pad = 16;
    ctx.font = font(17);
    if (!dialog.lines) dialog.lines = wrap(d.text, bw - pad * 2);
    var bh = Math.max(110, dialog.lines.length * 24 + 44), by = cssH - bh - 22;
    panel(bx, by + 4, bw, bh, 16, 'rgba(0,0,0,0.25)');
    panel(bx, by, bw, bh, 16, 'rgba(255,248,232,0.97)');
    ctx.strokeStyle = '#5a3e22'; ctx.lineWidth = 3; rrect(ctx, bx, by, bw, bh, 16); ctx.stroke();
    if (d.name) {
      ctx.font = font(15, true); var nw = ctx.measureText(d.name).width + 24;
      panel(bx + 14, by - 15, nw, 28, 14, '#5a3e22');
      ctx.fillStyle = '#ffd84a'; ctx.textBaseline = 'middle'; ctx.fillText(d.name, bx + 26, by - 1);
    }
    ctx.font = font(17); ctx.fillStyle = '#3a2814'; ctx.textBaseline = 'top';
    var left = Math.floor(dialog.shown);
    for (var i = 0; i < dialog.lines.length && left > 0; i++) {
      var ln = dialog.lines[i], part = ln.slice(0, left);
      ctx.fillText(part, bx + pad, by + 24 + i * 24);
      left -= ln.length + 1;
    }
    if (dialog.shown >= d.text.length && Math.sin(T * 6) > -0.3) {
      ctx.fillStyle = '#b5432f'; ctx.beginPath(); ctx.moveTo(bx + bw - 30, by + bh - 22); ctx.lineTo(bx + bw - 18, by + bh - 22); ctx.lineTo(bx + bw - 24, by + bh - 14); ctx.closePath(); ctx.fill();
    }
    ctx.textBaseline = 'middle';
  }
  var mapCv = document.createElement('canvas'); mapCv.width = W; mapCv.height = H;
  function buildMap() {
    var m = mapCv.getContext('2d'), img = m.createImageData(W, H), d = img.data;
    var cols = {}; cols[DEEP] = [45, 111, 179]; cols[SHALLOW] = [91, 179, 222]; cols[SAND] = [238, 215, 158]; cols[GRASS] = [121, 194, 91];
    cols[PATH] = [220, 187, 126]; cols[ROCK] = [140, 146, 153]; cols[CRACK] = [140, 146, 153];
    for (var k = 0; k < W * H; k++) {
      var c = [13, 20, 32];
      if (S.explored[k]) {
        c = cols[world.tile[k]];
        var o = world.obj[k];
        if (o === O_TREE) c = [55, 135, 60]; else if (o === O_HOUSE) c = [196, 72, 62]; else if (o === O_FOUNTAIN) c = [255, 216, 74];
      }
      d[k * 4] = c[0]; d[k * 4 + 1] = c[1]; d[k * 4 + 2] = c[2]; d[k * 4 + 3] = 255;
    }
    m.putImageData(img, 0, 0);
  }
  function drawMap() {
    buildMap();
    ctx.fillStyle = 'rgba(8,12,22,0.88)'; ctx.fillRect(0, 0, cssW, cssH);
    var size = Math.min(cssW - 24, cssH - 150), sc = size / W, mx = (cssW - size) / 2, my = (cssH - size) / 2 + 6;
    ctx.imageSmoothingEnabled = false; ctx.drawImage(mapCv, mx, my, size, size); ctx.imageSmoothingEnabled = true;
    ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 2; ctx.strokeRect(mx, my, size, size);
    world.npcs.forEach(function (n) { if (S.explored[n.y * W + n.x]) { ctx.fillStyle = '#ffffff'; circ(ctx, mx + (n.x + 0.5) * sc, my + (n.y + 0.5) * sc, Math.max(2.5, sc * 0.5)); } });
    var xm = world.xmark;
    if (!S.dug && S.explored[xm.y * W + xm.x]) { ctx.strokeStyle = '#d83a2a'; ctx.lineWidth = 2; var px = mx + (xm.x + 0.5) * sc, py = my + (xm.y + 0.5) * sc; ctx.beginPath(); ctx.moveTo(px - 4, py - 4); ctx.lineTo(px + 4, py + 4); ctx.moveTo(px + 4, py - 4); ctx.lineTo(px - 4, py + 4); ctx.stroke(); }
    if (Math.sin(T * 8) > -0.5) { ctx.fillStyle = '#e4572e'; circ(ctx, mx + S.px / TILE * sc, my + S.py / TILE * sc, Math.max(3.5, sc * 0.7)); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(mx + S.px / TILE * sc, my + S.py / TILE * sc, Math.max(3.5, sc * 0.7), 0, TAU); ctx.stroke(); }
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff6df'; ctx.font = font(20, true);
    ctx.fillText('Island Map  -  ' + explorePct() + '% explored', cssW / 2, my - 22);
    ctx.font = font(14); ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('White dots are villagers. Tap anywhere to close.', cssW / 2, my + size + 24);
    ctx.textAlign = 'left';
    ui = [{ x: 0, y: 0, w: cssW, h: cssH, act: function () { mapOpen = false; } }];
  }
  function drawWin() {
    ctx.fillStyle = 'rgba(8,12,30,0.55)'; ctx.fillRect(0, 0, cssW, cssH);
    var bw = Math.min(cssW - 32, 420), bh = 300, bx = (cssW - bw) / 2, by = (cssH - bh) / 2;
    panel(bx, by, bw, bh, 20, 'rgba(255,248,232,0.97)');
    ctx.strokeStyle = '#5a3e22'; ctx.lineWidth = 3; rrect(ctx, bx, by, bw, bh, 20); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (var i = 0; i < 5; i++) { starPath(ctx, cssW / 2 + (i - 2) * 34, by + 40 + (i % 2) * -6, 12, 5); ctx.fillStyle = '#ffd84a'; ctx.fill(); ctx.strokeStyle = '#d99a14'; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.fillStyle = '#3a2814'; ctx.font = font(24, true); ctx.fillText('Small World shines again!', cssW / 2, by + 88, bw - 24);
    ctx.font = font(16);
    var mins = Math.floor(S.time / 60), secs = Math.floor(S.time % 60);
    ctx.fillText('Time: ' + mins + 'm ' + (secs < 10 ? '0' : '') + secs + 's', cssW / 2, by + 128);
    ctx.fillText('Island explored: ' + explorePct() + '%', cssW / 2, by + 154);
    ctx.fillText('Gems found: ' + S.gemsTotal + ' / 30', cssW / 2, by + 180);
    ctx.textAlign = 'left';
    button(bx + 30, by + bh - 76, bw - 60, 52, 'Keep exploring', function () { S.mode = 'play'; save(); }, true);
  }

  // ================= input =================
  function hit(x, y) {
    for (var i = ui.length - 1; i >= 0; i--) {
      var b = ui[i];
      if (b.r !== undefined) { if (Math.hypot(x - b.cx, y - b.cy) <= b.r) return b; }
      else if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }
  cv.addEventListener('pointerdown', function (e) {
    e.preventDefault(); unlockAudio();
    var x = e.clientX, y = e.clientY, b = hit(x, y);
    if (b) { b.act(); return; }
    if (S.mode === 'play' && dialog.active) { advance(); return; }
    if (S.mode === 'play' && !mapOpen && !input.joy) {
      input.joy = { id: e.pointerId, ox: x, oy: y, x: x, y: y };
      try { cv.setPointerCapture(e.pointerId); } catch (err) { }
    }
  }, { passive: false });
  cv.addEventListener('pointermove', function (e) { var j = input.joy; if (j && j.id === e.pointerId) { j.x = e.clientX; j.y = e.clientY; } });
  function endPtr(e) { if (input.joy && input.joy.id === e.pointerId) input.joy = null; }
  cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase(); unlockAudio();
    if (k === ' ' || k === 'e' || k === 'enter') {
      if (S.mode === 'title') { if (hasSave() && load()) S.mode = 'play'; else newGame(); }
      else if (S.mode === 'win') { S.mode = 'play'; }
      else if (mapOpen) mapOpen = false;
      else pressA();
      e.preventDefault(); return;
    }
    if (k === 'm' && S.mode === 'play') { mapOpen = !mapOpen; return; }
    input.keys[k] = true;
    if (k.indexOf('arrow') === 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { input.keys[e.key.toLowerCase()] = false; });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { save(); input.joy = null; input.keys = {}; } });
  window.addEventListener('pagehide', save);

  // ================= main loop =================
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    update(dt); draw();
    requestAnimationFrame(frame);
  }
  resize();
  requestAnimationFrame(frame);

  // ================= test hooks =================
  window.__sw = {
    world: world, get S() { return S; }, talk: talk, pressA: pressA, newGame: newGame, load: load, save: save,
    findAction: function () { return findAction(); }, advanceAll: function () { var n = 0; while (dialog.active && n++ < 50) { dialog.shown = 1e9; advance(); } },
    setTime: function (t) { S.time = t; }, teleport: function (tx, ty) { S.px = tx * TILE + 16; S.py = ty * TILE + 20; markExplored(); },
    openMap: function (v) { mapOpen = v; }, dialog: dialog,
    validate: function () {
      var errs = [], w = world, r0 = w.reach0, r1 = w.reach1, ra = w.reachAll;
      w.items.forEach(function (it) {
        var k = it.y * W + it.x;
        if (it.tag === 'cave') { if (!ra[k] && !(Math.abs(it.x - w.cave.x) <= 1)) errs.push('cave item unreachable'); }
        else if (it.tag === 'islet' || (w.islet && Math.hypot(it.x - w.islet.x, it.y - w.islet.y) < 4)) { if (!r1[k]) errs.push('islet item ' + it.id + ' unreachable with boots'); if (r0[k]) errs.push('islet reachable without boots!'); }
        else if (Math.abs(it.x - w.cave.x) <= 1 && Math.abs(it.y - w.cave.y) <= 1) { /* inside cave */ }
        else if (!r0[k]) errs.push(it.type + ' ' + it.id + ' unreachable at ' + it.x + ',' + it.y);
      });
      w.npcs.forEach(function (n) { var ok = DIRS4.some(function (d) { return r0[(n.y + d[1]) * W + n.x + d[0]]; }); if (!ok) errs.push('npc ' + n.id + ' unreachable'); });
      var c = w.cave; if (!DIRS4.some(function (d) { return r0[(c.cy + d[1]) * W + c.cx + d[0]]; })) errs.push('crack not reachable');
      var st = w.stree; if (!DIRS4.some(function (d) { return r0[(st.y + d[1]) * W + st.x + d[0]]; })) errs.push('special tree not reachable');
      if (!r0[w.xmark.y * W + w.xmark.x]) errs.push('xmark unreachable');
      if (!w.islet) errs.push('no islet');
      var counts = {}; w.items.forEach(function (it) { counts[it.type] = (counts[it.type] || 0) + 1; });
      var baseGems = w.items.filter(function (it) { return it.type === 'gem' && r0[it.y * W + it.x]; }).length;
      if (baseGems < 20) errs.push('only ' + baseGems + ' gems reachable without tools');
      if ((counts.shell || 0) < 6) errs.push('not enough shells'); if ((counts.mush || 0) < 4) errs.push('not enough mushrooms');
      return { errs: errs, counts: counts, baseGems: baseGems, isletDir: w.isletDir, npcs: w.npcs, cave: w.cave, stree: w.stree, xmark: w.xmark, islet: w.islet && { x: w.islet.x, y: w.islet.y }, village: [w.vx, w.vy] };
    }
  };
})();
