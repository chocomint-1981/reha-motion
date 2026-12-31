import { BalloonTouchGame } from '../games/balloonTouch/BalloonTouchGame.js?v=0.4.0';
import { TrunkBalanceGame } from '../games/trunkBalance/TrunkBalanceGame.js?v=0.4.0';
import { SitToStandGame } from '../games/sitToStand/SitToStandGame.js?v=0.4.0';
import { FingerTrainingGame } from '../games/fingerTraining/FingerTrainingGame.js?v=0.4.0';
import { OralExerciseGame } from '../games/oralExercise/OralExerciseGame.js?v=0.4.0';

/**
 * 拡張可能なゲームカタログ
 * 今後の Phase でゲームを追加する際は、ここに対象の定義と createGame() を追加する
 */
export const GAME_CATALOG = [
  {
    id: 'balloon-touch',
    title: '風船タッチ',
    subtitle: 'うかぶ風船に手を伸ばしてタッチしよう',
    icon: '🎈',
    status: 'ready',
    visionModel: 'pose',
    defaultSettings: {
      duration: 30,
      handMode: 'both',
      spawnHeight: 'standard'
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
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'both', label: '両手', sub: '右手と左手' },
          { value: 'right', label: '右手のみ', sub: '右手首でタッチ' },
          { value: 'left', label: '左手のみ', sub: '左手首でタッチ' }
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
    createGame: (context) => new BalloonTouchGame(context)
  },
  {
    id: 'trunk-balance',
    title: '体幹バランス',
    subtitle: '体を左右に傾けて果物をキャッチしよう',
    icon: '⚖️',
    status: 'ready',
    visionModel: 'pose',
    defaultSettings: {
      duration: 30,
      obstacles: true,
      difficulty: 'easy'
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
        key: 'obstacles',
        label: 'お邪魔アイテム',
        options: [
          { value: true, label: 'オン', sub: 'イガグリ（-10点）あり' },
          { value: false, label: 'オフ', sub: '果物だけ落ちてくる' }
        ]
      },
      {
        key: 'difficulty',
        label: '難易度',
        options: [
          { value: 'easy', label: 'やさしい', sub: '果物がゆっくり落ちてくる' },
          { value: 'hard', label: 'むずかしい', sub: '果物が少し速く落ちてくる' }
        ]
      }
    ],
    createGame: (context) => new TrunkBalanceGame(context)
  },
  {
    id: 'sit-to-stand',
    title: '立ち上がりチャレンジ',
    subtitle: '椅子からの立ち座りで足腰をきたえよう',
    icon: '🪑',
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
    id: 'finger-training',
    title: '手指トレーニング',
    subtitle: 'グーパーと指先つまみで脳と手を活性化しよう',
    icon: '✋',
    status: 'ready',
    visionModel: 'hand',
    defaultSettings: {
      duration: 30,
      handMode: 'right',
      mode: 'mix'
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
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'right', label: '右手', sub: '右手で挑戦' },
          { value: 'left', label: '左手', sub: '左手で挑戦' },
          { value: 'both', label: '両手', sub: '両手で同時に挑戦' }
        ]
      },
      {
        key: 'mode',
        label: 'モード',
        options: [
          { value: 'gu_pa', label: 'グーパーのみ', sub: 'パー（10点）・グー（10点）' },
          { value: 'pinch', label: '指先つまみのみ', sub: '親指と輪を作る（30点）' },
          { value: 'mix', label: 'ミックス', sub: 'グーパー＋つまみ' }
        ]
      }
    ],
    createGame: (context) => new FingerTrainingGame(context)
  },
  {
    id: 'oral-exercise',
    title: 'お口の体操バルーン',
    subtitle: '「あ・う・い」のお口で風船を大きく膨らませて割ろう',
    icon: '😊',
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
          { value: 'easy', label: 'やさしめ', sub: '無理なく膨らみやすい' },
          { value: 'normal', label: 'ふつう', sub: 'しっかり動かして高得点' }
        ]
      }
    ],
    createGame: (context) => new OralExerciseGame(context)
  }
];

export function getGameById(id) {
  return GAME_CATALOG.find((game) => game.id === id) || null;
}
