import { BalloonTouchGame } from '../games/balloonTouch/BalloonTouchGame.js';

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
    subtitle: '体を左右に傾けてバランスを保とう',
    icon: '⚖️',
    status: 'coming_soon'
  },
  {
    id: 'sit-to-stand',
    title: '立ち上がりチャレンジ',
    subtitle: '椅子からの立ち座りで足腰をきたえよう',
    icon: '🪑',
    status: 'coming_soon'
  },
  {
    id: 'finger-training',
    title: '手指トレーニング',
    subtitle: '指先の開閉やグーパー運動で脳活しよう',
    icon: '✋',
    status: 'coming_soon'
  },
  {
    id: 'oral-exercise',
    title: 'お口の体操',
    subtitle: 'お口を大きく動かして嚥下・発声ケア',
    icon: '😊',
    status: 'coming_soon'
  }
];

export function getGameById(id) {
  return GAME_CATALOG.find((game) => game.id === id) || null;
}
