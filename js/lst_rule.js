/* LST積み「実戦」の判定器と案内。盤面 g と向き side だけを見る純関数（DOM・保存データには触らない）。
   依存: window.TT（engine.js）、window.TT_LST（lst_loop.js）。selfTest() だけ window.TT_LSTTECH（lst_tech.js）も使う。

   考え方: 実戦では屋根の付け方や底上げなど技が多く、「表のマスに置けたか」では判定できない。
   そこで、どの技でも変わらない決まりだけを見る。
     - 井戸の列には何も残さない。
     - 穴を作らない（T の入る穴＝屋根の下の 1 マスは別）。
     - 井戸の両隣の列の高さをそろえる（そろわないと T の穴が作れない）。
   この決まりは、技のカタログ 46 件（lst_tech.js）を左右で再現して確かめてある（健全な技で「崩れ」の誤判定 0）。

   記号: side "L"=左端で積む / "R"=右端で積む。座標はすべて盤面の [row, col]。
         W=井戸の列、A=壁側の隣、B=広い側の隣、OA=壁ぎわ、OB=B の外隣。

   限界（知っておくこと）:
     - 見るのは「いまある穴・段差」だけ。反対側の凸凹が原因の将来の詰みは分からない。
     - 「わざとの底上げの途中」と「うっかりの段差」は区別できない（どちらも注意）。
     - advise（おすすめ）は真上から落とすだけの置き方しか出さない（滑り込みは出さない）。
     - advise は、形が手順表（RECIPES）にあるときは表の手を、無いときは総当たりで確実な手だけを出す。
       反対側の 5 列に入るマスを含む技（four.lol の「右側の代替」など）は表に入れていない。 */
