// ============================================================
//  フィネス（最少入力）データ — テトリス練習ツール  全7ミノ（O/I/L/J/S/Z/T）
// ------------------------------------------------------------
//  出典: shiwehi.com『×ミノ(の)最適化』fumenシリーズ（ユーザー提供）＋Ｏミノ（finesse_all.json を忠実収録）。
//  行動の数え方（重要）: ←/→ の「押下1回」＝1アクション（DAS長押しも1回）。回転1回=1アクション。
//    ハードドロップは設置操作で数えない。inputs が判定用トークン、inputs_jp がサイト原文（表示・権威）。
//  各配置は (orient, leftmost_col) で一意。shape（x=右,y=上; 空盤面ハードドロップ着地形の正規化セル）から
//  盤面の目標セルを生成し、プレイヤーの設置セルと一致比較（向き＋列）で判定する。
//  app.js は ←/→ の離散押下点（pressMove / パッド方向確定 / タッチ左右）と回転（tryRotate/180）で
//  G.finesseInputs を加算し、placement.inputs.length（最適アクション数）と比較する。
// ============================================================
(function () {
  window.TT_FINESSE =
{
 "title": "テトリス フィネス（最適化）全7ミノ — Claude Code 教材データ",
 "source": "shiwehi.com『×ミノ(の)最適化』fumenシリーズ（ユーザー提供）＋Oミノ",
 "input_model": {
  "TAP_L": "← 1タップ",
  "TAP_R": "→ 1タップ",
  "DAS_L": "←長押し(DASで左壁まで)",
  "DAS_R": "→長押し(DASで右壁まで)",
  "ROT_CW": "右回転(時計回り)",
  "ROT_CCW": "左回転(反時計回り)"
 },
 "conventions": {
  "coords": "x=0..9(左→右), y=0が最下段(上向き)。配置はすべて空盤面にハードドロップした着地形。",
  "spawn_rotation": "orientの『0/横』が出現時の向き。『右』=CW1回, 『左』=CCW1回, 『180』=180回転(右回転2回等)。",
  "leftmost_col": "そのミノが占める一番左の列。orient+leftmost_colで配置が一意。",
  "inputs": "出現直後からの最小入力列(長押し=1アクション)。inputs_jpがサイト原文(権威)。"
 },
 "pieces_order": [
  "O",
  "I",
  "L",
  "J",
  "S",
  "Z",
  "T"
 ],
 "pieces": {
  "I": {
   "placements": [
    {
     "orient": "横",
     "leftmost_col": 0,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 1,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 2,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 3,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 4,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 5,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 6,
     "bbox": [
      4,
      1
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       3,
       0
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 0,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 1,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "←長押し、左回転",
     "inputs": [
      "DAS_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 2,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "←長押し、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 3,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "←、左回転",
     "inputs": [
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 4,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 5,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 6,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "右回転、→",
     "inputs": [
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 7,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "→長押し、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 8,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "→長押し、右回転",
     "inputs": [
      "DAS_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 9,
     "bbox": [
      1,
      4
     ],
     "inputs_jp": "右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       0,
       3
      ]
     ]
    }
   ],
   "notes": []
  },
  "S": {
   "placements": [
    {
     "orient": "横",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→、→",
     "inputs": [
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、左回転",
     "inputs": [
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→",
     "inputs": [
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、←、左回転",
     "inputs": [
      "DAS_R",
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ]
     ]
    }
   ],
   "notes": [
    {
     "comment": "ここの→、→だけ難しい",
     "leftmost_col": 5
    }
   ]
  },
  "Z": {
   "placements": [
    {
     "orient": "横",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→、→",
     "inputs": [
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "横",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、左回転",
     "inputs": [
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→",
     "inputs": [
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、←、左回転",
     "inputs": [
      "DAS_R",
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "縦",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、右回転",
     "inputs": [
      "DAS_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    }
   ],
   "notes": [
    {
     "comment": "→、→が難しい。",
     "leftmost_col": 5
    }
   ]
  },
  "J": {
   "placements": [
    {
     "orient": "0",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→、→",
     "inputs": [
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、右回転",
     "inputs": [
      "DAS_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転、→",
     "inputs": [
      "DAS_L",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、右回転",
     "inputs": [
      "TAP_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→、右回転",
     "inputs": [
      "TAP_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→、→、右回転",
     "inputs": [
      "TAP_R",
      "TAP_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→長押し、←",
     "inputs": [
      "ROT_CW",
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、右回転",
     "inputs": [
      "DAS_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、右回転、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、右回転、右回転、→",
     "inputs": [
      "DAS_L",
      "ROT_CW",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、←",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転",
     "inputs": [
      "ROT_CW",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→、→",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→長押し、←",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し、→",
     "inputs": [
      "ROT_CCW",
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←",
     "inputs": [
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→",
     "inputs": [
      "ROT_CCW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→、→",
     "inputs": [
      "ROT_CCW",
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転、←",
     "inputs": [
      "DAS_R",
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    }
   ],
   "notes": [
    {
     "comment": "ここと",
     "leftmost_col": 6
    },
    {
     "comment": "ここが難しい。",
     "leftmost_col": 5
    }
   ]
  },
  "T": {
   "placements": [
    {
     "orient": "0",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→、→",
     "inputs": [
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、←長押し",
     "inputs": [
      "ROT_CW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転、→",
     "inputs": [
      "DAS_L",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、右回転",
     "inputs": [
      "TAP_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→",
     "inputs": [
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→、→",
     "inputs": [
      "ROT_CW",
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、右回転、←",
     "inputs": [
      "DAS_R",
      "ROT_CW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、右回転",
     "inputs": [
      "DAS_R",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、←長押し",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、←長押し、→",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、←",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転",
     "inputs": [
      "ROT_CW",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→、→",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→長押し、←",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "右回転、右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し、→",
     "inputs": [
      "ROT_CCW",
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←",
     "inputs": [
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→",
     "inputs": [
      "ROT_CCW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→、→",
     "inputs": [
      "ROT_CCW",
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転、←",
     "inputs": [
      "DAS_R",
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、→長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       1
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    }
   ],
   "notes": [
    {
     "comment": "この位置がポイント",
     "leftmost_col": 6
    }
   ]
  },
  "O": {
   "placements": [
    {
     "orient": "—",
     "leftmost_col": 0,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 1,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 2,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "←、←",
     "inputs": [
      "TAP_L",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 3,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 4,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 5,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 6,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "→、→",
     "inputs": [
      "TAP_R",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 7,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    },
    {
     "orient": "—",
     "leftmost_col": 8,
     "bbox": [
      2,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ]
     ]
    }
   ],
   "notes": [],
   "rotation_note": "回転対称＝回転不要"
  },
  "L": {
   "placements": [
    {
     "orient": "0",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し",
     "inputs": [
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、←",
     "inputs": [
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→",
     "inputs": [
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "操作なし",
     "inputs": [],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←",
     "inputs": [
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←、←",
     "inputs": [
      "TAP_L",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し、→",
     "inputs": [
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "0",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "←長押し",
     "inputs": [
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       1,
       0
      ],
      [
       2,
       0
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、左回転",
     "inputs": [
      "DAS_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→長押し、左回転、←",
     "inputs": [
      "DAS_R",
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "→、左回転",
     "inputs": [
      "TAP_R",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転",
     "inputs": [
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、左回転",
     "inputs": [
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←、←、左回転",
     "inputs": [
      "TAP_L",
      "TAP_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "左回転、←長押し、→",
     "inputs": [
      "ROT_CCW",
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "左",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、左回転",
     "inputs": [
      "DAS_L",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       2
      ],
      [
       1,
       0
      ],
      [
       1,
       1
      ],
      [
       1,
       2
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 7,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、左回転、左回転",
     "inputs": [
      "DAS_R",
      "ROT_CCW",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 6,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "→長押し、左回転、左回転、←",
     "inputs": [
      "DAS_R",
      "ROT_CCW",
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 5,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転、→",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 4,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 3,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転、←",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 2,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転、←、←",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW",
      "TAP_L",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 1,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転、←長押し、→",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW",
      "DAS_L",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "180",
     "leftmost_col": 0,
     "bbox": [
      3,
      2
     ],
     "inputs_jp": "左回転、左回転、←長押し",
     "inputs": [
      "ROT_CCW",
      "ROT_CCW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       1,
       1
      ],
      [
       2,
       1
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 8,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→長押し",
     "inputs": [
      "ROT_CW",
      "DAS_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 7,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→長押し、←",
     "inputs": [
      "ROT_CW",
      "DAS_R",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 6,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、→",
     "inputs": [
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 5,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転",
     "inputs": [
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 4,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、←",
     "inputs": [
      "ROT_CW",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 3,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、←、←",
     "inputs": [
      "ROT_CW",
      "TAP_L",
      "TAP_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 2,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転、→",
     "inputs": [
      "DAS_L",
      "ROT_CW",
      "TAP_R"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 1,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "←長押し、右回転",
     "inputs": [
      "DAS_L",
      "ROT_CW"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    },
    {
     "orient": "右",
     "leftmost_col": 0,
     "bbox": [
      2,
      3
     ],
     "inputs_jp": "右回転、←長押し",
     "inputs": [
      "ROT_CW",
      "DAS_L"
     ],
     "shape": [
      [
       0,
       0
      ],
      [
       0,
       1
      ],
      [
       0,
       2
      ],
      [
       1,
       0
      ]
     ]
    }
   ],
   "notes": [
    {
     "comment": "LミノはJミノの左右反転として生成（入力も左右・回転を反転）。サイト版の独自表現が必要なら『Lミノ最適化』fumenを提供してください。"
    }
   ],
   "derived_from": "J(左右反転)"
  }
 }
};
  // ---- v81 データ修正（上の収録データを読み込み時に直す） ----
  // 実エンジンで全配置を総当たり検算した結果、162件中8件が別の配置と同じ着地になり、8配置が欠落していた。
  //  (1) Jミノ「右」向き・左端列0/1: 入力が左右逆（→長押し）で、右端(列8)と同じ着地になっていた。
  //  (2) Lミノ: Jの左右反転から機械生成した際に列が1つずれ、34件中6件が重複・6配置が欠落していた。
  //      J/L/T は各向きの占有幅と出現位置が同じなので最少入力は共通。T の表（重複0・全件最少と検算済み）
  //      の入力を L に写す。shape は L の向き別の形（既存データの形はそのまま正しい）を使う。
  (function () {
    var P = window.TT_FINESSE.pieces;
    function setInputs(piece, orient, col, inputs, jp) {
      var pls = (P[piece] && P[piece].placements) || [];
      for (var i = 0; i < pls.length; i++) {
        if (pls[i].orient === orient && pls[i].leftmost_col === col) { pls[i].inputs = inputs; pls[i].inputs_jp = jp; return; }
      }
    }
    setInputs("J", "右", 0, ["ROT_CW", "DAS_L"], "右回転、←長押し");
    setInputs("J", "右", 1, ["DAS_L", "ROT_CW"], "←長押し、右回転");
    if (P.L && P.T && P.L.placements && P.T.placements) {
      var shapeByOrient = {};
      P.L.placements.forEach(function (pl) { if (!shapeByOrient[pl.orient]) shapeByOrient[pl.orient] = pl.shape; });
      P.L.placements = P.T.placements.map(function (pl) {
        return {
          orient: pl.orient, leftmost_col: pl.leftmost_col, bbox: pl.bbox.slice(),
          inputs_jp: pl.inputs_jp, inputs: pl.inputs.slice(),
          shape: shapeByOrient[pl.orient] || pl.shape,
        };
      });
      P.L.notes = [{ comment: "Lミノの入力表はTミノと共通（J/L/Tは各向きの占有幅・出現位置が同じため最少入力が一致）。v81で差し替え。" }];
      P.L.derived_from = "T(入力表を共用)";
    }
  })();
  // メタ情報（実装判定は pieces のキー＝収録済み全ミノから自動）
  window.TT_FINESSE.meta = {
    version: "v81",
    note: "←/→の押下1回=1アクション（DAS長押しも1回）。回転1回=1アクション。ハードドロップは数えない。inputs_jpがサイト原文(権威)。",
  };
})();
