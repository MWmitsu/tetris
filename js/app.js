/* テトリス練習ツール 本体
   - モード: フリー / テンプレ練習 / 掘り(Dig)
   - 機能: SRS操作・ホールド・ゴースト・ハード/ソフトドロップ・ライン消去
           ヒント(目標位置表示)・一手戻す(Undo)・反復(リセット/オートリピート)
   依存: engine.js (TT), templates.js (TT_TEMPLATES) */
(function () {
  "use strict";

  const E = window.TT;
  const TPL = window.TT_TEMPLATES;
  const CAT = window.TT_CATALOG;
  const COLS = E.COLS, ROWS = E.ROWS;
  const CELL = 30;       // メイン盤のセルピクセル
  const MINI = 18;       // ホールド/ネクストのセルピクセル

  // ---- DOM ----
  const boardCv = document.getElementById("board");
  const holdCv = document.getElementById("hold");
  const nextCv = document.getElementById("next");
  const bctx = boardCv.getContext("2d");
  const hctx = holdCv.getContext("2d");
  const nctx = nextCv.getContext("2d");
  boardCv.width = COLS * CELL; boardCv.height = ROWS * CELL;

  const $ = function (id) { return document.getElementById(id); };
  const statLines = $("stat-lines"), statPieces = $("stat-pieces"), statPc = $("stat-pc");
  const statTspin = $("stat-tspin"), statCycle = $("stat-cycle");
  const hintBox = $("hint-text"), modeLabel = $("mode-label"), taTime = $("ta-time");
  function setTa(t) { if (taTime) taTime.textContent = (t == null ? "" : t); }

  // ---- 設定 ----
  const settings = {
    ghost: true,
    showHint: true,
    gravity: false,    // 練習向けに既定OFF（自由に置く）
    gravityMs: 800,
    autoRepeat: true,  // テンプレ完了時に自動で最初から
    das: 130,          // ms（実機A/B比較でこの効きが好評。v43までの従来値に固定）
    arr: 25,           // ms（同上）
    sound: true,       // 効果音(SE)
    aiHint: true,      // AIヒント（LST積み/PC連パフェ専用。トグル廃止で常時有効）
    hcGuide: true,     // テンプレ練習: 背景の目標ガイド表示（暗記確認でOFFにできる）
  };

  // ===== 効果音(SE)：Web Audioで合成（音源ファイル不要） =====
  const SND = { ctx: null, master: null };
  function sndInit() {
    if (SND.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      SND.ctx = new AC();
      SND.master = SND.ctx.createGain();
      SND.master.gain.value = 0.16;
      SND.master.connect(SND.ctx.destination);
    } catch (e) {}
  }
  function tone(freq, dur, type, gain, slideTo, delay) {
    if (!SND.ctx) return;
    const t0 = SND.ctx.currentTime + (delay || 0);
    const o = SND.ctx.createOscillator(), g = SND.ctx.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.4, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(SND.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function sfx(kind) {
    if (!settings.sound || !SND.ctx) return;
    if (SND.ctx.state === "suspended") { try { SND.ctx.resume(); } catch (e) {} }
    switch (kind) {
      case "move": tone(420, 0.03, "square", 0.22); break;
      case "rotate": tone(680, 0.045, "square", 0.28); break;
      case "drop": tone(300, 0.09, "sawtooth", 0.5, 90); break;
      case "hold": tone(540, 0.05, "triangle", 0.32); break;
      case "clear": tone(520, 0.12, "square", 0.42, 880); break;
      case "tetris": tone(440, 0.18, "square", 0.5, 990); tone(660, 0.18, "square", 0.32, 0, 0.02); break;
      case "tspin": tone(720, 0.16, "triangle", 0.5, 1200); break;
      case "pc": [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.14, "triangle", 0.42, 0, i * 0.09); }); break;
      case "perfect": tone(880, 0.1, "triangle", 0.45); tone(1320, 0.12, "triangle", 0.38, 0, 0.08); break;
      case "wrong": tone(170, 0.16, "sawtooth", 0.38, 110); break;
      case "over": [400, 320, 250, 180].forEach(function (f, i) { tone(f, 0.14, "sawtooth", 0.38, 0, i * 0.08); }); break;
    }
  }
  function clearSfx(spin, cleared, empty) {
    if (empty && cleared > 0) { sfx("pc"); return; }
    if (spin && spin !== "none") { sfx("tspin"); return; }
    if (cleared >= 4) sfx("tetris"); else if (cleared > 0) sfx("clear");
  }

  // ---- ゲーム状態 ----
  const G = {
    mode: "free",          // free | template | sprint | ultra | honeycup | finesse（finesse は G.finesseTimed で20秒モード）
    grid: E.emptyGrid(),
    active: null,          // {piece,rot,px,py}
    hold: null,
    canHold: true,
    bag: [],
    queue: [],             // 表示用ネクスト（letterの配列）
    history: [],           // Undo用スナップショット
    // 集計
    lines: 0, pieces: 0, pcs: 0, tspins: 0, cycles: 0,
    over: false,
    // 直前操作の追跡（T-spin判定用）
    lastRotation: false, lastKick: 0,
    lastClearLabel: "",
    // テンプレ
    template: null,
    buildSlot: null,       // 盤面エディタで保存先となるテンプレid
    stepIndex: 0,
    targetCells: null,     // 現在ステップの目標セル [[r,c]...]
    targetPlacement: null, // {rot, px, py}
    mistake: false,
    // gravity
    lastGravity: 0,
    // 暗記モード（収録セットアップ用）
    hintLevel: 1,          // 0=お手本 1=カラー目標 2=シルエット 3=チラ見3秒 4=暗記テスト(無表示)
    hintShownAt: 0,        // チラ見(L3)用：表示開始時刻(performance.now)
    attemptMistake: false, // 今回の試行で目標外へはみ出したか（習熟昇格の可否判定）
    drill: false,          // 弱点ドリル周回中か
    chain: null,           // はちみつ砲 通し練習(1→2→3) の状態 {on,stage,route}
    aiHint: null,          // AIヒント(Dellacherie最善手)キャッシュ {col,rot,score,cells}。スポーン/undo時のみ計算し描画で使い回す
    aiEval: "-",           // 直前の設置のAI評価表示（✅最善手/🟡次善手/❌ミス/-）
    pcRoute: null,         // ★PC練習(pc_free): 計画済み全手順 [{piece,col,rot}...]
    pcRouteStep: 0,        // ★PC練習: 現在の手順番号
    pcMsg: null,           // ★PC練習: 一時メッセージ（「🎉 PC！」）
    lstForms: null,        // ★LST積み(シーケンシャル): 形配列
    lstFormIdx: 0,         // ★LST積み: 現在の形インデックス
    lstCycleCount: 0,      // ★LST積み: 完成した形の累計
    demoState: null,       // ★AIデモ: {mode,playing,stepQueue,currentStep,totalSteps,timer,formIdx,pcCount,advancing}
  };

  // ===== テンプレ・レジストリ & 保存（localStorage） =====
  const LS_KEY = "tt_user_templates_v1";
  let userStore = loadUserStore();

  // ===== 暗記モードの習熟度（収録セットアップ形ごと） =====
  const MASTERY_KEY = "tt_setup_mastery_v1";
  const HINT_MAX = 4; // 0..4
  const HINT_NAMES = ["お手本", "カラー目標", "シルエット", "チラ見3秒", "暗記テスト"];
  let masteryStore = loadMastery();
  function loadMastery() { try { return JSON.parse(localStorage.getItem(MASTERY_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function saveMastery() { try { localStorage.setItem(MASTERY_KEY, JSON.stringify(masteryStore)); } catch (e) {} }
  function masteryOf(id) {
    const m = masteryStore[id];
    return (m && typeof m === "object") ? m : { lvl: 0, streak: 0, clears: 0, mastered: false };
  }

  // 初期データ（主要セットアップ）をカタログにマージ：field(検証済み完成形)と推奨テト譜
  (function mergeCatalogData() {
    const D = window.TT_CATALOG_DATA;
    if (!D || !CAT) return;
    Object.keys(D).forEach(function (id) {
      const c = CAT.byId(id); if (!c) return;
      const d = D[id];
      if (d.field) c.field = d.field;       // 検証採用した完成形(スケルトン)
      if (d.fumen) c.recFumen = d.fumen;     // 推奨テト譜コード
      if (d.src) c.src = d.src;              // 出典名
    });
  })();
  function recFumenOf(id) {
    const D = window.TT_CATALOG_DATA;
    return (D && D[id] && D[id].fumen) ? D[id].fumen : null;
  }
  function loadUserStore() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function saveUserStore() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(userStore)); }
    catch (e) { flashHint("保存に失敗しました（localStorage不可の環境かも）。", true); }
  }
  // インポート検証: 行配列か / テンプレ1件の形が妥当か
  function isGrid(a) {
    return Array.isArray(a) && a.length > 0 && a.every(function (row) { return Array.isArray(row); });
  }
  function validUserEntry(v) {
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    if (v.fsteps !== undefined) {
      if (!Array.isArray(v.fsteps) || v.fsteps.length === 0) return false;
      const okSteps = v.fsteps.every(function (s) {
        return s && typeof s.piece === "string" && Array.isArray(s.cells) && isGrid(s.ctx);
      });
      if (!okSteps) return false;
      return isGrid(v.finalField);
    }
    if (v.field !== undefined) return isGrid(v.field);
    return false; // field も fsteps も無いエントリは受け付けない
  }
  // ===== 収録セットアップ（はちみつ砲ほか：fumen各ページ→完成形field群に展開） =====
  // 灰(#7a8290 / #9aa7b5 の2トーン)=前巡からの確定スタック。初期盤面としてプリフィルし、
  // 色付き(新規)ミノだけを置いてその形に到達する練習にする。色連結でミノ分解できる形には
  // 設置順ガイド(t.guide)を付与し「操作で覚える」誘導に使う。
  const SETUP_GRAYS = { "#7a8290": 1, "#9aa7b5": 1 }; // 2種の灰トーンとも確定スタック扱い
  const SETUP_GRAY = "#7a8290";                       // プリフィルで塗る代表色
  const FUMEN_TYPE_LETTER = { 1: "I", 2: "L", 3: "O", 4: "Z", 5: "T", 6: "J", 7: "S" };
  const COLOR_TO_PIECE = {}; ["I", "O", "T", "S", "Z", "J", "L"].forEach(function (L) { COLOR_TO_PIECE[E.PIECES[L].color] = L; });
  function setupPageBoard(page) {
    const b = window.TT_FUMEN.ffToBoard(page.field);
    // ロック操作付きページなら、その置きミノも完成形に含める（図解系は field のみで完結）
    if (page.lock && page.op && FUMEN_TYPE_LETTER[page.op.type]) {
      const col = (E.PIECES[FUMEN_TYPE_LETTER[page.op.type]] || {}).color || SETUP_GRAY;
      window.TT_FUMEN.opCells(page.op).forEach(function (rc) { if (b[rc[0]]) b[rc[0]][rc[1]] = col; });
    }
    return b;
  }
  // --- ミノ分解（同色4連結→テトロミノ）：設置順ガイド生成用 ---
  function tetroCandidates(L, set, must) {
    const res = [], states = E.PIECES[L].states;
    for (let s = 0; s < states.length; s++) {
      const st = states[s];
      for (let a = 0; a < st.length; a++) {
        const dr = must[0] - st[a][0], dc = must[1] - st[a][1];
        const abs = st.map(function (c) { return [c[0] + dr, c[1] + dc]; });
        if (abs.every(function (c) { return set.has(c[0] + "," + c[1]); })) res.push(abs);
      }
    }
    return res;
  }
  function splitTetros(comp, L) {
    if (comp.length % 4 !== 0) return null;
    const set = new Set(comp.map(function (c) { return c[0] + "," + c[1]; }));
    function rec() {
      if (set.size === 0) return [];
      const arr = []; set.forEach(function (s) { arr.push(s.split(",").map(Number)); });
      arr.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      const cands = tetroCandidates(L, set, arr[0]);
      for (let i = 0; i < cands.length; i++) {
        const g = cands[i]; g.forEach(function (c) { set.delete(c[0] + "," + c[1]); });
        const sub = rec(); if (sub) return [g].concat(sub);
        g.forEach(function (c) { set.add(c[0] + "," + c[1]); });
      }
      return null;
    }
    return rec();
  }
  function segmentPieces(board) {
    const vis = []; for (let i = 0; i < ROWS; i++) vis.push(new Array(COLS).fill(false));
    const pieces = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const col = board[r][c];
      if (col && !SETUP_GRAYS[col] && !vis[r][c]) {
        const L = COLOR_TO_PIECE[col]; if (!L) return null;
        const stk = [[r, c]], comp = [];
        while (stk.length) {
          const t = stk.pop(), y = t[0], x = t[1];
          if (y < 0 || y >= ROWS || x < 0 || x >= COLS || vis[y][x] || board[y][x] !== col) continue;
          vis[y][x] = true; comp.push([y, x]); stk.push([y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]);
        }
        const gs = splitTetros(comp, L); if (!gs) return null;
        gs.forEach(function (g) { pieces.push({ piece: L, cells: g }); });
      }
    }
    return pieces;
  }
  // 接地ドロップで置けるか（真上が空＝上から落とせ、下に支えがある＝そこで止まる）
  function dropPlaceable(occ, cells) {
    for (let i = 0; i < cells.length; i++) if (occ[cells[i][0]][cells[i][1]]) return false;
    const top = {};
    cells.forEach(function (k) { if (top[k[1]] === undefined || k[0] < top[k[1]]) top[k[1]] = k[0]; });
    for (const c in top) for (let r = 0; r < top[c]; r++) if (occ[r][+c]) return false;
    return restsPlaceable(occ, cells);
  }
  function restsPlaceable(occ, cells) {
    for (let i = 0; i < cells.length; i++) if (occ[cells[i][0]][cells[i][1]]) return false;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i][0], cc = cells[i][1], nr = r + 1;
      if (nr >= ROWS) return true;
      if (occ[nr][cc] && !cells.some(function (k) { return k[0] === nr && k[1] === cc; })) return true;
    }
    return false;
  }
  // 接地ドロップ優先・スピン(ねじ込み)手はlastの設置順を算出。完成形を占有再現できなければnull。
  function buildGuide(pieces, prefill, targetBoard) {
    const base = []; for (let r = 0; r < ROWS; r++) base.push(new Array(COLS).fill(false));
    if (prefill) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (prefill[r][c]) base[r][c] = true;
    const N = pieces.length;
    // スピン手(ねじ込み)を最小化する順序を探索（土台はドロップ・スピンは必要最小限＝実技術に近い自然な手順）。
    // ドロップ可があればドロップのみ試し、無ければスピンを使う。spins最小の完成順を採用。
    let best = null, nodes = 0;
    function dfs(occ, used, ord, spins) {
      if (best && spins >= best.spins) return;       // これ以上は best を超えられない（枝刈り）
      if (nodes++ > 200000) return;
      if (ord.length === N) { best = { ord: ord.slice(), spins: spins }; return; }
      const drops = [], spinsArr = [];
      for (let i = 0; i < N; i++) {
        if (used[i]) continue;
        if (dropPlaceable(occ, pieces[i].cells)) drops.push(i);
        else if (restsPlaceable(occ, pieces[i].cells)) spinsArr.push(i);
      }
      const list = drops.length ? drops.map(function (i) { return [i, "drop"]; })
                                : spinsArr.map(function (i) { return [i, "spin"]; });
      for (let k = 0; k < list.length; k++) {
        const i = list[k][0], kind = list[k][1], p = pieces[i];
        p.cells.forEach(function (c) { occ[c[0]][c[1]] = true; }); used[i] = true;
        ord.push({ piece: p.piece, cells: p.cells, kind: kind });
        dfs(occ, used, ord, spins + (kind === "spin" ? 1 : 0));
        ord.pop(); used[i] = false; p.cells.forEach(function (c) { occ[c[0]][c[1]] = false; });
      }
    }
    dfs(base.map(function (r) { return r.slice(); }), new Array(N).fill(false), [], 0);
    if (!best) return null;
    // 再構成一致（占有）を確認
    const occ = base.map(function (r) { return r.slice(); });
    best.ord.forEach(function (s) { s.cells.forEach(function (c) { occ[c[0]][c[1]] = true; }); });
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if ((targetBoard[r][c] ? 1 : 0) !== (occ[r][c] ? 1 : 0)) return null;
    }
    return best.ord;
  }
  // 色分解できない形向け：色付き占有を任意ミノで到達可能タイリングし設置順を得る。
  // distinctOnly=true で各ミノ種を1個までに制限（実バッグ相当の手順を優先）。
  function tilingGuide(board, prefill, distinctOnly) {
    const occ = []; for (let r = 0; r < ROWS; r++) occ.push(new Array(COLS).fill(false));
    if (prefill) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (prefill[r][c]) occ[r][c] = true;
    const tset = new Set();
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (board[r][c] && !SETUP_GRAYS[board[r][c]]) tset.add(r + "," + c);
    const LK = ["I", "O", "T", "S", "Z", "J", "L"];
    function dropReach(cells) {
      const top = {}; cells.forEach(function (k) { if (top[k[1]] === undefined || k[0] < top[k[1]]) top[k[1]] = k[0]; });
      for (const c in top) for (let r = 0; r < top[c]; r++) if (occ[r][+c]) return false;
      return restsPlaceable(occ, cells);
    }
    const order = []; let steps = 0; const used = {};
    function solve(rem) {
      if (rem.size === 0) return true;
      if (steps++ > 60000) return false;
      const arr = []; rem.forEach(function (s) { arr.push(s.split(",").map(Number)); });
      arr.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; });
      const must = arr[0];
      for (let li = 0; li < 7; li++) {
        const L = LK[li];
        if (distinctOnly && used[L]) continue;
        const sts = E.PIECES[L].states;
        for (let s = 0; s < sts.length; s++) {
          const st = sts[s];
          for (let a = 0; a < st.length; a++) {
            const dr = must[0] - st[a][0], dc = must[1] - st[a][1];
            const abs = st.map(function (c) { return [c[0] + dr, c[1] + dc]; });
            if (!abs.every(function (c) { return rem.has(c[0] + "," + c[1]); })) continue;
            const dk = dropReach(abs); if (!dk && !restsPlaceable(occ, abs)) continue;
            abs.forEach(function (c) { rem.delete(c[0] + "," + c[1]); occ[c[0]][c[1]] = true; });
            used[L] = (used[L] || 0) + 1;
            order.push({ piece: L, cells: abs.map(function (c) { return [c[0], c[1]]; }), kind: dk ? "drop" : "spin" });
            if (solve(rem)) return true;
            order.pop(); used[L]--;
            abs.forEach(function (c) { rem.add(c[0] + "," + c[1]); occ[c[0]][c[1]] = false; });
          }
        }
      }
      return false;
    }
    return solve(new Set(tset)) ? order.slice() : null;
  }
  function expandSetups() {
    const out = [];
    if (!window.TT_FUMEN || !window.TT_SETUPS) return out;
    window.TT_SETUPS.forEach(function (su) {
      let n = 0;
      (su.sections || []).forEach(function (sec) {
        let pages;
        try { pages = window.TT_FUMEN.decodePages(sec.fumen); } catch (e) { return; }
        for (let i = 0; i < pages.length; i++) {
          const board = setupPageBoard(pages[i]);
          let colored = 0, gray = 0, lowest = -1, floatCols = 0;
          const prefill = E.emptyGrid();
          for (let c = 0; c < COLS; c++) {
            let lo = -1;
            for (let r = ROWS - 1; r >= 0; r--) { if (board[r][c]) { lo = r; break; } }
            if (lo >= 0 && lo < ROWS - 1) floatCols++; // この列の最下セルが床に接していない＝浮き列
          }
          for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            const v = board[r][c];
            if (!v) continue;
            if (r > lowest) lowest = r;
            if (SETUP_GRAYS[v]) { gray++; prefill[r][c] = SETUP_GRAY; }
            else colored++;
          }
          if (colored === 0) continue;                          // 全て灰＝置くミノが無い参照図
          if (colored % 4 !== 0) continue;                      // 消去後の断片＝占有一致では完成不能
          if (!(lowest === ROWS - 1 && floatCols <= 1)) continue; // 床から浮いた差分フレーム図
          const label = (sec.labels && sec.labels[i]) || (su.name + " " + (n + 1));
          const pf = gray ? prefill : null;
          // 設置順ガイドを必ず用意：色分解(1個ずつ・清書色)優先→不可なら1個ずつタイリング→任意タイリング。
          // これを開始時に供給することで「来たミノで組めない」を解消し、必ず組める＋手順を学べる。
          let guide = null;
          const seg = segmentPieces(board);
          if (seg) guide = buildGuide(seg, pf, board);
          if (!guide) guide = tilingGuide(board, pf, true) || tilingGuide(board, pf, false);
          if (!guide) continue; // 到達可能な設置順が全く無い形は練習対象外（理論上ここには来ない想定）
          out.push({
            id: "su_" + su.key + "_" + n,
            name: label, group: su.name, type: "field",
            field: board, prefill: pf, setup: true, guide: guide,
            segPieces: seg || null, // 通し練習で毎回ランダムな有効順を生成するため分解ミノを保持
            desc: su.desc || "", src: su.src || "",
          });
          n++;
        }
      });
    });
    return out;
  }
  const SETUP_TEMPLATES = expandSetups();
  const SETUP_GROUPS = (window.TT_SETUPS || []).map(function (su) { return su.name; });
  function setupById(id) {
    for (let i = 0; i < SETUP_TEMPLATES.length; i++) if (SETUP_TEMPLATES[i].id === id) return SETUP_TEMPLATES[i];
    return null;
  }
  // 現在のテンプレに前巡スタック(prefill)があれば初期盤面へ配置（resetCommonの後に呼ぶ）
  function applyTemplatePrefill() {
    const t = G.template;
    if (!t || !t.prefill) return;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (t.prefill[r] && t.prefill[r][c]) G.grid[r][c] = t.prefill[r][c];
    }
  }
  // 収録セットアップ：その形を必ず組める「設置順ガイドのミノ列」をネクストに供給する。
  // （ランダムバッグだと組めるミノが来ず詰むため。spawnFromQueueの前に呼ぶ）
  function feedGuideBag() {
    const t = G.template;
    if (t && t.setup && t.guide && t.guide.length) { G.bag = t.guide.map(function (g) { return g.piece; }); G.queue = []; }
  }

  // ===== 暗記モード（ヒント漸減＋設置順ガイド＋習熟＋弱点ドリル） =====
  function clampHint(n) { return Math.max(0, Math.min(HINT_MAX, n | 0)); }
  function isSetup() { return G.mode === "template" && G.template && G.template.setup; }
  // 現在アクティブな「組み手順(P)」と判定情報（通し練習 or P判定付き単体練習で共通）
  function curTiling() {
    if (G.chain && G.chain.on && G.chain.tiling && G.chain.tiling.length) return G.chain.tiling;
    if (G.setupTiling && G.setupTiling.length) return G.setupTiling;
    return null;
  }
  function curPInfo() {
    if (G.chain && G.chain.on && G.chain.pInfo) return G.chain.pInfo;
    return G.setupPInfo || null;
  }
  // 設置順ガイドの「次に置くミノ」（まだ埋まっていない最初のガイド手）
  function guideNext() {
    const t = G.template; if (!t || !t.guide) return null;
    const tiling = curTiling();
    // 適応型(通し練習 or P判定付き単体)：今のアクティブミノがこの手順で入るスロットを案内
    if (tiling) {
      const a = G.active; if (!a) return null;
      for (let i = 0; i < tiling.length; i++) {
        const g = tiling[i];
        if (g.piece !== a.piece) continue;
        const filled = g.cells.every(function (c) { return G.grid[c[0]] && G.grid[c[0]][c[1]]; });
        if (!filled) return { idx: i, step: i + 1, total: tiling.length, piece: g.piece, cells: g.cells, kind: g.kind, adaptive: true };
      }
      return null; // 今のミノはこの手順では使わない → ホールド推奨
    }
    for (let i = 0; i < t.guide.length; i++) {
      const g = t.guide[i];
      const done = g.cells.every(function (c) { return G.grid[c[0]] && G.grid[c[0]][c[1]]; });
      if (!done) return { idx: i, step: i + 1, total: t.guide.length, piece: g.piece, cells: g.cells, kind: g.kind };
    }
    return null;
  }
  function setupHintText(t) {
    const m = masteryOf(t.id);
    const lv = "暗記Lv" + G.hintLevel + "「" + HINT_NAMES[G.hintLevel] + "」";
    const star = m.mastered ? " ★マスター済" : "";
    const base = t.prefill ? "灰=前巡の土台。色付きミノを置いてこの形に。" : "目標形を組み上げよう。";
    let guideStr;
    const _til = curTiling(), _pi = curPInfo();
    if (_til) {
      // 通し練習 or P判定付き単体練習：選んだ手順(P)と全体の組み順を“持続表示”＋今のミノの置き場
      const gn = guideNext();
      let pstr = "";
      if (_pi) {
        const order = _til.map(function (g) { return g.piece + (g.kind === "spin" ? "*" : ""); }).join("→");
        const cyc = (G.chain && G.chain.on) ? ("巡" + G.chain.stage + "/3・") : "";
        pstr = "［" + cyc + (_pi.total > 1 ? "手順P" + _pi.pNo + "(組める" + _pi.buildableCount + "/" + _pi.total + "通り)" : "手順1通り") + "］順:" + order + "(*=ねじ込み) ";
      }
      guideStr = " " + pstr + (gn ? "今のミノ:" + gn.piece + "→黄の位置へ" + (gn.kind === "spin" ? "(ねじ込み)" : "(置く)") : "（今のミノはこの手順で不要→ホールド推奨）");
    } else {
      const gn = t.guide ? guideNext() : null;
      guideStr = gn ? " 次:" + gn.piece + "ミノ(" + gn.step + "/" + gn.total + (gn.kind === "spin" ? "・ねじ込み" : "") + ")" : (t.guide ? "" : " ※形ビルド(手順ガイド無)");
    }
    return "【" + t.name + "】" + base + "  " + lv + star + guideStr;
  }
  function setHintLevel(lv) {
    if (!isSetup()) { flashHint("暗記レベルは収録セットアップ（★はちみつ砲）でのみ有効です。", true); return; }
    G.hintLevel = clampHint(lv);
    G.hintShownAt = (typeof performance !== "undefined" ? performance.now() : 0);
    updateMasteryUI();
    flashHint(setupHintText(G.template), false);
    render();
  }
  function nudgeHint(delta) { if (isSetup()) setHintLevel(G.hintLevel + delta); }
  // 形を1回組めたら習熟を更新（ミスが無ければ昇格＝ヒントを1段弱める。Lv4無ミスでマスター）
  function recordSetupClear(t) {
    const m = masteryOf(t.id); let justMastered = false;
    m.clears = (m.clears || 0) + 1;
    if (!G.attemptMistake) {
      m.streak = (m.streak || 0) + 1;
      if (G.hintLevel >= HINT_MAX) { if (!m.mastered) justMastered = true; m.mastered = true; m.lvl = HINT_MAX; }
      else { m.lvl = clampHint(G.hintLevel + 1); }
    } else { m.streak = 0; }
    masteryStore[t.id] = m; saveMastery();
    G.hintLevel = clampHint(m.lvl);
    G.hintShownAt = (typeof performance !== "undefined" ? performance.now() : 0);
    G.attemptMistake = false;
    updateMasteryUI();
    return justMastered;
  }
  // 弱点（未マスターでLvが低い・クリア少）の形を1つ選ぶ
  function weakestSetup() {
    let best = null;
    SETUP_TEMPLATES.forEach(function (t) {
      const m = masteryOf(t.id);
      if (m.mastered) return;
      const score = (m.lvl || 0) * 1000 + (m.clears || 0);
      if (!best || score < best.score) best = { t: t, score: score };
    });
    return best ? best.t : null;
  }
  function startDrill() {
    const t = weakestSetup();
    if (!t) { flashHint("全ての収録セットアップをマスター済みです！🎉 おめでとうございます。", false); return; }
    startTemplate(t.id);
    G.drill = true; // startTemplate内でfalse化されるので後設定
    flashHint("【弱点ドリル】" + setupHintText(t) + "（マスターで次の弱点へ自動移行）", false);
  }
  function masterySummary() {
    let mastered = 0; const total = SETUP_TEMPLATES.length;
    SETUP_TEMPLATES.forEach(function (t) { if (masteryOf(t.id).mastered) mastered++; });
    return { mastered: mastered, total: total };
  }
  function updateMasteryUI() {
    const el = $("mem-summary");
    if (el) { const s = masterySummary(); el.textContent = "マスター " + s.mastered + " / " + s.total + " 形"; }
    const lvEl = $("mem-level");
    if (lvEl) lvEl.textContent = isSetup() ? ("Lv" + G.hintLevel + " " + HINT_NAMES[G.hintLevel]) : "—";
  }

  // ===== はちみつ砲 通し練習（1巡目→2巡目→3巡目・2巡目はソルバーで理想/妥協を自動判定） =====
  let pendingChainBag = null; // 次に開始する形へ供給するバッグ（巡ごとに固定し判定とミノを一致させる）
  function setupByName(sub) {
    for (let i = 0; i < SETUP_TEMPLATES.length; i++) if (SETUP_TEMPLATES[i].name.indexOf(sub) >= 0) return SETUP_TEMPLATES[i];
    return null;
  }
  // 2巡目「理想形(基本形② TST設置)」のソルバー用データを事前計算
  const IDEAL2 = (function () {
    const t = setupByName("基本形② 2巡目TST");
    if (!t || !t.field) return null;
    const TCOL = E.PIECES.T.color;
    const base = []; for (let i = 0; i < ROWS; i++) base.push(new Array(COLS).fill(false));
    const setup = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const v = t.field[r][c]; if (!v) continue;
      if (v === TCOL) continue;                       // Tは最後のTST用に予約（土台には含めない）
      if (SETUP_GRAYS[v] || v === SETUP_GRAY) base[r][c] = true; // 前巡の確定スタック
      else setup.push([r, c]);                        // 6ミノで埋める土台セル
    }
    const idxOf = {}; setup.forEach(function (rc, i) { idxOf[rc[0] + "," + rc[1]] = i; });
    const tset = new Set(setup.map(function (rc) { return rc[0] + "," + rc[1]; }));
    const NONT = ["I", "O", "S", "Z", "J", "L"], placements = {};
    NONT.forEach(function (L) {
      const list = [], seen = new Set();
      E.PIECES[L].states.forEach(function (st) {
        for (let dr = -2; dr < ROWS + 2; dr++) for (let dc = -2; dc < COLS + 2; dc++) {
          const abs = st.map(function (cc) { return [cc[0] + dr, cc[1] + dc]; });
          if (abs.every(function (cc) { return tset.has(cc[0] + "," + cc[1]); })) {
            const key = abs.map(function (cc) { return cc[0] + "," + cc[1]; }).sort().join("|");
            if (!seen.has(key)) { seen.add(key); list.push(abs); }
          }
        }
      });
      placements[L] = list;
    });
    return { base: base, setup: setup, idxOf: idxOf, FULL: setup.length, placements: placements };
  })();
  function chainRests(occ, cells) {
    for (let i = 0; i < cells.length; i++) if (occ[cells[i][0]][cells[i][1]]) return false;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i][0], cc = cells[i][1], nr = r + 1;
      if (nr >= ROWS) return true;
      if (occ[nr][cc] && !cells.some(function (k) { return k[0] === nr && k[1] === cc; })) return true;
    }
    return false;
  }
  // 実バッグ＋ホールド1＋T予約 で 2巡目理想形TST土台を組めるか（理想優先の自動判定の核）
  function canBuildIdeal(bag) {
    if (!IDEAL2) return true; // データ不備時は理想優先
    const P = IDEAL2.placements, idxOf = IDEAL2.idxOf, FULL = IDEAL2.FULL;
    const occ0 = IDEAL2.base.map(function (r) { return r.slice(); });
    let nodes = 0; const memo = new Set();
    function dfs(q, hold, occ, mask, count) {
      if (count === FULL) return true;
      if (nodes++ > 200000) return false;
      const key = q.join("") + "|" + (hold || "-") + "|" + mask;
      if (memo.has(key)) return false; memo.add(key);
      function place(piece, nextQ, nextHold) {
        const pls = P[piece] || [];
        for (let i = 0; i < pls.length; i++) {
          const cells = pls[i]; let ok = true;
          for (let k = 0; k < 4; k++) if (occ[cells[k][0]][cells[k][1]]) { ok = false; break; }
          if (!ok || !chainRests(occ, cells)) continue;
          for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = true;
          let m2 = mask; for (let k = 0; k < 4; k++) m2 |= (1 << idxOf[cells[k][0] + "," + cells[k][1]]);
          if (dfs(nextQ, nextHold, occ, m2, count + 4)) return true;
          for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = false;
        }
        return false;
      }
      if (!q.length) { if (hold && hold !== "T") return place(hold, [], null); return false; }
      const cur = q[0];
      if (cur === "T") { // Tは予約（ホールドへ）。ホールド済みなら旧holdを現在へ。
        if (hold === null) { if (dfs(q.slice(1), "T", occ, mask, count)) return true; }
        else if (hold !== "T") { if (dfs([hold].concat(q.slice(1)), "T", occ, mask, count)) return true; }
        return false;
      }
      if (place(cur, q.slice(1), hold)) return true;        // 現在ミノを置く
      if (hold === null) { if (dfs(q.slice(1), cur, occ, mask, count)) return true; }   // バッファ
      else if (hold !== "T" && hold !== cur) { if (dfs([hold].concat(q.slice(1)), cur, occ, mask, count)) return true; }
      return false;
    }
    return dfs(bag.slice(), null, occ0, 0, 0);
  }
  // --- 2巡目パターン(理想P1-P5/妥協)の各判定＋動的テンプレ生成 ---
  let dynTemplate = null; // 通し練習で選ばれたパターンの一時テンプレ
  // バッグでこのパターン(固定スロット)を組めるか：到達可能な任意順・ホールド1・T予約(最後)
  function canBuildPattern(bag, pat) {
    const pc = {}; pat.steps.forEach(function (s) { pc[s.p] = s.c; });
    const occ = []; for (let r = 0; r < ROWS; r++) occ.push(new Array(COLS).fill(false));
    pat.base.forEach(function (c) { occ[c[0]][c[1]] = true; });
    const memo = new Set(); let nodes = 0;
    function canRest(cells) {
      for (let i = 0; i < 4; i++) if (occ[cells[i][0]][cells[i][1]]) return false;
      for (let i = 0; i < 4; i++) { const r = cells[i][0], c = cells[i][1], nr = r + 1; if (nr >= ROWS) return true; if (occ[nr][c] && !cells.some(function (k) { return k[0] === nr && k[1] === c; })) return true; }
      return false;
    }
    function dfs(q, hold, placed) {
      if (placed.size === 6) return true;       // 非T6個を置けたら成功（Tは最後のTSTで予約）
      if (nodes++ > 80000) return false;
      const key = q.join("") + "|" + (hold || "-") + "|" + Array.from(placed).sort().join("");
      if (memo.has(key)) return false; memo.add(key);
      if (hold && hold !== "T" && !placed.has(hold) && pc[hold] && canRest(pc[hold])) {
        const cells = pc[hold]; for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = true; placed.add(hold);
        if (dfs(q, null, placed)) return true;
        placed.delete(hold); for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = false;
      }
      if (q.length) {
        const cur = q[0], rest = q.slice(1);
        if (cur === "T") {
          if (hold === null) { if (dfs(rest, "T", placed)) return true; }
          else if (hold !== "T") { if (dfs([hold].concat(rest), "T", placed)) return true; }
        } else {
          if (!placed.has(cur) && pc[cur] && canRest(pc[cur])) {
            const cells = pc[cur]; for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = true; placed.add(cur);
            if (dfs(rest, hold, placed)) return true;
            placed.delete(cur); for (let k = 0; k < 4; k++) occ[cells[k][0]][cells[k][1]] = false;
          }
          if (hold === null) { if (dfs(rest, cur, placed)) return true; }
          else if (hold !== "T" && hold !== cur) { if (dfs([hold].concat(rest), cur, placed)) return true; }
        }
      }
      return false;
    }
    try { return dfs(bag.slice(), null, new Set()); } catch (e) { return false; }
  }
  // パターン → 動的テンプレ(field占有・prefill土台・設置順guide)
  function patternToTemplate(pat, route) {
    const field = E.emptyGrid(), prefill = E.emptyGrid();
    pat.base.forEach(function (c) { field[c[0]][c[1]] = SETUP_GRAY; prefill[c[0]][c[1]] = SETUP_GRAY; });
    const guide = pat.steps.map(function (s) {
      s.c.forEach(function (c) { field[c[0]][c[1]] = (E.PIECES[s.p] || {}).color || SETUP_GRAY; });
      return { piece: s.p, cells: s.c.map(function (c) { return [c[0], c[1]]; }), kind: s.spin ? "spin" : "drop" };
    });
    const jp = (route === "ideal") ? "理想形" : "妥協形";
    return { id: "hc_" + route + "_" + pat.key, name: "2巡目 " + jp + pat.key, group: "はちみつ砲", type: "field", field: field, prefill: prefill, setup: true, guide: guide, desc: "" };
  }
  // バッグで組める理想P（無ければ妥協）を選ぶ。複数組めればランダム。
  function pickChainPattern(bag) {
    const P = window.TT_HC_PATTERNS; if (!P) return null;
    const okI = (P.ideal || []).filter(function (pat) { return canBuildPattern(bag, pat); });
    if (okI.length) return { route: "ideal", pat: okI[Math.floor(Math.random() * okI.length)], n: okI.length };
    const okC = (P.compromise || []).filter(function (pat) { return canBuildPattern(bag, pat); });
    if (okC.length) return { route: "compromise", pat: okC[Math.floor(Math.random() * okC.length)], n: okC.length };
    if (P.compromise && P.compromise.length) return { route: "compromise", pat: P.compromise[0], n: 0, hard: true };
    return null;
  }
  // 通し練習＝「連続した1本の線」を盤面持ち越しでプレイ。各巡の完成でライン消去を反映：
  // ①1巡目=土台(消去なし) ②2巡目=TSTで3ライン消去 ③3巡目=TSD+全消去=パーフェクトクリア。
  // 基本形①結果==基本形②土台、基本形②消去後==パフェ基準形土台 を検証済み（連続して繋がる）。
  const CHAIN_STEPS = [
    { name: "基本形① 1巡目", head: "①1巡目：土台を組む（ライン消去なし）" },
    { name: "基本形② 2巡目TST", head: "②2巡目：TSTで3ライン消去！" },
    { name: "3巡目 パフェ基準形", head: "③3巡目：TSD＋全消去でパーフェクトクリア！" },
  ];
  // 通し練習：毎回ランダムな「必ず組める設置順」を生成（同じミノ順ばかりにならないように）。
  function randomValidOrder(pieces, prefill) {
    const base = []; for (let r = 0; r < ROWS; r++) base.push(new Array(COLS).fill(false));
    if (prefill) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (prefill[r][c]) base[r][c] = true;
    const N = pieces.length; let result = null, nodes = 0;
    function shuf(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
    function dfs(occ, used, ord) {
      if (result || nodes++ > 50000) return;
      if (ord.length === N) { result = ord.slice(); return; }
      const drops = [], spins = [];
      for (let i = 0; i < N; i++) { if (used[i]) continue; if (dropPlaceable(occ, pieces[i].cells)) drops.push(i); else if (restsPlaceable(occ, pieces[i].cells)) spins.push(i); }
      const useSpin = drops.length === 0;
      const list = shuf(useSpin ? spins : drops);
      for (let k = 0; k < list.length; k++) {
        const i = list[k], p = pieces[i];
        p.cells.forEach(function (c) { occ[c[0]][c[1]] = true; }); used[i] = true;
        ord.push({ piece: p.piece, cells: p.cells, kind: useSpin ? "spin" : "drop" });
        dfs(occ, used, ord);
        if (result) return;
        ord.pop(); used[i] = false; p.cells.forEach(function (c) { occ[c[0]][c[1]] = false; });
      }
    }
    dfs(base.map(function (r) { return r.slice(); }), new Array(N).fill(false), []);
    return result;
  }
  function randomChainOrder(t) {
    if (t && t.segPieces) { const o = randomValidOrder(t.segPieces, t.prefill); if (o) return o; }
    const g = (t.guide || []).slice(); // フォールバック：ガイドをシャッフル
    for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = g[i]; g[i] = g[j]; g[j] = tmp; }
    return g;
  }
  // ===== 通し練習の「組み手順(P)」判定 =====
  // 形(color占有)を「7種1個ずつ」で組む有効な手順を全列挙＝本物のP1..Pn（最下セルを覆うcover-lowest法）。
  function hcEnumTilings(board, prefill) {
    const reg = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (board[r][c] && !SETUP_GRAYS[board[r][c]]) reg.push([r, c]);
    const N = reg.length / 4; if (N < 1 || N % 1 !== 0) return [];
    const regSet = new Set(reg.map(function (p) { return p[0] + "," + p[1]; }));
    const occ = []; for (let r = 0; r < ROWS; r++) occ.push(new Array(COLS).fill(false));
    if (prefill) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (prefill[r][c]) occ[r][c] = true;
    const LK = ["I", "O", "T", "S", "Z", "J", "L"];
    const PL = {};
    LK.forEach(function (L) {
      const out = [], seen = {}, sts = E.PIECES[L].states;
      for (let r = 0; r < ROWS; r++) for (let c = -2; c < COLS; c++) for (let s = 0; s < sts.length; s++) {
        const st = sts[s], cs = []; let ok = true;
        for (let a = 0; a < st.length; a++) { const rr = st[a][0] + r, cc = st[a][1] + c; if (!regSet.has(rr + "," + cc)) { ok = false; break; } cs.push([rr, cc]); }
        if (ok && cs.length === 4) { const k = cs.map(function (x) { return x[0] + "," + x[1]; }).sort().join("|"); if (!seen[k]) { seen[k] = 1; out.push(cs); } }
      }
      PL[L] = out;
    });
    const tilings = [], sigSeen = {}; let nodes = 0; const used = {};
    function lowest() { let bR = -1, bC = 99; for (let i = 0; i < reg.length; i++) { const p = reg[i]; if (!occ[p[0]][p[1]]) { if (p[0] > bR || (p[0] === bR && p[1] < bC)) { bR = p[0]; bC = p[1]; } } } return bR < 0 ? null : [bR, bC]; }
    function dfs(pl, acc) {
      if (nodes++ > 200000 || tilings.length >= 16) return;
      if (pl === N) { const sig = acc.map(function (g) { return g.piece + g.cells.map(function (c) { return c[0] + "," + c[1]; }).sort().join("|"); }).sort().join(";"); if (!sigSeen[sig]) { sigSeen[sig] = 1; tilings.push(acc.slice()); } return; }
      const L = lowest(); if (!L) return;
      for (const t in PL) {
        if (used[t]) continue;
        const pls = PL[t];
        for (let k = 0; k < pls.length; k++) {
          const cs = pls[k]; let cov = false; for (let x = 0; x < 4; x++) if (cs[x][0] === L[0] && cs[x][1] === L[1]) { cov = true; break; }
          if (!cov) continue;
          const dk = dropPlaceable(occ, cs); if (!dk && !restsPlaceable(occ, cs)) continue;
          used[t] = true; for (let x = 0; x < 4; x++) occ[cs[x][0]][cs[x][1]] = true;
          acc.push({ piece: t, cells: cs.map(function (c) { return [c[0], c[1]]; }), kind: dk ? "drop" : "spin" });
          dfs(pl + 1, acc);
          acc.pop(); used[t] = false; for (let x = 0; x < 4; x++) occ[cs[x][0]][cs[x][1]] = false;
        }
      }
    }
    dfs(0, []);
    return tilings;
  }
  // ある手順(tiling)を「来るバッグ(到着順)＋ホールド1」で組めるか（各ミノを所定位置にドロップ/ねじ込みで置けるか）。
  function hcTilingBuildable(tiling, prefill, bag) {
    const occ = []; for (let r = 0; r < ROWS; r++) occ.push(new Array(COLS).fill(false));
    if (prefill) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (prefill[r][c]) occ[r][c] = true;
    const pos = {}; tiling.forEach(function (s) { pos[s.piece] = s.cells; });
    const N = tiling.length; let nodes = 0;
    function dfs(ptr, held, placed) {
      if (nodes++ > 30000) return false;
      if (placed.size === N) return true;
      const av = []; if (ptr < bag.length) av.push([bag[ptr], "a"]); if (held) av.push([held, "h"]);
      for (let ai = 0; ai < av.length; ai++) {
        const p = av[ai][0], src = av[ai][1]; if (placed.has(p)) continue;
        const cs = pos[p]; if (!cs) continue;
        if (!dropPlaceable(occ, cs) && !restsPlaceable(occ, cs)) continue;
        for (let x = 0; x < 4; x++) occ[cs[x][0]][cs[x][1]] = true; placed.add(p);
        const ok = dfs(src === "a" ? ptr + 1 : ptr, src === "a" ? held : null, placed);
        placed.delete(p); for (let x = 0; x < 4; x++) occ[cs[x][0]][cs[x][1]] = false;
        if (ok) return true;
      }
      if (!held && ptr < bag.length) { if (dfs(ptr + 1, bag[ptr], placed)) return true; }
      return false;
    }
    return dfs(0, null, new Set());
  }
  // この巡の形を、今のバッグで成立する手順(P)の中からランダムに1つ選ぶ（＝自動判定）。判定情報はG.hcAnalysisに保存（デバッグUI用）。
  function pickCycleTiling(t, bag) {
    G.hcAnalysis = null;
    if (!t || !t.field) { G.hcAnalysis = { total: 0, reachable: [], reasons: {}, fail: "NO_OPERATION_DATA", bag: (bag || []).slice() }; return null; }
    if (t.status && t.status !== "valid") { G.hcAnalysis = { total: 0, reachable: [], reasons: {}, fail: "INVALID_PATTERN(" + (t.invalidReason || "") + ")", bag: (bag || []).slice() }; return null; } // 無効/未検証は候補にしない

    const tilings = hcEnumTilings(t.field, t.prefill);
    if (!tilings.length) { G.hcAnalysis = { total: 0, reachable: [], reasons: {}, fail: "NO_OPERATION_DATA", bag: (bag || []).slice() }; return null; }
    const buildable = [], reasons = {};
    for (let i = 0; i < tilings.length; i++) {
      if (hcTilingBuildable(tilings[i], t.prefill, bag)) buildable.push(i);
      else reasons[i] = "PIECE_ORDER_IMPOSSIBLE";
    }
    G.hcAnalysis = { total: tilings.length, reachable: buildable.slice(), reasons: reasons, tilings: tilings, bag: (bag || []).slice() };
    if (!buildable.length) { G.hcAnalysis.fail = "PIECE_ORDER_IMPOSSIBLE"; return null; }
    const pickIdx = buildable[Math.floor(Math.random() * buildable.length)];
    G.hcAnalysis.picked = pickIdx;
    return { tiling: tilings[pickIdx], pNo: pickIdx + 1, total: tilings.length, buildableCount: buildable.length, pickIdx: pickIdx };
  }
  // 判定デバッグUI更新（仕様のデバッグ表示：phase/現在ミノ/ホールド/NEXT/組める手順P/除外理由）
  function updateHcDebug() {
    const el = $("hc-debug-body"); if (!el) return;
    const t = G.template;
    if (!(t && t.setup)) { el.textContent = "（はちみつ砲の通し練習／単体練習を始めると、組める手順Pの自動判定が表示されます）"; return; }
    const an = G.hcAnalysis;
    const phase = (G.chain && G.chain.on) ? ("通し " + G.chain.stage + "/3") : "単体";
    const next5 = (G.queue || []).slice(0, 5).join(" ");
    const L = [];
    L.push("phase: " + phase + " ／ 形: " + t.name + "  [status:" + (t.status || "?") + (t.source ? "/" + t.source : "") + "]");
    L.push("現在ミノ: " + (G.active ? G.active.piece : "-") + "  ホールド: " + (G.hold || "-") + "  NEXT5: " + next5);
    if (t.status && t.status !== "valid") {
      L.push("⚠ " + (t.status === "invalid" ? "無効" : "未検証") + "パターン：練習候補外（背景ガイド・判定なし）");
      if (t.invalidReason) L.push("理由: " + t.invalidReason);
    } else if (an) {
      L.push("組み手順(P)総数: " + an.total + "  組める: " + an.reachable.length + "  [" + an.reachable.map(function (i) { return "P" + (i + 1); }).join(",") + "]");
      const pinfo = curPInfo();
      L.push("選択中: " + (pinfo ? ("P" + pinfo.pNo) : (curTiling() ? "ガイド順(フォールバック)" : (an.fail || "なし"))));
      const ex = Object.keys(an.reasons || {});
      if (ex.length) L.push("除外: " + ex.map(function (i) { return "P" + (+i + 1) + "=" + an.reasons[i]; }).join("  "));
    } else {
      L.push("（判定待ち：ミノが配られると判定します）");
    }
    el.textContent = L.join("\n");
  }
  // ===== Pattern DB 検証・管理（status / 有効性 / 無効理由 / 手動登録 / 検証レポート） =====
  // ミノ形状テーブル（4セル→ミノ種）
  const TT_PIECE_SHAPES = (function () {
    const m = {};
    ["I", "O", "T", "S", "Z", "J", "L"].forEach(function (L) {
      E.PIECES[L].states.forEach(function (st) {
        const mr = Math.min.apply(null, st.map(function (c) { return c[0]; })), mc = Math.min.apply(null, st.map(function (c) { return c[1]; }));
        const k = st.map(function (c) { return [c[0] - mr, c[1] - mc]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (c) { return c[0] + "," + c[1]; }).join("|");
        m[k] = L;
      });
    });
    return m;
  })();
  function tetroTypeOf(cells) {
    if (cells.length !== 4) return null;
    const mr = Math.min.apply(null, cells.map(function (c) { return c[0]; })), mc = Math.min.apply(null, cells.map(function (c) { return c[1]; }));
    const k = cells.map(function (c) { return [c[0] - mr, c[1] - mc]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (c) { return c[0] + "," + c[1]; }).join("|");
    return TT_PIECE_SHAPES[k] || null;
  }
  function patternCategory(name) {
    if (/理想/.test(name)) return "ideal";
    if (/妥協/.test(name)) return "compromise";
    if (/パフェ|PC|パーフェクト/.test(name)) return "pc";
    if (/REN|連続/.test(name)) return "ren";
    if (/ドネイト|donate/i.test(name)) return "donate";
    return "base";
  }
  function patternMirror(name) { return /反転|右/.test(name); }
  function patternPhase(name) {
    if (/1巡目|基本形①/.test(name)) return 1;
    if (/2巡目|基本形②|理想|妥協形\s*2/.test(name)) return 2;
    if (/3巡目|パフェ|ドネイト|REN|火力|基本形③/.test(name)) return 3;
    return 0;
  }
  function coloredCellsOf(field) {
    const a = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const v = field[r][c]; if (v && !SETUP_GRAYS[v]) a.push([r, c]); }
    return a;
  }
  // 同色4連結群ごとに「その色のミノ型として妥当か」を検証（無効の原因＝Tが実はJ形、等を特定）
  function analyzeFieldPieces(field) {
    const vis = []; for (let i = 0; i < ROWS; i++) vis.push(new Array(COLS).fill(false));
    const groups = [], bad = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const col = field[r][c];
      if (!col || SETUP_GRAYS[col] || vis[r][c]) continue;
      const expected = COLOR_TO_PIECE[col] || "?";
      const stk = [[r, c]], comp = [];
      while (stk.length) {
        const t = stk.pop(), y = t[0], x = t[1];
        if (y < 0 || y >= ROWS || x < 0 || x >= COLS || vis[y][x] || field[y][x] !== col) continue;
        vis[y][x] = true; comp.push([y, x]); stk.push([y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]);
      }
      const actual = tetroTypeOf(comp);
      const g = { expected: expected, actual: actual, size: comp.length, cells: comp.map(function (p) { return [p[0], p[1]]; }) };
      groups.push(g);
      if (!(comp.length === 4 && actual === expected)) bad.push(g);
    }
    return { groups: groups, bad: bad };
  }
  // タイリングが占有を過不足なく7種1個ずつで再現するか
  function tilingReconstructs(til, occSet) {
    const cells = new Set(); const types = {};
    til.forEach(function (g) { g.cells.forEach(function (c) { cells.add(c[0] + "," + c[1]); }); types[g.piece] = (types[g.piece] || 0) + 1; });
    if (Object.keys(types).some(function (k) { return types[k] > 1; })) return false;
    if (cells.size !== occSet.size) return false;
    let all = true; occSet.forEach(function (k) { if (!cells.has(k)) all = false; }); return all;
  }
  // 1パターンの検証 → status/invalidReason/各種メタを返す
  function validateSetup(t) {
    const info = { id: t.id, name: t.name, phase: patternPhase(t.name), category: patternCategory(t.name), mirror: patternMirror(t.name), source: t.source || "fumen", sourceFumen: t.src || "" };
    if (t.statusOverride) { info.status = t.statusOverride; info.invalidReason = t.invalidReason || ""; info.verifiedAt = t.verifiedAt || ""; return info; }
    if (!t.field) { info.status = "unverified"; info.invalidReason = "盤面データなし"; return info; }
    const occ = coloredCellsOf(t.field); info.cells = occ.length; info.pieces = occ.length / 4;
    const occSet = new Set(occ.map(function (c) { return c[0] + "," + c[1]; }));
    if (occ.length === 0) { info.status = "unverified"; info.invalidReason = "色ミノなし（参照図）"; return info; }
    if (occ.length % 4 !== 0) { info.status = "invalid"; info.invalidReason = "色セル数が4の倍数でない(" + occ.length + "セル＝消去後の断片の可能性)"; return info; }
    const ap = analyzeFieldPieces(t.field);
    info.badPieces = ap.bad.map(function (b) { return { expected: b.expected, actual: b.actual, size: b.size, cells: b.cells.map(function (c) { return c[0] + "," + c[1]; }) }; });
    const tilings = hcEnumTilings(t.field, t.prefill); info.totalTilings = tilings.length;
    let vt = 0; tilings.forEach(function (til) { if (tilingReconstructs(til, occSet)) vt++; }); info.validTilings = vt;
    // 有効性の最優先判定: 占有が7種1個ずつで組めるか（実機ガイドはタイリングを使うため、fumen色の不整合は問題にならない）
    if (vt >= 1) { info.status = "valid"; return info; }
    // 無効: 理由を特定（fumen色の不正ミノがあればそれを、無ければ占有不整合）
    info.status = "invalid";
    if (ap.bad.length) {
      const b = ap.bad[0];
      info.invalidReason = "ミノ" + b.expected + "が" + b.expected + "形でない（実形=" + (b.actual || ("不明/" + b.size + "セル")) + "、セル " + b.cells.map(function (c) { return "(" + c[0] + "," + c[1] + ")"; }).join("") + "）";
    } else {
      info.invalidReason = "7種1個ずつで組める手順が存在しない（占有が不整合）";
    }
    return info;
  }
  // 手動座標パターン（source:"manual"）→ テンプレ化（fumen URL不要）。
  function manualToTemplate(m) {
    const field = E.emptyGrid();
    const prefill = (m.prefill && m.prefill.length) ? E.emptyGrid() : null;
    if (m.prefill) m.prefill.forEach(function (c) { field[c[0]][c[1]] = SETUP_GRAY; if (prefill) prefill[c[0]][c[1]] = SETUP_GRAY; });
    const guide = [];
    (m.pieces || []).forEach(function (p) {
      const col = (E.PIECES[p.type] || {}).color || SETUP_GRAY;
      p.cells.forEach(function (c) { field[c[0]][c[1]] = col; });
      guide.push({ piece: p.type, cells: p.cells.map(function (c) { return [c[0], c[1]]; }), kind: p.spin ? "spin" : "drop" });
    });
    return {
      id: m.id, name: m.name, group: "はちみつ砲(手動)", type: "field", field: field, prefill: prefill,
      setup: true, guide: guide, segPieces: (m.pieces || []).map(function (p) { return { piece: p.type, cells: p.cells }; }),
      source: "manual", statusOverride: m.status, invalidReason: m.invalidReason, verifiedAt: m.verifiedAt, desc: m.desc || "手動登録パターン", src: ""
    };
  }
  function registerManualPatterns() {
    const list = window.TT_MANUAL_PATTERNS;
    if (!Array.isArray(list)) return 0;
    let n = 0;
    list.forEach(function (m) {
      if (!m || !m.id || setupById(m.id)) return; // 重複idはスキップ
      const t = manualToTemplate(m);
      const v = validateSetup(t);
      t.status = v.status; t.invalidReason = t.invalidReason || v.invalidReason || ""; t.category = v.category; t.mirror = v.mirror; t.phase = v.phase; t.validation = v;
      SETUP_TEMPLATES.push(t); n++;
    });
    return n;
  }
  // 全パターン検証 → メタ付与（status/invalidReason/category/mirror/phase）。練習候補のvalidフィルタに使用。
  function validateAllSetups() {
    registerManualPatterns();
    SETUP_TEMPLATES.forEach(function (t) {
      const v = validateSetup(t);
      t.status = v.status; t.invalidReason = v.invalidReason || ""; t.category = v.category; t.mirror = v.mirror; t.phase = v.phase; t.source = v.source; t.validation = v;
    });
  }
  validateAllSetups();
  // 検証レポート（開発者確認用）：全パターンの有効性一覧
  function buildValidationReport() {
    return SETUP_TEMPLATES.map(function (t) {
      const v = t.validation || validateSetup(t);
      return {
        patternId: t.id, name: t.name, phase: v.phase, category: v.category, mirror: v.mirror, source: v.source,
        status: v.status, total手順: v.totalTilings != null ? v.totalTilings : "-", 有効手順: v.validTilings != null ? v.validTilings : "-",
        色セル数: v.cells != null ? v.cells : "-", ミノ数: v.pieces != null ? v.pieces : "-",
        不正ミノ: (v.badPieces && v.badPieces.length) ? v.badPieces.map(function (b) { return b.expected + "→" + (b.actual || "?") + "(" + b.cells.join(" ") + ")"; }).join(" / ") : "-",
        invalidReason: v.invalidReason || ""
      };
    });
  }
  function showValidationReport() {
    const rep = buildValidationReport();
    try { console.log("=== はちみつ砲 Pattern検証レポート ===", JSON.parse(JSON.stringify(rep))); } catch (e) {}
    const el = $("hc-debug-body");
    if (el) {
      const cnt = { valid: 0, invalid: 0, unverified: 0 };
      rep.forEach(function (r) { cnt[r.status] = (cnt[r.status] || 0) + 1; });
      const lines = ["Pattern検証レポート: valid " + cnt.valid + " / invalid " + cnt.invalid + " / unverified " + cnt.unverified + "（詳細はDevToolsコンソール）", ""];
      rep.forEach(function (r) {
        const mark = r.status === "valid" ? "✓" : (r.status === "invalid" ? "✗" : "?");
        lines.push(mark + " [" + r.status + "] " + r.name + " (P" + r.phase + "/" + r.category + (r.mirror ? "/mirror" : "") + ")");
        lines.push("   手順 " + r.有効手順 + "/" + r.total手順 + "  色" + r.色セル数 + "  " + (r.invalidReason ? ("理由:" + r.invalidReason) : ""));
      });
      const det = $("hc-debug"); if (det) det.open = true;
      el.textContent = lines.join("\n");
    }
    return rep;
  }
  function honeycupChainStart() {
    const t1 = setupByName(CHAIN_STEPS[0].name);
    if (!t1) { flashHint("通し練習の形が見つかりません。", true); return; }
    G.chain = { on: true, stage: 1, placed: 0 };
    G.mode = "template"; G.template = t1; resetCommon(); // 開始時のみ盤面リセット（1巡目は空から）
    G.drill = false;
    startContinuousCycle();
  }
  // 盤面・バッグ・ホールドは前巡から持ち越し（リセットしない）。ミノはフリー同様の7-bagから供給。
  function startContinuousCycle() {
    const ch = G.chain; if (!ch) return;
    const step = CHAIN_STEPS[ch.stage - 1];
    if (!step) { // 全巡完了
      ch.on = false;
      flashHint("通し練習 完了！" + (G.pcs > 0 ? " ★パーフェクトクリア達成🎉" : "（PCならず）") + "　もう一度『通し練習』で。", false);
      render(); return;
    }
    const t = setupByName(step.name);
    if (!t) { ch.on = false; flashHint("形が見つかりません: " + step.name, true); return; }
    G.template = t;
    // 巡ごとの状態だけ初期化（盤面 G.grid・バッグ・ホールドは持ち越し）
    G.stepIndex = 0; G.active = null; G.canHold = true; G.mistake = false;
    G.lastRotation = false; G.attemptMistake = false;
    G.hintLevel = clampHint(masteryOf(t.id).lvl);
    G.hintShownAt = (typeof performance !== "undefined" ? performance.now() : 0);
    // この巡を、来るバッグで成立する組み手順(P)から自動選択。成立しなければ確実に組めるガイド順を供給。
    G.chain.tiling = null; G.chain.pInfo = null;
    ensureQueue(7); // フリーと同じ7-bag（7個ピークして判定）
    const peekBag = G.queue.slice(0, 7);
    const pick = pickCycleTiling(t, peekBag);
    if (pick) { G.chain.tiling = pick.tiling; G.chain.pInfo = pick; } // 成立→ランダムバッグのまま
    else { feedGuideBag(); }                                          // ランダムでは組めない巡(例:硬い1巡目)→ガイド順で確実に組める
    spawnFromQueue();
    modeLabel.textContent = "通し: " + t.name;
    updateMasteryUI();
    let pmsg = "";
    if (G.chain.pInfo && G.chain.pInfo.total > 1) { const pi = G.chain.pInfo; pmsg = " ｜手順P" + pi.pNo + "を自動選択(組める" + pi.buildableCount + "/" + pi.total + "通りから)"; }
    else if (!G.chain.tiling) { pmsg = " ｜この巡はガイド順で供給（確実に組める）"; }
    flashHint("【通し練習 " + ch.stage + "/3】" + step.head + pmsg + "　" + setupHintText(t), false);
    render();
  }
  function chainActive() { return G.chain && G.chain.on; }

  // id から実体テンプレを取得（収録セットアップ / 手順型built-in / カタログ+保存 / カスタム）
  function findTemplate(id) {
    if (id === "__hc_dyn__" && dynTemplate) return dynTemplate; // 通し練習の動的パターン
    const su = setupById(id);
    if (su) return su; // 収録セットアップ（はちみつ砲ほか・完成形field型）
    const s = TPL.byId(id);
    if (s) return s; // col手順型 built-in（type未指定→steps扱い）
    const c = CAT.byId(id);
    if (c) {
      const u = userStore[id] || {};
      if (u.fsteps) return Object.assign({}, c, { type: "fsteps", fsteps: u.fsteps, finalField: u.finalField });
      return Object.assign({}, c, { type: "field", field: u.field || c.field || null, queue: u.queue || c.queue || null });
    }
    const u = userStore[id];
    if (u && u.custom) {
      if (u.fsteps) return { id: id, name: u.name || id, group: "カスタム", desc: u.desc || "", type: "fsteps", fsteps: u.fsteps, finalField: u.finalField };
      return { id: id, name: u.name || id, group: "カスタム", desc: u.desc || "", type: "field", field: u.field || null, queue: u.queue || null };
    }
    return null;
  }
  function fieldSet(id) {
    const u = userStore[id];
    if (u && (u.field || u.fsteps)) return true;
    const c = CAT.byId(id);
    return !!(c && c.field);
  }
  function customIds() {
    return Object.keys(userStore).filter(function (k) { return userStore[k] && userStore[k].custom; });
  }
  // 現在の盤面 → field配列（色を保持。20x10）
  function gridToField(g) { return g.map(function (row) { return row.map(function (c) { return c || null; }); }); }
  function saveCurrentTo(id) {
    if (!id) { saveAsNew(); return; }
    const field = gridToField(G.grid);
    if (!field.some(function (row) { return row.some(function (c) { return c; }); })) {
      flashHint("盤面が空です。形を組んでから保存してください。", true); return;
    }
    userStore[id] = Object.assign({}, userStore[id], { field: field });
    saveUserStore();
    const t = findTemplate(id);
    flashHint("保存しました：「" + (t ? t.name : id) + "」が練習可能になりました。", false);
    buildMenu();
  }
  function saveAsNew() {
    const field = gridToField(G.grid);
    if (!field.some(function (row) { return row.some(function (c) { return c; }); })) {
      flashHint("盤面が空です。形を組んでから保存してください。", true); return;
    }
    const name = window.prompt("新規テンプレ名を入力", "マイテンプレ");
    if (!name) return;
    const id = "cust" + Date.now();
    userStore[id] = { custom: true, name: name, desc: "自作テンプレ", field: field };
    saveUserStore();
    flashHint("新規テンプレ「" + name + "」を保存しました。", false);
    buildMenu();
  }
  function deleteUserTemplate(id) {
    if (!userStore[id]) return;
    if (!window.confirm("このテンプレの保存データを削除しますか？")) return;
    delete userStore[id]; saveUserStore(); buildMenu();
    flashHint("削除しました。", false);
  }
  // テト譜(fumen) から完成形(field) を取り込んで登録
  function importFumen() { importFumenInner("field"); }
  // テト譜(fumen) から手順(1手ずつ)を取り込んで登録
  function importFumenSteps() { importFumenInner("fsteps"); }
  function importFumenInner(kind) {
    const str = ($("fumen-text").value || "").trim();
    if (!str) { flashHint("テト譜コード（v115@…）を貼り付けてください。", true); return; }
    if (!window.TT_FUMEN) { flashHint("fumenデコーダが読み込まれていません。", true); return; }
    let payload, pages;
    if (kind === "fsteps") {
      const res = window.TT_FUMEN.toSteps(str);
      if (res.error) { flashHint("手順の取込に失敗: " + res.error, true); return; }
      payload = { fsteps: res.steps, finalField: res.finalField }; pages = res.pages;
      if (res.steps.length < 2) flashHint("注意: 手数が少ないテト譜です（完成形のみかも）。", false);
    } else {
      const res = window.TT_FUMEN.toTargetField(str);
      if (res.error) { flashHint("テト譜の取込に失敗: " + res.error, true); return; }
      payload = { field: res.field }; pages = res.pages;
    }
    const label = (kind === "fsteps") ? "手順" : "完成形";
    if (G.buildSlot) {
      const slot = G.buildSlot;
      // 同じ枠の旧データ種別が混ざらないよう field/fsteps を入れ替え
      const base = Object.assign({}, userStore[slot]); delete base.field; delete base.fsteps; delete base.finalField;
      userStore[slot] = Object.assign(base, payload);
      saveUserStore(); buildMenu();
      const t = findTemplate(slot);
      flashHint("テト譜(" + label + ")を「" + (t ? t.name : slot) + "」に登録（" + pages + "ページ）。", false);
      startTemplate(slot);
    } else {
      const name = window.prompt("テンプレ名を入力", "テト譜" + label);
      if (!name) return;
      const id = "cust" + Date.now();
      userStore[id] = Object.assign({ custom: true, name: name, desc: "テト譜取込(" + label + ")" }, payload);
      saveUserStore(); buildMenu();
      flashHint("テト譜から「" + name + "」を登録（" + label + "・" + pages + "ページ）。", false);
      startTemplate(id);
    }
  }

  // ===== ミノ列(ネクスト)補充 =====
  function refillBag() {
    while (G.bag.length < 7) G.bag = G.bag.concat(E.newBag());
  }
  function nextFromBag() {
    refillBag();
    return G.bag.shift();
  }
  function ensureQueue(n) {
    if (G.mode === "template" && tplType() === "steps") return; // 手順型は固定列
    if (G.mode === "template" && G.template && G.template.queue) return; // field型でミノ順指定あり
    if (G.mode === "lst" && !lstIsBattle()) { lstFillQueue(n); return; } // LST積み（レベル1〜3）: ラウンドごとの決まったミノ。実戦（レベル4）は 7 種 1 巡
    refillBag();
    while (G.queue.length < n) G.queue.push(nextFromBag());
  }

  // ===== スナップショット(Undo) =====
  function snapshot() {
    return {
      grid: E.cloneGrid(G.grid),
      active: G.active ? Object.assign({}, G.active) : null,
      hold: G.hold, canHold: G.canHold,
      bag: G.bag.slice(), queue: G.queue.slice(),
      lines: G.lines, pieces: G.pieces, pcs: G.pcs, tspins: G.tspins, cycles: G.cycles,
      lastRotation: G.lastRotation, lastKick: G.lastKick, lastClearLabel: G.lastClearLabel,
      stepIndex: G.stepIndex, mistake: G.mistake, over: G.over,
      // モード固有の状態（Undoで一緒に戻す）。新モードの状態もここに足す。
      score: G.score, combo: G.combo, b2b: G.b2b, // Ultra: スコア/REN/Back-to-Back
      // テンプレ練習: 目標ガイド・土台キー・完成フラグ。更新時は必ず新しい配列/オブジェクトに
      // 差し替える（setupHoneycupBoard / hcShiftAfterClear）ので参照のままでよい。
      hcTarget: G.hcTarget, hcTargetKey: G.hcTargetKey, hcPrefillKey: G.hcPrefillKey, hcDone: G.hcDone,
      hcBad: G.hcBad, // ミスの×印（盤面と一緒に戻す。「この回はミスあり」の記録と回数は戻さない）
      // LST 実戦: 連続・回数（G.lst は固定のたびに新しいオブジェクトへ差し替えるので、浅い写しでよい）
      lst: (G.mode === "lst" && G.lst && G.lst.battle) ? Object.assign({}, G.lst) : null,
    };
  }
  // 時間制モード（40LINE / Ultra / 最適化20秒）か
  function isTimedMode() {
    return G.mode === "sprint" || G.mode === "ultra" || (G.mode === "finesse" && G.finesseTimed);
  }
  function pushHistory() {
    G.history.push(snapshot());
    if (G.history.length > 200) G.history.shift();
  }
  function undo() {
    // LST積み（レベル1〜3）: 置き間違いは固定されず同じミノが出直すので、「戻す」は使わない（状態のずれを作らない）。実戦（レベル4）は戻せる
    if (G.mode === "lst" && !lstIsBattle()) { if (G.lst) { G.lst.fb = { text: "このレベルでは「戻す」は使いません（置き間違いは固定されません）" }; lstHint(); } return; }
    // DAS練習: 時間を測る練習なので「戻す」は使わない（やり直しはリセット）
    if (G.mode === "dasdrill") { const rs = keyPadWords("reset"); dasSay("DAS練習では「戻す」は使いません（" + (rs ? rs + "＝" : "リセットで") + "同じ問題をやり直し）。"); return; }
    if (G.history.length === 0) return;
    // 時間制モードは終了後（完走・時間切れ・ゲームオーバー）に戻せない。
    // 戻せると計測が止まったまま続行でき、40LINEのベストが0分00秒00で保存されてしまう。
    if (isTimedMode() && (G.timedDone || G.over)) return;
    const s = G.history.pop();
    G.grid = s.grid; G.active = s.active; G.hold = s.hold; G.canHold = s.canHold;
    G.bag = s.bag; G.queue = s.queue;
    G.lines = s.lines; G.pieces = s.pieces; G.pcs = s.pcs; G.tspins = s.tspins; G.cycles = s.cycles;
    G.lastRotation = s.lastRotation; G.lastKick = s.lastKick; G.lastClearLabel = s.lastClearLabel;
    G.stepIndex = s.stepIndex; G.mistake = s.mistake; G.over = s.over;
    if (s.score !== undefined) { G.score = s.score; G.combo = s.combo; G.b2b = s.b2b; }
    if (lstIsBattle() && s.lst) G.lst = Object.assign({}, s.lst, { fb: { text: "↩ 1 手戻しました" } }); // 連続・回数も戻す
    if (G.mode === "honeycup" && s.hcTarget !== undefined) {
      G.hcTarget = s.hcTarget; G.hcTargetKey = s.hcTargetKey; G.hcPrefillKey = s.hcPrefillKey; G.hcDone = s.hcDone;
      G.hcBad = s.hcBad || [];
      const hadAuto = tpCancelAuto(); // 完成を取り消したら「自動で次へ」も取り消す
      updateHoneycupStatus();
      // 戻す前の知らせ（ミスの赤い文・「まもなく…」）を残さない
      G.hcMissHint = false;
      flashHint("↩ 一手戻しました" + (hadAuto ? "（自動で次へ進むのは取り消しました）" : "") + "。" +
        (G.hcMiss ? "この回はミスあり（" + G.hcMiss + " 回）のままです。" : ""), false);
    }
    // 戻したミノは出現位置から置き直せるようにする（スナップショットは着地位置で撮られるため、
    // そのままだと置き直せず、重力ONでは即再固定される）。出現位置が塞がっているときだけ元の位置。
    if (G.active && G.mode !== "template") {
      const sp = E.spawnState(G.active.piece);
      if (!E.collide(G.grid, sp.piece, sp.rot, sp.px, sp.py)) G.active = sp;
      G.lastRotation = false;
    }
    if (G.mode === "template") {
      // fsteps は盤面・ミノ・目標をその手の出現状態から作り直す（stale な active/lastRotation を残さない）
      if (tplType() === "fsteps") { setFStep(s.stepIndex); return; }
      computeTarget();
    }
    if (lstIsBattle()) { lstStatus(); lstSyncTarget(); } // 判定と案内を、戻した盤面に合わせる
    render();
  }

  // テンプレ種別: 'steps'(col手順) / 'field'(完成形) / 'fsteps'(テト譜由来の1手ずつ手順)
  function tplType() {
    if (!G.template) return null;
    if (G.template.type === "field") return "field";
    if (G.template.type === "fsteps") return "fsteps";
    return "steps";
  }

  // ===== テンプレ: col(最左列)→px 変換 & 目標算出 =====
  function minLocalCol(piece, rot) {
    const cells = E.PIECES[piece].states[rot];
    let m = 99;
    for (let i = 0; i < cells.length; i++) m = Math.min(m, cells[i][1]);
    return m;
  }
  function stepPlacement(grid, step) {
    const px = step.col - minLocalCol(step.piece, step.rot);
    const py = E.dropY(grid, step.piece, step.rot, px, -2);
    return { rot: step.rot, px: px, py: py };
  }
  function computeTarget() {
    G.targetCells = null; G.targetPlacement = null;
    if (G.mode !== "template" || !G.template) return;
    if (tplType() === "field") return; // field型は computeTarget 不要（盤面全体が目標）
    if (tplType() === "fsteps") {
      const fs = G.template.fsteps;
      if (G.stepIndex < fs.length) G.targetCells = fs[G.stepIndex].cells;
      return;
    }
    if (G.stepIndex >= G.template.steps.length) return;
    const step = G.template.steps[G.stepIndex];
    const pl = stepPlacement(G.grid, step);
    G.targetPlacement = pl;
    G.targetCells = E.absCells(step.piece, step.rot, pl.px, pl.py);
  }

  // fsteps: ステップ i に入る（盤面はテト譜準拠でセットし、その手のミノを出現）
  function setFStep(i) {
    const fs = G.template.fsteps;
    if (!fs || !fs[i] || !Array.isArray(fs[i].ctx)) {
      flashHint("テンプレデータが壊れています（手順を読み込めません）。別のテンプレを選んでください。", true);
      G.mode = "free"; G.template = null; G.over = false; G.active = null;
      G.grid = E.emptyGrid(); render(); return;
    }
    G.stepIndex = i;
    G.grid = fs[i].ctx.map(function (row) { return row.slice(); });
    G.targetCells = fs[i].cells;
    G.mistake = false;
    const st = E.spawnState(fs[i].piece);
    if (E.collide(G.grid, st.piece, st.rot, st.px, st.py)) { G.over = true; G.active = null; render(); return; }
    G.active = st; G.canHold = true; G.lastRotation = false;
    render();
  }

  // field型: 現在の盤面が目標の完成形と一致したか（消去前で比較）
  function fieldMatches() {
    const f = G.template.field;
    if (!f) return false;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const want = !!(f[r] && f[r][c]);
        const got = !!G.grid[r][c];
        if (want !== got) return false;
      }
    }
    return true;
  }
  // field型: 目標外のセルを埋めてしまった＝発散（やり直し推奨）
  function fieldOverflow() {
    const f = G.template.field;
    if (!f) return false;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (G.grid[r][c] && !(f[r] && f[r][c])) return true;
      }
    }
    return false;
  }

  // ===== スポーン =====
  function spawnFromQueue() {
    let piece;
    if (G.mode === "template" && tplType() === "steps") {
      if (G.stepIndex >= G.template.steps.length) { onTemplateComplete(); return; }
      piece = G.template.steps[G.stepIndex].piece;
    } else if (G.mode === "template" && G.template && G.template.queue) {
      // field型・ミノ順指定あり：順に供給し、尽きたらbagへ
      const q = G.template.queue;
      if (G.stepIndex < q.length) piece = q[G.stepIndex];
      else { piece = nextFromBag(); } // 固定列を使い切ったらbagから供給（ensureQueueはqueue型で早期returnするため直接）
    } else {
      ensureQueue(6);
      piece = G.queue.shift();
      ensureQueue(6);
    }
    const st = E.spawnState(piece);
    if (E.collide(G.grid, st.piece, st.rot, st.px, st.py)) {
      // 出現位置で衝突 → トップアウト
      G.over = true; G.active = null; sfx("over"); render(); return;
    }
    G.active = st;
    G.canHold = true;
    G.lastRotation = false; // 出現直後はまだ回転していない
    if (G.mode === "template") computeTarget();
    if (G.mode === "lst") { if (lstIsBattle()) lstStatus(); lstSyncTarget(); } // LST積み: 置く場所の表示とヒントを、出たミノに合わせる
    render();
  }

  // ===== 操作 =====
  function tryMove(dx, dy) {
    startTimerIfNeeded(); // タイムアタックは最初の操作で計測開始
    if (!G.active || G.over) return false;
    const a = G.active;
    if (!E.collide(G.grid, a.piece, a.rot, a.px + dx, a.py + dy)) {
      a.px += dx; a.py += dy;
      G.lastRotation = false; // 平行移動したので「直前=回転」を解除（T-spin判定用）
      // フィネスの横移動はセル単位でなく「押下1回=1アクション」で数える（DASは1回）。
      // 計数は離散押下点（pressMove / パッド方向確定 / タッチ左右）で行うため、ここでは数えない。
      if (dy > 0 && G.mode === "finesse") G._finSoft = true; // ソフトドロップを使った印（ミス診断を控えめにするため。記録のみ）
      if (dx && G.das) dasNoteMove(dx); // DAS練習: ②が最初に壁の向きへ動いた時刻を控える（記録のみ）
      render(); return true;
    }
    return false;
  }
  function tryRotate(dir) {
    startTimerIfNeeded();
    if (!G.active || G.over) return;
    const res = E.rotate(G.grid, G.active, dir);
    if (res) {
      G.active.rot = res.rot; G.active.px = res.px; G.active.py = res.py;
      G.lastRotation = true; G.lastKick = res.kick;
      if (G.mode === "finesse") { G.finesseInputs++; finLogRot(dir > 0 ? "CW" : "CCW"); } // 回転1回=1操作
      sfx("rotate");
      render();
    }
  }
  function tryRotate180() {
    startTimerIfNeeded();
    if (!G.active || G.over) return;
    const res = E.rotate180(G.grid, G.active); // PPT2準拠の単発180°回転
    if (res) {
      G.active.rot = res.rot; G.active.px = res.px; G.active.py = res.py;
      G.lastRotation = true; G.lastKick = res.kick;
      if (G.mode === "finesse") { G.finesseInputs++; finLogRot("180"); } // 回転1回=1操作
      sfx("rotate");
      render();
    }
  }
  function softDrop() { if (!tryMove(0, 1) && settings.gravity) {/*lock handled by gravity*/} }
  // ミノのいずれかのセルの真上（同じ列の上方）に固定ブロックがあるか＝真上からは落とせない位置か
  function pieceRoofed(a) {
    const cells = E.absCells(a.piece, a.rot, a.px, a.py);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i][1];
      for (let r = cells[i][0] - 1; r >= 0; r--) if (G.grid[r] && G.grid[r][c]) return true;
    }
    return false;
  }
  function hardDrop() {
    startTimerIfNeeded();
    if (!G.active || G.over) return;
    const a = G.active;
    // ハードドロップは「設置」操作。直前の回転(lastRotation)はT-Spin判定のため保持する。
    // 落下距離で一律に消すと、浮いた状態から決めるTST/T-Spinトリプル系が検出されなくなる
    // （T-Spinは3-cornerルールで最終位置にて判定する）。
    // ただし「空中で回してそのまま真下に落としただけ」（着地点の真上がすべて空＝回転なしでも
    // 落とせる場所）は回転入れではないので解除する。壁際に縦で置いたTがMini扱いになるのを防ぐ。
    const y0 = a.py;
    a.py = E.dropY(G.grid, a.piece, a.rot, a.px, a.py);
    if (a.py !== y0 && G.lastRotation && !pieceRoofed(a)) G.lastRotation = false;
    sfx("drop");
    lockPiece();
  }
  function holdPiece() {
    // 手順型(steps/fsteps)・ミノ順固定field型ではホールド無効（決め打ちのため）
    const lockedOrder = (G.mode === "template") &&
      (tplType() === "steps" || tplType() === "fsteps" || (G.template && G.template.queue));
    // DAS練習: 出題の 2 個を順に置く練習なので、ホールドは使わない
    if (G.mode === "dasdrill") { dasSay("DAS練習ではホールドを使いません。"); return; }
    startTimerIfNeeded();
    // LST積みでは「1 ミノにつき 1 回」の制限を掛けない（置き間違いは固定されないので、何度入れ替えても得をしない。
    // 制限があると、置けるミノを自分でホールドしたあと「置けないミノが出たのに入れ替えられない」状態になる）
    if (!G.active || G.over || (!G.canHold && (G.mode !== "lst" || lstIsBattle())) || lockedOrder) return; // 実戦（レベル4）は 1 ミノにつき 1 回
    // LST積み: ホールドはレベル3（ランダム順）だけ。レベル1・2は決まった順に置く練習なので使わない
    if (G.mode === "lst" && LSTS.level < 3) {
      if (G.lst) { G.lst.fb = { text: "このレベルではホールドを使いません（レベル3で使えます）" }; lstHint(); }
      return;
    }
    if (G.mode !== "lst" || lstIsBattle()) pushHistory(); // LST積み（レベル1〜3）は「戻す」を使わないので履歴を残さない
    const cur = G.active.piece;
    let synced = false;
    if (lstIsBattle()) {
      // 実戦: 「ホールドへ」の案内どおりなら、点線で見せた置き場所を、出てきたミノの置き場所にそのまま使う（計算し直すと枠が動くことがある）
      const pl = G.lstB && G.lstB.plan;
      G.lst = Object.assign({}, G.lst, { next: (pl && pl.act === "hold") ? Object.assign({}, pl, { act: "place" }) : null });
    }
    if (G.hold == null) {
      G.hold = cur;
      // 実戦: 直前の ✓／✗ を先に消す（次のミノを出すときに判定と案内を作るので、あとでもう 1 回作らずに済む）
      if (lstIsBattle()) { G.lst = Object.assign({}, G.lst, { fb: null }); synced = true; }
      lstHoldSpawn = true;   // 出現の処理の間は canHold=true になるので、実戦の案内に「もうホールドは使えない」と伝える
      try { spawnFromQueue(); } finally { lstHoldSpawn = false; } // ネクストから次を出す（canHold=true に戻る）
    } else {
      const swap = G.hold; G.hold = cur;
      const st = E.spawnState(swap);
      if (E.collide(G.grid, st.piece, st.rot, st.px, st.py)) { G.over = true; G.active = null; }
      else G.active = st;
    }
    G.canHold = false;       // 次に固定するまでホールド不可
    sfx("hold");
    // LST積み: 入れ替えで出たミノに、置く場所の表示とヒントを合わせる（直前の ✓／✗ は消す）
    if (G.mode === "lst") {
      // 実戦で空のホールドへ入れたときは、盤面の判定は済んでいる。文だけ作り直す（「ホールドへ」→「もうホールドできない」）
      if (synced && lstIsBattle() && !G.over) lstBattleHint();
      else { if (G.lst) G.lst = Object.assign({}, G.lst, { fb: null }); lstSyncTarget(); }
    }
    render();
  }

  // T-spin種別＋消去ライン数 → 表示ラベル
  function clearLabel(spin, lines) {
    const nm = ["", "シングル", "ダブル", "トリプル", "テトリス"][lines] || "";
    if (spin === "full") {
      return "T-Spin" + (lines ? " " + nm : "");
    }
    if (spin === "mini") {
      return "T-Spin Mini" + (lines ? " " + nm : "");
    }
    if (lines === 4) return "テトリス";
    if (lines > 0) return nm; // 通常消去
    return "";
  }

  function lockPiece() {
    if (G.mode === "finesse") { handleFinesseLock(); return; }
    if (G.mode === "honeycup") { handleHoneycupLock(); return; }
    if (G.mode === "lst" && !lstIsBattle()) { handleLstLock(); return; } // 実戦（レベル4）はフリーと同じ固定（下の共通処理）
    if (G.mode === "dasdrill") { handleDasLock(); return; }
    const a = G.active;
    pushHistory();
    // T-spin 判定（固定前の盤面で。Tの隅セルはT自身が占めないため pre-lock で正しい）
    let spin = "none";
    if (a.piece === "T" && G.lastRotation) {
      spin = E.tSpinType(G.grid, a, G.lastKick);
    }
    G._pendingSpin = spin;

    // fsteps型: 1手ずつ目標位置に置く（盤面はテト譜準拠で進む）
    if (G.mode === "template" && tplType() === "fsteps") {
      const got = E.cellKey(E.absCells(a.piece, a.rot, a.px, a.py));
      const want = E.cellKey(G.targetCells);
      if (got !== want) {
        G.history.pop(); // この試行のスナップショットは破棄
        G.mistake = true;
        flashHint("手順と違う位置です。回転/移動/スピンで黄色の目標に合わせて置こう。", true);
        setFStep(G.stepIndex); // 盤面と現ミノをリセットして再挑戦
        return;
      }
      G.mistake = false;
      G.pieces++;
      if (spin !== "none") G.tspins++;
      // この手で消えるライン数を実盤面で算出（テト譜手順でもライン/PCを正しく集計）
      const tmp = E.cloneGrid(G.grid);
      E.lock(tmp, a.piece, a.rot, a.px, a.py);
      const cl = E.clearLines(tmp);
      G.lastClearLabel = clearLabel(spin, cl.cleared);
      let msg = G.lastClearLabel ? G.lastClearLabel + "！" : "";
      if (cl.cleared > 0) G.lines += cl.cleared;
      const fs = G.template.fsteps;
      if (G.stepIndex + 1 >= fs.length) {
        if (Array.isArray(G.template.finalField)) {
          G.grid = G.template.finalField.map(function (row) { return row.slice(); });
        }
        const empty = G.grid.every(function (row) { return row.every(function (c) { return !c; }); });
        clearSfx(spin, cl.cleared, empty);
        if (empty && cl.cleared > 0) { G.pcs++; msg = (msg ? msg + " " : "") + "パーフェクトクリア！🎉"; }
        G.active = null; G.targetCells = null;
        onTemplateComplete(msg);
        return;
      }
      clearSfx(spin, cl.cleared, false);
      if (msg) flashHint(msg, false);
      setFStep(G.stepIndex + 1);
      return;
    }

    // field型: 自由に組ませ、完成形と一致したら成功
    if (G.mode === "template" && tplType() === "field") {
      E.lock(G.grid, a.piece, a.rot, a.px, a.py);
      G.stepIndex++; G.pieces++;
      if (spin !== "none") { G.tspins++; }
      // 通し練習：フリーと同じ（7-bag生成＋標準ライン消去）。巡の形が完成したら次の巡へ。
      if (chainActive()) {
        const wasComplete = fieldMatches();           // 消去前に「この巡の形が完成したか」を判定
        const cl = E.clearLines(G.grid); G.grid = cl.grid; // フリーと同じライン消去
        let msg = clearLabel(spin, cl.cleared);
        if (cl.cleared > 0) { G.lines += cl.cleared; if (boardEmpty()) { G.pcs++; msg = (msg ? msg + " " : "") + "パーフェクトクリア！🎉"; } }
        clearSfx(spin, cl.cleared, boardEmpty());
        G.active = null;
        if (wasComplete) { // 完成 → 次の巡へ（盤面・バッグ・ホールド持ち越し）
          flashHint((msg ? msg + " " : "") + "▶ 次の巡へ", false);
          G.chain.stage = (G.chain.stage || 1) + 1; startContinuousCycle(); return;
        }
        flashHint((msg ? msg + " " : "") + setupHintText(G.template), false); // P情報を常に持続表示（消去時は併記）
        spawnFromQueue(); render(); return;
      }
      G.lastClearLabel = clearLabel(spin, 0);
      const lead = G.lastClearLabel ? G.lastClearLabel + "！" : "";
      G.active = null;
      if (fieldMatches()) { onFieldComplete(spin); return; }
      if (fieldOverflow()) {
        if (G.template && G.template.setup) G.attemptMistake = true; // 暗記モード：ミスありは昇格させない
        flashHint("目標の形からはみ出しました。↩Undoでやり直すか、リセットを。", true);
      } else if (lead) flashHint(lead, false);
      else if (isSetup()) flashHint(setupHintText(G.template), false);
      spawnFromQueue();
      render();
      return;
    }

    // テンプレ正誤判定（手順型 steps）。誤配置は盤面に固定せずやり直し（盤面破損・ヒントズレを防ぐ）。
    if (G.mode === "template" && G.targetCells) {
      const got = E.cellKey(E.absCells(a.piece, a.rot, a.px, a.py));
      const want = E.cellKey(G.targetCells);
      if (got !== want) {
        G.history.pop(); // この試行のスナップショットは破棄（盤面を汚さない）
        G.mistake = true;
        flashHint("置き方が目標と違います。回転/移動で黄色の目標に合わせて置き直そう。", true);
        spawnFromQueue(); // 同じ手のミノを出し直す（誤配置は盤面に固定しない）
        return;
      }
      G.mistake = false;
    }
    E.lock(G.grid, a.piece, a.rot, a.px, a.py);
    if (G.mode === "template") G.stepIndex++;
    afterLockCommon();
  }

  function afterLockCommon() {
    const lockedPiece = G.active ? G.active.piece : null; // LST 実戦の判定用（このあと G.active は空になる）
    G.pieces++;
    const spin = G._pendingSpin || "none";
    // 盤面エディタ中（保存先指定あり）はライン消去しない＝組んだ形をそのまま保存できる
    const cl = G.buildSlot ? { grid: G.grid, cleared: 0 } : E.clearLines(G.grid);
    G.grid = cl.grid;
    // クリア種別ラベル（T-spin / 通常）。PC・テンプレ完了の文言で上書きされないよう1メッセージに統合。
    G.lastClearLabel = clearLabel(spin, cl.cleared);
    if (spin !== "none") { G.tspins++; }
    let msg = G.lastClearLabel ? G.lastClearLabel + "！" : "";
    let emptyAfter = false;
    if (cl.cleared > 0) {
      G.lines += cl.cleared;
      emptyAfter = G.grid.every(function (row) { return row.every(function (c) { return !c; }); });
      if (emptyAfter) { G.pcs++; msg = (msg ? msg + " " : "") + "パーフェクトクリア！🎉"; }
    }
    if (G.mode === "ultra") ultraAddScore(spin, cl.cleared, cl.cleared > 0 && boardEmpty()); // スコア加算
    clearSfx(spin, cl.cleared, boardEmpty());
    G.active = null;
    // 次へ
    if (G.mode === "template") {
      if (G.stepIndex >= G.template.steps.length) { onTemplateComplete(msg); return; }
      if (msg) flashHint(msg, false);
      spawnFromQueue();
    } else {
      // 40LINEスプリント: 目標ライン到達でタイム計測終了（凍結）
      if (G.mode === "sprint" && G.lines >= (G.sprintGoal || SPRINT_GOAL)) { finishSprint(); return; }
      if (msg) flashHint(msg, false);
      if (lstIsBattle()) lstBattleAfterLock(lockedPiece, spin, cl.cleared); // 連続・回数を数える（結果の文は次のミノの案内と一緒に出す）
      spawnFromQueue();
      if (lstIsBattle() && G.over) { lstStatus(); lstSyncTarget(); render(); } // 積み上がり: 出せなかったことを知らせる
    }
  }

  function boardEmpty() {
    return G.grid.every(function (row) { return row.every(function (c) { return !c; }); });
  }
  // 1巡完了 → 反復ONなら次の巡へ継続。PCで盤面が空ならそのまま続行、残りがあれば盤面をクリアして仕切り直し。
  function advanceCycle(lead) {
    G.active = null; G.targetCells = null;
    if (!settings.autoRepeat) {
      flashHint((lead ? lead + " " : "") + "完了！ リセット(R)でもう一度。（反復ONで自動継続）", false);
      render();
      return;
    }
    G.cycles = (G.cycles || 0) + 1;
    // 収録セットアップ(前巡スタックあり)は毎巡その土台から再開。それ以外はPC以外なら盤面クリア。
    if (G.template && G.template.prefill) { G.grid = E.emptyGrid(); applyTemplatePrefill(); }
    else if (!boardEmpty()) G.grid = E.emptyGrid(); // PCでない完了は次の反復のため盤面をクリア
    G.stepIndex = 0; G.mistake = false; G.lastRotation = false; G.canHold = true; G.hold = null;
    G.setupTiling = null; G.setupPInfo = null;
    G.invalidForm = !!(G.template && G.template.setup && tplType() === "field" && G.template.status && G.template.status !== "valid");
    const judgeP = !chainActive() && G.template && G.template.setup && tplType() === "field" && !!G.template.field && G.template.status === "valid";
    if (judgeP || G.invalidForm) { G.bag = []; G.queue = []; ensureQueue(6); }
    else if (G.template && G.template.setup) feedGuideBag(); // 反復時もガイド順を再供給（必ず組める）
    flashHint((lead ? lead + " " : "") + "▶ " + G.cycles + "巡目！", false);
    if (tplType() === "fsteps") { setFStep(0); return; }
    spawnFromQueue();
    if (judgeP) {
      const peekBag = (G.active ? [G.active.piece] : []).concat(G.queue.slice(0, 6));
      const pick = pickCycleTiling(G.template, peekBag);
      if (pick) { G.setupTiling = pick.tiling; G.setupPInfo = pick; }
      else feedGuideBag();
    }
    render();
  }
  function onTemplateComplete(lead) {
    // steps / fsteps: ライン消去は afterLockCommon / fsteps側で実施済。ここで次の巡へ。
    advanceCycle(lead || "テンプレ完了！🎉");
  }
  function onFieldComplete(spin) {
    // 完成形を組めた → ここで実際にライン消去（基本機能を練習でも反映。PCなら盤面が空に）。
    const cl = E.clearLines(G.grid);
    G.grid = cl.grid;
    clearSfx(spin, cl.cleared, boardEmpty());
    let lead;
    if (cl.cleared > 0) {
      G.lines += cl.cleared;
      lead = clearLabel(spin, cl.cleared);
      if (boardEmpty()) { G.pcs++; lead = (lead ? lead + " " : "") + "パーフェクトクリア！🎉"; }
    } else {
      lead = clearLabel(spin, 0);
    }
    lead = (lead ? lead + " " : "") + "完成！🎉";
    if (G.template && G.template.setup) {
      try {
        const wasDrill = G.drill;
        const justMastered = recordSetupClear(G.template);
        // 通し練習中：次の巡（別の形）へ自動で進む
        if (chainActive()) { flashHint(lead, false); G.chain.stage = (G.chain.stage || 1) + 1; startContinuousCycle(); return; }
        if (wasDrill && justMastered) { flashHint(lead + " ★この形をマスター！次の弱点へ →", false); startDrill(); return; }
        if (justMastered) lead += " ★マスター達成！";
      } catch (e) { /* 習熟記録の失敗でゲーム進行は止めない */ }
    }
    advanceCycle(lead);
  }

  // ===== モード初期化 =====
  function resetCommon() {
    G.grid = E.emptyGrid(); G.active = null; G.hold = null; G.canHold = true;
    G.bag = []; G.queue = []; G.history = [];
    G.lines = 0; G.pieces = 0; G.pcs = 0; G.tspins = 0; G.cycles = 0; G.over = false;
    G.lastRotation = false; G.lastKick = 0; G.lastClearLabel = ""; G._pendingSpin = "none";
    G.stepIndex = 0; G.mistake = false; G.targetCells = null;
    G.buildSlot = null;
    G.finesseInputs = 0; G.finessePieces = 0; G.finessePerfect = 0; G.finesseAttempts = 0; G._finPiece = null;
    G.finesseTimed = false; G.timerStart = null; G.timedDone = false; G.sprintGoal = SPRINT_GOAL; // タイムアタック状態
    G.finished = false; // 正常終了（完走・時間切れ）。盤面の表示を「ゲームオーバー」と分ける
    G._finFeedback = null; // 最適化: 直前の正誤メッセージ（問題文の先頭に付けて残す）
    // 最適化（通常）: 初回正解数／出題数、入力の記録、出題の状態（一巡・再出題）
    G.finFirstOk = 0; G.finAsked = 0;
    G._finLog = []; G._finSoft = false; G._finDirty = false; G._finT0 = 0;
    G._finId = null; G._finFirstTry = true; G._finSeq = 0; G._finRound = null; G._finRetryQ = [];
    G.score = 0; G.combo = -1; G.b2b = false; // Ultraスコア状態（REN/Back-to-Back）
    G.hcTarget = null; G.hcTargetKey = null; G.hcPrefillKey = null; G.hcDone = false; // はちみつ砲練習状態
    // テンプレ練習（v83）: ミノの出し方・ミス・計測。モードを替えたら「自動で次へ」の予約も取り消す
    G.hcExact = false; G.hcNeed = 0; G.hcAn = null; G.hcKey = ""; G.hcMiss = 0; G.hcDirty = false; G.hcBad = []; G.hcT0 = 0;
    G.hcCounted = false; G.hcRecorded = false;
    tpCancelAuto();
    G.lst = null; // LST積み∞（v84）の進行状態。startLst で作る
    G.lstAlt = null; G.lstFill = null; G.lstBad = null; G.lstB = null; // LST 実戦（v86）: ホールド後の置き場所・足りないマス・崩れたマス・判定
    lstPlanStop(); lstHoldCue(false); // LST 実戦の案内（v87）: 計算の続きとホールド欄の強調を残さない
    G.das = null; // DAS練習（v85）の進行状態。startDasDrill で作る
    setTa(""); // ライブ表示クリア（フリー/テンプレ等では非表示。各モード開始時に再設定）
    clearHeld();
    // リマップ取得モードが残っていると入力が吸われ続けるので解除
    captureKeyAction = null; capturePadAction = null;
  }
  function startFree() {
    if (G.chain) G.chain.on = false;
    G.mode = "free"; resetCommon();
    ensureQueue(6); spawnFromQueue();
    modeLabel.textContent = "フリー";
    flashHint("自由に積めます。←→移動 / ↑(X)右回転 Z左回転 / Space=ハードドロップ / Shift(C)=ホールド / ↩Undo", false);
    render();
  }
  function startTemplate(id) {
    const t = findTemplate(id);
    if (!t) return;
    // 通し練習からの呼び出し(pendingChainBagあり)ならチェーン継続。手動選択ならチェーン解除。
    const fromChain = !!pendingChainBag;
    if (!fromChain && G.chain) G.chain.on = false;
    if (t.info) { // 知識ノート（盤面なし）
      G.mode = "free"; G.buildSlot = null;
      flashHint("【" + t.name + "】" + t.desc + "（知識ノート：盤面データなし）", false);
      return;
    }
    G.buildSlot = null;
    if ((t.type === "field") && !t.field) { enterBuildMode(t); return; } // 未設定 → 盤面エディタ
    G.mode = "template"; G.template = t; resetCommon();
    G.drill = false;
    if (pendingChainBag) { pendingChainBag = null; } // 旧:固定供給。現在はガイド順供給(feedGuideBag)に統一
    applyTemplatePrefill();
    G.setupTiling = null; G.setupPInfo = null; G.hcAnalysis = null;
    // 無効/未検証パターンは練習候補外（判定・背景ガイドなし）。validのみP判定を有効化。
    G.invalidForm = !!(t.setup && t.type === "field" && t.status && t.status !== "valid");
    const judgeP = !chainActive() && t.setup && t.type === "field" && !!t.field && t.status === "valid";
    if (judgeP || G.invalidForm) { G.bag = []; G.queue = []; ensureQueue(6); } // validは判定用ランダム、invalidは通常ランダム
    else feedGuideBag(); // それ以外（未検証でないvalid設定で判定不可など）はガイド順を供給
    if (t.setup) {
      G.hintLevel = clampHint(masteryOf(t.id).lvl);
      G.hintShownAt = (typeof performance !== "undefined" ? performance.now() : 0);
      G.attemptMistake = false;
    }
    if (t.type === "fsteps") {
      modeLabel.textContent = "手順: " + t.name;
      flashHint(t.desc + "　黄色の目標位置に1手ずつ置こう（スピン/ tuck もOK・盤面はテト譜準拠）。", false);
      setFStep(0);
      return;
    }
    spawnFromQueue();
    if (judgeP) { // 今のバッグで成立する手順をランダム選択（複数成立ならランダム）。不可ならガイド順へ。
      const peekBag = (G.active ? [G.active.piece] : []).concat(G.queue.slice(0, 6));
      const pick = pickCycleTiling(t, peekBag);
      if (pick) { G.setupTiling = pick.tiling; G.setupPInfo = pick; }
      else feedGuideBag();
    }
    modeLabel.textContent = (t.setup ? (chainActive() ? "通し: " : "暗記: ") : "テンプレ: ") + t.name;
    if (t.setup) {
      if (G.invalidForm) flashHint("⚠ 無効パターン【" + t.name + "】：" + (t.invalidReason || "検証で無効") + " ／ 練習対象外（背景ガイド・判定なし）。", true);
      else flashHint(setupHintText(t), false);
      updateMasteryUI();
    } else {
      const srcNote = t.src ? "（出典: " + t.src + "）" : "";
      const fieldNote = (t.type === "field")
        ? "　うすい色の目標形を組み上げよう（スピン・ホールドOK）。" + srcNote
        : "";
      flashHint(t.desc + fieldNote, false);
    }
    render();
  }
  // 未登録テンプレ枠を埋めるための盤面エディタ（フリー操作で組んで保存）
  function enterBuildMode(t) {
    G.mode = "free"; G.template = null; resetCommon();
    G.buildSlot = t.id; // resetCommon の後に設定（resetCommonでクリアされるため）
    ensureQueue(6); spawnFromQueue();
    modeLabel.textContent = "盤面エディタ: " + t.name + "（未設定）";
    const rec = t.recFumen || recFumenOf(t.id);
    if (rec && $("fumen-text")) {
      $("fumen-text").value = rec;
      flashHint("「" + t.name + "」の推奨テト譜を入力しました（出典: " + (t.src || "Opener DB") + "）。" +
        "右の『手順で登録』または『完成形で登録』で取り込めます。", false);
    } else {
      flashHint("「" + t.name + "」は未登録です。フリーで形を組むか、テト譜を貼って『保存』してください。", false);
    }
    render();
  }
  function resetTemplate() {
    if (G.mode !== "template" || !G.template) return;
    resetCommon();
    applyTemplatePrefill();
    G.setupTiling = null; G.setupPInfo = null;
    G.invalidForm = !!(G.template.setup && tplType() === "field" && G.template.status && G.template.status !== "valid");
    const judgeP = !chainActive() && G.template.setup && tplType() === "field" && !!G.template.field && G.template.status === "valid";
    if (chainActive()) {
      // 通し練習中のリセット：この巡を最初からやり直し（土台＋フリー同様の7-bag）
      G.bag = []; G.queue = []; ensureQueue(6);
    } else if (judgeP) {
      G.bag = []; G.queue = []; ensureQueue(6); // リセットで新しいバッグ＝別のPを引ける
    } else {
      feedGuideBag(); // 個別の収録セットアップは同じガイド順のミノを再供給（必ず組み直せる）
    }
    if (G.template.setup) {
      G.hintShownAt = (typeof performance !== "undefined" ? performance.now() : 0);
      G.attemptMistake = false;
    }
    if (tplType() === "fsteps") { setFStep(0); return; }
    if ((tplType() === "field") && !G.template.field) return;
    spawnFromQueue();
    if (judgeP) {
      const peekBag = (G.active ? [G.active.piece] : []).concat(G.queue.slice(0, 6));
      const pick = pickCycleTiling(G.template, peekBag);
      if (pick) { G.setupTiling = pick.tiling; G.setupPInfo = pick; }
      else feedGuideBag();
    }
    render();
  }
  // ===== タイムアタック（40LINEスプリント / 最適化20秒） =====
  // 共通タイマー: 最初のプレイ操作(tryMove/tryRotate/hardDrop/holdPiece)で計測開始。
  // inputLoop が毎フレーム表示更新と20秒終了判定を行う。
  const SPRINT_GOAL = 40;
  const OPT20_MS = 20000;
  const ULTRA_MS = 180000; // Ultra = 3分スコアアタック（PPT2準拠）
  // 時間表記は「○分○○秒○○」（秒・センチ秒は2桁ゼロ詰め）。
  function fmtTime(ms) {
    if (ms == null || ms < 0) ms = 0;
    const totalCs = Math.floor(ms / 10);
    const cs = totalCs % 100;
    const totalSec = Math.floor(totalCs / 100);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60);
    const p2 = function (n) { return String(n).padStart(2, "0"); };
    return m + "分" + p2(s) + "秒" + p2(cs);
  }
  function startTimerIfNeeded() {
    // テンプレ練習: 最初の操作の時刻を覚える（完成までの時間の記録用。表示や動きには使わない）
    if (G.mode === "honeycup") { if (!G.hcT0 && !G.hcDone) G.hcT0 = performance.now(); return; }
    // DAS練習: ①の最初の操作の時刻を覚える（「2 個の合計時間」の表示用。動きには使わない）
    if (G.mode === "dasdrill") { const D = G.das; if (D && D.phase === 1 && D.t0 == null && G.active) D.t0 = dasT(); return; }
    if (G.timedDone) return;
    if (G.mode === "sprint" || G.mode === "ultra" || (G.mode === "finesse" && G.finesseTimed)) {
      if (G.timerStart == null) G.timerStart = (typeof performance !== "undefined" ? performance.now() : 0);
    }
  }
  function bestKey(mode) { return mode === "sprint" ? "tt_sprint_best_ms" : mode === "ultra" ? "tt_ultra_best_n" : "tt_opt20_best_n"; }
  function lastKey(mode) { return mode === "sprint" ? "tt_sprint_last_ms" : mode === "ultra" ? "tt_ultra_last_n" : "tt_opt20_last_n"; }
  // 記録の読込。壊れた値と、40LINEの 0 以下のタイム（旧版の不具合で保存され得た 0分00秒00）は「記録なし」扱い。
  function recValue(mode, v) {
    if (v == null) return null;
    const n = Number(v);
    if (!isFinite(n) || (mode === "sprint" && n <= 0)) return null;
    return n;
  }
  function loadBest(mode) { try { return recValue(mode, localStorage.getItem(bestKey(mode))); } catch (e) { return null; } }
  function saveBest(mode, val) { try { localStorage.setItem(bestKey(mode), String(val)); } catch (e) {} }
  function loadLast(mode) { try { return recValue(mode, localStorage.getItem(lastKey(mode))); } catch (e) { return null; } }
  function saveLast(mode, val) { try { localStorage.setItem(lastKey(mode), String(val)); } catch (e) {} }
  // 記録の表示文字列（前回＝最新, ベスト）。値が無ければ "—"。
  function sprintRecLine() {
    const last = loadLast("sprint"), best = loadBest("sprint");
    return "前回 " + (last != null ? fmtTime(last) : "—") + " ／ ベスト " + (best != null ? fmtTime(best) : "—");
  }
  function opt20RecLine() {
    const last = loadLast("opt20"), best = loadBest("opt20");
    return "前回 " + (last != null ? last + "問" : "—") + " ／ ベスト " + (best != null ? best + "問" : "—");
  }
  function ultraRecLine() {
    const last = loadLast("ultra"), best = loadBest("ultra");
    return "前回 " + (last != null ? last + "点" : "—") + " ／ ベスト " + (best != null ? best + "点" : "—");
  }

  // 40LINE スプリント（ぷよテト風: 40ライン消去までのタイム計測）。フリー同様7-bag＋通常消去。
  // ライブ表示の整形（幅が変わらないよう space-pad＋等幅。盤面下の #ta-time に出す）。
  function padL(s, n) { s = String(s); return s.length >= n ? s : " ".repeat(n - s.length) + s; }
  function startSprint() {
    if (G.chain) G.chain.on = false;
    G.mode = "sprint"; G.template = null; resetCommon();
    G.sprintGoal = SPRINT_GOAL;
    ensureQueue(6); spawnFromQueue();
    modeLabel.textContent = "40LINE スプリント";
    setTa("⏱ " + fmtTime(0) + "  残り" + padL(SPRINT_GOAL, 2));
    flashHint("40ライン消すまでのタイムを計測。最初のミノを動かすと計測開始、ハードドロップで素早く積もう。　" + sprintRecLine(), false);
    render();
  }
  function finishSprint() {
    const now = (typeof performance !== "undefined" ? performance.now() : 0);
    const ms = G.timerStart != null ? (now - G.timerStart) : 0;
    G.timedDone = true; G.finished = true; G.active = null; G.over = true; G.targetCells = null;
    if (!(G.timerStart != null && ms > 0)) {
      // 計測されていない完走は記録しない（0分00秒00 をベストに残さない）
      sfx("perfect"); setTa("🏁 計測なし");
      flashHint("🏁 40ライン クリア（タイムは計測されていません）。リセット(R)でもう一度。", false);
      render(); return;
    }
    const prev = loadBest("sprint");
    const newRec = (prev == null || ms < prev);
    saveLast("sprint", ms);            // 最新記録は毎回保存
    if (newRec) saveBest("sprint", ms); // ベストは更新時のみ
    sfx("perfect");
    setTa("🏁 " + fmtTime(ms));
    flashHint("🏁 40ライン クリア！ 今回 " + fmtTime(ms) + (newRec ? "　🎉NEW RECORD！" : "") + "　／ ベスト " + fmtTime(loadBest("sprint")) + "　リセット(R)でもう一度。", false);
    render();
  }

  // Ultra（3分スコアアタック・PPT2準拠）。フリー同様7-bag＋通常消去。スコアはafterLockCommonで加算。
  function startUltra() {
    if (G.chain) G.chain.on = false;
    G.mode = "ultra"; G.template = null; resetCommon();
    ensureQueue(6); spawnFromQueue();
    modeLabel.textContent = "Ultra 3分スコアアタック";
    setTa("⏱ 残り" + fmtTime(ULTRA_MS) + "  スコア" + padL(0, 6));
    flashHint("3分間でスコアを稼ごう（テトリス・T-Spin・REN・B2B・パーフェクトクリアで高得点）。最初のミノを動かすと計測開始。　" + ultraRecLine(), false);
    render();
  }
  function finishUltra() {
    G.timedDone = true; G.finished = true; G.active = null; G.over = true; G.targetCells = null;
    const n = G.score || 0;
    const prev = loadBest("ultra");
    const newRec = (prev == null || n > prev);
    saveLast("ultra", n);
    if (newRec) saveBest("ultra", n);
    sfx("perfect");
    setTa("⏱ 終了  スコア " + n);
    flashHint("⏱ 3分終了！ 今回 " + n + " 点 / " + G.lines + " ライン" + (newRec ? "　🎉NEW RECORD！" : "") + "　／ ベスト " + loadBest("ultra") + " 点　リセット(R)でもう一度。", false);
    render();
  }
  // Ultraのスコア加算（ガイドライン準拠の簡易版: 消去/スピン/B2B/REN/PC）。afterLockCommonから ultra時のみ呼ぶ。
  function ultraAddScore(spin, lines, isPC) {
    let base;
    if (spin === "full") base = (lines === 0 ? 400 : lines === 1 ? 800 : lines === 2 ? 1200 : 1600);
    else if (spin === "mini") base = (lines === 0 ? 100 : lines === 1 ? 200 : 400);
    else base = ([0, 100, 300, 500, 800][lines] || 0);
    const difficult = (lines === 4) || ((spin === "full" || spin === "mini") && lines > 0);
    let pts = base;
    if (lines > 0 && difficult && G.b2b) pts = Math.floor(base * 1.5); // Back-to-Back ×1.5
    if (lines > 0) { G.combo = (G.combo < 0 ? 0 : G.combo + 1); if (G.combo > 0) pts += 50 * G.combo; } // REN
    else { G.combo = -1; }
    if (isPC) pts += (lines === 1 ? 800 : lines === 2 ? 1200 : lines === 3 ? 1800 : 2000); // パーフェクトクリア
    G.score = (G.score || 0) + pts;
    if (lines > 0) G.b2b = difficult;
  }

  // 最適化20秒（20秒で何問正解できるか）。最適化モードの時間制限版。
  function startFinesse20() {
    if (G.chain) G.chain.on = false;
    G.mode = "finesse"; G.template = null; resetCommon();
    G.finesseTimed = true;
    // 開始案内は最初の問題文の先頭に付ける（以前は案内が問題文を上書きし、1問目の最適手が読めなかった）
    G._finFeedback = { text: "20秒で何問正解できるか！最初のミノを動かすと計測開始。" + opt20RecLine(), bad: false };
    newFinesseTarget(); // 目標と最適手ヒントを設定（updateFinesseStatus）
    modeLabel.textContent = "最適化 20秒チャレンジ";
    setTa("⏱ 残り" + padL((OPT20_MS / 1000).toFixed(1), 4) + "秒  正解 0");
  }
  function finishFinesse20() {
    G.timedDone = true; G.finished = true; G.active = null; G.over = true; G.targetCells = null;
    const n = G.finessePerfect, miss = Math.max(0, G.finesseAttempts - G.finessePerfect);
    const prev = loadBest("opt20");
    const newRec = (prev == null || n > prev);
    saveLast("opt20", n);             // 最新記録は毎回保存
    if (newRec) saveBest("opt20", n); // ベストは更新時のみ
    sfx("perfect");
    setTa("⏱ 終了  正解 " + n + " 問");
    flashHint("⏱ 20秒終了！ 今回 正解 " + n + " 問 / ミス " + miss + (newRec ? "　🎉NEW RECORD！" : "") + "　／ ベスト " + loadBest("opt20") + "問　リセット(R)でもう一度。", false);
    render();
  }
  // inputLoop から毎フレーム: ライブ表示更新＋20秒終了判定（modeLabel は固定、#ta-time のみ更新）
  function updateTimedDisplay(now) {
    if (G.timedDone) return;
    // タイムアタック中にゲームオーバー（天井で詰み）→ タイマーを止めて表示を消す。
    // 正常終了は finish* で timedDone=true 済みのため上の return で抜け、ここは通らない。
    if (G.over) {
      G.timedDone = true; G.timerStart = null; setTa("");
      flashHint("ゲームオーバー。リセット(R / ＋ボタン)でもう一度。", true);
      return;
    }
    if (G.mode === "sprint") {
      const ms = G.timerStart != null ? (now - G.timerStart) : 0;
      const left = Math.max(0, (G.sprintGoal || SPRINT_GOAL) - G.lines);
      setTa("⏱ " + fmtTime(ms) + "  残り" + padL(left, 2));
    } else if (G.mode === "ultra") {
      const elapsed = G.timerStart != null ? (now - G.timerStart) : 0;
      const remain = Math.max(0, ULTRA_MS - elapsed);
      setTa("⏱ 残り" + fmtTime(remain) + "  スコア" + padL(G.score || 0, 6));
      if (G.timerStart != null && elapsed >= ULTRA_MS) finishUltra();
    } else if (G.mode === "finesse" && G.finesseTimed) {
      const elapsed = G.timerStart != null ? (now - G.timerStart) : 0;
      const remain = Math.max(0, OPT20_MS - elapsed);
      setTa("⏱ 残り" + padL((remain / 1000).toFixed(1), 4) + "秒  正解 " + G.finessePerfect);
      if (G.timerStart != null && elapsed >= OPT20_MS) finishFinesse20();
    }
  }

  // ===== フィネス練習（データ駆動・全7ミノ・最少入力 / DAS=1アクション） =====
  // 出典: js/finesse.js の window.TT_FINESSE（shiwehi.com 各ミノ最適化 + Ｏミノ）。
  // 行動の数え方: ←/→ の「押下1回」＝1アクション（DAS長押しも1回）・回転1回=1アクション・
  // ハードドロップは数えない。計数は離散押下点（pressMove / パッド方向確定 / タッチ左右）と
  // tryRotate/180 で G.finesseInputs に加算（DASのARR連続は加算しない）。
  // 配置は (orient, leftmost_col) で一意。shape から盤面の目標セルを生成し、設置セルと
  // cellKey 一致で「向き＋位置」を判定する。最適アクション数 = placement.inputs.length。
  const FINESSE_DATA = (window.TT_FINESSE && window.TT_FINESSE.pieces) || {};
  const FIN_INPUT_DISP = {
    TAP_L: "←", TAP_R: "→", DAS_L: "←長押し(壁まで)", DAS_R: "→長押し(壁まで)",
    ROT_CW: "右回転", ROT_CCW: "左回転",
  };
  function finessePieceData(piece) { return FINESSE_DATA[piece] || null; }
  // 実装済み（盤面エンジンに存在し、配置データがある）ミノだけを練習対象にする
  function finesseImplementedPieces() {
    return Object.keys(FINESSE_DATA).filter(function (p) { return E.PIECES[p] && (FINESSE_DATA[p].placements || []).length; });
  }
  function keyForAction(act) {
    const ks = KEYMAP[act] || [];
    if (!ks.length) return "";
    const k = ks[0];
    return (typeof KEY_DISP !== "undefined" && KEY_DISP[k]) || (k.length === 1 ? k.toUpperCase() : k);
  }
  // shape([x=右, y=上] の正規化セル; 空盤面ハードドロップ着地形) + leftmost_col → 盤面セル[[row,col]]。
  // 最下段(y=0)が床(row=ROWS-1)に接地。row = (ROWS-1) - y, col = leftmost_col + x。
  function finesseShapeCells(shape, leftCol) {
    const out = [];
    for (let i = 0; i < shape.length; i++) { out.push([(ROWS - 1) - shape[i][1], leftCol + shape[i][0]]); }
    return out;
  }
  // inputs トークン列を空盤面で抽象実行（DAS=壁まで / TAP=±1 / 回転=エンジンE.rotate）し、
  // ハードドロップ着地形のセルを返す。実ゲームと同じエンジンを使うため「最適手を実行した結果」を
  // 正確に再現でき、実時間DASのrAF間引きにも依存しない。
  function finesseSimulate(piece, inputs) {
    if (!E.PIECES[piece]) return null;
    const g = E.emptyGrid();
    const st = E.spawnState(piece); // {piece, rot, px, py}
    function canMove(dx) { return !E.collide(g, st.piece, st.rot, st.px + dx, st.py); }
    for (let i = 0; i < (inputs || []).length; i++) {
      const tok = inputs[i];
      if (tok === "TAP_L") { if (canMove(-1)) st.px -= 1; }
      else if (tok === "TAP_R") { if (canMove(1)) st.px += 1; }
      else if (tok === "DAS_L") { let n = 0; while (canMove(-1) && n < 20) { st.px -= 1; n++; } }
      else if (tok === "DAS_R") { let n = 0; while (canMove(1) && n < 20) { st.px += 1; n++; } }
      else if (tok === "ROT_CW") { const r = E.rotate(g, st, 1); if (r) { st.rot = r.rot; st.px = r.px; st.py = r.py; } }
      else if (tok === "ROT_CCW") { const r = E.rotate(g, st, -1); if (r) { st.rot = r.rot; st.px = r.px; st.py = r.py; } }
    }
    const py = E.dropY(g, st.piece, st.rot, st.px, st.py);
    const cells = E.absCells(st.piece, st.rot, st.px, py);
    return { key: E.cellKey(cells), cells: cells, rot: st.rot, px: st.px };
  }
  // 出題目標セル = 最適手(inputs)を実行した着地形（＝ヒント通りに置けば必ず目標と一致）。
  // データの shape/leftmost_col は記述メタで、Lのミラー生成等で当エンジンと列ラベルが
  // 1ずれることがあるため、判定の真値は inputs から再現した着地形を採用する。
  function finesseTargetCells(piece, pl) {
    if (pl && pl.inputs) { const sim = finesseSimulate(piece, pl.inputs); if (sim && sim.cells) return sim.cells; }
    return pl ? finesseShapeCells(pl.shape, pl.leftmost_col) : null;
  }
  function cellsMinCol(cells) { let m = 99; for (let i = 0; i < cells.length; i++) m = Math.min(m, cells[i][1]); return m; }
  function finessePlacementActions(pl) { return (pl && pl.inputs) ? pl.inputs.length : 0; }
  // 最適入力の表示文字列（データの inputs_jp を優先、無ければ inputs トークンから生成）
  function finesseOptInputStr(pl) {
    if (!pl) return "";
    if (pl.inputs_jp) return pl.inputs_jp;
    if (!pl.inputs || !pl.inputs.length) return "操作なし（移動不要）";
    return pl.inputs.map(function (t) { return FIN_INPUT_DISP[t] || t; }).join("、");
  }

  // ===== 最適化の強化（v82）: 答えを隠すテスト／ミスの原因表示／苦手優先の出題 =====
  // 保存（どちらも追加のみ。既存のキーには触れない）:
  //   tt_finesse_cfg_v1   = {"v":1,"ans":"show|count|hide","sel":"random|weak|round","off":["O",…]}
  //   tt_finesse_stats_v1 = {"v":1,"p":{"<問題ID>":[出題数, 初回正解数, 正解時の平均ms, 最終日yyyymmdd]}}
  // 20秒チャレンジは記録を比べられるよう、答えの表示・出題方法とも従来のまま（この設定の対象外。成績も記録しない）。
  const FIN_CFG_KEY = "tt_finesse_cfg_v1", FIN_STATS_KEY = "tt_finesse_stats_v1";
  const FIN_ANS = ["show", "count", "hide"], FIN_SEL = ["random", "weak", "round"];
  const FIN_ANS_LABEL = { show: "最適手を表示", count: "手数だけ表示", hide: "表示しない（テスト）" };
  const FIN_SEL_LABEL = { random: "ランダム", weak: "苦手を多めに", round: "一巡（全問を1回ずつ）" };
  const FIN_CFG = { ans: "show", sel: "random", off: {} };
  (function () {
    try {
      const o = JSON.parse(localStorage.getItem(FIN_CFG_KEY) || "null");
      if (!o || typeof o !== "object") return;
      if (FIN_ANS.indexOf(o.ans) >= 0) FIN_CFG.ans = o.ans;
      if (FIN_SEL.indexOf(o.sel) >= 0) FIN_CFG.sel = o.sel;
      if (Array.isArray(o.off)) o.off.forEach(function (p) { if (E.PIECES[p]) FIN_CFG.off[p] = true; });
    } catch (e) {}
  })();
  function finCfgSave() {
    try { localStorage.setItem(FIN_CFG_KEY, JSON.stringify({ v: 1, ans: FIN_CFG.ans, sel: FIN_CFG.sel, off: Object.keys(FIN_CFG.off) })); } catch (e) {}
  }
  function finStatsLoad() {
    const out = {};
    try {
      const o = JSON.parse(localStorage.getItem(FIN_STATS_KEY) || "null");
      if (!o || typeof o !== "object" || !o.p || typeof o.p !== "object") return out;
      Object.keys(o.p).forEach(function (id) {
        const r = o.p[id];
        if (!Array.isArray(r)) return;
        const n = Math.floor(Number(r[0])), ok = Math.floor(Number(r[1]));
        if (!isFinite(n) || !isFinite(ok) || n <= 0) return; // 壊れた行は捨てる
        const ms = Number(r[2]), day = Math.floor(Number(r[3]));
        out[id] = [n, Math.min(n, Math.max(0, ok)), (isFinite(ms) && ms > 0) ? ms : 0, (isFinite(day) && day > 0) ? day : 0];
      });
    } catch (e) {}
    return out;
  }
  let FIN_STATS = finStatsLoad();
  function finStatsSave() { try { localStorage.setItem(FIN_STATS_KEY, JSON.stringify({ v: 1, p: FIN_STATS })); } catch (e) {} }
  // 同じサイトを別の画面（タブ・インストール版）でも開いているとき、そちらの保存・消去を取り込む
  // （取り込まないと、古い画面が次に1問置いたときに成績を丸ごと上書きしてしまう）
  window.addEventListener("storage", function (e) {
    if (e.key !== FIN_STATS_KEY && e.key !== null) return;
    FIN_STATS = finStatsLoad();
    try { finPanelRefresh(); } catch (err) {}
  });
  function finToday() { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
  // 初回の結果だけを記録する（やり直しは数えない）
  function finRecord(id, ok, ms) {
    if (!id) return;
    const r = FIN_STATS[id] || (FIN_STATS[id] = [0, 0, 0, 0]);
    r[0]++;
    if (ok) { r[1]++; if (ms > 0 && ms < 60000) r[2] = Math.max(1, r[2] ? Math.round(r[2] * 0.7 + ms * 0.3) : Math.round(ms)); }
    r[3] = finToday();
    finStatsSave();
  }

  // 出題プール（全ミノの全配置）。問題ID＝ミノ＋着地セル。表のラベルではなく着地形から作るので、
  // 表の書き方を直しても成績が引き継がれ、同じ着地の重複があっても1問にまとまる。
  let FIN_POOL = null, FIN_BYID = null;
  function finPool() {
    if (FIN_POOL) return FIN_POOL;
    const out = [], byId = {};
    finesseImplementedPieces().forEach(function (piece) {
      (finessePieceData(piece).placements || []).forEach(function (pl) {
        const cells = finesseTargetCells(piece, pl); if (!cells) return;
        const id = piece + ":" + E.cellKey(cells);
        if (byId[id]) return;
        const q = { id: id, piece: piece, pl: pl, col: cellsMinCol(cells) };
        byId[id] = q; out.push(q);
      });
    });
    FIN_POOL = out; FIN_BYID = byId; return out;
  }
  function finById(id) { finPool(); return FIN_BYID[id] || null; }
  // ミノの絞り込み後のプール。全ミノOFFは「全部」と読み替える（出題できなくなるのを防ぐ）
  function finActivePool() {
    const all = finPool();
    const sub = all.filter(function (q) { return !FIN_CFG.off[q.piece]; });
    return sub.length ? sub : all;
  }
  function finProbLabel(q) {
    const o = q.pl && q.pl.orient;
    return q.piece + ((o && o !== "—") ? "[" + o + "]" : "") + "列" + q.col;
  }
  function finShuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // 苦手優先の重み: 未出題・正答率が低い・回数が少ない・正解していても遅い、ほど多く出す（0にはしない＝全問が出続ける）
  function finWeight(id, avgAll) {
    const r = FIN_STATS[id];
    if (!r) return 4;
    let w = 1 + 6 * (1 - r[1] / r[0]);
    if (r[0] < 3) w += 1;
    if (avgAll && r[2] && r[2] > avgAll * 1.3) w += 1;
    return w;
  }
  function finAvgMs(pool) {
    let s = 0, n = 0;
    pool.forEach(function (q) { const r = FIN_STATS[q.id]; if (r && r[2]) { s += r[2]; n++; } });
    return n ? s / n : 0;
  }
  // 一巡（全問を1回ずつ）。終わったら初回ミスした問題だけで復習し、復習でもミスが無くなったら次の一巡へ。
  function finRoundSig(pool) { return pool.length + "/" + Object.keys(FIN_CFG.off).sort().join(""); }
  function finRoundNext(pool, last) {
    let rd = G._finRound;
    const sig = finRoundSig(pool);
    if (!rd || rd.sig !== sig) {
      rd = G._finRound = { sig: sig, ids: finShuffle(pool.map(function (q) { return q.id; })), pos: 0, missed: [], ok: 0, review: false };
    } else if (rd.pos >= rd.ids.length) {
      // 1周（または復習）が終わった → 結果を直前の正誤メッセージに足す
      const done = (rd.review ? "復習" : "一巡") + "完了（初回正解 " + rd.ok + " / " + rd.ids.length + "）";
      const again = rd.missed.length > 0;
      const ids = again ? finShuffle(rd.missed.slice()) : finShuffle(pool.map(function (q) { return q.id; }));
      const nMiss = ids.length;
      // 復習が「たったいまやり直した1問」だけのとき: 答えを見た直後の正解が初回正解に数えられないよう、別の問題を1問はさむ
      if (again && ids.length === 1 && ids[0] === last) {
        const others = pool.filter(function (q) { return q.id !== last; });
        if (others.length) ids.unshift(others[Math.floor(Math.random() * others.length)].id);
      }
      rd = G._finRound = { sig: sig, ids: ids, pos: 0, missed: [], ok: 0, review: again };
      const note = "🎉 " + done + "。" + (again ? "ミスした " + nMiss + " 問を復習します" + (ids.length > nMiss ? "（別の 1 問をはさみます）" : "") : "次の一巡へ");
      if (G._finFeedback) G._finFeedback.text += "　" + note; else G._finFeedback = { text: note, bad: false };
    }
    // 周の変わり目で同じ問題が続かないようにする
    if (rd.ids.length > 1 && rd.ids[rd.pos] === last) {
      const j = (rd.pos + 1 < rd.ids.length) ? rd.pos + 1 : 0;
      const t = rd.ids[rd.pos]; rd.ids[rd.pos] = rd.ids[j]; rd.ids[j] = t;
    }
    return finById(rd.ids[rd.pos++]) || pool[0];
  }
  // 次の問題を選ぶ（通常の最適化モード用）
  function finPick() {
    const pool = finActivePool();
    const last = G._finId;
    if (FIN_CFG.sel === "round") return finRoundNext(pool, last);
    // 初回ミスした問題は、数問あとにもう一度出す
    const rq = G._finRetryQ || [];
    for (let i = 0; i < rq.length; i++) {
      const q = finById(rq[i].id);
      if (rq[i].due <= G._finSeq && rq[i].id !== last && q && !FIN_CFG.off[q.piece]) { rq.splice(i, 1); return q; }
    }
    const cand = pool.length > 1 ? pool.filter(function (q) { return q.id !== last; }) : pool; // 同じ問題を続けて出さない
    if (FIN_CFG.sel === "weak") {
      const avg = finAvgMs(pool);
      let total = 0; const ws = [];
      for (let i = 0; i < cand.length; i++) { const w = finWeight(cand[i].id, avg); ws.push(w); total += w; }
      let x = Math.random() * total;
      for (let i = 0; i < cand.length; i++) { x -= ws[i]; if (x < 0) return cand[i]; }
      return cand[cand.length - 1];
    }
    return cand[Math.floor(Math.random() * cand.length)];
  }
  function finSummary() {
    const pool = finPool(); let n = 0, ok = 0, seen = 0, tSum = 0, tN = 0; const weak = [];
    pool.forEach(function (q) {
      const r = FIN_STATS[q.id]; if (!r) return;
      seen++; n += r[0]; ok += r[1]; if (r[2]) { tSum += r[2]; tN++; }
      if (r[1] < r[0]) weak.push({ q: q, acc: r[1] / r[0], n: r[0], ok: r[1] });
    });
    weak.sort(function (a, b) { return (a.acc - b.acc) || (b.n - a.n); });
    return { n: n, ok: ok, seen: seen, total: pool.length, avg: tN ? tSum / tN : 0, weak: weak };
  }

  // ---- 入力の記録（最適化モードのみ。1問ごとに消す）。入力処理の動きは変えず、記録用の代入だけを行う ----
  function finLogOn() { return G.mode === "finesse" && !!G.active && !G.over; }
  // 横の押下1回ぶん（moved=その押下で1マス動いたか。src: kb / pad / touch）
  function finLogMove(dir, moved, src) {
    const a = G.active; if (!a) return null;
    if (!G._finLog) G._finLog = [];
    const e = { k: dir < 0 ? "L" : "R", das: false, hit: false, moved: moved ? 1 : 0, src: src, rot: a.rot, px: a.px, py: a.py };
    G._finLog.push(e); return e;
  }
  // 長押しの自動移動1回ぶん（e は押下時の記録。moved=false は壁で止まった）
  function finLogDas(e, moved) {
    if (!e) return;
    const log = G._finLog || [];
    const at = log.lastIndexOf(e);
    let t = e;
    if (at >= 0 && at < log.length - 1) {
      // この押下のあとに回転が記録されている＝横を押したまま回した。回転後の自動移動は、
      // 元の押下に足さず「押したまま」の記録として回転の後ろに並べる（最適手と同じ文に見えるのを防ぐ）。
      const last = log[log.length - 1];
      if (last.carry && last.owner === e) t = last;
      else if (log.slice(at + 1).some(function (x) { return x.k !== "L" && x.k !== "R"; })) {
        if (!(moved && G.active)) return; // 回転後は動いていない（壁で止まっている）→ 記録するものなし
        t = { k: e.k, carry: true, owner: e, das: true, hit: false, moved: 0, src: e.src, rot: 0, px: 0, py: 0 };
        log.push(t);
      }
    }
    t.das = true;
    if (moved && G.active) { t.moved++; t.rot = G.active.rot; t.px = G.active.px; t.py = G.active.py; }
    else t.hit = true;
  }
  function finLogRot(kind) { if (!G._finLog) G._finLog = []; G._finLog.push({ k: kind }); }
  const FIN_TOK_SHORT = {
    TAP_L: "←", TAP_R: "→", DAS_L: "←長押し", DAS_R: "→長押し", PART_L: "←長押し(途中)", PART_R: "→長押し(途中)",
    HOLD_L: "←(押したまま)", HOLD_R: "→(押したまま)",
    ROT_CW: "右回転", ROT_CCW: "左回転", ROT_180: "180°回転",
  };
  function finTokStr(toks, max) {
    if (!toks.length) return "操作なし";
    const m = max || 99;
    return toks.slice(0, m).map(function (t) { return FIN_TOK_SHORT[t] || t; }).join("・") + (toks.length > m ? "…" : "");
  }
  // 記録した入力を、最適手と同じ言葉（タップ／長押し／回転）に直す。
  // 「長押し」は自動移動が始まり、かつ壁まで届いたものだけ。届く前に離したものは「長押し(途中)」。
  function finLogTokens(piece, log) {
    const out = [];
    for (let i = 0; i < (log || []).length; i++) {
      const e = log[i];
      if (e.k === "L" || e.k === "R") {
        if (e.free && !e.moved) continue; // キーの持ち替えで再開しただけで、動かなかった分は見せない
        if (e.carry) { out.push("HOLD_" + e.k); continue; } // 押したまま回転したあとの自動移動（入力数には数えない）
        if (!e.das) { out.push("TAP_" + e.k); continue; }
        const atWall = e.hit || E.collide(G.grid, piece, e.rot, e.px + (e.k === "L" ? -1 : 1), e.py);
        out.push((atWall ? "DAS_" : "PART_") + e.k);
      } else out.push(e.k === "CW" ? "ROT_CW" : e.k === "CCW" ? "ROT_CCW" : "ROT_180");
    }
    return out;
  }
  function finShapeSig(cells) {
    let mr = 99, mc = 99;
    for (let i = 0; i < cells.length; i++) { mr = Math.min(mr, cells[i][0]); mc = Math.min(mc, cells[i][1]); }
    return cells.map(function (c) { return (c[0] - mr) + "," + (c[1] - mc); }).sort().join("|");
  }
  function finCount(a, t) { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] === t) n++; return n; }
  function finIsRot(t) { return t.indexOf("ROT_") === 0; }
  function finIsHold(t) { return t.indexOf("HOLD_") === 0; }
  function finRotStr(O) {
    const cw = finCount(O, "ROT_CW"), ccw = finCount(O, "ROT_CCW");
    return (cw ? "右回転 " + cw + " 回" : "") + (cw && ccw ? "＋" : "") + (ccw ? "左回転 " + ccw + " 回" : "");
  }
  // タッチのボタン（1回押す＝1マス。長押しの連続移動は無い）と回転だけで、最適手数以内に置ける手順を探す。
  // 返り値: 手順（最短。トークンの配列）／無ければ null。配置ごとに1回だけ調べて覚えておく。
  // 空の盤面で 向き×列 をたどるだけなので、調べる状態は数十個。
  function finTapRoute(piece, pl) {
    if (!pl || !E.PIECES[piece]) return null;
    if (pl._tapRoute !== undefined) return pl._tapRoute;
    const max = (pl.inputs || []).length, g = E.emptyGrid();
    const tc = finesseTargetCells(piece, pl), want = tc ? E.cellKey(tc) : "";
    const landed = function (s) { return E.cellKey(E.absCells(piece, s.rot, s.px, E.dropY(g, piece, s.rot, s.px, s.py))); };
    const s0 = E.spawnState(piece);
    let frontier = [{ rot: s0.rot, px: s0.px, py: s0.py, path: [] }], found = null;
    const seen = {}; seen[s0.rot + "," + s0.px + "," + s0.py] = true;
    if (want && landed(frontier[0]) === want) found = [];
    for (let depth = 0; depth < max && !found && frontier.length; depth++) {
      const next = [];
      for (let i = 0; i < frontier.length && !found; i++) {
        const s = frontier[i], st = { piece: piece, rot: s.rot, px: s.px, py: s.py };
        const cand = [];
        if (!E.collide(g, piece, s.rot, s.px - 1, s.py)) cand.push(["TAP_L", { rot: s.rot, px: s.px - 1, py: s.py }]);
        if (!E.collide(g, piece, s.rot, s.px + 1, s.py)) cand.push(["TAP_R", { rot: s.rot, px: s.px + 1, py: s.py }]);
        const cw = E.rotate(g, st, 1), ccw = E.rotate(g, st, -1), r2 = E.rotate180(g, st);
        if (cw) cand.push(["ROT_CW", cw]);
        if (ccw) cand.push(["ROT_CCW", ccw]);
        if (r2) cand.push(["ROT_180", r2]);
        for (let j = 0; j < cand.length; j++) {
          const n = cand[j][1], k = n.rot + "," + n.px + "," + n.py;
          if (seen[k]) continue;
          seen[k] = true;
          const node = { rot: n.rot, px: n.px, py: n.py, path: s.path.concat(cand[j][0]) };
          if (want && landed(node) === want) { found = node.path; break; }
          next.push(node);
        }
      }
      frontier = next;
    }
    pl._tapRoute = found;
    return found;
  }
  // ミスの原因をひとこと。確実に言えるものだけ返す（当てずっぽうの助言はしない）。
  //   carry: 横を押したまま回転したあとに動いたマス数 { L, R }
  function finTip(pl, U, O, placedCells, placedRight, touch, carry) {
    if (!placedRight) {
      const tc = G.targetCells || [];
      if (finShapeSig(placedCells) !== finShapeSig(tc)) {
        return "向きが違います" + ((pl.orient && pl.orient !== "—") ? "（目標は向き[" + pl.orient + "]）" : "");
      }
      const diff = cellsMinCol(placedCells) - cellsMinCol(tc), n = Math.abs(diff);
      let tip = "位置が " + n + " マス" + (diff < 0 ? "左" : "右") + "にずれています";
      // 横を押したまま回転して、回転のあとも動いた。
      // 行き過ぎた向きが同じで、行き過ぎた幅が「回転後に動いたマス数」以内のときだけ言う
      // （押したままでも、足りなくて手前で止まった・別の理由で大きくずれた、のときは当てはまらない）。
      const od = diff < 0 ? "L" : "R";
      if (U.indexOf("HOLD_" + od) >= 0 && carry && n <= (carry[od] || 0)) {
        return (od === "L" ? "←" : "→") + "を押したまま回転 → 回転後も動きました（回転の前に離す）";
      }
      // 最適手と1か所だけ違うとき: 長押しが届かなかった／タップのつもりが長押しになった。
      // ずれの向きが助言と合うときだけ出す（不足＝壁の手前で止まった／押しすぎ＝行き過ぎた）。
      if (!G._finDirty && !G._finSoft && U.length === O.length) {
        let at = -1, many = false;
        for (let i = 0; i < O.length; i++) if (U[i] !== O[i]) { if (at >= 0) many = true; at = i; }
        if (at >= 0 && !many) {
          const u = U[at], o = O[at], d = o.slice(-1);
          const short = (d === "L") ? diff > 0 : diff < 0; // 進む向きに対して手前で止まっている
          if ((o === "DAS_L" || o === "DAS_R") && (u === "TAP_" + d || u === "PART_" + d)) {
            if (!touch && short) tip = "長押し不足：壁まであと " + n + " マス。壁に当たるまで押し続ける";
          } else if ((o === "TAP_L" || o === "TAP_R") && (u === "DAS_" + d || u === "PART_" + d)) {
            if (!short) tip = "押しすぎ：長押しになって " + n + " マス行き過ぎ。タップは短く";
          }
        }
      }
      return tip;
    }
    // 位置は合っているが入力が多い（「押したまま」は入力数に入らないので数えない）
    const uRot = U.filter(finIsRot).length, oRot = O.filter(finIsRot).length;
    const isMv = function (t) { return !finIsRot(t) && !finIsHold(t); };
    const mv = function (a, d) { return a.some(function (t) { return isMv(t) && t.slice(-1) === d; }); };
    const uL = mv(U, "L"), uR = mv(U, "R"), oL = mv(O, "L"), oR = mv(O, "R");
    const uMv = U.filter(isMv).length, oMv = O.filter(isMv).length;
    // 連打→長押しの助言は、横移動の回数が最適より多いときだけ（同じ回数の別解や、回転が多いだけのときは出さない）
    if (!touch && uMv > oMv && finCount(O, "DAS_L") && !finCount(U, "DAS_L") && finCount(U, "TAP_L") >= 2) return "←は連打せず、長押しで壁まで（1 アクション）";
    if (!touch && uMv > oMv && finCount(O, "DAS_R") && !finCount(U, "DAS_R") && finCount(U, "TAP_R") >= 2) return "→は連打せず、長押しで壁まで（1 アクション）";
    if (uRot > oRot) return oRot === 0 ? "回転は不要です" : "回転が多い：" + finRotStr(O) + "で向きが合います";
    const noMove = "横移動は不要です（出現位置のまま落とす）";
    if (uL && uR && !(oL && oR)) return (oL || oR) ? "左右に行き来しています：" + (oL ? "←" : "→") + "だけで届きます" : noMove;
    if (uMv > oMv) {
      if (oMv === 0) return noMove;
      // タッチ操作には長押しの連続移動が無いので、長押しを勧める文は出さない。
      // タップと回転だけで最適手数以内に置ける手順があればそれを示し、無いと確かめられたときだけ「できない」と言う。
      if (touch && (finCount(O, "DAS_L") || finCount(O, "DAS_R"))) {
        const route = finTapRoute(G._finPiece, pl);
        return route ? "横移動が多い：タッチでは " + finTokStr(route) + " で届きます"
                     : "タッチ操作では最少手数にできない配置です（長押しが使えないため）";
      }
      return "横移動が多い：" + finTokStr(O.filter(isMv)) + " で届きます";
    }
    return "";
  }
  // 「あなたの入力 vs 最適手」＋原因のひとこと
  function finDiagnose(piece, pl, log, used, placedCells, placedRight) {
    const U = finLogTokens(piece, log), O = (pl && pl.inputs) || [];
    const touch = (log || []).some(function (e) { return e.src === "touch"; });
    const carry = { L: 0, R: 0 }; // 押したまま回転したあとに動いたマス数（向き別）
    (log || []).forEach(function (e) { if (e.carry && (e.k === "L" || e.k === "R")) carry[e.k] += (e.moved || 0); });
    const tip = finTip(pl, U, O, placedCells, placedRight, touch, carry);
    return "あなた: " + finTokStr(U, 6) + "（" + used + "）／最適: " + finTokStr(O) + "（" + O.length + "）" + (tip ? "。" + tip : "");
  }

  function spawnFinessePiece() {
    clearHeld(true); // 押しっぱなしの方向が次の問題に漏れて勝手に動くのを防ぐ（パッドも一度離すまで無視）
    G.active = E.spawnState(G._finPiece);
    G.canHold = false; G.lastRotation = false;
    G.finesseInputs = 0;
    G._finLog = []; G._finSoft = false; G._finDirty = false; // 入力の記録は1回の挑戦ごと
    G._finT0 = (typeof performance !== "undefined" ? performance.now() : 0); // 出現時刻（所要時間の計測用）
    render();
  }
  function newFinesseTarget() {
    G.grid = E.emptyGrid();
    let piece, pl, id = null;
    if (G.finesseTimed) {
      // 20秒チャレンジ: 従来の選び方のまま（ミノを等確率 → その中の配置を等確率）。記録の比較性を保つ
      const pieces = finesseImplementedPieces();
      piece = pieces.length ? pieces[Math.floor(Math.random() * pieces.length)] : "O";
      const data = finessePieceData(piece);
      const pls = (data && data.placements) || [];
      pl = pls.length ? pls[Math.floor(Math.random() * pls.length)] : null;
    } else {
      const q = finPick();
      piece = q ? q.piece : "O"; pl = q ? q.pl : null; id = q ? q.id : null;
      G._finSeq = (G._finSeq || 0) + 1;
    }
    G._finPiece = piece;
    G._finPlacement = pl;
    G._finId = id;
    G._finFirstTry = true; // この出題の最初の1回だけ成績に数える
    G.targetCells = pl ? finesseTargetCells(piece, pl) : null;
    spawnFinessePiece();
    updateFinesseStatus();
    updateFinesseLabel();
  }
  function respawnFinesse() { // 同じ問題（同じミノ・同じ目標）で再挑戦
    G.grid = E.emptyGrid();
    spawnFinessePiece();
    updateFinesseStatus();
  }
  function updateFinesseLabel() {
    if (G.finesseTimed) return; // 20秒モードは updateTimedDisplay が #ta-time を管理
    // 盤面下の固定表示（topbarを動かさない）。成績は「初回で正解した数 / 出題数」（やり直しの正解は数えない）
    const rd = (FIN_CFG.sel === "round") ? G._finRound : null;
    if (rd) {
      setTa((rd.review ? "復習 " : "一巡 ") + Math.min(rd.pos, rd.ids.length) + "/" + rd.ids.length + " ｜ 初回正解 " + G.finFirstOk + "/" + G.finAsked);
    } else {
      const rate = G.finAsked ? Math.round(100 * G.finFirstOk / G.finAsked) : 0;
      setTa("✓ 初回正解 " + G.finFirstOk + " / " + G.finAsked + "  (" + rate + "%)");
    }
  }
  // 出題中の目標を常時ヒントに表示（向き・列・最適手つき）
  function updateFinesseStatus() {
    const pl = G._finPlacement; if (!pl) return;
    const hk = keyForAction("hard");
    const opt = finessePlacementActions(pl);
    const orientStr = (pl.orient && pl.orient !== "—") ? "・向き[" + pl.orient + "]" : "";
    const leftCol = G.targetCells ? cellsMinCol(G.targetCells) : pl.leftmost_col; // 着地から再算出（表示の正確性）
    // 直前の正誤（✓/✗）を先頭に付けて、次に置くまで残す（以前は直後の問題文で上書きされ一度も読めなかった）
    const fb = G._finFeedback;
    // 答えの見せ方（20秒チャレンジは常に表示）: show=最適手まで／count=手数だけ／hide=出さない（テスト）
    const ans = G.finesseTimed ? "show" : FIN_CFG.ans;
    let body;
    if (fb && fb.miss) {
      // ミス直後: 先頭の診断文に最適手が入っているので、問題文は短くする（答えを隠す設定でもここで正解が分かる）
      body = "【" + G._finPiece + "ミノ" + orientStr + "・左端列 " + leftCol + "】同じ問題でもう一度。";
    } else {
      body = "【" + G._finPiece + "ミノ" + orientStr + "】黄色の形へ最少入力で（左端列 " + leftCol + "）。";
      if (ans === "show") {
        body += "最適 " + opt + " アクション。最適手: " + finesseOptInputStr(pl) +
          " → ハードドロップ" + (hk ? "(" + hk + ")" : "") + "。";
      } else if (ans === "count") {
        body += "最適 " + opt + " アクション。";
      }
    }
    flashHint((fb ? fb.text + " ｜ " : "") + body, !!(fb && fb.bad));
  }
  function finModeLabel() {
    const all = finPool(), pool = finActivePool();
    const np = finesseImplementedPieces().filter(function (p) { return !FIN_CFG.off[p]; }).length;
    return (pool.length === all.length)
      ? "最適化（全" + finesseImplementedPieces().length + "ミノ・" + all.length + "配置）"
      : "最適化（" + np + "ミノ・" + pool.length + "配置）";
  }
  function startFinesse() {
    if (G.chain) G.chain.on = false;
    G.mode = "finesse"; G.template = null; resetCommon();
    newFinesseTarget(); // #ta-time の「初回正解 0 / 0」もここで出る
    modeLabel.textContent = finModeLabel();
    finPanelRefresh();
  }
  function handleFinesseLock() {
    const a = G.active;
    const pl = G._finPlacement;
    const used = G.finesseInputs;
    const opt = finessePlacementActions(pl);
    // 向き＋位置の判定: 設置セル集合が目標セル集合と一致するか（cellKey）。
    const placedCells = E.absCells(a.piece, a.rot, a.px, a.py);
    const placedKey = E.cellKey(placedCells);
    const targetKey = G.targetCells ? E.cellKey(G.targetCells) : null;
    const placedRight = (targetKey !== null && placedKey === targetKey);
    const ok = placedRight && used <= opt; // 判定条件は従来どおり（着地セルが一致、かつ入力数が最適以下）
    const ms = (typeof performance !== "undefined" ? performance.now() : 0) - (G._finT0 || 0); // 出現→設置
    const first = G._finFirstTry; G._finFirstTry = false;
    const timed = G.finesseTimed;
    G.finesseAttempts++;
    // 成績は「その出題の最初の1回」だけ数える（やり直しの正解は正解に数えない）。20秒チャレンジは対象外
    if (!timed && first) {
      G.finAsked++; if (ok) G.finFirstOk++;
      finRecord(G._finId, ok, ms);
      const rd = (FIN_CFG.sel === "round") ? G._finRound : null;
      if (rd && G._finId) { if (ok) rd.ok++; else rd.missed.push(G._finId); }
    }
    if (ok) {
      // 正解 → 次の問題へ
      G.finessePerfect++; G.finessePieces++; G.pieces++;
      sfx("perfect");
      if (!timed && !first && FIN_CFG.sel !== "round" && G._finId) {
        // 初回にミスした問題は、数問あとにもう一度出す（一巡モードは周の最後にまとめて復習）
        const rq = G._finRetryQ || (G._finRetryQ = []);
        rq.push({ id: G._finId, due: (G._finSeq || 0) + 3 });
        if (rq.length > 8) rq.shift();
      }
      G._finFeedback = timed ? { text: "✓ 完璧！ " + used + " アクション", bad: false }
        : first ? { text: "✓ 完璧！ " + used + " アクション・" + (ms / 1000).toFixed(2) + "秒", bad: false }
        : { text: "✓ 正解（やり直し）", bad: false };
      newFinesseTarget(); // updateFinesseStatus が「✓…｜次の問題文」を表示する
      if (!timed) finPanelRefresh();
      return;
    }
    // 不正解（向き/位置違い or 入力過多）→「あなたの入力 vs 最適手」と原因を先頭に出し、同じ問題で再挑戦
    sfx("wrong");
    let diag;
    try { diag = finDiagnose(a.piece, pl, G._finLog, used, placedCells, placedRight); }
    catch (e) { diag = placedRight ? ("入力が多い（" + used + "／最適 " + opt + "）") : "位置か向きが違います"; }
    G._finFeedback = { text: "✗ " + diag, bad: true, miss: true };
    respawnFinesse(); // updateFinesseStatus が「✗ 診断｜同じ問題でもう一度」を表示する
    updateFinesseLabel();
    if (!timed) finPanelRefresh();
  }

  // ---- 最適化の設定パネル（ゲーム画面の右側・通常の最適化モードのときだけ表示） ----
  function finPanelRefresh() {
    const sa = $("fin-ans"), ss = $("fin-sel");
    if (sa) sa.value = FIN_CFG.ans;
    if (ss) ss.value = FIN_CFG.sel;
    const box = $("fin-pieces");
    if (box) Array.prototype.forEach.call(box.querySelectorAll("button"), function (b) {
      const p = b.getAttribute("data-p"), on = !FIN_CFG.off[p];
      b.className = "fin-pc" + (on ? " on" : "");
      b.style.background = on ? E.PIECES[p].color : "";
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const st = $("fin-stats");
    if (st) {
      const s = finSummary();
      let t = "これまでの成績（初回の結果だけ集計）\n";
      if (!s.n) t += "まだ記録がありません。";
      else {
        t += "正解 " + s.ok + " / " + s.n + "（" + Math.round(100 * s.ok / s.n) + "%）" + (s.avg ? "・平均 " + (s.avg / 1000).toFixed(2) + "秒" : "") + "\n";
        t += "出題済み " + s.seen + " / " + s.total + " 配置";
        if (s.weak.length) {
          t += "\n苦手: " + s.weak.slice(0, 4).map(function (w) { return finProbLabel(w.q) + "（" + w.ok + "/" + w.n + "）"; }).join("、");
        }
      }
      st.textContent = t;
    }
  }
  // 設定を変えたら、その場で新しい問題に切り替える（解きかけの問題は成績に数えない）
  function finApplyNow(msg) {
    if (G.mode !== "finesse" || G.finesseTimed || appView !== "game") return;
    G._finFeedback = msg ? { text: msg, bad: false } : null;
    newFinesseTarget();
    modeLabel.textContent = finModeLabel();
  }
  function finSetAns(v) {
    if (FIN_ANS.indexOf(v) < 0) return;
    FIN_CFG.ans = v; finCfgSave(); finPanelRefresh();
    // 答えの見せ方は出題中の問題にもすぐ反映する（問題は替えない）
    if (G.mode === "finesse" && !G.finesseTimed && appView === "game" && G._finPlacement && !G.over) {
      if (!(G._finFeedback && G._finFeedback.miss)) G._finFeedback = { text: "答え: " + FIN_ANS_LABEL[v], bad: false };
      updateFinesseStatus();
    }
  }
  function finSetSel(v) {
    if (FIN_SEL.indexOf(v) < 0) return;
    FIN_CFG.sel = v; finCfgSave(); G._finRound = null; G._finRetryQ = []; finPanelRefresh();
    finApplyNow("出題: " + FIN_SEL_LABEL[v]);
  }
  // 設定パネルからの案内。出題中は問題文・ミス診断を消さず、案内を添えて出す
  function finNotice(msg, isErr) {
    if (G.mode === "finesse" && !G.finesseTimed && appView === "game" && G._finPlacement && !G.over) {
      if (G._finFeedback && G._finFeedback.miss) { updateFinesseStatus(); hintBox.textContent += " ｜ " + msg; }
      else { G._finFeedback = { text: msg, bad: !!isErr }; updateFinesseStatus(); }
      return;
    }
    flashHint(msg, isErr);
  }
  function finTogglePiece(p) {
    if (!E.PIECES[p]) return;
    const pieces = finesseImplementedPieces();
    if (!FIN_CFG.off[p] && pieces.filter(function (x) { return !FIN_CFG.off[x]; }).length <= 1) {
      finNotice("出題するミノは最低1つ必要です。", true); return;
    }
    if (FIN_CFG.off[p]) delete FIN_CFG.off[p]; else FIN_CFG.off[p] = true;
    finCfgSave(); G._finRound = null; finPanelRefresh();
    const on = "IOTSZJL".split("").filter(function (x) { return pieces.indexOf(x) >= 0 && !FIN_CFG.off[x]; }); // ボタンと同じ並び
    finApplyNow("出題するミノ: " + (on.length === pieces.length ? "すべて" : on.join("・")));
  }
  function finResetStats() {
    const n = Object.keys(FIN_STATS).length;
    if (!n) { finNotice("消す成績はありません。", false); return; }
    if (!window.confirm("最適化の成績（" + n + " 配置ぶんの正答数・時間）を消します。元に戻せません。よろしいですか？")) return;
    FIN_STATS = {};
    try { localStorage.removeItem(FIN_STATS_KEY); } catch (e) {}
    finPanelRefresh();
    finNotice("最適化の成績を消しました。", false);
  }
  function buildFinPanel() {
    const box = $("fin-pieces");
    if (box && !box._built) {
      box._built = true;
      const impl = finesseImplementedPieces();
      "IOTSZJL".split("").filter(function (p) { return impl.indexOf(p) >= 0; }).forEach(function (p) {
        const b = document.createElement("button");
        b.type = "button"; b.setAttribute("data-p", p); b.textContent = p; b.title = p + "ミノを出題する／しない";
        b.addEventListener("click", function () { finTogglePiece(p); try { b.blur(); } catch (e) {} });
        box.appendChild(b);
      });
    }
    const sa = $("fin-ans"), ss = $("fin-sel"), br = $("btn-fin-reset");
    if (sa) sa.addEventListener("change", function () { finSetAns(sa.value); });
    if (ss) ss.addEventListener("change", function () { finSetSel(ss.value); });
    if (br) br.addEventListener("click", function () { finResetStats(); try { br.blur(); } catch (e) {} });
    finPanelRefresh();
  }

  // ===== テンプレ練習（tetrismaps版 New/コレクション / field型ビルド） =====
  // データ: js/templates_practice.js (window.TT_TEMPLATES.templates[].forms[])。grid: X=確定スタック
  // (灰・土台prefill), I/L/O/Z/T/J/S=新規に置く目標ミノ, _=空。灰土台を初期配置→色の目標形を組めば
  // 成功（占有一致で判定・ライン消去しない）。テンプレ(種類)と形(各テンプレ内の配置)を前/次で切替。
  const TP_TEMPLATES = (window.TT_TEMPLATES && window.TT_TEMPLATES.templates) || [];
  const HC_GRAY = "#7a8290";
  let tpTmpl = 0;     // テンプレ(種類)インデックス
  let hcPracIdx = 0;  // 形(form)インデックス（現テンプレ内）
  function hcPieceColor(ch) { return (E.PIECES[ch] && E.PIECES[ch].color) || "#9aa7b5"; }
  function tpCurTemplate() { return TP_TEMPLATES[tpTmpl] || null; }
  // 表示用フォーム（非表示にした形を除外）。tpVisibleEntries は元indexの対応も返す。
  function tpVisibleEntries(t) {
    if (!t || !t.forms) return [];
    const out = [];
    for (let i = 0; i < t.forms.length; i++) if (!isFormHidden(t.id, i)) out.push({ f: t.forms[i], oi: i });
    return out;
  }
  function tpForms() { return tpVisibleEntries(tpCurTemplate()).map(function (e) { return e.f; }); }
  function tpCurOrig() { const v = tpVisibleEntries(tpCurTemplate()); const e = v[hcPracIdx]; return e ? e.oi : -1; }
  // gridを床接地でboardセルへ展開（上下の空行は除去済。20行を超える分は上端を切る）
  function hcSetupCells(form) {
    const g = form && form.grid;
    if (!Array.isArray(g)) return { prefill: [], target: [] }; // 不正データ防御
    const H = g.length, prefill = [], target = [];
    for (let i = 0; i < H; i++) {
      const boardRow = ROWS - H + i; if (boardRow < 0 || boardRow >= ROWS) continue; // 盤外は無視
      const row = g[i]; if (typeof row !== "string" && !Array.isArray(row)) continue;
      for (let c = 0; c < row.length && c < COLS; c++) {
        const ch = row[c];
        if (ch === "X") prefill.push([boardRow, c]);
        else if (ch !== "_") target.push([boardRow, c, ch]);
      }
    }
    return { prefill: prefill, target: target };
  }
  // どのミノかが出現位置で土台に当たるか
  function hcSpawnBlocked(grid) {
    for (let i = 0; i < E.ORDER.length; i++) {
      const s = E.spawnState(E.ORDER[i]);
      if (E.collide(grid, s.piece, s.rot, s.px, s.py)) return true;
    }
    return false;
  }
  // ===== テンプレ学習（v83）: ミノの出し方・ミス判定・完成後の進み方・形ごとの記録 =====
  // 保存: tt_tp_prefs_v1    = {"v":1,"supply":"exact|bag","next":"manual|repeat|seq|rand"}
  //       tt_tp_progress_v1 = {"v":1,"f":{"<形のキー>":[挑戦数, ミスなし完成数, ベストms(0=なし), 最終日yyyymmdd]}}
  // 形のキーは図の内容から作る（並べ替え・非表示にしても記録が切れない。図を編集すると別の形として数える）。
  const TP_PREFS_KEY = "tt_tp_prefs_v1", TP_PROG_KEY = "tt_tp_progress_v1";
  const TP_SUPPLY = ["exact", "bag"], TP_NEXT = ["manual", "repeat", "seq", "rand"];
  const TP_NEXT_LABEL = { manual: "そのまま続ける", repeat: "同じ形をもう一度", seq: "次の形へ", rand: "ランダムな形へ" };
  const TP_AUTO_MS = 1000;   // 完成から自動で次へ進むまで
  const TP_BG_LIMIT = 300;   // 一覧の⚠用の下調べは軽く（重い形は開いたときに本解析）
  const TPS = window.TT_TPSOLVE || null; // js/tp_solver.js（読み込めていなければ従来どおり 7 種ランダムだけ）
  const TP_PREFS = (function () {
    const d = { supply: "exact", next: "manual" };
    try {
      const s = JSON.parse(localStorage.getItem(TP_PREFS_KEY) || "null");
      if (s && typeof s === "object") {
        if (TP_SUPPLY.indexOf(s.supply) >= 0) d.supply = s.supply;
        if (TP_NEXT.indexOf(s.next) >= 0) d.next = s.next;
      }
    } catch (e) {}
    return d;
  })();
  function tpPrefsSave() {
    try { localStorage.setItem(TP_PREFS_KEY, JSON.stringify({ v: 1, supply: TP_PREFS.supply, next: TP_PREFS.next })); } catch (e) {}
  }
  function tpProgLoad() {
    const out = {};
    try {
      const s = JSON.parse(localStorage.getItem(TP_PROG_KEY) || "null");
      const f = (s && typeof s === "object" && s.f && typeof s.f === "object") ? s.f : null;
      if (f) Object.keys(f).forEach(function (k) {
        const a = f[k];
        if (!Array.isArray(a)) return;
        const n = Math.max(0, Math.floor(+a[0] || 0));
        if (!n) return;
        out[k] = [n, Math.min(n, Math.max(0, Math.floor(+a[1] || 0))), Math.max(0, Math.floor(+a[2] || 0)), Math.max(0, Math.floor(+a[3] || 0))];
      });
    } catch (e) {}
    return out;
  }
  let TP_PROG = tpProgLoad();
  function tpProgSave() { try { localStorage.setItem(TP_PROG_KEY, JSON.stringify({ v: 1, f: TP_PROG })); } catch (e) {} }
  // 別の画面（タブ・インストール版）での記録・消去を取り込む（古い画面が記録を丸ごと上書きしないように）
  window.addEventListener("storage", function (e) {
    if (e.key !== TP_PROG_KEY && e.key !== null) return;
    TP_PROG = tpProgLoad();
    try { if (G.mode === "honeycup" && appView === "game") updateHoneycupStatus(); } catch (err) {}
  });
  function tpFormKey(form) {
    const g = form && form.grid;
    if (!Array.isArray(g)) return "";
    const s = g.join("/");
    let h = 0x811c9dc5; // FNV-1a
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8) + "." + s.length;
  }
  function tpSec(ms) { return (ms / 1000).toFixed(2) + "秒"; }
  // この盤面での最初の設置で「挑戦」を1回数える
  function tpProgAttempt(key) {
    if (!key) return;
    const r = TP_PROG[key] || (TP_PROG[key] = [0, 0, 0, 0]);
    r[0]++; r[3] = finToday();
    tpProgSave();
  }
  // 完成を記録する。ベストは「ミスなし完成」のときだけ更新。返り値 { best, isBest }
  function tpProgDone(key, clean, ms) {
    if (!key) return { best: 0, isBest: false };
    const r = TP_PROG[key] || (TP_PROG[key] = [1, 0, 0, 0]);
    let isBest = false;
    if (clean) {
      r[1] = Math.min(r[0], r[1] + 1);
      if (ms > 0 && (!r[2] || ms < r[2])) { isBest = r[2] > 0; r[2] = ms; }
    }
    r[3] = finToday();
    tpProgSave();
    return { best: r[2], isBest: isBest };
  }
  // judged=false（ミス判定をしない ⚠ の形）では「ミスなし完成」ではなく「完成」と書く
  function tpRecordLine(key, judged) {
    const r = key ? TP_PROG[key] : null;
    if (!r || !r[0]) return "📊 この形の記録: まだありません";
    return "📊 この形の記録: 挑戦 " + r[0] + " 回・" + (judged === false ? "完成 " : "ミスなし完成 ") + r[1] + " 回" + (r[2] ? "・ベスト " + tpSec(r[2]) : "");
  }
  function tpResetProgress() {
    const n = Object.keys(TP_PROG).length;
    if (!n) { flashHint("消す記録はありません。", false); return; }
    if (!window.confirm("テンプレ練習の記録（" + n + " 形ぶんの挑戦数・ミスなし完成数・ベストタイム）を消します。元に戻せません。よろしいですか？")) return;
    TP_PROG = {};
    try { localStorage.removeItem(TP_PROG_KEY); } catch (e) {}
    if (G.mode === "honeycup") updateHoneycupStatus();
    flashHint("テンプレ練習の記録を消しました。", false);
  }

  // --- 形の解析（必要なミノと組める順）。結果は図の内容ごとに覚えておく ---
  const tpAnCache = {};
  function tpAnalyze(form, quick) {
    if (!TPS || !form || !Array.isArray(form.grid)) return null;
    const k = tpFormKey(form), c = tpAnCache[k];
    // 下調べ（quick）の結果は「組める／組めない」だけ。組めない理由が確定した形はそのまま使い、
    // 組める形（やさしい順をまだ探していない）と打ち切った形は、開いたときに本解析し直す。
    if (c && !(c.quick && !quick && (c.ok || c.status === "limit"))) return c;
    let r;
    try { r = TPS.analyze(form.grid, quick ? { limit: TP_BG_LIMIT, quick: true } : null); }
    catch (e) { r = { ok: false, status: "error", why: "解析中にエラーになりました", pieces: [], order: [], types: [] }; }
    r.quick = !!quick;
    tpAnCache[k] = r;
    return r;
  }
  // 必要なミノを決められる形か（自動で次へ進むときの行き先選び）。下調べの結果があればそれを使う
  function tpUsable(form) {
    const c = (TPS && form && Array.isArray(form.grid)) ? tpAnCache[tpFormKey(form)] : null;
    if (c && c.status !== "limit") return !!c.ok;
    const an = tpAnalyze(form, false);
    return !!(an && an.ok);
  }
  // 形セレクタに付ける ⚠（必要なミノを決められない図）。解析が済んだ形だけ付く。
  function tpWarnMark(form) {
    if (!TPS) return "";
    const c = tpAnCache[tpFormKey(form)];
    return (c && !c.ok && c.status !== "limit") ? "⚠ " : "";
  }
  // 形セレクタの ⚠ を、いま分かっている解析結果に合わせる（食い違う形があるときだけ作り直す）。
  // セレクタを開いている（フォーカスがある）間は作り直さず、閉じたとき（blur）にやり直す。
  let _tpJumpStale = false;
  function tpJumpRefresh() {
    const sel = $("tp-jump"); if (!sel) return;
    const forms = tpForms();
    let diff = false;
    for (let i = 0; i < forms.length && i < sel.options.length; i++) {
      if ((sel.options[i].textContent.indexOf("⚠") === 0) !== !!tpWarnMark(forms[i])) { diff = true; break; }
    }
    if (!diff) { _tpJumpStale = false; return; }
    if (document.activeElement === sel) { _tpJumpStale = true; return; }
    _tpJumpStale = false;
    buildFormJump();
  }
  // いまのテンプレの形を、操作の合間に少しずつ下調べする（セレクタの ⚠ と、自動で次へ進むときの飛ばし先のため）
  let _tpBgTimer = null;
  function tpAnalyzeBg() {
    if (_tpBgTimer) { clearTimeout(_tpBgTimer); _tpBgTimer = null; }
    if (!TPS) return;
    const forms = tpForms(), tplAt = tpTmpl;
    let i = 0;
    function slice() {
      _tpBgTimer = null;
      if (tplAt !== tpTmpl || G.mode !== "honeycup" || appView !== "game") return;
      const t0 = performance.now();
      while (i < forms.length && performance.now() - t0 < 8) {
        if (!tpAnCache[tpFormKey(forms[i])]) tpAnalyze(forms[i], true);
        i++;
      }
      if (i < forms.length) { _tpBgTimer = setTimeout(slice, 40); return; }
      tpJumpRefresh();
    }
    _tpBgTimer = setTimeout(slice, 120);
  }
  const TP_PIECE_ORDER = "IOTSZJL";
  function tpPieceList(types) {
    const cnt = {};
    for (let i = 0; i < types.length; i++) cnt[types[i]] = (cnt[types[i]] || 0) + 1;
    const out = [];
    for (let i = 0; i < TP_PIECE_ORDER.length; i++) {
      const p = TP_PIECE_ORDER[i];
      if (cnt[p]) out.push(cnt[p] > 1 ? (p + "×" + cnt[p]) : p);
    }
    return out.join("・");
  }
  // 状態欄の「ミノの出し方」の行
  function tpSupplyLine() {
    const an = G.hcAn;
    if (!TPS || !an) return "";
    if (!an.ok) return "⚠ この図は必要なミノを自動で決められないため、7種ランダムで出します（" + (an.why || "解析できない図") + "）。ミス判定はしません。";
    const list = tpPieceList(an.types);
    // 置き方の注意（解析で「これより やさしい順は無い」と確かめられた形だけ）
    const how = (an.easeSure && an.ease === 2) ? "\n※ T 以外にも、下で回して入れるミノがあります。"
      : (an.easeSure && an.ease === 1) ? "\n※ 横から滑り込ませるミノがあります。" : "";
    if (G.hcExact) return "🧩 先に、必要なミノ " + an.types.length + " 個（" + list + "）が組める順で来ます。そのあとは7種ランダム。" + how;
    return "🎲 7種ランダムで来ます（必要なミノ: " + list + "）";
  }

  // --- ミス判定 ---
  // 設置したミノが目標の内と外にまたがったらミス。「必要なミノだけ」のときは、目標にまったく入らない置き方もミス
  // （7種ランダムでは不要ミノを捨てる必要があるので、目標の外だけに置くのはミスにしない）。
  // 必要なミノを決められない図（⚠。消去後の残りの図など）は、ミノでぴったり敷き詰められないものが多く、
  // どう置いても目標の外へはみ出す。避けられない置き方をミスにしないよう、そういう形ではミス判定をしない（G.hcJudge=false）。
  // 返り値: null（ミスではない）/ { out: 目標の外に出たセル, kind: "straddle" | "outside" }
  function tpJudgePlacement(cells) {
    if (!G.hcJudge || G.hcDone || !G.hcTarget || !G.hcTarget.length || !G.hcTargetKey) return null;
    let inT = 0;
    const out = [];
    for (let i = 0; i < cells.length; i++) {
      if (G.hcTargetKey[cells[i][0] + "," + cells[i][1]]) inT++; else out.push([cells[i][0], cells[i][1]]);
    }
    if (!out.length) return null;
    if (inT > 0) return { out: out, kind: "straddle" };
    if (G.hcExact && G.pieces < G.hcNeed) return { out: out, kind: "outside" };
    return null;
  }

  // --- 完成後の自動進行 ---
  let _tpAutoTimer = null;
  // 予約を取り消す。取り消した予約があったら true（ヒントの「まもなく…」を書き換えるかどうかの判断に使う）
  function tpCancelAuto() {
    if (!_tpAutoTimer) return false;
    clearTimeout(_tpAutoTimer); _tpAutoTimer = null;
    return true;
  }
  function tpScheduleAuto() {
    tpCancelAuto();
    if (TP_PREFS.next === "manual") return;
    const id = G.hcAttempt;
    _tpAutoTimer = setTimeout(function () {
      _tpAutoTimer = null;
      // 形を替えた・戻した・メニューへ戻った・編集を開いた、のどれかなら進めない
      if (G.mode !== "honeycup" || appView !== "game" || ED.open || G.hcAttempt !== id || !G.hcDone) return;
      tpAdvance(TP_PREFS.next);
    }, TP_AUTO_MS);
  }
  // 次の出題へ。⚠の形（必要なミノを決められない図）は飛ばす。進める先が無ければ同じ形をもう一度。
  function tpAdvance(kind) {
    if (G.mode !== "honeycup") return;
    const forms = tpForms(), n = forms.length;
    if (!n) return;
    let to = hcPracIdx, skipped = false;
    if (kind === "seq") {
      for (let d = 1; d < n; d++) { const i = (hcPracIdx + d) % n; if (!TPS || tpUsable(forms[i])) { to = i; break; } skipped = true; }
    } else if (kind === "rand") {
      const idx = [];
      for (let i = 0; i < n; i++) if (i !== hcPracIdx) idx.push(i);
      finShuffle(idx);
      for (let j = 0; j < idx.length; j++) { if (!TPS || tpUsable(forms[idx[j]])) { to = idx[j]; break; } skipped = true; }
    }
    const moved = (to !== hcPracIdx);
    hcPracIdx = to;
    setupHoneycupBoard(); // 形セレクタの ⚠ も、いま分かった解析結果に合わせ直す（tpJumpRefresh）
    if (moved) flashHint("▶ 次の形へ（" + (to + 1) + " / " + n + "）" + (skipped ? "。⚠ の形は飛ばしました。" : ""), false);
    else flashHint("🔁 同じ形をもう一度" + ((kind === "seq" || kind === "rand") && n > 1 ? "（ほかの形はすべて ⚠ のため）。" : "。"), false);
  }
  // 「次の形」操作（N キー / Joy-Con ZR）。完成後の進み方が「ランダムな形へ」ならランダム、それ以外は一覧の次の形。
  function tpNextAction() {
    if (G.mode === "lst") { lstSkip(); return; } // LST積み: いまのラウンドを飛ばして次へ
    if (G.mode === "dasdrill") { dasSkip(); return; } // DAS練習: 別の問題へ（集計しない）
    if (G.mode !== "honeycup" || ED.open) return;
    // 形が1つだけのテンプレでは、盤面を作り直さない（ZR の押し間違いが「やり直し」になるのを防ぐ。やり直しは R／＋）
    if (tpForms().length < 2) {
      const rk = keyForAction("reset");
      flashHint("このテンプレは形が1つだけです" + (rk ? "（やり直すときは " + rk + "）" : "") + "。", false);
      return;
    }
    if (TP_PREFS.next === "rand") honeycupRandomForm(); else honeycupNext(1);
  }
  function tpPanelRefresh() {
    // 形の解析（js/tp_solver.js）を読み込めていないときは、実際の動きに合わせて「7種ランダム」と表示する（保存済みの設定は変えない）
    const a = $("tp-supply"); if (a) { a.value = TPS ? TP_PREFS.supply : "bag"; a.disabled = !TPS; }
    const b = $("tp-next"); if (b) b.value = TP_PREFS.next;
    tpKeyNotes();
  }
  // 操作のキー名とパッドのボタン名を並べた表記（例: 「N キー／Joy-Con ZR」）。割当を外しているほうは出さない
  function keyPadWords(act) {
    const k = keyForAction(act);
    let p = (PAD_MAP[act] && padDisp(PAD_MAP[act]) !== "（なし）") ? padDisp(PAD_MAP[act]) : "";
    // 説明文では、操作設定の短い表記（L押・R押）を読み下す
    p = p.replace(/L押/g, "左スティック押し込み").replace(/R押/g, "右スティック押し込み");
    return [k ? k + " キー" : "", p ? "Joy-Con " + p : ""].filter(Boolean).join("／");
  }
  // パネルの説明文に出すキー／ボタン名を、いまの操作設定に合わせる（割当を外しているときは、その部分を出さない）
  function tpKeyNotes() {
    const both = keyPadWords;
    const g = $("tp-key-guide"), n = $("tp-key-next");
    const gs = both("guide"), ns = both("next"), rk = keyForAction("reset");
    if (g) g.textContent = gs ? "・" + gs + "でも切替" : "";
    if (n) n.textContent = (rk ? rk + "＝やり直し／" : "") + (ns ? ns + "＝次の形／" : "") + "▶＝次の形。";
    // LST積み∞ のパネルも同じ操作（次へ＝このラウンドを飛ばす／ガイド切替）を使う
    const lg = $("lst-key-guide"), ln = $("lst-key-next");
    if (lg) lg.textContent = gs ? "（" + gs + "でも切替）" : "";
    if (ln) ln.textContent = [rk ? rk + "＝最初から" : "", ns ? ns + "＝このラウンドを飛ばす" : ""].filter(Boolean).join("／") + ((rk || ns) ? "。" : "");
    const lb = $("lst-key-battle"), us = both("undo");
    if (lb) lb.textContent = [rk ? rk + "＝最初から" : "", us ? us + "＝1 手戻す" : ""].filter(Boolean).join("／") + ((rk || us) ? "。" : "");
    // DAS練習のパネル（リセット＝同じ問題をやり直す／次へ＝別の問題）
    // （このモードは Joy-Con でも使うので、やり直しもキーとパッドの両方で書く。Joy-Con の R ボタンはホールド）
    const dn = $("das-key-next"), rs = both("reset");
    if (dn) dn.textContent = [rs ? rs + "＝同じ問題をやり直す" : "", ns ? ns + "＝別の問題にする" : ""].filter(Boolean).join("、") + ((rs || ns) ? "。" : "");
  }
  function tpSetSupply(v) {
    if (TP_SUPPLY.indexOf(v) < 0) return;
    TP_PREFS.supply = v; tpPrefsSave(); tpPanelRefresh();
    if (G.mode !== "honeycup") return;
    setupHoneycupBoard(); // 出し方を替えたら、この形を最初から
    flashHint(v === "exact" ? "🧩 必要なミノを先に、組める順で出します（この形を最初から）。" : "🎲 7種ランダムで出します（この形を最初から）。", false);
  }
  function tpSetNext(v) {
    if (TP_NEXT.indexOf(v) < 0) return;
    TP_PREFS.next = v; tpPrefsSave(); tpPanelRefresh();
    if (v === "manual") tpCancelAuto();
    flashHint("完成したら: " + TP_NEXT_LABEL[v] + (v === "manual" ? "" : "（約1秒後に自動で進みます）"), false);
  }

  function setupHoneycupBoard() {
    const form = tpForms()[hcPracIdx];
    tpCancelAuto(); // 完成後の「自動で次へ」の予約は、盤面を作り直したら必ず取り消す
    // 形の切替では必ず盤面状態を作り直す（ゲームオーバー解除・スタッツ0）。
    // 以前はゲームオーバー後に形を替えても G.over が残り、Rを押すまで動かせなかった。
    G.over = false; G.active = null;
    G.lines = 0; G.pieces = 0; G.tspins = 0; G.pcs = 0;
    G.lastRotation = false; G.lastKick = 0; G.lastClearLabel = "";
    G.grid = E.emptyGrid();
    G.bag = []; G.queue = []; G.hold = null; G.canHold = true; G.history = [];
    G.hcDone = false; G.hcTrimRows = 0;
    // この回（盤面を作ってから完成まで）の状態: ミノの出し方・ミス・計測・記録済みか
    G.hcExact = false; G.hcNeed = 0; G.hcAn = null; G.hcKey = ""; G.hcOrder = null;
    G.hcMiss = 0; G.hcDirty = false; G.hcBad = []; G.hcT0 = 0; G.hcJudge = false; G.hcMissHint = false;
    G.hcCounted = false; G.hcRecorded = false; G.hcAttempt = (G.hcAttempt || 0) + 1;
    if (!form) {
      // 表示できる形が無い（すべて非表示など）。空の盤面で操作だけはできる状態にする。
      G.hcTarget = []; G.hcTargetKey = {}; G.hcPrefillKey = {};
      ensureQueue(6); spawnFromQueue();
      updateHoneycupStatus();
      flashHint("表示できる形がありません。「非表示の管理」から復元するか、別のテンプレを選んでください。", true);
      render(); return;
    }
    const pc = hcSetupCells(form);
    for (let i = 0; i < pc.prefill.length; i++) { const p = pc.prefill[i]; G.grid[p[0]][p[1]] = HC_GRAY; }
    // 土台が出現位置を塞ぐ形（TSTタワーなど）は、塞いでいる最上段の土台だけ空けて始める
    // （そのままだと選んだ瞬間にゲームオーバーになる）。目標セルは動かさない。
    let trim = 0;
    while (trim < 4 && hcSpawnBlocked(G.grid)) { for (let c = 0; c < COLS; c++) if (G.grid[trim][c] === HC_GRAY) G.grid[trim][c] = null; trim++; }
    G.hcTrimRows = trim;
    G.hcTarget = pc.target;
    G.hcTargetKey = {}; for (let i = 0; i < pc.target.length; i++) G.hcTargetKey[pc.target[i][0] + "," + pc.target[i][1]] = pc.target[i][2];
    G.hcPrefillKey = {}; for (let i = 0; i < pc.prefill.length; i++) { if (pc.prefill[i][0] < trim) continue; G.hcPrefillKey[pc.prefill[i][0] + "," + pc.prefill[i][1]] = 1; }
    // 必要なミノだけを、組める順（毎回ランダムな有効順）で先頭に並べる。使い切ったあとは従来どおり 7 種ランダムが続く。
    // 図からミノを決められない形（⚠）と、出し方が「7種ランダム」のときは何もしない。
    G.hcKey = tpFormKey(form);
    G.hcAn = tpAnalyze(form, false);
    G.hcJudge = !!(G.hcAn && G.hcAn.ok); // ミス判定は、必要なミノを決められた形だけ（tpJudgePlacement の説明を参照）
    if (G.hcAn && G.hcAn.ok && TP_PREFS.supply === "exact") {
      let ord = null;
      try { ord = TPS.reorder(form.grid, G.hcAn, Math.random); } catch (e) { ord = null; }
      if (!Array.isArray(ord) || ord.length !== G.hcAn.pieces.length) ord = G.hcAn.order;
      const seq = [];
      for (let i = 0; i < ord.length; i++) { const p = G.hcAn.pieces[ord[i]]; if (p && E.PIECES[p.piece]) seq.push(p.piece); }
      if (seq.length === G.hcAn.pieces.length) { G.bag = seq; G.hcExact = true; G.hcNeed = seq.length; G.hcOrder = ord.slice(); }
    }
    // 本解析で ⚠ と分かった形（この形や、自動で次へ進むときに調べた形）を、形セレクタの表示にも反映する
    tpJumpRefresh();
    ensureQueue(6); spawnFromQueue();
    updateHoneycupStatus();
    // 前の盤面のヒント（ミスの知らせ・完成の文・「まもなく…」）を残さない。呼び出し側が続けて自分の文を出す場合は、そちらで上書きされる。
    flashHint("形 " + (hcPracIdx + 1) + " / " + tpForms().length + "：薄い色の目標形を組めば完成です。", false);
    render();
  }
  function tpEscape(s) { return String(s == null ? "" : s).replace(/[&<>]/g, function (m) { return m === "&" ? "&amp;" : m === "<" ? "&lt;" : "&gt;"; }); }
  function tpBestPct(t) { // テンプレ内フォームの最高成功率（無ければnull）
    let best = null;
    (t.forms || []).forEach(function (f) { if (f.percent != null && (best == null || f.percent > best)) best = f.percent; });
    return best;
  }
  // 8テンプレを一覧ボタンで描画（初回 buildUI で1回）
  function tpCategoryOf(t) {
    return t.category || (t.id === "user" ? "ユーザー取込" : "開幕・その他");
  }
  function buildTemplateList() {
    const root = $("tp-list"); if (!root) return;
    root.innerHTML = "";
    let lastCat = null;
    for (let i = 0; i < TP_TEMPLATES.length; i++) {
      const t = TP_TEMPLATES[i];
      if (!tplSelectable(t)) continue; // 非表示テンプレ・全形を非表示にしたテンプレはスキップ（選ぶと盤面が空で固まるため）
      const cat = tpCategoryOf(t);
      if (cat !== lastCat) {
        const h = document.createElement("div");
        h.className = "tp-cat"; h.textContent = cat;
        root.appendChild(h); lastCat = cat;
      }
      const b = document.createElement("button");
      b.className = "tp-item" + (i === tpTmpl ? " active" : "") + (t.editable ? " mine" : "");
      b.setAttribute("data-i", i);
      const bp = tpBestPct(t);
      const visN = tpVisibleEntries(t).length;
      const sub = visN + " 形" + (bp != null ? "・最高" + bp + "%" : "") + (t.editable ? "・自作" : "");
      b.innerHTML = "<b>" + tpEscape(t.title) + "</b><small>" + sub + "</small>";
      (function (idx) { b.addEventListener("click", function () { honeycupSelectTemplate(idx); }); })(i);
      root.appendChild(b);
    }
  }
  function highlightTemplateList() {
    const root = $("tp-list"); if (!root) return;
    const items = root.querySelectorAll(".tp-item");
    for (let i = 0; i < items.length; i++) {
      items[i].classList.toggle("active", Number(items[i].getAttribute("data-i")) === tpTmpl);
    }
  }
  // 形ジャンプ用セレクタを現テンプレのフォームで再構築
  function buildFormJump() {
    const sel = $("tp-jump"); if (!sel) return;
    const forms = tpForms();
    let html = "";
    for (let i = 0; i < forms.length; i++) {
      const f = forms[i];
      const pct = (f.percent != null) ? (" " + f.percent + "%") : "";
      const cm = f.comment ? (" " + f.comment) : "";
      let label = tpWarnMark(f) + "形 " + (i + 1) + pct + cm; // ⚠=必要なミノを自動で決められない図（7種ランダムで出す）
      if (label.length > 28) label = label.slice(0, 27) + "…";
      html += '<option value="' + i + '">' + tpEscape(label) + "</option>";
    }
    sel.innerHTML = html;
    sel.value = String(hcPracIdx);
  }
  function honeycupSelectTemplate(i) {
    if (!(i >= 0 && i < TP_TEMPLATES.length)) return;
    tpTmpl = i; hcPracIdx = 0;
    startHoneycup();
  }
  function honeycupRandomForm() {
    const n = tpForms().length; if (!n) return;
    let i = Math.floor(Math.random() * n);
    if (n > 1 && i === hcPracIdx) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n; // 直前と同じ形は引かない
    hcPracIdx = i;
    if (G.mode !== "honeycup") { startHoneycup(); return; }
    setupHoneycupBoard();
  }
  // 盤面上に一瞬の達成演出を出す（CSSアニメ）
  let _tpFlashTimer = null;
  function showCompletion(msg) {
    const el = $("tp-flash"); if (!el) return;
    el.textContent = msg || "完成！";
    el.classList.remove("show"); void el.offsetWidth; // アニメ再始動のためreflow
    el.classList.add("show");
    if (_tpFlashTimer) clearTimeout(_tpFlashTimer);
    _tpFlashTimer = setTimeout(function () { el.classList.remove("show"); }, 950);
  }

  // --- テト譜(fumen)取込 → テンプレ練習の自作フォーム（永続化＝localStorage） ---
  const TP_USER_KEY = "tt_user_forms_v1";
  function tpLoadUserForms() { try { const a = JSON.parse(localStorage.getItem(TP_USER_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function tpSaveUserForms(forms) { try { localStorage.setItem(TP_USER_KEY, JSON.stringify(forms)); } catch (e) {} }
  function tpUserTemplate() {
    for (let i = 0; i < TP_TEMPLATES.length; i++) if (TP_TEMPLATES[i].id === "user") return TP_TEMPLATES[i];
    const t = { id: "user", title: "ユーザー取込", source: "", total: 0, forms: [] }; TP_TEMPLATES.push(t); return t;
  }
  function tpLoadUserIntoTemplates() {
    const stored = tpLoadUserForms(); if (!stored.length) return;
    const t = tpUserTemplate();
    t.forms = stored.map(function (f) { return { grid: f.grid, percent: null, pieces: "", comment: f.comment || "取込" }; });
    t.total = t.forms.length;
  }
  // 色盤面(2D color/null) → grid文字行配列（X=灰土台 / I..S=ミノ / _=空。上下空行トリム）
  function tpBoardToGrid(board) {
    if (!Array.isArray(board)) return [];
    const rows = [];
    for (let r = 0; r < board.length; r++) {
      let s = ""; const row = board[r] || [];
      for (let c = 0; c < COLS; c++) {
        const v = row[c];
        if (!v) s += "_"; else if (SETUP_GRAYS[v]) s += "X"; else s += (COLOR_TO_PIECE[v] || "X");
      }
      rows.push(s);
    }
    while (rows.length && /^_+$/.test(rows[rows.length - 1])) rows.pop();
    while (rows.length && /^_+$/.test(rows[0])) rows.shift();
    return rows;
  }
  function tpGridHasColored(g) { for (let i = 0; i < g.length; i++) if (/[ILOZTJS]/.test(g[i])) return true; return false; }
  function tpGridColored(g) { let n = 0; for (let i = 0; i < g.length; i++) { const m = g[i].match(/[ILOZTJS]/g); if (m) n += m.length; } return n; }
  function importTemplateFromFumen(allPages) {
    const ta = $("fumen-text"); const str = ta ? ta.value.trim() : "";
    if (!str) { flashHint("テト譜(v115@...)を貼り付けてください。", true); return; }
    if (!window.TT_FUMEN) { flashHint("fumenデコーダが読み込まれていません。", true); return; }
    let grids = [];
    try {
      if (allPages) {
        const pages = window.TT_FUMEN.decodePages(str);
        for (let i = 0; i < pages.length; i++) { const g = tpBoardToGrid(setupPageBoard(pages[i])); if (tpGridHasColored(g) && tpGridColored(g) % 4 === 0) grids.push(g); }
      } else {
        const res = window.TT_FUMEN.toTargetField(str);
        // デコーダが返した本当の原因を表示する（以前は常に「置くミノが含まれていません」になっていた）
        if (res && res.error) { flashHint("テト譜の解釈に失敗しました: " + res.error, true); return; }
        const g = tpBoardToGrid(res && res.field); if (tpGridHasColored(g)) grids.push(g);
      }
    } catch (e) { flashHint("テト譜の解釈に失敗しました: " + ((e && e.message) || e), true); return; }
    const seen = {}, uniq = [];
    grids.forEach(function (g) { const k = g.join("|"); if (!seen[k]) { seen[k] = 1; uniq.push(g); } });
    grids = uniq;
    if (!grids.length) { flashHint("置くミノ(色)が含まれていませんでした（灰のみ/空、または手数が不正）。", true); return; }
    const t = tpUserTemplate(), stored = tpLoadUserForms(), startLen = t.forms.length;
    grids.forEach(function (g) {
      const cm = "取込（" + (tpGridColored(g) / 4) + "ミノ）";
      t.forms.push({ grid: g, percent: null, pieces: "", comment: cm });
      stored.push({ grid: g, comment: cm });
    });
    t.total = t.forms.length; tpSaveUserForms(stored);
    tpTmpl = TP_TEMPLATES.indexOf(t); hcPracIdx = startLen;
    buildTemplateList(); startHoneycup();
    flashHint(grids.length + " 件を「ユーザー取込」に追加しました。テンプレ練習で挑戦できます。", false);
    if (ta) ta.value = "";
  }
  function clearUserForms() {
    const idx = (function () { for (let i = 0; i < TP_TEMPLATES.length; i++) if (TP_TEMPLATES[i].id === "user") return i; return -1; })();
    const n = idx >= 0 ? TP_TEMPLATES[idx].forms.length : tpLoadUserForms().length;
    if (!n) { flashHint("取込フォームはありません。", false); return; }
    if (!confirm("取込フォーム " + n + " 件をすべて削除します。元に戻せません。よろしいですか？")) return;
    const cur = tpCurTemplate(); // 選択中のテンプレ（削除で番号がずれても同じテンプレを選び直す）
    tpSaveUserForms([]);
    if (idx >= 0) TP_TEMPLATES.splice(idx, 1);
    const ni = cur ? TP_TEMPLATES.indexOf(cur) : -1;
    if (ni >= 0) tpTmpl = ni; else { tpTmpl = firstVisibleTpl(); hcPracIdx = 0; }
    buildTemplateList();
    if (G.mode === "honeycup") { if (ni >= 0) updateHoneycupStatus(); else startHoneycup(); }
    flashHint("取込フォームを全消去しました。", false);
  }

  // ========================================================================
  //  テンプレ編集機能：自作テンプレ(追加/編集/削除) ＋ 組み込み(非表示) ＋ セルエディタ
  // ========================================================================
  const TP_TPL_KEY = "tt_user_templates_v1";  // 自作テンプレ [{id,title,forms:[{grid,comment}]}]
  const TP_HIDE_KEY = "tt_hidden_v1";         // 非表示: {tpl:{id:1}, form:{"id#oi":1}}
  const EDIT_ROWS = 14;                       // セルエディタの編集可能行数(下詰め)
  const ED_BRUSHES = ["_", "X", "I", "O", "T", "S", "Z", "J", "L"]; // 空/土台/各ミノ
  function tpLoadCustom() { try { const a = JSON.parse(localStorage.getItem(TP_TPL_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function tpSaveCustom(list) { try { localStorage.setItem(TP_TPL_KEY, JSON.stringify(list)); } catch (e) {} }
  function tpLoadHidden() { try { const o = JSON.parse(localStorage.getItem(TP_HIDE_KEY) || "{}"); return { tpl: (o && o.tpl) || {}, form: (o && o.form) || {} }; } catch (e) { return { tpl: {}, form: {} }; } }
  function tpSaveHidden() { try { localStorage.setItem(TP_HIDE_KEY, JSON.stringify(tpHidden)); } catch (e) {} }
  let tpHidden = tpLoadHidden();
  // v84 で「LST積み」の 8 形を別の形に差し替えた。旧い形に付けた「この形を非表示」の印（形の番号で記録）が、
  // 同じ番号の新しい形に当たらないよう、一度だけ外す（テンプレごとの非表示と、ほかのテンプレの印はそのまま）。
  // 「済み」の目印は新しいキーに持つ（既存のキーの形式は変えない）。
  (function () {
    const MARK = "tt_hidden_lst_v84";
    try {
      if (localStorage.getItem(MARK)) return;
      let hit = false;
      if (tpHidden.form && typeof tpHidden.form === "object") {
        Object.keys(tpHidden.form).forEach(function (k) { if (k.indexOf("lst_stacking#") === 0) { delete tpHidden.form[k]; hit = true; } });
      }
      if (hit) tpSaveHidden();
      localStorage.setItem(MARK, "1");
    } catch (e) {}
  })();
  function isTplHidden(id) { return !!(tpHidden.tpl && tpHidden.tpl[id]); }
  function isFormHidden(id, oi) { return !!(tpHidden.form && tpHidden.form[id + "#" + oi]); }
  function tpIsEditable(t) { return !!(t && (t.id === "user" || t.editable)); }
  function findTpById(id) { for (let i = 0; i < TP_TEMPLATES.length; i++) if (TP_TEMPLATES[i].id === id) return TP_TEMPLATES[i]; return null; }
  // 表示できるテンプレ（非表示でなく、見える形が1つ以上ある）か
  function tplSelectable(t) { return !!t && !isTplHidden(t.id) && tpVisibleEntries(t).length > 0; }
  function firstVisibleTpl() { for (let i = 0; i < TP_TEMPLATES.length; i++) if (tplSelectable(TP_TEMPLATES[i])) return i; return 0; }
  function visIndexOf(t, oi) { const v = tpVisibleEntries(t); for (let i = 0; i < v.length; i++) if (v[i].oi === oi) return i; return 0; }
  // 自作テンプレをTP_TEMPLATESへ反映（再読込: 既存editableを除去して入れ直す）
  function tpLoadCustomIntoList() {
    for (let i = TP_TEMPLATES.length - 1; i >= 0; i--) if (TP_TEMPLATES[i].editable) TP_TEMPLATES.splice(i, 1);
    tpLoadCustom().forEach(function (t) {
      TP_TEMPLATES.push({ id: t.id, title: t.title || "自作", source: "", category: "自作", editable: true,
        total: (t.forms || []).length, forms: (t.forms || []).map(function (f) { return { grid: f.grid, percent: null, pieces: "", comment: f.comment || "" }; }) });
    });
  }
  function persistCustom() {
    const out = [];
    TP_TEMPLATES.forEach(function (t) { if (t.editable) out.push({ id: t.id, title: t.title, forms: t.forms.map(function (f) { return { grid: f.grid, comment: f.comment || "" }; }) }); });
    tpSaveCustom(out);
  }
  function persistEditable(t) { // 編集可テンプレを適切なストアへ保存（user=取込ストア / それ以外=自作ストア）
    if (!t) return;
    if (t.id === "user") tpSaveUserForms(t.forms.map(function (f) { return { grid: f.grid, comment: f.comment || "" }; }));
    else persistCustom();
  }

  // ---- セルエディタ ----
  const ED = { open: false, mode: "new", tmplIdx: -1, formOi: -1, brush: "X", grid: null,
    tool: "cell", rot: 0, cr: EDIT_ROWS - 3, cc: 4, undo: [], redo: [], _painting: false, _strokeErase: false };
  const edNav = { dir: "", start: 0, last: 0, fired: false }; // Joy-Conカーソルのリピート
  function edEmptyGrid() { const g = []; for (let r = 0; r < EDIT_ROWS; r++) { const row = []; for (let c = 0; c < COLS; c++) row.push("_"); g.push(row); } return g; }
  function edClone(g) { return g.map(function (row) { return row.slice(); }); }
  function edLoadGridFrom(formGrid) {
    const g = edEmptyGrid();
    if (Array.isArray(formGrid)) {
      const H = formGrid.length;
      for (let i = 0; i < H; i++) { const er = EDIT_ROWS - H + i; if (er < 0 || er >= EDIT_ROWS) continue; const s = formGrid[i] || ""; for (let c = 0; c < COLS; c++) { const ch = s[c] || "_"; g[er][c] = (ch === "X" || /[ILOZTJS]/.test(ch)) ? ch : "_"; } }
    }
    return g;
  }
  function edGridToForm() { // 14行→文字列配列、上下の全空行をトリム
    let rows = ED.grid.map(function (r) { return r.join(""); });
    while (rows.length && /^_+$/.test(rows[rows.length - 1])) rows.pop();
    while (rows.length && /^_+$/.test(rows[0])) rows.shift();
    return rows;
  }
  function edColorFor(ch) { return ch === "X" ? HC_GRAY : (/[ILOZTJS]/.test(ch) ? hcPieceColor(ch) : ""); }
  // ---- 取消/やり直し ----
  function edPush() { if (!ED.grid) return; ED.undo.push(edClone(ED.grid)); if (ED.undo.length > 50) ED.undo.shift(); ED.redo.length = 0; edUpdateUndoBtns(); }
  function edUndo() { if (!ED.undo.length) return; ED.redo.push(edClone(ED.grid)); ED.grid = ED.undo.pop(); edRefreshGridDom(); edUpdateUndoBtns(); }
  function edRedo() { if (!ED.redo.length) return; ED.undo.push(edClone(ED.grid)); ED.grid = ED.redo.pop(); edRefreshGridDom(); edUpdateUndoBtns(); }
  function edUpdateUndoBtns() { const u = $("btn-ed-undo"), r = $("btn-ed-redo"); if (u) u.disabled = !ED.undo.length; if (r) r.disabled = !ED.redo.length; }
  // ---- 描画 ----
  function edBuildGridDom() {
    const root = $("tpl-ed-grid"); if (!root) return;
    root.innerHTML = ""; root.style.gridTemplateColumns = "repeat(" + COLS + ", 1fr)";
    for (let r = 0; r < EDIT_ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cell = document.createElement("div");
      cell.className = "ed-cell"; cell.setAttribute("data-r", r); cell.setAttribute("data-c", c);
      root.appendChild(cell);
    }
    if (!root._wired) {
      root._wired = true;
      root.addEventListener("pointerdown", edGridPointerDown);
      root.addEventListener("pointermove", edGridPointerMove);
      window.addEventListener("pointerup", edGridPointerUp);
    }
    edRefreshGridDom();
  }
  function edRefreshGridDom() {
    const root = $("tpl-ed-grid"); if (!root) return;
    const cells = root.querySelectorAll(".ed-cell");
    for (let k = 0; k < cells.length; k++) { const el = cells[k]; const r = +el.getAttribute("data-r"), c = +el.getAttribute("data-c"); const ch = ED.grid[r][c]; const col = edColorFor(ch); el.style.background = col || ""; el.classList.toggle("empty", ch === "_"); el.classList.toggle("ed-cursor", r === ED.cr && c === ED.cc); el.textContent = (ch === "X" || ch === "_") ? "" : ch; }
  }
  function edCellOfEvent(e) {
    let cell = e.target && e.target.closest && e.target.closest(".ed-cell");
    if (!cell && typeof document.elementFromPoint === "function") { const el = document.elementFromPoint(e.clientX, e.clientY); cell = el && el.closest && el.closest(".ed-cell"); }
    return cell;
  }
  function edGridPointerDown(e) {
    const cell = edCellOfEvent(e); if (!cell) return;
    const r = +cell.getAttribute("data-r"), c = +cell.getAttribute("data-c");
    ED.cr = r; ED.cc = c;
    if (e.preventDefault) e.preventDefault();
    if (ED.tool === "mino") { // ★ミノは「なぞって描く」→離した時に正しい形か判定
      ED._drawing = true; ED._drawBefore = edClone(ED.grid); ED._drawSet = {};
      edDrawAdd(r, c); edRefreshGridDom(); return;
    }
    edPush();
    ED._painting = true;
    ED._strokeErase = (ED.brush === "_") || (ED.grid[r][c] === ED.brush);
    edApplyAt(r, c); edRefreshGridDom();
  }
  function edGridPointerMove(e) {
    const cell = edCellOfEvent(e); if (!cell) return;
    const r = +cell.getAttribute("data-r"), c = +cell.getAttribute("data-c");
    if (ED.tool === "mino") { if (!ED._drawing) return; ED.cr = r; ED.cc = c; edDrawAdd(r, c); edRefreshGridDom(); return; }
    if (!ED._painting) return;
    ED.cr = r; ED.cc = c; edApplyAt(r, c); edRefreshGridDom();
  }
  function edGridPointerUp() {
    if (ED.tool === "mino" && ED._drawing) {
      ED._drawing = false;
      const keys = Object.keys(ED._drawSet || {});
      if (edValidateDraw(keys)) { // 正しいミノの形（向き自由）→確定（取消用に前状態を積む）
        ED.undo.push(ED._drawBefore); if (ED.undo.length > 50) ED.undo.shift(); ED.redo.length = 0; edUpdateUndoBtns();
      } else { // 形になっていない→描かない（元に戻す）
        ED.grid = ED._drawBefore;
        if (keys.length >= 2) flashHint("「" + ED.brush + "」ミノの形（4マス・向きは自由）になぞってください。", true);
      }
      ED._drawSet = {}; ED._drawBefore = null; edRefreshGridDom(); return;
    }
    ED._painting = false;
  }
  function edDrawAdd(r, c) { if (!ED.grid || r < 0 || r >= EDIT_ROWS || c < 0 || c >= COLS) return; const k = r + "," + c; if (ED._drawSet[k]) return; ED._drawSet[k] = 1; ED.grid[r][c] = ED.brush; }
  // 描いた4マスが、選択中ミノの形（4回転いずれか）と一致するか
  function edPieceSig(cells) { let mr = 99, mc = 99; for (let i = 0; i < cells.length; i++) { if (cells[i][0] < mr) mr = cells[i][0]; if (cells[i][1] < mc) mc = cells[i][1]; } return cells.map(function (p) { return [p[0] - mr, p[1] - mc]; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (p) { return p[0] + ":" + p[1]; }).join(" "); }
  function edValidateDraw(keys) {
    if (keys.length !== 4) return false;
    const cells = keys.map(function (k) { return k.split(",").map(Number); });
    const sig = edPieceSig(cells);
    const st = (E.PIECES[ED.brush] && E.PIECES[ED.brush].states) || [];
    for (let i = 0; i < st.length; i++) if (edPieceSig(st[i]) === sig) return true;
    return false;
  }
  function edApplyAt(r, c) { if (!ED.grid || r < 0 || r >= EDIT_ROWS || c < 0 || c >= COLS) return; ED.grid[r][c] = ED._strokeErase ? "_" : ED.brush; }
  // ---- ミノスタンプ ----
  function edStampAt(r, c) {
    const L = /[ILOZTJS]/.test(ED.brush) ? ED.brush : "T";
    const off = (E.PIECES[L] && E.PIECES[L].states[ED.rot]) || null; if (!off) return;
    let minr = 99, minc = 99; off.forEach(function (o) { if (o[0] < minr) minr = o[0]; if (o[1] < minc) minc = o[1]; });
    const cells = off.map(function (o) { return [r + (o[0] - minr), c + (o[1] - minc)]; });
    if (cells.some(function (p) { return p[0] < 0 || p[0] >= EDIT_ROWS || p[1] < 0 || p[1] >= COLS; })) { flashHint("はみ出すため置けません。位置/回転を変えてください。", true); return; }
    cells.forEach(function (p) { ED.grid[p[0]][p[1]] = L; });
  }
  function edCellAt(r, c) { // カーソル/キーの主入力
    if (ED.tool === "mino") { edPush(); edStampAt(r, c); edRefreshGridDom(); }
    else { edPush(); ED.grid[r][c] = (ED.grid[r][c] === ED.brush) ? "_" : ED.brush; edRefreshGridDom(); }
  }
  // ---- 補助ツール ----
  function edMirror() {
    if (!ED.grid) return; edPush();
    const MIR = { J: "L", L: "J", S: "Z", Z: "S", T: "T", I: "I", O: "O", X: "X", "_": "_" };
    for (let r = 0; r < EDIT_ROWS; r++) { const row = ED.grid[r], nr = []; for (let c = COLS - 1; c >= 0; c--) nr.push(MIR[row[c]] || row[c]); ED.grid[r] = nr; }
    edRefreshGridDom();
  }
  function edFillFloor() { if (!ED.grid) return; edPush(); for (let c = 0; c < COLS; c++) ED.grid[EDIT_ROWS - 1][c] = "X"; edRefreshGridDom(); }
  function edClear() { if (!ED.grid) return; edPush(); ED.grid = edEmptyGrid(); edRefreshGridDom(); }
  function edMoveCursor(dr, dc) { if (!ED.grid) return; ED.cr = Math.max(0, Math.min(EDIT_ROWS - 1, ED.cr + dr)); ED.cc = Math.max(0, Math.min(COLS - 1, ED.cc + dc)); edRefreshGridDom(); }
  // ---- ブラシ / ツール（セル⇔ミノ）/ 回転 ----
  // ブラシ選択でモードを自動決定: ミノ(I/O/T/S/Z/J/L)を選ぶと「そのミノの形で置く」／空・土台は1マス塗り
  function edSetBrush(b) {
    ED.brush = b;
    ED.tool = /[ILOZTJS]/.test(b) ? "mino" : "cell";
    const root = $("tpl-ed-brush"); if (root) { const bs = root.querySelectorAll(".ed-brush"); for (let i = 0; i < bs.length; i++) bs[i].classList.toggle("sel", bs[i].getAttribute("data-brush") === b); }
    const mt = $("ed-mino-tools"); if (mt) mt.style.display = (ED.tool === "mino") ? "" : "none";
    edUpdateRotLabel();
  }
  function edCycleBrush(d) { let i = ED_BRUSHES.indexOf(ED.brush); if (i < 0) i = 0; i = (i + d + ED_BRUSHES.length) % ED_BRUSHES.length; edSetBrush(ED_BRUSHES[i]); }
  function edRotate() { ED.rot = (ED.rot + 1) % 4; edUpdateRotLabel(); }
  function edUpdateRotLabel() { const el = $("btn-ed-rot"); if (el) el.textContent = "向き " + (ED.rot + 1) + "/4"; }
  function edShow(on) {
    ED.open = on; const m = $("tpl-modal");
    // 編集を開いたら、完成後の「自動で次へ」の予約は取り消す（すぐ閉じても進まない）。ヒントの「まもなく…」も書き換える
    if (on && tpCancelAuto()) flashHint("編集を開いたので、自動で次へ進むのは取り消しました。", false);
    // 閉じるとき、名前/メモ欄に残ったフォーカスを外す（古いブラウザでは非表示の入力欄にフォーカスが残り、
    // 「文字入力中」と判定されてゲームのキーが効かなくなるため）
    if (!on && m) { const ae = document.activeElement; if (ae && ae !== document.body && m.contains(ae)) { try { ae.blur(); } catch (e) {} } }
    if (m) m.style.display = on ? "" : "none";
    if (!on) { ED._painting = false; if (typeof pad !== "undefined" && pad) { padPrevReset(); pad._plusPrev = false; pad._plusConsumed = true; } }
  }
  function edBuildBrushes() {
    const root = $("tpl-ed-brush"); if (!root || root._built) return; root._built = true;
    const labels = { "_": "空(消す)", "X": "土台" };
    ED_BRUSHES.forEach(function (b) {
      const btn = document.createElement("button"); btn.className = "ed-brush"; btn.setAttribute("data-brush", b);
      btn.textContent = labels[b] || b;
      if (b === "X") btn.style.background = HC_GRAY; else if (/[ILOZTJS]/.test(b)) btn.style.background = hcPieceColor(b);
      btn.addEventListener("click", function () { edSetBrush(b); });
      root.appendChild(btn);
    });
  }
  function edOpenReset() { ED.undo = []; ED.redo = []; ED.cr = EDIT_ROWS - 3; ED.cc = 4; ED.rot = 0; edUpdateUndoBtns(); }
  function edOpenNew() {
    edBuildBrushes();
    ED.mode = "new"; ED.tmplIdx = -1; ED.formOi = -1; ED.grid = edEmptyGrid(); edOpenReset();
    if ($("tpl-ed-title")) $("tpl-ed-title").textContent = "新規テンプレを作成";
    if ($("tpl-ed-name")) $("tpl-ed-name").value = "自作";
    if ($("tpl-ed-comment")) $("tpl-ed-comment").value = "";
    edSetBrush("X"); edBuildGridDom(); edShow(true);
  }
  function edOpenEditCurrent() {
    const t = tpCurTemplate(); if (!t) return;
    const oi = tpCurOrig(); if (oi < 0) return;
    edBuildBrushes();
    const form = t.forms[oi];
    ED.grid = edLoadGridFrom(form.grid); edOpenReset();
    if (tpIsEditable(t)) { ED.mode = "edit"; ED.tmplIdx = tpTmpl; ED.formOi = oi; if ($("tpl-ed-title")) $("tpl-ed-title").textContent = "この形を編集"; if ($("tpl-ed-name")) $("tpl-ed-name").value = t.title || ""; }
    else { ED.mode = "dup"; ED.tmplIdx = -1; ED.formOi = -1; if ($("tpl-ed-title")) $("tpl-ed-title").textContent = "複製して編集（自作に保存）"; if ($("tpl-ed-name")) $("tpl-ed-name").value = (t.title || "自作") + " (コピー)"; }
    if ($("tpl-ed-comment")) $("tpl-ed-comment").value = form.comment || "";
    edSetBrush("X"); edBuildGridDom(); edShow(true);
  }
  function edCancel() { edShow(false); }
  // ---- エディタのキーボード操作（表示中のみ占有） ----
  function handleEditorKey(e) {
    const ae = document.activeElement; const inField = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (e.key === "Escape") { e.preventDefault(); edCancel(); return true; }
    if (e.key === "Enter" && !inField) { e.preventDefault(); edSave(); return true; }
    if (inField) return true; // 入力欄編集中は通常タイプ（ブラシ/移動は無効）
    if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) edRedo(); else edUndo(); return true; }
    if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) { e.preventDefault(); edRedo(); return true; }
    if (e.key === "1") { edSetBrush("_"); return true; }
    if (e.key === "2") { edSetBrush("X"); return true; }
    const up = (e.key || "").toUpperCase();
    if (up.length === 1 && /[ILOZTJS]/.test(up)) { edSetBrush(up); return true; }
    if (e.key === "ArrowUp") { e.preventDefault(); edMoveCursor(-1, 0); return true; }
    if (e.key === "ArrowDown") { e.preventDefault(); edMoveCursor(1, 0); return true; }
    if (e.key === "ArrowLeft") { e.preventDefault(); edMoveCursor(0, -1); return true; }
    if (e.key === "ArrowRight") { e.preventDefault(); edMoveCursor(0, 1); return true; }
    if (e.key === " ") { e.preventDefault(); edCellAt(ED.cr, ED.cc); return true; }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); edPush(); ED.grid[ED.cr][ED.cc] = "_"; edRefreshGridDom(); return true; }
    if ((e.key === "r" || e.key === "R") && ED.tool === "mino") { edRotate(); return true; }
    return true; // エディタ表示中は他へ流さない（ゲーム/メニュー誤爆防止）
  }
  // ---- エディタのゲームパッド操作 ----
  function pollEditor(gp, now) {
    const up = padOn(gp, PAD_MAP.hard), down = padOn(gp, PAD_MAP.soft), left = padOn(gp, PAD_MAP.left), right = padOn(gp, PAD_MAP.right);
    let dir = ""; if (up && !down) dir = "up"; else if (down && !up) dir = "down"; else if (left && !right) dir = "left"; else if (right && !left) dir = "right";
    if (dir) {
      const step = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[dir];
      if (dir !== edNav.dir) { edNav.dir = dir; edNav.start = now; edNav.last = now; edNav.fired = false; edMoveCursor(step[0], step[1]); }
      else if (!edNav.fired && now - edNav.start >= MENU_NAV_DAS) { edNav.fired = true; edMoveCursor(step[0], step[1]); edNav.last = now; }
      else if (edNav.fired && now - edNav.last >= MENU_NAV_ARR) { edMoveCursor(step[0], step[1]); edNav.last = now; }
    } else edNav.dir = "";
    padEdge(gp, "ed_a", PAD_MAP.cw, function () { edCellAt(ED.cr, ED.cc); });
    padEdge(gp, "ed_b", PAD_MAP.ccw, function () { edPush(); ED.grid[ED.cr][ED.cc] = "_"; edRefreshGridDom(); });
    padEdge(gp, "ed_lb", { btn: [4] }, function () { edCycleBrush(-1); });
    padEdge(gp, "ed_rb", { btn: [5] }, function () { edCycleBrush(1); });
    padEdge(gp, "ed_rot1", { btn: [6] }, function () { if (ED.tool === "mino") edRotate(); });
    padEdge(gp, "ed_rot2", { btn: [7] }, function () { if (ED.tool === "mino") edRotate(); });
    padEdge(gp, "ed_undo", PAD_MAP.undo, function () { edUndo(); });
    padEdge(gp, "ed_save", PAD_MAP.reset, function () { edSave(); });
  }
  function edSave() {
    const grid = edGridToForm();
    if (!grid.length) { flashHint("空のテンプレは保存できません。セルを置いてください。", true); return; }
    const name = (($("tpl-ed-name") && $("tpl-ed-name").value) || "").trim() || "自作";
    const comment = (($("tpl-ed-comment") && $("tpl-ed-comment").value) || "").trim();
    if (ED.mode === "edit") {
      const t = TP_TEMPLATES[ED.tmplIdx]; if (!t) { edShow(false); return; }
      t.forms[ED.formOi] = { grid: grid, percent: null, pieces: "", comment: comment };
      if (t.id !== "user") t.title = name; // 自作はリネーム可
      persistEditable(t); edShow(false); buildTemplateList();
      tpTmpl = ED.tmplIdx; hcPracIdx = visIndexOf(t, ED.formOi); startHoneycup();
      flashHint("保存しました。", false);
    } else { // new / dup → 新しい自作テンプレを作成
      const id = "u_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1e6).toString(36);
      const t = { id: id, title: name, source: "", category: "自作", editable: true, total: 1, forms: [{ grid: grid, percent: null, pieces: "", comment: comment }] };
      TP_TEMPLATES.push(t); persistCustom(); edShow(false); buildTemplateList();
      tpTmpl = TP_TEMPLATES.indexOf(t); hcPracIdx = 0; startHoneycup();
      flashHint("自作テンプレ「" + name + "」を作成しました。", false);
    }
  }

  // ---- 削除/非表示 ----
  function tplDeleteCurrentForm() {
    const t = tpCurTemplate(); if (!t) return;
    const oi = tpCurOrig(); if (oi < 0) return;
    if (tpIsEditable(t)) {
      if (!confirm("この形を削除しますか？")) return;
      t.forms.splice(oi, 1); t.total = t.forms.length;
      if (!t.forms.length) { const idx = TP_TEMPLATES.indexOf(t); if (idx >= 0) TP_TEMPLATES.splice(idx, 1); if (t.id === "user") tpSaveUserForms([]); else persistCustom(); tpTmpl = firstVisibleTpl(); hcPracIdx = 0; buildTemplateList(); startHoneycup(); flashHint("形を削除し、空になったテンプレを削除しました。", false); return; }
      persistEditable(t); hcPracIdx = Math.min(hcPracIdx, tpForms().length - 1); buildFormJump(); buildTemplateList(); setupHoneycupBoard();
      flashHint("形を削除しました。", false);
    } else {
      tpHidden.form[t.id + "#" + oi] = 1; tpSaveHidden();
      const left = tpForms().length;
      hcPracIdx = Math.min(hcPracIdx, Math.max(0, left - 1)); buildTemplateList();
      if (left) { buildFormJump(); setupHoneycupBoard(); flashHint("この形を非表示にしました（「非表示の管理」で戻せます）。", false); }
      else { tpTmpl = firstVisibleTpl(); hcPracIdx = 0; startHoneycup(); flashHint("全形が非表示になったため別のテンプレへ移動しました。", false); }
    }
  }
  function tplHideOrDeleteTemplate() {
    const t = tpCurTemplate(); if (!t) return;
    if (tpIsEditable(t)) { if (!confirm("この自作テンプレを削除しますか？")) return; const idx = TP_TEMPLATES.indexOf(t); if (idx >= 0) TP_TEMPLATES.splice(idx, 1); if (t.id === "user") tpSaveUserForms([]); else persistCustom(); flashHint("自作テンプレを削除しました。", false); }
    else { tpHidden.tpl[t.id] = 1; tpSaveHidden(); flashHint("テンプレ「" + t.title + "」を非表示にしました（「非表示の管理」で戻せます）。", false); }
    tpTmpl = firstVisibleTpl(); hcPracIdx = 0; buildTemplateList(); startHoneycup();
  }
  function tplManageHidden() {
    const box = $("tpl-hidden-list"); if (!box) return;
    if (box.style.display !== "none" && box._shown) { box.style.display = "none"; box._shown = false; return; } // トグル
    const tplIds = Object.keys(tpHidden.tpl || {}), formKeys = Object.keys(tpHidden.form || {});
    let html = "";
    if (!tplIds.length && !formKeys.length) html = '<p class="note">非表示の項目はありません。</p>';
    tplIds.forEach(function (id) { const t = findTpById(id); html += '<div class="io-row"><span class="note" style="flex:1;margin:0">テンプレ: ' + tpEscape(t ? t.title : id) + '</span><button class="ctrl-btn small" data-rt="' + tpEscape(id) + '">復元</button></div>'; });
    formKeys.forEach(function (k) { const id = k.split("#")[0]; const t = findTpById(id); const n = parseInt(k.split("#")[1], 10) + 1; html += '<div class="io-row"><span class="note" style="flex:1;margin:0">形: ' + tpEscape(t ? t.title : id) + ' #' + n + '</span><button class="ctrl-btn small" data-rf="' + tpEscape(k) + '">復元</button></div>'; });
    box.innerHTML = html; box.style.display = ""; box._shown = true;
    const rts = box.querySelectorAll("[data-rt]"); for (let i = 0; i < rts.length; i++) rts[i].addEventListener("click", function () { delete tpHidden.tpl[this.getAttribute("data-rt")]; tpSaveHidden(); buildTemplateList(); tplManageHidden(); tplManageHidden(); if (G.mode === "honeycup" && tpCurOrig() < 0) startHoneycup(); flashHint("テンプレを再表示しました。", false); });
    const rfs = box.querySelectorAll("[data-rf]"); for (let i = 0; i < rfs.length; i++) rfs[i].addEventListener("click", function () {
      // 復元で見える形の並びが変わるので、いま開いている形（元の番号）を選び直す（選択がずれないように）
      const cur = tpCurTemplate(), curOi = tpCurOrig();
      delete tpHidden.form[this.getAttribute("data-rf")]; tpSaveHidden();
      if (cur && curOi >= 0) hcPracIdx = visIndexOf(cur, curOi);
      buildFormJump(); buildTemplateList(); tplManageHidden(); tplManageHidden();
      // 表示できる形が無い状態（空盤面）から復元したときは、盤面ごと作り直す
      if (G.mode === "honeycup") { if (curOi < 0) startHoneycup(); else updateHoneycupStatus(); }
      flashHint("形を再表示しました。", false);
    });
  }
  // ツールバーのラベルを現テンプレの編集可否で出し分け
  function updateTplToolbar() {
    const t = tpCurTemplate(); const ed = tpIsEditable(t);
    const be = $("btn-tpl-edit"), bd = $("btn-tpl-del"), bh = $("btn-tpl-hide");
    if (be) be.textContent = ed ? "✏ この形を編集" : "📑 複製して編集";
    if (bd) bd.textContent = ed ? "🗑 この形を削除" : "🚫 この形を非表示";
    if (bh) bh.textContent = ed ? "🗑 このテンプレを削除" : "🚫 このテンプレを非表示";
  }

  function updateHoneycupStatus() {
    const t = tpCurTemplate(); const form = tpForms()[hcPracIdx];
    const fi = $("tp-formidx");
    if (fi) fi.textContent = t ? ((hcPracIdx + 1) + " / " + tpForms().length) : "— / —";
    const sel = $("tp-jump"); if (sel && sel.value !== String(hcPracIdx)) sel.value = String(hcPracIdx);
    highlightTemplateList();
    updateTplToolbar();
    if (!t || !form) return;
    const el = $("hc-status");
    const pct = (form.percent != null) ? ("　成功率 " + form.percent + "%") : "";
    const line1 = "【" + t.title + "】 形 " + (hcPracIdx + 1) + " / " + tpForms().length + pct;
    const line2parts = [];
    if (form.pieces) line2parts.push("使用ミノ: " + form.pieces);
    if (form.comment) line2parts.push(form.comment);
    if (G.hcTrimRows) line2parts.push("※出現位置を塞ぐ土台の上" + G.hcTrimRows + "段を空けています");
    // ミノの出し方・この回のミス・この形の記録
    const more = [];
    const sup = tpSupplyLine(); if (sup) more.push(sup);
    if (G.hcMiss) more.push("✗ この回のミス: " + G.hcMiss + " 回（完成しても「ミスあり」として記録）");
    more.push(tpRecordLine(G.hcKey, G.hcJudge));
    if (el) el.textContent = line1 + (line2parts.length ? "\n" + line2parts.join("　") : "") + "\n" + more.join("\n");
    modeLabel.textContent = "テンプレ練習：" + t.title + "（" + (hcPracIdx + 1) + "/" + tpForms().length + "）";
  }
  function startHoneycup() {
    if (!TP_TEMPLATES.length) { flashHint("テンプレ練習データが読み込めていません。", true); return; }
    if (G.chain) G.chain.on = false;
    G.mode = "honeycup"; G.template = null; resetCommon();
    if (!(tpTmpl >= 0 && tpTmpl < TP_TEMPLATES.length)) tpTmpl = 0;
    // 選択中のテンプレが非表示／見える形が無いときは、表示できる最初のテンプレへ
    if (!tplSelectable(TP_TEMPLATES[tpTmpl])) { tpTmpl = firstVisibleTpl(); hcPracIdx = 0; }
    if (!(hcPracIdx >= 0 && hcPracIdx < tpForms().length)) hcPracIdx = 0;
    buildFormJump(); // 現テンプレの形ジャンプ選択肢を再構築
    setupHoneycupBoard();
    tpPanelRefresh();
    tpAnalyzeBg(); // このテンプレの形を少しずつ下調べ（形セレクタの ⚠ と、自動で次へ進むときの飛ばし先）
    if (tpForms()[hcPracIdx]) flashHint("灰=土台(配置済み)。薄い色の目標形を組めば完成（ライン消去あり・失敗しても継続可）。一覧でテンプレ、形セレクタや◀▶で配置を切替。", false);
  }
  function honeycupNext(d) { // 形(form)切替
    const n = tpForms().length; if (!n) return;
    hcPracIdx = (hcPracIdx + d + n) % n;
    if (G.mode !== "honeycup") { startHoneycup(); return; }
    setupHoneycupBoard();
  }
  // 形ジャンプ（セレクタから直接移動）
  function honeycupJumpForm(i) {
    const n = tpForms().length; if (!n) return;
    hcPracIdx = Math.max(0, Math.min(n - 1, i | 0));
    if (G.mode !== "honeycup") { startHoneycup(); return; }
    setupHoneycupBoard();
  }
  // 現盤面を集計: 土台以外の充填セルのうち、目標を埋めた数(filledTarget)と目標外(overflow)。
  function honeycupCount() {
    let overflow = 0, filledTarget = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (!G.grid[r][c]) continue;
      const k = r + "," + c;
      if (G.hcPrefillKey && G.hcPrefillKey[k]) continue; // 土台(灰)
      if (G.hcTargetKey && G.hcTargetKey[k]) filledTarget++; // 正しい新規セル
      else overflow++;                                       // 目標外＝はみ出し
    }
    return { overflow: overflow, filledTarget: filledTarget };
  }
  // ライン消去で盤面が下がったのに合わせ、目標ガイド(hcTarget)と土台(hcPrefillKey)も同じだけ下げる。
  // 消えた行にあったセルは除去。それ以外は「自分より下で消えた行数」だけ row を増やす（＝下にずれる）。
  function hcShiftAfterClear(rows) {
    if (!rows || !rows.length) return;
    const inCleared = function (r) { return rows.indexOf(r) >= 0; };
    const shiftOf = function (r) { let s = 0; for (let i = 0; i < rows.length; i++) if (rows[i] > r) s++; return s; };
    if (Array.isArray(G.hcTarget)) {
      const nt = [];
      for (let i = 0; i < G.hcTarget.length; i++) { const t = G.hcTarget[i]; if (inCleared(t[0])) continue; nt.push([t[0] + shiftOf(t[0]), t[1], t[2]]); }
      G.hcTarget = nt;
      G.hcTargetKey = {}; for (let i = 0; i < nt.length; i++) G.hcTargetKey[nt[i][0] + "," + nt[i][1]] = nt[i][2];
    }
    if (G.hcPrefillKey) {
      const np = {};
      Object.keys(G.hcPrefillKey).forEach(function (k) { const p = k.split(","); const r = +p[0], c = +p[1]; if (inCleared(r)) return; np[(r + shiftOf(r)) + "," + c] = 1; });
      G.hcPrefillKey = np;
    }
    // ミスの×印も同じだけ動かす（消えた行の分は除く）。Undo 用に必ず新しい配列へ差し替える
    if (Array.isArray(G.hcBad) && G.hcBad.length) {
      const nb = [];
      for (let i = 0; i < G.hcBad.length; i++) { const b = G.hcBad[i]; if (inCleared(b[0])) continue; nb.push([b[0] + shiftOf(b[0]), b[1]]); }
      G.hcBad = nb;
    }
  }
  function toggleHcGuide() {
    settings.hcGuide = !settings.hcGuide;
    const cb = $("set-hc-guide"); if (cb) cb.checked = settings.hcGuide;
    const gk = keyForAction("guide");
    flashHint(settings.hcGuide ? "🎯 目標ガイド: 表示" : "🙈 目標ガイド: 非表示（暗記チェック）。" + (gk ? "もう一度 " + gk + " で表示" : "もう一度切り替えると表示"), false);
    render();
  }
  function handleHoneycupLock() {
    const a = G.active;
    pushHistory();
    // ミス判定（置く場所が目標の内か外か。固定・ライン消去の前の座標で見る）
    const bad = tpJudgePlacement(E.absCells(a.piece, a.rot, a.px, a.py));
    // この盤面での最初の設置で「挑戦 1 回」と数える（完成後の継続や、目標の無い盤面では数えない）
    if (!G.hcCounted && !G.hcDone && G.hcTarget && G.hcTarget.length) { G.hcCounted = true; tpProgAttempt(G.hcKey); }
    // T-Spin判定（統計・ラベル用。固定前の盤面で判定）
    let spin = "none";
    if (a.piece === "T" && G.lastRotation) spin = E.tSpinType(G.grid, a, G.lastKick);
    E.lock(G.grid, a.piece, a.rot, a.px, a.py);
    G.pieces++;
    if (spin !== "none") G.tspins++;
    if (bad) { G.hcMiss++; G.hcDirty = true; G.hcBad = (G.hcBad || []).concat(bad.out); } // 赤い×を出すセル（消去時は hcShiftAfterClear が一緒に動かす）
    // 完成判定は「ライン消去の前」に行う（消去でセルが消えても拾えるように）。
    // 失敗(目標外=はみ出し)でも止めず継続する。完成＝目標セルが全部埋まったとき（はみ出しは不問）。
    const cnt = honeycupCount();
    const justDone = (!G.hcDone) && G.hcTarget && G.hcTarget.length > 0 && cnt.filledTarget >= G.hcTarget.length;
    // 通常のテトリス同様にライン消去
    const cl = E.clearLines(G.grid); G.grid = cl.grid;
    if (cl.cleared > 0) hcShiftAfterClear(cl.rows); // ★消去で盤面が下がった分、目標ガイド/土台も一緒に下げる
    let clMsg = clearLabel(spin, cl.cleared);
    if (cl.cleared > 0) { G.lines += cl.cleared; if (boardEmpty()) { G.pcs++; clMsg = (clMsg ? clMsg + " " : "") + "パーフェクトクリア！🎉"; } }
    G.active = null;
    if (justDone) {
      G.hcDone = true; G.hcBad = []; // 完成したら×は消す
      // 記録: ミスなしで完成したか／かかった時間（最初の操作から）。1回の盤面につき1度だけ記録する
      // ミス判定をしない形（⚠）は「ミスなし」とは言わず、単に「完成」と出す（記録は完成数とベストとして残す）
      const clean = !G.hcDirty;
      const okWord = G.hcJudge ? "✓ ミスなし完成！" : "✓ 完成！";
      const ms = G.hcT0 ? Math.max(0, Math.round(performance.now() - G.hcT0)) : 0;
      let rec = null;
      if (!G.hcRecorded) { G.hcRecorded = true; rec = tpProgDone(G.hcKey, clean, ms); }
      sfx("perfect"); showCompletion(clean ? okWord : "完成（ミス " + G.hcMiss + "）");
      const t = tpCurTemplate(), form = tpForms()[hcPracIdx];
      const pct = (form && form.percent != null) ? ("（成功率 " + form.percent + "%）") : "";
      const head = clean
        ? okWord + (ms ? " " + tpSec(ms) : "") + (rec && rec.isBest ? "（ベスト更新）" : (rec && rec.best && rec.best < ms ? "（ベスト " + tpSec(rec.best) + "）" : ""))
        : "完成（ミス " + G.hcMiss + " 回）";
      // 「次の形へ」の案内は、画面の ▶ ボタンを必ず書く（キーボードの無いスマホでも分かるように）。キーは割当があるときだけ添える
      const rk = keyForAction("reset"), nk = keyForAction("next");
      const tail = (TP_PREFS.next === "manual")
        ? "そのまま継続できます／" + (rk ? rk + "=やり直し／" : "") + "▶" + (nk ? "(" + nk + ")" : "") + "=次の形へ。"
        : "まもなく「" + TP_NEXT_LABEL[TP_PREFS.next] + "」。";
      flashHint(head + " " + (t ? t.title : "") + " 形" + (hcPracIdx + 1) + pct +
        (cl.cleared > 0 ? "　＋" + cl.cleared + "ライン消去" : "") + "。" + tail, false);
      updateHoneycupStatus(); // 状態欄の「この形の記録」を更新
      tpScheduleAuto();
    } else if (bad) {
      // ミス: 音と赤い×で知らせる（止めない）。↩ で取り消して置き直せるが、この回は「ミスあり」として記録する
      sfx("wrong");
      const uk = keyForAction("undo");
      flashHint("✗ 目標の外に " + bad.out.length + " マス出ています（赤い×）。↩" + (uk ? "(" + uk + ")" : "") + " で取り消して置き直せます（この回はミスあり）。", true);
      G.hcMissHint = true; // ヒント欄にミスの知らせ（赤）が出ている
      updateHoneycupStatus();
    } else {
      if (cl.cleared > 0) clearSfx(spin, cl.cleared, boardEmpty());
      if (clMsg) flashHint(clMsg + "！", false);
      // 前の設置のミスの知らせ（赤い文）を、ミスでない設置のあとまで残さない
      else if (G.hcMissHint) flashHint("この回のミス: " + G.hcMiss + " 回。そのまま続けて組めます。", false);
    }
    if (!bad || justDone) G.hcMissHint = false;
    spawnFromQueue(); render(); // 失敗しても常に次のミノを出して継続
  }

  // ===== ヒント文 =====
  let hintTimer = null;
  function flashHint(msg, isErr) {
    hintBox.textContent = msg;
    hintBox.className = "hint" + (isErr ? " err" : "");
    hintBox.scrollTop = 0; // 欄の中でスクロールしていた場合も、新しい文は先頭から見せる（スマホ幅の最適化モード）
    if (hintTimer) clearTimeout(hintTimer);
  }

  // ===== 描画 =====
  function roundedCell(ctx, x, y, size, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
    // ハイライト
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(x + 1, y + 1, size - 2, 3);
  }
  function drawGridLines() {
    bctx.strokeStyle = "rgba(255,255,255,0.05)";
    bctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      bctx.beginPath(); bctx.moveTo(c * CELL, 0); bctx.lineTo(c * CELL, ROWS * CELL); bctx.stroke();
    }
    for (let r = 0; r <= ROWS; r++) {
      bctx.beginPath(); bctx.moveTo(0, r * CELL); bctx.lineTo(COLS * CELL, r * CELL); bctx.stroke();
    }
  }
  function render() {
    // 集計は「値が変わった時だけ」DOM更新（移動/DAS連射中の無駄なレイアウト再計算を避ける）
    if (statLines.textContent != G.lines) statLines.textContent = G.lines;
    if (statPieces.textContent != G.pieces) statPieces.textContent = G.pieces;
    if (statPc.textContent != G.pcs) statPc.textContent = G.pcs;
    if (statTspin && statTspin.textContent != G.tspins) statTspin.textContent = G.tspins;
    if (statCycle && statCycle.textContent != G.cycles) statCycle.textContent = G.cycles;

    // 盤面背景
    bctx.fillStyle = "#0d1117";
    bctx.fillRect(0, 0, boardCv.width, boardCv.height);
    drawGridLines();

    // 確定ブロック
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (G.grid[r][c]) roundedCell(bctx, c * CELL, r * CELL, CELL, G.grid[r][c]);
      }
    }

    // テンプレ練習: 色の目標形(まだ置いていないセル)を薄く＋細枠で表示。完成後(継続中)は非表示。設定でON/OFF（暗記確認用）。
    if (G.mode === "honeycup" && G.hcTarget && !G.hcDone && settings.hcGuide) {
      bctx.save();
      for (let i = 0; i < G.hcTarget.length; i++) {
        const r = G.hcTarget[i][0], c = G.hcTarget[i][1], ch = G.hcTarget[i][2];
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue; // 盤外防御
        if (G.grid[r][c]) continue; // 既に置いたセルは実色で描画済み
        bctx.globalAlpha = 0.28;
        bctx.fillStyle = hcPieceColor(ch);
        bctx.fillRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6);
        bctx.globalAlpha = 0.5;
        bctx.strokeStyle = "rgba(255,255,255,0.35)";
        bctx.lineWidth = 1;
        bctx.strokeRect(c * CELL + 3.5, r * CELL + 3.5, CELL - 7, CELL - 7);
      }
      bctx.restore();
    }
    // テンプレ練習: 目標の外に出たセルに赤い×（ガイド非表示でも出す。完成したら消える）
    if (G.mode === "honeycup" && G.hcBad && G.hcBad.length && !G.hcDone) {
      bctx.save();
      bctx.lineCap = "round";
      for (let i = 0; i < G.hcBad.length; i++) {
        const r = G.hcBad[i][0], c = G.hcBad[i][1];
        if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
        const x = c * CELL, y = r * CELL, m = Math.round(CELL * 0.26);
        bctx.beginPath();
        bctx.moveTo(x + m, y + m); bctx.lineTo(x + CELL - m, y + CELL - m);
        bctx.moveTo(x + CELL - m, y + m); bctx.lineTo(x + m, y + CELL - m);
        // 赤いミノ（Z）の上でも見えるように、濃い縁取りを先に引いてから赤を重ねる
        bctx.strokeStyle = "rgba(8, 10, 28, 0.92)"; bctx.lineWidth = 6.5; bctx.stroke();
        bctx.strokeStyle = "#ff3b5c"; bctx.lineWidth = 3; bctx.stroke();
      }
      bctx.restore();
    }

    // 手順型テンプレの目標(ヒント): 次の1手の置き場所。
    // フィネスは目標表示が練習の核なので showHint 設定に関わらず常に表示する。
    // LST積みは「置く場所を表示」が ON のときだけ targetCells が入る（lstSyncTarget）。
    if (((settings.showHint && G.mode === "template") || G.mode === "finesse" || G.mode === "lst") && G.targetCells) {
      bctx.save();
      bctx.strokeStyle = "rgba(255,255,80,0.95)";
      bctx.lineWidth = 2;
      bctx.fillStyle = "rgba(255,255,80,0.12)";
      for (let i = 0; i < G.targetCells.length; i++) {
        const r = G.targetCells[i][0], c = G.targetCells[i][1];
        if (r < 0) continue;
        bctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        bctx.strokeRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
      }
      bctx.restore();
    }
    // LST 実戦（レベル4）: ホールドのあとに出るミノの置き場所＝黄色の点線（ミノ名つき）、T-Spin ダブルに足りないマス＝水色、崩れたマス＝赤（lstBattleSync が入れる）
    if (G.mode === "lst" && (G.lstAlt || G.lstFill || G.lstBad)) {
      const frames = function (cells, stroke, fill, dash) {
        if (!cells || !cells.length) return;
        bctx.save();
        bctx.strokeStyle = stroke; bctx.fillStyle = fill; bctx.lineWidth = 2;
        if (dash) bctx.setLineDash([4, 3]);
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i][0], c = cells[i][1];
          if (r < 0) continue;
          bctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
          bctx.strokeRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
        }
        bctx.restore();
      };
      frames(G.lstFill, "rgba(120,215,255,0.85)", "rgba(120,215,255,0.08)", false);
      if (G.lstAlt) {
        frames(G.lstAlt.cells, "rgba(255,255,80,0.95)", "rgba(255,255,80,0.05)", true);
        // ミノ名: 4 マスの中心にいちばん近いマスに書く
        const cs = G.lstAlt.cells, mr = (cs[0][0] + cs[1][0] + cs[2][0] + cs[3][0]) / 4, mc = (cs[0][1] + cs[1][1] + cs[2][1] + cs[3][1]) / 4;
        const at = cs.slice().sort(function (p, q) { return (Math.abs(p[0] - mr) + Math.abs(p[1] - mc)) - (Math.abs(q[0] - mr) + Math.abs(q[1] - mc)); })[0];
        bctx.save();
        bctx.fillStyle = "#fff36b"; bctx.font = "bold " + Math.round(CELL * 0.6) + "px system-ui";
        bctx.textAlign = "center"; bctx.textBaseline = "middle";
        bctx.fillText(G.lstAlt.piece, at[1] * CELL + CELL / 2, at[0] * CELL + CELL / 2 + 1);
        bctx.restore();
      }
      frames(G.lstBad, "rgba(255,90,90,0.95)", "rgba(255,90,90,0.18)", false);
    }
    // DAS練習: ①②の置き場所。いま置くほうを黄色、次のほうを水色の枠で示し、番号を付ける。
    if (G.mode === "dasdrill" && G.das && G.das.t1 && G.das.t2) {
      const D = G.das, first = (D.phase === 1 || D.phase === "rest"); // rest＝①を出す前（方向が離れるのを待っている）
      const drawT = function (cells, label, cur) {
        bctx.save();
        bctx.strokeStyle = cur ? "rgba(255,255,80,0.95)" : "rgba(120,215,255,0.85)";
        bctx.fillStyle = cur ? "rgba(255,255,80,0.12)" : "rgba(120,215,255,0.08)";
        bctx.lineWidth = 2;
        let top = null;
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i][0], c = cells[i][1];
          if (r < 0) continue;
          bctx.fillRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
          bctx.strokeRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4);
          if (!top || r < top[0] || (r === top[0] && c < top[1])) top = [r, c];
        }
        if (top) {
          bctx.fillStyle = cur ? "#fff36b" : "#9be0ff";
          bctx.font = "bold " + Math.round(CELL * 0.6) + "px system-ui";
          bctx.textAlign = "center"; bctx.textBaseline = "middle";
          bctx.fillText(label, top[1] * CELL + CELL / 2, top[0] * CELL + CELL / 2 + 1);
        }
        bctx.restore();
      };
      if (first) drawT(D.t1, "①", true);
      drawT(D.t2, "②", !first);
    }
    // 完成形テンプレ(field型)の目標: 全体のうすい色オーバーレイ
    // 収録セットアップ(暗記モード)はヒントレベルで強度を変える: 0お手本/1カラー/2シルエット/3チラ見/4暗記テスト
    if (settings.showHint && G.mode === "template" && tplType() === "field" && G.template && G.template.field && !G.invalidForm) {
      const f = G.template.field;
      const setup = !!G.template.setup;
      let drawAlpha = 0.28, silhouette = false, show = true;
      if (setup) {
        const lv = G.hintLevel;
        if (lv >= 4) show = false;                                                   // 暗記テスト：目標非表示
        else if (lv === 3) { show = ((typeof performance !== "undefined" ? performance.now() : 0) - G.hintShownAt) < 3000; } // チラ見3秒
        else if (lv === 2) { silhouette = true; drawAlpha = 0.22; }                  // シルエット（色なし）
        else if (lv === 1) { drawAlpha = 0.30; }                                     // カラー目標
        else { drawAlpha = 0.55; }                                                   // お手本（濃いめ）
      }
      if (show) {
        bctx.save();
        bctx.globalAlpha = drawAlpha;
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (f[r] && f[r][c] && !G.grid[r][c]) {
              bctx.fillStyle = silhouette ? "#8aa0b6" : ((typeof f[r][c] === "string") ? f[r][c] : "#8aa0b6");
              bctx.fillRect(c * CELL + 4, r * CELL + 4, CELL - 8, CELL - 8);
            }
          }
        }
        bctx.restore();
      }
      // 設置順ガイド：お手本/カラー(Lv0,1)で「次に置くミノ」を黄色で強調（操作で覚える誘導）
      if (setup && G.template.guide && G.hintLevel <= 1) {
        const gn = guideNext();
        if (gn) {
          bctx.save();
          bctx.strokeStyle = "rgba(255,235,80,0.98)"; bctx.lineWidth = 2.5;
          bctx.fillStyle = "rgba(255,235,80,0.26)";
          for (let i = 0; i < gn.cells.length; i++) {
            const r = gn.cells[i][0], c = gn.cells[i][1];
            if (G.grid[r][c]) continue;
            bctx.fillRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6);
            bctx.strokeRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6);
          }
          bctx.restore();
        }
      }
    }

    // ゴースト & アクティブ
    if (G.active) {
      const a = G.active;
      if (settings.ghost) {
        const gy = E.dropY(G.grid, a.piece, a.rot, a.px, a.py);
        const gc = E.absCells(a.piece, a.rot, a.px, gy);
        bctx.save();
        bctx.fillStyle = "rgba(255,255,255,0.12)";
        for (let i = 0; i < gc.length; i++) {
          const r = gc[i][0], c = gc[i][1];
          if (r >= 0) bctx.fillRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6);
        }
        bctx.restore();
      }
      const cells = E.absCells(a.piece, a.rot, a.px, a.py);
      const color = E.PIECES[a.piece].color;
      for (let i = 0; i < cells.length; i++) {
        const r = cells[i][0], c = cells[i][1];
        if (r >= 0) roundedCell(bctx, c * CELL, r * CELL, CELL, color);
      }
    }

    // ゲームオーバー
    if (G.over) {
      bctx.fillStyle = "rgba(0,0,0,0.6)";
      bctx.fillRect(0, 0, boardCv.width, boardCv.height);
      bctx.fillStyle = "#fff"; bctx.font = "bold 28px system-ui"; bctx.textAlign = "center";
      // 完走・時間切れ（正常終了）は「ゲームオーバー」と区別する
      bctx.fillText(G.finished ? "フィニッシュ！" : "ゲームオーバー", boardCv.width / 2, boardCv.height / 2 - 10);
      bctx.font = "16px system-ui";
      bctx.fillText("リセットで再開", boardCv.width / 2, boardCv.height / 2 + 20);
      bctx.textAlign = "left";
    }

    // ホールド/ネクストのプレビューは内容が変わった時だけ再描画（移動/DAS中の無駄な再描画を避ける）
    const pq = previewQueue();
    const psig = (G.hold || "-") + "|" + pq.join("");
    if (psig !== render._psig) {
      render._psig = psig;
      drawPreview(hctx, holdCv, G.hold ? [G.hold] : []);
      drawPreview(nctx, nextCv, pq);
    }
  }

  function previewQueue() {
    // 手順型ドリル(steps)はネクストを表示しない（要望により削除）。
    if (G.mode === "template" && tplType() === "steps") return [];
    // 現在のミノは active として表示済み。ネクストは「次の手」以降を出す（stepIndex+1始まり）。
    if (G.mode === "template" && tplType() === "fsteps") {
      const fs = G.template.fsteps, out = [];
      for (let i = G.stepIndex + 1; i < Math.min(G.stepIndex + 6, fs.length); i++) out.push(fs[i].piece);
      return out;
    }
    if (G.mode === "template" && G.template && G.template.queue) {
      const q = G.template.queue, out = [];
      for (let i = G.stepIndex + 1; i < Math.min(G.stepIndex + 6, q.length); i++) out.push(q[i]);
      return out;
    }
    return G.queue.slice(0, 5);
  }

  function drawPreview(ctx, cv, pieces) {
    ctx.fillStyle = "#0d1117";
    ctx.fillRect(0, 0, cv.width, cv.height);
    let oy = 8;
    for (let p = 0; p < pieces.length; p++) {
      const piece = pieces[p];
      const cells = E.PIECES[piece].states[0];
      // バウンディングを正規化して中央寄せ
      let minR = 9, minC = 9, maxR = -9, maxC = -9;
      for (let i = 0; i < cells.length; i++) {
        minR = Math.min(minR, cells[i][0]); maxR = Math.max(maxR, cells[i][0]);
        minC = Math.min(minC, cells[i][1]); maxC = Math.max(maxC, cells[i][1]);
      }
      const w = (maxC - minC + 1) * MINI;
      const ox = (cv.width - w) / 2;
      const color = E.PIECES[piece].color;
      for (let i = 0; i < cells.length; i++) {
        const r = cells[i][0] - minR, c = cells[i][1] - minC;
        roundedCell(ctx, ox + c * MINI, oy + r * MINI, MINI, color);
      }
      oy += (maxR - minR + 1) * MINI + 12;
    }
  }

  // ===== 入力(DAS/ARR付き) =====
  // inputStep の処理中だけ、そのフレームの時刻が入る（DAS練習の計測用。パッドの入力時刻はフレーム単位でしか分からない）。
  let _stepNow = null;
  const held = {}; // {move:{dir,start,last,fired}, soft, left:bool, right:bool}
  function pressMove(dir) {
    const fin = finLogOn();
    if (fin) G.finesseInputs++; // 横移動1押下=1アクション（DAS長押しも1回）
    const moved = tryMove(dir, 0);
    if (moved) sfx("move");
    // log: 最適化モードの入力記録（この押下の記録。長押しの自動移動が始まったら印を付ける）
    held.move = { dir: dir, start: performance.now(), last: performance.now(), fired: false, log: fin ? finLogMove(dir, moved, "kb") : null };
  }
  // 反対の横キーへ切替え時、即時移動せずDASからやり直して連続移動を継続させる
  function resumeMove(dir) {
    const prev = held.move;
    // resumed: 「反対のキーを離して溜めがやり直しになった」印（記録のみ。DAS練習の結果の文で使う）
    held.move = { dir: dir, start: performance.now(), last: performance.now(), fired: false, log: null, resumed: true };
    if (finLogOn()) {
      // 記録だけの処理（移動・DAS の動きは上の1行のまま）。
      // いま動かしている向きと同じなら（古いキーを離しただけ）、同じ押下の続きとして記録を引き継ぐ。
      // 向きが変わる再開は、入力数に数えない「数えない移動」として記録し、ミス診断は控えめにする。
      if (prev && prev.dir === dir && prev.log) held.move.log = prev.log;
      else { G._finDirty = true; const e = finLogMove(dir, false, "kb"); if (e) { e.free = true; held.move.log = e; } }
    }
  }
  // 押下中の入力状態をクリア（リセット/モード切替/フィネス次問で、押しっぱなしの暴走を防ぐ）
  // waitRelease=true: いまパッドで入れている方向だけを「一度離す（または反対へ倒す）まで」無視する
  // （最適化の次の問題で、入れっぱなしの方向が新しい押下として数えられ1マス動くのを防ぐ）。
  // 方向を入れていなければ何も止めないので、置いた直後に新しく入れた方向はそのまま効く。
  // キーボードは元々押し直すまで反応しないので同じ挙動になる。
  function clearHeld(waitRelease) {
    held.move = null; held.left = false; held.right = false; held.soft = null;
    if (pad) { pad.moveDir = 0; pad.moveLog = null; if (waitRelease) pad.blockDir = pad.rawDir || 0; }
  }
  // 1フレームぶんの入力処理（inputLoop から毎フレーム呼ぶ。検証では時刻を渡して単独で呼べる）
  function inputStep(now) {
    _stepNow = now; // DAS練習の計測用（このフレームの時刻。下の finally で必ず消す）
    try {
      // DAS練習: ①を置いたあとの出現待ちが済んでいたら②を出す（このモードだけ。ほかのモードでは何もしない）。
      // 先に出しておくと、溜めの済んだ長押しがこのフレームのうちに②へ効く。
      if (G.mode === "dasdrill" && appView === "game") dasStep(now);
      // 横移動のDAS/ARR（ぷよテト2同様、長押しでそのまま壁方向へ連続移動。フィネスでも有効）
      if (held.move) {
        const h = held.move;
        const el = now - h.start;
        // mv は記録用（最適化モードの入力ログ）。移動そのものは従来どおり
        if (!h.fired && el >= settings.das) { h.fired = true; const mv = tryMove(h.dir, 0); h.last = now; if (h.log) finLogDas(h.log, mv); }
        else if (h.fired && now - h.last >= settings.arr) { const mv = tryMove(h.dir, 0); h.last = now; if (h.log) finLogDas(h.log, mv); }
      }
      // ソフトドロップ連続
      if (held.soft && now - (held.soft.last || 0) >= Math.max(15, settings.arr)) {
        tryMove(0, 1); held.soft.last = now;
      }
      // ゲームパッド(Joy-Con等)
      pollGamepad(now);
      // gravity（自由のみ。テンプレ・最適化・タイムアタックは自動落下しない）
      if (settings.gravity && G.active && !G.over && G.mode === "free" && appView === "game") { // メニュー表示中は落とさない
        if (now - G.lastGravity >= settings.gravityMs) {
          if (!tryMove(0, 1)) { hardDropNoExtend(); }
          G.lastGravity = now;
        }
      }
      // タイムアタックの表示更新＆終了判定（最初の操作で計測開始済み）
      if (G.mode === "sprint" || G.mode === "ultra" || (G.mode === "finesse" && G.finesseTimed)) updateTimedDisplay(now);
    } catch (e) { /* 1フレームの例外でループを止めない（ゲームパッド/長押しの永久停止を防ぐ） */ }
    finally { _stepNow = null; }
  }
  function inputLoop(now) {
    inputStep(now);
    requestAnimationFrame(inputLoop);
  }
  function hardDropNoExtend() {
    // gravityで底に着いたら固定（ロックディレイ簡略: 即固定）
    if (!G.active) return;
    lockPiece();
  }

  // ===== ゲームパッド (Switch Joy-Con 左右セット = 標準マッピング) =====
  // ChromeはJoy-Con L+Rを1台の "standard" ゲームパッドに統合する。
  // 標準マッピング: 0=B 1=A 2=Y 3=X / 4=L 5=R 6=ZL 7=ZR / 8=- 9=+ /
  //   12=↑ 13=↓ 14=← 15=→ / axes[0,1]=左スティック, axes[2,3]=右スティック。
  const PAD_MAP_DEFAULT = {
    left:   { btn: [14], axisNeg: [0] },         // ← / 左スティック左
    right:  { btn: [15], axisPos: [0] },         // → / 左スティック右
    soft:   { btn: [13], axisPos: [1] },         // ↓ / 左スティック下
    hard:   { btn: [12], axisNeg: [1] },         // ↑ / 左スティック上（ハードドロップ）
    cw:     { btn: [1] },                          // A = 右回転
    ccw:    { btn: [0] },                          // B = 左回転
    rot180: { btn: [3] },                          // X = 180°
    hold:   { btn: [2, 4, 5] },                    // Y / L / R = ホールド
    undo:   { btn: [8, 6] },                        // - / ZL = 一手戻す
    reset:  { btn: [9] },                            // + のみ = リセット（ZRはリセットに使わない。誤リセット防止）
    next:   { btn: [7] },                            // ZR = 次の形（テンプレ練習）
    guide:  { btn: [11] },                           // 右スティック押し込み = 目標ガイドの表示切替（テンプレ練習）
  };
  // キーボード既定（複数キー可）。localStorageでユーザー上書き可。
  const KEYMAP_DEFAULT = {
    left: ["ArrowLeft"], right: ["ArrowRight"], soft: ["ArrowDown"], hard: [" "],
    cw: ["ArrowUp", "x", "X"], ccw: ["z", "Z", "Control"], rot180: ["a", "A"],
    hold: ["Shift", "c", "C"], undo: ["Backspace", "u", "U"], reset: ["r", "R"],
    next: ["n", "N"], guide: ["g", "G"],
  };
  // 追加した操作（next / guide）は一覧の最後に置く。キーが重なったときは、前からある操作が優先される（actionForKey）。
  const ACTIONS = [
    { k: "left", label: "左移動" }, { k: "right", label: "右移動" }, { k: "soft", label: "ソフトドロップ" },
    { k: "hard", label: "ハードドロップ" }, { k: "cw", label: "右回転" }, { k: "ccw", label: "左回転" },
    { k: "rot180", label: "180°回転" }, { k: "hold", label: "ホールド" }, { k: "undo", label: "一手戻す" }, { k: "reset", label: "リセット" },
    { k: "next", label: "次へ（テンプレ練習・LST・DAS練習）" }, { k: "guide", label: "ガイド切替（テンプレ練習・LST）" },
  ];
  const NEW_ACTIONS = ["next", "guide"]; // v83 で追加。保存済みの割当と重なる既定値は外す（下の移行処理）
  function loadMap(lsKey, def) {
    try {
      const s = JSON.parse(localStorage.getItem(lsKey) || "null");
      const out = JSON.parse(JSON.stringify(def));
      if (s && typeof s === "object") Object.keys(def).forEach(function (a) { if (s[a]) out[a] = s[a]; });
      return out;
    } catch (e) { return JSON.parse(JSON.stringify(def)); }
  }
  function saveMap(lsKey, map) { try { localStorage.setItem(lsKey, JSON.stringify(map)); } catch (e) {} }
  function labelOf(a) { for (let i = 0; i < ACTIONS.length; i++) if (ACTIONS[i].k === a) return ACTIONS[i].label; return a; }
  let PAD_MAP = loadMap("tt_padmap_v1", PAD_MAP_DEFAULT);
  // 移行: 旧保存設定でも ZR(btn7) はリセットから除去（＋ボタンのみでリセット・誤操作防止）
  if (PAD_MAP.reset && Array.isArray(PAD_MAP.reset.btn) && PAD_MAP.reset.btn.indexOf(7) >= 0) {
    PAD_MAP.reset.btn = PAD_MAP.reset.btn.filter(function (b) { return b !== 7; });
    saveMap("tt_padmap_v1", PAD_MAP);
  }
  let KEYMAP = loadMap("tt_keymap_v1", KEYMAP_DEFAULT);
  // そのキー／パッドのボタンを使っている「従来からある操作」（except は除く）。無ければ ""
  function keyOwner(k, except) {
    for (let i = 0; i < ACTIONS.length; i++) {
      const a = ACTIONS[i].k;
      if (a !== except && NEW_ACTIONS.indexOf(a) < 0 && Array.isArray(KEYMAP[a]) && KEYMAP[a].indexOf(k) >= 0) return a;
    }
    return "";
  }
  function padBtnOwner(b, except) {
    for (let i = 0; i < ACTIONS.length; i++) {
      const a = ACTIONS[i].k, m = PAD_MAP[a];
      if (a !== except && NEW_ACTIONS.indexOf(a) < 0 && m && Array.isArray(m.btn) && m.btn.indexOf(b) >= 0) return a;
    }
    return "";
  }
  // 追加した操作（next / guide）の割当が、従来からある操作と重なったら、追加した操作の側を外す。
  // （以前から N・G・ZR・右スティック押し込みを別の操作に割り当てていた人の設定を優先する。
  //   パッドは重なると1回の押下で両方が動いてしまうため、必ずどちらか一方にする）
  function mapDedupeNew() {
    NEW_ACTIONS.forEach(function (a) {
      if (Array.isArray(KEYMAP[a])) KEYMAP[a] = KEYMAP[a].filter(function (k) { return !keyOwner(k, a); });
      const m = PAD_MAP[a];
      if (m && Array.isArray(m.btn)) m.btn = m.btn.filter(function (b) { return !padBtnOwner(b, a); });
    });
  }
  mapDedupeNew();
  let captureKeyAction = null, capturePadAction = null;
  function actionForKey(k) {
    for (let i = 0; i < ACTIONS.length; i++) { const a = ACTIONS[i].k; if (KEYMAP[a] && KEYMAP[a].indexOf(k) >= 0) return a; }
    return null;
  }
  const PAD_AXIS_TH = 0.55;
  const pad = {
    enabled: true, connected: false, id: "",
    moveDir: 0, moveStart: 0, moveLast: 0, moveFired: false, softLast: 0,
    rawDir: 0,   // いま実際に入っている左右（-1/0/1。メニュー・エディタ中も更新）
    rawBoth: false,     // 左右が両方入っている（rawDir は 0 になる。記録のみ）
    moveResumed: false, // いまの横入力が「左右両方 → 片方を離した」ことで始まった（記録のみ。DAS練習の結果の文で使う）
    blockDir: 0, // 持ち越しとして無視している方向（0=なし）
    prev: {}, // エッジ検出用（前フレームの押下状態）
  };
  function padOn(gp, spec) {
    if (!spec) return false;
    if (spec.btn) for (let i = 0; i < spec.btn.length; i++) {
      const b = gp.buttons[spec.btn[i]]; if (b && (b.pressed || b.value > 0.5)) return true;
    }
    if (spec.axisPos) for (let i = 0; i < spec.axisPos.length; i++) {
      if ((gp.axes[spec.axisPos[i]] || 0) > PAD_AXIS_TH) return true;
    }
    if (spec.axisNeg) for (let i = 0; i < spec.axisNeg.length; i++) {
      if ((gp.axes[spec.axisNeg[i]] || 0) < -PAD_AXIS_TH) return true;
    }
    return false;
  }
  function padEdge(gp, key, spec, fn) {
    const active = padOn(gp, spec);
    if (active && !pad.prev[key]) fn();
    pad.prev[key] = active;
  }
  // 画面を切り替えたとき（メニュー⇄ゲーム・エディタを閉じる）のエッジ状態リセット。
  // 「次の形／ガイド切替」だけは押下中の扱いで始め、離してから押し直すまで動かさない
  // （エディタは ZR を回転に使う。押したまま閉じても、練習中の形が切り替わらないように）。
  function padPrevReset() { pad.prev = { next: true, guide: true }; }
  function pollGamepad(now) {
    if (!pad.enabled || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let gp = null;
    for (let i = 0; i < pads.length; i++) { if (pads[i]) { gp = pads[i]; break; } }
    const was = pad.connected;
    pad.connected = !!gp;
    if (gp) pad.id = gp.id;
    if (was !== pad.connected) updateGamepadStatus();
    if (!gp) { pad.moveDir = 0; pad.rawDir = 0; pad.rawBoth = false; return; }
    // いま入っている左右（メニュー・エディタ中も読んでおく。clearHeld(true) が「持ち越している方向」を知るため）
    const lf = padOn(gp, PAD_MAP.left), rt = padOn(gp, PAD_MAP.right);
    const wasBoth = pad.rawBoth; // 直前の読み取りで左右が両方入っていたか（記録のみ）
    pad.rawDir = (lf && !rt) ? -1 : ((rt && !lf) ? 1 : 0);
    pad.rawBoth = lf && rt;

    // パッドのボタン割り当て取得中：新たに押されたボタンを採用
    if (capturePadAction) {
      for (let i = 0; i < gp.buttons.length; i++) {
        if (gp.buttons[i].pressed && !(pad._capPrev && pad._capPrev[i])) {
          const done = capturePadAction; capturePadAction = null; pad._capPrev = null;
          const isNew = NEW_ACTIONS.indexOf(done) >= 0;
          // 追加した操作（次の形／ガイド切替）には、ほかの操作で使用中のボタンを割り当てない（1回の押下で両方が動くため）
          const own = isNew ? padBtnOwner(i, done) : "";
          if (own) {
            buildControlsPanel();
            ctrlHint("そのボタンは「" + labelOf(own) + "」に使われています。先にそちらの割り当てを変えてください。", true);
            return;
          }
          PAD_MAP[done] = { btn: [i] };
          if (isNew) NEW_ACTIONS.forEach(function (o) { const m = PAD_MAP[o]; if (o !== done && m && Array.isArray(m.btn)) m.btn = m.btn.filter(function (b) { return b !== i; }); });
          mapDedupeNew(); // 従来の操作に割り当てたボタンが 次の形／ガイド切替 と重なったら、そちらを外す
          saveMap("tt_padmap_v1", PAD_MAP);
          buildControlsPanel();
          ctrlHint("「" + labelOf(done) + "」のパッドボタンを設定しました。", false);
          return;
        }
      }
      pad._capPrev = {};
      for (let i = 0; i < gp.buttons.length; i++) if (gp.buttons[i].pressed) pad._capPrev[i] = true;
      return; // 取得中は通常操作を行わない
    }

    // テンプレ編集中はエディタ操作（カーソル/塗り/スタンプ）
    if (ED.open) { pollEditor(gp, now); return; }
    // メニュー画面ならゲーム操作でなくメニュー操作（移動/決定）を行う
    if (appView === "menu") { pollMenu(gp, now); return; }

    // 横移動（キーボードと同じ DAS/ARR）
    let dir = pad.rawDir;
    // clearHeld(true) の時点で入っていた方向だけ、離すか反対へ倒すまで入力なし扱い（次の問題への持ち越しを防ぐ）
    if (pad.blockDir) { if (dir === pad.blockDir) dir = 0; else pad.blockDir = 0; }
    if (dir !== pad.moveDir) {
      pad.moveDir = dir;
      pad.moveLog = null;
      if (dir !== 0) {
        const fin = finLogOn();
        if (fin) G.finesseInputs++; // パッド横移動の押下1回=1アクション
        const moved = tryMove(dir, 0);
        if (moved) sfx("move");
        pad.moveStart = now; pad.moveLast = now; pad.moveFired = false;
        pad.moveResumed = !!wasBoth; // 記録のみ
        if (fin) pad.moveLog = finLogMove(dir, moved, "pad"); // 記録のみ（最適化モードの入力ログ）
      }
    } else if (dir !== 0) {
      const el = now - pad.moveStart;
      // mv は記録用。移動そのものは従来どおり
      if (!pad.moveFired && el >= settings.das) { pad.moveFired = true; const mv = tryMove(dir, 0); pad.moveLast = now; if (pad.moveLog) finLogDas(pad.moveLog, mv); }
      else if (pad.moveFired && now - pad.moveLast >= settings.arr) { const mv = tryMove(dir, 0); pad.moveLast = now; if (pad.moveLog) finLogDas(pad.moveLog, mv); }
    }
    // ソフトドロップ（押しっぱなしで連続）
    if (padOn(gp, PAD_MAP.soft)) {
      if (now - (pad.softLast || 0) >= Math.max(15, settings.arr)) { tryMove(0, 1); pad.softLast = now; }
    }
    // 単発アクション（押した瞬間に1回）。同じフレームに重なったときは ホールド→回転→ハードドロップ の順
    // （ハードドロップを先に処理すると、回転/ホールドが次のミノに掛かってしまう）。
    padEdge(gp, "hold", PAD_MAP.hold, holdPiece);
    padEdge(gp, "cw", PAD_MAP.cw, function () { tryRotate(1); });
    padEdge(gp, "ccw", PAD_MAP.ccw, function () { tryRotate(-1); });
    padEdge(gp, "rot180", PAD_MAP.rot180, function () { tryRotate180(); });
    padEdge(gp, "hard", PAD_MAP.hard, hardDrop);
    padEdge(gp, "undo", PAD_MAP.undo, undo);
    padEdge(gp, "next", PAD_MAP.next, tpNextAction);                                           // ZR: 次の形（テンプレ練習のみ）
    padEdge(gp, "guide", PAD_MAP.guide, function () { if (G.mode === "honeycup") toggleHcGuide(); else if (G.mode === "lst") lstToggleGuide(); }); // 右スティック押し込み: ガイド切替
    // ＋ボタン: タップ=リセット / 長押し(700ms)=メニューへ戻る
    const plusOn = padOn(gp, PAD_MAP.reset);
    if (plusOn && !pad._plusPrev) { pad._plusStart = now; pad._plusConsumed = false; }
    if (plusOn && !pad._plusConsumed && now - pad._plusStart >= 700) { pad._plusConsumed = true; showMenu(); }
    if (!plusOn && pad._plusPrev && !pad._plusConsumed) doReset();
    pad._plusPrev = plusOn;
  }
  function updateGamepadStatus() {
    const el = $("pad-status"); if (!el) return;
    if (!pad.enabled) { el.textContent = "ゲームパッド: OFF"; el.className = "note pad-off"; return; }
    if (pad.connected) {
      const name = /joy-?con/i.test(pad.id) ? "Joy-Con（左右セット）" : (pad.id || "ゲームパッド").slice(0, 28);
      el.textContent = "✓ 接続中: " + name;
      el.className = "note pad-ok";
    } else {
      el.textContent = "未接続（ページを選択し、Joy-Conのボタンを1回押すと有効化）";
      el.className = "note";
    }
  }

  // ===== 操作設定（キー/パッドのリマップUI） =====
  const KEY_DISP = { " ": "Space", "ArrowLeft": "←", "ArrowRight": "→", "ArrowUp": "↑", "ArrowDown": "↓", "Control": "Ctrl", "Backspace": "⌫", "Shift": "Shift", "Escape": "Esc" };
  const PAD_BTN_NAME = { 0: "B", 1: "A", 2: "Y", 3: "X", 4: "L", 5: "R", 6: "ZL", 7: "ZR", 8: "−", 9: "＋", 10: "L押", 11: "R押", 12: "↑", 13: "↓", 14: "←", 15: "→", 16: "Home" };
  function keyDisp(keys) {
    if (!keys || !keys.length) return "（なし）";
    return keys.map(function (k) { return KEY_DISP[k] || (k.length === 1 ? k.toUpperCase() : k); }).join(" / ");
  }
  function padDisp(spec) {
    if (!spec) return "（なし）";
    const parts = [];
    (spec.btn || []).forEach(function (i) { parts.push(PAD_BTN_NAME[i] || ("b" + i)); });
    if ((spec.axisNeg && spec.axisNeg.length) || (spec.axisPos && spec.axisPos.length)) parts.push("Lスティック");
    return parts.length ? parts.join(" / ") : "（なし）";
  }
  function buildControlsPanel() {
    const root = $("controls-list"); if (!root) return;
    root.innerHTML = "";
    ACTIONS.forEach(function (a) {
      const row = document.createElement("div"); row.className = "ctrl-map-row";
      const lab = document.createElement("span"); lab.className = "cm-label"; lab.textContent = a.label;
      const kk = document.createElement("button"); kk.className = "cm-btn cm-key"; kk.textContent = keyDisp(KEYMAP[a.k]);
      kk.title = "クリックして新しいキーを押す";
      kk.addEventListener("click", function () { capturePadAction = null; captureKeyAction = a.k; ctrlHint("「" + a.label + "」に割り当てるキーを押してください（Escで取消）。", false); });
      const pp = document.createElement("button"); pp.className = "cm-btn cm-pad"; pp.textContent = padDisp(PAD_MAP[a.k]);
      pp.title = "クリックして新しいパッドボタンを押す";
      pp.addEventListener("click", function () { captureKeyAction = null; capturePadAction = a.k; pad._capPrev = null; ctrlHint("「" + a.label + "」に割り当てるパッドのボタンを押してください。", false); });
      row.appendChild(lab); row.appendChild(kk); row.appendChild(pp);
      root.appendChild(row);
    });
    tpKeyNotes(); // テンプレ練習パネルの説明文に出すキー名も、いまの割当に合わせる
  }
  // 操作設定の案内。ヒント欄（ゲーム画面）に加えて、操作設定パネルの中にも出す
  // （操作設定はメニュー画面にあり、そこではヒント欄が見えないため。断られたときに無反応に見えないように）。
  function ctrlHint(msg, isErr) {
    flashHint(msg, isErr);
    const el = $("controls-msg");
    if (el) { el.textContent = msg; el.className = "note ctrl-msg" + (isErr ? " err" : ""); }
  }
  function resetControls() {
    KEYMAP = JSON.parse(JSON.stringify(KEYMAP_DEFAULT));
    PAD_MAP = JSON.parse(JSON.stringify(PAD_MAP_DEFAULT));
    saveMap("tt_keymap_v1", KEYMAP); saveMap("tt_padmap_v1", PAD_MAP);
    captureKeyAction = null; capturePadAction = null;
    buildControlsPanel();
    ctrlHint("操作設定をデフォルトに戻しました。", false);
  }

  window.addEventListener("gamepadconnected", function () { updateGamepadStatus(); });
  window.addEventListener("gamepaddisconnected", function () { pad.connected = false; updateGamepadStatus(); });

  function doKeyAction(act) {
    if (act === "left") { held.left = true; pressMove(-1); }
    else if (act === "right") { held.right = true; pressMove(1); }
    else if (act === "soft") { held.soft = { last: performance.now() }; tryMove(0, 1); }
    else if (act === "hard") hardDrop();
    else if (act === "cw") tryRotate(1);
    else if (act === "ccw") tryRotate(-1);
    else if (act === "rot180") tryRotate180();
    else if (act === "hold") holdPiece();
    else if (act === "undo") undo();
    else if (act === "reset") doReset();
    else if (act === "next") tpNextAction();                                 // テンプレ練習: 次の形
    else if (act === "guide") { if (G.mode === "honeycup") toggleHcGuide(); else if (G.mode === "lst") lstToggleGuide(); } // 目標ガイドの表示切替
  }
  // 文字を打ち込む要素にフォーカスがあるか（チェックボックス・セレクト・ボタンは含めない）
  function isTextEntry(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName === "INPUT") {
      return !/^(checkbox|radio|button|submit|reset|range|color|file|image)$/.test(String(el.type || "text").toLowerCase());
    }
    return false;
  }
  // ウィンドウを離れたら押しっぱなし状態を解除（keyup を取りこぼして動き続けるのを防ぐ）
  window.addEventListener("blur", function () { clearHeld(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) clearHeld(); });
  // ゲーム画面のセレクト/チェックボックスは、変更後にフォーカスを外してキー操作をゲームへ戻す
  document.addEventListener("change", function (e) {
    const t = e.target;
    if (appView !== "game" || !t || !t.tagName) return;
    if (t.tagName === "SELECT" || (t.tagName === "INPUT" && /^(checkbox|radio)$/.test(String(t.type).toLowerCase()))) {
      try { t.blur(); } catch (err) {}
    }
  });
  window.addEventListener("keydown", function (e) {
    // パッド割り当て取得中に Esc → 取得モード解除（ゲームパッドが止まったままになるのを防ぐ）
    if (capturePadAction && e.key === "Escape") {
      e.preventDefault(); capturePadAction = null; pad._capPrev = null;
      buildControlsPanel(); ctrlHint("パッドの割り当て設定を取り消しました。", false);
      return;
    }
    // キー割り当て取得中：次の打鍵を採用（Escで取消）
    if (captureKeyAction) {
      e.preventDefault();
      const done = captureKeyAction; captureKeyAction = null;
      let msg = "キー設定を取り消しました。", err = false;
      if (e.key !== "Escape") {
        // 英字1文字は大文字小文字の両方を登録（CapsLock/Shiftでも反応するように）
        const keys = (e.key.length === 1 && /[a-z]/i.test(e.key)) ? [e.key.toLowerCase(), e.key.toUpperCase()] : [e.key];
        const isNew = NEW_ACTIONS.indexOf(done) >= 0;
        // 追加した操作（次の形／ガイド切替）には、ほかの操作で使用中のキーを割り当てない（押しても従来の操作しか動かないため）
        const own = isNew ? (keyOwner(keys[0], done) || keyOwner(keys[keys.length - 1], done)) : "";
        if (own) { msg = "そのキーは「" + labelOf(own) + "」に使われています。先にそちらの割り当てを変えてください。"; err = true; }
        // M は「メニューへ戻る」に固定（割当より先に処理される）。次の形／ガイド切替に割り当てても動かないので断る
        else if (isNew && /^[mM]$/.test(e.key)) { msg = "M キーは「メニューへ戻る」専用です。別のキーを選んでください。"; err = true; }
        else {
          KEYMAP[done] = keys;
          if (isNew) NEW_ACTIONS.forEach(function (o) { if (o !== done && Array.isArray(KEYMAP[o])) KEYMAP[o] = KEYMAP[o].filter(function (k) { return keys.indexOf(k) < 0; }); });
          mapDedupeNew(); // 従来の操作に割り当てたキーが 次の形／ガイド切替 と重なったら、そちらを外す
          saveMap("tt_keymap_v1", KEYMAP);
          msg = "「" + labelOf(done) + "」のキーを設定しました。";
        }
      }
      buildControlsPanel();
      ctrlHint(msg, err);
      return;
    }
    // テンプレ編集中はエディタが入力を占有（ブラシ/カーソル/取消/保存）
    if (ED.open) { if (handleEditorKey(e)) return; }
    // メニュー画面：矢印=移動 / Enter・Space=決定（設定の入力欄にフォーカス中は通常動作を優先）
    if (appView === "menu" && handleMenuKey(e)) return;
    // メニュー表示中は、ゲーム操作キーを裏のゲームに届けない（Rで裏のゲームが再開する等を防ぐ）
    if (appView !== "game") return;
    // 文字入力中（テト譜欄・JSON欄・名前欄）はブラウザの通常動作に任せる（Backspace・Ctrl+C・文字キー）
    if (isTextEntry(document.activeElement)) return;
    // ゲーム中：Esc または M でメニューへ戻る（Cmd+M などの修飾キー付きはブラウザ/OS のショートカットなので除く）
    const noMod = !e.metaKey && !e.ctrlKey && !e.altKey;
    if (e.key === "Escape" || (noMod && (e.key === "m" || e.key === "M"))) { e.preventDefault(); showMenu(); return; }
    // （テンプレ練習の G＝ガイド切替・N＝次の形 は、操作設定で変えられる通常の操作として下で処理する）
    // 最適化（通常）: H キーで答えの見せ方を切替（表示 → 手数だけ → 非表示）。H を操作に割り当てている場合はそちらを優先
    // （割当先が 次の形／ガイド切替 のときは、最適化では何もしない操作なので、答えの切替を優先する）
    const hAct = (e.key === "h" || e.key === "H") ? actionForKey(e.key) : "";
    if (noMod && G.mode === "finesse" && !G.finesseTimed && (e.key === "h" || e.key === "H") && (!hAct || NEW_ACTIONS.indexOf(hAct) >= 0)) {
      e.preventDefault();
      if (!e.repeat) finSetAns(FIN_ANS[(FIN_ANS.indexOf(FIN_CFG.ans) + 1) % FIN_ANS.length]);
      return;
    }
    // 修飾キー付きの組み合わせ（Cmd+R・Alt+← など）はブラウザのショートカットとして通す。
    // ただし、その修飾キー自体がゲーム操作に割り当てられている場合（既定: Ctrl=左回転）は同時押しとして扱う。
    if ((e.metaKey && e.key !== "Meta" && !actionForKey("Meta")) ||
        (e.ctrlKey && e.key !== "Control" && !actionForKey("Control")) ||
        (e.altKey && e.key !== "Alt" && !actionForKey("Alt"))) return;
    const act = actionForKey(e.key);
    // 横/ソフトはDAS/ARRで処理。その他は1押下=1回にするためブラウザのキーリピートは無視。
    // リピート分も既定動作は止める（止めないと、フォーカスの残ったボタンが Space 長押しで押されたり、
    // 長押しでページがスクロールしたりする）。
    if (e.repeat) { if (act) e.preventDefault(); return; }
    if (!act) return;
    // 次の形／ガイド切替 は、修飾キーとの同時押し（Ctrl+G＝ブラウザの検索 など）では動かさない
    //（Ctrl は左回転に割り当てているので上の判定を通るが、盤面を切り替える操作を巻き込まないようにする）
    if (NEW_ACTIONS.indexOf(act) >= 0 &&
        ((e.metaKey && e.key !== "Meta") || (e.ctrlKey && e.key !== "Control") || (e.altKey && e.key !== "Alt"))) return;
    e.preventDefault();
    doKeyAction(act);
  });
  window.addEventListener("keyup", function (e) {
    const act = actionForKey(e.key);
    // 離した方向だけ解除。反対が押されたままなら、そちらの連続移動を再開（切替えで止まらない）。
    if (act === "left") { held.left = false; if (held.right) resumeMove(1); else held.move = null; }
    else if (act === "right") { held.right = false; if (held.left) resumeMove(-1); else held.move = null; }
    else if (act === "soft") { held.soft = null; }
  });

  // ===== LST積み∞（v84）: 端で T-Spin ダブルを繰り返す無限練習 =====
  // 形の座標と検算は js/lst_loop.js（window.TT_LST）。ここは出題・判定・表示だけ。
  //   1 ラウンド = 壁ミノ → 屋根ミノ → T（T-Spin ダブル）。
  //   置き場所が違うときは固定せず、同じミノを出し直す（盤面は壊れない。連続数だけ 0 に戻る）。
  //   反対側の 5 列はアプリが補充する。井戸が 4 段たまったら I を 1 個配る（井戸に入れるとテトリス）。
  // 保存（追加のみ。既存のキーには触れない）:
  //   tt_lst_stats_v1 = {"v":1,"level":1|2|3|4,"side":"L|R","guide":true|false,"best":[n,n,n],"tsd":n,"tetris":n}
  //   best はレベル 1〜3 の最高連続 T-Spin ダブル数。レベル 4（実戦）の記録は tt_lst_battle_v1 に分けて持つ（下の「LST 実戦」）。
  const LSTD = window.TT_LST || null;
  const LST_KEY = "tt_lst_stats_v1";
  function lstLoad() {
    const out = { level: 2, side: "L", guide: true, best: [0, 0, 0], tsd: 0, tetris: 0 };
    try {
      const o = JSON.parse(localStorage.getItem(LST_KEY) || "null");
      if (o && typeof o === "object") {
        const num = function (v) { v = Math.floor(Number(v)); return (isFinite(v) && v > 0) ? v : 0; };
        if (o.level === 1 || o.level === 2 || o.level === 3 || o.level === 4) out.level = o.level; // 4 = 実戦（v86）
        if (o.side === "L" || o.side === "R") out.side = o.side;
        if (typeof o.guide === "boolean") out.guide = o.guide;
        if (Array.isArray(o.best)) for (let i = 0; i < 3; i++) out.best[i] = num(o.best[i]);
        out.tsd = num(o.tsd); out.tetris = num(o.tetris);
      }
    } catch (e) {}
    return out;
  }
  let LSTS = lstLoad();
  function lstSave() {
    try {
      localStorage.setItem(LST_KEY, JSON.stringify({ v: 1, level: LSTS.level, side: LSTS.side, guide: LSTS.guide, best: LSTS.best, tsd: LSTS.tsd, tetris: LSTS.tetris }));
    } catch (e) {}
  }
  // 別の画面（タブ）で更新された記録を取り込む。レベル・向き・ガイドは、進行中の練習を変えないよう今の値のまま。
  window.addEventListener("storage", function (e) {
    if (e.key === LSTB_KEY || e.key === null) { const b = lstbLoad(); b.start = LSTB.start; b.range = LSTB.range; LSTB = b; } // 実戦の記録（始める形・案内の範囲は今の値のまま）
    if (e.key === LSTN_KEY || e.key === null) { lstNotes = lstNotesLoad(); lstNotesText = lstNotesMake(); } // 実戦のつまずき
    if (e.key === LSTN_KEY) { if (G.mode === "lst" && appView === "game") lstPanelRefresh(); return; }
    if (e.key !== LST_KEY && e.key !== LSTB_KEY && e.key !== null) return;
    const o = lstLoad();
    o.level = LSTS.level; o.side = LSTS.side; o.guide = LSTS.guide;
    LSTS = o;
    if (G.mode === "lst" && appView === "game") lstStatus();
  });
  function lstSpec() { return LSTD.spec(LSTS.side, G.lst.st, G.lst.b); }
  function lstUnit() { return LSTD.readUnit(G.grid, LSTS.side, G.lst.st, G.lst.b); }
  // いまのミノを置く場所。part: "wall" | "roof" | "t" | "i"。置く場所が無いミノは null。
  function lstTargetFor(piece) {
    if (!G.lst || !LSTD) return null;
    const sp = lstSpec();
    if (piece === "T") return { part: "t", cells: sp.t, sp: sp };
    if (piece === sp.wallPiece) return { part: "wall", cells: sp.wall, sp: sp };
    if (piece === sp.roofPiece) return { part: "roof", cells: sp.roof, sp: sp };
    if (piece === "I" && G.lst.b >= 4) {
      const cells = [];
      for (let h = 0; h < 4; h++) cells.push([LSTD.row(h), sp.wellCol]);
      return { part: "i", cells: cells, sp: sp };
    }
    return null;
  }
  // ネクストを先まで並べる。qSt / qB は「次に並べるラウンド」の状態（I を配ったら井戸は 4 段減る前提で進める）。
  function lstFillQueue(n) {
    const L = G.lst; if (!L || !LSTD) return;
    let guard = 0;
    while (G.queue.length < n && guard++ < 40) {
      if (L.qB >= 4) { G.queue.push("I"); L.qB -= 4; }
      const sp = LSTD.spec(LSTS.side, L.qSt, L.qB);
      const ps = (LSTS.level === 1) ? ["T"] : [sp.wallPiece, sp.roofPiece, "T"];
      if (LSTS.level === 3) {
        for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = ps[i]; ps[i] = ps[j]; ps[j] = t; }
      }
      for (let i = 0; i < ps.length; i++) G.queue.push(ps[i]);
      L.qSt = sp.next.st; L.qB = sp.next.b;
    }
  }
  // レベル1: 壁と屋根を置いた状態から始める（T の回転入れだけを練習する）
  function lstPrePlace() {
    const sp = lstSpec();
    sp.wall.forEach(function (rc) { G.grid[rc[0]][rc[1]] = E.PIECES[sp.wallPiece].color; });
    sp.roof.forEach(function (rc) { G.grid[rc[0]][rc[1]] = E.PIECES[sp.roofPiece].color; });
  }
  // 反対側の 5 列を、いまの状態の高さまで埋める。ユニット側が表と合わないとき（起きない想定）は盤面を作り直す。
  function lstRefill() {
    const L = G.lst, sp = lstSpec();
    for (let h = 0; h <= sp.fillTop; h++) for (let k = 5; k < 10; k++) {
      const r = LSTD.row(h), c = LSTD.col(LSTS.side, k);
      if (!G.grid[r][c]) G.grid[r][c] = HC_GRAY;
    }
    if (LSTS.level === 1) lstPrePlace();
    if (!lstUnit().ok) {
      G.grid = LSTD.build(LSTS.side, L.st, L.b, HC_GRAY);
      if (LSTS.level === 1) lstPrePlace();
    }
  }
  function lstHoldTip() {
    if (LSTS.level !== 3) return "";
    const hk = keyForAction("hold");
    return "ホールド" + (hk ? "(" + hk + ")" : "") + "で入れ替えられます。";
  }
  // いまのミノが「まだ置けない」理由（置けるなら ""）。出現時の案内と、置いたときの判定の両方で使う。
  function lstNotReady(piece, tg) {
    // I に置く場所が無いのは「井戸 3 段・このラウンドの T がまだ」のときだけ（レベル3 で T をホールドしていると、I が T より先に出る）。
    // 見た目は 1 列あいた段が 4 段以上あるが、その列の上 2 段は T の穴なので、理由は段数ではなく「T が先」と書く。
    if (!tg) return (piece === "I") ? "I は、このラウンドの T を入れたあとに使います。" : "このミノはいま置く場所がありません。";
    if (tg.part === "t") {
      const u = lstUnit();
      return (u.wall && u.roof) ? "" : "T は壁と屋根を置いたあとに入れます。";
    }
    if (tg.part !== "i" && LSTD.cellsFilled(G.grid, tg.cells)) return "この " + piece + " は次のラウンドの分です。先に T を入れます。";
    return "";
  }
  // 置く場所の表示（ガイド ON のときだけ黄色の枠）と、ヒント文を今のミノに合わせる
  function lstSyncTarget() {
    G.targetCells = null;
    G.lstAlt = null; G.lstFill = null; G.lstBad = null;
    lstPlanStop(); lstHoldCue(false);
    if (G.mode !== "lst" || !G.lst) return;
    if (G.lst.battle) { lstBattleSync(); return; }
    if (G.active && LSTS.guide) {
      const tg = lstTargetFor(G.active.piece);
      if (tg && !lstNotReady(G.active.piece, tg)) G.targetCells = tg.cells;
    }
    lstHint();
  }
  function lstHint() {
    const L = G.lst; if (!L) return;
    if (L.battle) { lstBattleHint(); return; }
    const a = G.active, side = (LSTS.side === "L") ? "左" : "右";
    let body = "";
    if (a) {
      const tg = lstTargetFor(a.piece), wait = lstNotReady(a.piece, tg);
      // 直前の ✗ が同じ理由を言っているときは、理由をくり返さない（ホールドの案内だけ続ける）
      if (wait) body = ((L.fb && L.fb.text.indexOf(wait) >= 0) ? "" : wait) + lstHoldTip();
      else if (tg.part === "i") body = "【I】縦にして、空いている列（井戸）へ → テトリス。";
      else if (tg.part === "t") {
        // 操作名で書く（「落とす」だけだとドロップボタンと読めてしまう）: ↓＝ソフトドロップ、ドロップ＝ハードドロップ
        body = "【T】縦（出っ張りを" + side + "）で ↓ を底まで → " + (tg.sp.tEntry.dir < 0 ? "左" : "右") + "回転 → ドロップで確定。";
      } else if (tg.part === "wall") body = "【壁】" + a.piece + " ミノを" + side + "端へ。";
      else body = "【屋根】" + a.piece + " ミノを壁の反対側へ（T の穴にフタをする）。";
    } else if (G.over) body = "ミノを出せなくなりました。" + (keyForAction("reset") || "「リセット」") + " でやり直し。";
    flashHint([L.fb ? L.fb.text : "", body].filter(Boolean).join(" ｜ "), !!(L.fb && L.fb.bad));
  }
  function lstModeLabel() { return "LST積み∞（" + (LSTS.side === "L" ? "左" : "右") + "・" + (LSTS.level === 4 ? "実戦" : "レベル" + LSTS.level) + "）"; }
  function lstStatus() {
    const L = G.lst;
    if (L && L.battle) {
      // 何巡目（配られた数から）／連続（最高）／余り（反対側が、次の T-Spin ダブルに要る段より何段多いか。足りないときは「不足 n 段」）
      const sur = LSTR ? LSTR.surplus(G.grid, LSTS.side) : 0;
      const dealt = G.pieces + (G.active ? 1 : 0) + (G.hold ? 1 : 0); // 配られた数（固定した数＋いまのミノ＋ホールド）
      G.cycles = Math.max(1, Math.ceil(dealt / 7)); // スタッツ欄の「巡目」も同じ数にする
      setTa(G.cycles + "巡目 ｜ 連続 " + L.streak + "（最高 " + LSTB.best + "）｜ " + (sur < 0 ? "不足 " + (-sur) : "余り " + sur) + " 段");
      lstPanelRefresh();
      return;
    }
    // 井戸の段数は「あと何回でテトリスか」で書く（盤面の見た目の段数は T の穴の分だけ多く見えるため、n/4 だと食い違って見える）
    // 井戸は T-Spin ダブル 2 回（Q → P → Q）で 1 段ふえ、4 段で I が使える。Q0 から数えて 8 回。
    const left = L ? Math.max(0, (4 - L.b) * 2 - (L.st === "P" ? 1 : 0)) : 0;
    if (L) setTa("連続 " + L.streak + " ｜ 最高 " + LSTS.best[LSTS.level - 1] + " ｜ " +
      (L.b >= 4 ? "I でテトリス！" : "テトリスまであと " + left + " 回"));
    lstPanelRefresh();
  }
  function lstPanelRefresh() {
    const lv = $("lst-level"), sd = $("lst-side"), gd = $("lst-guide"), st = $("lst-stats");
    if (lv) lv.value = String(LSTS.level);
    if (sd) sd.value = LSTS.side;
    if (gd) gd.checked = !!LSTS.guide;
    // 実戦（レベル4）のときだけ「始める形」と実戦の説明を出す
    const battle = LSTS.level === 4, sr = $("lst-start-row"), ss = $("lst-start"), rr = $("lst-range-row"), rs = $("lst-range"), n1 = $("lst-note-loop"), n2 = $("lst-note-battle");
    // 実戦の間だけの目印（盤面下の 1 行が長いので、文字を小さくして盤面の幅に収める。css 側）
    const vg = $("view-game");
    if (vg) vg.classList.toggle("lst-battle", battle && G.mode === "lst");
    if (sr) sr.style.display = battle ? "" : "none";
    if (ss) ss.value = LSTB.start;
    if (rr) rr.style.display = battle ? "" : "none";
    if (rs) rs.value = LSTB.range;
    if (n1) n1.style.display = battle ? "none" : "";
    if (n2) n2.style.display = battle ? "" : "none";
    if (st && battle) {
      const L = (G.mode === "lst" && G.lst && G.lst.battle) ? G.lst : null;
      st.textContent = "実戦の最高連続（T-Spin ダブル）: " + LSTB.best +
        (L ? "\nこの回: T-Spin ダブル " + L.tsd + " 回・テトリス " + L.tetris + " 回・T の無駄 " + L.waste + " 回" : "") + lstNotesText;
      return;
    }
    if (st) {
      const any = LSTS.tsd || LSTS.tetris || LSTS.best[0] || LSTS.best[1] || LSTS.best[2];
      st.textContent = any
        ? "最高連続（T-Spin ダブル）\nレベル1: " + LSTS.best[0] + " ／ レベル2: " + LSTS.best[1] + " ／ レベル3: " + LSTS.best[2] +
          "\n累計: T-Spin ダブル " + LSTS.tsd + " 回・テトリス " + LSTS.tetris + " 回"
        : "まだ記録がありません。";
    }
  }
  // 置き間違い: 固定せず、同じミノを出現位置に出し直す（ホールドも使えるように戻す）
  function lstMiss(why) {
    const L = G.lst, piece = G.active.piece, had = L.streak;
    L.streak = 0;
    L.fb = { text: "✗ " + why + (had ? " 連続 " + had + " で終了。" : ""), bad: true };
    sfx("wrong");
    const st = E.spawnState(piece);
    if (E.collide(G.grid, st.piece, st.rot, st.px, st.py)) { G.active = null; G.over = true; }
    else G.active = st;
    G.canHold = true; G.lastRotation = false;
    lstStatus(); lstSyncTarget(); render();
  }
  function handleLstLock() {
    const a = G.active, L = G.lst;
    if (!L || !LSTD) return;
    const tg = lstTargetFor(a.piece);
    let why = lstNotReady(a.piece, tg);
    if (!why) {
      const hit = E.cellKey(E.absCells(a.piece, a.rot, a.px, a.py)) === E.cellKey(tg.cells);
      if (tg.part === "t") {
        if (!hit) why = "T は ↓ で底まで下ろしてから回します（先にドロップしない）。";
        else if (!G.lastRotation || E.tSpinType(G.grid, a, G.lastKick) !== "full") why = "回転入れになっていません。穴の底で回してから、そのまま確定します。";
      } else if (!hit) {
        why = (tg.part === "wall" ? "壁" : tg.part === "roof" ? "屋根" : "I") + "の位置が違います" + (LSTS.guide ? "（黄色の枠へ）。" : "。");
      }
    }
    if (why) { lstMiss(why); return; }
    E.lock(G.grid, a.piece, a.rot, a.px, a.py);
    G.pieces++; G.active = null; G.targetCells = null; L.fb = null;
    if (tg.part === "t" || tg.part === "i") {
      const spin = (tg.part === "t") ? "full" : "none";
      const cl = E.clearLines(G.grid);
      G.grid = cl.grid; G.lines += cl.cleared;
      G.lastClearLabel = clearLabel(spin, cl.cleared);
      clearSfx(spin, cl.cleared, false);
      if (tg.part === "t") {
        G.tspins++; L.streak++; LSTS.tsd++;
        if (L.streak > LSTS.best[LSTS.level - 1]) LSTS.best[LSTS.level - 1] = L.streak;
        L.st = tg.sp.next.st; L.b = tg.sp.next.b;
        L.fb = { text: "✓ T-Spin ダブル！ 連続 " + L.streak };
      } else {
        L.b = Math.max(0, L.b - 4); LSTS.tetris++;
        L.fb = { text: "✓ テトリス！" };
      }
      lstSave();
      lstRefill();
    }
    lstStatus();
    spawnFromQueue(); // → lstSyncTarget でヒントと置く場所を更新
  }
  function startLst() {
    if (G.chain) G.chain.on = false;
    G.mode = "lst"; G.template = null; resetCommon();
    modeLabel.textContent = lstModeLabel();
    if (!LSTD) { flashHint("LST積みのデータを読み込めませんでした。ページを再読み込みしてください。", true); render(); return; }
    if (LSTS.level === 4) {
      if (!LSTR) { flashHint("LST 実戦のデータを読み込めませんでした。ページを再読み込みしてください。", true); render(); return; }
      G.lst = { battle: true, fb: null, streak: 0, tsd: 0, tetris: 0, waste: 0, brokenAt: null, last: null, next: null };
      G.lstNoted = {}; // つまずきを数え終えた手（固定した数 → 1。「戻す」で巻き戻さないよう G.lst の外に置く）
      G.grid = lstBattleBoard();
      lstStatus();
      spawnFromQueue();
      return;
    }
    G.lst = { st: "Q", b: 0, streak: 0, qSt: "Q", qB: 0, fb: null };
    G.grid = LSTD.build(LSTS.side, "Q", 0, HC_GRAY);
    if (LSTS.level === 1) lstPrePlace();
    lstStatus();
    spawnFromQueue();
  }
  // 「次へ」（N／Joy-Con ZR）: いまのラウンドを飛ばして次の形から。連続数は 0 に戻る。
  function lstSkip() {
    if (G.mode !== "lst" || !G.lst || !LSTD || appView !== "game") return;
    if (G.lst.battle) { // 実戦は飛ばせない（自分で積み続ける）
      const rk = keyForAction("reset");
      G.lst = Object.assign({}, G.lst, { fb: { text: "実戦では飛ばせません（" + (rk ? rk + "＝" : "リセットで") + "最初から）" } });
      lstHint(); return;
    }
    const L = G.lst, sp = lstSpec();
    L.st = sp.next.st; L.b = sp.next.b;
    while (L.b >= 4) L.b -= 4; // 井戸がたまっていたら、テトリスを済ませた形から
    L.streak = 0; L.qSt = L.st; L.qB = L.b;
    G.grid = LSTD.build(LSTS.side, L.st, L.b, HC_GRAY);
    if (LSTS.level === 1) lstPrePlace();
    G.queue = []; G.hold = null; G.over = false; G.history = [];
    L.fb = { text: "次のラウンドへ進みました（連続は 0 から）" };
    lstStatus();
    spawnFromQueue();
  }
  function lstSetLevel(v) {
    v = Number(v);
    if (v !== 1 && v !== 2 && v !== 3 && v !== 4) return;
    LSTS.level = v; lstSave();
    if (G.mode === "lst" && appView === "game") startLst(); else lstPanelRefresh();
  }
  function lstSetSide(v) {
    if (v !== "L" && v !== "R") return;
    LSTS.side = v; lstSave();
    if (G.mode === "lst" && appView === "game") startLst(); else lstPanelRefresh();
  }
  function lstSetGuide(on) {
    LSTS.guide = !!on; lstSave(); lstPanelRefresh();
    if (G.mode === "lst" && G.lst) { lstSyncTarget(); render(); }
  }
  function lstToggleGuide() {
    if (G.mode !== "lst" || !G.lst) return;
    G.lst = Object.assign({}, G.lst, { fb: { text: "置く場所の表示: " + (LSTS.guide ? "OFF" : "ON") } });
    lstSetGuide(!LSTS.guide);
  }
  function lstResetStats() {
    if (LSTS.level === 4) { // 実戦: 実戦の記録だけを消す（レベル 1〜3 の記録は残す）
      const liveB = !!(G.mode === "lst" && G.lst && G.lst.battle && G.lst.streak);
      if (!LSTB.best && !liveB && !lstNotes.length) return;
      if (!window.confirm("LST 実戦の記録（最高連続とつまずき）を消します。" + (liveB ? "いまの連続も 0 に戻ります。" : "") + "よろしいですか？")) return;
      LSTB.best = 0;
      lstNotes = []; lstNotesSave(); // 数え終えた手数（G.lstNoted）は戻さない。戻すと、消した分が「戻す」で復活する
      if (G.mode === "lst" && G.lst && G.lst.battle) {
        G.lst = Object.assign({}, G.lst, { streak: 0 });
        // 履歴の写しの連続も 0 にする（残すと「戻す」で連続が復活し、消す前の分が最高記録として保存し直される）
        G.history.forEach(function (s) { if (s.lst) s.lst = Object.assign({}, s.lst, { streak: 0 }); });
      }
      lstbSave();
      if (G.mode === "lst" && G.lst) lstStatus(); else lstPanelRefresh();
      return;
    }
    if (!(LSTS.tsd || LSTS.tetris || LSTS.best[0] || LSTS.best[1] || LSTS.best[2])) return;
    const live = !!(G.mode === "lst" && G.lst && G.lst.streak);
    if (!window.confirm("LST積みの記録（最高連続・累計）を消します。" + (live ? "いまの連続も 0 に戻ります。" : "") + "よろしいですか？")) return;
    LSTS.best = [0, 0, 0]; LSTS.tsd = 0; LSTS.tetris = 0;
    // 進行中の連続も 0 に戻す（残すと、消す前の分がそのまま新しい最高記録として保存し直される）
    if (G.lst) G.lst.streak = 0;
    lstSave(); lstStatus();
  }

  // ===== LST 実戦（レベル4・v86）: 本物の 7 種 1 巡で、全ミノを自分で積む =====
  // 判定と案内は js/lst_rule.js（window.TT_LSTRULE）。ここは配る・数える・表示するだけ。
  //   - 置いたミノはすべて固定（フリーと同じ処理）。ホールドは 1 ミノにつき 1 回。「戻す」で 1 手ずつ戻せる（連続・回数も戻る）。
  //   - 連続 = T-Spin ダブルを続けた回数。T をそれ以外で固定したら 0 に戻る。崩れは表示だけ（連続は戻さない）。
  //   - G.lst は固定のたびに新しいオブジェクトへ差し替える（履歴に浅い写しを残すので、中身を書き換えない）。
  //   - G.lst.last = 直前に固定したミノ、G.lst.next = ホールドのあとに出たミノの置き場所（案内どおりにホールドしたとき。固定したら消す）。
  // 保存（新しいキー。既存のキーには触れない）:
  //   tt_lst_battle_v1 = {"v":1,"best":n,"start":"form"|"empty","range":"all"|"unit"}
  //     best = 連続の最高、start = 始める形、range = 案内の範囲（v87。all＝全部の列 / unit＝井戸側の 5 列だけ。無ければ all）
  const LSTR = window.TT_LSTRULE || null;
  const LSTP = window.TT_LSTPLAN || null; // 全部の列の案内（先読み。js/lst_plan.js）。無ければ井戸側だけの案内で動く
  const LSTB_KEY = "tt_lst_battle_v1";
  function lstbLoad() {
    const out = { best: 0, start: "form", range: "all" };
    try {
      const o = JSON.parse(localStorage.getItem(LSTB_KEY) || "null");
      if (o && typeof o === "object") {
        const v = Math.floor(Number(o.best));
        if (isFinite(v) && v > 0) out.best = v;
        if (o.start === "form" || o.start === "empty") out.start = o.start;
        if (o.range === "all" || o.range === "unit") out.range = o.range;
      }
    } catch (e) {}
    return out;
  }
  let LSTB = lstbLoad();
  function lstbSave() {
    try { localStorage.setItem(LSTB_KEY, JSON.stringify({ v: 1, best: LSTB.best, start: LSTB.start, range: LSTB.range })); } catch (e) {}
  }
  // つまずきの記録（v87）: 連続が切れた・崩れた・積み上がった、の 3 場面だけを 1 件ずつ残す。原因は判定で言えるものだけ。
  //   tt_lst_battle_log_v1 = {"v":1,"log":[[何巡目, そのときの連続, 原因, ミノ], …]}   古い順に最大 50 件。
  //   原因が "over"（積み上がり）のときだけ、4 番目はミノでなく余りの段数。
  //   tt_lst_battle_v1 に足さないのは、旧版の画面が保存すると、知らない項目が消えるため。
  const LSTN_KEY = "tt_lst_battle_log_v1", LSTN_MAX = 50;
  const LSTN_TEXT = {
    tn: "T の穴が無かった", tl: "T の段が足りない", tk: "T を入れそこねた",
    well: "井戸にマス", hu: "井戸側に穴", hf: "反対側に穴", arm: "T の穴が使えない", step: "井戸の両隣の段差", over: "積み上がり"
  };
  function lstNotesLoad() {
    try {
      const o = JSON.parse(localStorage.getItem(LSTN_KEY) || "null");
      if (!o || !Array.isArray(o.log)) return [];
      return o.log.filter(function (e) {
        return Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 1 && Number.isInteger(e[1]) && e[1] >= 0 &&
          typeof e[2] === "string" && Object.prototype.hasOwnProperty.call(LSTN_TEXT, e[2]) &&
          (e[2] === "over" ? Number.isInteger(e[3]) : (typeof e[3] === "string" && /^[IJLOSTZ]$/.test(e[3])));
      }).map(function (e) { return e.slice(0, 4); }).slice(-LSTN_MAX);
    } catch (e) { return []; }
  }
  // パネルの文（出現のたびに呼ばれるので、記録が変わったときだけ作る）
  function lstNotesMake() {
    if (!lstNotes.length) return "";
    const n = {};
    lstNotes.forEach(function (e) { n[e[2]] = (n[e[2]] || 0) + 1; });
    const top = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; }).slice(0, 3); // 同数なら先に起きたほうが先
    return "\n\nつまずき（最近 " + LSTN_MAX + " 件まで）\n" + top.map(function (c) { return LSTN_TEXT[c] + " " + n[c]; }).join("・") +
      "\n最近:\n" + lstNotes.slice(-3).reverse().map(function (e) {
        const x = e[2] !== "over" ? e[3] : (e[3] < 0 ? "不足 " + (-e[3]) : "余り " + e[3]) + " 段";
        return e[0] + "巡目・連続 " + e[1] + "・" + LSTN_TEXT[e[2]] + "（" + x + "）";
      }).join("\n");
  }
  let lstNotesOk = true;   // 最後の保存ができたか。できないあいだは、手元の一覧を正とする
  let lstNotes = lstNotesLoad();
  let lstNotesText = lstNotesMake();
  function lstNotesSave() {
    lstNotesText = lstNotesMake();
    try { localStorage.setItem(LSTN_KEY, JSON.stringify({ v: 1, log: lstNotes })); lstNotesOk = true; } catch (e) { lstNotesOk = false; }
  }
  // 1 件残す。同じ局の同じ手は最初の 1 回だけ（「戻す」でやり直しても二重に数えない）。🎯 の ON/OFF とは関係なく残す。
  function lstNote(code, streak, x) {
    if (x == null || G.lstNoted[G.pieces]) return;
    G.lstNoted[G.pieces] = 1;
    if (lstNotesOk) try { localStorage.getItem(LSTN_KEY); lstNotes = lstNotesLoad(); } catch (e) {} // 別の画面が足した分を取り込んでから足す（保存が使えないときは手元の分に足す）
    lstNotes.push([Math.max(1, Math.ceil((G.pieces + (G.hold ? 1 : 0)) / 7)), streak, code, x]); // 何巡目 = 固定した数＋ホールド（この手までに配られた数）から
    lstNotes = lstNotes.slice(-LSTN_MAX);
    lstNotesSave();
    lstPanelRefresh();
  }
  function lstIsBattle() { return G.mode === "lst" && !!G.lst && !!G.lst.battle; }
  // 始める形。"form" = LST の形（S・Z を使う段。1 巡目の全 5,040 順で、穴なし・T の無駄なしで置けることを確認した形）
  function lstBattleBoard() {
    const g = E.emptyGrid();
    if (LSTB.start !== "form") return g;
    const g0 = LSTR.canon("A", 1);
    for (let r = 0; r < E.ROWS; r++) for (let k = 0; k < 5; k++) if (g0[r][k]) g[r][LSTD.col(LSTS.side, k)] = HC_GRAY;
    for (let h = 0; h < 3; h++) for (let k = 5; k < 10; k++) g[LSTD.row(h)][LSTD.col(LSTS.side, k)] = HC_GRAY;
    return g;
  }
  // ミノを固定した直後（段の消去のあと）に 1 回。連続・回数を数え、結果の文を作る。
  function lstBattleAfterLock(piece, spin, cleared) {
    const L = Object.assign({}, G.lst, { last: piece, next: null });
    let fb = null, note = null;
    if (piece === "T") {
      if (spin === "full" && cleared === 2) {
        L.streak++; L.tsd++;
        fb = { text: "✓ T-Spin ダブル！ 連続 " + L.streak };
        if (L.streak > LSTB.best) { LSTB.best = L.streak; lstbSave(); }
      } else {
        const had = L.streak, sl = G.lstB && G.lstB.slot; // slot = 固定する前の盤面にあった T の穴
        L.streak = 0; L.waste++;
        // 崩れたあとの無駄は、崩れの結果なので数えない（最初の原因だけを残す）
        if (had && L.brokenAt == null) note = [!sl ? "tn" : sl.lines < 2 ? "tl" : "tk", had];
        const what = spin === "mini" ? G.lastClearLabel + (cleared === 2 ? "（Mini は数えません）" : "")
          : spin === "full" ? G.lastClearLabel + (cleared ? "" : "（段消しなし）")
          : "回転入れなし" + (cleared ? "（" + G.lastClearLabel + "）" : "");
        fb = { text: "✗ T の無駄: " + what + "。" + (had ? "連続 " + had + " で終了。" : ""), bad: true };
        sfx("wrong");
      }
    } else if (piece === "I" && cleared === 4) {
      L.tetris++; fb = { text: "✓ テトリス！" };
    } else if (cleared > 0) fb = { text: G.lastClearLabel };
    L.fb = fb;
    G.lst = L;
    if (note) lstNote(note[0], note[1], piece);
  }
  // ===== 全部の列の案内（v87）=====
  // js/lst_plan.js の先読みに、いま・ホールド・ネクスト 5 個と「いまの 1 巡で、まだ見えていない種類」を渡す（本当の並び順は渡さない）。
  // 計算は最初の 6 ミリ秒だけその場で行い、終わらなければ 6 ミリ秒ずつに分けて続ける（Joy-Con の読み取りと長押し移動を止めないため）。
  // 続きの間は枠を出さない。盤面やミノが変わると lstSyncTarget が計算を捨てるので、古い結果が出ることはない。
  const LST_SLICE = 6;
  let lstPlanJob = null, lstPlanTimer = 0, lstHoldSpawn = false;
  function lstPlanStop() { lstPlanJob = null; if (lstPlanTimer) { clearTimeout(lstPlanTimer); lstPlanTimer = 0; } }
  // ホールド欄の強調（「ホールドへ」の案内のとき）。付け外しはここだけで行う
  function lstHoldCue(on) {
    const p = $("hold-panel"), t = $("hold-title");
    if (p) p.classList.toggle("hold-now", !!on);
    if (t) t.textContent = on ? "ホールドへ入れる" : "ホールド";
  }
  // いまの 1 巡のうち、まだ見えていない種類（配られた数から数える。並びはアルファベット順にして、本当の順番を渡さない）
  function lstRest() {
    const seen = G.pieces + 1 + (G.hold ? 1 : 0) + 5; // 固定した数＋いま＋ホールド＋ネクスト 5 個
    return G.queue.slice(5).concat(G.bag).slice(0, (7 - seen % 7) % 7).sort();
  }
  // 先読みを始める。案内を出せる（または計算中）なら true、使えないなら false（井戸側だけの案内に戻す）
  function lstPlanStart(B, h) {
    if (!LSTP) return false;
    const nx = G.lst.next;
    if (nx && nx.piece === G.active.piece) { B.plan = nx; lstPlanShow(B); return true; }
    try {
      const job = LSTP.open({ side: LSTS.side, grid: G.grid, cur: G.active.piece, next: G.queue.slice(0, 5), hold: G.hold, canHold: G.canHold && !lstHoldSpawn, rest: lstRest() });
      if (!job) return false;
      if (LSTP.run(job, LST_SLICE)) return lstPlanDone(B, job);
      B.wait = true; lstPlanJob = job;
      const more = function () {
        lstPlanTimer = 0;
        if (job !== lstPlanJob || G.lstB !== B || !G.active || G.over) return;
        let ok = false;
        try { if (!LSTP.run(job, LST_SLICE)) { lstPlanTimer = setTimeout(more, 0); return; } ok = lstPlanDone(B, job); } catch (e) { console.error(e); }
        lstPlanJob = null; B.wait = false;
        if (!ok) lstBattleAdvise(B, h);
        lstBattleHint(); render();
      };
      lstPlanTimer = setTimeout(more, 0);
      return true;
    } catch (e) { console.error(e); return false; }
  }
  function lstPlanDone(B, job) {
    if (job.result.act === "none") { B.none = true; return false; }
    B.plan = job.result; lstPlanShow(B);
    return true;
  }
  function lstPlanShow(B) {
    const p = B.plan, used = {};
    p.cells.forEach(function (c) { used[c[0] + "," + c[1]] = 1; });
    if (p.act === "hold") { G.lstAlt = { piece: p.piece, cells: p.cells }; lstHoldCue(true); }
    else G.targetCells = p.cells;
    // T の穴があって段がそろっていないとき: 足りないマス（置き場所の枠と重なるマスは除く）
    if (B.slot && B.slot.lines < 2 && B.slot.missing.length <= 15) {
      B.fills = B.slot.missing.some(function (c) { return used[c[0] + "," + c[1]]; });
      G.lstFill = B.slot.missing.filter(function (c) { return !used[c[0] + "," + c[1]]; });
    }
  }
  // 判定（正常・注意・崩れ）と案内（置く場所の枠）を、いまの盤面といまのミノに合わせる。出現・ホールド・戻す・ガイド切替のたびに 1 回。
  // 判定・つまずきの記録は、案内の ON/OFF・範囲・計算中かどうかに関係なく、ここで済ませる。
  function lstBattleSync() {
    G.targetCells = null; G.lstAlt = null; G.lstFill = null; G.lstBad = null; G.lstB = null;
    if (!LSTR) return;
    const side = LSTS.side, a = G.active;
    const h = LSTR.health(G.grid, side);
    const B = { level: h.level, why: "", sur: LSTR.surplus(G.grid, side), adv: [], slot: null, use: [], baseBy: [], keep: 0, fresh: false, plan: null, wait: false, none: false, fills: false };
    if (h.level === "broken") {
      const lost = h.stuck.filter(function (s) { return s.lift < 0; });
      B.why = h.wellBlocked.length ? "井戸の列にマスが入りました"
        : h.holes.length ? "穴ができました"
        : h.deadArms.length ? "T の穴に T を入れられなくなりました"
        : "井戸の両隣の高さが合わず、T の穴を作れません";
      G.lstBad = h.wellBlocked.concat(h.holes, h.deadArms, lost.map(function (s) { return s.cell; }));
    } else if (h.level === "warn") {
      let lift = 0;
      h.stuck.forEach(function (s) { if (s.lift > lift) lift = s.lift; });
      B.why = h.pockets.length ? "ひさしの下が空き（横から滑り込ませる）" : "段差（底上げ " + lift + " 段が必要）";
    }
    // 崩れた直後（そのミノを置いた直後）だけ「戻す」を案内する。brokenAt = 崩れに気づいたときの固定数（履歴と一緒に戻る）
    const at = (h.level === "broken") ? (G.lst.brokenAt == null ? G.pieces : G.lst.brokenAt) : null;
    if (at !== (G.lst.brokenAt == null ? null : G.lst.brokenAt)) {
      G.lst = Object.assign({}, G.lst, { brokenAt: at });
      if (at != null) lstNote(h.wellBlocked.length ? "well"
        : h.holes.length ? (h.holes.some(function (c) { return LSTD.col(side, c[1]) < 5; }) ? "hu" : "hf") // col は左右の読み替え（2 回で元に戻る）なので、列 → 壁からの番号にも使える
        : h.deadArms.length ? "arm" : "step", G.lst.streak, G.lst.last);
    }
    if (G.over) lstNote("over", G.lst.streak, B.sur);
    B.fresh = (at != null && at === G.pieces);
    const slots = LSTR.tsdSlots(G.grid, side);
    if (slots.length) {
      slots.sort(function (x, y) { return y.lines - x.lines; });
      B.slot = slots[0];
    }
    if (a && LSTS.guide) {
      // T の穴に 2 段そろっている T は「入れる」。入れると崩れるとき（B.tBad）は勧めない。崩れているときは先読みしない
      const tIn = a.piece === "T" && !!B.slot && B.slot.lines === 2;
      B.tBad = tIn && h.level !== "broken" &&
        LSTR.health(LSTR.lockEvent(G.grid, { piece: "T", rot: 2, px: B.slot.entry.px, py: B.slot.py }, true, 0).grid, side).level === "broken";
      const ready = tIn && !B.tBad;
      if (LSTB.range !== "all" || ready || h.level === "broken" || !lstPlanStart(B, h)) lstBattleAdvise(B, h);
    }
    G.lstB = B;
    lstBattleHint();
  }
  // 井戸側の 5 列だけの案内（範囲が「井戸側の 5 列だけ」のとき、または先読みが使えないとき）
  function lstBattleAdvise(B, h) {
    const side = LSTS.side, a = G.active;
    const opt = { max: 1, next: G.queue.slice(0, 5), hold: G.hold, health: h };
    const keep = {};
    // ほかのミノを調べる: どのミノなら井戸側に置けるか（B.use。ホールドの使いどころが分かるように）。
    //   T の穴がまだ無いあいだの「土台」は反対側の列にまたがって置く。その列を先にふさぐと土台を置けなくなるので、
    //   空けておく列として覚える（B.keep＝列の数、B.baseBy＝土台になるミノ）。T の穴があるときは数えない（土台づくりではない）。
    const scan = function () {
      const fcol = {}, o1 = Object.assign({}, opt, { max: 1 });
      for (let kk = 5; kk < 10; kk++) fcol[LSTD.col(side, kk)] = 1;
      E.ORDER.forEach(function (p) {
        if (p === "T" || p === a.piece) return;
        const m = LSTR.advise(G.grid, side, p, o1)[0];
        if (!m || m.kind === "pre" || m.kind === "fill" || m.kind === "fix") return;
        let over = 0;
        if (m.kind === "base" && !B.slot) m.cells.forEach(function (c) { if (fcol[c[1]]) { over++; if (!keep[c[1]]) { keep[c[1]] = 1; B.keep++; } } });
        (over ? B.baseBy : B.use).push(p);
      });
    };
    if (a.piece === "T") {
      // 黄色の枠は「いまのミノの置き場所」。2 段そろうまでは入れないので枠を出さず、足りないマス（水色）だけ出す
      if (B.slot && B.slot.lines === 2 && !B.tBad) G.targetCells = B.slot.cells;
      else {
        if (B.slot) G.lstFill = B.slot.missing;
        if (h.level !== "broken") {
          // T の穴がまだ無い: T を反対側へ置くことになったときのために、土台用に空ける列を調べておく
          if (!B.slot) scan();
          if (G.canHold && !lstHoldSpawn && G.hold !== "T") lstHoldCue(true);   // 文の「ホールドへ。」に合わせる（ホールドした直後に出たミノは、もうホールドできない）
        }
      }
    } else if (h.level !== "broken") {
      B.adv = LSTR.advise(G.grid, side, a.piece, opt);
      if (B.adv[0]) G.targetCells = B.adv[0].cells;
      // いまのミノに井戸側の置き場所が無いときだけ、ほかのミノを調べる
      if (!B.adv.length) scan();
      // T-Spin ダブルに足りないマス（T の穴があるとき）。無いときは、反対側で次の T の段までに空いているマス（土台用に空ける列は除く）
      const need = ((B.slot && B.slot.lines < 2) ? B.slot.missing : (!B.slot ? LSTR.fillNeed(G.grid, side) : []))
        .filter(function (c) { return !keep[c[1]]; });
      if (need.length && need.length <= 15) G.lstFill = need;
    }
  }
  const LSTB_KIND = {
    slot: "T の穴が完成", roof: "屋根", side: "T の土台", up: "底上げ", pre: "屋根の先置き・上級",
    level: "あと 1 手で T の穴", fill: "外側の列を埋める", fix: "屋根の上を埋める", tetris: "テトリス", base: "LST の土台",
    clean: "井戸側・穴を作らない置き方"
  };
  // 文は「結果 ｜ 案内」の 2 つ。スマホ幅では 4 行（全角 80 字ほど）に収める（あふれたら補足を外す）。
  function lstBattleHint() {
    const L = G.lst; if (!L) return;
    const B = G.lstB || { level: "ok", why: "", sur: 0, adv: [], slot: null, use: [], baseBy: [], keep: 0, fresh: false }, a = G.active;
    const rk = keyForAction("reset"), uk = keyForAction("undo");
    const tOk = !!(B.slot && B.slot.lines === 2);
    let body = "", bad = !!(L.fb && L.fb.bad);
    const ex = [];   // 補足 [優先度, 文]。欄からあふれるとき（スマホ幅は 4 行で固定）は、数字の小さいものから外す
    if (!a) {
      if (G.over) { body = "積み上がりました（連続 " + L.streak + "）。" + (rk || "「リセット」") + " で最初から。"; bad = true; }
    } else if (B.level === "broken") {
      // 「戻す」の書き方はテンプレ練習のミスの知らせと同じ（↩ と、割当があればキー名）
      if (B.fresh) { body = "⚠ 崩れ: " + B.why + "（赤い枠）。↩" + (uk ? "(" + uk + ")" : "") + " で 1 手戻せます。"; bad = true; }
      else body = "⚠ 崩れたまま: " + B.why + "（赤い枠）。";
      if (a.piece === "T" && tOk && LSTS.guide) body += "T の穴は使えます（黄色の枠）。";
    } else if (LSTS.guide) {
      const P = B.plan;
      if (B.wait) { /* 先読みの続きを計算中: 結果の文だけ出す（終わると作り直す） */ }
      else if (P && P.act === "hold") {
        body = "【" + a.piece + "】ホールドへ" + (a.piece === "T" ? (tOk ? "（いま入れると崩れます）" : B.slot ? "（段がそろうまで取っておく）" : "（T の穴ができるまで取っておく）") : "") + " → " +
          (P.kind === "tsd" ? "T を入れる番（点線の枠）。" : P.kind === "tetris" ? "I を井戸へ縦に → テトリス（点線の枠）。" : P.piece + " は点線の枠へ。");
        if (P.kind === "waste" && L.streak) ex.push([6, "連続は切れます。"]);
      } else if (P) {
        body = "【" + a.piece + "】" + (P.kind === "waste" ? (tOk ? "T の穴に入れると崩れます。" : B.slot ? "段がまだそろいません。" : "T の穴がまだありません。") + "黄色の枠へ（反対側）。"
          : P.kind === "tetris" ? "井戸へ縦に → テトリス。"
          : "黄色の枠へ（" + (P.kind === "F" ? "反対側" + (B.fills ? "・T に足りない段" : "") : (P.kind === "base" && B.slot) ? "次の形の準備" : (LSTB_KIND[P.kind] || "おすすめ")) + "）。");
        if (P.kind === "waste" && L.streak) ex.push([6, "連続は切れます。"]);
      } else if (a.piece === "T") {
        if (tOk && !B.tBad) {
          // 操作名で書く: ↓＝ソフトドロップ、ドロップ＝ハードドロップ（「落とす」だけだとドロップと読めてしまう）
          body = "【T】縦（出っ張りを" + (B.slot.entry.rot === 3 ? "左" : "右") + "）で ↓ を底まで → " + (B.slot.entry.dir < 0 ? "左" : "右") + "回転 → ドロップ。";
        } else {
          body = B.tBad ? "【T】T の穴に入れると崩れます。" : B.slot ? "【T】段がまだそろいません（水色のマス）。" : "【T】T の穴がまだありません。";
          if (G.canHold && G.hold !== "T") body += "ホールドへ。";
          else { body += "ホールド不可: 反対側へ。" + (B.keep ? "井戸寄り " + B.keep + " 列は空ける。" : ""); ex.push([6, "連続は切れます。"]); }
        }
      } else if (B.adv.length) {
        const m = B.adv[0];
        body = "【" + a.piece + "】" + (m.kind === "tetris" ? "井戸へ縦に → テトリス。" : "黄色の枠へ（" + ((m.kind === "base" && B.slot) ? "次の形の準備" : (LSTB_KIND[m.kind] || "おすすめ")) + "）。");
      } else if (B.none && !B.keep) {
        body = "【" + a.piece + "】おすすめの置き場所が見つかりません。" + (G.history.length ? "↩" + (uk ? "(" + uk + ")" : "") + " で 1 手戻せます。" : "");
      } else {
        // 井戸側に、いまのミノの置き場所の案が無い
        if (B.keep) body = "【" + a.piece + "】反対側へ。井戸寄り " + B.keep + " 列は空ける（" + B.baseBy.join("・") + " の土台用）。";
        else if (B.use.length || B.slot) body = "【" + a.piece + "】反対側の 5 列へ。";
        else { body = "【" + a.piece + "】案なし: 井戸の両隣を 2 列ずつ平らに積むと土台を置けます。"; ex.push([5, "残りは反対側へ。"]); }
        if (B.use.length) ex.push([4, "井戸側は " + B.use.join("・") + " の番。"]);
        if (G.lstFill) ex.push([2, "水色＝T に足りないマス。"]);
      }
      if (B.wait) { /* 計算中 */ }
      else if (B.level === "warn") ex.push([9, " ⚠ " + B.why + "。"]);
      else if (!P && !(a.piece === "T" && tOk) && B.sur >= 2 && !(B.adv[0] && B.adv[0].kind === "up")) ex.push([3, " 余り " + B.sur + " 段（底上げしたい）。"]);
    } else if (B.level === "warn") body = "⚠ " + B.why + "。";
    // 案内 OFF で知らせることが無いとき: 欄を空にせず、表示の戻し方だけ書く
    if (a && !LSTS.guide && !body && !L.fb) { const gk = keyForAction("guide"); body = "置く場所の表示は OFF" + (gk ? "（" + gk + " で表示）" : "") + "。"; }
    const make = function () {
      return [L.fb ? L.fb.text : "", body + ex.map(function (e) { return e[1]; }).join("")].filter(Boolean).join(" ｜ ");
    };
    flashHint(make(), bad);
    // スマホ幅では欄の高さが 4 行で固定。あふれるときは、優先度の低い補足から順に外す（結果と ⚠ は残す）
    while (hintBox.scrollHeight > hintBox.clientHeight + 1) {
      let lo = -1;
      ex.forEach(function (e, i) { if (e[0] < 9 && (lo < 0 || e[0] < ex[lo][0])) lo = i; });
      if (lo < 0) break;
      ex.splice(lo, 1);
      hintBox.textContent = make();
    }
  }
  function lstSetStart(v) {
    if (v !== "form" && v !== "empty") return;
    LSTB.start = v; lstbSave();
    if (G.mode === "lst" && appView === "game" && LSTS.level === 4) startLst(); else lstPanelRefresh();
  }

  function lstSetRange(v) {
    if (v !== "all" && v !== "unit") return;
    LSTB.range = v; lstbSave(); lstPanelRefresh();
    if (lstIsBattle() && appView === "game") { lstSyncTarget(); render(); }
  }

  // 検証用フック（画面からは使わない）
  window.__LST = {
    on: function () { return !!LSTD; },
    cfg: function () { return JSON.parse(JSON.stringify(LSTS)); },
    state: function () {
      const L = G.lst;
      return {
        mode: G.mode, st: L && L.st, b: L && L.b, streak: L && L.streak, qSt: L && L.qSt, qB: L && L.qB, fb: L && L.fb,
        active: G.active ? G.active.piece : null, hold: G.hold, canHold: G.canHold, queue: G.queue.slice(0, 8), over: G.over,
        target: G.targetCells ? G.targetCells.map(function (c) { return c.slice(); }) : null,
        unit: (L && LSTD && !L.battle) ? lstUnit() : null, lines: G.lines, tspins: G.tspins, pieces: G.pieces,
        // 実戦（レベル4）
        battle: !!(L && L.battle), tsd: L && L.tsd, tetris: L && L.tetris, waste: L && L.waste, best4: LSTB.best, start: LSTB.start, range: LSTB.range,
        plan: G.lstB && G.lstB.plan ? Object.assign({}, G.lstB.plan) : null, wait: !!(G.lstB && G.lstB.wait), none: !!(G.lstB && G.lstB.none), next: L && L.next ? L.next.piece : null, rest: (L && L.battle) ? lstRest().join("") : "",
        holdCue: !!($("hold-panel") && $("hold-panel").classList.contains("hold-now")),
        judge: G.lstB ? { level: G.lstB.level, why: G.lstB.why, sur: G.lstB.sur, adv: G.lstB.adv.map(function (m) { return m.kind; }), slot: G.lstB.slot ? G.lstB.slot.lines : null } : null,
        notes: lstNotes.map(function (e) { return e.slice(); }), noted: G.lstNoted,
        alt: G.lstAlt, fill: G.lstFill, bad: G.lstBad, history: G.history.length, hint: hintBox.textContent, ta: taTime ? taTime.textContent : ""
      };
    },
    spec: function () { return lstSpec(); },
    targetFor: function (p) { const t = lstTargetFor(p); return t ? { part: t.part, cells: t.cells } : null; },
    setLevel: lstSetLevel, setSide: lstSetSide, setGuide: lstSetGuide, toggleGuide: lstToggleGuide, skip: lstSkip, resetStats: lstResetStats,
    setStart: lstSetStart, setRange: lstSetRange, hold: holdPiece, undo: undo,
    // 実戦: T を、見つけた T の穴へ実際の操作関数で入れる（縦で落とす → 底で回す → 確定）
    tspinB: function () {
      const a = G.active; if (!a || a.piece !== "T" || !LSTR) return false;
      const sl = LSTR.tsdSlots(G.grid, LSTS.side); if (!sl.length) return false;
      const te = sl[0].entry;
      if (E.collide(G.grid, "T", te.rot, te.px, 0)) return false;
      G.active = { piece: "T", rot: te.rot, px: te.px, py: 0 }; G.lastRotation = false;
      while (tryMove(0, 1)) { /* 底までソフトドロップ */ }
      tryRotate(te.dir);
      hardDrop(); return true;
    },
    // 実戦: いまのミノを rot / px の向きと列で真上から落とす
    dropAt: function (rot, px) {
      const a = G.active; if (!a || E.collide(G.grid, a.piece, rot, px, 0)) return false;
      G.active = { piece: a.piece, rot: rot, px: px, py: 0 }; G.lastRotation = false;
      hardDrop(); return true;
    },
    // 実戦: いまのミノを好きな向き・位置に置いてから、実際の回転関数・ドロップ関数を呼ぶ（蹴りで入る形の確認用）
    setActive: function (rot, px, py) {
      const a = G.active; if (!a || E.collide(G.grid, a.piece, rot, px, py)) return false;
      G.active = { piece: a.piece, rot: rot, px: px, py: py }; G.lastRotation = false; return true;
    },
    rotate: function (dir) { return tryRotate(dir); }, drop: function () { hardDrop(); },
    advise: function () { return (G.active && LSTR) ? LSTR.advise(G.grid, LSTS.side, G.active.piece, { max: 2, next: G.queue.slice(0, 5), hold: G.hold }) : []; },
    // 実戦: 盤面を文字の行（上から。X＝マス）で置き換える。いまのミノ・ネクスト・記録はそのまま
    setGrid: function (rows, piece) {
      if (!lstIsBattle()) return false;
      const g = E.emptyGrid(), off = E.ROWS - rows.length;
      for (let r = 0; r < rows.length; r++) for (let c = 0; c < E.COLS; c++) if (rows[r].charAt(c) === "X") g[off + r][c] = HC_GRAY;
      G.grid = g; G.history = [];
      if (piece) { G.active = E.spawnState(piece); G.canHold = true; G.lastRotation = false; }
      lstStatus(); lstSyncTarget(); render(); return true;
    },
    grid: function () { return G.grid.map(function (row) { return row.map(function (x) { return x ? "X" : "_"; }).join(""); }); },
    reload: function () { LSTS = lstLoad(); lstPanelRefresh(); return JSON.parse(JSON.stringify(LSTS)); },
    // いまのミノを、真上から落とすだけで cells に置く（置けないときは false）
    dropTo: function (cells) {
      const a = G.active; if (!a) return false;
      const d = LSTD.dropsTo(G.grid, a.piece, cells);
      if (!d.length) return false;
      G.active = { piece: a.piece, rot: d[0].rot, px: d[0].px, py: 0 };
      hardDrop(); return true;
    },
    // T を表の入れ方（縦で落とす → 底で回す → そのまま確定）で入れる。実際の操作関数を通す
    tspin: function () {
      const a = G.active; if (!a || a.piece !== "T") return false;
      const te = lstSpec().tEntry;
      if (E.collide(G.grid, "T", te.rot, te.px, 0)) return false;
      G.active = { piece: "T", rot: te.rot, px: te.px, py: 0 }; G.lastRotation = false;
      while (tryMove(0, 1)) { /* 底までソフトドロップ */ }
      tryRotate(te.dir);
      hardDrop(); return true;
    }
  };

  // ===== DAS練習（v85）: 次のミノへの持ち越し =====
  // 出題と判定は js/das_drill.js（window.TT_DASDRILL）。ここは進行・計測・表示だけ。
  //   1 問 = ①を置く → このモードの中だけ、次のミノの出現を約 0.12 秒（7 フレーム）待つ → ②を壁に寄せて置く。
  //   待ちの間に②の方向を入れておくと、溜め（DAS）が出現前から進み、②が出てすぐ壁へ走る。
  // 既存の入力処理（DAS/ARR・キー・パッド）は変えない。計測は held.move / pad.moveDir / pad.moveStart を読むだけ。
  // 保存（追加のみ。既存のキーには触れない）:
  //   tt_dasdrill_v1 = {"v":1,"pattern":"mix|hold|tap|switch|neutral","dir":"both|L|R",
  //                     "stats":{"hold":{"good":n,"ok":n,"none":n,"re":n}, "tap":{…}, "switch":{…}, "neutral":{…}}}
  //   good＝優、ok＝可、none＝先行入力なし、re＝押し直し。位置違い・処理落ちなどの集計外は数えない。
  const DASD = window.TT_DASDRILL || null;
  const DAS_KEY = "tt_dasdrill_v1";
  const DAS_PATS = DASD ? DASD.PATTERNS : ["hold", "tap", "switch", "neutral"];
  const DAS_ARE = 7 * (1000 / 60); // ①を置いてから②が出るまでの待ち（このモードだけ）
  function dasLoad() {
    const out = { pattern: "mix", dir: "both", stats: {} };
    DAS_PATS.forEach(function (p) { out.stats[p] = { good: 0, ok: 0, none: 0, re: 0 }; });
    try {
      const o = JSON.parse(localStorage.getItem(DAS_KEY) || "null");
      if (o && typeof o === "object") {
        const num = function (v) { v = Math.floor(Number(v)); return (isFinite(v) && v > 0) ? v : 0; };
        if (o.pattern === "mix" || DAS_PATS.indexOf(o.pattern) >= 0) out.pattern = o.pattern;
        if (o.dir === "both" || o.dir === "L" || o.dir === "R") out.dir = o.dir;
        if (o.stats && typeof o.stats === "object") DAS_PATS.forEach(function (p) {
          const s = o.stats[p]; if (!s || typeof s !== "object") return;
          out.stats[p] = { good: num(s.good), ok: num(s.ok), none: num(s.none), re: num(s.re) };
        });
      }
    } catch (e) {}
    return out;
  }
  let DASS = dasLoad();
  function dasSave() {
    try { localStorage.setItem(DAS_KEY, JSON.stringify({ v: 1, pattern: DASS.pattern, dir: DASS.dir, stats: DASS.stats })); } catch (e) {}
  }
  // 別の画面（タブ）で更新された記録を取り込む。出題の設定は、進行中の練習を変えないよう今の値のまま。
  window.addEventListener("storage", function (e) {
    if (e.key !== DAS_KEY && e.key !== null) return;
    const o = dasLoad();
    o.pattern = DASS.pattern; o.dir = DASS.dir;
    DASS = o;
    dasPanelRefresh();
  });
  // 計測用の時刻: フレーム処理の中ならそのフレームの時刻、キー入力などフレームの外ならいまの時刻
  function dasT() { return _stepNow != null ? _stepNow : performance.now(); }
  // いま入っている横方向と、その押し始めの時刻（キーボードとパッドの既存の入力状態を読むだけ）
  function dasSrc() {
    const c = [];
    // resumed: この溜めが「反対の方向を離した」ことで始まった（押し直しではない）
    if (held.move) c.push({ dir: held.move.dir, start: held.move.start, resumed: !!held.move.resumed });
    // パッドを「使わない」にしたあとは、最後に読んだ状態が残るので見ない
    if (pad.enabled && pad.moveDir) c.push({ dir: pad.moveDir, start: pad.moveStart, resumed: !!pad.moveResumed });
    return c;
  }
  // dir の向きで入っている入力のうち、押し始めがいちばん早いもの（無ければ null）
  function dasSrcFor(dir) {
    let best = null;
    dasSrc().forEach(function (s) { if (s.dir === dir && (!best || s.start < best.start)) best = s; });
    return best;
  }
  function dasDirWord(d) { return d < 0 ? "左" : "右"; }
  function dasArrow(d) { return d < 0 ? "←" : "→"; }
  // 出題の説明（1 行）
  function dasGuide(tr) {
    const a = dasArrow(tr.dir), w = dasDirWord(tr.dir) + "の壁";
    if (tr.pattern === "hold") return "【長押しのまま】" + a + " を押したまま ① を置く → 離さずに ② も" + w + "へ。";
    if (tr.pattern === "tap") return "【タップから】① は " + a + " を 1 回 → 置いたらすぐ " + a + " を長押し → ② を" + w + "へ。";
    if (tr.pattern === "switch") return "【切り返し】① は" + dasDirWord(-tr.dir) + "の壁 → 置いたらすぐ " + a + " を長押し → ② を" + w + "へ。";
    return "【移動なしから】① は動かさずに置く → 置いたらすぐ " + a + " を長押し → ② を" + w + "へ。";
  }
  // ヒント欄の後半: ふだんは出題の説明。方向を押したまま次の問題になり、しばらく離れないときは「離すと出ます」
  function dasBody() {
    const D = G.das; if (!D || !D.trial) return "";
    if (D.phase === "rest" && D.restNote) return "押している方向を離すと、次の ① が出ます。";
    return dasGuide(D.trial);
  }
  function dasHint() {
    const D = G.das; if (!D) return;
    flashHint([D.fb ? D.fb.text : "", dasBody()].filter(Boolean).join(" ｜ "), !!(D.fb && D.fb.bad));
  }
  // ひとこと（ホールド・戻すを押したときなど）。直前の結果は消さずに、説明の前へ出す
  function dasSay(text) {
    const D = G.das; if (!D) return;
    flashHint([text, dasBody()].filter(Boolean).join(" ｜ "), false);
  }
  function dasStatus() {
    const D = G.das;
    if (D) {
      const s = D.sess, n = s.good + s.ok + s.none + s.re;
      setTa("◎優 " + s.good + " ｜ ○可 " + s.ok + " ｜ △ " + (s.none + s.re) + (n ? "（" + n + " 問）" : ""));
    }
    dasPanelRefresh();
  }
  function dasPanelRefresh() {
    const pt = $("das-pattern"), dr = $("das-dir"), st = $("das-stats"), cf = $("das-cfg");
    if (pt) pt.value = DASS.pattern;
    if (dr) dr.value = DASS.dir;
    if (cf) {
      const fr = function (ms) { return Math.round(ms / (1000 / 60)); };
      cf.textContent = "いまの設定: 溜め（DAS）" + settings.das + "ms＝約 " + fr(settings.das) + "F ／ このモードの出現待ち 7F（約 0.12 秒）";
    }
    if (st) {
      let any = false;
      // パネルの幅で折り返さないよう、種類は短い名前で書く
      const SHORT = { hold: "長押し", tap: "タップ", "switch": "切り返し", neutral: "移動なし" };
      const rows = DAS_PATS.map(function (p) {
        const s = DASS.stats[p], n = s.good + s.ok + s.none + s.re;
        if (n) any = true;
        return (SHORT[p] || p) + ": " + (n ? "優 " + s.good + "・可 " + s.ok + "・△ " + (s.none + s.re) : "—");
      });
      st.textContent = any ? "これまでの記録\n" + rows.join("\n") : "まだ記録がありません。";
    }
  }
  function startDasDrill() {
    if (G.chain) G.chain.on = false;
    G.mode = "dasdrill"; G.template = null; resetCommon();
    modeLabel.textContent = "DAS練習（次のミノへ持ち越し）";
    if (!DASD) { flashHint("DAS練習のデータを読み込めませんでした。ページを再読み込みしてください。", true); render(); return; }
    G.das = { trial: null, phase: 0, t1: null, t2: null, t0: null, m: null, fb: null, last: null, sess: { good: 0, ok: 0, none: 0, re: 0 } };
    dasStatus();
    dasNewTrial(false);
  }
  // 問題を出す。same=true なら同じ問題をもう一度（位置違い・集計外のとき、リセットのとき）
  function dasNewTrial(same, forced) {
    const D = G.das; if (!D || !DASD) return;
    if (forced) D.trial = forced;
    else if (!same || !D.trial) {
      D.trial = DASD.makeTrial(Math.random, DASS.pattern === "mix" ? undefined : DASS.pattern,
        DASS.dir === "L" ? -1 : (DASS.dir === "R" ? 1 : undefined));
    }
    const tr = D.trial;
    G.grid = E.emptyGrid(); G.hold = null; G.canHold = true; G.over = false; G.history = [];
    G.lastRotation = false; G.targetCells = null;
    // ①の置き場所と、①を置いたあとの盤面での②の置き場所
    D.t1 = DASD.targetCells(G.grid, tr.p1.piece, tr.p1.px);
    const g2 = E.cloneGrid(G.grid);
    for (let i = 0; i < D.t1.length; i++) if (D.t1[i][0] >= 0) g2[D.t1[i][0]][D.t1[i][1]] = E.PIECES[tr.p1.piece].color;
    D.t2 = DASD.targetCells(g2, tr.p2.piece, tr.p2.px);
    D.t0 = null; D.m = null;
    // 方向を押したまま次の問題になったときは、その方向を離すまで ① を出さない。
    // （押しっぱなしが新しい①に効いて勝手に動くのも、①が出ているのに方向が効かないのも避ける）
    const c = dasHeldNow();
    if (c.L || c.R || c.pad) {
      D.carry = c; D.phase = "rest"; D.restAt = dasT(); D.restNote = false;
      G.active = null;
      G.queue = [tr.p1.piece, tr.p2.piece]; // ネクスト欄に ①②を見せる
      dasHint(); render();
      return;
    }
    dasBegin();
  }
  // キーボードの左右キーが実際に押されているか（最後に keydown／キーリピートを受けた時刻。離したら 0）。
  // 「方向を離すまで次の①を出さない」ためだけの記録で、入力処理（held・DAS/ARR）には使わない。clearHeld では消えない。
  const dasPhys = { L: 0, R: 0 };
  // keyup を取りこぼしたとき（別のウィンドウで離した等）に待ち続けないための保険: 最後の keydown から 8 秒たったら離したものとみなす。
  // キーリピートは「最後に押したキー」にしか来ない（ドロップを押すと方向キーのリピートは止まる）ので、短い時間では判断できない。
  const DAS_PHYS_STALE = 8000;
  function dasPhysNote(e, down) {
    const a = actionForKey(e.key);
    if (a === "left") dasPhys.L = down ? performance.now() : 0;
    else if (a === "right") dasPhys.R = down ? performance.now() : 0;
    else return false;
    return true;
  }
  window.addEventListener("keydown", function (e) { dasPhysNote(e, true); });
  window.addEventListener("keyup", function (e) { if (dasPhysNote(e, false)) dasRestCheck(); });
  window.addEventListener("blur", function () { dasPhys.L = 0; dasPhys.R = 0; });
  document.addEventListener("visibilitychange", function () { if (document.hidden) { dasPhys.L = 0; dasPhys.R = 0; } });
  // いま実際に入っている左右（キーボードの左・右、パッドの向き）
  function dasHeldNow() {
    const t = performance.now();
    return {
      L: dasPhys.L > 0 && t - dasPhys.L < DAS_PHYS_STALE,
      R: dasPhys.R > 0 && t - dasPhys.R < DAS_PHYS_STALE,
      pad: pad.enabled ? (pad.rawDir || 0) : 0 // パッドを「使わない」にしたあとは、最後に読んだ向きが残るので見ない
    };
  }
  // 出題待ち（rest）: 問題が替わったとき入っていた方向が、すべて離された（パッドは向きが変わった）ら ① を出す
  function dasRestCheck() {
    const D = G.das;
    if (!D || D.phase !== "rest" || !D.carry || G.mode !== "dasdrill" || appView !== "game") return;
    const c = D.carry, h = dasHeldNow();
    if (c.L && !h.L) c.L = false;
    if (c.R && !h.R) c.R = false;
    if (c.pad && h.pad !== c.pad) c.pad = 0;
    if (!c.L && !c.R && !c.pad) dasBegin();
  }
  // ① を出して 1 問を始める
  function dasBegin() {
    const D = G.das; if (!D || !D.trial) return;
    D.phase = 1; D.carry = null; D.restNote = false;
    G.active = E.spawnState(D.trial.p1.piece);
    G.queue = [D.trial.p2.piece]; // ネクスト欄に②を見せる
    // 方向が入っていなければ、入力状態をまっさらにして始める。
    // 出題待ちの間に新しく入れた方向があれば、それはそのまま効かせる（溜めは押した時刻から数える）。
    const h = dasHeldNow();
    if (!h.L && !h.R && !h.pad) clearHeld(true);
    dasHint();
    render();
  }
  function dasRetry() {
    const D = G.das; if (!D || G.mode !== "dasdrill" || appView !== "game") return;
    D.fb = { text: "同じ問題をやり直します。" };
    dasNewTrial(true);
  }
  // 「次へ」（N／Joy-Con ZR）: 別の問題にする（集計しない）
  function dasSkip() {
    const D = G.das; if (!D || G.mode !== "dasdrill" || appView !== "game") return;
    D.fb = { text: "別の問題にしました。" };
    dasNewTrial(false);
  }
  // ②が最初に「壁の向きへ」動いた時刻（tryMove から呼ぶ。記録のみ）。
  // 反対向きの移動（前の方向を離し遅れたとき）は「動き出し」に数えない。
  function dasNoteMove(dx) {
    const D = G.das;
    if (D && D.phase === 2 && D.m && D.m.firstMove == null && D.trial && (dx > 0) === (D.trial.dir > 0)) D.m.firstMove = dasT();
  }
  // 毎フレーム（inputStep の先頭）: 出現待ちが済んだら②を出す。あわせて、方向の入れ直しとフレーム間隔を見る
  function dasStep(now) {
    const D = G.das; if (!D) return;
    // ふだんのフレーム間隔を覚える（画面の更新が 30Hz などでも、毎回「処理落ち」と判定しないための基準）。
    // 短い間隔にはすぐ合わせ、長い間隔にはゆっくり寄せる（たまの処理落ちでは基準が動かない）。
    if (D.fLast != null) {
      const g = now - D.fLast;
      if (g > 0 && g < 250) D.ftyp = (D.ftyp == null || g < D.ftyp) ? g : (D.ftyp * 0.95 + g * 0.05);
    }
    D.fLast = now;
    // 出題待ち: 入れっぱなしの方向が離れたら ① を出す。しばらく離れないときだけ、ひとこと案内する
    if (D.phase === "rest") {
      dasRestCheck();
      if (D.phase === "rest" && !D.restNote && now - D.restAt >= 400) { D.restNote = true; dasHint(); }
      return;
    }
    if (!D.m || (D.phase !== "wait" && D.phase !== 2)) return;
    const m = D.m, tr = D.trial;
    if (!m.done) {
      m.maxGap = Math.max(m.maxGap, now - m.lastStep); m.lastStep = now;
      const cur = dasSrcFor(tr.dir);
      // ①を置いたあと、最初に②の方向を入れた時刻（表示用）
      if (cur && m.pressAt == null && cur.start >= m.tLock) m.pressAt = cur.start;
      // ②が出たあとに、②の方向の溜めがやり直しになった回数。
      // そのうち resume は、押し直しではなく「反対の方向を離した」ことによるもの
      // （キーボード: 反対側のキーを離した。パッド: 左右同時押しの片方を離した）。
      if (D.phase === 2 && cur && cur.start !== m.seenStart) {
        if (cur.start > m.tSpawn) { m.repress++; if (cur.resumed) m.resume++; }
        m.seenStart = cur.start;
      }
      // ②が壁に着いたら計測おわり（そのあとの考える時間は、処理落ちの検出に含めない）
      if (D.phase === 2 && G.active && G.active.px === tr.p2.px) m.done = true;
    }
    if (D.phase === "wait" && now >= m.spawnAt - 2) dasSpawn2(now);
  }
  function dasSpawn2(now) {
    const D = G.das, m = D.m, tr = D.trial;
    G.active = E.spawnState(tr.p2.piece);
    G.canHold = true; G.lastRotation = false;
    D.phase = 2;
    m.tSpawn = now;
    // ②が出た時点で入っている方向（②の壁の向きを優先）と、その押し始め
    const want = dasSrcFor(tr.dir), any = dasSrc();
    const src = want || (any.length ? any[0] : null);
    m.srcDir = src ? src.dir : 0; m.srcStart = src ? src.start : null;
    m.seenStart = want ? want.start : null;
    // この溜めが「①を置いたあと、反対の方向を離した時点」から始まっていたか（結果の文で「離した」時刻として書く）
    m.preResume = !!(want && want.resumed && want.start > m.tLock);
    // パッドで左右を両方入れたまま②が出た（入力なしの扱い）→ 文は「反対の方向が入っていました」にする
    if (!src && pad.enabled && pad.rawBoth) m.srcDir = -tr.dir;
    // ②が出た時点で、反対の方向も実際に入っていたか（出たあとの「溜めやり直し」の文を、離し遅れ／あとから入れた で分ける）
    m.oppAtSpawn = !!(tr.dir > 0 ? held.left : held.right) || !!(pad.enabled && pad.rawBoth);
    render();
  }
  function handleDasLock() {
    const D = G.das, a = G.active;
    if (!D || !DASD || !a || !D.trial) return;
    const now = dasT();
    const key = E.cellKey(E.absCells(a.piece, a.rot, a.px, a.py));
    if (D.phase === 1) {
      const ok1 = (key === E.cellKey(D.t1));
      if (!ok1) {
        // パッドで「方向」と「ドロップ」が同じフレームに入ると、方向が先に処理されて①が 1 マスずれる。
        // 実機では起きないずれなので、位置違いではなく集計外としてやり直す。
        const simul = (_stepNow != null && pad.moveDir !== 0 && pad.moveStart === _stepNow);
        dasFinish({ ok1: simul, ok2: false, simul: simul });
        return;
      }
      E.lock(G.grid, a.piece, a.rot, a.px, a.py);
      G.pieces++; G.active = null; G.queue = [];
      D.phase = "wait";
      D.m = { tLock: now, spawnAt: now + DAS_ARE, lastStep: now, maxGap: 0, pressAt: null, tSpawn: null,
        srcDir: 0, srcStart: null, seenStart: null, firstMove: null, repress: 0, resume: 0, preResume: false, oppAtSpawn: false, done: false, tEnd: null };
      render();
      return;
    }
    if (D.phase === 2) {
      const ok2 = (key === E.cellKey(D.t2));
      if (ok2) G.pieces++;
      D.m.tEnd = now; D.m.done = true;
      dasFinish({ ok1: true, ok2: ok2, simul: false });
    }
  }
  // 1 問の結果を出して、次の問題へ（集計外のときは同じ問題をもう一度）
  function dasFinish(res) {
    const D = G.das, m = D.m || {}, tr = D.trial;
    const t = {
      ok1: !!res.ok1, ok2: !!res.ok2, simul: !!res.simul,
      tLock: m.tLock || 0, tSpawn: m.tSpawn || 0, wallDir: tr.dir,
      srcDir: m.srcDir || 0, srcStart: (m.srcStart == null ? null : m.srcStart),
      pressAt: (m.pressAt == null ? null : m.pressAt), firstMove: (m.firstMove == null ? null : m.firstMove),
      repress: m.repress || 0, resume: m.resume || 0, preResume: !!m.preResume, oppAtSpawn: !!m.oppAtSpawn, maxGap: m.maxGap || 0,
      das: settings.das, arr: settings.arr,
      areMs: (m.tSpawn != null && m.tLock != null) ? (m.tSpawn - m.tLock) : DAS_ARE,
      frameMs: D.ftyp || 0
    };
    const r = DASD.judge(t);
    let text = DASD.describe(r, t);
    let total = null;
    if (r.counted) {
      const k = (r.grade === "good") ? "good" : (r.grade === "ok") ? "ok" : (r.grade === "repress") ? "re" : "none";
      DASS.stats[tr.pattern][k]++; D.sess[k]++;
      dasSave();
      if (D.t0 != null && m.tEnd != null && m.tEnd >= D.t0) { total = m.tEnd - D.t0; text += "（2 個で " + (total / 1000).toFixed(2) + " 秒）"; }
      sfx(r.grade === "good" ? "perfect" : (r.grade === "ok" ? "clear" : "wrong"));
    } else if (r.grade === "pos1" || r.grade === "pos2") sfx("wrong");
    D.fb = { text: text, bad: (r.grade === "pos1" || r.grade === "pos2") };
    D.last = { grade: r.grade, counted: r.counted, lead: r.lead, off: r.off, stiff: r.stiff, need: r.need, total: total, pattern: tr.pattern, dir: tr.dir, t: t };
    dasStatus();
    dasNewTrial(!r.counted);
  }
  function dasSetPattern(v) {
    if (v !== "mix" && DAS_PATS.indexOf(v) < 0) return;
    DASS.pattern = v; dasSave(); dasPanelRefresh();
    if (G.mode === "dasdrill" && G.das && appView === "game") { G.das.fb = null; dasNewTrial(false); }
  }
  function dasSetDir(v) {
    if (v !== "both" && v !== "L" && v !== "R") return;
    DASS.dir = v; dasSave(); dasPanelRefresh();
    if (G.mode === "dasdrill" && G.das && appView === "game") { G.das.fb = null; dasNewTrial(false); }
  }
  function dasResetStats() {
    const any = DAS_PATS.some(function (p) { const s = DASS.stats[p]; return s.good || s.ok || s.none || s.re; });
    if (!any) return;
    if (!window.confirm("DAS練習の記録を消します。よろしいですか？")) return;
    DAS_PATS.forEach(function (p) { DASS.stats[p] = { good: 0, ok: 0, none: 0, re: 0 }; });
    if (G.das) G.das.sess = { good: 0, ok: 0, none: 0, re: 0 };
    dasSave(); dasStatus();
  }
  // 検証用フック（画面からは使わない）
  window.__DAS = {
    on: function () { return !!DASD; },
    cfg: function () { return JSON.parse(JSON.stringify(DASS)); },
    are: DAS_ARE,
    state: function () {
      const D = G.das;
      return {
        mode: G.mode, phase: D && D.phase, trial: D && D.trial ? JSON.parse(JSON.stringify(D.trial)) : null,
        t1: D && D.t1, t2: D && D.t2, m: D && D.m ? JSON.parse(JSON.stringify(D.m)) : null, t0: D && D.t0,
        fb: D && D.fb, last: D && D.last ? JSON.parse(JSON.stringify(D.last)) : null, sess: D && D.sess ? JSON.parse(JSON.stringify(D.sess)) : null,
        active: G.active ? { piece: G.active.piece, px: G.active.px, py: G.active.py, rot: G.active.rot } : null,
        queue: G.queue.slice(0, 5), held: held.move ? { dir: held.move.dir, start: held.move.start, fired: held.move.fired } : null,
        pad: { dir: pad.moveDir, start: pad.moveStart, block: pad.blockDir, raw: pad.rawDir, both: pad.rawBoth, resumed: pad.moveResumed },
        carry: D && D.carry ? JSON.parse(JSON.stringify(D.carry)) : null, restNote: !!(D && D.restNote), heldNow: dasHeldNow()
      };
    },
    step: function (now) { inputStep(now); return G.active ? G.active.px : null; }, // 入力処理を 1 フレームぶん進める（時刻指定）
    force: function (pattern, dir, p1, p2) { // 決まった問題を出す（検証用）
      if (!G.das || !DASD) return null;
      const tr = DASD.makeTrial(Math.random, pattern, dir);
      if (p1) { tr.p1.piece = p1; const c = DASD.cols(p1); tr.p1.px = pattern === "hold" ? DASD.wallPx(p1, dir) : pattern === "tap" ? c.spawn + dir : pattern === "switch" ? DASD.wallPx(p1, -dir) : c.spawn; }
      if (p2) { tr.p2.piece = p2; tr.p2.px = DASD.wallPx(p2, dir); }
      G.das.fb = null; dasNewTrial(false, tr);
      return JSON.parse(JSON.stringify(tr));
    },
    setPattern: dasSetPattern, setDir: dasSetDir, skip: dasSkip, retry: dasRetry, resetStats: dasResetStats,
    reload: function () { DASS = dasLoad(); dasPanelRefresh(); return JSON.parse(JSON.stringify(DASS)); }
  };

  function doReset() {
    if (G.mode === "lst") { startLst(); return; }
    if (G.mode === "dasdrill") { if (G.das && G.das.trial) dasRetry(); else startDasDrill(); return; } // DAS練習: 同じ問題をやり直す
    if (G.mode === "free") startFree();
    else if (G.mode === "template") resetTemplate();
    else if (G.mode === "sprint") startSprint();
    else if (G.mode === "ultra") startUltra();
    else if (G.mode === "honeycup") startHoneycup();
    else if (G.mode === "finesse") { if (G.finesseTimed) startFinesse20(); else startFinesse(); }
    else startFree();
  }

  // ===== メニュー画面 ⇄ ゲーム画面の切替 =====
  let appView = "menu"; // "menu" | "game"（ゲームパッド/キーボードの入力先を切替）
  function showGame(mode) {
    appView = "game";
    const m = $("view-menu"), g = $("view-game");
    if (m) m.style.display = "none";
    if (g) g.style.display = "";
    // テンプレ練習のときだけ右側のテンプレ一覧パネルを表示
    const tp = $("tp-panel");
    if (tp) tp.style.display = (mode === "template") ? "" : "none";
    // 最適化（通常）のときだけ設定パネルを表示（20秒チャレンジは設定の対象外なので出さない）
    const fp = $("fin-panel");
    if (fp) fp.style.display = (mode === "finesse") ? "" : "none";
    // 最適化の間だけヒント欄の高さを固定する目印（スマホで、文の行数が変わるたびに直下のタッチボタンがずれるのを防ぐ。css 側）
    if (g) g.classList.toggle("fin-mode", mode === "finesse" || mode === "finesse20");
    // テンプレ練習も同じ（ミスの知らせ・完成の文で行数が変わる）
    if (g) g.classList.toggle("tp-mode", mode === "template");
    // LST積み∞のときだけ設定パネルを表示。ヒント欄の高さも同じく固定する
    const lp = $("lst-panel");
    if (lp) lp.style.display = (mode === "lst") ? "" : "none";
    if (g) g.classList.toggle("lst-mode", mode === "lst");
    if (g && mode !== "lst") g.classList.remove("lst-battle"); // 実戦（レベル4）の目印は lstPanelRefresh が付け外しする
    // DAS練習のときだけ設定パネルを表示。ヒント欄の高さも同じく固定する
    const dp = $("das-panel");
    if (dp) dp.style.display = (mode === "dasdrill") ? "" : "none";
    if (g) g.classList.toggle("das-mode", mode === "dasdrill");
    padPrevReset(); menuNav.dir = ""; // 画面切替でパッドのエッジ状態をリセット（押しっぱなし誤爆防止）
  }
  function showMenu() {
    appView = "menu";
    // 進行中のタイマー類を止めて待機状態へ
    if (G.chain) G.chain.on = false;
    G.over = true; G.active = null;
    clearHeld(); // 押しっぱなしの移動/ソフトドロップをメニューへ持ち越さない
    const m = $("view-menu"), g = $("view-game");
    // ゲーム画面の入力欄（テト譜欄など）にフォーカスを残したままメニューへ戻らない
    if (g) { const ae = document.activeElement; if (ae && ae !== document.body && g.contains(ae)) { try { ae.blur(); } catch (e) {} } }
    if (g) g.style.display = "none";
    if (m) m.style.display = "";
    padPrevReset(); menuNav.dir = "";
    setMenuFocus(menuIdx); // フォーカスを再表示
  }

  // ===== メニューのフォーカス移動・決定（ゲームパッド/キーボード共通） =====
  const MENU_NAV_DAS = 360, MENU_NAV_ARR = 150; // 押しっぱなし時のリピート（DAS/ARR風）
  const menuNav = { dir: "", start: 0, last: 0, fired: false };
  let menuIdx = 0;
  function menuFocusables() {
    const list = Array.prototype.slice.call(document.querySelectorAll("#view-menu .menu-btn"));
    const sm = document.querySelector("#view-menu .menu-settings > summary");
    if (sm) list.push(sm); // 末尾に「設定・操作」(開閉)も加える
    return list;
  }
  function menuColumns(items) {
    if (!items || items.length < 2) return 1;
    const top0 = items[0].offsetTop; let c = 0;
    for (let i = 0; i < items.length; i++) { if (items[i].offsetTop === top0) c++; else break; }
    return Math.max(1, c);
  }
  function setMenuFocus(idx) {
    const items = menuFocusables(); if (!items.length) return;
    menuIdx = Math.max(0, Math.min(items.length - 1, idx));
    for (let i = 0; i < items.length; i++) items[i].classList.toggle("menu-focus", i === menuIdx);
    const el = items[menuIdx];
    if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "nearest" }); } catch (e) {} }
  }
  function menuMove(step) {
    const items = menuFocusables(); if (!items.length) return;
    let to = menuIdx + step;
    // 上下移動で、ボタンが半端な最後の行（モードが奇数個のとき 1 個だけの行）を飛び越えないようにする。
    // 最後の行が埋まっているとき（偶数個）と 1 列表示（step=±1）は、これまでどおり。
    const hasSm = items[items.length - 1].tagName === "SUMMARY"; // 末尾は「設定・操作」
    const lastBtn = hasSm ? items.length - 2 : items.length - 1; // 最後のモードボタン
    if (Math.abs(step) > 1 && lastBtn > 0) {
      const lastTop = items[lastBtn].offsetTop;
      if (step > 0 && menuIdx < lastBtn && to > lastBtn && items[menuIdx].offsetTop < lastTop) to = lastBtn;
      else if (step < 0 && hasSm && menuIdx === items.length - 1 && to >= 0 && items[to].offsetTop < lastTop) to = lastBtn;
    }
    setMenuFocus(to); sfx("move");
  }
  function menuActivate() {
    const items = menuFocusables(); const el = items[menuIdx]; if (!el) return;
    el.click(); // モードボタン=モード開始 / summary=設定の開閉
  }
  // 決定後にゲームへ移った直後、押しっぱなしのパッドボタンが即発火しないよう、現在状態を「既読」にする
  function syncPadPrev(gp) {
    ["hard", "cw", "ccw", "rot180", "hold", "undo", "reset", "next", "guide"].forEach(function (k) { pad.prev[k] = padOn(gp, PAD_MAP[k]); });
  }
  // メニュー画面のゲームパッド操作：十字/スティックで移動・A(右回転ボタン)で決定
  function pollMenu(gp, now) {
    // 方向（hard=↑ soft=↓ left/right は PAD_MAP を流用）
    const up = padOn(gp, PAD_MAP.hard), down = padOn(gp, PAD_MAP.soft);
    const left = padOn(gp, PAD_MAP.left), right = padOn(gp, PAD_MAP.right);
    let dir = "";
    if (up && !down) dir = "up"; else if (down && !up) dir = "down";
    else if (left && !right) dir = "left"; else if (right && !left) dir = "right";
    if (dir) {
      const items = menuFocusables(); const cols = menuColumns(items);
      const step = { up: -cols, down: cols, left: -1, right: 1 }[dir];
      if (dir !== menuNav.dir) { menuNav.dir = dir; menuNav.start = now; menuNav.last = now; menuNav.fired = false; menuMove(step); }
      else if (!menuNav.fired && now - menuNav.start >= MENU_NAV_DAS) { menuNav.fired = true; menuMove(step); menuNav.last = now; }
      else if (menuNav.fired && now - menuNav.last >= MENU_NAV_ARR) { menuMove(step); menuNav.last = now; }
    } else { menuNav.dir = ""; }
    // 決定 = A（PAD_MAP.cw=右回転ボタン）。押した瞬間に1回だけ。
    const confirm = padOn(gp, PAD_MAP.cw);
    if (confirm && !pad.prev.menu_confirm) {
      sfx("rotate"); menuActivate(); syncPadPrev(gp); // 決定後はゲーム入力へ移行（押しっぱなし誤爆を抑止）
    }
    pad.prev.menu_confirm = confirm;
  }
  // メニュー画面のキーボード操作。処理したら true。設定の入力欄(チェック/選択)操作中は介入しない。
  function handleMenuKey(e) {
    const ae = document.activeElement;
    if (ae && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) return false;
    const items = menuFocusables(); const cols = menuColumns(items);
    let step = 0;
    if (e.key === "ArrowUp") step = -cols; else if (e.key === "ArrowDown") step = cols;
    else if (e.key === "ArrowLeft") step = -1; else if (e.key === "ArrowRight") step = 1;
    if (step) { e.preventDefault(); menuMove(step); return true; }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); menuActivate(); return true; }
    return false;
  }

  // ===== 画面UI構築 =====
  function buildUI() {
    // メニュー画面のモードボタン（data-mode で該当モードを開始しゲーム画面へ）
    const MODE_START = { free: startFree, sprint: startSprint, ultra: startUltra, template: startHoneycup, finesse: startFinesse, finesse20: startFinesse20, lst: startLst, dasdrill: startDasDrill };
    // LST積み∞の設定パネル
    if ($("lst-level")) $("lst-level").addEventListener("change", function (e) { lstSetLevel(e.target.value); e.target.blur(); });
    if ($("lst-side")) $("lst-side").addEventListener("change", function (e) { lstSetSide(e.target.value); e.target.blur(); });
    if ($("lst-start")) $("lst-start").addEventListener("change", function (e) { lstSetStart(e.target.value); e.target.blur(); });
    if ($("lst-range")) $("lst-range").addEventListener("change", function (e) { lstSetRange(e.target.value); e.target.blur(); });
    if ($("lst-guide")) $("lst-guide").addEventListener("change", function (e) { lstSetGuide(e.target.checked); e.target.blur(); });
    if ($("btn-lst-reset")) $("btn-lst-reset").addEventListener("click", function () { lstResetStats(); this.blur(); });
    lstPanelRefresh();
    // DAS練習の設定パネル
    if ($("das-pattern")) $("das-pattern").addEventListener("change", function (e) { dasSetPattern(e.target.value); e.target.blur(); });
    if ($("das-dir")) $("das-dir").addEventListener("change", function (e) { dasSetDir(e.target.value); e.target.blur(); });
    if ($("btn-das-reset")) $("btn-das-reset").addEventListener("click", function () { dasResetStats(); this.blur(); });
    dasPanelRefresh();
    Array.prototype.forEach.call(document.querySelectorAll(".menu-btn"), function (b) {
      b.addEventListener("click", function () {
        const fn = MODE_START[b.getAttribute("data-mode")];
        if (fn) { showGame(b.getAttribute("data-mode")); fn(); }
      });
    });
    if ($("btn-menu")) $("btn-menu").addEventListener("click", showMenu);
    if ($("btn-honeycup-2")) $("btn-honeycup-2").addEventListener("click", startHoneycup);
    if ($("btn-hc-prev")) $("btn-hc-prev").addEventListener("click", function () { honeycupNext(-1); });
    if ($("btn-hc-next")) $("btn-hc-next").addEventListener("click", function () { honeycupNext(1); });
    if ($("btn-hc-rand")) $("btn-hc-rand").addEventListener("click", honeycupRandomForm);
    if ($("tp-jump")) $("tp-jump").addEventListener("change", function (e) { honeycupJumpForm(Number(e.target.value)); });
    // セレクタを開いている間に保留した ⚠ の付け直しを、閉じたときに行う
    if ($("tp-jump")) $("tp-jump").addEventListener("blur", function () { if (_tpJumpStale) tpJumpRefresh(); });
    // ミノの出し方／完成後の進み方／記録の消去
    if ($("tp-supply")) $("tp-supply").addEventListener("change", function (e) { tpSetSupply(e.target.value); });
    if ($("tp-next")) $("tp-next").addEventListener("change", function (e) { tpSetNext(e.target.value); });
    if ($("btn-tp-reset")) $("btn-tp-reset").addEventListener("click", function () { tpResetProgress(); try { this.blur(); } catch (e) {} });
    tpPanelRefresh();
    tpLoadUserIntoTemplates(); // 保存済みの取込フォームを「ユーザー取込」テンプレに復元
    tpLoadCustomIntoList();    // 自作テンプレ(localStorage)を一覧へ反映
    buildTemplateList(); // テンプレ一覧を描画
    // テンプレ編集ツールバー
    if ($("btn-tpl-new")) $("btn-tpl-new").addEventListener("click", edOpenNew);
    if ($("btn-tpl-edit")) $("btn-tpl-edit").addEventListener("click", edOpenEditCurrent);
    if ($("btn-tpl-del")) $("btn-tpl-del").addEventListener("click", tplDeleteCurrentForm);
    if ($("btn-tpl-hide")) $("btn-tpl-hide").addEventListener("click", tplHideOrDeleteTemplate);
    if ($("btn-tpl-manage")) $("btn-tpl-manage").addEventListener("click", tplManageHidden);
    if ($("btn-tpl-save")) $("btn-tpl-save").addEventListener("click", edSave);
    if ($("btn-tpl-cancel")) $("btn-tpl-cancel").addEventListener("click", edCancel);
    if ($("btn-tpl-clear")) $("btn-tpl-clear").addEventListener("click", edClear);
    if ($("btn-ed-undo")) $("btn-ed-undo").addEventListener("click", edUndo);
    if ($("btn-ed-redo")) $("btn-ed-redo").addEventListener("click", edRedo);
    if ($("btn-ed-mirror")) $("btn-ed-mirror").addEventListener("click", edMirror);
    if ($("btn-ed-fillfloor")) $("btn-ed-fillfloor").addEventListener("click", edFillFloor);
    if ($("btn-ed-rot")) $("btn-ed-rot").addEventListener("click", edRotate);
    if ($("tpl-modal")) $("tpl-modal").addEventListener("pointerdown", function (e) { if (e.target === $("tpl-modal")) edCancel(); }); // 暗幕クリックで閉じる
    if ($("btn-reset")) $("btn-reset").addEventListener("click", doReset);
    if ($("btn-undo")) $("btn-undo").addEventListener("click", undo);

    // 暗記モード操作
    if ($("btn-hint-up")) $("btn-hint-up").addEventListener("click", function () { nudgeHint(1); });
    if ($("btn-hint-down")) $("btn-hint-down").addEventListener("click", function () { nudgeHint(-1); });
    if ($("btn-hint-demo")) $("btn-hint-demo").addEventListener("click", function () { setHintLevel(0); });
    if ($("btn-hint-test")) $("btn-hint-test").addEventListener("click", function () { setHintLevel(HINT_MAX); });
    if ($("btn-drill")) $("btn-drill").addEventListener("click", startDrill);
    if ($("btn-chain")) $("btn-chain").addEventListener("click", honeycupChainStart);
    if ($("btn-hc-report")) $("btn-hc-report").addEventListener("click", showValidationReport);
    updateMasteryUI();

    // テンプレ一覧（手順型 built-in + カタログ + カスタム）
    buildMenu();

    // 設定トグル
    bindToggle("set-ghost", "ghost");
    bindToggle("set-hint", "showHint");
    bindToggle("set-gravity", "gravity");
    bindToggle("set-repeat", "autoRepeat");
    bindToggle("set-sound", "sound");
    if ($("set-hc-guide")) bindToggle("set-hc-guide", "hcGuide");
    buildFinPanel(); // 最適化の設定パネル（答えの表示・出題・ミノ・成績）
    bindSpeed();
    // AIヒントは LST積み / PC連パフェ 専用（トグル廃止＝常時有効。フリー等では出ない）
    // 効果音: 最初のユーザー操作で AudioContext を起動（自動再生ポリシー対策）
    sndInit();
    const resumeAudio = function () { sndInit(); if (SND.ctx && SND.ctx.state === "suspended") { try { SND.ctx.resume(); } catch (e) {} } };
    window.addEventListener("pointerdown", resumeAudio, { once: true });
    window.addEventListener("keydown", resumeAudio, { once: true });

    // ゲームパッド(Joy-Con)
    const padToggle = $("set-gamepad");
    if (padToggle) {
      padToggle.checked = pad.enabled;
      padToggle.addEventListener("change", function () { pad.enabled = padToggle.checked; updateGamepadStatus(); });
    }
    updateGamepadStatus();

    // 操作設定（キー/パッドのリマップ）
    buildControlsPanel();
    const cr = $("btn-controls-reset");
    if (cr) cr.addEventListener("click", resetControls);

    // テト譜取込 → テンプレ練習の自作フォーム ／ 取込フォームの共有(JSON)
    if ($("btn-fumen")) $("btn-fumen").addEventListener("click", function () { importTemplateFromFumen(false); });
    if ($("btn-fumen-steps")) $("btn-fumen-steps").addEventListener("click", function () { importTemplateFromFumen(true); });
    if ($("btn-user-clear")) $("btn-user-clear").addEventListener("click", clearUserForms);
    if ($("btn-export")) $("btn-export").addEventListener("click", function () {
      const io = $("io-text"); if (io) io.value = JSON.stringify(tpLoadUserForms());
      flashHint("取込フォームをJSON出力しました。コピーして保存/共有できます。", false);
    });
    if ($("btn-import")) $("btn-import").addEventListener("click", function () {
      const io = $("io-text"); const txt = io ? io.value.trim() : "";
      if (!txt) { flashHint("インポートするJSON（取込フォーム配列）を貼り付けてください。", true); return; }
      let arr; try { arr = JSON.parse(txt); } catch (e) { flashHint("JSONの解析に失敗しました。", true); return; }
      if (!Array.isArray(arr)) { flashHint("形式が不正です（取込フォームの配列を指定）。", true); return; }
      const valid = arr.filter(function (f) { return f && Array.isArray(f.grid) && f.grid.length; });
      if (!valid.length) { flashHint("有効な取込フォームがありませんでした。", true); return; }
      const stored = tpLoadUserForms();
      valid.forEach(function (f) { stored.push({ grid: f.grid.map(String), comment: f.comment || "取込" }); });
      tpSaveUserForms(stored); tpLoadUserIntoTemplates(); buildTemplateList();
      flashHint(valid.length + " 件を「ユーザー取込」に追加しました。", false);
    });

    // タッチ操作
    bindTouch();
  }

  // テンプレ・メニュー（折りたたみ見出し付き）
  function buildMenu() {
    const root = $("tpl-list");
    if (!root) return; // 練習テンプレ一覧パネルは削除済み（このモードは無効）
    root.innerHTML = "";

    function section(title, entries, render1) {
      if (!entries.length) return;
      const det = document.createElement("details");
      det.className = "tpl-sec";
      const sum = document.createElement("summary");
      sum.textContent = title + " (" + entries.length + ")";
      det.appendChild(sum);
      entries.forEach(function (t) { det.appendChild(render1(t)); });
      root.appendChild(det);
    }
    function btn(label, sub, cls, onClick, onDel) {
      const wrap = document.createElement("div");
      wrap.className = "tpl-row";
      const b = document.createElement("button");
      b.className = "tpl-btn " + (cls || "");
      b.innerHTML = "<span class='tpl-name'>" + label + "</span>" + (sub ? "<span class='tpl-sub'>" + sub + "</span>" : "");
      b.addEventListener("click", onClick);
      wrap.appendChild(b);
      if (onDel) {
        const d = document.createElement("button");
        d.className = "tpl-del"; d.textContent = "✕"; d.title = "削除";
        d.addEventListener("click", onDel);
        wrap.appendChild(d);
      }
      return wrap;
    }

    // 0) 収録セットアップ（はちみつ砲ほか・テト譜/手動由来の完成形群）を最上部に。習熟度＋検証statusバッジ付き。
    const allSetupGroups = [];
    SETUP_TEMPLATES.forEach(function (t) { if (allSetupGroups.indexOf(t.group) < 0) allSetupGroups.push(t.group); });
    allSetupGroups.forEach(function (gname) {
      const entries = SETUP_TEMPLATES.filter(function (t) { return t.group === gname; });
      section("★ " + gname, entries, function (t) {
        const m = masteryOf(t.id);
        const st = t.status || "valid";
        const stTag = st === "invalid" ? " ⚠無効" : (st === "unverified" ? " ?未検証" : "");
        const badge = (m.mastered ? "★マスター" : ("暗記Lv" + (m.lvl || 0) + (t.guide ? "・手順◎" : ""))) + stTag;
        const cls = st === "invalid" ? "unset" : (m.mastered ? "ok" : (m.clears ? "rec" : "unset"));
        return btn(t.name, badge, cls, function () { startTemplate(t.id); });
      });
    });

    // 1) 手順型（検証済みドリル）
    section("手順型ドリル（ヒント付き）", TPL.list, function (t) {
      return btn(t.name, t.category, "ok", function () { startTemplate(t.id); });
    });

    // 2) カタログ（ユーザー指定の名前付きセットアップ）をグループ別に
    CAT.groups().forEach(function (gname) {
      const entries = CAT.list.filter(function (t) { return t.group === gname; });
      section(gname, entries, function (t) {
        const set = fieldSet(t.id);
        let sub, cls;
        if (t.info) { sub = "知識ノート"; cls = "info"; }
        else if (set) { sub = "✓ 練習可"; cls = "ok"; }
        else if (recFumenOf(t.id)) { sub = "推奨テト譜あり"; cls = "rec"; }
        else { sub = "未設定→組んで保存"; cls = "unset"; }
        return btn(t.name, sub, cls, function () { startTemplate(t.id); });
      });
    });

    // 3) カスタム（自作保存）
    const cust = customIds().map(function (id) { return findTemplate(id); }).filter(Boolean);
    section("カスタム（自作）", cust, function (t) {
      return btn(t.name, "✓ 練習可", "ok",
        function () { startTemplate(t.id); },
        function (e) { e.stopPropagation(); deleteUserTemplate(t.id); });
    });
  }
  function bindToggle(id, key) {
    const el = $(id);
    if (!el) return; // 画面から外した設定（旧「ヒント」「テンプレ自動反復」など）は何もしない
    el.checked = settings[key];
    el.addEventListener("change", function () { settings[key] = el.checked; render(); });
  }
  // 操作スピード(DAS/ARR)プリセット。localStorageに保存し、キーボード/ゲームパッド共通で適用。
  const SPEED_KEY = "tt_speed_v1";
  function applySpeed(v) {
    if (!v) return; const p = String(v).split(","); const das = parseInt(p[0], 10), arr = parseInt(p[1], 10);
    if (das >= 0) settings.das = das; if (arr >= 0) settings.arr = arr;
  }
  function bindSpeed() {
    const el = $("set-speed"); if (!el) return;
    let saved = null; try { saved = localStorage.getItem(SPEED_KEY); } catch (e) {}
    if (saved) { applySpeed(saved); el.value = saved; }
    else { el.value = settings.das + "," + settings.arr; }
    el.addEventListener("change", function () { applySpeed(el.value); try { localStorage.setItem(SPEED_KEY, el.value); } catch (e) {} flashHint("操作スピードを変更しました（DAS " + settings.das + "ms／ARR " + settings.arr + "ms）。", false); });
  }

  function bindTouch() {
    const map = {
      "t-left": function () { const fin = finLogOn(); if (fin) G.finesseInputs++; const mv = tryMove(-1, 0); if (fin) finLogMove(-1, mv, "touch"); },
      "t-right": function () { const fin = finLogOn(); if (fin) G.finesseInputs++; const mv = tryMove(1, 0); if (fin) finLogMove(1, mv, "touch"); },
      "t-down": function () { tryMove(0, 1); },
      "t-ccw": function () { tryRotate(-1); },
      "t-cw": function () { tryRotate(1); },
      "t-180": tryRotate180,
      "t-drop": hardDrop,
      "t-hold": holdPiece,
      "t-undo": undo,
    };
    Object.keys(map).forEach(function (id) {
      const el = $(id); if (!el) return;
      el.addEventListener("click", function (e) { e.preventDefault(); map[id](); });
    });
  }

  // ===== テンプレ検証 =====
  function verifyAll() {
    let html = "<table class='vtab'><tr><th>テンプレ</th><th>手数</th><th>結果</th></tr>";
    TPL.list.forEach(function (t) {
      const res = verifyTemplate(t);
      const ok = res.ok;
      html += "<tr><td>" + t.name + "</td><td>" + t.steps.length + "</td><td class='" +
        (ok ? "vok" : "vng") + "'>" + res.msg + "</td></tr>";
    });
    html += "</table>";
    return html;
  }
  function verifyTemplate(t) {
    let grid = E.emptyGrid();
    for (let i = 0; i < t.steps.length; i++) {
      const step = t.steps[i];
      const px = step.col - minLocalCol(step.piece, step.rot);
      // 盤外チェック(回転状態のセル列が範囲内か)
      const cells0 = E.absCells(step.piece, step.rot, px, 0);
      for (let j = 0; j < cells0.length; j++) {
        if (cells0[j][1] < 0 || cells0[j][1] >= COLS) {
          return { ok: false, msg: "✗ 手" + (i + 1) + ": 盤外(col=" + step.col + ")" };
        }
      }
      const py = E.dropY(grid, step.piece, step.rot, px, -2);
      if (E.collide(grid, step.piece, step.rot, px, py) || py < 0) {
        return { ok: false, msg: "✗ 手" + (i + 1) + ": 配置不可" };
      }
      E.lock(grid, step.piece, step.rot, px, py);
      // 途中でラインが揃ってしまわないか(最終手以外)
      const cl = E.clearLines(E.cloneGrid(grid));
      if (cl.cleared > 0 && i < t.steps.length - 1) {
        return { ok: false, msg: "△ 手" + (i + 1) + "で消去(途中消し)" };
      }
    }
    // 穴(下に空きがあるのに上が埋まっている)チェック
    let holes = 0;
    for (let c = 0; c < COLS; c++) {
      let seen = false;
      for (let r = 0; r < ROWS; r++) {
        if (grid[r][c]) seen = true;
        else if (seen) holes++;
      }
    }
    const cl = E.clearLines(E.cloneGrid(grid));
    const after = cl.grid;
    const empty = after.every(function (row) { return row.every(function (x) { return !x; }); });
    if (t.pc) {
      if (empty) return { ok: true, msg: "✓ PC成立 (" + cl.cleared + "ライン消去)" };
      return { ok: false, msg: "✗ PC不成立(残りあり, 消去" + cl.cleared + ")" };
    }
    if (holes > 0) return { ok: false, msg: "△ 穴 " + holes + " 個" };
    return { ok: true, msg: "✓ 穴なし(消去" + cl.cleared + ")" };
  }

  // ===== 起動 =====
  buildUI();
  startFree();        // ゲーム状態を初期化（メニュー背後で待機。モード選択で再スタート）
  appView = "menu";   // 起動直後はメニュー画面（startFree後に明示）
  G.over = true; G.active = null; // メニューの裏ではゲームを進めない（showMenu と同じ待機状態）
  setMenuFocus(0);    // メニューの初期フォーカス
  requestAnimationFrame(inputLoop);

  // デバッグ用に公開
  window.TTGAME = G;
  window.__HC = { hcEnumTilings: hcEnumTilings, hcTilingBuildable: hcTilingBuildable, pickCycleTiling: pickCycleTiling, setupByName: setupByName };
  // フィネス検証用フック（出題を任意配置に固定／最適手を抽象シミュレートして判定の整合を確認できる）
  window.__FIN = {
    data: function () { return FINESSE_DATA; },
    pieces: function () { return finesseImplementedPieces(); },
    placements: function (piece) { const d = finessePieceData(piece); return d ? (d.placements || []) : []; },
    shapeCells: function (shape, leftCol) { return finesseShapeCells(shape, leftCol); },
    state: function () {
      return { mode: G.mode, piece: G._finPiece, placement: G._finPlacement, inputs: G.finesseInputs,
        perfect: G.finessePerfect, attempts: G.finesseAttempts,
        activePx: G.active ? G.active.px : null, activeRot: G.active ? G.active.rot : null };
    },
    // 出題を (piece, orient, leftmost_col) に固定（検証用）
    setTarget: function (piece, orient, leftCol) {
      const d = finessePieceData(piece); if (!d) return false;
      const pl = (d.placements || []).filter(function (p) { return p.orient === orient && p.leftmost_col === leftCol; })[0];
      if (!pl) return false;
      G.mode = "finesse"; G.grid = E.emptyGrid(); G._finPiece = piece; G._finPlacement = pl;
      G.targetCells = finesseTargetCells(piece, pl);
      G._finId = piece + ":" + E.cellKey(G.targetCells); G._finFirstTry = true; G._finFeedback = null;
      spawnFinessePiece(); updateFinesseStatus(); return true;
    },
    // --- v82 検証用 ---
    pool: function () { return finPool().map(function (q) { return { id: q.id, piece: q.piece, label: finProbLabel(q), opt: finessePlacementActions(q.pl) }; }); },
    cfg: function () { return { ans: FIN_CFG.ans, sel: FIN_CFG.sel, off: Object.keys(FIN_CFG.off) }; },
    setAns: function (v) { finSetAns(v); return FIN_CFG.ans; },
    setSel: function (v) { finSetSel(v); return FIN_CFG.sel; },
    togglePiece: function (p) { finTogglePiece(p); return Object.keys(FIN_CFG.off); },
    stats: function () { return JSON.parse(JSON.stringify(FIN_STATS)); },
    setStats: function (o) { FIN_STATS = o || {}; finPanelRefresh(); },
    summary: function () { const s = finSummary(); return { n: s.n, ok: s.ok, seen: s.seen, total: s.total, avg: s.avg, weak: s.weak.map(function (w) { return finProbLabel(w.q) + " " + w.ok + "/" + w.n; }) }; },
    pick: function () { const q = finPick(); return q ? q.id : null; },          // 次に出る問題を1つ選ぶ（出題状態は進む）
    curId: function () { return G._finId; },
    round: function () { const r = G._finRound; return r ? { pos: r.pos, len: r.ids.length, missed: r.missed.length, ok: r.ok, review: r.review } : null; },
    retryQ: function () { return (G._finRetryQ || []).map(function (x) { return x.id + "@" + x.due; }); },
    log: function () { return JSON.parse(JSON.stringify(G._finLog || [])); },
    tokens: function () { return finLogTokens(G._finPiece, G._finLog || []); },
    step: function (now) { inputStep(now); return G.active ? G.active.px : null; }, // 入力処理を1フレームぶん進める（時刻指定）
    session: function () { return { firstOk: G.finFirstOk, asked: G.finAsked, seq: G._finSeq, firstTry: G._finFirstTry }; },
    simulate: function (piece, inputs) { return finesseSimulate(piece, inputs); },
    targetCells: function (piece, pl) { return finesseTargetCells(piece, pl); },
    finishSprint: function () { return finishSprint(); },
    finishFinesse20: function () { return finishFinesse20(); },
    finishUltra: function () { return finishUltra(); },
    scoreTest: function (spin, lines, isPC) { ultraAddScore(spin, lines, !!isPC); return { score: G.score, b2b: G.b2b, combo: G.combo }; },
    tick: function () { return updateTimedDisplay(typeof performance !== "undefined" ? performance.now() : 0); },
    // ゲームパッド処理を1回だけ進める（検証用。時刻を引数で渡せるので、画面が裏にあっても確認できる）
    padPoll: function (now) { pollGamepad(now); return { moveDir: pad.moveDir, rawDir: pad.rawDir, blockDir: pad.blockDir, connected: !!pad.connected }; },
  };
  // テンプレ練習 検証用フック（無害）
  window.__HC2 = {
    templates: function () { return TP_TEMPLATES.map(function (t) { return { id: t.id, title: t.title, forms: t.forms.length, total: t.total }; }); },
    tmplIdx: function () { return tpTmpl; },
    idx: function () { return hcPracIdx; },
    setTemplate: function (i) { tpTmpl = i; hcPracIdx = 0; startHoneycup(); },
    state: function () { return { mode: G.mode, tmpl: tpTmpl, idx: hcPracIdx, targetTotal: G.hcTarget ? G.hcTarget.length : 0, prefill: G.hcPrefillKey ? Object.keys(G.hcPrefillKey).length : 0, done: G.hcDone, count: honeycupCount() }; },
    fillTarget: function () { if (!G.hcTarget) return false; for (let i = 0; i < G.hcTarget.length; i++) { const t = G.hcTarget[i]; G.grid[t[0]][t[1]] = hcPieceColor(t[2]); } return true; },
    count: function () { return honeycupCount(); },
    // --- v83 検証用 ---
    solverOn: function () { return !!TPS; },
    v83: function () {
      const an = G.hcAn;
      return { exact: !!G.hcExact, need: G.hcNeed, key: G.hcKey, miss: G.hcMiss, dirty: !!G.hcDirty, bad: (G.hcBad || []).map(function (b) { return b[0] + "," + b[1]; }),
        t0: G.hcT0, counted: !!G.hcCounted, recorded: !!G.hcRecorded, attempt: G.hcAttempt, pieces: G.pieces, done: !!G.hcDone, over: !!G.over,
        active: G.active ? G.active.piece : null, queue: G.queue.slice(), bag: G.bag.slice(), hold: G.hold,
        an: an ? { ok: an.ok, status: an.status, why: an.why, types: (an.types || []).join(""), n: (an.pieces || []).length } : null,
        judge: !!G.hcJudge, ease: an && an.ok ? an.ease : null, easeSure: an && an.ok ? !!an.easeSure : null,
        autoPending: !!_tpAutoTimer };
    },
    analysis: function () { return G.hcAn; },
    order: function () { return G.hcOrder ? G.hcOrder.slice() : null; }, // 今回ミノを出す順（解析結果 pieces の番号）
    prefs: function () { return { supply: TP_PREFS.supply, next: TP_PREFS.next }; },
    setSupply: function (v) { tpSetSupply(v); return TP_PREFS.supply; },
    setNext: function (v) { tpSetNext(v); return TP_PREFS.next; },
    progress: function () { return JSON.parse(JSON.stringify(TP_PROG)); },
    setProgress: function (o) { TP_PROG = o || {}; if (G.mode === "honeycup") updateHoneycupStatus(); },
    advance: function (kind) { tpAdvance(kind || TP_PREFS.next); return hcPracIdx; }, // 完成後の自動進行を、待ち時間なしで実行
    nextAction: function () { tpNextAction(); return hcPracIdx; },
    jump: function (i) { honeycupJumpForm(i); return hcPracIdx; },
    warnMarks: function () { return tpForms().map(function (f) { return tpWarnMark(f) ? 1 : 0; }); },
    // 目標どおりに1個置く（検証用）: cells=[[row,col]×4] に一致する向き・位置を探して固定する。置けなければ false
    place: function (cells) {
      const a = G.active; if (!a) return false;
      const want = E.cellKey(cells);
      for (let rot = 0; rot < 4; rot++) for (let px = -3; px < COLS + 1; px++) for (let py = -3; py < ROWS; py++) {
        if (E.collide(G.grid, a.piece, rot, px, py)) continue;
        if (E.cellKey(E.absCells(a.piece, rot, px, py)) !== want) continue;
        startTimerIfNeeded();
        G.active = { piece: a.piece, rot: rot, px: px, py: py };
        lockPiece(); return true;
      }
      return false;
    },
  };
})();
