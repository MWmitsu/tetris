/* LST積み（T-Spin ダブルを左右どちらかの端で繰り返す積み方）の座標表。
   - 画面・DOM に依存しない純関数だけを持つ（window.TT のエンジン関数のみ使用）。
   - 推測ロジックは無い。形は「左右 × 状態(Q/P) × 井戸の深さ b」で一意に決まる表で、
     selfTest() が実エンジンで全通りを検算する（壁・屋根が真上から置ける → T-Spin ダブル →
     残りが次の状態の土台と一致）。

   記号:
     side  "L"=盤面の左端で積む / "R"=右端で積む（右版はミノが L↔J・S↔Z に入れ替わる）
     k     ユニット内の列（0 が壁側）。盤面の列は 左版 c=k、右版 c=9-k。ユニットは k=0..4 の5列。
     h     床からの段（0 が最下段）。盤面の行は r = ROWS-1-h。
     b     井戸行の数。井戸行は k=2 だけが空で、残り9列が埋まっている段（後で I を入れてテトリス）。
     F     反対側の5列（k=5..9）。アプリが段単位で自動補充する。

   状態 Q（壁側2列が平ら）: 壁= L(左)/J(右)、屋根= S(左)/Z(右)。TSD で段 b, b+1 が消え、P(b) になる。
   状態 P（壁側の列が1段高い）: 壁= S(左)/Z(右)、屋根= L(左)/J(右)。TSD で段 b+1, b+2 が消え、Q(b+1) になる。
   T の入れ方: 左版は T を縦（コブが壁側）にして k=1,2 の位置へ落とし、スロットの底で左回転。
               右版は左右対称（右回転）。Q には別の入れ方（壁蹴りを使う）もあるので、
               成功判定に壁蹴りの番号は使わないこと。
   I: b が 4 以上のとき k=2 に縦で入れるとテトリス（4段消去）になり b が 4 減る。状態は変わらない。 */
