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
