import { MoleWhackGame } from '../games/moleWhack/MoleWhackGame.js?v=1.0.13';
import { SkyFlightGame } from '../games/skyFlight/SkyFlightGame.js?v=1.0.13';
import { SitToStandGame } from '../games/sitToStand/SitToStandGame.js?v=1.0.13';
import { PlateTowerGame } from '../games/plateTower/PlateTowerGame.js?v=1.0.13';
import { SuikaMergeGame } from '../games/suikaMerge/SuikaMergeGame.js?v=1.0.13';
import { MouthShooterGame } from '../games/mouthShooter/MouthShooterGame.js?v=1.0.13';

/**
 * 拡張可能なゲームカタログ
 * 今後の Phase でゲームを追加する際は、ここに対象の定義と createGame() を追加する
 */
export const GAME_CATALOG = [
  {
    id: 'mole-whack',
    title: 'もぐら＆ワニたたき',
    subtitle: 'モグラはパー✋、ワニはグー👊で叩いて高得点！',
    icon: '🔨',
    status: 'ready',
    visionModel: 'hand',
    defaultSettings: {
      duration: 30,
      handMode: 'both',
      spawnHeight: 'standard',
      gridSize: 3
    },
    settingsSchema: [
      {
        key: 'duration',
        label: '制限時間',
        options: [
          { value: 30, label: '30秒', sub: 'おためし・軽め' },
          { value: 60, label: '60秒', sub: 'しっかり運動' }
        ]
      },
      {
        key: 'gridSize',
        label: 'マスの数',
        options: [
          { value: 3, label: '3×3（9マス）', sub: '大きくて見やすい定番' },
          { value: 5, label: '5×5（25マス）', sub: 'いっぱい出てくる挑戦' }
        ]
      },
      {
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'both', label: '両手', sub: '右手と左手' },
          { value: 'right', label: '右手のみ', sub: '右手で叩く' },
          { value: 'left', label: '左手のみ', sub: '左手で叩く' }
        ]
      },
      {
        key: 'spawnHeight',
        label: '出現範囲（高さ）',
        options: [
          { value: 'low', label: '低め', sub: '胸〜お腹のあたり' },
          { value: 'standard', label: '標準', sub: '顔〜胸のあたり' },
          { value: 'high', label: '高め', sub: '頭上〜肩のあたり' }
        ]
      }
    ],
    createGame: (context) => new MoleWhackGame(context)
  },
  {
    id: 'sky-flight',
    title: '大空フライト',
    subtitle: '体を上下左右に動かして山間の大空をリングくぐり！',
    icon: '✈️',
    status: 'ready',
    visionModel: 'pose',
    defaultSettings: {
      duration: 0,
      course: 'short',
      craft: 'glider'
    },
    settingsSchema: [
      {
        key: 'course',
        label: 'コース',
        options: [
          { value: 'short', label: '短いコース', sub: 'のんびり渓谷（障害物少なめ）' },
          { value: 'long', label: '長いコース', sub: '大空チャレンジ（障害物多め）' }
        ]
      },
      {
        key: 'craft',
        label: '乗るもの（操作モード）',
        options: [
          { value: 'glider', label: 'グライダー', sub: 'やさしい（小さな動きで安定）' },
          { value: 'paper', label: '紙ひこうき', sub: 'しっかり（左右1.3倍・前後1.0倍）' },
          { value: 'bird', label: 'あおどり', sub: '羽ばたき（両腕パタパタで上昇）' }
        ]
      }
    ],
    createGame: (context) => new SkyFlightGame(context)
  },
  {
    id: 'sit-to-stand',
    title: 'ロケット立ち上がり',
    subtitle: '立ち上がる高さと勢いでロケットを宇宙へ飛ばそう！',
    icon: '🚀',
    status: 'ready',
    visionModel: 'pose',
    defaultSettings: {
      duration: 15,
      targetHeight: 'standard'
    },
    settingsSchema: [
      {
        key: 'duration',
        label: '制限時間',
        options: [
          { value: 15, label: '15秒', sub: 'おためし・軽め' },
          { value: 30, label: '30秒', sub: 'しっかり運動' }
        ]
      },
      {
        key: 'targetHeight',
        label: '目標の高さ',
        options: [
          { value: 'low', label: '低め', sub: '無理なく軽めの立ち上がり' },
          { value: 'standard', label: '標準', sub: 'いつもの立ち上がり目安' },
          { value: 'high', label: '高め', sub: 'しっかり伸びるチャレンジ' }
        ]
      }
    ],
    createGame: (context) => new SitToStandGame(context)
  },
  {
    id: 'plate-tower',
    title: 'お皿つみあげタワー',
    subtitle: '横・斜め・橋渡しもOK！物理演算でお皿の上に積み上げよう',
    icon: '🍽️',
    status: 'ready',
    visionModel: 'hand',
    defaultSettings: {
      duration: 0,
      handMode: 'right',
      mode: 'mix',
      pinchFinger: 'any',
      stability: 'easy'
    },
    settingsSchema: [
      {
        key: 'duration',
        label: '制限時間',
        options: [
          { value: 0, label: 'なし', sub: '崩れるまで挑戦' },
          { value: 60, label: '60秒', sub: '時間内でチャレンジ' }
        ]
      },
      {
        key: 'stability',
        label: '崩れやすさ',
        options: [
          { value: 'easy', label: 'やさしめ', sub: '跳ねにくく安定' },
          { value: 'normal', label: 'ふつう', sub: '慎重にバランス調整' }
        ]
      },
      {
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'right', label: '右手', sub: '右トレイから運ぶ' },
          { value: 'left', label: '左手', sub: '左トレイから運ぶ' },
          { value: 'both', label: '両手', sub: '左右交互に挑戦' }
        ]
      },
      {
        key: 'mode',
        label: 'モード',
        options: [
          { value: 'mix', label: 'ミックス', sub: '大きい＋小さい食材' },
          { value: 'gu_pa', label: 'グーパーのみ', sub: '大きい食材だけ' },
          { value: 'pinch', label: '指先つまみのみ', sub: '小さい食材だけ' }
        ]
      },
      {
        key: 'pinchFinger',
        label: 'つまむ指（小さい食材）',
        options: [
          { value: 'any', label: 'どの指でもOK', sub: '遊びやすさ重視' },
          { value: 'index', label: '人差し指のみ', sub: '親指と人差し指' },
          { value: 'random', label: 'ランダム指定', sub: '各指で+10点ボーナス' }
        ]
      }
    ],
    createGame: (context) => new PlateTowerGame(context)
  },
  {
    id: 'suika-merge',
    title: 'スイカづくりドロップ',
    subtitle: '果物をつまんで落として合体！大きなスイカを作ろう',
    icon: '🍉',
    status: 'ready',
    visionModel: 'hand',
    defaultSettings: {
      suikaMode: 'endless',
      handMode: 'right',
      pinchFinger: 'any',
      boxSize: 'wide'
    },
    settingsSchema: [
      {
        key: 'suikaMode',
        label: 'ゲームモード',
        options: [
          { value: 'endless', label: '無限モード', sub: 'あふれるまで挑戦（得点）' },
          { value: 'suika_race', label: 'スイカができるまで', sub: '完成タイムに挑戦（時間）' },
          { value: 'time_150', label: '150秒アタック', sub: '2分半でハイスコア（得点）' }
        ]
      },
      {
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'right', label: '右手', sub: '箱をやや左に配置' },
          { value: 'left', label: '左手', sub: '箱をやや右に配置' },
          { value: 'both', label: '両手', sub: '左右どちらでもOK' }
        ]
      },
      {
        key: 'pinchFinger',
        label: 'つまむ指',
        options: [
          { value: 'any', label: 'どの指でもOK', sub: '遊びやすさ重視' },
          { value: 'index', label: '人差し指のみ', sub: '親指と人差し指' },
          { value: 'random', label: 'ランダム指定', sub: '各指で+10点ボーナス' }
        ]
      },
      {
        key: 'boxSize',
        label: '箱の広さ',
        options: [
          { value: 'wide', label: '広め（やさしめ）', sub: '余裕があって育てやすい' },
          { value: 'normal', label: 'ふつう', sub: 'しっかり考えて配置' }
        ]
      }
    ],
    createGame: (context) => new SuikaMergeGame(context)
  },
  {
    id: 'mouth-shooter',
    title: 'お口シューティング',
    subtitle: '顔で狙って「う」で吹き矢、「あ」で大砲、「い」で2倍フィーバー！',
    icon: '🎯',
    status: 'ready',
    visionModel: 'face',
    defaultSettings: {
      duration: 30,
      strictness: 'easy'
    },
    settingsSchema: [
      {
        key: 'duration',
        label: '制限時間',
        options: [
          { value: 30, label: '30秒', sub: 'おためし・軽め' },
          { value: 60, label: '60秒', sub: 'しっかり運動' }
        ]
      },
      {
        key: 'strictness',
        label: '判定の厳しさ',
        options: [
          { value: 'easy', label: 'やさしめ', sub: '小さな動きでも反応' },
          { value: 'normal', label: 'ふつう', sub: 'しっかり動かして発射' }
        ]
      }
    ],
    createGame: (context) => new MouthShooterGame(context)
  }
];

export function getGameById(id) {
  return GAME_CATALOG.find((game) => game.id === id) || null;
}