(function () {
  "use strict";
  var E = window.TT;
  if (!E) return;
  var R = E.ROWS, C = E.COLS;

  function row(h) { return R - 1 - h; }
  function col(side, k) { return side === "L" ? k : (C - 1) - k; }

  // 1ユニットの仕様。セルはすべて盤面座標 [row, col]。
  function spec(side, st, b) {
    var left = side === "L", q = st === "Q", d = q ? 0 : 1;
    function P(h, k) { return [row(h), col(side, k)]; }
    return {
      side: side, st: st, b: b,
      wallPiece: q ? (left ? "L" : "J") : (left ? "S" : "Z"),
      roofPiece: q ? (left ? "S" : "Z") : (left ? "L" : "J"),
      // 井戸行の上に最初からある土台（前のラウンドの残り）
      base: q ? [P(b, 3), P(b, 4)] : [P(b, 0), P(b, 3), P(b, 4), P(b + 1, 3)],
      wall: q ? [P(b, 0), P(b, 1), P(b + 1, 0), P(b + 2, 0)] : [P(b, 1), P(b + 1, 0), P(b + 1, 1), P(b + 2, 0)],
      roof: q ? [P(b + 1, 4), P(b + 2, 4), P(b + 2, 3), P(b + 3, 3)] : [P(b + 1, 4), P(b + 2, 4), P(b + 3, 4), P(b + 3, 3)],
      t: [P(b + 1 + d, 1), P(b + 1 + d, 2), P(b + 1 + d, 3), P(b + d, 2)],
      fillTop: b + 1 + d,                       // 反対側5列を埋める最上段（床からの段）
      clearRows: [row(b + d), row(b + 1 + d)],  // T-Spin ダブルで消える2行
      refill: q ? 3 : 2,                        // TSD 後に反対側へ補充する段数（次の状態の fillTop まで）
      next: q ? { st: "P", b: b } : { st: "Q", b: b + 1 },
      // T の入れ方（落とす向き・位置と、スロットの底で回す方向。dir: -1=左回転 / 1=右回転）
      tEntry: left ? { rot: 3, px: 1, dir: -1 } : { rot: 1, px: 6, dir: 1 },
      tFinal: { rot: 2, px: left ? 1 : 6, py: 17 - b - d },
      // 井戸に入れる I（縦）の位置
      iEntry: left ? { rot: 1, px: 0 } : { rot: 1, px: 5 },
      wellCol: col(side, 2)
    };
  }

  // 状態 (side, st, b) の開始盤面を作る（壁・屋根・T は置いていない状態）。
  //   fill: 土台に使う色（省略時は "x"）。
  function build(side, st, b, fill) {
    var f = fill || "x", g = E.emptyGrid(), sp = spec(side, st, b), h, k, i;
    for (h = 0; h < b; h++) for (k = 0; k < 5; k++) if (k !== 2) g[row(h)][col(side, k)] = f; // 井戸行
    for (i = 0; i < sp.base.length; i++) g[sp.base[i][0]][sp.base[i][1]] = f;
    for (h = 0; h <= sp.fillTop; h++) for (k = 5; k < 10; k++) g[row(h)][col(side, k)] = f;   // 反対側5列
    return g;
  }

  function cellsFilled(g, cells) {
    for (var i = 0; i < cells.length; i++) if (!g[cells[i][0]] || !g[cells[i][0]][cells[i][1]]) return false;
    return true;
  }
  function cellsEmpty(g, cells) {
    for (var i = 0; i < cells.length; i++) if (g[cells[i][0]] && g[cells[i][0]][cells[i][1]]) return false;
    return true;
  }

  // 盤面のユニット5列（k=0..4）が「build() ＋ 置いた壁・屋根」と一致するかを調べる。
  // 壁・屋根を置いたかどうかは盤面から読む（フラグを持たないので、戻す/出し直しでずれない）。
  //   戻り値: { ok, wall: 置済みか, roof: 置済みか }
  function readUnit(g, side, st, b) {
    var sp = spec(side, st, b), want = build(side, st, b), i, r, k, c;
    var wall = cellsFilled(g, sp.wall), roof = cellsFilled(g, sp.roof);
    if (wall) for (i = 0; i < sp.wall.length; i++) want[sp.wall[i][0]][sp.wall[i][1]] = "x";
    if (roof) for (i = 0; i < sp.roof.length; i++) want[sp.roof[i][0]][sp.roof[i][1]] = "x";
    var ok = true;
    for (r = 0; r < R && ok; r++) for (k = 0; k < 5; k++) {
      c = col(side, k);
      if (!!g[r][c] !== !!want[r][c]) { ok = false; break; }
    }
    return { ok: ok, wall: wall, roof: roof };
  }

  // 真上から落とすだけで cells に置ける (rot, px) の一覧（S/Z は向き違いで同じセルになるものがある）
  function dropsTo(g, piece, cells) {
    var key = E.cellKey(cells), out = [], rot, px, py;
    for (rot = 0; rot < 4; rot++) for (px = -2; px < C; px++) {
      if (E.collide(g, piece, rot, px, 0)) continue;
      py = E.dropY(g, piece, rot, px, 0);
      if (E.cellKey(E.absCells(piece, rot, px, py)) === key) out.push({ rot: rot, px: px, py: py });
    }
    return out;
  }

  // 全通りの検算。{ ok, cases, fails, sample } を返す。
  function selfTest() {
    var fails = [], sample = [], cases = 0;
    var sides = ["L", "R"], sts = ["Q", "P"], orders = [["wall", "roof"], ["roof", "wall"]];
    sides.forEach(function (s) {
      sts.forEach(function (st) {
        for (var b = 0; b <= 6; b++) orders.forEach(function (ord) {
          cases++;
          var sp = spec(s, st, b), g = build(s, st, b), tag = s + st + b + " " + ord.join(">");
          // 開始盤面の整合（壁・屋根・T の置き場所が空で、readUnit が「何も置いていない」と読む）
          if (!cellsEmpty(g, sp.wall) || !cellsEmpty(g, sp.roof) || !cellsEmpty(g, sp.t)) fails.push(tag + " start overlaps");
          var ru0 = readUnit(g, s, st, b);
          if (!ru0.ok || ru0.wall || ru0.roof) fails.push(tag + " readUnit(start)");
          ord.forEach(function (part) {
            var p = part === "wall" ? sp.wallPiece : sp.roofPiece, d = dropsTo(g, p, sp[part]);
            if (!d.length) fails.push(tag + " " + part + " unreachable");
            if (b === 1 && ord[0] === "wall") sample.push(tag + " " + part + ": " + d.map(function (x) { return p + " rot" + x.rot + " px" + x.px; }).join(" / "));
            sp[part].forEach(function (rc) { g[rc[0]][rc[1]] = p; });
          });
          var ru1 = readUnit(g, s, st, b);
          if (!ru1.ok || !ru1.wall || !ru1.roof) fails.push(tag + " readUnit(placed)");
          // T: 縦で落とす → スロットの底で回す → T-Spin ダブル
          var te = sp.tEntry;
          if (E.collide(g, "T", te.rot, te.px, 0)) { fails.push(tag + " T entry blocked"); return; }
          var py = E.dropY(g, "T", te.rot, te.px, 0);
          var res = E.rotate(g, { piece: "T", rot: te.rot, px: te.px, py: py }, te.dir);
          if (!res) { fails.push(tag + " T rotate failed"); return; }
          var a = { piece: "T", rot: res.rot, px: res.px, py: res.py };
          var spin = E.tSpinType(g, a, res.kick);
          var g2 = E.cloneGrid(g); E.lock(g2, "T", a.rot, a.px, a.py);
          var cl = E.clearLines(g2);
          if (E.cellKey(E.absCells("T", a.rot, a.px, a.py)) !== E.cellKey(sp.t) || spin !== "full" || cl.cleared !== 2 ||
              a.rot !== sp.tFinal.rot || a.px !== sp.tFinal.px || a.py !== sp.tFinal.py) {
            fails.push(tag + " T kick=" + res.kick + " spin=" + spin + " cleared=" + cl.cleared);
          }
          // 真上からは T を置けない（回転入れが必要）ことの確認
          if (dropsTo(g, "T", sp.t).length) fails.push(tag + " T reachable by straight drop");
          // 残りが次の状態の土台と一致（ユニット5列）。反対側は補充後に一致。
          var nx = build(s, sp.next.st, sp.next.b);
          for (var r = 0; r < R; r++) for (var k = 0; k < 5; k++) {
            var c = col(s, k);
            if (!!cl.grid[r][c] !== !!nx[r][c]) fails.push(tag + " residue h" + (R - 1 - r) + " k" + k);
          }
          // 反対側: 消去後に埋まっている段数 + refill が次の fillTop+1 と一致
          var filledF = 0;
          for (var h = 0; h < R; h++) { if (cl.grid[row(h)][col(s, 5)]) filledF++; else break; }
          if (filledF + sp.refill !== spec(s, sp.next.st, sp.next.b).fillTop + 1) fails.push(tag + " refill rows");
        });
      });
    });
    // 井戸へのテトリス（b=4..7）: 4段消えて b が 4 減り、状態は変わらない
    sides.forEach(function (s) {
      sts.forEach(function (st) {
        for (var b = 4; b <= 7; b++) {
          cases++;
          var sp = spec(s, st, b), g = build(s, st, b), ie = sp.iEntry;
          var py = E.dropY(g, "I", ie.rot, ie.px, 0);
          E.lock(g, "I", ie.rot, ie.px, py);
          var cl = E.clearLines(g), nx = build(s, st, b - 4), same = cl.cleared === 4;
          for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) if (!!cl.grid[r][c] !== !!nx[r][c]) same = false;
          if (!same) fails.push(s + st + b + " I tetris mismatch cleared=" + cl.cleared);
        }
      });
    });
    return { ok: !fails.length, cases: cases, fails: fails, sample: sample };
  }

  window.TT_LST = {
    row: row, col: col, spec: spec, build: build, readUnit: readUnit, dropsTo: dropsTo,
    cellsFilled: cellsFilled, cellsEmpty: cellsEmpty, selfTest: selfTest
  };
})();
