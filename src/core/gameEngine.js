import { LANDMARKS } from './poseDetector.js?v=1.0.13';

const COUNTDOWN_TOTAL_SEC = 3.7;

/**
 * ゲーム実行エンジン
 * - カメラ映像（鏡像）またはマウス操作デバッグ背景を Canvas に描画
 * - PoseLandmarker からの座標を鏡像 Canvas 座標へ変換
 * - ガイド枠＋「3・2・1・スタート！」のカウントダウン
 * - 制限時間管理・上部ポップアップ・中断／終了時の確実なクリーンアップ
 */
export class GameEngine {
  constructor({
    videoElement,
    canvasElement,
    hudTimeElement,
    hudTimeLabelElement,
    hudScoreElement,
    hudElement,
    popupLayerElement,
    statusOverlayElement,
    statusSpinnerElement,
    statusTextElement,
    statusDetailElement,
    statusActionsElement,
    calibrationOverlayElement,
    calibrationHintElement,
    calibrationButtonElement,
    debugToggleElement,
    debugBadgeElement,
    cameraManager,
    visionModelManager,
    audioManager,
    onComplete
  }) {
    this.video = videoElement;
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');

    this.hudTimeEl = hudTimeElement;
    this.hudTimeLabelEl = hudTimeLabelElement || hudTimeElement?.previousElementSibling || null;
    this.hudScoreEl = hudScoreElement;
    this.hudEl = hudElement;
    this.popupLayerEl = popupLayerElement;

    this.statusOverlayEl = statusOverlayElement;
    this.statusSpinnerEl = statusSpinnerElement;
    this.statusTextEl = statusTextElement;
    this.statusDetailEl = statusDetailElement;
    this.statusActionsEl = statusActionsElement;

    this.calibrationOverlayEl = calibrationOverlayElement;
    this.calibrationHintEl = calibrationHintElement;
    this.calibrationButtonEl = calibrationButtonElement;

    this.debugToggleEl = debugToggleElement;
    this.debugBadgeEl = debugBadgeElement;

    this.cameraManager = cameraManager;
    this.visionModelManager = visionModelManager;
    this.audioManager = audioManager;
    this.onComplete = onComplete;

    this.activeGame = null;
    this.activeGameDef = null;
    this.activeSettings = null;
    this.activeModelType = 'pose';

    this.rafId = null;
    this.sessionToken = 0;
    this.phase = 'idle'; // 'idle' | 'loading' | 'calibrating' | 'countdown' | 'playing' | 'error'
    this.isDebugMouse = false;
    this.hasCameraError = false;
    this.lastInputState = null;

    this.viewport = { width: 1024, height: 768, topHudHeight: 90 };
    this.countdownElapsed = 0;
    this.lastCountdownCue = null;
    this.remainingTime = 30;
    this.elapsedTime = 0;
    this.isEndless = false;
    this.lastDisplayedSec = -1;
    this.lastFrameTime = 0;

    this.pointer = { x: 0, y: 0, active: false, isDown: false };
    this.listenersAttached = false;

    this._handleResize = this._handleResize.bind(this);
    this._handlePointerMove = this._handlePointerMove.bind(this);
    this._handlePointerDown = this._handlePointerDown.bind(this);
    this._handlePointerUp = this._handlePointerUp.bind(this);
    this._handlePointerLeave = this._handlePointerLeave.bind(this);
    this._handleDebugToggle = this._handleDebugToggle.bind(this);
    this._tick = this._tick.bind(this);
  }

  _attachListeners() {
    if (this.listenersAttached) return;
    this.listenersAttached = true;

    window.addEventListener('resize', this._handleResize);
    window.addEventListener('orientationchange', this._handleResize);

    this.canvas.addEventListener('pointermove', this._handlePointerMove);
    this.canvas.addEventListener('pointerdown', this._handlePointerDown);
    this.canvas.addEventListener('pointerleave', this._handlePointerLeave);
    window.addEventListener('pointerup', this._handlePointerUp);
    window.addEventListener('pointercancel', this._handlePointerUp);

    this.debugToggleEl.addEventListener('change', this._handleDebugToggle);
  }

