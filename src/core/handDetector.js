/**
 * MediaPipe Tasks Vision HandLandmarker ラッパー
 * - すべてオンデバイス処理（映像の外部送信なし）
 * - iPad Safari 安定化のため float16 モデル＋ GPU→CPU フォールバックを使用
 */

const MEDIAPIPE_VERSION = '0.10.18';
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const HAND_LANDMARKS = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20
};

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

export class HandDetector {
  constructor() {
    this.landmarker = null;
    this.initPromise = null;
    this.delegateUsed = null;

    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastHands = [];
  }

  isReady() {
    return Boolean(this.landmarker);
  }

  async init(onProgress) {
    if (this.landmarker) return this.landmarker;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        onProgress?.('手指認識AIライブラリを読み込んでいます…');
        const visionModule = await import(VISION_BUNDLE_URL);
        const { FilesetResolver, HandLandmarker } = visionModule;

        onProgress?.('手指認識AIモデルを準備しています…');
        const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

        const commonOptions = {
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        };

        // GPU デリゲートを優先し、失敗時は CPU へフォールバック（iPad Safari 対策）
        try {
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: HAND_MODEL_URL,
              delegate: 'GPU'
            }
          });
          this.delegateUsed = 'GPU';
        } catch (gpuError) {
          console.warn('HandLandmarker GPU delegate の初期化に失敗したため CPU に切り替えます:', gpuError);
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: HAND_MODEL_URL,
              delegate: 'CPU'
            }
          });
          this.delegateUsed = 'CPU';
        }

        return this.landmarker;
      } catch (rawErr) {
        this.initPromise = null;
        const err = new Error('手指認識AIモデルの読み込みに失敗しました。');
        err.userDetail =
          'インターネット接続をご確認のうえ再試行してください。\n（初回のみモデル取得のため通信が必要です。映像データは一切送信されません。）';
        err.cause = rawErr;
        throw err;
      }
    })();

    return this.initPromise;
  }

  detect(videoElement, nowMs) {
    if (
      !this.landmarker ||
      !videoElement ||
      videoElement.readyState < 2 ||
      videoElement.videoWidth === 0
    ) {
      return this.lastHands;
    }

    if (videoElement.currentTime === this.lastVideoTime) {
      return this.lastHands;
    }

    this.lastVideoTime = videoElement.currentTime;
    const ts = Math.max(nowMs, this.lastTimestamp + 1);
    this.lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(videoElement, ts);
    } catch (err) {
      console.warn('HandLandmarker detectForVideo でエラーが発生しました:', err);
      return this.lastHands;
    }

    const rawHands = result?.landmarks || [];
    const handednessList = result?.handedness || [];

    const parsed = rawHands.map((landmarks, idx) => {
      const cat = handednessList[idx]?.[0];
      const rawName = cat?.categoryName || '';
      const score = cat?.score ?? 1;
      // 非鏡像の video フレームを渡しているため、MediaPipe 前提（鏡像入力）に合わせて左右を入れ替える
      // raw 'Left' = 実際の右手、raw 'Right' = 実際の左手
      const side = rawName === 'Left' ? 'right' : 'left';
      return {
        side,
        score,
        landmarks: landmarks.map((pt) => ({
          x: pt.x,
          y: pt.y,
          z: pt.z ?? 0
        }))
      };
    });

    this.lastHands = parsed;
    return parsed;
  }

  resetTracking() {
    this.lastVideoTime = -1;
    this.lastHands = [];
  }

  dispose() {
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // 既に解放済みの場合は無視
      }
      this.landmarker = null;
    }
    this.initPromise = null;
    this.delegateUsed = null;
    this.lastTimestamp = 0;
    this.resetTracking();
  }
}
