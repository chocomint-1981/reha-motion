/**
 * MediaPipe Tasks Vision FaceLandmarker ラッパー
 * - すべてオンデバイス処理（映像の外部送信なし）
 * - outputFaceBlendshapes: true で表情ブレンドシェイプを取得
 * - iPad Safari 安定化のため float16 モデル＋ GPU→CPU フォールバックを使用
 */

const MEDIAPIPE_VERSION = '0.10.18';
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// 標準 FaceMesh 唇インデックス（輪郭描画用）
export const MOUTH_OUTER_LOOP = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185
];
export const MOUTH_INNER_LOOP = [
  78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191
];

const SMOOTH_BLENDSHAPES = [
  'jawOpen',
  'mouthPucker',
  'mouthFunnel',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthClose',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight'
];

export class FaceDetector {
  constructor() {
    this.landmarker = null;
    this.initPromise = null;
    this.delegateUsed = null;

    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastFace = null;
    this.smoothedBlendshapes = new Map();
  }

  isReady() {
    return Boolean(this.landmarker);
  }

  async init(onProgress) {
    if (this.landmarker) return this.landmarker;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        onProgress?.('顔認識AIライブラリを読み込んでいます…');
        const visionModule = await import(VISION_BUNDLE_URL);
        const { FilesetResolver, FaceLandmarker } = visionModule;

        onProgress?.('顔認識AIモデルを準備しています…');
        const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

        const commonOptions = {
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        };

        // GPU デリゲートを優先し、失敗時は CPU へフォールバック（iPad Safari 対策）
        try {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: FACE_MODEL_URL,
              delegate: 'GPU'
            }
          });
          this.delegateUsed = 'GPU';
        } catch (gpuError) {
          console.warn('FaceLandmarker GPU delegate の初期化に失敗したため CPU に切り替えます:', gpuError);
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: FACE_MODEL_URL,
              delegate: 'CPU'
            }
          });
          this.delegateUsed = 'CPU';
        }

        return this.landmarker;
      } catch (rawErr) {
        this.initPromise = null;
        const err = new Error('顔認識AIモデルの読み込みに失敗しました。');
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
      return this.lastFace;
    }

    if (videoElement.currentTime === this.lastVideoTime) {
      return this.lastFace;
    }

    this.lastVideoTime = videoElement.currentTime;
    const ts = Math.max(nowMs, this.lastTimestamp + 1);
    this.lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(videoElement, ts);
    } catch (err) {
      console.warn('FaceLandmarker detectForVideo でエラーが発生しました:', err);
      return this.lastFace;
    }

    const rawLandmarks = result?.faceLandmarks?.[0] || null;
    const rawCategories = result?.faceBlendshapes?.[0]?.categories || null;

    if (!rawLandmarks) {
      this.smoothedBlendshapes.clear();
      this.lastFace = null;
      return null;
    }

    const blendshapes = {};
    if (rawCategories) {
      for (const cat of rawCategories) {
        if (!cat?.categoryName) continue;
        blendshapes[cat.categoryName] = typeof cat.score === 'number' ? cat.score : 0;
      }
    }

    const alpha = 0.5;
    for (const key of SMOOTH_BLENDSHAPES) {
      const value = blendshapes[key] ?? 0;
      if (this.smoothedBlendshapes.has(key)) {
        const prev = this.smoothedBlendshapes.get(key);
        const smoothed = prev + (value - prev) * alpha;
        this.smoothedBlendshapes.set(key, smoothed);
        blendshapes[key] = smoothed;
      } else {
        this.smoothedBlendshapes.set(key, value);
        blendshapes[key] = value;
      }
    }

    const landmarks = rawLandmarks.map((pt) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z ?? 0
    }));

    this.lastFace = {
      detected: true,
      landmarks,
      blendshapes
    };
    return this.lastFace;
  }

  resetTracking() {
    this.lastVideoTime = -1;
    this.lastFace = null;
    this.smoothedBlendshapes.clear();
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
