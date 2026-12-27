/* DAS練習（次のミノへの持ち越し）の出題と判定。画面・入力には依存しない純粋な計算だけ。
   時刻はすべて引数で受け取るので、仮の時計で1フレームずつ確かめられる。

   練習の中身: ①を置く → 少し待って②が出る。待ちの間に②の方向（壁の向き）を入れておくと、
   ②が出現と同時に壁へ走る。判定は「②が出た時点で、その方向がどれだけ前から入っていたか」。
   Joy-Con の入力時刻は 1 フレーム単位でしか分からないので、3 フレームより細かい評価はしない。
*/
window.TT_DASDRILL = (function () {
  "use strict";
  const E = window.TT;
  const COLS = E.COLS;
  const FRAME = 1000 / 60;
  const PATTERNS = ["hold", "tap", "switch", "neutral"];
  const PATTERN_LABEL = {
    hold: "長押しのまま継続",     // ①も②も同じ壁
    tap: "タップから継続",        // ①は1マスだけ、②は同じ向きの壁
    switch: "反対の壁へ切り返し", // ①は反対の壁、②は壁
    neutral: "移動なしから",      // ①は出現位置のまま、②は壁
  };

  // 出現向き（回転なし）での 出現位置・左の壁・右の壁 の px
  function cols(piece) {
    const loc = E.PIECES[piece].states[0];
    let mn = 99, mx = -99;
    for (let i = 0; i < 4; i++) { mn = Math.min(mn, loc[i][1]); mx = Math.max(mx, loc[i][1]); }
    return { spawn: E.PIECES[piece].spawnCol, left: -mn, right: COLS - 1 - mx };
  }
  function wallPx(piece, dir) { const c = cols(piece); return dir < 0 ? c.left : c.right; }
  // 出題を1つ作る。rand は 0 以上 1 未満を返す関数。pattern 省略時は4種類から選ぶ。dir 省略時は左右から選ぶ。
  function makeTrial(rand, pattern, dir) {
    const rnd = rand || Math.random;
    const pat = (PATTERNS.indexOf(pattern) >= 0) ? pattern : PATTERNS[Math.floor(rnd() * PATTERNS.length)];
    const d = (dir === 1 || dir === -1) ? dir : (rnd() < 0.5 ? -1 : 1);
    const a = E.ORDER[Math.floor(rnd() * E.ORDER.length)], b = E.ORDER[Math.floor(rnd() * E.ORDER.length)];
    let px1;
    if (pat === "hold") px1 = wallPx(a, d);
    else if (pat === "tap") px1 = cols(a).spawn + d;
    else if (pat === "switch") px1 = wallPx(a, -d);
    else px1 = cols(a).spawn;
    return { pattern: pat, dir: d, p1: { piece: a, px: px1 }, p2: { piece: b, px: wallPx(b, d) } };
  }
  // いまの盤面で、px に出現向きのまま落としたときのセル
  function targetCells(grid, piece, px) {
    return E.absCells(piece, 0, px, E.dropY(grid, piece, 0, px, 0));
  }

  /* 1試行の判定。
     t = {
       ok1, ok2        … ①②の位置が目標どおりか
       tLock, tSpawn   … ①を置いた時刻、②が出た時刻
       wallDir         … ②の壁の向き（-1 / 1）
       srcDir, srcStart… ②が出た時点で入っていた方向と、その押し始めの時刻（入っていなければ 0 / null）
       pressAt         … ①を置いたあと、最初に②の方向を入れた時刻（表示用。無ければ null）
       firstMove       … ②が最初に壁の向きへ動いた時刻（動かなければ null）
       repress         … ②が出てから壁に着くまでに、溜めがやり直しになった回数
       resume          … そのうち、反対の方向を離したことによる回数（押し直しではない。表示用・省略可）
       preResume       … ②が出た時点の溜めが「①を置いたあと、反対の方向を離した時点」から始まっていた（表示用・省略可）
       oppAtSpawn      … ②が出た時点で、反対の方向も実際に入っていた（表示用・省略可。false のときだけ文が変わる）
       maxGap          … 試行中の最大フレーム間隔（処理落ちの検出）
       simul           … 方向と設置が同じフレームだった（パッドのみ・集計外）
       das, arr, areMs … 設定値と、このモードの出現待ち
       frameMs         … ふだんのフレーム間隔（省略時 1/60 秒。30Hz などの画面を処理落ちと見なさないため）
     }
     返り値 { grade, counted, lead, off, stiff, need }
       grade: pos1 / pos2 / simul / invalid / none / repress / ok / good
       counted: 成績に数えるか（none・repress・ok・good だけ true）
       lead: 出現の何 ms 前から方向が入っていたか（0 以下＝入っていなかった）
       off: ①を置いてから方向を入れるまでの ms（負＝置く前から押しっぱなし。不明は null）
       stiff: ②が出てから動き出すまでの ms（不明は null）
       need: 「優」に必要な lead */
  function judge(t) {
    const r = { grade: "", counted: false, lead: 0, off: null, stiff: null, need: 0 };
    // 「優」= 置いてから 3F（50ms）以内に入れた、または押しっぱなし。出現時刻はフレームに丸まるので 2ms の遊びを取る
    r.need = Math.max(0, Math.min(t.das, t.areMs - 50) - 2);
    if (!t.ok1) { r.grade = "pos1"; return r; }
    if (t.simul) { r.grade = "simul"; return r; }
    if (!t.ok2) { r.grade = "pos2"; return r; }
    const held = (t.srcDir === t.wallDir && t.srcStart != null);
    r.lead = held ? (t.tSpawn - t.srcStart) : 0;
    if (held) r.off = t.srcStart - t.tLock;
    else if (t.pressAt != null) r.off = t.pressAt - t.tLock;
    if (t.firstMove != null) r.stiff = t.firstMove - t.tSpawn;
    // ふだんの間隔の 1.5 倍を超えるフレームがあったら処理落ち（60Hz では 25ms）
    const fm = Math.max(1000 / 60, t.frameMs || 0);
    if (t.maxGap > fm * 1.5) { r.grade = "invalid"; return r; }
    if (r.lead <= 0) { r.grade = "none"; r.counted = true; return r; }
    if (t.repress > 0) { r.grade = "repress"; r.counted = true; return r; }
    // 期待される動き出し: 溜めが済んでいれば出現直後、まだなら押し始めから das 後。大きくずれていたら測り損ね。
    if (r.stiff != null && Math.abs(r.stiff - Math.max(0, t.das - r.lead)) > t.arr + fm + 0.5) { r.grade = "invalid"; return r; }
    r.grade = (r.lead >= r.need) ? "good" : "ok";
    r.counted = true;
    return r;
  }
  function fr(ms) { return Math.round(ms / FRAME); }
  function frTxt(ms) { return fr(ms) + "F"; }
  // 結果の文（r = judge の返り値、t = 同じ試行データ）
  function describe(r, t) {
    const move = (r.stiff == null) ? "" : (fr(r.stiff) <= 0 ? " → 出現と同時に動き出し" : " → 出現から " + frTxt(r.stiff) + " で動き出し");
    // 「◎優」になる入力の遅さの上限（フレーム数）。切り捨てなので、このフレーム数までに入れれば必ず◎。
    // 文に出す「置いて nF」は四捨五入だが、この案内と食い違わないよう、◎は上限まで・○は上限の次からの数字にする。
    const withinF = Math.max(1, Math.floor(Math.max(0, t.areMs - r.need) / FRAME + 0.01));
    switch (r.grade) {
      case "pos1": return "✗ ①の位置が違います（回さずに黄色の枠へ）。同じ問題をもう一度。";
      case "pos2": return "✗ ②の位置が違います（回さずに壁まで寄せて置く）。同じ問題をもう一度。";
      case "simul": return "（集計外）方向と設置が同時でした。実機ではずれないので、もう一度。";
      case "invalid": return "（集計外）画面の処理落ちで正しく測れませんでした。もう一度。";
      case "good":
        if (r.off != null && r.off <= 0) return "◎ 優：押しっぱなしで持ち越し" + move;
        // 壁の方向は先に入れてあり、溜めが始まったのは反対の方向を離した時点（数字は「離した」時刻）
        if (t.preResume) return "◎ 優：反対の方向を離したのは置いて " + Math.max(1, Math.min(fr(r.off), withinF)) + "F" + move;
        return "◎ 優：置いて " + Math.max(1, Math.min(fr(r.off), withinF)) + "F で入力" + move;
      case "ok":
        if (t.preResume) return "○ 可：反対の方向を離したのは置いて " + Math.max(fr(r.off), withinF + 1) + "F" + move + "。" + withinF + "F 以内に離すと ◎優";
        return "○ 可：置いて " + Math.max(fr(r.off), withinF + 1) + "F で入力" + move + "。" + withinF + "F 以内に入れると ◎優";
      case "repress":
        // 押し直してはいないのに溜めだけやり直しになった＝反対の方向を離した（キーボードは反対側のキー、パッドは左右同時押しの片方）
        if (t.resume > 0 && t.resume >= t.repress) {
          // 反対の方向は②が出たあとに入れたもの（出た時点では入っていなかった）→「先に離します」は当てはまらない
          if (t.oppAtSpawn === false) return "△ 溜めやり直し：②が出たあとに反対の方向を入れました" + move;
          return "△ 溜めやり直し：②が出たあとに反対の方向を離しました" + move + "。先に離します";
        }
        return "△ 押し直し：②が出たあとに入れ直したので、溜めがやり直し" + move;
      default: {
        // ②が出た時点で、壁と反対の方向が入っていた（切り返しで前の方向を離し遅れた、左右を同時に入れていた）
        if (t.srcDir === -t.wallDir) return "△ 先行入力なし：②が出たとき反対の方向が入っていました" + move + "。先に離します";
        // late: ②が出てから方向を入れるまでの ms（負＝出る前に入れたが、出た時点では離していた）
        const late = (r.off != null) ? r.off - t.areMs : null;
        if (late != null && late >= 0) {
          return "△ 先行入力なし：" + (fr(late) <= 0 ? "出現と同時に入力" : "出現の " + frTxt(late) + " 後に入力") + move + "。置いた直後に入れます";
        }
        if (late != null) return "△ 先行入力なし：②が出る前に方向を離しました" + move + "。押したまま待ちます";
        return "△ 先行入力なし：②が出たとき、壁の方向が入っていませんでした" + move;
      }
    }
  }

  function selfTest() {
    const fails = [];
    function check(name, cond, info) { if (!cond) fails.push(name + (info !== undefined ? ": " + JSON.stringify(info) : "")); }
    const base = { ok1: true, ok2: true, tLock: 0, tSpawn: 116.7, wallDir: -1, srcDir: -1, srcStart: -300, pressAt: null,
      firstMove: 116.7, repress: 0, maxGap: 17, simul: false, das: 130, arr: 25, areMs: 117 };
    function j(o) { const t = Object.assign({}, base, o); const r = judge(t); r.text = describe(r, t); return r; }
    let r = j({});
    check("held", r.grade === "good" && r.counted && r.off < 0 && /押しっぱなし/.test(r.text) && /出現と同時/.test(r.text), r);
    r = j({ srcStart: 33.3, firstMove: 166.7 });   // 置いて2Fで入力 → 出現の5F前
    check("good2F", r.grade === "good" && fr(r.lead) === 5 && fr(r.off) === 2 && fr(r.stiff) === 3, r);
    r = j({ srcStart: 50, firstMove: 183.3 });     // 3F（境界）
    check("good3F", r.grade === "good", r);
    r = j({ srcStart: 83.3, firstMove: 216.7 });   // 5F後 → 可
    check("ok5F", r.grade === "ok" && r.counted && /3F 以内/.test(r.text), r);
    r = j({ srcDir: 0, srcStart: null, pressAt: 150, firstMove: 150 }); // 出現後に押した
    check("none", r.grade === "none" && r.counted && fr(r.off - 117) === 2 && /先行入力なし/.test(r.text), r);
    r = j({ srcDir: 1, srcStart: -300 });          // 反対方向が入っていた
    check("wrongdir", r.grade === "none" && r.lead === 0, r);
    r = j({ srcStart: 33.3, repress: 1, firstMove: 300 });
    check("repress", r.grade === "repress" && r.counted, r);
    r = j({ ok2: false });
    check("pos2", r.grade === "pos2" && !r.counted, r);
    r = j({ ok1: false });
    check("pos1", r.grade === "pos1" && !r.counted, r);
    r = j({ simul: true });
    check("simul", r.grade === "simul" && !r.counted, r);
    r = j({ maxGap: 40 });
    check("gap", r.grade === "invalid" && !r.counted, r);
    r = j({ srcStart: 33.3, firstMove: 300 });     // 動き出しが期待と大きく違う
    check("stiffOff", r.grade === "invalid", r);
    r = j({ areMs: 667, tSpawn: 667, srcStart: 500, firstMove: 667 }); // 長い待ち: 必要な先行は das
    check("longAre", r.need === 128 && r.grade === "good", r);
    r = j({ srcStart: 66.7, firstMove: 200 });     // 4F後 → 可（3F との境目）
    check("ok4F", r.grade === "ok", r);
    // 30Hz の画面: ふだんの間隔（33ms）は処理落ちにしない。その 2 倍のフレームがあれば処理落ち
    r = j({ maxGap: 33.4, frameMs: 33.3, tSpawn: 133.3, areMs: 133.3, firstMove: 133.3 });
    check("hz30", r.grade === "good" && r.counted, r);
    r = j({ maxGap: 66.7, frameMs: 33.3, tSpawn: 133.3, areMs: 133.3, firstMove: 133.3 });
    check("hz30drop", r.grade === "invalid", r);
    r = j({ srcDir: 0, srcStart: null, pressAt: 50, firstMove: 150 }); // 出る前に入れたが、出た時点では離していた
    check("released", r.grade === "none" && /離しました/.test(r.text), r);
    r = j({ srcDir: 0, srcStart: null, pressAt: null, firstMove: 150 }); // 長押しなし（タッチなど）
    check("noHold", r.grade === "none" && /入っていませんでした/.test(r.text), r);
    // 文のフレーム数: 「nF 以内に入れると ◎優」と「置いて nF」が食い違わない
    r = j({ srcStart: 53, firstMove: 183.3 });     // 3F を少し過ぎた（四捨五入では 3F）→ 可・「置いて 4F」
    check("ok53ms", r.grade === "ok" && /置いて 4F/.test(r.text) && /3F 以内に入れると ◎優/.test(r.text), r);
    r = j({ das: 60, arr: 10, srcStart: 66.7, firstMove: 126.7 }); // 溜め 60ms・4F 後 → 可・「3F 以内」
    check("das60ok4F", r.grade === "ok" && /置いて 4F/.test(r.text) && /3F 以内/.test(r.text), r);
    r = j({ das: 60, arr: 10, srcStart: 58.5, firstMove: 118.5 }); // 溜め 60ms・58.5ms（◎の上限ぎりぎり）→ 優・「置いて 3F」
    check("das60good", r.grade === "good" && /置いて 3F/.test(r.text), r);
    r = j({ srcStart: 5, firstMove: 135 });        // 置いた直後（1F 未満）→ 「置いて 1F」
    check("good1F", r.grade === "good" && /置いて 1F/.test(r.text), r);
    r = j({ srcDir: 1, srcStart: -300, pressAt: 150, firstMove: 283 }); // 反対の方向が入ったまま②が出た
    check("opposite", r.grade === "none" && /反対の方向/.test(r.text), r);
    r = j({ srcStart: 20, repress: 1, resume: 1, firstMove: 290 }); // 反対の方向を②の出現後に離した
    check("resume", r.grade === "repress" && /反対の方向を離しました/.test(r.text) && /先に離します/.test(r.text), r);
    r = j({ srcStart: 20, repress: 1, resume: 1, oppAtSpawn: true, firstMove: 290 });
    check("resumeOppHeld", r.grade === "repress" && /反対の方向を離しました/.test(r.text) && /先に離します/.test(r.text), r);
    r = j({ srcStart: 20, repress: 1, resume: 1, oppAtSpawn: false, firstMove: 290 }); // 反対の方向を②の出現後に入れて離した
    check("resumeOppAfter", r.grade === "repress" && /反対の方向を入れました/.test(r.text) && !/先に離します/.test(r.text), r);
    // 壁の方向は 1F で入れたが、反対の方向を離したのが 4F（溜めはそこから）→ 可・「離した」時刻で書く
    r = j({ srcStart: 66.7, pressAt: 16.7, preResume: true, firstMove: 200 });
    check("preResumeOk", r.grade === "ok" && /反対の方向を離したのは置いて 4F/.test(r.text) && /3F 以内に離すと ◎優/.test(r.text) && !/で入力/.test(r.text), r);
    r = j({ srcStart: 33.3, pressAt: 16.7, preResume: true, firstMove: 166.7 }); // 2F で離した → 優
    check("preResumeGood", r.grade === "good" && /反対の方向を離したのは置いて 2F/.test(r.text) && !/以内/.test(r.text), r);
    r = j({ srcStart: -300, preResume: true });    // 押しっぱなし（置く前から）のときは、印があっても「押しっぱなし」
    check("preResumeHeld", r.grade === "good" && /押しっぱなし/.test(r.text), r);
    r = j({ srcStart: 20, repress: 2, resume: 1, firstMove: 290 }); // 押し直しもあった → 押し直しの文
    check("repressText", r.grade === "repress" && /押し直し/.test(r.text), r);
    // 出題: 4パターン×左右×7ミノで、①②の px が盤面内・パターンどおり
    let seq = 0;
    const rnd = function () { seq = (seq * 9301 + 49297) % 233280; return seq / 233280; };
    for (let p = 0; p < PATTERNS.length; p++) for (let d = -1; d <= 1; d += 2) for (let n = 0; n < 30; n++) {
      const t = makeTrial(rnd, PATTERNS[p], d);
      const c1 = cols(t.p1.piece), c2 = cols(t.p2.piece);
      const in1 = t.p1.px >= c1.left && t.p1.px <= c1.right;
      const wall2 = t.p2.px === (d < 0 ? c2.left : c2.right);
      let pat = true;
      if (PATTERNS[p] === "hold") pat = t.p1.px === (d < 0 ? c1.left : c1.right);
      else if (PATTERNS[p] === "tap") pat = t.p1.px === c1.spawn + d;
      else if (PATTERNS[p] === "switch") pat = t.p1.px === (d < 0 ? c1.right : c1.left);
      else pat = t.p1.px === c1.spawn;
      if (!(in1 && wall2 && pat)) { fails.push("trial " + PATTERNS[p] + " " + JSON.stringify(t)); break; }
      const g = E.emptyGrid();
      const k1 = targetCells(g, t.p1.piece, t.p1.px);
      if (k1.some(function (rc) { return rc[1] < 0 || rc[1] >= COLS || rc[0] >= E.ROWS; })) { fails.push("cells " + JSON.stringify(t)); break; }
    }
    return { ok: fails.length === 0, fails: fails };
  }

  return { FRAME: FRAME, PATTERNS: PATTERNS, PATTERN_LABEL: PATTERN_LABEL, cols: cols, wallPx: wallPx,
    makeTrial: makeTrial, targetCells: targetCells, judge: judge, describe: describe, selfTest: selfTest };
})();