  _detachListeners() {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;

    window.removeEventListener('resize', this._handleResize);
    window.removeEventListener('orientationchange', this._handleResize);

    this.canvas.removeEventListener('pointermove', this._handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this._handlePointerDown);
    this.canvas.removeEventListener('pointerleave', this._handlePointerLeave);
    window.removeEventListener('pointerup', this._handlePointerUp);
    window.removeEventListener('pointercancel', this._handlePointerUp);

    this.debugToggleEl.removeEventListener('change', this._handleDebugToggle);
  }

  _handleResize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect?.width || window.innerWidth));
    const height = Math.max(240, Math.floor(rect?.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const hudHeight = this.hudEl?.getBoundingClientRect().height || 84;
    this.viewport = {
      width,
      height,
      topHudHeight: Math.max(82, Math.ceil(hudHeight) + 10)
    };

    if (!this.pointer.active) {
      this.pointer.x = width * 0.5;
      this.pointer.y = height * 0.55;
    }

    this.activeGame?.onResize(this.viewport);
  }

  _updatePointerFromEvent(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = event.clientX - rect.left;
    this.pointer.y = event.clientY - rect.top;
    this.pointer.active = true;
  }

  _handlePointerMove(event) {
    if (!this.isDebugMouse) return;
    this._updatePointerFromEvent(event);
  }

  _handlePointerDown(event) {
    if (!this.isDebugMouse) return;
    this.audioManager.unlock();
    this._updatePointerFromEvent(event);
    this.pointer.isDown = true;
    if (this.phase === 'playing') {
      this.activeGame?.onDebugClick?.(this.lastInputState, this.viewport);
    }
  }

  _handlePointerUp() {
    this.pointer.isDown = false;
  }

  _handlePointerLeave() {
    // 最後に動かした位置をそのまま残し、端でカーソルが消えないようにする
  }

  async _handleDebugToggle() {
    this.audioManager.unlock();
    this.audioManager.playUiTap();
    const wantsDebug = Boolean(this.debugToggleEl.checked);
    await this.setDebugMouseMode(wantsDebug);
  }

  async start(gameDef, settings, { useDebugMouse } = {}) {
    this.stop({ releaseModel: false });
    const token = ++this.sessionToken;

    this.activeGameDef = gameDef;
    this.activeSettings = { ...settings };
    this.hasCameraError = false;

    if (typeof useDebugMouse === 'boolean') {
      this.isDebugMouse = useDebugMouse;
    }
    this._syncDebugUI();

    this._attachListeners();
    this._handleResize();
    this._clearPopups();

    this.activeGame = gameDef.createGame({
      settings: this.activeSettings,
      audioManager: this.audioManager,
      onScoreChange: (score) => this._updateHudScore(score),
      onScorePopup: (popup) => this._showScorePopup(popup),
      onGameOver: (opts) => this._finishSession(opts)
    });
    this.activeGame.init(this.viewport);

    const rawDuration = Number(this.activeGame?.getDuration?.() ?? settings.duration);
    this.isEndless = Number.isFinite(rawDuration) && rawDuration === 0;
    this.remainingTime = this.isEndless ? 0 : rawDuration > 0 ? rawDuration : 30;
    this.elapsedTime = 0;
    this.lastDisplayedSec = -1;
    if (this.hudTimeLabelEl) {
      this.hudTimeLabelEl.textContent = this.isEndless ? 'けいか時間' : 'のこり時間';
    }
    this._updateHudScore(0);
    this._updateHudTime(this.remainingTime);

    if (this.isDebugMouse) {
      this._beginPrePlay();
      return;
    }

    await this._prepareCameraAndModel(token);
  }

  async retryCamera() {
    if (!this.activeGame || !this.activeGameDef) return;
    const token = ++this.sessionToken;
    this.isDebugMouse = false;
    this.hasCameraError = false;
    this._syncDebugUI();
    await this._prepareCameraAndModel(token);
  }

  async setDebugMouseMode(enabled) {
    this.isDebugMouse = Boolean(enabled);
    this._syncDebugUI();

    if (!this.activeGame || !this.activeGameDef) return;

    if (this.isDebugMouse) {
      // カメラを停止し、そのままカウントダウン／プレイ継続
      this.sessionToken += 1;
      this.cameraManager.stop();
      this.visionModelManager.resetTracking();
      this._hideOverlay();
      this.pointer.x = this.viewport.width * 0.5;
      this.pointer.y = this.viewport.height * 0.55;
      this.pointer.active = true;

      if (this.phase === 'loading' || this.phase === 'error' || this.phase === 'idle') {
        this._beginPrePlay();
      }
    } else {
      // デバッグ OFF 時: カメラ＋AIモデルを再度初期化して再開
      const token = ++this.sessionToken;
      await this._prepareCameraAndModel(token);
    }
  }

  _syncDebugUI() {
    this.debugToggleEl.checked = this.isDebugMouse;
    this.debugBadgeEl.classList.toggle('is-hidden', !this.isDebugMouse);
  }

  async _prepareCameraAndModel(token) {
    this.phase = 'loading';
    this._showLoading('カメラを準備しています…', 'ブラウザの許可ダイアログが表示されたら「許可」を押してください。');

    try {
      await this.cameraManager.start(this.video);
      if (token !== this.sessionToken) {
        this.cameraManager.stop();
        return;
      }

      // iPad Safari 対策: カメラ起動直後に AudioContext を再確認・復帰
      this.audioManager.unlock();

      const modelType =
        this.activeGameDef?.visionModel || this.activeGame?.getRequiredModel?.() || 'pose';
      this.activeModelType = modelType;

      this.visionModelManager.resetTracking();
      await this.visionModelManager.acquire(modelType, (message) => {
        if (token === this.sessionToken) {
          this._showLoading(message, '映像は端末内のみで処理され、外部送信・保存はされません。');
        }
      });

      if (token !== this.sessionToken) return;

      this.hasCameraError = false;
      this._hideOverlay();
      this._beginPrePlay();
    } catch (err) {
      if (token !== this.sessionToken) return;
      this.cameraManager.stop();
      this.hasCameraError = true;
      this.phase = 'error';
      this._showError(
        err?.message || 'カメラまたはAIモデルの準備に失敗しました。',
        err?.userDetail || '設定をご確認のうえ再試行してください。'
      );
      this._renderBackground(performance.now());
    }
  }

  _beginPrePlay() {
    if (this.activeGame?.needsCalibration?.()) {
      this._beginCalibration();
    } else {
      this._beginCountdown();
    }
  }

  _beginCalibration() {
    this._hideOverlay();
    this.phase = 'calibrating';
    const config = this.activeGame?.getCalibrationConfig?.() || {};

    if (this.calibrationHintEl) {
      this.calibrationHintEl.textContent = config.hint || '基準となる姿勢でボタンを押してください';
      this.calibrationHintEl.classList.remove('is-warning');
    }
    if (this.calibrationButtonEl) {
      this.calibrationButtonEl.textContent = config.buttonText || '基準を登録';
    }
    this.calibrationOverlayEl?.classList.remove('is-hidden');

    this.lastFrameTime = performance.now();
    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this._tick);
    }
  }

  triggerCalibration() {
    if (this.phase !== 'calibrating' || !this.activeGame) return;

    const result = this.activeGame.calibrate(this.lastInputState, this.viewport) || { ok: true };
    if (result.ok) {
      this.audioManager.playCalibrationConfirm();
      this._hideCalibration();
      this._beginCountdown();
      return;
    }

    this.audioManager.playUiTap();
    if (this.calibrationHintEl && result.message) {
      this.calibrationHintEl.textContent = result.message;
      this.calibrationHintEl.classList.add('is-warning');
    }
  }

  _hideCalibration() {
    this.calibrationOverlayEl?.classList.add('is-hidden');
    this.calibrationHintEl?.classList.remove('is-warning');
  }

  _beginCountdown() {
    this._hideOverlay();
    this._hideCalibration();
    this.phase = 'countdown';
    this.countdownElapsed = 0;
    this.lastCountdownCue = null;
    const rawDuration = Number(this.activeGame?.getDuration?.() ?? this.activeSettings.duration);
    this.isEndless = Number.isFinite(rawDuration) && rawDuration === 0;
    this.remainingTime = this.isEndless ? 0 : rawDuration > 0 ? rawDuration : 30;
    this.elapsedTime = 0;
    this.lastDisplayedSec = -1;
    if (this.hudTimeLabelEl) {
      this.hudTimeLabelEl.textContent = this.isEndless ? 'けいか時間' : 'のこり時間';
    }
    this._updateHudTime(this.isEndless ? 0 : this.remainingTime);
    this._updateHudScore(0);
    this.lastFrameTime = performance.now();

    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this._tick);
    }
  }

  _finishSession({ playFanfare = true } = {}) {
    if (this.phase !== 'playing') return;
    if (playFanfare) {
      this.audioManager.playFinishFanfare();
    }
    const result = this.activeGame?.getResult(false);
    const gameDef = this.activeGameDef;
    this.stop({ releaseModel: false });
    if (result) {
      this.onComplete?.(result, gameDef);
    }
  }

  abort() {
    if (!this.activeGame) return null;
    if (this.phase === 'calibrating' || this.phase === 'loading' || this.phase === 'error') {
      this.stop({ releaseModel: false });
      return null;
    }
    const result = this.activeGame.getResult(true);
    this.stop({ releaseModel: false });
    return result;
  }

  stop({ releaseModel = false } = {}) {
    this.sessionToken += 1;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.phase = 'idle';
    this.lastInputState = null;
    this.pointer.isDown = false;
    this._detachListeners();
    this._clearPopups();
    this._hideOverlay();
    this._hideCalibration();

    this.cameraManager.stop();
    this.visionModelManager.resetTracking();

    if (releaseModel) {
      this.visionModelManager.releaseAll();
    }

    if (this.activeGame) {
      this.activeGame.destroy();
      this.activeGame = null;
    }
  }

  _tick(now) {
    if (this.phase !== 'calibrating' && this.phase !== 'countdown' && this.phase !== 'playing') {
      this.rafId = null;
      return;
    }

    const rawDt = (now - this.lastFrameTime) / 1000;
    const dt = Math.min(Math.max(rawDt, 0), 0.1); // タブ切替時の大ジャンプ防止
    this.lastFrameTime = now;

    // 1. 背景（鏡像カメラ映像 or デバッグ用スタジオ背景）を描画
    const coverRect = this._renderBackground(now);

    // 2. 入力（手首・体幹座標 or マウス座標）を取得
    const inputState = this._buildInputState(now, coverRect);
    this.lastInputState = inputState;

    // 3. フェーズごとの更新・描画
    if (this.phase === 'calibrating') {
      this.activeGame?.renderCalibrationOverlay(this.ctx, inputState, this.viewport);
    } else if (this.phase === 'countdown') {
      this.countdownElapsed += dt;
      this.activeGame?.onCountdownFrame(dt, inputState, this.viewport);
      this.activeGame?.renderCountdownOverlay(this.ctx, inputState, this.viewport);
      this._renderGuideAndCountdown(this.countdownElapsed);

      if (this.countdownElapsed >= COUNTDOWN_TOTAL_SEC) {
        this.phase = 'playing';
      }
    } else if (this.phase === 'playing') {
      if (this.isEndless) {
        this.elapsedTime += dt;
        this._updateHudTime(this.elapsedTime);
      } else {
        this.remainingTime = Math.max(0, this.remainingTime - dt);
        this._updateHudTime(this.remainingTime);
      }

      this.activeGame?.update(dt, inputState, this.viewport);
      if (this.phase !== 'playing') {
        return;
      }
      this.activeGame?.render(this.ctx, inputState, this.viewport);

      if (!this.isEndless && this.remainingTime <= 0) {
        this._finishSession({ playFanfare: true });
        return;
      }
    }

    this.rafId = window.requestAnimationFrame(this._tick);
  }

  _computeCoverRect(videoW, videoH, canvasW, canvasH) {
    const videoRatio = videoW / videoH;
    const canvasRatio = canvasW / canvasH;

    let drawW;
    let drawH;
    let offsetX;
    let offsetY;

    if (videoRatio > canvasRatio) {
      drawH = canvasH;
      drawW = canvasH * videoRatio;
      offsetX = (canvasW - drawW) * 0.5;
      offsetY = 0;
    } else {
      drawW = canvasW;
      drawH = canvasW / videoRatio;
      offsetX = 0;
      offsetY = (canvasH - drawH) * 0.5;
    }

    return { offsetX, offsetY, drawW, drawH };
  }

  _renderBackground(now) {
    const { width: W, height: H } = this.viewport;
    const ctx = this.ctx;

    if (
      !this.isDebugMouse &&
      this.video.readyState >= 2 &&
      this.video.videoWidth > 0 &&
      this.video.videoHeight > 0
    ) {
      const rect = this._computeCoverRect(this.video.videoWidth, this.video.videoHeight, W, H);
      ctx.save();
      // iPad/PC インカメラを鏡像（左右反転）で描画
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(this.video, rect.offsetX, rect.offsetY, rect.drawW, rect.drawH);
      ctx.restore();

      // 風船と文字を見やすくするわずかなコントラストベール
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(0, 0, W, H);

      return rect;
    }

    // マウス操作デバッグモード・待機時のやさしいグラデーション背景
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.5, '#f0fdfa');
    grad.addColorStop(1, '#ffedd5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 控えめなグリッド模様で空間感覚をわかりやすくする
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.09)';
    ctx.lineWidth = 1.5;
    const step = 64;
    for (let x = 0; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // わずかなアンビエントの浮遊円
    const t = now * 0.0006;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.arc(W * 0.18, H * 0.72 + Math.sin(t) * 12, 90, 0, Math.PI * 2);
    ctx.arc(W * 0.84, H * 0.32 + Math.cos(t * 0.9) * 14, 110, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    return { offsetX: 0, offsetY: 0, drawW: W, drawH: H };
  }

  _buildInputState(now, coverRect) {
    const pointerState = {
      x: this.pointer.x,
      y: this.pointer.y,
      active: this.pointer.active,
      isDown: this.pointer.isDown
    };
    const remainingTime = this.isEndless ? null : this.remainingTime;
    const videoElement =
      !this.isDebugMouse && this.video && this.video.readyState >= 2 && this.video.videoWidth > 0
        ? this.video
        : null;

    if (this.isDebugMouse) {
      const mode = this.activeSettings?.handMode || 'both';
      const pt = {
        x: this.pointer.x,
        y: this.pointer.y,
        visibility: 1,
        isMouse: true
      };
      return {
        hands: {
          left: mode === 'left' ? pt : null,
          right: mode === 'left' ? null : pt
        },
        body: null,
        handLandmarks: [],
        face: null,
        pointer: pointerState,
        poseLandmarks: null,
        videoElement: null,
        isDebugMouse: true,
        remainingTime,
        now
      };
    }

    if (this.activeModelType === 'face') {
      const rawFace = this.visionModelManager.detect(this.video, now);
      let face = null;
      if (rawFace && rawFace.detected) {
        const mappedLandmarks = rawFace.landmarks.map((lm) => ({
          x: coverRect.offsetX + (1 - lm.x) * coverRect.drawW,
          y: coverRect.offsetY + lm.y * coverRect.drawH,
          z: lm.z ?? 0
        }));
        face = {
          detected: true,
          landmarks: mappedLandmarks,
          blendshapes: rawFace.blendshapes
        };
      }

      return {
        hands: { left: null, right: null },
        body: null,
        handLandmarks: [],
        face,
        pointer: pointerState,
        poseLandmarks: null,
        videoElement,
        isDebugMouse: false,
        remainingTime,
        now
      };
    }

    if (this.activeModelType === 'hand') {
      const rawHands = this.visionModelManager.detect(this.video, now) || [];
      const mappedHands = rawHands.map((hand) => ({
        side: hand.side,
        score: hand.score ?? 1,
        landmarks: hand.landmarks.map((lm) => ({
          x: coverRect.offsetX + (1 - lm.x) * coverRect.drawW,
          y: coverRect.offsetY + lm.y * coverRect.drawH,
          z: lm.z ?? 0
        }))
      }));

      return {
        hands: { left: null, right: null },
        body: null,
        handLandmarks: mappedHands,
        face: null,
        pointer: pointerState,
        poseLandmarks: null,
        videoElement,
        isDebugMouse: false,
        remainingTime,
        now
      };
    }

    const rawLandmarks = this.visionModelManager.detect(this.video, now);
    if (!rawLandmarks) {
      return {
        hands: { left: null, right: null },
        body: null,
        handLandmarks: [],
        face: null,
        pointer: pointerState,
        poseLandmarks: null,
        videoElement,
        isDebugMouse: false,
        remainingTime,
        now
      };
    }

    // MediaPipe の正規化座標を鏡像 Canvas 座標へ変換
    const mapPoint = (lm) => {
      if (!lm || (lm.visibility ?? 1) < 0.35) return null;
      return {
        x: coverRect.offsetX + (1 - lm.x) * coverRect.drawW,
        y: coverRect.offsetY + lm.y * coverRect.drawH,
        visibility: lm.visibility ?? 1
      };
    };

    const mappedLandmarks = rawLandmarks.map((lm) => ({
      x: coverRect.offsetX + (1 - lm.x) * coverRect.drawW,
      y: coverRect.offsetY + lm.y * coverRect.drawH,
      z: lm.z ?? 0,
      visibility: lm.visibility ?? 1
    }));

    const nose = mapPoint(rawLandmarks[LANDMARKS.NOSE]);
    const leftShoulder = mapPoint(rawLandmarks[LANDMARKS.LEFT_SHOULDER]);
    const rightShoulder = mapPoint(rawLandmarks[LANDMARKS.RIGHT_SHOULDER]);
    const shoulderMid =
      leftShoulder && rightShoulder
        ? {
            x: (leftShoulder.x + rightShoulder.x) * 0.5,
            y: (leftShoulder.y + rightShoulder.y) * 0.5,
            visibility: Math.min(leftShoulder.visibility, rightShoulder.visibility)
          }
        : null;

    // 鏡像反転しているため、画面上の右手(プレイヤーの右手)は MediaPipe の RIGHT_WRIST(16)
    return {
      hands: {
        left: mapPoint(rawLandmarks[LANDMARKS.LEFT_WRIST]),
        right: mapPoint(rawLandmarks[LANDMARKS.RIGHT_WRIST])
      },
      body: {
        nose,
        leftShoulder,
        rightShoulder,
        shoulderMid
      },
      pointer: pointerState,
      handLandmarks: [],
      face: null,
      poseLandmarks: mappedLandmarks,
      videoElement,
      isDebugMouse: false,
      remainingTime,
      now
    };
  }

  _renderGuideAndCountdown(elapsed) {
    const { width: W, height: H, topHudHeight } = this.viewport;
    const ctx = this.ctx;

    // ガイド枠の描画
    const frameW = Math.min(W * 0.62, 540);
    const frameH = Math.min(H - topHudHeight - 54, H * 0.72);
    const frameX = (W - frameW) * 0.5;
    const frameY = topHudHeight + (H - topHudHeight - frameH) * 0.5 + 8;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.fillRect(0, 0, W, H);

    // 枠内を少し明るく見せる
    ctx.beginPath();
    this._roundRectPath(ctx, frameX, frameY, frameW, frameH, 32);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([18, 12]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 薄いガイドシルエット（カメラ使用時のみ）
    if (!this.isDebugMouse) {
      const cx = W * 0.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 4;

      if (this.activeModelType === 'face') {
        const faceRx = Math.min(frameW, frameH) * 0.24;
        const faceRy = Math.min(frameW, frameH) * 0.31;
        const faceCy = frameY + frameH * 0.48;

        ctx.beginPath();
        ctx.ellipse(cx, faceCy, faceRx, faceRy, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 口元の軽いガイド線
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, faceCy + faceRy * 0.22, faceRx * 0.32, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      } else {
        const headY = frameY + frameH * 0.28;
        const headR = Math.min(frameW, frameH) * 0.14;

        ctx.beginPath();
        ctx.arc(cx, headY, headR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx - headR * 2.2, frameY + frameH * 0.88);
        ctx.quadraticCurveTo(cx - headR * 2.1, frameY + frameH * 0.48, cx, frameY + frameH * 0.47);
        ctx.quadraticCurveTo(cx + headR * 2.1, frameY + frameH * 0.48, cx + headR * 2.2, frameY + frameH * 0.88);
        ctx.stroke();
      }
    }

    // 案内メッセージピル
    const customHint = this.activeGame?.getCountdownHint?.(this.isDebugMouse);
    const hintText =
      customHint ||
      (this.isDebugMouse
        ? 'マウスを動かして準備してください'
        : '枠の中に上半身が入るようにしてください');
    ctx.font = '800 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const textW = ctx.measureText(hintText).width;
    const pillW = Math.min(W - 40, textW + 48);
    const pillH = 48;
    const pillX = (W - pillW) * 0.5;
    const pillY = Math.max(topHudHeight + 6, frameY - 26);

    ctx.fillStyle = 'rgba(15, 118, 110, 0.94)';
    ctx.beginPath();
    this._roundRectPath(ctx, pillX, pillY, pillW, pillH, 24);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hintText, W * 0.5, pillY + pillH * 0.5 + 1);

    // 3・2・1・スタート！
    let label;
    let cueKey;
    let localProgress;

    if (elapsed < 1) {
      label = '3';
      cueKey = '3';
      localProgress = elapsed;
    } else if (elapsed < 2) {
      label = '2';
      cueKey = '2';
      localProgress = elapsed - 1;
    } else if (elapsed < 3) {
      label = '1';
      cueKey = '1';
      localProgress = elapsed - 2;
    } else {
      label = 'スタート！';
      cueKey = 'start';
      localProgress = Math.min(1, (elapsed - 3) / 0.7);
    }

    if (this.lastCountdownCue !== cueKey) {
      this.lastCountdownCue = cueKey;
      if (cueKey === 'start') {
        this.audioManager.playStartChime();
      } else {
        this.audioManager.playCountdownTick(Number(cueKey));
      }
    }

    const scale = cueKey === 'start'
      ? 1 + Math.sin(localProgress * Math.PI) * 0.14
      : 1.25 - Math.min(1, localProgress * 2.5) * 0.25;

    ctx.translate(W * 0.5, frameY + frameH * 0.52);
    ctx.scale(scale, scale);

    const fontSize = cueKey === 'start'
      ? Math.min(W * 0.14, 110)
      : Math.min(W * 0.24, 180);

    ctx.font = `900 ${Math.round(fontSize)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeText(label, 0, 0);

    ctx.fillStyle = cueKey === 'start' ? '#fde047' : '#ffffff';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  _roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w * 0.5, h * 0.5);
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  _updateHudTime(seconds) {
    const displaySec = this.isEndless ? Math.floor(seconds) : Math.ceil(seconds);
    if (displaySec === this.lastDisplayedSec) return;
    this.lastDisplayedSec = displaySec;
    this.hudTimeEl.textContent = `${displaySec}秒`;
    this.hudTimeEl.classList.toggle('is-urgent', !this.isEndless && displaySec > 0 && displaySec <= 5);
  }

  _updateHudScore(score) {
    this.hudScoreEl.textContent = `${score}点`;
  }

  _showScorePopup({ text, subText = '', isGold = false, isPenalty = false, color = '' }) {
    const banner = document.createElement('div');
    let extraClass = '';
    if (isGold) {
      extraClass = ' popup-gold';
    } else if (isPenalty) {
      extraClass = ' popup-penalty';
    }
    banner.className = `score-popup-banner${extraClass}`;
    if (!isGold && !isPenalty && color) {
      banner.style.borderColor = color;
    }

    const mainSpan = document.createElement('span');
    mainSpan.textContent = text;
    banner.appendChild(mainSpan);

    if (subText) {
      const subSpan = document.createElement('span');
      subSpan.className = 'score-popup-sub';
      subSpan.textContent = subText;
      banner.appendChild(subSpan);
    }

    // 画面上部に増えすぎないよう最大2件まで保持
    while (this.popupLayerEl.children.length >= 2) {
      this.popupLayerEl.firstElementChild?.remove();
    }

    this.popupLayerEl.appendChild(banner);
    banner.addEventListener('animationend', () => banner.remove(), { once: true });
    window.setTimeout(() => banner.remove(), 1200);
  }

  _clearPopups() {
    this.popupLayerEl.innerHTML = '';
  }

  _showLoading(text, detail = '') {
    this.statusOverlayEl.classList.remove('is-hidden');
    this.statusSpinnerEl.classList.remove('is-hidden');
    this.statusActionsEl.classList.add('is-hidden');
    this.statusTextEl.textContent = text;
    this.statusDetailEl.textContent = detail;
  }

  _showError(text, detail = '') {
    this.statusOverlayEl.classList.remove('is-hidden');
    this.statusSpinnerEl.classList.add('is-hidden');
    this.statusActionsEl.classList.remove('is-hidden');
    this.statusTextEl.textContent = text;
    this.statusDetailEl.textContent = detail;
  }

  _hideOverlay() {
    this.statusOverlayEl.classList.add('is-hidden');
  }
}
