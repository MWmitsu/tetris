/* LST 実戦（LST積み∞ のレベル 4）の先読み案内。いまのミノを「どこへ置く／ホールドへ入れる」の 1 手だけを決める。
   依存: window.TT（engine.js）、window.TT_LST（lst_loop.js）、window.TT_LSTRULE（lst_rule.js）。DOM・保存データには触らない。

   考え方
     - 盤面を 2 つに分ける。井戸側 5 列は「段ごとのマス」、反対側 5 列は「列の高さ」（穴が無ければ高さだけで表せる）。
     - いま・ホールド・ネクスト 5 個の先に、「1 巡の残りの種類」から作った続き 2 個を足して先読みする（ビームサーチ）。
       続きは 4 通り作り、どの続きでも損の少ない手を選ぶ。残りの種類は、配られたミノを数えれば分かる情報だけを使う（本当の並び順は見ない）。
     - 井戸側の手は、手順表の手とテトリス（TT_LSTRULE.sureMoves）、それに土台（表に無い形から表の形になる置き方）だけ。
       反対側は穴を作らない置き方だけ。それで案が無いときだけ、井戸側も「穴も直せない段差も作らない置き方」まで広げて読み直す。
       （ひさしの下の空きがすでに残っている形では、広げるのは最初の 1 手だけ。続きまで広げると計算が長くなりすぎる）
     - 反対側の形の良さは「この先どれだけ穴なしで置き続けられるか」を反復計算した表（起動時でなく、最初に使うときに 1 回だけ作る）。
     - 計算はすべて左端で積む向きで行い、右端のときは左右を入れ替えて使う。

   約束
     - 同じ局面なら必ず同じ答え（混ぜる順の種を局面から作る。時間で探索を打ち切らない）。
     - 時間が足りないときは途中で返り、続きは次の run で行う（答えが遅れるだけで、変わらない）。

   限界（知っておくこと）
     - 反対側の積み方に決まった型は無い。ここで出すのは「計算上、次のミノを置きやすい形」で、上級者の積み方と同じとは限らない。
     - 反対側に空き（穴やひさし）がある盤面と、井戸側に反対側からしか届かない空きがある盤面は扱わない（open が null を返す）。
     - 真上から落とすだけの置き方しか使わない（T-Spin ダブルを除く）。

   使い方: job = TT_LSTPLAN.open({ side, grid, cur, next, hold, canHold, rest }); while (!TT_LSTPLAN.run(job, 6)) …; job.result
     result = { act: "place" | "hold" | "none", piece, cells, rot, px, py, kind }
       act "hold" のとき piece・cells は、ホールドのあとに出るミノとその置き場所。
       kind: "tsd" T-Spin ダブル / "waste" T を反対側へ / "F" 反対側 / "clean" 井戸側の、穴を作らない置き方 / ほかは TT_LSTRULE.advise の kind と同じ */