(function () {
  "use strict";
  var E = window.TT, L = window.TT_LST;
  if (!E || !L) return;
  var R = E.ROWS, C = E.COLS, DR = [1, -1, 0, 0], DC = [0, 0, 1, -1];

  function cols(side) {
    var left = side !== "R";
    return { W: left ? 2 : 7, A: left ? 1 : 8, B: left ? 3 : 6, OA: left ? 0 : 9, OB: left ? 4 : 5 };
  }
  function topRow(g, c) { for (var r = 0; r < R; r++) if (g[r][c]) return r; return R; }
  // 床から連続して埋まっている段数（＝いちばん下の空きの段）
  function solidH(g, c) { for (var r = R - 1; r >= 0; r--) if (!g[r][c]) return R - 1 - r; return R; }

  /* T の横 3 マスが行 x に入る穴の状態。
     "open" 屋根なし / "arm" 片側だけ屋根（いま入れられる形）/
     "wait" 両側に屋根があるが、1 つ上の T-Spin ダブルで両方消える（フラクタル）/ "dead" 入れられない */
  function slotState(g, k, tops, x) {
    if (x < 0 || g[x][k.A] || g[x][k.W] || g[x][k.B]) return "dead";
    var ca = tops[k.A] < x, cb = tops[k.B] < x;
    if (!ca && !cb) return "open";
    if (ca && cb) {
      if (x < 2 || !g[x - 1][k.A] || !g[x - 1][k.B]) return "dead";
      return slotState(g, k, tops, x - 2) === "dead" ? "dead" : "wait";
    }
    return g[x - 1][ca ? k.A : k.B] ? "arm" : "dead";
  }

  // 空（上が開いているマス）から上下左右につながっている空きマス
  function openMap(g, tops) {
    var seen = [], q = [], r, c, i, p, nr, nc;
    for (r = 0; r < R; r++) seen.push([]);
    for (c = 0; c < C; c++) for (r = 0; r < tops[c]; r++) { seen[r][c] = 1; q.push([r, c]); }
    while (q.length) {
      p = q.pop();
      for (i = 0; i < 4; i++) {
        nr = p[0] + DR[i]; nc = p[1] + DC[i];
        if (nr < 0 || nr >= R || nc < 0 || nc >= C || g[nr][nc] || seen[nr][nc]) continue;
        seen[nr][nc] = 1; q.push([nr, nc]);
      }
    }
    return seen;
  }

  // 出現位置から移動と回転で届く「接地した」置き方の一覧
  function groundedStates(g, piece) {
    var sp = E.spawnState(piece), out = [], seen = {}, q, s, i, d, n, res, key;
    if (E.collide(g, piece, sp.rot, sp.px, sp.py)) return out;
    q = [[sp.rot, sp.px, sp.py]]; seen[q[0].join(",")] = 1;
    while (q.length) {
      s = q.pop();
      if (E.collide(g, piece, s[0], s[1], s[2] + 1)) out.push(s);
      n = [[s[0], s[1] - 1, s[2]], [s[0], s[1] + 1, s[2]], [s[0], s[1], s[2] + 1]];
      for (d = -1; d <= 1; d += 2) { res = E.rotate(g, { piece: piece, rot: s[0], px: s[1], py: s[2] }, d); if (res) n.push([res.rot, res.px, res.py]); }
      for (i = 0; i < n.length; i++) {
        key = n[i].join(",");
        if (seen[key] || E.collide(g, piece, n[i][0], n[i][1], n[i][2])) continue;
        seen[key] = 1; q.push(n[i]);
      }
    }
    return out;
  }

  // 壁側 2 列（OA・A）だけで、列 A をちょうど d 段上げられるか（T は使わない。穴なしで）
  function feasA(h0, h1, d) {
    if (d === 0) return true;
    var T = h1 + d, seen = {}, q = [[h0, h1]], s, D, nx, i, key;
    while (q.length) {
      s = q.pop(); if (s[1] === T) return true;
      D = s[1] - s[0]; nx = [[s[0] + 4, s[1]], [s[0], s[1] + 4]];                    // I 縦
      if (D === 0) nx.push([s[0] + 2, s[1] + 2], [s[0] + 3, s[1] + 1], [s[0] + 1, s[1] + 3]); // O、L/J 縦
      if (D === 1 || D === -1) nx.push([s[0] + 2, s[1] + 2]);                        // S/Z 縦
      if (D === 2) nx.push([s[0] + 3, s[1] + 1]);                                    // L/J を引っ掛ける
      if (D === -2) nx.push([s[0] + 1, s[1] + 3]);
      for (i = 0; i < nx.length; i++) {
        if (nx[i][1] > T || nx[i][0] > T + 6) continue;
        key = nx[i][0] + "," + nx[i][1]; if (seen[key]) continue;
        seen[key] = 1; q.push(nx[i]);
      }
    }
    return false;
  }
  // 広い側: 列 B をちょうど d 段上げられるか。e = 外隣（OB）が列 B より何段高いか
  function feasB(d, e) {
    if (d === 0 || e <= 0) return true;
    if (d >= 4 && feasB(d - 4, e - 4)) return true;   // I 縦
    if (e === 1) return d >= 2 && feasB(d - 2, 1);     // S/Z 縦
    if (e === 2) return d >= 3;                        // L/J を外隣に引っ掛ける
    return false;
  }

  /* 段差づまり: 列 A・B のいちばん下の空きの段がそろわないと T の穴は作れない。
     低い側をちょうど高い側まで上げられないとき、両方を何段上げればそろうか（lift）を返す。 */
  function stepCheck(g, k, tops, out) {
    var a = solidH(g, k.A), b = solidH(g, k.B);
    var cleanA = a === R - tops[k.A], cleanB = b === R - tops[k.B];
    var h0 = R - tops[k.OA], hb = R - tops[k.OB], lift, T, i, arm, d, ok;
    if (cleanA && cleanB) {
      if (a === b) return;
      for (lift = 0; lift <= 8; lift++) {
        T = Math.max(a, b) + lift;
        if (feasA(h0, a, T - a) && feasB(T - b, hb - b)) break;
      }
      if (lift > 0) out.stuck.push({ side: a < b ? "A" : "B", cell: a < b ? [R - 1 - a, k.A] : [R - 1 - b, k.B], need: Math.abs(a - b), lift: lift > 8 ? -1 : lift });
      return;
    }
    if (cleanA === cleanB) return;
    // 片側に屋根つきの腕があり、反対側が低い: 腕の段はもう動かせない
    arm = cleanA ? k.B : k.A;
    T = cleanA ? b : a; d = T - (cleanA ? a : b);
    if (d <= 0) return;
    ok = cleanA ? feasA(h0, a, d) : feasB(d, hb - b);
    if (ok) return;
    for (i = 0; i < out.arms.length; i++) if (out.arms[i][1] === arm && out.arms[i][0] === R - 1 - T) { out.deadArms.push(out.arms.splice(i, 1)[0]); return; }
  }

  // ひさしの下の空き（pend）を、1 個のミノの滑り込み・回転入れで穴を残さず埋められるか
  function tuckSplit(g, side, k, pend, out, tops) {
    var id = {}, n = 0, i, j, q, p, key, pi, sts, si, cells, hit, bad, g2, cl, h2, done = [], kept = [], sizes = [];
    var goal = Math.max(solidH(g, k.A), solidH(g, k.B));   // 予定している T の段。滑り込みでこれを上げてしまうものは回復と数えない
    // もとからある段差づまり（ひさしの下の空きを無視して測る）。滑り込みで段差が「悪くなる」ときだけ回復と数えない
    //   （もとからある段差で落とすと、段差づまり＋ひさしの下の空きが重なっただけで「穴」になってしまう）。
    //   もとの段差が「何段上げてもそろわない」（99）ときは緩めない: 滑り込みのあとに段差が残らない置き方だけを回復と数える。
    var base = { stuck: [], arms: out.arms.slice(), deadArms: [] }, lift0;
    stepCheck(g, k, tops, base); lift0 = worstLift(base);
    for (i = 0; i < pend.length; i++) id[pend[i][0] * C + pend[i][1]] = -1;
    for (i = 0; i < pend.length; i++) {
      key = pend[i][0] * C + pend[i][1]; if (id[key] >= 0) continue;
      id[key] = n; q = [pend[i]]; sizes.push(0);
      while (q.length) {
        p = q.pop(); sizes[n]++;
        for (j = 0; j < 4; j++) { key = (p[0] + DR[j]) * C + p[1] + DC[j]; if (p[1] + DC[j] < 0 || p[1] + DC[j] >= C || id[key] !== -1) continue; id[key] = n; q.push([p[0] + DR[j], p[1] + DC[j]]); }
      }
      n++;
    }
    for (i = 0; i < n; i++) done.push(false);
    for (pi = 0; pi < E.ORDER.length; pi++) {
      sts = groundedStates(g, E.ORDER[pi]);
      for (si = 0; si < sts.length; si++) {
        cells = E.absCells(E.ORDER[pi], sts[si][0], sts[si][1], sts[si][2]); hit = -1; bad = false;
        for (j = 0; j < 4; j++) {
          if (cells[j][1] === k.W || cells[j][0] < 0) bad = true;
          key = id[cells[j][0] * C + cells[j][1]]; if (key >= 0) hit = key;
        }
        if (bad || hit < 0 || done[hit]) continue;
        g2 = E.cloneGrid(g); E.lock(g2, E.ORDER[pi], sts[si][0], sts[si][1], sts[si][2]);
        cl = E.clearLines(g2);
        h2 = health(cl.grid, side, { noTuck: true });
        // もとから入れられない T の腕がある: その腕が残るだけなら、空きのほうは「埋められる」と数える（kept。原因を取り違えないため）
        if (h2.wellBlocked.length || h2.holes.length || h2.deadArms.length > out.deadArms.length + base.deadArms.length) continue;
        if (lift0 >= 99 ? h2.stuck.length : worstLift(h2) > lift0) continue;
        if (Math.max(solidH(cl.grid, k.A), solidH(cl.grid, k.B)) > goal) continue;
        if (h2.pockets.length <= pend.length - sizes[hit]) (h2.deadArms.length ? kept : done)[hit] = true;
      }
    }
    // どの滑り込みでも直らない腕は、入れられない腕として数える
    if (base.deadArms.length && done.indexOf(true) < 0) { out.arms = base.arms; out.deadArms = out.deadArms.concat(base.deadArms); }
    for (i = 0; i < pend.length; i++) {
      j = id[pend[i][0] * C + pend[i][1]];
      (done[j] || (kept[j] && out.deadArms.length) ? out.pockets : out.holes).push(pend[i]);
    }
  }

  /* 形が保たれているか（ライン消去後の盤面で呼ぶ）。
     崩れ: wellBlocked 井戸に残ったマス / holes 穴 / deadArms 入れられなくなった T の腕 / stuck のうち lift=-1（8 段上げてもそろわない）
     注意: pockets ひさしの下の空き（1 個の滑り込みで埋められる）/ stuck 段差づまり（両側を lift 段上げる底上げが必要）
     正常: arms T の腕 / waitArms 両側に屋根があるが上の T-Spin ダブルで外れる腕
     level: "ok" | "warn" | "broken"
     opt.noTuck: 滑り込みの探索を省く（速い。ひさしの下の空きはすべて pockets に入る）。 */
  function health(g, side, opt) {
    var k = cols(side), out = { wellBlocked: [], holes: [], deadArms: [], pockets: [], stuck: [], arms: [], waitArms: [], level: "ok" };
    var tops = [], pend = [], r, c, st, open, i;
    for (c = 0; c < C; c++) tops.push(topRow(g, c));
    for (r = tops[k.W]; r < R; r++) if (g[r][k.W]) out.wellBlocked.push([r, k.W]);
    open = openMap(g, tops);
    for (c = 0; c < C; c++) {
      if (c === k.W) continue;
      for (r = tops[c] + 1; r < R; r++) {
        if (g[r][c]) continue;                                   // ここから下は「上に埋まったマスがある空き」
        if (!open[r][c]) { out.holes.push([r, c]); continue; }   // どこからも届かない
        if ((c === k.A || c === k.B) && g[r - 1][c] && r + 1 < R && g[r + 1][c]) {
          st = slotState(g, k, tops, r);
          (st === "arm" ? out.arms : st === "wait" ? out.waitArms : out.deadArms).push([r, c]);
        } else pend.push([r, c]);
      }
    }
    if (pend.length) {
      if (opt && opt.noTuck) out.pockets = pend; else tuckSplit(g, side, k, pend, out, tops);
    }
    if (!out.wellBlocked.length && !out.holes.length && !pend.length) stepCheck(g, k, tops, out);
    for (i = 0; i < out.stuck.length; i++) if (out.stuck[i].lift < 0) out.level = "broken";
    if (out.wellBlocked.length || out.holes.length || out.deadArms.length) out.level = "broken";
    else if (out.level === "ok" && (out.pockets.length || out.stuck.length)) out.level = "warn";
    return out;
  }

  // いちばん下の腕に T-Spin ダブルを決めて 2 段を抜いた盤面。腕が無い・下の角がまだ埋まっていないときは null。
  function afterTsdGrid(g, side, h) {
    var k = cols(side), x = -1, i, g2, r;
    h = h || health(g, side, { noTuck: true });
    for (i = 0; i < h.arms.length; i++) if (h.arms[i][0] > x) x = h.arms[i][0];
    if (x < 0 || x + 1 >= R || !g[x + 1][k.A] || !g[x + 1][k.B]) return null;
    g2 = E.emptyGrid();
    for (r = R - 1, i = R - 1; r >= 0; r--) { if (r === x || r === x + 1) continue; g2[i--] = g[r].slice(); }
    return g2;
  }
  /* いちばん下の腕に T-Spin ダブルを決めたあとの形を先読みする（反対側の 5 列が埋まっているかは問わない）。
     戻り値は消去後の盤面の health（先読みできないときは null）。案内専用で、記録には使わない。 */
  function afterTsd(g, side) {
    var g2 = afterTsdGrid(g, side);
    return g2 ? health(g2, side) : null;
  }

  /* いま入れられる T-Spin の穴。T を縦にして井戸の真上から落とし、底で 1 回まわして
     下向き（rot2）に収まり、tSpinType が "full" になる位置だけを返す。
     lines: そのまま入れたときに消える段数（0〜2）/ missing: 2 段そろえるのに足りないマス。 */
  function tsdSlots(g, side) {
    var k = cols(side), px = k.W - 1, out = [];
    var ents = [{ rot: 3, px: px, dir: -1 }, { rot: 1, px: px, dir: 1 }];
    var i, j, c, e, py, res, rows, miss, lines, full;
    for (i = 0; i < ents.length; i++) {
      e = ents[i];
      if (E.collide(g, "T", e.rot, px, 0)) continue;
      py = E.dropY(g, "T", e.rot, px, 0);
      res = E.rotate(g, { piece: "T", rot: e.rot, px: px, py: py }, e.dir);
      if (!res || res.rot !== 2 || res.px !== px || res.py < -1) continue;
      if (E.tSpinType(g, { piece: "T", rot: 2, px: px, py: res.py }, res.kick) !== "full") continue;
      rows = [res.py + 1, res.py + 2]; miss = []; lines = 0;
      for (j = 0; j < 2; j++) {
        full = true;
        for (c = 0; c < C; c++) {
          if (g[rows[j]][c] || c === k.W || (j === 0 && (c === k.W - 1 || c === k.W + 1))) continue;
          miss.push([rows[j], c]); full = false;
        }
        if (full) lines++;
      }
      out.push({ cells: E.absCells("T", 2, px, res.py), py: res.py, h: R - 1 - rows[1], entry: e, lines: lines, missing: miss });
    }
    return out;
  }

  /* 基本形の表（lst_loop.js）のどの状態か。合うものが無ければ null。 */
  function recognize(g, side) {
    var b, i, st, ru;
    for (b = 0; b <= 14; b++) for (i = 0; i < 2; i++) {
      st = i ? "P" : "Q"; ru = L.readUnit(g, side, st, b);
      if (ru.ok) return { st: st, b: b, wall: ru.wall, roof: ru.roof };
    }
    return null;
  }

  // 次の T の横 3 マスが入る段（床からの段）= 列 A・B の「いちばん下の空きの段」の高いほう
  function tRow(g, k) { return Math.max(solidH(g, k.A), solidH(g, k.B)); }

  /* 余り（段）。自由に積む 5 列のいちばん低い列の高さ −（次の T の横 3 マスの段 + 1）。
     0 = 次の T-Spin ダブルにちょうど足りる / 負 = 足りない / 正 = 余っている。 */
  function surplus(g, side) {
    var k = cols(side), minH = R, kk, h;
    for (kk = 5; kk < 10; kk++) { h = R - topRow(g, L.col(side, kk)); if (h < minH) minH = h; }
    return minH - (tRow(g, k) + 1);
  }

  /* 自由に積む 5 列で、次の T-Spin ダブルの段までにまだ空いているマス（上が開いているものだけ）。 */
  function fillNeed(g, side) {
    var k = cols(side), top = R - 1 - tRow(g, k), out = [], kk, c, r;
    for (kk = 5; kk < 10; kk++) {
      c = L.col(side, kk);
      for (r = topRow(g, c) - 1; r >= top && r >= 0; r--) out.push([r, c]);
    }
    return out;
  }

  /* ミノを固定したときの出来事。g は固定前の盤面、a = {piece, rot, px, py}。
     event: "tsd" | "tetris" | "t_wasted" | "clear" | "none"。grid は消去後の盤面。 */
  function lockEvent(g, a, rotatedLast, kick) {
    var spin = (a.piece === "T" && rotatedLast) ? E.tSpinType(g, a, kick) : "none";
    var g2 = E.cloneGrid(g), cl, ev;
    E.lock(g2, a.piece, a.rot, a.px, a.py);
    cl = E.clearLines(g2);
    if (a.piece === "T") ev = (spin === "full" && cl.cleared === 2) ? "tsd" : "t_wasted";
    else if (a.piece === "I" && cl.cleared === 4) ev = "tetris";
    else ev = cl.cleared ? "clear" : "none";
    return { event: ev, spin: spin, cleared: cl.cleared, grid: cl.grid };
  }

  // ---------- 案内（おすすめの置き場所） ----------

  // 真上から落とすだけの置き方（向き違いで同じマスになるものは 1 つにまとめる）
  function drops(g, piece) {
    var out = [], seen = {}, rot, px, py, cells, key;
    for (rot = 0; rot < 4; rot++) for (px = -2; px < C; px++) {
      if (E.collide(g, piece, rot, px, 0)) continue;
      py = E.dropY(g, piece, rot, px, 0);
      cells = E.absCells(piece, rot, px, py); key = E.cellKey(cells);
      if (seen[key]) continue;
      seen[key] = 1; out.push({ rot: rot, px: px, py: py, cells: cells });
    }
    return out;
  }
  // T の穴があるとき、消える 2 段のうち井戸の両隣の外側（OA・OB）でまだ空いているマスの数。穴が無ければ -1。
  //   0 でなければ、反対側の 5 列を埋めても 2 段はそろわない（例: 基本形の Q で屋根を壁側に付けると OB が 1 マス残る）。
  function unitMissing(g, side, k) {
    var sl = tsdSlots(g, side), best = -1, i, j, n;
    for (i = 0; i < sl.length; i++) {
      n = 0;
      for (j = 0; j < sl[i].missing.length; j++) if (sl[i].missing[j][1] === k.OA || sl[i].missing[j][1] === k.OB) n++;
      if (best < 0 || n < best) best = n;
    }
    return best;
  }
  // 形の進み具合: 3 = T の穴が完成（外側の列もそろっている）/ 2 = 屋根はあるが未完成 / 1 = 両隣の高さがそろっている / 0 = そろっていない
  function stage(g, k, h, miss) {
    if (miss === 0) return 3;
    if (miss > 0 || h.arms.length) return 2;
    return solidH(g, k.A) === solidH(g, k.B) ? 1 : 0;
  }
  function badCount(h) { return h.wellBlocked.length + h.holes.length + h.deadArms.length; }
  function worstLift(h) { var m = 0, i; for (i = 0; i < h.stuck.length; i++) m = h.stuck[i].lift < 0 ? 99 : Math.max(m, h.stuck[i].lift); return m; }

  /* ミノを 1 個置いたあとの盤面を調べる。勧められない置き方（井戸の列にかかる・両隣 2 列ずつに触れない・
     段が消える・穴や段差づまりが増える）なら null。 */
  function tryPlace(g, side, k, unit, piece, d, h0) {
    var inUnit = 0, j, g2, h2, m2, a, b;
    for (j = 0; j < 4; j++) {
      if (d.cells[j][1] === k.W || d.cells[j][0] < 0) return null;
      if (unit[d.cells[j][1]]) inUnit++;
    }
    if (!inUnit) return null;
    g2 = E.cloneGrid(g); E.lock(g2, piece, d.rot, d.px, d.py);
    if (E.clearLines(g2).cleared) return null;
    h2 = health(g2, side, { noTuck: true });
    if (badCount(h2) || h2.pockets.length > h0.pockets.length || worstLift(h2) > worstLift(h0)) return null;
    m2 = unitMissing(g2, side, k); a = solidH(g2, k.A); b = solidH(g2, k.B);
    return { grid: g2, h: h2, miss: m2, stage: stage(g2, k, h2, m2), inUnit: inUnit, a: a, b: b, t: Math.max(a, b) };
  }
  // pieces のどれか 1 個を置いて pred を満たせるか（先読み 1 手）
  function reach(g, side, k, unit, pieces, h0, pred) {
    var i, j, ds, q;
    for (i = 0; i < pieces.length; i++) {
      ds = drops(g, pieces[i]);
      for (j = 0; j < ds.length; j++) { q = tryPlace(g, side, k, unit, pieces[i], ds[j], h0); if (q && pred(q)) return true; }
    }
    return false;
  }

  // ---------- 技の表（決まった形から、決まった手を出す） ----------

  /* 左版・相対座標の手順表。from = 始まりの形、steps = [ミノ, "段,列 …", 役割]。
     段は from の形の基準 b（井戸行の数）からの差。T-Spin ダブルのあとは、消去後の盤面で同じ b のまま数える。
     役割: roof 屋根 / side 屋根の反対側・壁・やりかけた底上げの続き / up 底上げの 1 個目（余りが 2 段以上のときだけ勧める）/
           pre 屋根の先置き・フラクタル
     形:   A = S・Z を使う段（表の Q(b)+壁 L に (b+1,4)(b+2,4) を足した形）
           B = L・J を使う段（表の P(b)+壁 S に (b+1,4)(b+2,4) を足した形）
           Q・P = L と S だけで回す表の形（lst_loop.js）
     to / db = 終わりの形と、b がいくつ増えるか（buildMap が実エンジンで確かめる）。
     出典: four.lol/stacking/lst、nuewink の LST-tutorial、shiwehi の lststacking（lst_tech.js の同じ形を相対座標にしたもの）。 */
  var TA = ["T", "1,1 1,2 1,3 0,2"], TB = ["T", "2,1 2,2 2,3 1,2"], TU = ["T", "4,1 4,2 4,3 3,2"];
  var aS = ["S", "2,1 3,0 3,1 4,0", "roof"], aZ = ["Z", "2,3 3,3 3,4 4,4", "roof"];
  var aS2 = ["S", "4,1 5,0 5,1 6,0", "up"], aZ2 = ["Z", "4,3 5,3 5,4 6,4", "up"];
  var aZr = ["Z", "0,3 1,3 1,4 2,4", "side"], aSl = ["S", "0,1 1,0 1,1 2,0", "side"];
  var aZr2 = ["Z", "2,3 3,3 3,4 4,4", "side"], aSl2 = ["S", "2,1 3,0 3,1 4,0", "side"];
  var aIr = ["I", "3,4 4,4 5,4 6,4", "up"], aIl = ["I", "3,0 4,0 5,0 6,0", "up"];
  var bL = ["L", "3,0 3,1 4,0 5,0", "roof"], bJ = ["J", "3,3 3,4 4,4 5,4", "roof"];
  var bLp = ["L", "3,0 3,1 4,0 5,0", "pre"], bJp = ["J", "3,3 3,4 4,4 5,4", "pre"];
  var bJr = ["J", "1,3 1,4 2,4 3,4", "side"], bLl = ["L", "1,0 1,1 2,0 3,0", "side"];
  var fS = ["S", "5,1 6,0 6,1 7,0", "roof"], fZ = ["Z", "5,3 6,3 6,4 7,4", "roof"];
  var RECIPES = [
    // S・Z を使う段（A）
    { id: "A-S", from: "A", to: "B", db: 0, steps: [aS, TA, aZr] },
    { id: "A-Z", from: "A", to: "B", db: 0, steps: [aZ, TA, aSl] },
    { id: "SS", from: "A", to: "B", db: 2, steps: [aS, aS2, TA, aZr, aZr2] },
    { id: "SS+L", from: "A", steps: [aS, aS2, ["L", "7,0 7,1 8,0 9,0", "pre"], TA, aZr, aZr2] },
    { id: "ZZ", from: "A", to: "B", db: 2, steps: [aZ, aZ2, TA, aSl, aSl2] },
    { id: "ZZ+J", from: "A", steps: [aZ, aZ2, ["J", "7,3 7,4 8,4 9,4", "pre"], TA, aSl, aSl2] },
    { id: "II-R", from: "A", to: "B", db: 2, steps: [aS, aS2, aIr, TA, ["I", "0,3 1,3 2,3 3,3", "side"]] },
    { id: "II-L", from: "A", to: "B", db: 2, steps: [aZ, aZ2, aIl, TA, ["I", "0,1 1,1 2,1 3,1", "side"]] },
    // L・J を使う段（B）
    { id: "B-L", from: "B", to: "A", db: 1, steps: [bL, TB, bJr] },
    { id: "B-J", from: "B", to: "A", db: 1, steps: [bJ, TB, bLl] },
    { id: "SZ", from: "B", to: "B", db: 2, steps: [["S", "2,1 3,0 3,1 4,0", "up"], ["Z", "2,3 3,3 3,4 4,4", "side"]] },
    { id: "ZS", from: "B", to: "B", db: 2, steps: [["Z", "2,3 3,3 3,4 4,4", "up"], ["S", "2,1 3,0 3,1 4,0", "side"]] },
    { id: "OL", from: "B", to: "A", db: 3, steps: [["O", "3,0 3,1 4,0 4,1", "up"], TB, ["O", "1,3 1,4 2,3 2,4", "side"], ["J", "3,3 3,4 4,4 5,4", "side"], ["L", "3,0 3,1 4,0 5,0", "side"]] },
    { id: "OL2", from: "B", to: "A", db: 3, steps: [["O", "3,0 3,1 4,0 4,1", "up"], TB, ["O", "1,3 1,4 2,3 2,4", "side"], ["L", "3,0 3,1 4,0 5,0", "side"], ["J", "3,3 3,4 4,4 5,4", "side"]] },
    { id: "JI", from: "B", to: "A", db: 3, steps: [["J", "3,0 3,1 4,1 5,1", "up"], ["I", "4,0 5,0 6,0 7,0", "side"], TB, ["L", "1,3 1,4 2,3 3,3", "side"], ["I", "2,4 3,4 4,4 5,4", "side"]] },
    { id: "JI2", from: "B", to: "A", db: 3, steps: [["J", "3,0 3,1 4,1 5,1", "up"], TB, ["I", "2,0 3,0 4,0 5,0", "side"], ["L", "1,3 1,4 2,3 3,3", "side"], ["I", "2,4 3,4 4,4 5,4", "side"]] },
    { id: "FR-LJS", from: "B", to: "B", db: 1, steps: [bL, bJp, fS, TU, TB, ["Z", "1,3 2,3 2,4 3,4", "side"]] },
    { id: "FR-JLS", from: "B", to: "B", db: 1, steps: [bJ, bLp, fS, TU, TB, ["Z", "1,3 2,3 2,4 3,4", "side"]] },
    { id: "FR-LJZ", from: "B", to: "B", db: 1, steps: [bL, bJp, fZ, TU, TB, ["S", "1,1 2,0 2,1 3,0", "side"]] },
    { id: "FR-JLZ", from: "B", to: "B", db: 1, steps: [bJ, bLp, fZ, TU, TB, ["S", "1,1 2,0 2,1 3,0", "side"]] },
    // 表の形（L と S だけで回す）
    { id: "Q-LS", from: "Q", to: "P", db: 0, steps: [["L", "0,0 0,1 1,0 2,0", "side"], ["S", "1,4 2,4 2,3 3,3", "roof"], TA] },
    { id: "Q-SL", from: "Q", to: "P", db: 0, steps: [["S", "1,4 2,4 2,3 3,3", "roof"], ["L", "0,0 0,1 1,0 2,0", "side"], TA] },
    { id: "P-SL", from: "P", to: "Q", db: 1, steps: [["S", "0,1 1,0 1,1 2,0", "side"], ["L", "1,4 2,4 3,4 3,3", "roof"], TB] },
    { id: "P-LS", from: "P", to: "Q", db: 1, steps: [["L", "1,4 2,4 3,4 3,3", "roof"], ["S", "0,1 1,0 1,1 2,0", "side"], TB] }
  ];
  var PMIR = { L: "J", J: "L", S: "Z", Z: "S" };

  // 手順表の始まりの形（左版・井戸行 b 段。反対側の 5 列は高く埋めておく）
  function canon(name, b) {
    var g = E.emptyGrid(), h, kk, i, add;
    for (h = 0; h < 17; h++) for (kk = 5; kk < 10; kk++) g[R - 1 - h][kk] = "x";
    for (h = 0; h < b; h++) for (kk = 0; kk < 5; kk++) if (kk !== 2) g[R - 1 - h][kk] = "x";
    add = (name === "Q" || name === "A") ? [[b, 3], [b, 4]] : [[b, 0], [b, 3], [b, 4], [b + 1, 3]];
    if (name === "A") add = add.concat([[b, 0], [b, 1], [b + 1, 0], [b + 2, 0], [b + 1, 4], [b + 2, 4]]);
    if (name === "B") add = add.concat([[b, 1], [b + 1, 0], [b + 1, 1], [b + 2, 0], [b + 1, 4], [b + 2, 4]]);
    for (i = 0; i < add.length; i++) g[R - 1 - add[i][0]][add[i][1]] = "x";
    return g;
  }
  /* 井戸の両隣 2 列ずつ＋井戸（5 列）の形。c = 床から続く「井戸だけ空いた段」の数、sig = その上の段を下から並べた文字列。
     c が違っても sig が同じなら同じ形（手順表は sig で引く）。 */
  function unitSig(g, side) {
    var cs = [L.col(side, 0), L.col(side, 1), L.col(side, 2), L.col(side, 3), L.col(side, 4)], c = 0, top = R, rows = [], r, i, s;
    while (c < R) {
      r = R - 1 - c;
      if (g[r][cs[0]] && g[r][cs[1]] && !g[r][cs[2]] && g[r][cs[3]] && g[r][cs[4]]) c++; else break;
    }
    for (i = 0; i < 5; i++) top = Math.min(top, topRow(g, cs[i]));
    for (r = R - 1 - c; r >= top; r--) { s = ""; for (i = 0; i < 5; i++) s += g[r][cs[i]] ? "X" : "_"; rows.push(s); }
    return { c: c, sig: rows.join("/") };
  }
  var MAP = null, MAP_ERR = [], MINB = {};   // MINB = 手順ごとの、始まりの形の下に要る段数
  /* 手順の各手の時点で「井戸だけ空いた段」（unitSig の c）がいくつあるか。始まりの形の下に base 段だけ残した盤面で
     手順を最後まで進める（T の手は -1）。T の足が床より下に出る・置けない・入らないときは null。
     from / j0 を渡すと、手順の途中（盤面 from・j0 手目）から先だけを進める。
     buildMap は、最後まで進める最小の base を、手順ごと（MINB）と手ごと（minC）に探す。 */
  function rowsAt(rc, CB, base, from, j0) {
    var g0 = from || canon(rc.from, CB), sh = unitSig(g0, "L").c - base;
    var g = E.emptyGrid(), out = [], i, j, r, n, st, hk, key, ds, d, sl, ev;
    for (r = R - 1; r - sh >= 0; r--) g[r] = g0[r - sh].slice();
    for (j = j0 || 0; j < rc.steps.length; j++) {
      st = rc.steps[j]; hk = st[1].split(" ").map(function (t) { var p = t.split(","); return [CB + (+p[0]) - sh, +p[1]]; });
      for (i = 0; i < hk.length; i++) if (hk[i][0] < 0) return null;
      key = E.cellKey(hk.map(function (p) { return [R - 1 - p[0], p[1]]; }));
      if (st[0] === "T") {
        sl = tsdSlots(g, "L").filter(function (x) { return x.lines === 2 && E.cellKey(x.cells) === key; });
        if (!sl.length) return null;
        ev = lockEvent(g, { piece: "T", rot: 2, px: 1, py: sl[0].py }, true, 0);
        if (ev.event !== "tsd") return null;
        g = ev.grid; out.push(-1); continue;
      }
      out.push(unitSig(g, "L").c); ds = drops(g, st[0]); d = null;
      for (n = 0; n < ds.length; n++) if (E.cellKey(ds[n].cells) === key) { d = ds[n]; break; }
      if (!d) return null;
      E.lock(g, st[0], d.rot, d.px, d.py);
    }
    return out;
  }
  // 手順表を実エンジンで 1 手ずつ進め、「形 → 次の手」の表を作る（最初に使うときに 1 回）
  function buildMap() {
    var CB = 2, i, j, n, rc, g, st, hk, cells, key, u, ds, d, py, ev, rest, sl, ue, uc, mcs;
    MAP = {}; MAP_ERR = [];
    function abs(p) { return [R - 1 - p[0], p[1]]; }
    for (i = 0; i < RECIPES.length; i++) {
      rc = RECIPES[i]; g = canon(rc.from, CB); mcs = null;
      for (n = 0; n <= CB && !mcs; n++) mcs = rowsAt(rc, CB, n);
      if (!mcs) { MAP_ERR.push(rc.id + " minC"); continue; }
      MINB[rc.id] = n - 1;
      for (j = 0; j < rc.steps.length; j++) {
        st = rc.steps[j];
        hk = st[1].split(" ").map(function (t) { var p = t.split(","); return [CB + (+p[0]), +p[1]]; });
        cells = hk.map(abs); key = E.cellKey(cells);
        if (st[0] === "T") {
          for (py = 0; py < R; py++) if (E.cellKey(E.absCells("T", 2, 1, py)) === key) break;
          ev = (py < R && !E.collide(g, "T", 2, 1, py)) ? lockEvent(g, { piece: "T", rot: 2, px: 1, py: py }, true, 0) : null;
          // 回転入れで本当に入るか（縦で落として底で 1 回まわす）も確かめる
          sl = tsdSlots(g, "L").filter(function (x) { return x.lines === 2 && E.cellKey(x.cells) === key; });
          if (!sl.length) { MAP_ERR.push(rc.id + " #" + (j + 1) + " T entry"); break; }
          if (!ev || ev.event !== "tsd") { MAP_ERR.push(rc.id + " #" + (j + 1) + " T"); break; }
          g = ev.grid; continue;
        }
        u = unitSig(g, "L"); ds = drops(g, st[0]); d = null;
        for (n = 0; n < ds.length; n++) if (E.cellKey(ds[n].cells) === key) { d = ds[n]; break; }
        if (!d) { MAP_ERR.push(rc.id + " #" + (j + 1) + " " + st[0] + " drop"); break; }
        // minC: この手から先を最後まで進めるのに、いまの形の下に「井戸だけ空いた段」が何段要るか。rowsAt で実エンジンから求める。
        //   形が何も無い（平らな）ときは 1 段のまま（0 にすると、空の盤面まで「表の形」になり、土台を案内しなくなる）。
        //   rest: この手のあとに要るミノ（T 以外）。底上げの 1 個目は、これがホールドとネクストにそろっているときだけ勧める。
        rest = []; for (n = j + 1; n < rc.steps.length; n++) if (rc.steps[n][0] !== "T") rest.push(rc.steps[n][0]);
        for (n = 0; n < u.c && !rowsAt(rc, CB, n, g, j); n++) { /* 足りる段数まで増やす */ }
        (MAP[u.sig] = MAP[u.sig] || []).push({ piece: st[0], rel: hk.map(function (p) { return [p[0] - u.c, p[1]]; }), role: st[2], id: rc.id, rest: rest, minC: u.sig ? n : 1 });
        E.lock(g, st[0], d.rot, d.px, d.py);
        if (E.clearLines(g).cleared) { MAP_ERR.push(rc.id + " #" + (j + 1) + " cleared"); break; }
      }
      if (j === rc.steps.length && rc.to) {
        ue = unitSig(g, "L"); uc = unitSig(canon(rc.to, CB + rc.db), "L");
        if (ue.sig !== uc.sig) MAP_ERR.push(rc.id + " end");
        else if (ue.c !== uc.c) MAP_ERR.push(rc.id + " end rows " + ue.c + " != " + uc.c);   // db（井戸の段がいくつ増えるか）の書き間違い
      }
    }
  }
  var ROLE = { roof: 290, side: 280, up: 320, pre: 100 };
  // T の足が入る段が残っているか（形が手順表の A・B 系なのに、下に「井戸だけ空いた段」が 1 段も無いなら false）
  function footOk(g, side) {
    if (!MAP) buildMap();
    var u = unitSig(g, side), list = MAP[u.sig], i;
    if (!list) return true;
    // 底上げは余りがあるときしか使えないので数えない。ただし、表に底上げしか無い形は「あとは T を入れるだけ」の形（T は表に載せていない）
    var last = raiseOnly(list);
    for (i = 0; i < list.length; i++) if ((last || list[i].role !== "up") && u.c >= list[i].minC) return true;
    return false;
  }
  function raiseOnly(list) { return list.every(function (e) { return e.role === "up"; }); }
  // 表に底上げの手しか無い形か（T の穴が完成していて、T を使わないなら底上げするしかない）
  function upOnly(g, side) {
    if (!MAP) buildMap();
    var u = unitSig(g, side), list = MAP[u.sig];
    return !!list && raiseOnly(list) && list.some(function (e) { return u.c >= e.minC; });
  }
  // 形が手順表にあり、続きの手に要る段数もそろっているか
  function onTable(g, side) {
    if (!MAP) buildMap();
    var u = unitSig(g, side);
    return (MAP[u.sig] || []).some(function (e) { return u.c >= e.minC; });
  }
  /* 手順表から、いまの形・いまのミノで置ける手を出す。表に無い形なら null。
     kind: "slot" 屋根（T の穴が完成）/ "roof" 屋根（外側の列がまだ）/ "side" 反対側・壁・底上げの続き / "up" 底上げ / "pre" 先置き */
  function recipeMoves(g, side, piece, sur, next, hold) {
    if (!MAP) buildMap();
    var u = unitSig(g, side), list = MAP[u.sig], lp = (side === "R" && PMIR[piece]) ? PMIR[piece] : piece, k = cols(side);
    var out = [], seen = {}, ds = null, ok = false, i, n, e, cells, key, d, g2, m;
    if (!list) return null;
    function abs(p) { return [R - 1 - (u.c + p[0]), L.col(side, p[1])]; }
    // 続きに要るミノが、次の T が来るまでに見えているか（ホールドと、ネクストのうち T より前）。next が無ければ調べない。
    function have(rest) {
      var pool, a, b;
      if (!next) return true;
      pool = []; if (hold && hold !== "T") pool.push(hold);
      for (a = 0; a < next.length && next[a] !== "T"; a++) pool.push(next[a]);
      for (a = 0; a < rest.length; a++) {
        b = pool.indexOf((side === "R" && PMIR[rest[a]]) ? PMIR[rest[a]] : rest[a]);
        if (b < 0) return false;
        pool.splice(b, 1);
      }
      return true;
    }
    for (i = 0; i < list.length; i++) {
      e = list[i];
      if (u.c < e.minC) continue;
      if (e.role !== "up") ok = true;
      if (e.piece !== lp || (e.role === "up" && (sur < 2 || !have(e.rest)))) continue;
      cells = e.rel.map(abs); key = E.cellKey(cells);
      if (seen[key]) { if (ROLE[e.role] > ROLE[seen[key].role]) { seen[key].role = e.role; seen[key].id = e.id; } continue; }
      ds = ds || drops(g, piece); d = null;
      for (n = 0; n < ds.length; n++) if (E.cellKey(ds[n].cells) === key) { d = ds[n]; break; }
      if (!d) continue;
      g2 = E.cloneGrid(g); E.lock(g2, piece, d.rot, d.px, d.py);
      if (E.clearLines(g2).cleared || badCount(health(g2, side, { noTuck: true }))) continue;
      seen[key] = { role: e.role, id: e.id, cells: d.cells, rot: d.rot, px: d.px, py: d.py, done: unitMissing(g2, side, k) === 0 };
      out.push(seen[key]);
    }
    if (!ok && !out.length) return null;                 // T の足が入る段が無い: 表の形として扱わない
    for (i = 0; i < out.length; i++) {
      m = out[i];
      m.kind = m.role === "roof" ? (m.done ? "slot" : "roof") : m.role;
      m.score = ROLE[m.role] + (m.kind === "slot" ? 10 : 0);
      m.table = true;
    }
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }

  /* いまのミノのおすすめの置き場所（井戸の両隣 2 列ずつにかかる置き方だけ。反対側の 5 列だけに置く手は出さない）。
     戻り値: [{ kind, cells, rot, px, py, score }]（良い順。opt.max 個まで、既定 2）
       T:  kind "tsd"（2 段そろっている）/ "tsd_wait"（穴はあるが段が足りない。lines, missing 付き）。entry = 入れ方。
       I:  kind "tetris"（井戸に入れると 4 段消える）
       形が手順表（RECIPES）にあるとき … 表の手だけを出す（table: true）:
             "slot" 屋根で T の穴が完成 / "roof" 屋根 / "side" 反対側・壁 / "up" 底上げ（余りが 2 段以上）/ "pre" 先置き
       形が表に無いとき … 総当たりで確実なものだけ:
             "slot" T の穴が完成する / "roof"・"level" あと 1 手で完成する（near: true）/
             "fill" 外側の列を埋める / "fix" 屋根の上を埋めて次の段差を防ぐ */
  /* 表に無い形から、表の形（LST の形）になる置き方。真上から落とすだけ。反対側の 5 列にまたがってよい。
     井戸の列に入れない・段を消さない・穴や段差を作らない置き方だけ。空の盤面の最初の土台もこれで出る。 */
  function baseMoves(g, side, k, piece, ds) {
    var out = [], i, j, d, g2, h2, ok, inU, sum, kk;
    for (i = 0; i < ds.length; i++) {
      d = ds[i]; ok = true; inU = 0; sum = 0;
      for (j = 0; j < d.cells.length; j++) {
        if (d.cells[j][0] < 0 || d.cells[j][1] === k.W) { ok = false; break; }
        kk = (side === "L") ? d.cells[j][1] : C - 1 - d.cells[j][1];
        if (kk < 5) inU++;
        sum += R - 1 - d.cells[j][0];
      }
      if (!ok || !inU) continue;
      g2 = E.cloneGrid(g); E.lock(g2, piece, d.rot, d.px, d.py);
      if (E.clearLines(g2).cleared) continue;
      if (!onTable(g2, side)) continue;
      h2 = health(g2, side, { noTuck: true });
      if (badCount(h2) || h2.pockets.length || h2.stuck.length) continue;
      out.push({ kind: "base", cells: d.cells, rot: d.rot, px: d.px, py: d.py, score: 60 - sum });
    }
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }

  // I を井戸へ入れるとテトリスになり、そのあとも続けられるときの手。無ければ null。
  function tetrisMove(g, side) {
    var ie = L.spec(side, "Q", 0).iEntry, py, ev;
    if (E.collide(g, "I", ie.rot, ie.px, 0)) return null;
    py = E.dropY(g, "I", ie.rot, ie.px, 0);
    ev = lockEvent(g, { piece: "I", rot: ie.rot, px: ie.px, py: py }, false, 0);
    // 4 段消したあとまで調べる（屋根ごと下がって T の穴が床に着く形は勧めない）
    //   消したあとに T の足が入る段が残らない形（A・B の形で井戸行が 4 段ちょうど）も勧めない
    if (ev.event !== "tetris" || health(ev.grid, side).level === "broken" || !footOk(ev.grid, side)) return null;
    return { kind: "tetris", cells: E.absCells("I", ie.rot, ie.px, py), rot: ie.rot, px: ie.px, py: py, score: 500 };
  }

  /* 先読み（lst_plan.js）用: 手順表の手・テトリス・土台だけを返す（総当たりはしないので速い）。T は扱わない。
     table: 形が手順表にあるか。false のときの moves は土台（noBase のときは調べない）。 */
  function sureMoves(g, side, piece, noBase) {
    var k = cols(side), h0 = health(g, side, { noTuck: true }), m, tb;
    if (piece === "T" || badCount(h0) || (h0.pockets.length && health(g, side).level === "broken")) return { table: true, moves: [] };
    if (piece === "I" && (m = tetrisMove(g, side))) return { table: true, moves: [m] };
    tb = recipeMoves(g, side, piece, surplus(g, side));
    return tb ? { table: true, moves: tb } : { table: false, moves: noBase ? [] : baseMoves(g, side, k, piece, drops(g, piece)) };
  }

  function advise(g, side, piece, opt) {
    var k = cols(side), max = (opt && opt.max) || 2, out = [], unit = {}, nx = ["L", "J", "S", "Z", "O", "I"], base = { slot: 300, fix: 250, roof: 120, fill: 120, level: 100 };
    var i, ds, d, g2, h0, h2, s0, s2, ag0, ag2, at0, at2, p0, p2, sur, kind, score, sl, m, m0, m2, q, near, isSlot, tb, minP = -1;
    if (piece === "T") {
      sl = tsdSlots(g, side);
      for (i = 0; i < sl.length; i++) out.push({ kind: sl[i].lines === 2 ? "tsd" : "tsd_wait", cells: sl[i].cells, rot: 2, px: k.W - 1, py: sl[i].py, entry: sl[i].entry, lines: sl[i].lines, missing: sl[i].missing, score: 400 + sl[i].lines });
      out.sort(function (x, y) { return y.score - x.score; });
      return out.slice(0, max);
    }
    h0 = health(g, side, { noTuck: true });
    // 崩れているときは勧めない（まず直す）。ひさしの下の空きがあるときは、滑り込みで埋まるかまで調べて決める。
    if (badCount(h0) || (h0.pockets.length && ((opt && opt.health) || health(g, side)).level === "broken")) return out;
    if (piece === "I" && (m = tetrisMove(g, side))) return [m];
    sur = surplus(g, side);
    tb = recipeMoves(g, side, piece, sur, opt && opt.next, opt && opt.hold);
    if (tb) return tb.slice(0, max);
    if (upOnly(g, side)) return out;                     // 底上げの条件（余り 2 段以上・続きのミノが見えている）を満たさない: 勧めない
    // ---- 表に無い形: 総当たり ----
    unit[k.OA] = unit[k.A] = unit[k.B] = unit[k.OB] = 1;
    m0 = unitMissing(g, side, k); s0 = stage(g, k, h0, m0);
    ag0 = afterTsdGrid(g, side, h0); at0 = ag0 ? health(ag0, side, { noTuck: true }) : null; p0 = ag0 ? tRow(ag0, k) : -1;
    isSlot = function (x) { return x.stage === 3; };
    ds = drops(g, piece);
    for (i = 0; i < ds.length; i++) {
      d = ds[i];
      q = tryPlace(g, side, k, unit, piece, d, h0);
      if (!q) continue;
      g2 = q.grid; h2 = q.h; m2 = q.miss; s2 = q.stage;
      if (s0 === 3 && s2 < 3) continue;                 // できている T の穴は壊さない
      // 外側の列（壁ぎわ・反対側との境）を 2 段以上へこませる置き方は勧めない
      if (solidH(g2, k.A) - solidH(g2, k.OA) >= 2 || solidH(g2, k.B) - solidH(g2, k.OB) >= 2) continue;
      ag2 = afterTsdGrid(g2, side, h2); at2 = ag2 ? health(ag2, side, { noTuck: true }) : null; p2 = ag2 ? tRow(ag2, k) : -1;
      if (at2 && (badCount(at2) || worstLift(at2) >= 99)) continue;
      kind = ""; near = false;
      if (s2 === 3 && s0 < 3) kind = "slot";
      else if (s0 === 3) { if (at0 && at0.level !== "ok" && at2 && at2.level === "ok") kind = "fix"; }
      else if (reach(g2, side, k, unit, nx, h2, isSlot)) { kind = s2 === 2 ? "roof" : "level"; near = true; }   // あと 1 手で T の穴が完成する
      else if (s0 === 2 && s2 === 2 && m0 > 0 && m2 > 0 && m2 < m0) kind = "fill";                               // 外側の列の空きが減った
      if (!kind) continue;
      score = base[kind] + (near ? 100 : 0) - 4 * (4 - q.inUnit) - (R - d.cells[0][0]) * 0.5;
      if (at2) {
        score += at2.level === "ok" ? 20 : -15 * worstLift(at2);
        if (minP < 0 || p2 < minP) minP = p2;
      }
      out.push({ kind: kind, near: near, cells: d.cells, rot: d.rot, px: d.px, py: d.py, score: score, nextT: at2 ? p2 : -1 });
    }
    // T-Spin ダブルのあと次の T の段が高くなる置き方: 余りが 2 段以上なら歓迎、そうでなければ避ける
    for (i = 0; i < out.length; i++) if (out[i].nextT >= 0) out[i].score += (sur >= 2 ? 8 : -8) * (out[i].nextT - minP);
    if (!out.length) return baseMoves(g, side, k, piece, ds).slice(0, max);   // 候補が無い: 表の形になる置き方（土台）
    out.sort(function (x, y) { return y.score - x.score; });
    // ひさしの下の空きがある盤面では、横の入口をふさいで穴にしてしまう置き方を除く（滑り込みまで調べる重い判定なので上位だけ）
    if (h0.pockets.length) {
      ds = [];
      for (i = 0; i < out.length && ds.length < max; i++) {
        g2 = E.cloneGrid(g); E.lock(g2, piece, out[i].rot, out[i].px, out[i].py);
        if (health(g2, side).level !== "broken") ds.push(out[i]);
      }
      out = ds;
    }
    return out.slice(0, max);
  }

  // ---------- 検算 ----------

  var MIR = { L: "J", J: "L", S: "Z", Z: "S" };
  function mirPiece(side, p) { return side === "R" && MIR[p] ? MIR[p] : p; }
  // 左版で書いた行（上→下、最後が床）を盤面にする
  function gridFromRows(rows, side) {
    var g = E.emptyGrid(), i, c, r;
    for (i = 0; i < rows.length; i++) {
      r = R - rows.length + i;
      for (c = 0; c < C; c++) if (rows[i].charAt(c) !== "_") g[r][L.col(side, c)] = "x";
    }
    return g;
  }
  function cellsFromText(txt, side) {
    return txt.split(" ").map(function (hk) { var p = hk.split(","); return [L.row(+p[0]), L.col(side, +p[1])]; });
  }
  // cells にぴったり重なる置き方（接地しているもの）
  function findPlacement(g, piece, cells) {
    var key = E.cellKey(cells), rot, px, py;
    for (rot = 0; rot < 4; rot++) for (px = -2; px < C; px++) for (py = -2; py < R; py++) {
      if (E.cellKey(E.absCells(piece, rot, px, py)) !== key) continue;
      if (!E.collide(g, piece, rot, px, py) && E.collide(g, piece, rot, px, py + 1)) return { rot: rot, px: px, py: py };
    }
    return null;
  }
  function sameShape(g1, g2) {
    for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) if (!!g1[r][c] !== !!g2[r][c]) return false;
    return true;
  }
  function putCells(g, cells) { for (var i = 0; i < cells.length; i++) g[cells[i][0]][cells[i][1]] = "x"; }

  /* 全通りの検算。{ ok, cases, fails, table, tech, bad, advise } を返す。
       table  … 基本形の表の全状態（左右 × Q/P × b=0..6 × 置く順 2 通り）と井戸のテトリス
       tech   … 技のカタログ全件を左右で再現（健全な技は崩れ 0、失敗例は警報あり、終了盤面が一致）
       bad    … 壊れ方の例がすべて「崩れ」になる
       advise … おすすめが、カタログの手をどれだけ当てるか（合否には使わない目安） */
  function selfTest() {
    var fails = [], cases = 0, sides = ["L", "R"], sts = ["Q", "P"], orders = [["wall", "roof"], ["roof", "wall"]];
    var table = { positions: 0 }, tech = { runs: 0, positions: 0, tsd: 0, warn: 0, lookWarn: 0, failFlagged: 0 }, bad = { cases: 0 };
    var adv = { steps: 0, top1: 0, top2: 0, any: 0, miss: [] };
    function chk(cond, msg) { if (!cond) fails.push(msg); }

    // --- 表の全状態 ---
    sides.forEach(function (s) {
      sts.forEach(function (st) {
        for (var b = 0; b <= 6; b++) orders.forEach(function (ord) {
          cases++;
          var sp = L.spec(s, st, b), g = L.build(s, st, b), tag = "table " + s + st + b + " " + ord.join(">"), placed = { wall: false, roof: false };
          function look(when) {
            table.positions++;
            var h = health(g, s), rc = recognize(g, s), sl = tsdSlots(g, s), both = placed.wall && placed.roof;
            chk(h.level === "ok", tag + " " + when + " level=" + h.level);
            chk(!!rc && rc.st === st && rc.b === b && rc.wall === placed.wall && rc.roof === placed.roof, tag + " " + when + " recognize");
            chk(h.arms.length === (placed.roof ? 1 : 0), tag + " " + when + " arms=" + h.arms.length);
            chk(both ? (sl.length === 1 && sl[0].lines === 2 && E.cellKey(sl[0].cells) === E.cellKey(sp.t)) : sl.length === 0, tag + " " + when + " tsdSlots");
            chk(surplus(g, s) === 0, tag + " " + when + " surplus=" + surplus(g, s));
          }
          look("start");
          ord.forEach(function (part) { putCells(g, sp[part]); placed[part] = true; look(part); });
          var at = afterTsd(g, s);
          chk(!!at && at.level === "ok", tag + " afterTsd");
          var ev = lockEvent(g, { piece: "T", rot: sp.tFinal.rot, px: sp.tFinal.px, py: sp.tFinal.py }, true, 0);
          chk(ev.event === "tsd", tag + " event=" + ev.event);
          table.positions++;
          var rc2 = recognize(ev.grid, s);
          chk(!!rc2 && rc2.st === sp.next.st && rc2.b === sp.next.b && !rc2.wall && !rc2.roof, tag + " after recognize");
          chk(health(ev.grid, s).level === "ok", tag + " after level");
          chk(surplus(ev.grid, s) === -sp.refill, tag + " after surplus=" + surplus(ev.grid, s));
        });
      });
    });
    // --- 井戸のテトリス（b=4..7、壁・屋根の有無 4 通り）---
    sides.forEach(function (s) {
      sts.forEach(function (st) {
        for (var b = 4; b <= 7; b++) for (var m = 0; m < 4; m++) {
          cases++; table.positions++;
          var sp = L.spec(s, st, b), g = L.build(s, st, b), ie = sp.iEntry, tag = "tetris " + s + st + b + " m" + m;
          if (m & 1) putCells(g, sp.wall);
          if (m & 2) putCells(g, sp.roof);
          var py = E.dropY(g, "I", ie.rot, ie.px, 0);
          var ev = lockEvent(g, { piece: "I", rot: ie.rot, px: ie.px, py: py }, false, 0);
          var rc = recognize(ev.grid, s);
          chk(ev.event === "tetris", tag + " event=" + ev.event);
          chk(!!rc && rc.st === st && rc.b === b - 4 && rc.wall === !!(m & 1) && rc.roof === !!(m & 2), tag + " recognize");
          chk(health(ev.grid, s).level === "ok", tag + " level");
          var ad = advise(g, s, "I");
          chk(ad.length === 1 && ad[0].kind === "tetris", tag + " advise");
        }
      });
    });

    // --- 技のカタログ ---
    var list = (window.TT_LSTTECH && window.TT_LSTTECH.list) || [];
    chk(list.length > 0, "tech catalog missing");
    list.forEach(function (t) {
      sides.forEach(function (s) {
        cases++; tech.runs++;
        var g = gridFromRows(t.start, s), tag = "tech " + t.id + " " + s, flagged = false, stop = false;
        function look(when) {
          tech.positions++;
          var h = health(g, s), at = afterTsd(g, s);
          if (t.fail) { if (h.level !== "ok" || (at && at.level !== "ok")) flagged = true; return; }
          chk(h.level !== "broken", tag + " " + when + " broken");
          if (h.level === "warn") tech.warn++;
          if (at && at.level !== "ok") { tech.lookWarn++; chk(at.level !== "broken", tag + " " + when + " afterTsd broken"); }
        }
        look("start");
        t.steps.forEach(function (stp, n) {
          if (stop) return;
          var piece = mirPiece(s, stp[0]), cells = cellsFromText(stp[1], s), pl = findPlacement(g, piece, cells), ev, sl, ad, key, hit, x;
          if (!pl) { fails.push(tag + " step" + (n + 1) + " cannot place"); stop = true; return; }
          if (piece === "T") {
            sl = tsdSlots(g, s).filter(function (x) { return x.lines === 2 && E.cellKey(x.cells) === E.cellKey(cells); });
            chk(sl.length === 1, tag + " step" + (n + 1) + " tsdSlots");
            ev = lockEvent(g, { piece: "T", rot: pl.rot, px: pl.px, py: pl.py }, true, 0);
            chk(ev.event === "tsd", tag + " step" + (n + 1) + " event=" + ev.event);
            tech.tsd++;
          } else {
            // おすすめの当たり具合（健全な技の、井戸の両隣にかかる手だけ）
            if (!t.fail && cells.some(function (rc) { var kk = s === "L" ? rc[1] : C - 1 - rc[1]; return kk < 5; })) {
              ad = advise(g, s, piece, { max: 9 }); key = E.cellKey(cells); hit = -1;
              for (x = 0; x < ad.length; x++) if (E.cellKey(ad[x].cells) === key) { hit = x; break; }
              adv.steps++;
              if (hit === 0) adv.top1++;
              if (hit >= 0 && hit < 2) adv.top2++;
              if (hit >= 0) adv.any++; else if (s === "L") adv.miss.push(t.id + "#" + (n + 1) + stp[0]);
            }
            ev = lockEvent(g, { piece: piece, rot: pl.rot, px: pl.px, py: pl.py }, false, 0);
          }
          g = ev.grid;
          look("step" + (n + 1));
        });
        if (stop) return;
        chk(sameShape(g, gridFromRows(t.after, s)), tag + " after mismatch");
        if (t.fail) { if (flagged) tech.failFlagged++; else fails.push(tag + " not flagged"); }
      });
    });

    // --- 壊れ方の例（すべて「崩れ」になること）---
    sides.forEach(function (s) {
      var k = cols(s), b = 2, sp = L.spec(s, "Q", b), ev, g, d, py, sl, res;
      function fresh(wall, roof) { var x = L.build(s, "Q", b); if (wall) putCells(x, sp.wall); if (roof) putCells(x, sp.roof); return x; }
      function broken(name, grid) { cases++; bad.cases++; chk(health(grid, s).level === "broken", "bad " + s + " " + name + " level=" + health(grid, s).level); }
      function dropOn(grid, piece, want) {   // want(cells) が真になる真上落としを 1 つ置く
        var ds = drops(grid, piece), i;
        for (i = 0; i < ds.length; i++) if (want(ds[i].cells)) { E.lock(grid, piece, ds[i].rot, ds[i].px, ds[i].py); return true; }
        return false;
      }
      function colsOf(cells) { var o = {}; cells.forEach(function (rc) { o[rc[1]] = 1; }); return o; }
      // 1. I を横にして井戸をふさぐ
      g = fresh(false, false);
      chk(dropOn(g, "I", function (cs) { var o = colsOf(cs); return o[k.OA] && o[k.A] && o[k.W] && o[k.B]; }), "bad " + s + " I-flat setup");
      broken("I-flat over well", g);
      // 2. 井戸行が 2 段しかないのに I を井戸へ
      g = fresh(false, false); py = E.dropY(g, "I", sp.iEntry.rot, sp.iEntry.px, 0);
      ev = lockEvent(g, { piece: "I", rot: sp.iEntry.rot, px: sp.iEntry.px, py: py }, false, 0);
      chk(ev.event === "clear", "bad " + s + " I-early event=" + ev.event);
      broken("I into shallow well", ev.grid);
      // 3. O を井戸にかぶせる
      g = fresh(true, false);
      chk(dropOn(g, "O", function (cs) { var o = colsOf(cs); return o[k.A] && o[k.W]; }), "bad " + s + " O setup");
      broken("O over well", g);
      // 4. T を縦で入れて回さずに固定
      g = fresh(true, true); py = E.dropY(g, "T", sp.tEntry.rot, sp.tEntry.px, 0);
      ev = lockEvent(g, { piece: "T", rot: sp.tEntry.rot, px: sp.tEntry.px, py: py }, false, 0);
      chk(ev.event === "t_wasted", "bad " + s + " T-no-spin event=" + ev.event);
      broken("T locked without rotating", ev.grid);
      // 5. T-Spin シングル（反対側の上の段が 1 マス欠けている）
      g = fresh(true, true); g[L.row(b + 1)][L.col(s, 9)] = null;
      sl = tsdSlots(g, s);
      chk(sl.length === 1 && sl[0].lines === 1 && sl[0].missing.length === 1, "bad " + s + " TSS slot");
      ev = lockEvent(g, { piece: "T", rot: sp.tFinal.rot, px: sp.tFinal.px, py: sp.tFinal.py }, true, 0);
      chk(ev.event === "t_wasted" && ev.spin === "full" && ev.cleared === 1, "bad " + s + " TSS event=" + ev.event);
      broken("T-Spin single", ev.grid);
      // 6. 壁・屋根のあと、次の壁を先に置く（T が入らなくなる）
      g = fresh(true, true); d = cellsFromText((b + 2) + ",1 " + (b + 3) + ",0 " + (b + 3) + ",1 " + (b + 4) + ",0", s);
      res = findPlacement(g, mirPiece(s, "S"), d);
      chk(!!res, "bad " + s + " next-wall setup");
      if (res) { putCells(g, d); broken("next wall pre-placed", g); }
      // 7. 井戸行 3 段＋壁＋屋根で I を井戸へ（テトリスにはなるが屋根が床に落ちる）
      g = L.build(s, "Q", 3); putCells(g, L.spec(s, "Q", 3).wall); putCells(g, L.spec(s, "Q", 3).roof);
      py = E.dropY(g, "I", sp.iEntry.rot, sp.iEntry.px, 0);
      ev = lockEvent(g, { piece: "I", rot: sp.iEntry.rot, px: sp.iEntry.px, py: py }, false, 0);
      chk(ev.event === "tetris", "bad " + s + " roof-drop event=" + ev.event);
      broken("tetris that drops the roof", ev.grid);
      // 8. Q の形に P 用の屋根を置く（屋根の下が 2 段空く）
      g = fresh(false, false); putCells(g, L.spec(s, "P", b).roof);
      broken("roof two rows too high", g);
    });

    // ---- 段差づまり＋ひさしの下の空き（左右とも）----
    //   直せる段差（底上げ 1 段）に、滑り込みで埋まる空きが重なっただけなら「注意」。
    //   直せない段差（何段上げてもそろわない）に空きが重なったら「崩れ」のまま。
    [
      ["step+pocket", "warn", ["___XX_____", "___X______", "X__XX_____", "XX_XXXXXXX", "XX_XXXXXXX", "XX_XXXXXXX"]],
      ["dead step+pocket", "broken", ["____X_____", "____X_____", "____X__XX_", "____X___XX", "____XXXXXX", "X__XXXXXXX"]]
    ].forEach(function (t) {
      sides.forEach(function (s) {
        var lv = health(gridFromRows(t[2], s), s).level;
        cases++; chk(lv === t[1], "mix " + s + " " + t[0] + " level=" + lv);
      });
    });

    // ---- 手順表: 全手順を実エンジンで進められること、終わりの形が次の形と一致すること、左右とも表から手が出ること ----
    buildMap();
    MAP_ERR.forEach(function (e) { fails.push("recipe " + e); });
    cases += RECIPES.length;
    var rcp = { recipes: RECIPES.length, shapes: Object.keys(MAP).length, moves: 0 };
    ["L", "R"].forEach(function (s) {
      ["A", "B", "Q", "P"].forEach(function (nm) {
        var g0 = canon(nm, 3), gg = E.emptyGrid(), r, c, n = 0;
        for (r = 0; r < R; r++) for (c = 0; c < C; c++) if (g0[r][c]) gg[r][L.col(s, c)] = "x";
        E.ORDER.forEach(function (p) { if (p !== "T") n += advise(gg, s, p, { max: 9 }).filter(function (m) { return m.table; }).length; });
        cases++; rcp.moves += n;
        if (!n) fails.push("recipe " + s + " " + nm + " no move");
      });
    });
    // ---- T の穴が完成した A の形: 井戸だけ空いた段が 5 段以上なら I はテトリス、4 段ちょうどでは勧めない（T の足が入る段が無くなる） ----
    ["L", "R"].forEach(function (s) {
      ["S", "Z"].forEach(function (roof) {
        [4, 5, 6, 7, 8].forEach(function (n) {
          var g0 = canon("A", n), g = E.emptyGrid(), r, c, m, d = unitSig(g0, "L").c - n;
          for (r = R - 1; r - d >= 0; r--) for (c = 0; c < C; c++) if (g0[r - d][c]) g[r][L.col(s, c)] = "x";
          m = advise(g, s, mirPiece(s, roof), { max: 1 })[0]; cases++;
          if (!m || m.kind !== "slot") { fails.push("tetris roof " + s + " " + roof + n); return; }
          E.lock(g, mirPiece(s, roof), m.rot, m.px, m.py);
          m = advise(g, s, "I", { max: 1 })[0];
          if (!!(m && m.kind === "tetris") !== (n >= 5)) fails.push("tetris " + s + " " + roof + n + " " + (m ? m.kind : "none"));
          // 余りが無いときは、底上げを「土台」の名前で勧めない
          for (r = 0; r < R; r++) for (c = 5; c < C; c++) if (R - 1 - r > n + 1) g[r][L.col(s, c)] = null;
          m = advise(g, s, mirPiece(s, roof), { max: 1 }); cases++;
          if (surplus(g, s) < 2 && m.length) fails.push("raise without surplus " + s + " " + roof + n + " " + m[0].kind);
        });
      });
      // 壁だけ置いた P の形（井戸だけ空いた段は 3 段＋1）: テトリスのあとも屋根 → T と続けられる
      var gp = gridFromRows(["X____XXXXX", "XX_X_XXXXX", "XX_XXXXXXX", "XX_XXXXXXX", "XX_XXXXXXX", "XX_XXXXXXX"], s), mp = advise(gp, s, "I", { max: 1 })[0]; cases++;
      if (!mp || mp.kind !== "tetris") fails.push("tetris P wall " + s + " " + (mp ? mp.kind : "none"));
      // 入れられない T の腕と、別の場所のひさしの下の空き: 空きのほうを「穴」と取り違えない
      var hb = health(gridFromRows(["XX________", "X___XXXX__", "XX__XXX___", "XX_XXXXXXX", "XX_XXXXXXX", "XX_XXXXXXX"], s), s); cases++;
      if (hb.level !== "broken" || hb.holes.length || hb.deadArms.length !== 1 || hb.pockets.length !== 1) fails.push("dead arm + pocket " + s + " " + JSON.stringify([hb.level, hb.holes, hb.deadArms, hb.pockets]));
    });
    // ---- 手順表を、始まりの形の下に要るぎりぎりの段数で: 案内（advise）が最後まで表の手を出すこと（左右とも） ----
    RECIPES.forEach(function (rc) {
      ["L", "R"].forEach(function (s) {
        var g0 = canon(rc.from, 2), sh = unitSig(g0, "L").c - MINB[rc.id], g = E.emptyGrid(), r, c, j, st, cells, key, m, sl;
        for (r = R - 1; r - sh >= 0; r--) for (c = 0; c < C; c++) if (g0[r - sh][c]) g[r][L.col(s, c)] = "x";
        for (j = 0; j < rc.steps.length; j++) {
          st = rc.steps[j]; cases++;
          cells = st[1].split(" ").map(function (t) { var p = t.split(","); return [R - 1 - (2 + (+p[0]) - sh), L.col(s, +p[1])]; }); key = E.cellKey(cells);
          if (st[0] === "T") {
            sl = tsdSlots(g, s).filter(function (x) { return x.lines === 2 && E.cellKey(x.cells) === key; })[0];
            if (!sl) { fails.push("min rows " + s + " " + rc.id + " #" + (j + 1) + " T"); break; }
            g = lockEvent(g, { piece: "T", rot: 2, px: cols(s).W - 1, py: sl.py }, true, 0).grid; continue;
          }
          m = advise(g, s, mirPiece(s, st[0]), { max: 9 }).filter(function (x) { return x.table && E.cellKey(x.cells) === key; })[0];
          if (!m) { fails.push("min rows " + s + " " + rc.id + " #" + (j + 1) + " " + st[0] + " not advised"); break; }
          E.lock(g, mirPiece(s, st[0]), m.rot, m.px, m.py);
        }
      });
    });
    // ---- 土台: 空の盤面から、I を置くと表の形になり、続けて表から手が出ること（左右とも） ----
    var bs = { moves: 0 };
    ["L", "R"].forEach(function (s) {
      var g0 = E.emptyGrid(), m = advise(g0, s, "I", { max: 2 }), n = 0;
      cases++;
      if (!m.length || m[0].kind !== "base") { fails.push("base " + s + " no move on the empty board"); return; }
      E.lock(g0, "I", m[0].rot, m[0].px, m[0].py);
      E.ORDER.forEach(function (p) { if (p !== "T") n += advise(g0, s, p, { max: 9 }).filter(function (x) { return x.table; }).length; });
      bs.moves += n;
      if (!n) fails.push("base " + s + " no table move after the base");
    });
    return { ok: !fails.length, cases: cases, fails: fails, table: table, tech: tech, bad: bad, advise: adv, recipe: rcp, base: bs };
  }

  window.TT_LSTRULE = {
    health: health, afterTsd: afterTsd, tsdSlots: tsdSlots, recognize: recognize, surplus: surplus,
    fillNeed: fillNeed, lockEvent: lockEvent, advise: advise, sureMoves: sureMoves, onTable: onTable, upOnly: upOnly, drops: drops, shape: unitSig, canon: canon, selfTest: selfTest
  };
})();
