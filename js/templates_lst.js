// LST積み 練習データ — 端で T-Spin ダブルを繰り返す積み方（L+S+T / 左右反転は J+Z+T）。
// forms[].grid: I/L/O/Z/T/J/S=目標ミノ / X=灰土台 / _=空。床接地。category="LST積み"。
// v84 で 8 形を差し替え: 実エンジンで全形を検算済み（T は真上からは置けず、回転入れで T-Spin ダブル・2 列消去・穴なし）。
//   1〜4: 繰り返しの形（左右 × 壁が S/Z の番・壁が L/J の番）。座標は js/lst_loop.js の表と同じ。
//   5〜8: 開幕からの入り方（1 巡目・2 巡目 × 左右）。
// 続けて積む練習は、メニューの「LST積み∞」で。
(function () {
  if (!window.TT_TEMPLATES || !window.TT_TEMPLATES.templates) return;
  var LST = [{ id: "lst_stacking", title: "LST積み", source: "https://shiwehi.com/tetris/template/lststacking.php", category: "LST積み", total: 8,
    forms: [
      { grid: ["___LL_____", "STTTLXXXXX", "SSTXLXXXXX", "XS_XXXXXXX", "XX_XXXXXXX"], percent: null, pieces: "S、L、T", comment: "左・S番（壁が S）" },
      { grid: ["___S______", "L__SS_____", "LTTTSXXXXX", "LLTXXXXXXX", "XX_XXXXXXX", "XX_XXXXXXX"], percent: null, pieces: "L、S、T", comment: "左・L番（壁が L）" },
      { grid: ["_____JJ___", "XXXXXJTTTZ", "XXXXXJXTZZ", "XXXXXXX_ZX", "XXXXXXX_XX"], percent: null, pieces: "Z、J、T", comment: "右・Z番（壁が Z）" },
      { grid: ["______Z___", "_____ZZ__J", "XXXXXZTTTJ", "XXXXXXXTJJ", "XXXXXXX_XX", "XXXXXXX_XX"], percent: null, pieces: "J、Z、T", comment: "右・J番（壁が J）" },
      { grid: ["___JJJ____", "L__ZZJS___", "LTTTZZSSOO", "LLTIIIISOO"], percent: null, pieces: "I、O、T、S、Z、J、L（7種）", comment: "左・開幕1巡目" },
      { grid: ["_________I", "_________I", "___ZZ__OOI", "STTTZZJOOI", "SSTXXXJJJL", "XS_XXXXLLL"], percent: null, pieces: "I、O、T、S、Z、J、L（7種）", comment: "左・開幕2巡目" },
      { grid: ["____LLL___", "___ZLSS__J", "OOZZSSTTTJ", "OOZIIIITJJ"], percent: null, pieces: "I、O、T、S、Z、J、L（7種）", comment: "右・開幕1巡目" },
      { grid: ["I_________", "I_________", "IOO__SS___", "IOOLSSTTTZ", "JLLLXXXTZZ", "JJJXXXX_ZX"], percent: null, pieces: "I、O、T、S、Z、J、L（7種）", comment: "右・開幕2巡目" },
    ] }];
  window.TT_TEMPLATES.templates.push.apply(window.TT_TEMPLATES.templates, LST);
})();

