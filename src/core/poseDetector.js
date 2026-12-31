/**
 * MediaPipe Tasks Vision PoseLandmarker ラッパー
 * - すべてオンデバイス処理（映像の外部送信なし）
 * - iPad Safari 安定化のため lite モデル＋ GPU→CPU フォールバックを使用
 */

const MEDIAPIPE_VERSION = '0.10.18';
const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
const WASM_BASE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export const LANDMARKS = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28
};

const SMOOTH_INDICES = [
  LANDMARKS.NOSE,
  LANDMARKS.LEFT_EAR,
  LANDMARKS.RIGHT_EAR,
  LANDMARKS.LEFT_SHOULDER,
  LANDMARKS.RIGHT_SHOULDER,
  LANDMARKS.LEFT_ELBOW,
  LANDMARKS.RIGHT_ELBOW,
  LANDMARKS.LEFT_WRIST,
  LANDMARKS.RIGHT_WRIST,
  LANDMARKS.LEFT_HIP,
  LANDMARKS.RIGHT_HIP,
  LANDMARKS.LEFT_KNEE,
  LANDMARKS.RIGHT_KNEE,
  LANDMARKS.LEFT_ANKLE,
  LANDMARKS.RIGHT_ANKLE
];

export class PoseDetector {
  constructor() {
    this.landmarker = null;
    this.initPromise = null;
    this.delegateUsed = null;

    this.lastVideoTime = -1;
    this.lastTimestamp = 0;
    this.lastLandmarks = null;
    this.smoothedMap = new Map();
    this.lastSeenMap = new Map();
  }

  isReady() {
    return Boolean(this.landmarker);
  }

  async init(onProgress) {
    if (this.landmarker) return this.landmarker;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        onProgress?.('AI姿勢検出ライブラリを読み込んでいます…');
        const visionModule = await import(VISION_BUNDLE_URL);
        const { FilesetResolver, PoseLandmarker } = visionModule;

        onProgress?.('AIモデルを準備しています…');
        const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

        const commonOptions = {
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        };

        // GPU デリゲートを優先し、失敗時は CPU へフォールバック（iPad Safari 対策）
        try {
          this.landmarker = await PoseLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'GPU'
            }
          });
          this.delegateUsed = 'GPU';
        } catch (gpuError) {
          console.warn('GPU delegate の初期化に失敗したため CPU に切り替えます:', gpuError);
          this.landmarker = await PoseLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: {
              modelAssetPath: MODEL_ASSET_URL,
              delegate: 'CPU'
            }
          });
          this.delegateUsed = 'CPU';
        }

        return this.landmarker;
      } catch (rawErr) {
        this.initPromise = null;
        const err = new Error('姿勢検出AIモデルの読み込みに失敗しました。');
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
      return this.lastLandmarks;
    }

    if (videoElement.currentTime === this.lastVideoTime) {
      return this.lastLandmarks;
    }

    this.lastVideoTime = videoElement.currentTime;
    const ts = Math.max(nowMs, this.lastTimestamp + 1);
    this.lastTimestamp = ts;

    let result;
    try {
      result = this.landmarker.detectForVideo(videoElement, ts);
    } catch (err) {
      console.warn('detectForVideo でエラーが発生しました:', err);
      return this.lastLandmarks;
    }

    const raw = result?.landmarks?.[0] || null;
    if (!raw) {
      // 一定時間見えなくなったランドマークの平滑化履歴をリセット
      for (const idx of SMOOTH_INDICES) {
        const lastSeen = this.lastSeenMap.get(idx) ?? 0;
        if (nowMs - lastSeen > 300) {
          this.smoothedMap.delete(idx);
        }
      }
      this.lastLandmarks = null;
      return null;
    }

    const alpha = 0.45;
    const output = raw.map((pt) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z ?? 0,
      visibility: pt.visibility ?? 1
    }));

    for (const idx of SMOOTH_INDICES) {
      const pt = output[idx];
      if (!pt || pt.visibility < 0.35) {
        const lastSeen = this.lastSeenMap.get(idx) ?? 0;
        if (nowMs - lastSeen > 300) {
          this.smoothedMap.delete(idx);
        }
        continue;
      }

      const prev = this.smoothedMap.get(idx);
      const lastSeen = this.lastSeenMap.get(idx) ?? 0;
      if (prev && nowMs - lastSeen <= 300) {
        const smoothed = {
          x: prev.x + (pt.x - prev.x) * alpha,
          y: prev.y + (pt.y - prev.y) * alpha,
          z: prev.z + (pt.z - prev.z) * alpha,
          visibility: pt.visibility
        };
        this.smoothedMap.set(idx, smoothed);
        output[idx] = smoothed;
      } else {
        this.smoothedMap.set(idx, { ...pt });
      }
      this.lastSeenMap.set(idx, nowMs);
    }

    this.lastLandmarks = output;
    return output;
  }

  resetTracking() {
    this.lastVideoTime = -1;
    this.lastLandmarks = null;
    this.smoothedMap.clear();
    this.lastSeenMap.clear();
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