(function () {
  "use strict";
  var E = window.TT, L = window.TT_LST, RU = window.TT_LSTRULE;
  if (!E || !L || !RU || !RU.sureMoves) return;
  var R = E.ROWS, C = E.COLS;
  var MIR = { L: "J", J: "L", S: "Z", Z: "S" }, SIX = ["O", "I", "J", "L", "S", "Z"];
  function mir(side, p) { return (side === "R" && MIR[p]) ? MIR[p] : p; }
  function now() { return performance.now(); }

  /* 点の付け方。重みは自動プレイ（調整用の配牌）で決めた値。
       tsd / tetris / waste … その手で起きたことの点（T-Spin ダブル・テトリス・T の無駄）、up / pre … 底上げ・先置きの手
       flat … 反対側の形の良さ、surHi / surHiW / surLoW … 余りの段が多すぎる・足りないときの減点
       lift … 井戸の両隣の段差、pocket … ひさしの下の空き、slot / arm … T の穴ができている / 屋根だけある
       life0〜3 … 井戸側へ次に置けるミノが 0・1・2・3 種類以上のとき、high / highW … 高く積みすぎ、holdT … T をホールドしている */
  var W = {
    K: 4, ext: 2, beam: 20, tsd: 42.9, tetris: 11.6, waste: -40, up: -3.3, pre: -6.2,
    flat: 19.5, surHi: 2.25, surHiW: 4, surLoW: 2.87, lift: 11.9, pocket: 30, slot: 23.8, arm: 1.5,
    life0: -80, life1: -17.3, life2: 5.3, life3: 11.6, high: 12.1, highW: 6.5, holdT: 6.6
  };
  var TOP = 18, REGRET = -60;   // 先読みで使う高さの上限（21 段目に届かないように）／ 1 通りの続きで付ける差の下限

  // ---------- 反対側 5 列 ----------
  // PROF[ミノ] = 向きごとの { w 幅, bot 列ごとの下端, cnt 列ごとのマス数, cells [[下からの段, 左からの列]…] }
  var PROF = {};
  E.ORDER.forEach(function (p) {
    var seen = {}, rot, cs, minC, maxR, w, bot, cnt, key;
    PROF[p] = [];
    for (rot = 0; rot < 4; rot++) {
      cs = E.absCells(p, rot, 0, 0);
      minC = Math.min.apply(null, cs.map(function (c) { return c[1]; })); maxR = Math.max.apply(null, cs.map(function (c) { return c[0]; }));
      cs = cs.map(function (c) { return [maxR - c[0], c[1] - minC]; });
      w = 1 + Math.max.apply(null, cs.map(function (c) { return c[1]; })); bot = []; cnt = [];
      while (bot.length < w) { bot.push(99); cnt.push(0); }
      cs.forEach(function (c) { bot[c[1]] = Math.min(bot[c[1]], c[0]); cnt[c[1]]++; });
      key = bot.join() + "|" + cnt.join(); if (seen[key]) continue;
      seen[key] = 1; PROF[p].push({ w: w, bot: bot, cnt: cnt, cells: cs });
    }
  });
  // 高さ h に、ミノ p を穴なしで置く方法すべて。{ h 置いたあとの高さ, j 左端の列, base 下端の段, o 向き }
  function fPlaces(h, p) {
    var out = [], pr = PROF[p], a, j, i, o, base, h2;
    for (a = 0; a < pr.length; a++) {
      o = pr[a];
      for (j = 0; j + o.w <= 5; j++) {
        base = h[j] - o.bot[0];
        if (base < 0) continue;
        for (i = 1; i < o.w && h[j + i] - o.bot[i] === base; i++) { /* 下端がぴったり合う列を数える */ }
        if (i < o.w) continue;
        h2 = h.slice(); for (i = 0; i < o.w; i++) h2[j + i] = base + o.bot[i] + o.cnt[i];
        out.push({ h: h2, j: j, base: base, o: o });
      }
    }
    return out;
  }
  function min5(h) { return Math.min(h[0], h[1], h[2], h[3], h[4]); }
  function max5(h) { return Math.max(h[0], h[1], h[2], h[3], h[4]); }

  // 形の良さの表。状態＝いちばん低い列を 0 とした高さの差（6 段まで。9,031 通り）。
  //   値＝「ミノが 1 個来るたびに、穴なしで置ければ 1 点、置けなければ −1 点」を先まで足したもの（先ほど小さく数える）。
  //   井戸側の壁に使う L・S（左端で積む向き）は、反対側へ来る割合が小さいので重みを下げる。
  var CAP = 6, VT = null, VI = null, VST = null;
  function vIndex(h) {
    var m = min5(h), k = 0, i, d;
    for (i = 0; i < 5; i++) { d = h[i] - m; k = k * (CAP + 1) + (d > CAP ? CAP : d); }
    return VI[k];
  }
  function buildV() {
    var t0 = now(), n = Math.pow(CAP + 1, 5), hs = [], PW = [1, 1, 1, .35, .35, 1], sumW = 4.7, G = .95, st = [], to = [], k, i, x, h, p, it, V, N, S, s, best, v, e, diff = 0;
    VI = new Int16Array(n);
    for (k = 0; k < n; k++) {
      h = []; x = k; for (i = 4; i >= 0; i--) { h[i] = x % (CAP + 1); x = Math.floor(x / (CAP + 1)); }
      if (min5(h)) { VI[k] = -1; continue; }
      VI[k] = hs.length; hs.push(h);
    }
    S = hs.length;
    for (i = 0; i < S; i++) for (p = 0; p < 6; p++) {
      st.push(to.length);
      fPlaces(hs[i], SIX[p]).forEach(function (m) { if (max5(m.h) - min5(m.h) <= CAP) to.push(vIndex(m.h)); });
    }
    st.push(to.length); st = Int32Array.from(st); to = Int16Array.from(to);
    V = new Float64Array(S);
    for (it = 0; it < 80; it++) {
      N = new Float64Array(S); diff = 0;
      for (i = 0; i < S; i++) {
        s = 0;
        for (p = 0; p < 6; p++) {
          best = -1 + G * V[i]; e = st[i * 6 + p + 1];
          for (x = st[i * 6 + p]; x < e; x++) { v = 1 + G * V[to[x]]; if (v > best) best = v; }
          s += PW[p] * best;
        }
        N[i] = s / sumW; if (Math.abs(N[i] - V[i]) > diff) diff = Math.abs(N[i] - V[i]);
      }
      V = N;
    }
    VT = V; VST = { states: S, residual: diff, ms: now() - t0 };
  }
  function fVal(h) { return VT[vIndex(h)] - VT[0]; }

  // ---------- 井戸側 5 列 ----------
  // u = 下の段からの配列。1 段は 5 ビット（ビット k = 壁から k 列目）。計算した結果は覚えておく（答えそのものは覚えない）。
  var UC = {}, AC = {}, LC = {}, memo = 0, MEMO_MAX = 20000;
  function trim() { UC = {}; AC = {}; LC = {}; memo = 0; }
  // 時間の区切り: 新しい形を計算する直前に見る。この回に 1 つ以上計算していて期限を過ぎていたら、いったん抜ける。
  //   やり直しても、計算済みの形は覚えているので必ず前へ進む。
  var CUT = { cut: true }, limit = Infinity, fresh = 0;
  function heavy() { if (fresh && now() > limit) throw CUT; fresh++; memo++; }

  function boardOf(u, h) {
    var g = E.emptyGrid(), i, j;
    for (i = 0; i < u.length; i++) for (j = 0; j < 5; j++) if (u[i] >> j & 1) g[R - 1 - i][j] = "x";
    for (j = 0; j < 5; j++) for (i = 0; i < h[j]; i++) g[R - 1 - i][5 + j] = "x";
    return g;
  }
  function readU(side, g) {
    var u = [], r, j, m;
    for (r = R - 1; r >= 0; r--) { m = 0; for (j = 0; j < 5; j++) if (g[r][L.col(side, j)]) m |= 1 << j; u.push(m); }
    while (u.length && !u[u.length - 1]) u.pop();
    return u;
  }
  // 反対側の高さ。空き（上にマスがある空きマス）があるときは null
  function readH(side, g) {
    var h = [], j, r, c;
    for (j = 0; j < 5; j++) {
      c = L.col(side, 5 + j);
      for (r = 0; r < R && !g[r][c]; r++) { /* 上から最初のマスまで */ }
      h.push(R - r);
      for (; r < R; r++) if (!g[r][c]) return null;
    }
    return h;
  }
  // 形の情報: broken 崩れ、lift 段差、pockets ひさしの下の空き、t 次の T の段、slot いま入る T の穴の段（無ければ -1）、tops 列の高さ、table 表の形か
  function uInfo(u) {
    var key = u.join(), x = UC[key], g, hl, sl, lift = 0, i, tops = [0, 0, 0, 0, 0];
    if (x) return x;
    heavy();
    g = boardOf(u, [16, 16, 16, 16, 16]);   // 反対側は埋まっているものとして、井戸側だけを見る
    hl = RU.health(g, "L", { noTuck: true });
    for (i = 0; i < hl.stuck.length; i++) lift = hl.stuck[i].lift < 0 ? 99 : Math.max(lift, hl.stuck[i].lift);
    sl = RU.tsdSlots(g, "L").filter(function (s) { return s.lines === 2; });
    function solid(j) { for (var q = 0; q < u.length; q++) if (!(u[q] >> j & 1)) return q; return u.length; }
    u.forEach(function (row, q) { for (var j = 0; j < 5; j++) if (row >> j & 1) tops[j] = q + 1; });
    return (UC[key] = { key: key, broken: hl.level === "broken", clean: hl.level === "ok", tops: tops, table: RU.onTable(g, "L"), raise: RU.upOnly(g, "L"), lift: lift, pockets: hl.pockets.length, arms: hl.arms.length, t: Math.max(solid(1), solid(3)), top: u.length, slot: sl.length ? sl[0].h : -1 });
  }
  // T-Spin ダブルのあとの井戸側（消える 2 段を抜く）
  function uTsd(u, x) { var v = u.slice(0, x).concat(u.slice(x + 2)); while (v.length && !v[v.length - 1]) v.pop(); return v; }
  // 井戸側に置く手。{ u 置いたあと, h 反対側（変わるときだけ）, cleared, kind, cells（左端で積む向き） }
  function uMoves(u, h, piece, wide) {
    var mn = min5(h), x = uInfo(u), key, a, g, sm;
    // 反対側の高さで変わるのは「余りが 2 段以上か」（底上げの手）だけ。I はテトリスになるかも高さで変わる
    key = x.key + "|" + piece + "|" + (piece === "I" ? mn : mn - (x.t + 1) >= 2); a = AC[key];
    if (!a) {
      heavy(); g = boardOf(u, [mn, mn, mn, mn, mn]); sm = RU.sureMoves(g, "L", piece, true);
      a = AC[key] = { table: sm.table, list: sm.moves.map(function (m) {
        var ev = RU.lockEvent(g, { piece: piece, rot: m.rot, px: m.px, py: m.py }, false, 0);
        return { u: readU("L", ev.grid), h: null, cleared: ev.cleared, kind: m.kind, cells: m.cells };
      }) };
    }
    if (wide) return a.list.concat(baseMoves(u, h, piece, x, true));
    return a.table ? a.list : baseMoves(u, h, piece, x);
  }
  // 土台: 表に無い形から表の形になる置き方。反対側の列にまたがってよい（TT_LSTRULE の土台と同じ条件。selfTest で突き合わせる）
  //   wide のときは、表の形にならなくても、穴・新しいひさしの下の空き・直せない段差を作らなければよい。
  function baseMoves(u, h, piece, x, wide) {
    var out = [], pr = PROF[piece], a, o, j, i, c, base, ok, u2, h2, y, cells;
    for (a = 0; a < pr.length; a++) {
      o = pr[a];
      for (j = 0; j < 5; j++) {
        if (j + o.w > 10 || (j <= 2 && j + o.w > 2)) continue;   // 井戸の列（壁から 2 列目の次）には入れない
        base = 0;
        for (i = 0; i < o.w; i++) { c = j + i; base = Math.max(base, (c < 5 ? x.tops[c] : h[c - 5]) - o.bot[i]); }
        h2 = h; ok = true;
        for (i = 0; i < o.w; i++) {
          c = j + i - 5; if (c < 0) continue;
          if (h[c] !== base + o.bot[i]) { ok = false; break; }   // 反対側に空きを作る
          if (h2 === h) h2 = h.slice();
          h2[c] = base + o.bot[i] + o.cnt[i];
        }
        if (!ok) continue;
        u2 = u.slice(); cells = [];
        for (i = 0; i < 4; i++) {
          c = o.cells[i]; cells.push([R - 1 - base - c[0], j + c[1]]);
          if (j + c[1] >= 5) continue;
          while (u2.length <= base + c[0]) u2.push(0);
          u2[base + c[0]] |= 1 << (j + c[1]);
        }
        if (u2.length > TOP) continue;
        y = uInfo(u2);
        if (y.table && y.clean) out.push({ u: u2, h: h2, cleared: 0, kind: x.raise ? "up" : x.table ? "clean" : "base", cells: cells });
        else if (wide && !y.broken && y.pockets <= x.pockets && y.lift < 99) out.push({ u: u2, h: h2, cleared: 0, kind: "clean", cells: cells });
      }
    }
    return out;
  }
  // 続けやすさ: 次に井戸側へ置けるミノの種類の数（T の穴ができているときは、T-Spin ダブルのあとの形で見る）。-1 = 続けられない
  function uLife(u) {
    var x = uInfo(u), v = LC[x.key], w = u, xi = x, n = 0, m;
    if (v != null) return v;
    if (x.slot >= 0) { w = uTsd(u, x.slot); xi = uInfo(w); }
    if (xi.slot >= 0) n = 6;
    else if (xi.broken) n = -1;
    else {
      m = Math.min(16, xi.t + 1); m = [m, m, m, m, m];
      SIX.forEach(function (p) { if (uMoves(w, m, p).some(function (q) { return q.kind !== "tetris" && !uInfo(q.u).broken; })) n++; });
    }
    return (LC[x.key] = n);
  }

  // ---------- 先読み ----------
  function leaf(s) {
    var x = uInfo(s.u), mn = min5(s.h), hi = Math.max(max5(s.h), x.top), sur = mn - (x.t + 1), n = uLife(s.u), v = W.flat * fVal(s.h);
    if (sur > W.surHi) v -= W.surHiW * (sur - W.surHi); else if (sur < 0) v += W.surLoW * sur;
    v -= x.lift >= 99 ? 400 : W.lift * x.lift;
    v -= W.pocket * x.pockets;
    if (x.slot >= 0) v += W.slot; else if (x.arms) v += W.arm;
    if (hi > W.high) v -= W.highW * (hi - W.high);
    if (s.hold === "T") v += W.holdT;
    return v + (n < 0 ? 2 * W.life0 : n === 0 ? W.life0 : n === 1 ? W.life1 : n === 2 ? W.life2 : W.life3);
  }
  // 状態 s でミノ p を置く手をすべて出す（s は変えない）
  function expand(s, p, wide) {
    var x = uInfo(s.u), out = [], f, i, ms, m;
    // T の穴に 2 段そろっていれば「入れる」だけ。入れると崩れるときは、ほかの置き方（反対側）を出す
    if (p === "T" && x.slot >= 0 && min5(s.h) >= x.slot + 2 && !uInfo(uTsd(s.u, x.slot)).broken) {
      return [{ u: uTsd(s.u, x.slot), h: s.h.map(function (v) { return v - 2; }), r: W.tsd, mv: { kind: "tsd" } }];
    }
    if (p !== "T") {
      ms = uMoves(s.u, s.h, p, wide);
      for (i = 0; i < ms.length; i++) {
        m = ms[i];
        out.push({ u: m.u, h: m.h || (m.cleared ? s.h.map(function (v) { return v - m.cleared; }) : s.h), r: m.kind === "tetris" ? W.tetris : m.kind === "up" ? W.up : m.kind === "pre" ? W.pre : 0, mv: m });
      }
    }
    f = fPlaces(s.h, p);
    for (i = 0; i < f.length; i++) out.push({ u: s.u, h: f[i].h, r: p === "T" ? W.waste : 0, mv: { kind: p === "T" ? "waste" : "F", f: f[i] } });
    return out;
  }
  // 並び seq の先読み。最後まで残った状態を点の高い順に返す（それぞれ最初の手 first を持つ）
  function search(u, h, seq, hold, canHold, wide) {
    var beam = [{ u: u, h: h, hold: hold, i: 0, r: 0, first: null, sc: 0 }], D = seq.length, depth, nx, seen, b, s, ch, p, h2, ni, opts, j, e, xi, st, key;
    for (depth = 0; depth < D; depth++) {
      nx = []; seen = {};
      for (b = 0; b < beam.length; b++) {
        s = beam[b]; if (s.i >= D) { nx.push(s); continue; }
        for (ch = 0; ch < 2; ch++) {            // 0: いまのミノを置く / 1: ホールドと入れ替えて置く（空ならネクストを置く）
          if (!ch) { p = seq[s.i]; h2 = s.hold; ni = s.i + 1; }
          else {
            if (depth === 0 && !canHold) break;
            h2 = seq[s.i];
            if (s.hold) { if (s.hold === h2) break; p = s.hold; ni = s.i + 1; }
            else { if (s.i + 1 >= D) break; p = seq[s.i + 1]; ni = s.i + 2; }
          }
          opts = expand(s, p, wide && (depth === 0 || !uInfo(s.u).pockets));
          for (j = 0; j < opts.length; j++) {
            e = opts[j]; if (e.u.length > TOP || max5(e.h) > TOP) continue;
            xi = uInfo(e.u); if (xi.broken) continue;
            st = { u: e.u, h: e.h, hold: h2, i: ni, r: s.r + e.r, first: s.first || { act: ch ? "hold" : "place", piece: p, mv: e.mv, u: e.u, h: e.h }, sc: 0 };
            st.sc = st.r + leaf(st);
            key = xi.key + "|" + e.h.join() + "|" + h2 + "|" + ni;
            if (seen[key] != null) { if (nx[seen[key]].sc < st.sc) nx[seen[key]] = st; continue; }
            seen[key] = nx.length; nx.push(st);
          }
        }
      }
      if (!nx.length) break;
      nx.sort(function (a, c) { return c.sc - a.sc; });
      beam = nx.slice(0, W.beam);
    }
    return beam[0].first ? beam : [];
  }

  function rng(seed) { var s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
  function hash(str) { var x = 2166136261, i; for (i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
  function shuffle(a, rnd) { var i, j, t; a = a.slice(); for (i = a.length - 1; i > 0; i--) { j = Math.floor(rnd() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function moveKey(f) { return f.act + f.piece + (f.mv.f ? "F" + f.mv.f.j + "," + f.mv.f.o.bot.join("") + f.mv.f.o.cnt.join("") : f.mv.cells ? E.cellKey(f.mv.cells) : f.mv.kind); }

  /* 先読みを始める。o = { side, grid, cur, next（見えている分）, hold, canHold, rest（いまの 1 巡で、まだ見えていない種類。順番は問わない） }
     この読み方で表せない盤面（反対側に空きがある、井戸側に反対側からしか届かない空きがある）のときは null。 */
  function open(o) {
    var h = readH(o.side, o.grid), u, m, seq, hold, rest, rnd, k, x, job;
    if (!h) return null;
    if (!VT) buildV();
    if (memo > MEMO_MAX) trim();
    m = function (p) { return mir(o.side, p); };
    u = readU(o.side, o.grid); if (uInfo(u).broken) return null;
    seq = [o.cur].concat(o.next).map(m); hold = o.hold ? m(o.hold) : null; rest = (o.rest || []).map(m).sort();
    job = { side: o.side, grid: o.grid, u: u, h: h, hold: hold, canHold: !!o.canHold, seqs: [], k: 0, n: 0, acc: {}, wide: false, runs: 0, ms: 0, slice: 0, result: null };
    rnd = rng(hash([u.join(), h.join(), seq.join(""), hold, job.canHold, rest.join("")].join("|")));
    for (k = 0; k < W.K; k++) {
      x = shuffle(rest, rnd);
      while (x.length < W.ext) x = x.concat(shuffle(E.ORDER, rnd));   // 次の巡は何が来るか分からないので、でたらめに足す
      job.seqs.push(seq.concat(x.slice(0, W.ext)));
    }
    return job;
  }
  // 続きを ms ミリ秒ぶん計算する（省略すると最後まで）。終わったら true（job.result に答え）。
  function run(job, ms) {
    var t0 = now(), k0 = job.k, beam, i, key, loc, a, d;
    if (job.result) return true;
    limit = ms == null ? Infinity : t0 + ms; fresh = 0; job.runs++;
    try {
      for (;;) {
        if (job.k >= job.seqs.length) {
          job.result = choose(job);
          if (job.result.act !== "none" || job.wide) break;
          job.result = null; job.wide = true; job.k = k0 = 0; job.n = 0; job.acc = {};   // 案が無い: 井戸側の置き方を広げて読み直す
        }
        if (job.k > k0 && now() > limit) throw CUT;
        beam = search(job.u, job.h, job.seqs[job.k], job.hold, job.canHold, job.wide); job.k++;
        if (!beam.length) continue;
        job.n++; loc = {};
        // 最初の手ごとに、この続きでいちばん良い結果との差を足していく
        for (i = 0; i < beam.length; i++) {
          key = moveKey(beam[i].first); if (loc[key]) continue;
          loc[key] = 1; a = job.acc[key] || (job.acc[key] = { sum: 0, n: 0, first: beam[i].first });
          a.sum += Math.max(REGRET, beam[i].sc - beam[0].sc); a.n++;
        }
      }
    } catch (e) { if (e !== CUT) throw e; } finally { limit = Infinity; }   // 期限を残さない（run の外からの計算が途中で抜けないように）
    d = now() - t0; job.ms += d; if (d > job.slice) job.slice = d;
    return !!job.result;
  }
  // 差の合計がいちばん小さい手から順に、本物の盤面へ置いてみて、崩れにならないものを答えにする
  function choose(job) {
    var list = Object.keys(job.acc).map(function (key) { var a = job.acc[key]; return { f: a.first, v: a.sum + REGRET * (job.n - a.n) }; }), i, r;
    list.sort(function (a, b) { return b.v - a.v; });
    for (i = 0; i < list.length; i++) { r = real(job, list[i].f); if (r) { job.pick = list[i].f; return r; } }
    return { act: "none" };
  }
  function real(job, f) {
    var side = job.side, g = job.grid, piece = mir(side, f.piece), mv = f.mv, cells, key, d = null, ds, i, sl, ev;
    if (mv.kind === "tsd") {
      sl = RU.tsdSlots(g, side).filter(function (s) { return s.lines === 2; })[0]; if (!sl) return null;
      cells = sl.cells; d = { rot: 2, px: (side === "R" ? 7 : 2) - 1, py: sl.py };
    } else {
      cells = mv.f ? mv.f.o.cells.map(function (c) { return [R - 1 - (mv.f.base + c[0]), L.col(side, 5 + mv.f.j + c[1])]; })
        : mv.cells.map(function (c) { return [c[0], L.col(side, c[1])]; });
      key = E.cellKey(cells); ds = RU.drops(g, piece);
      for (i = 0; i < ds.length && !d; i++) if (E.cellKey(ds[i].cells) === key) d = ds[i];
      if (!d) return null;
    }
    ev = RU.lockEvent(g, { piece: piece, rot: d.rot, px: d.px, py: d.py }, mv.kind === "tsd", 0);
    if (RU.health(ev.grid, side).level === "broken") return null;
    return { act: f.act, piece: piece, cells: cells, rot: d.rot, px: d.px, py: d.py, kind: mv.kind };
  }

  // ---------- 検算 ----------
  /* { ok, cases, fails, plays, table } を返す。
       表       … 状態の数と、反復計算が落ち着いていること
       反対側   … 置き方の一覧が、実エンジンで真上から落とした結果（空きを作らないもの）と一致（左右）
       土台     … 判定器（lst_rule.js）の土台と一致。広げた置き方（clean）は、実エンジンで置いても崩れない
       通し     … 決まった配牌を案内どおりに置く（左右 × 始め方 2 種）。読みの次の形が本物の盤面と一致し、崩れない
       同じ答え … 覚え書きが空・細切れの計算・残りの種類の並べ替えでも答えが変わらない。左右を入れ替えると答えも左右が入れ替わる */
  function selfTest() {
    var fails = [], cases = 0, rnd = rng(20260101), plays = [];
    function eq(a, b, what) { cases++; if (JSON.stringify(a) !== JSON.stringify(b)) fails.push(what + ": " + JSON.stringify(a) + " / " + JSON.stringify(b)); }
    function flip(g) { return g.map(function (row) { return row.slice().reverse(); }); }
    function setOf(list) { return list.map(function (c) { return E.cellKey(c); }).sort(); }
    var i, j, h, u, g, side, p, nFar = 0, nBase = 0, nClean = 0;

    buildV();
    eq([VST.states, VST.residual < .02], [9031, true], "table");

    for (i = 0; i < 60; i++) {
      h = [0, 0, 0, 0, 0].map(function () { return Math.floor(rnd() * 6); }); side = i % 2 ? "R" : "L"; g = boardOf([], h); if (side === "R") g = flip(g);
      E.ORDER.forEach(function (q) {
        var real1 = RU.drops(g, q).filter(function (d) {
          var g2; if (d.cells.some(function (c) { return side === "R" ? c[1] > 4 : c[1] < 5; })) return false;
          g2 = E.cloneGrid(g); E.lock(g2, q, d.rot, d.px, d.py); return !!readH(side, g2);
        });
        nFar += real1.length;
        eq(setOf(fPlaces(h, mir(side, q)).map(function (m) { return m.o.cells.map(function (c) { return [R - 1 - m.base - c[0], L.col(side, 5 + m.j + c[1])]; }); })), setOf(real1.map(function (d) { return d.cells; })), "far " + side + " " + q + " " + h.join());
      });
    }

    // 土台: 空の盤面と、反対側だけ積んだ盤面・井戸側に 1 個置いた盤面
    for (i = 0; i < 40; i++) {
      h = [0, 0, 0, 0, 0].map(function () { return Math.floor(rnd() * 4); }); u = i % 4 === 0 ? [] : i % 4 === 1 ? [27] : i % 4 === 2 ? [27, 27] : [3, 3];
      g = boardOf(u, h);
      SIX.forEach(function (q) {
        if (RU.sureMoves(g, "L", q, true).table) return;
        baseMoves(u, h, q, uInfo(u), true).forEach(function (m) {
          if (m.kind !== "clean") { nBase++; return; }
          var g2 = E.cloneGrid(g); nClean++; cases++;
          m.cells.forEach(function (c) { if (g2[c[0]][c[1]]) fails.push("clean overlaps " + u.join() + " " + q); g2[c[0]][c[1]] = "x"; });
          if (RU.health(E.clearLines(g2).grid, "L").level === "broken") fails.push("clean breaks " + u.join() + " " + q + " " + h.join() + " " + E.cellKey(m.cells));
        });
        eq(setOf(baseMoves(u, h, q, uInfo(u)).map(function (m) { return m.cells; })), setOf(RU.sureMoves(g, "L", q).moves.filter(function (m) { return RU.drops(g, q).length && readH("L", RU.lockEvent(g, { piece: q, rot: m.rot, px: m.px, py: m.py }, false, 0).grid); }).map(function (m) { return m.cells; })), "base " + u.join() + " " + q + " " + h.join());
      });
    }

    if (nFar < 400 || nBase < 25 || nClean < 40) fails.push("too few placements compared " + [nFar, nBase, nClean].join("/"));   // 空どうしの比較で合格しないように

    ["L", "R"].forEach(function (s) {
      [true, false].forEach(function (form) {
        var r2 = rng(form ? 11 : 12), b = E.emptyGrid(), q = [], hold = null, can = true, cur, dealt = 0, n = 0, o, job, res, j2, o2, a, ev, st = { side: s, form: form, pieces: 0, tsd: 0, end: "" }, g0, r, c;
        function next() { while (q.length < 14) q = q.concat(shuffle(E.ORDER, r2).map(function (x) { return mir(s, x); })); dealt++; return q.shift(); }
        if (form) { g0 = RU.canon("A", 1); for (r = 0; r < R; r++) for (c = 0; c < 5; c++) if (g0[r][c]) b[r][L.col(s, c)] = "x"; for (r = 0; r < 3; r++) for (c = 5; c < 10; c++) b[R - 1 - r][L.col(s, c)] = "x"; }
        cur = next();
        while (st.pieces < 84) {
          while (q.length < 14) q = q.concat(shuffle(E.ORDER, r2).map(function (x) { return mir(s, x); }));
          o = { side: s, grid: b, cur: cur, next: q.slice(0, 5), hold: hold, canHold: can, rest: q.slice(5, 5 + (7 - (dealt + 5) % 7) % 7) };
          job = open(o); if (!job) { st.end = "null"; fails.push("play null"); break; }
          run(job); res = job.result; n++;
          if (res.act === "none") { st.end = "none"; break; }
          if (!can && res.act === "hold") { fails.push("hold twice"); break; }
          if (n % 7 === 0) {   // 残りの並べ替え・左右の入れ替え
            o2 = Object.assign({}, o, { rest: o.rest.slice().reverse() }); j2 = open(o2); run(j2); eq(j2.result, res, "rest order " + s + n);
            o2 = { side: s === "R" ? "L" : "R", grid: flip(b), cur: MIR[cur] || cur, next: o.next.map(function (x) { return MIR[x] || x; }), hold: hold ? (MIR[hold] || hold) : null, canHold: can, rest: o.rest.map(function (x) { return MIR[x] || x; }) };
            j2 = open(o2); run(j2); a = j2.result;
            eq([a.act, a.kind, a.piece, setOf([a.cells])], [res.act, res.kind, MIR[res.piece] || res.piece, setOf([res.cells.map(function (x) { return [x[0], C - 1 - x[1]]; })])], "mirror " + s + n);
          }
          if (n % 35 === 1) {  // 覚え書きを空にして、1 つずつの細切れで
            trim(); j2 = open(o); while (!run(j2, 0)) { /* 続きから */ }
            eq(j2.result, res, "sliced " + s + n);
          }
          if (res.act === "hold") { a = hold; hold = cur; cur = a || next(); can = false; eq(cur, res.piece, "hold piece"); continue; }
          ev = RU.lockEvent(b, { piece: cur, rot: res.rot, px: res.px, py: res.py }, res.kind === "tsd", 0); b = ev.grid;
          eq([readU(s, b), readH(s, b)], [job.pick.u, job.pick.h], "predict " + s + " " + res.kind);
          cases++; if (RU.health(b, s).level === "broken") { fails.push("broken " + s + " " + res.kind); break; }
          st.pieces++; if (ev.event === "tsd") st.tsd++;
          can = true; cur = next();
        }
        if (st.pieces < 84 || !st.tsd) fails.push("play ended " + s + " " + st.end + " " + st.pieces);
        plays.push(st);
      });
    });
    g = boardOf([27, 27], [3, 3, 3, 3, 3]); g[R - 1][7] = null;
    eq(open({ side: "L", grid: g, cur: "O", next: [], hold: null, canHold: true, rest: [] }), null, "far hole");
    return { ok: !fails.length, cases: cases, fails: fails, compared: [nFar, nBase, nClean], plays: plays, table: VST };
  }

  window.TT_LSTPLAN = { open: open, run: run, trim: trim, W: W, selfTest: selfTest };
})();
