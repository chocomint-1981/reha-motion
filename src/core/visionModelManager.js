import { PoseDetector } from './poseDetector.js?v=1.0.13';
import { HandDetector } from './handDetector.js?v=1.0.13';
import { FaceDetector } from './faceDetector.js?v=1.0.13';

/**
 * AI ビジョンモデル切り替えマネージャー
 * - iPad Safari でのメモリ不足を防ぐため、常に1種類のモデルのみをメモリ上に保持する
 * - モデル切り替え時は必ず使用していないモデルを close()（dispose）して解放してから次をロードする
 */
export class VisionModelManager {
  constructor() {
    this.activeType = null; // 'pose' | 'hand' | 'face' | null
    this.activeDetector = null;
    this.loadSeq = 0;
  }

  getActiveType() {
    return this.activeType;
  }

  async acquire(modelType, onProgress) {
    if (modelType !== 'pose' && modelType !== 'hand' && modelType !== 'face') {
      throw new Error(`未対応のモデル種別です: ${modelType}`);
    }

    // すでに同じモデルが準備済みならそのまま再利用
    if (this.activeType === modelType && this.activeDetector?.isReady?.()) {
      this.activeDetector.resetTracking();
      return this.activeDetector;
    }

    const mySeq = ++this.loadSeq;

    // 別のモデルがロード中・保持中なら必ず close() して解放
    if (this.activeDetector) {
      onProgress?.('前のAIモデルを解放しています…');
      this._disposeCurrent();
      // iPad Safari で WebGL/WASM バッファが解放されるのをわずかに待つ
      await new Promise((resolve) => window.setTimeout(resolve, 35));
      if (mySeq !== this.loadSeq) return null;
    }

    let detector;
    if (modelType === 'hand') {
      detector = new HandDetector();
    } else if (modelType === 'face') {
      detector = new FaceDetector();
    } else {
      detector = new PoseDetector();
    }
    this.activeType = modelType;
    this.activeDetector = detector;

    try {
      await detector.init(onProgress);
    } catch (err) {
      if (mySeq === this.loadSeq && this.activeDetector === detector) {
        this._disposeCurrent();
      } else {
        detector.dispose();
      }
      throw err;
    }

    // ロード中に中断・別モデル要求が発生していたら即座に解放する
    if (mySeq !== this.loadSeq) {
      detector.dispose();
      return null;
    }

    return detector;
  }

  detect(videoElement, nowMs) {
    if (!this.activeDetector) return null;
    return this.activeDetector.detect(videoElement, nowMs);
  }

  resetTracking() {
    this.activeDetector?.resetTracking?.();
  }

  _disposeCurrent() {
    if (this.activeDetector) {
      try {
        this.activeDetector.dispose();
      } catch {
        // 既に解放済みの場合は無視
      }
      this.activeDetector = null;
    }
    this.activeType = null;
  }

  releaseAll() {
    this.loadSeq += 1;
    this._disposeCurrent();
  }
}
