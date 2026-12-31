import { MoleWhackGame } from '../games/moleWhack/MoleWhackGame.js?v=1.0.0';
import { SkyFlightGame } from '../games/skyFlight/SkyFlightGame.js?v=1.0.0';
import { SitToStandGame } from '../games/sitToStand/SitToStandGame.js?v=1.0.0';
import { PlateTowerGame } from '../games/plateTower/PlateTowerGame.js?v=1.0.0';
import { BentoPackingGame } from '../games/bentoPacking/BentoPackingGame.js?v=1.0.0';
import { MoguMoguGame } from '../games/moguMogu/MoguMoguGame.js?v=1.0.0';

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
        label: '乗るもの',
        options: [
          { value: 'glider', label: 'グライダー', sub: '安定感のある翼' },
          { value: 'paper', label: '紙ひこうき', sub: '軽やかにスイスイ' },
          { value: 'bird', label: 'あおどり', sub: '羽ばたいて空を飛ぶ' }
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
    subtitle: 'グーとつまみで食材を運び、お皿の上にそっと積み上げよう',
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
    id: 'bento-packing',
    title: 'おべんとう箱つめ',
    subtitle: 'おかずをつかんで＆つまんで、お弁当箱をどんどん完成させよう',
    icon: '🍱',
    status: 'ready',
    visionModel: 'hand',
    defaultSettings: {
      duration: 60,
      handMode: 'right',
      mode: 'mix',
      pinchFinger: 'any'
    },
    settingsSchema: [
      {
        key: 'duration',
        label: '制限時間',
        options: [
          { value: 60, label: '60秒', sub: 'テンポよく挑戦' },
          { value: 90, label: '90秒', sub: 'たくさん作ろう' }
        ]
      },
      {
        key: 'handMode',
        label: '使用する手',
        options: [
          { value: 'right', label: '右手', sub: '右手でおかずを運ぶ' },
          { value: 'left', label: '左手', sub: '左手でおかずを運ぶ' },
          { value: 'both', label: '両手', sub: '左右のおかずを同時に' }
        ]
      },
      {
        key: 'mode',
        label: 'モード',
        options: [
          { value: 'mix', label: 'ミックス', sub: '大2枠＋小3枠' },
          { value: 'gu_pa', label: 'グーパーのみ', sub: '大4枠のみ' },
          { value: 'pinch', label: '指先つまみのみ', sub: '小6枠のみ' }
        ]
      },
      {
        key: 'pinchFinger',
        label: 'つまむ指（小さいおかず）',
        options: [
          { value: 'any', label: 'どの指でもOK', sub: '遊びやすさ重視' },
          { value: 'index', label: '人差し指のみ', sub: '親指と人差し指' },
          { value: 'random', label: 'ランダム指定', sub: '各指で+10点ボーナス' }
        ]
      }
    ],
    createGame: (context) => new BentoPackingGame(context)
  },
  {
    id: 'mogu-mogu',
    title: 'もぐもぐグルメ食堂',
    subtitle: 'あ〜ん・ふ〜っ・にっこりで楽しくお口の体操しよう',
    icon: '🍜',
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
          { value: 'normal', label: 'ふつう', sub: 'しっかり動かして高得点' }
        ]
      }
    ],
    createGame: (context) => new MoguMoguGame(context)
  }
];

export function getGameById(id) {
  return GAME_CATALOG.find((game) => game.id === id) || null;
}
