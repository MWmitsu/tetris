/* テンプレ練習の形（図）を解析して「必要なミノ」と「組める順」を求める。
   画面には依存しない純粋な計算だけ（window.TT = engine.js を使う。engine.js は変更しない）。

   入力: form.grid（文字列の配列。X=土台(配置済み) / I L O Z T J S=置く目標 / _=空。下端を床に合わせる）
   出力: analyze(grid) → {
     ok, status, why,
     pieces: [{ piece, cells:[[row,col]×4] }]  … 図を色どおりにミノへ分けた結果（盤面座標・開始時の位置）
     order:  [pieces の添字 …]                  … 実際に置ける順の一例
     types:  ["L","S","T", …]                   … その順のミノ種（＝供給するミノ列）
     trim, clears, nodes,
     ease:   0 | 1 | 2                           … その順の置きやすさ（下の「やさしい順を優先」）
     easeSure: true | false                      … ease より やさしい順が無いと確かめ切れたか（探索を打ち切ったら false）
   }
   status: ok / empty（目標なし）/ label（色からミノを決められない）/ order（置ける順が無い）/
           limit（探索打ち切り）/ spawn（出現位置が塞がっている）

   「置ける」の条件（実際のゲームと同じ）:
     - 出現位置から ←→・↓・左右回転（SRSの壁蹴りつき）だけで、その位置まで動かせる（180°回転は使わない）
     - その位置で下に落ちない（＝ハードドロップで固定できる）
     - 置いたあとのライン消去と、それに伴う残りの目標のずれも同じ規則で進める

   やさしい順を優先（順は ease の小さいものから探す。Tスピンの枠に入れる T＝屋根つきの T だけは、どの段階でも回転入れを認める）:
     ease 0 … どのミノも「向きを決めて、上から落とすだけ」で置ける順
     ease 1 … 加えて「向きを決めたあと、←→↓ だけで屋根の下へ横から滑り込ませる」置き方を使う順
     ease 2 … T 以外のミノにも、下で回す・壁蹴りで入れる置き方が要る順
   ミノの出し方（reorder のランダム順）も、解析で決まった ease の範囲から選ぶ。
*/
window.TT_TPSOLVE = (function () {
  "use strict";
  const E = window.TT;
  const ROWS = E.ROWS, COLS = E.COLS;
  const LABELS = "ILOZTJS";
  const MAX_SEG = 12;       // 試すミノ分けの上限（同じ色が隣り合うと分け方が複数ある）
  const NODE_LIMIT = 6000;  // 到達判定の回数の上限（1回の解析あたり）
  const REORDER_LIMIT = 500; // ランダム順を作り直すときの上限（超えたら解析時の順をそのまま使う）

  // ---- 盤面モデル（app.js の hcSetupCells / setupHoneycupBoard と同じ規則）----
  function spawnBlocked(grid) {
    for (let i = 0; i < E.ORDER.length; i++) {
      const s = E.spawnState(E.ORDER[i]);
      if (E.collide(grid, s.piece, s.rot, s.px, s.py)) return true;
    }
    return false;
  }
  function build(rows) {
    const grid = E.emptyGrid(), targets = [];
    let bad = "";
    if (!Array.isArray(rows)) return { grid: grid, targets: targets, trim: 0, bad: "形のデータがありません" };
    const H = rows.length;
    for (let i = 0; i < H; i++) {
      const r = ROWS - H + i; if (r < 0 || r >= ROWS) continue;
      const row = rows[i]; if (typeof row !== "string" && !Array.isArray(row)) continue;
      for (let c = 0; c < row.length && c < COLS; c++) {
        const ch = row[c];
        if (ch === "X") grid[r][c] = "X";
        else if (ch !== "_") { targets.push([r, c, ch]); if (LABELS.indexOf(ch) < 0) bad = "ミノ以外の文字（" + ch + "）があります"; }
      }
    }
    // 土台が出現位置を塞ぐ形は、塞いでいる最上段の土台だけ空ける（app.js と同じ。最大4段）
    let trim = 0;
    while (trim < 4 && spawnBlocked(grid)) { for (let c = 0; c < COLS; c++) if (grid[trim][c] === "X") grid[trim][c] = null; trim++; }
    return { grid: grid, targets: targets, trim: trim, bad: bad };
  }

  // 図の上で「そろう行」（10列すべてが土台か目標）。完成までのどこかで消える行。
  function fullRows(model) {
    const cnt = [];
    for (let r = 0; r < ROWS; r++) { let n = 0; for (let c = 0; c < COLS; c++) if (model.grid[r][c]) n++; cnt.push(n); }
    for (let i = 0; i < model.targets.length; i++) cnt[model.targets[i][0]]++;
    return cnt.map(function (n) { return n >= COLS; });
  }
  // r0 を最上段とするミノの「上から 0〜3 段目」が図のどの行に当たるかの候補。
  // 図は消去前の座標で描かれているので、先に消える行（そろう行）をまたいだミノは図の上では離れて見える。
  // → 間に挟まる行がすべて「そろう行」なら飛ばしてよい。
  function rowMaps(r0, full) {
    const out = [];
    (function rec(m) {
      if (m.length === 4) { out.push(m.slice()); return; }
      let r = m[m.length - 1] + 1;
      for (;;) {
        m.push(r); rec(m); m.pop();
        if (r < ROWS && full[r]) r++; else break;
      }
    })([r0]);
    return out;
  }
  // ミノの各向きを「最初のセル（上→左の順）からの相対位置」に直した表
  const SHAPES = {};
  (function () {
    for (let i = 0; i < E.ORDER.length; i++) {
      const P = E.ORDER[i], list = [], seen = {};
      for (let rot = 0; rot < 4; rot++) {
        const loc = E.PIECES[P].states[rot].slice().sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
        const rel = loc.map(function (x) { return [x[0] - loc[0][0], x[1] - loc[0][1]]; });
        const sig = JSON.stringify(rel);
        if (seen[sig]) continue; seen[sig] = true;
        list.push(rel);
      }
      SHAPES[P] = list;
    }
  })();

  // ---- 色どおりにミノへ分ける（厳密被覆。最初の未割当セルを必ず覆う置き方を総当たり）----
  function segment(targets, full, maxSeg) {
    const label = {}, used = {}, maps = {};
    const cells = targets.slice().sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
    for (let i = 0; i < cells.length; i++) label[cells[i][0] + "," + cells[i][1]] = cells[i][2];
    const out = [], cur = [];
    let steps = 0;
    function rec(start) {
      if (out.length >= maxSeg || ++steps > 20000) return;
      let i = start;
      while (i < cells.length && used[cells[i][0] + "," + cells[i][1]]) i++;
      if (i >= cells.length) { out.push(cur.map(function (p) { return { piece: p.piece, cells: p.cells.slice() }; })); return; }
      const r0 = cells[i][0], c0 = cells[i][1], P = cells[i][2];
      const shapes = SHAPES[P], seen = {};
      const ms = maps[r0] || (maps[r0] = rowMaps(r0, full));
      for (let s = 0; s < shapes.length; s++) {
        const rel = shapes[s];
        for (let mi = 0; mi < ms.length; mi++) {
          const m = ms[mi], abs = [];
          let ok = true;
          for (let k = 0; k < 4; k++) {
            const r = m[rel[k][0]], c = c0 + rel[k][1], key = r + "," + c;
            if (label[key] !== P || used[key]) { ok = false; break; }
            abs.push([r, c]);
          }
          if (!ok) continue;
          const sig = E.cellKey(abs);
          if (seen[sig]) continue; seen[sig] = true;
          for (let k = 0; k < 4; k++) used[abs[k][0] + "," + abs[k][1]] = true;
          cur.push({ piece: P, cells: abs });
          rec(i + 1);
          cur.pop();
          for (let k = 0; k < 4; k++) used[abs[k][0] + "," + abs[k][1]] = false;
          if (out.length >= maxSeg) return;
        }
      }
    }
    rec(0);
    return out;
  }

  // ---- セル集合 → そのミノの状態 (rot, px, py) の候補（S/Z/I/O は複数ありうる）----
  function statesFor(piece, cells) {
    const want = E.cellKey(cells), out = [];
    let minR = 99, minC = 99;
    for (let i = 0; i < 4; i++) { minR = Math.min(minR, cells[i][0]); minC = Math.min(minC, cells[i][1]); }
    for (let rot = 0; rot < 4; rot++) {
      const loc = E.PIECES[piece].states[rot];
      let lr = 99, lc = 99;
      for (let i = 0; i < 4; i++) { lr = Math.min(lr, loc[i][0]); lc = Math.min(lc, loc[i][1]); }
      const px = minC - lc, py = minR - lr;
      if (E.cellKey(E.absCells(piece, rot, px, py)) === want) out.push({ rot: rot, px: px, py: py });
    }
    return out;
  }

  // ---- 到達判定: 出現位置から ←→↓・左右回転 だけで goals のどれかに行けるか ----
  const PX_OFF = 3, PY_OFF = 4, PX_N = 16, PY_N = ROWS + 8;
  function sidx(rot, px, py) { return (rot * PX_N + (px + PX_OFF)) * PY_N + (py + PY_OFF); }
  function inRange(px, py) { return px + PX_OFF >= 0 && px + PX_OFF < PX_N && py + PY_OFF >= 0 && py + PY_OFF < PY_N; }
  // 近道: 出現位置で向きを合わせ → 横へ → まっすぐ落とすだけで届くか（大半の置き方はこれで決まる）
  // 出現位置のまま、蹴りなしで g.rot の向きにできるか
  function turnAtSpawn(grid, piece, rot) {
    const s = E.spawnState(piece);
    if (rot === 0) return true;
    const mid = (rot === 2) ? 1 : rot;
    if (E.collide(grid, piece, mid, s.px, s.py)) return false;
    if (rot === 2 && E.collide(grid, piece, 2, s.px, s.py)) return false;
    return true;
  }
  function straight(grid, piece, g) {
    const s = E.spawnState(piece);
    if (g.py < s.py) return false;
    if (!turnAtSpawn(grid, piece, g.rot)) return false;
    const step = (g.px > s.px) ? 1 : -1;
    for (let x = s.px; x !== g.px; x += step) if (E.collide(grid, piece, g.rot, x + step, s.py)) return false;
    for (let y = s.py; y < g.py; y++) if (E.collide(grid, piece, g.rot, g.px, y + 1)) return false;
    return true;
  }
  // 出現位置で向きを決めたあと、←→↓ だけ（途中で回さない）で届くか＝屋根の下へ横から滑り込ませる置き方
  function slide(grid, piece, g) {
    const s = E.spawnState(piece);
    if (g.py < s.py || !turnAtSpawn(grid, piece, g.rot)) return false;
    const seen = new Uint8Array(PX_N * PY_N);
    const q = [s.px, s.py];
    seen[(s.px + PX_OFF) * PY_N + (s.py + PY_OFF)] = 1;
    let head = 0;
    while (head < q.length) {
      const px = q[head++], py = q[head++];
      if (px === g.px && py === g.py) return true;
      for (let k = 0; k < 3; k++) {
        const nx = px + (k === 0 ? -1 : k === 1 ? 1 : 0), ny = py + (k === 2 ? 1 : 0);
        if (!inRange(nx, ny)) continue;
        const idx = (nx + PX_OFF) * PY_N + (ny + PY_OFF);
        if (seen[idx] || E.collide(grid, piece, g.rot, nx, ny)) continue;
        seen[idx] = 1; q.push(nx, ny);
      }
    }
    return false;
  }
  function reach(grid, piece, goals) {
    const s = E.spawnState(piece);
    if (E.collide(grid, piece, s.rot, s.px, s.py)) return false;
    for (let i = 0; i < goals.length; i++) if (straight(grid, piece, goals[i])) return true;
    const goal = {};
    for (let i = 0; i < goals.length; i++) goal[sidx(goals[i].rot, goals[i].px, goals[i].py)] = true;
    const seen = new Uint8Array(4 * PX_N * PY_N);
    const q = [s.rot, s.px, s.py];
    seen[sidx(s.rot, s.px, s.py)] = 1;
    let head = 0;
    function push(rot, px, py) {
      if (!inRange(px, py)) return;
      const k = sidx(rot, px, py);
      if (seen[k]) return;
      seen[k] = 1; q.push(rot, px, py);
    }
    while (head < q.length) {
      const rot = q[head++], px = q[head++], py = q[head++];
      if (goal[sidx(rot, px, py)]) return true;
      if (!E.collide(grid, piece, rot, px - 1, py)) push(rot, px - 1, py);
      if (!E.collide(grid, piece, rot, px + 1, py)) push(rot, px + 1, py);
      if (!E.collide(grid, piece, rot, px, py + 1)) push(rot, px, py + 1);
      const st = { piece: piece, rot: rot, px: px, py: py };
      const a = E.rotate(grid, st, 1); if (a) push(a.rot, a.px, a.py);
      const b = E.rotate(grid, st, -1); if (b) push(b.rot, b.px, b.py);
    }
    return false;
  }
  // いまの盤面で、このセル集合にミノを置けるか（置けるなら固定する状態を返す）
  // tier: 0=上から落とすだけ / 1=横から滑り込ませるまで / 2（省略時）=下で回す・壁蹴りも使う
  function placeable(grid, piece, cells, counter, tier) {
    for (let i = 0; i < 4; i++) { const r = cells[i][0], c = cells[i][1]; if (r < 0 || r >= ROWS || c < 0 || c >= COLS || grid[r][c]) return null; }
    const cand = statesFor(piece, cells).filter(function (s) { return E.collide(grid, piece, s.rot, s.px, s.py + 1); }); // 下に落ちない
    if (!cand.length) return null;
    if (counter) counter.n++;
    if (tier === 0 || tier === 1) {
      const s = E.spawnState(piece);
      if (E.collide(grid, piece, s.rot, s.px, s.py)) return null;
      for (let i = 0; i < cand.length; i++) if (straight(grid, piece, cand[i])) return cand[i];
      if (tier === 1) for (let i = 0; i < cand.length; i++) if (slide(grid, piece, cand[i])) return cand[i];
      return null;
    }
    return reach(grid, piece, cand) ? cand[0] : null;
  }

  // ---- 置く順を探す（深さ優先・失敗した「置いた集合」は覚えておく）----
  // 図の上で、Tミノの真上（同じ列の上方）に別のミノか土台がある＝屋根つき（Tスピンで入れる枠）。
  // 屋根つきの T は「置けるものを全部置いたあと」に回す（列をそろえてから T を入れる＝形の意図どおり）。
  // それで行き止まりになる形（T の上に別のミノが乗るだけ、など）は探索が自動で T を先に置く順へ戻る。
  function lateT(pieces, grid0) {
    const owner = {};
    for (let i = 0; i < pieces.length; i++) for (let k = 0; k < 4; k++) owner[pieces[i].cells[k][0] + "," + pieces[i].cells[k][1]] = i;
    return pieces.map(function (p, i) {
      if (p.piece !== "T") return false;
      for (let k = 0; k < 4; k++) {
        const c = p.cells[k][1];
        for (let r = p.cells[k][0] - 1; r >= 0; r--) {
          const o = owner[r + "," + c];
          if ((o != null && o !== i) || grid0[r][c]) return true;
        }
      }
      return false;
    });
  }
  function shuffle(a, rand) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // tier: 屋根つきの T 以外のミノに認める置き方（placeable の tier。省略時は 2）
  function searchOrder(grid0, pieces, rand, counter, limit, tier) {
    const n = pieces.length, late = lateT(pieces, grid0);
    if (tier !== 0 && tier !== 1) tier = 2;
    const failed = {}, placed = [], order = [];
    for (let i = 0; i < n; i++) placed.push(false);
    let cleared = false, over = false;
    const low = pieces.map(function (p) { let r = -1, c = 99; for (let k = 0; k < 4; k++) { r = Math.max(r, p.cells[k][0]); c = Math.min(c, p.cells[k][1]); } return [r, c]; });
    function lowFirst(a, b) { return (low[b][0] - low[a][0]) || (low[a][1] - low[b][1]) || (a - b); }
    function rec(grid, cells, depth) {
      if (depth === n) return true;
      const key = placed.map(function (b) { return b ? "1" : "0"; }).join("");
      if (failed[key]) return false;
      const first = [], later = [];
      for (let i = 0; i < n; i++) {
        if (placed[i]) continue;
        (late[i] ? later : first).push(i);
      }
      if (rand) { shuffle(first, rand); shuffle(later, rand); }
      else { first.sort(lowFirst); later.sort(lowFirst); } // 決まった順のときは下の段・左から（行き止まりが少ない）
      const cands = first.concat(later);
      for (let ci = 0; ci < cands.length; ci++) {
        if (counter.n > limit) { over = true; return false; }
        const i = cands[ci];
        const st = placeable(grid, pieces[i].piece, cells[i], counter, late[i] ? 2 : tier);
        if (!st) continue;
        const g = E.cloneGrid(grid);
        E.lock(g, pieces[i].piece, st.rot, st.px, st.py);
        const cl = E.clearLines(g);
        let nc = cells;
        if (cl.cleared > 0) {
          // 残りのミノは、自分より下で消えた行数だけ下へずれる（消えた行に未設置の目標は無い＝行が埋まっていないため）
          nc = cells.map(function (cs, j) {
            if (placed[j] || j === i || !cs) return cs;
            return cs.map(function (rc) { let s = 0; for (let t = 0; t < cl.rows.length; t++) if (cl.rows[t] > rc[0]) s++; return [rc[0] + s, rc[1]]; });
          });
        }
        placed[i] = true; order.push(i);
        const was = cleared; if (cl.cleared > 0) cleared = true;
        if (rec(cl.grid, nc, depth + 1)) return true;
        cleared = was;
        placed[i] = false; order.pop();
        if (over) return false;
      }
      failed[key] = true;
      return false;
    }
    const ok = rec(grid0, pieces.map(function (p) { return p.cells; }), 0);
    return { ok: ok, order: ok ? order.slice() : null, clears: cleared, over: over };
  }

  const WHY = {
    ok: "",
    empty: "置く目標がありません",
    label: "色からミノを決められない図です（消去後の残りなど）",
    order: "この図のとおりに置ける順がありません",
    limit: "形が大きく、解析を打ち切りました",
    spawn: "出現位置が土台で塞がっています",
  };
  function fail(status, extra, model) {
    return { ok: false, status: status, why: extra || WHY[status], pieces: [], order: [], types: [], trim: model ? model.trim : 0, clears: false, nodes: 0 };
  }
  // rows: form.grid。opts.rand: 乱数（指定すると毎回ちがう有効順。省略時は決まった順）／opts.limit: 探索の上限／
  // opts.quick: 置ける順があるかだけを調べる（やさしい順は探さない）
  function analyze(rows, opts) {
    const model = build(rows);
    if (!model.targets.length) return fail("empty", "", model);
    if (model.bad) return fail("label", model.bad, model);
    const cnt = {};
    for (let i = 0; i < model.targets.length; i++) cnt[model.targets[i][2]] = (cnt[model.targets[i][2]] || 0) + 1;
    for (const k in cnt) if (cnt[k] % 4 !== 0) return fail("label", "", model);
    if (spawnBlocked(model.grid)) return fail("spawn", "", model);
    const segs = segment(model.targets, fullRows(model), MAX_SEG);
    if (!segs.length) return fail("label", "", model);
    const rand = opts && opts.rand, limit = (opts && opts.limit) || NODE_LIMIT, quick = !!(opts && opts.quick);
    let nodes = 0;
    // 段階 tier の置き方だけで組める順を、ミノ分けの候補を順に試して探す
    function pass(tier) {
      const counter = { n: 0 };
      let hit = null, over = false;
      for (let s = 0; s < segs.length; s++) {
        const res = searchOrder(model.grid, segs[s], rand, counter, limit, tier);
        if (res.ok) { hit = { seg: segs[s], res: res }; break; }
        if (res.over) { over = true; break; }
      }
      nodes += counter.n;
      return { hit: hit, over: over };
    }
    // まず「置ける順があるか」を、回転入れも含めて調べる（無ければここで終わり）
    const any = pass(2);
    if (!any.hit) { const f = fail(any.over ? "limit" : "order", "", model); f.nodes = nodes; return f; }
    // 次に、やさしい順（ease 0 → 1）を探す。見つかればそちらを採る。
    // opts.quick（一覧の ⚠ 用の下調べ）では探さない。その結果は easeSure=false なので、形を開くときに解析し直すこと。
    let found = any.hit, ease = 2, sure = !quick;
    for (let tier = 0; tier <= 1 && !quick; tier++) {
      const p = pass(tier);
      if (p.hit) { found = p.hit; ease = tier; break; }
      if (p.over) sure = false;
    }
    return { ok: true, status: "ok", why: "", pieces: found.seg, order: found.res.order,
      types: found.res.order.map(function (i) { return found.seg[i].piece; }),
      trim: model.trim, clears: found.res.clears, nodes: nodes, ease: ease, easeSure: sure };
  }
  function easeOf(res) { return (res && (res.ease === 0 || res.ease === 1)) ? res.ease : 2; }
  // 解析済みの形について、別の（ランダムな）有効順を作る。置きやすさは解析結果と同じ段階（ease）の中から選ぶ。
  // 失敗したら元の順を返す。
  function reorder(rows, base, rand) {
    if (!base || !base.ok) return base ? base.order.slice() : [];
    const model = build(rows);
    const res = searchOrder(model.grid, base.pieces, rand || Math.random, { n: 0 }, REORDER_LIMIT, easeOf(base));
    return res.ok ? res.order : base.order.slice();
  }
  // 検算: 解析結果の順に実エンジンで固定していき、最後に目標がすべて埋まるか（app.js の完成判定と同じ数え方）。
  // 各手が、解析結果の置きやすさ（ease）の範囲で置けることも確かめる。order を渡すと、その順（reorder の結果など）で確かめる。
  function verify(rows, res, order) {
    if (!res || !res.ok) return { ok: false, why: "未解析" };
    const ord = Array.isArray(order) ? order : res.order;
    if (ord.length !== res.pieces.length) return { ok: false, why: "順の長さが違います" };
    const model = build(rows);
    const late = lateT(res.pieces, model.grid), tier = easeOf(res);
    let grid = model.grid;
    let cells = res.pieces.map(function (p) { return p.cells; });
    let remaining = model.targets.length, done = false;
    for (let t = 0; t < ord.length; t++) {
      const i = ord[t], p = res.pieces[i];
      if (!p) return { ok: false, why: "手順 " + (t + 1) + " の番号が不正です" };
      const st = placeable(grid, p.piece, cells[i], null, late[i] ? 2 : tier);
      if (!st) return { ok: false, why: "手順 " + (t + 1) + "（" + p.piece + "）が置けません" };
      E.lock(grid, p.piece, st.rot, st.px, st.py);
      remaining -= 4;
      if (t === ord.length - 1) done = (remaining === 0);
      const cl = E.clearLines(grid); grid = cl.grid;
      if (cl.cleared > 0) {
        cells = cells.map(function (cs, j) {
          if (j === i) return cs;
          return cs.map(function (rc) { let s = 0; for (let k = 0; k < cl.rows.length; k++) if (cl.rows[k] > rc[0]) s++; return [rc[0] + s, rc[1]]; });
        });
      }
    }
    return { ok: done, why: done ? "" : "目標が残っています" };
  }

  // 自己テスト（小さな図で、分け方・順・Tスピン枠の優先・ライン消去またぎを確認）
  function selfTest() {
    const fails = [];
    function check(name, cond, info) { if (!cond) fails.push(name + (info ? ": " + JSON.stringify(info) : "")); }
    // 1) 平置き2個
    const flat = ["OO________", "OOIIII____"];
    let r = analyze(flat);
    check("flat", r.ok && r.pieces.length === 2 && verify(flat, r).ok, r.status);
    // 2) 宙に浮く図は不可
    r = analyze(["IIII______", "__________", "XXXX______"]);
    check("floating", !r.ok && r.status === "order", r.status);
    // 3) セル数が4の倍数でない
    r = analyze(["LLL_______"]);
    check("label", !r.ok && r.status === "label", r.status);
    // 4) Tスピン・ダブルの枠: 屋根（L）を先、T を後にする順が出る
    const tsd = ["___LL_____", "XTTTLXXXXX", "XXTXLXXXXX"];
    r = analyze(tsd);
    check("tsd", r.ok && r.types.join("") === "LT" && verify(tsd, r).ok, r);
    // 5) ライン消去をまたぐ: 下段が先に消えてから上のミノを置く
    const clr = ["OO________", "OO________", "IIIIXXXXXX"];
    r = analyze(clr);
    check("clear", r.ok && r.clears === true && verify(clr, r).ok, r);
    // 6) 同じ色が隣り合う（分け方が複数）
    const two = ["OOOO______", "OOOO______"];
    r = analyze(two);
    check("two_o", r.ok && r.pieces.length === 2, r.status);
    // 7) 先に消える行をまたいで描かれたミノ（J が 2 段目をはさんで離れている）
    const split = ["JJ________", "J_________", "IIIIXXXXXX", "JXXXXXXXXX"];
    r = analyze(split);
    check("split", r.ok && r.types.join("") === "IJ" && r.clears === true && verify(split, r).ok, r);
    // 8) そろわない行はまたげない
    r = analyze(["JJ________", "J_________", "XXXX_XXXXX", "JXXXXXXXXX"]);
    check("nosplit", !r.ok, r.status);
    // 9) やさしい順を優先: J を先に置くと O は横から滑り込ませるしかないが、O → J なら落とすだけで組める
    const easy = ["_JJ_______", "_JOO______", "_JOO______"];
    r = analyze(easy);
    check("ease0", r.ok && r.ease === 0 && r.easeSure === true && r.types.join("") === "OJ" && verify(easy, r).ok, r);
    for (let k = 0; k < 6 && r.ok; k++) { // ランダム順も同じ段階（落とすだけ）の中から出る
      let sd = k * 7 + 1;
      const ro = reorder(easy, r, function () { sd = (sd * 9301 + 49297) % 233280; return sd / 233280; });
      check("ease0_reorder" + k, ro.map(function (i) { return r.pieces[i].piece; }).join("") === "OJ" && verify(easy, r, ro).ok, ro);
    }
    // 10) 屋根が土台のとき: 落とすだけでは入らず、横から滑り込ませる（ease 1）
    const tuck = ["_XX_______", "_XOO______", "_XOO______"];
    r = analyze(tuck);
    check("ease1", r.ok && r.ease === 1 && verify(tuck, r).ok, r);
    // 11) T 以外のミノを下で回して入れるしかない形（ease 2）: 縦の I を、屋根の下で横向きに回して入れる
    const spin = ["XXXX_XXXXX", "IIII_XXXXX"];
    r = analyze(spin);
    check("ease2", r.ok && r.ease === 2 && verify(spin, r).ok, r);
    // 12) 屋根つきの T（Tスピンの枠）は、やさしい順（ease 0）のままでも回転入れを認める
    r = analyze(tsd);
    check("tsd_ease", r.ok && r.ease === 0, r);
    // 13) 下調べ（quick）は「組めるかどうか」だけを返す（やさしい順は未確認＝easeSure false）。組めない理由は本解析と同じ
    r = analyze(easy, { quick: true });
    check("quick_ok", r.ok && r.easeSure === false && verify(easy, r).ok, r);
    r = analyze(["SS________"], { quick: true });
    check("quick_label", !r.ok && r.status === "label", r);
    return { ok: fails.length === 0, fails: fails };
  }

  return { analyze: analyze, reorder: reorder, verify: verify, build: build, segment: segment, reach: reach, statesFor: statesFor,
    placeable: placeable, straight: straight, slide: slide, selfTest: selfTest, WHY: WHY };
})();