// ===== LST の技（v86）: js/lst_tech.js のカタログから作る =====
// 形はカタログ（window.TT_LSTTECH）のものをそのまま使う（ここには説明だけを書く）。カタログは実エンジンで全手順を再現済み。
// 右版は左右を反転し、L↔J・S↔Z を入れ替えて作る（説明文の L・J・S・Z も入れ替える。そのため説明には
// 「左・右」ではなく「壁側・内側」を使い、L・J・S・Z を含む別の語（LST、T-Spin など）は書かない）。
// 全形を TT_TPSOLVE.analyze で「置く順が決まる」ことを確認してから載せている（v86 時点: 左 40・右 40、すべて ok）。
// 載せていない形（6 件）: カタログの導入 1 件・レベル1 基本 2 件（上の「LST積み」の形 1・2・6 と同じ形）、
//   置く順だけが違って完成形が同じもの 3 件（基本形の L/J・S/Z の屋根違い、フラクタルの S/Z 違い。説明を 1 つにまとめた）。
// 出典: S = shiwehi.com（LST積み）／F = four.lol（LST stacking）／N = nuewink の LST tutorial（GitHub）。URL は TT_LSTTECH.src。
(function () {
  if (!window.TT_TEMPLATES || !window.TT_TEMPLATES.templates || !window.TT_LSTTECH) return;
  var TECH = window.TT_LSTTECH, SITE = { S: "shiwehi.com", F: "four.lol", N: "nuewink（GitHub）" };
  var GROUPS = [
    ["lsjz", "基本形（J・Z も使う）"],
    ["roof", "屋根いろいろ"],
    ["up", "底上げ"],
    ["pre", "フラクタル・先置き"],
    ["ng", "やってはいけない形"]
  ];
  // id → [まとまり, 説明]
  var TEXT = {
    lsjz_b_roofL_left: ["lsjz", "L・J の番: L（壁側）か J（内側）のどちらかを屋根に → T → 残りを井戸の向かいへ"],
    lsjz_a_roofS_left: ["lsjz", "S・Z の番: S（壁側）か Z（内側）のどちらかを屋根に → T → 残りを井戸の向かいへ"],
    L2_fig10_S_tate_Z: ["roof", "S を縦に置き、その上に Z を載せて屋根にする（壁側は L）"],
    L2_fig11_J_tate_roof: ["roof", "壁側に S、J を縦にして屋根"],
    L3_fig12_J_yoko_roof: ["roof", "壁側が S の番: J を横にして 1 段の屋根"],
    L3_fig13_I_yoko_roof: ["roof", "壁側が S の番: I を横にして 1 段の屋根"],
    L3_fig14_Z_yoko_J_yoko: ["roof", "壁側が L の番: Z 横＋J 横で 2 段の屋根"],
    L3_fig15_O_roof: ["roof", "壁側が L の番: O で 2 段の屋根"],
    L4_fig19_J_hook_roof: ["roof", "内側が高いとき: J を縦にして引っ掛ける屋根"],
    alt_I_flat_O: ["roof", "内側の代わり: I 横＋O（J の代わり）"],
    alt_I_flat_J: ["roof", "内側の代わり: I 横＋J 横（J の代わり）"],
    alt_L_flat_Zvert: ["roof", "内側の代わり: L 横＋Z 縦（J の代わり）"],
    alt_J180_Zvert_J: ["roof", "内側の代わり: J 逆さ＋Z 縦＋J 縦"],
    alt_I_flat_J180_Zvert: ["roof", "内側の代わり: I 横＋J 逆さ＋Z 縦"],
    alt_S_flat_Jvert: ["roof", "内側の代わり: S 横＋J 縦"],
    alt_Zflat_Zflat_J180: ["roof", "内側の代わり: Z 横 2 個＋J 逆さ"],
    alt_Zflat_Svert: ["roof", "内側の代わり: Z 横＋S 縦（J の代わり）"],
    mixed_Sflat_O_roof: ["roof", "屋根の代わり: S 横＋O（Z の屋根の代わり）"],
    mixed_Zflat_J180: ["roof", "屋根の代わり: Z 横を屋根にして、J 逆さを上に"],
    mixed_Sflat_J_roof: ["roof", "屋根の代わり: S 横＋J 横"],
    mixed_kazu_S_vertical: ["roof", "屋根の代わり: S 縦を内側の屋根にして T を 2 回"],
    flattop_L180_then_Zflat: ["roof", "屋根の代わり: L 逆さの平らな屋根 → T → Z 横を次の屋根に"],
    fonzie_Zflat_Sflat: ["roof", "屋根の代わり: Z 横の屋根に S 横を重ねて 2 段ぶんにする"],
    L4_fig16_S_S_Z: ["up", "S に S を重ね、Z を縦にして内側を埋める（T を使わない）"],
    L4_fig17_O_right_base: ["up", "O を内側に置いて土台を上げる → L（壁側）・S（屋根）・T"],
    L4_fig18_O_left_J_Z: ["up", "O を壁側、J を内側に置き、Z を壁側の屋根にして T"],
    L4_fig20_J_I_S_wall: ["up", "壁側に J＋I＋S を積み、S をひさしにして T"],
    L4_fig21_O_L_S_wall: ["up", "壁側に O＋L＋S を積み、S をひさしにして T"],
    doubleup_SS: ["up", "SS: 壁側に S を 2 個と L → T → 内側に Z を 2 個"],
    doubleup_ZZ: ["up", "ZZ: 内側に Z を 2 個と J → T → 壁側に S を 2 個"],
    doubleup_II_right: ["up", "II: 壁側に S を 2 個、内側は I を縦に 2 本（1 本目は T の前に置ける）"],
    doubleup_II_left: ["up", "II: 内側に Z を 2 個と J、壁側は I を縦に 2 本"],
    doubleup_OL: ["up", "OL: 壁側に O の屋根 → T → 内側に O → J（内側）と L（壁側）を上に"],
    doubleup_JI_LI: ["up", "JI: 壁側に J＋I 縦 → T → 内側に L＋I 縦（OL と同じ高さになる）"],
    fractal_LJ_then_S: ["pre", "フラクタル: L と J を両方置き、上に S（壁側）か Z（内側）の屋根 → T を 2 回"],
    prestack_S_L_S: ["pre", "屋根の先置き: 壁側に S・L・S を重ねてから T を 3 回"],
    z_tuck_under_I: ["pre", "先置き: 屋根の I 横が先にあるとき、あとから Z を下へ滑り込ませる"],
    fail_fractal_SZ_then_L: ["ng", "✗ S と Z を両方屋根にして上に L（順番が逆）。下の T の穴がふさがり、T を入れられなくなる"],
    fail_right_Z_then_J: ["ng", "✗ L の隣に Z を置き、その上に J の屋根。T を入れたあと段差が残り、底上げが要る"],
    fail_Zflat_Svert_at_SZ_stage: ["ng", "✗ S・Z の番に Z 横の屋根＋S 縦。T を入れたあと段差が残り、底上げが要る"]
  };
  var SWAP = { L: "J", J: "L", S: "Z", Z: "S" };
  function swap(s) { return s.replace(/[LJSZ]/g, function (m) { return SWAP[m]; }); }
  function mirror(grid) { return grid.map(function (row) { return swap(row.split("").reverse().join("")); }); }
  var out = [];
  ["L", "R"].forEach(function (side) {
    GROUPS.forEach(function (gr) {
      var forms = [];
      TECH.list.forEach(function (t) {
        var tx = TEXT[t.id], pieces, text;
        if (!tx || tx[0] !== gr[0]) return;
        pieces = t.steps.map(function (s) { return s[0]; }).join("、");
        text = tx[1];
        if (side === "R") { pieces = swap(pieces); text = swap(text); }
        forms.push({ grid: side === "R" ? mirror(t.form) : t.form.slice(), percent: null, pieces: pieces,
          comment: text + "（出典: " + SITE[t.src] + "）", src: TECH.src[t.src] });
      });
      if (!forms.length) return;
      out.push({ id: "lst_tech_" + gr[0] + "_" + side, title: "LST の技（" + (side === "L" ? "左" : "右") + "）" + (side === "R" ? swap(gr[1]) : gr[1]),   // 右版は見出しの L・J・S・Z も入れ替える
        source: TECH.src.S, sources: [TECH.src.S, TECH.src.F, TECH.src.N], category: "LST積み", total: forms.length, forms: forms });
    });
  });
  window.TT_TEMPLATES.templates.push.apply(window.TT_TEMPLATES.templates, out);
})();
