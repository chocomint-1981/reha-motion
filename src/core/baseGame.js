/**
 * 全ミニゲーム共通の基底クラス
 * 今後の Phase で追加するゲーム（体幹バランス、立ち上がり、手指、お口）もこの契約に従う
 */
export class BaseGame {
  constructor({ settings, audioManager, onScoreChange, onScorePopup, onGameOver }) {
    this.settings = settings || {};
    this.audioManager = audioManager;
    this.onScoreChange = onScoreChange || (() => {});
    this.onScorePopup = onScorePopup || (() => {});
    this.onGameOver = onGameOver || (() => {});
  }

  /**
   * このゲームが必要とする AI モデル種別（'pose' | 'hand' | 'face'）
   */
  getRequiredModel() {
    return 'pose';
  }

  /**
   * マウス操作デバッグモード中にキャンバスをクリックしたときのフック
   */
  onDebugClick(_inputState, _viewport) {}

  /** @param {{ width: number, height: number, topHudHeight: number }} _viewport */
  init(_viewport) {}

  /** @param {{ width: number, height: number, topHudHeight: number }} _viewport */
  onResize(_viewport) {}

  /**
   * プレイ中の更新処理
   * @param {number} _dt 経過秒
   * @param {object} _inputState { hands: { left, right }, poseLandmarks, isDebugMouse, now }
   * @param {object} _viewport
   */
  update(_dt, _inputState, _viewport) {}

  /**
   * プレイ中の Canvas 描画処理
   * @param {CanvasRenderingContext2D} _ctx
   * @param {object} _inputState
   * @param {object} _viewport
   */
  render(_ctx, _inputState, _viewport) {}

  /**
   * カウントダウン前に基準姿勢の登録（キャリブレーション）が必要か
   */
  needsCalibration() {
    return false;
  }

  /**
   * キャリブレーション画面の文言設定
   */
  getCalibrationConfig() {
    return {
      buttonText: '基準を登録',
      hint: ''
    };
  }

  /**
   * 基準姿勢登録の実行
   * @returns {{ ok: boolean, message?: string }}
   */
  calibrate(_inputState, _viewport) {
    return { ok: true };
  }

  /**
   * キャリブレーション中の Canvas 描画フック
   */
  renderCalibrationOverlay(_ctx, _inputState, _viewport) {}

  /**
   * カウントダウン中の毎フレーム更新フック（例: 中央位置サンプル収集）
   */
  onCountdownFrame(_dt, _inputState, _viewport) {}

  /**
   * カウントダウン上部の案内文（null ならエンジン既定文言を使用）
   */
  getCountdownHint(_isDebugMouse) {
    return null;
  }

  /**
   * カウントダウン中も手のカーソル等をテスト表示するためのフック
   */
  renderCountdownOverlay(_ctx, _inputState, _viewport) {}

  /**
   * 終了時にリザルト画面へ渡す集計結果
   */
  getResult(aborted = false) {
    return {
      score: 0,
      count: 0,
      countLabel: '回数',
      breakdown: [],
      aborted
    };
  }

  destroy() {}
}
