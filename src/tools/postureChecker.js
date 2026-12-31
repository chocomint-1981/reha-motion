import { LANDMARKS as LM } from '../core/poseDetector.js?v=1.0.13';
import { drawRoundRect } from '../core/handGestureUtils.js?v=1.0.13';

const RANK_COLORS = {
  good: '#10b981',
  warn: '#f59e0b',
  alert: '#ea580c'
};

const RANK_BG = {
  good: 'rgba(16, 185, 129, 0.14)',
  warn: 'rgba(245, 158, 11, 0.18)',
  alert: 'rgba(234, 88, 12, 0.18)'
};

const SITTING_CONNECTIONS = [
  [LM.LEFT_EAR, LM.RIGHT_EAR],
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP]
];

const STANDING_CONNECTIONS = [
  ...SITTING_CONNECTIONS,
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE]
];

function isVisible(pt, minVis = 0.45) {
  return Boolean(pt && (pt.visibility ?? 1) >= minVis);
}

function midpoint(a, b) {
  if (!isVisible(a) || !isVisible(b)) return null;
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1)
  };
}

function deg(rad) {
  return (rad * 180) / Math.PI;
}

function formatDeg(val) {
  return `${Math.abs(val).toFixed(1)}°`;
}

function formatCm(val) {
  return `約${Math.abs(val).toFixed(1)}cm`;
}

function rankByAngle(absAngle, goodLimit, warnLimit) {
  if (absAngle < goodLimit) return 'good';
  if (absAngle < warnLimit) return 'warn';
  return 'alert';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTimestamp(d = new Date()) {
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatFileStamp(d = new Date()) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

/**
 * 姿勢チェックツール（立位・座位／正面・正面＋横向き）
 * - MediaPipe PoseLandmarker を使用し、映像は端末内のみで処理
 * - 骨格線・水平ライン・正中基準線・左右差データ（角度・高低差目安）をリアルタイム表示
 * - 撮影（一時停止）、正面＋横向き比較、レポートPNG画像保存に対応
 */
export class PostureChecker {
  constructor({
    videoElement,
    canvasElement,
    metricsListElement,
    adviceElement,
    angleTabsElement,
    captureButton,
    resumeButton,
    nextSideButton,
    saveButton,
    cameraToggleButton,
    statusOverlayElement,
    statusSpinnerElement,
    statusTextElement,
    statusDetailElement,
    statusActionsElement,
    sampleButton,
    retryButton,
    backButton,
    onBack,
    cameraManager,
    visionModelManager,
    audioManager
  }) {
    this.video = videoElement;
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.metricsListEl = metricsListElement;
    this.adviceEl = adviceElement;
    this.angleTabsEl = angleTabsElement;

    this.captureBtn = captureButton;
    this.resumeBtn = resumeButton;
    this.nextSideBtn = nextSideButton;
    this.saveBtn = saveButton;
    this.cameraToggleBtn = cameraToggleButton;

    this.statusOverlayEl = statusOverlayElement;
    this.statusSpinnerEl = statusSpinnerElement;
    this.statusTextEl = statusTextElement;
    this.statusDetailEl = statusDetailElement;
    this.statusActionsEl = statusActionsElement;

    this.cameraManager = cameraManager;
    this.visionModelManager = visionModelManager;
    this.audioManager = audioManager;
    this.onBack = onBack || (() => {});

    this.stance = 'standing'; // 'standing' | 'sitting'
    this.checkMode = 'front'; // 'front' | 'both'
    this.activeAngle = 'front'; // 'front' | 'side' | 'compare'
    this.showGrid = true;
    this.isFrozen = false;
    this.isSampleMode = false;
    this.facingMode = 'user'; // 'user' | 'environment'

    this.captures = { front: null, side: null };
    this.liveAnalysis = null;
    this.lastRenderCanvas = null;
    this.viewport = { width: 640, height: 480 };

    this.rafId = null;
    this.sessionToken = 0;
    this.running = false;
    this.lastUiUpdate = 0;
    this.listenersAttached = false;

    this._handleResize = this._handleResize.bind(this);
    this._tick = this._tick.bind(this);

    this._bindButtons({ sampleButton, retryButton, backButton });
  }

  _bindButtons({ sampleButton, retryButton, backButton }) {
    this.captureBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.captureCurrent();
    });

    this.resumeBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.resumeLive();
    });

    this.nextSideBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.switchAngle('side', { live: true });
    });

    this.saveBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.saveReportPng();
    });

    this.cameraToggleBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.toggleCameraFacing();
    });

    sampleButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.enableSampleMode();
    });

    retryButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.start();
    });

    backButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.onBack();
    });
  }

  setStance(stance) {
    this.stance = stance === 'sitting' ? 'sitting' : 'standing';
    this._syncControls();
    if (this.isFrozen) {
      this._renderStatic();
    }
  }

  setCheckMode(mode) {
    this.checkMode = mode === 'both' ? 'both' : 'front';
    if (this.checkMode === 'front') {
      this.activeAngle = 'front';
      this.captures.side = null;
    }
    this._syncControls();
    this._renderPanel();
    if (this.isFrozen) {
      this._renderStatic();
    }
  }

  setShowGrid(show) {
    this.showGrid = Boolean(show);
    if (this.isFrozen) {
      this._renderStatic();
    }
  }

  switchAngle(angle, { live = false } = {}) {
    if (angle === 'compare' && (!this.captures.front || !this.captures.side)) {
      return;
    }
    this.activeAngle = angle;
    if (angle === 'compare') {
      this.isFrozen = true;
      this._renderStatic();
    } else if (live || !this.captures[angle]) {
      this.isFrozen = false;
    } else {
      this.isFrozen = true;
      this._renderStatic();
    }
    this._syncControls();
    this._renderPanel();
  }

  enableSampleMode() {
    this.sessionToken += 1;
    this.cameraManager.stop();
    this.isSampleMode = true;
    this.isFrozen = false;
    this._hideOverlay();
    this._startLoop();
    this._syncControls();
  }

  isMirrored() {
    return this.facingMode !== 'environment';
  }

  async toggleCameraFacing() {
    const nextFacing = this.facingMode === 'environment' ? 'user' : 'environment';
    this.facingMode = nextFacing;
    this._syncControls();

    if (this.isSampleMode) {
      if (this.isFrozen) this._renderStatic();
      return;
    }

    const token = ++this.sessionToken;
    this.isFrozen = false;
    this._syncControls();
    this._showLoading(
      nextFacing === 'environment'
        ? 'アウトカメラに切り替えています…'
        : 'インカメラに切り替えています…',
      '映像は端末内のみで処理され、外部送信・保存はされません。'
    );

    try {
      await this.cameraManager.start(this.video, { facingMode: nextFacing });
      if (token !== this.sessionToken) {
        this.cameraManager.stop();
        return;
      }
      this.visionModelManager.resetTracking();
      await this.visionModelManager.acquire('pose', (msg) => {
        if (token === this.sessionToken) {
          this._showLoading(msg, '映像は端末内のみで処理され、外部送信・保存はされません。');
        }
      });
      if (token !== this.sessionToken) return;
      this._hideOverlay();
      this._startLoop();
    } catch (err) {
      if (token !== this.sessionToken) return;
      this.cameraManager.stop();
      this._showError(
        err?.message || 'カメラの切り替えに失敗しました。',
        err?.userDetail || 'この端末で背面カメラが使えない場合はもう一度押して戻してください。'
      );
      this._renderBackgroundOnly();
    }
  }

  async start() {
    this.stop();
    const token = ++this.sessionToken;
    this.running = true;
    this.isFrozen = false;
    this.isSampleMode = false;
    this.facingMode = 'user'; // 'user' | 'environment'
    this.activeAngle = 'front';
    this.captures = { front: null, side: null };
    this.liveAnalysis = null;

    this._attachListeners();
    this._handleResize();
    this._syncControls();
    this._renderPanel();
    this._showLoading('カメラを準備しています…', 'ブラウザの許可ダイアログが表示されたら「許可」を押してください。');

    try {
      await this.cameraManager.start(this.video, { facingMode: this.facingMode });
      if (token !== this.sessionToken) {
        this.cameraManager.stop();
        return;
      }

      this.visionModelManager.resetTracking();
      await this.visionModelManager.acquire('pose', (msg) => {
        if (token === this.sessionToken) {
          this._showLoading(msg, '映像は端末内のみで処理され、外部送信・保存はされません。');
        }
      });

      if (token !== this.sessionToken) return;
      this._hideOverlay();
      this._startLoop();
    } catch (err) {
      if (token !== this.sessionToken) return;
      this.cameraManager.stop();
      this._showError(
        err?.message || 'カメラまたはAIモデルの準備に失敗しました。',
        err?.userDetail || 'カメラがない環境では「サンプル姿勢で試す」を押して機能をご確認いただけます。'
      );
      this._renderBackgroundOnly();
    }
  }

  stop() {
    this.sessionToken += 1;
    this.running = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._detachListeners();
    this._hideOverlay();
    this.cameraManager.stop();
    this.visionModelManager.resetTracking();
  }

  _startLoop() {
    this.running = true;
    if (this.rafId === null) {
      this.rafId = window.requestAnimationFrame(this._tick);
    }
  }

  _attachListeners() {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    window.addEventListener('resize', this._handleResize);
    window.addEventListener('orientationchange', this._handleResize);
  }

  _detachListeners() {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;
    window.removeEventListener('resize', this._handleResize);
    window.removeEventListener('orientationchange', this._handleResize);
  }

  _handleResize() {
    const parent = this.canvas.parentElement;
    const rect = parent?.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect?.width || 640));
    const height = Math.max(240, Math.floor(rect?.height || 480));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewport = { width, height };

    if (this.isFrozen) {
      this._renderStatic();
    }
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

  _buildSampleLandmarks(now) {
    const { width: W, height: H } = this.viewport;
    const sway = Math.sin(now * 0.0012) * 5;
    const cx = W * 0.5 + sway;
    const arr = Array.from({ length: 33 }, () => ({ x: cx, y: H * 0.5, visibility: 0.1 }));

    if (this.activeAngle === 'side') {
      const earX = cx + 18;
      const earY = H * 0.18;
      const shX = cx;
      const shY = H * 0.34;
      const hipX = cx - 4;
      const hipY = H * 0.58;
      const kneeX = cx + 12;
      const kneeY = H * 0.77;
      const ankleX = cx;
      const ankleY = H * 0.92;
      const set = (idx, x, y) => { arr[idx] = { x, y, visibility: 0.95 }; };
      set(LM.NOSE, earX + 34, earY + 12);
      set(LM.RIGHT_EAR, earX, earY);
      set(LM.RIGHT_SHOULDER, shX, shY);
      set(LM.RIGHT_ELBOW, shX + 16, shY + 72);
      set(LM.RIGHT_WRIST, shX + 32, shY + 122);
      set(LM.RIGHT_HIP, hipX, hipY);
      if (this.stance === 'standing') {
        set(LM.RIGHT_KNEE, kneeX, kneeY);
        set(LM.RIGHT_ANKLE, ankleX, ankleY);
      }
      return arr;
    }

    // 正面サンプル（わずかに右肩が上がっているリアルな例）
    const shHalf = Math.min(92, W * 0.14);
    const hipHalf = shHalf * 0.68;
    const set = (idx, x, y) => { arr[idx] = { x, y, visibility: 0.95 }; };
    set(LM.NOSE, cx + 3, H * 0.21);
    set(LM.RIGHT_EAR, cx - 26, H * 0.19); // 鏡像画面左＝プレイヤーの右
    set(LM.LEFT_EAR, cx + 26, H * 0.2);
    set(LM.RIGHT_SHOULDER, cx - shHalf, H * 0.325);
    set(LM.LEFT_SHOULDER, cx + shHalf, H * 0.342);
    set(LM.RIGHT_ELBOW, cx - shHalf - 16, H * 0.47);
    set(LM.LEFT_ELBOW, cx + shHalf + 14, H * 0.485);
    set(LM.RIGHT_WRIST, cx - shHalf - 18, H * 0.59);
    set(LM.LEFT_WRIST, cx + shHalf + 16, H * 0.605);
    set(LM.RIGHT_HIP, cx - hipHalf, H * 0.585);
    set(LM.LEFT_HIP, cx + hipHalf, H * 0.595);
    if (this.stance === 'standing') {
      set(LM.RIGHT_KNEE, cx - hipHalf * 0.92, H * 0.76);
      set(LM.LEFT_KNEE, cx + hipHalf * 0.92, H * 0.765);
      set(LM.RIGHT_ANKLE, cx - hipHalf * 0.85, H * 0.92);
      set(LM.LEFT_ANKLE, cx + hipHalf * 0.85, H * 0.925);
    }
    return arr;
  }

  _tick(now) {
    if (!this.running) {
      this.rafId = null;
      return;
    }

    if (!this.isFrozen && this.activeAngle !== 'compare') {
      const { width: W, height: H } = this.viewport;
      const ctx = this.ctx;
      let landmarks = null;

      if (this.isSampleMode) {
        this._renderBackgroundOnly();
        landmarks = this._buildSampleLandmarks(now);
      } else if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
        const rect = this._computeCoverRect(this.video.videoWidth, this.video.videoHeight, W, H);
        const mirror = this.isMirrored();
        if (mirror) {
          ctx.save();
          ctx.translate(W, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(this.video, rect.offsetX, rect.offsetY, rect.drawW, rect.drawH);
          ctx.restore();
        } else {
          ctx.drawImage(this.video, rect.offsetX, rect.offsetY, rect.drawW, rect.drawH);
        }

        ctx.fillStyle = 'rgba(15, 23, 42, 0.1)';
        ctx.fillRect(0, 0, W, H);

        const raw = this.visionModelManager.detect(this.video, now);
        if (raw) {
          landmarks = raw.map((lm) => ({
            x: rect.offsetX + (mirror ? 1 - lm.x : lm.x) * rect.drawW,
            y: rect.offsetY + lm.y * rect.drawH,
            z: lm.z ?? 0,
            visibility: lm.visibility ?? 1
          }));
        }
      } else {
        this._renderBackgroundOnly();
      }

      if (this.showGrid) {
        this._renderGrid(ctx, W, H);
      }

      if (landmarks) {
        const analysis =
          this.activeAngle === 'side'
            ? this._analyzeSide(landmarks)
            : this._analyzeFront(landmarks);
        this.liveAnalysis = analysis;
        this._renderSkeletonAndGuides(ctx, landmarks, analysis);
      } else {
        this.liveAnalysis = null;
        this._renderNoPersonHint(ctx, W, H);
      }

      // 画面右パネルの数値更新を約 8fps に間引いて負荷軽減
      if (now - this.lastUiUpdate > 120) {
        this.lastUiUpdate = now;
        this._renderPanel();
      }
    }

    this.rafId = window.requestAnimationFrame(this._tick);
  }

  _renderBackgroundOnly() {
    const { width: W, height: H } = this.viewport;
    const ctx = this.ctx;
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.5, '#f0fdfa');
    grad.addColorStop(1, '#ffedd5');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  _renderGrid(ctx, W, H) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = W * 0.5 % step; x < W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = H * 0.5 % step; y < H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 中央の基準縦線
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(W * 0.5, 0);
    ctx.lineTo(W * 0.5, H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _renderNoPersonHint(ctx, W, H) {
    const text =
      this.activeAngle === 'side'
        ? '横向きになって、耳・肩・腰が映るように立ってください'
        : this.stance === 'standing'
          ? '正面を向き、頭から足元まで映るようにしてください'
          : '正面を向き、上半身が映るように座ってください';
    ctx.save();
    ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const bw = Math.min(W - 36, ctx.measureText(text).width + 38);
    const bh = 42;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, W * 0.5 - bw * 0.5, H - bh - 18, bw, bh, 21);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, H - bh * 0.5 - 17);
    ctx.restore();
  }

  _analyzeFront(lm) {
    const metrics = [];
    const lines = [];
    const shR = lm[LM.RIGHT_SHOULDER];
    const shL = lm[LM.LEFT_SHOULDER];
    const earR = lm[LM.RIGHT_EAR];
    const earL = lm[LM.LEFT_EAR];
    const hipR = lm[LM.RIGHT_HIP];
    const hipL = lm[LM.LEFT_HIP];
    const kneeR = lm[LM.RIGHT_KNEE];
    const kneeL = lm[LM.LEFT_KNEE];
    const ankleR = lm[LM.RIGHT_ANKLE];
    const ankleL = lm[LM.LEFT_ANKLE];
    const nose = lm[LM.NOSE];

    let pxPerCm = null;
    if (isVisible(shR) && isVisible(shL)) {
      const span = Math.hypot(shL.x - shR.x, shL.y - shR.y);
      if (span > 30) pxPerCm = span / 38; // 成人の平均肩幅38cmを基準にした目安
    }

    const addHorizontalMetric = (id, label, ptR, ptL, partName) => {
      if (!isVisible(ptR) || !isVisible(ptL)) return;
      const dx = Math.abs(ptL.x - ptR.x);
      if (dx < 8) return;
      const dy = ptR.y - ptL.y; // 正なら左が高い、負なら右が高い（画面Yは下が正）
      const angle = deg(Math.atan2(Math.abs(dy), dx));
      const rank = rankByAngle(angle, 2.5, 5.5);
      const diffCm = pxPerCm ? Math.abs(dy) / pxPerCm : null;
      const dir =
        angle < 1.2
          ? 'ほぼ水平'
          : dy < 0
            ? `右${partName}が高い`
            : `左${partName}が高い`;

      metrics.push({
        id,
        label,
        valueText: formatDeg(angle),
        detailText: diffCm !== null && angle >= 1.2 ? `${dir}（${formatCm(diffCm)}）` : dir,
        rank,
        angle
      });
      lines.push({ a: ptR, b: ptL, color: RANK_COLORS[rank], label: `${label} ${formatDeg(angle)}` });
    };

    addHorizontalMetric('head', '頭の傾き', earR, earL, '耳');
    addHorizontalMetric('shoulder', '肩の左右差', shR, shL, '肩');

    // 鏡像・非鏡像どちらでも解剖学的に正しい左右を求める方向ベクトル
    const rightDir =
      isVisible(shR) && isVisible(shL) && Math.abs(shR.x - shL.x) > 10
        ? Math.sign(shR.x - shL.x)
        : this.isMirrored()
          ? 1
          : -1;

    // 体幹の傾き（正中軸）
    const shMid = midpoint(shR, shL);
    const hipMid = midpoint(hipR, hipL);
    let trunkTop = shMid;
    let trunkBot = hipMid;
    if (!trunkBot && isVisible(nose) && shMid) {
      trunkTop = nose;
      trunkBot = shMid;
    }
    if (trunkTop && trunkBot) {
      const rightShift = (trunkTop.x - trunkBot.x) * rightDir;
      const dy = trunkBot.y - trunkTop.y;
      if (dy > 20) {
        const angle = deg(Math.atan2(Math.abs(rightShift), dy));
        const rank = rankByAngle(angle, 2.5, 5.5);
        const shiftCm = pxPerCm ? Math.abs(rightShift) / pxPerCm : null;
        const dir =
          angle < 1.2
            ? 'まっすぐ'
            : rightShift > 0
              ? '右へ傾き'
              : '左へ傾き';
        metrics.push({
          id: 'trunk',
          label: '体幹の傾き',
          valueText: formatDeg(angle),
          detailText: shiftCm !== null && angle >= 1.2 ? `${dir}（${formatCm(shiftCm)}）` : dir,
          rank,
          angle
        });
        lines.push({ a: trunkTop, b: trunkBot, color: RANK_COLORS[rank], dashed: true });
      }
    }

    if (isVisible(hipR) && isVisible(hipL)) {
      addHorizontalMetric('hip', '骨盤（腰）の左右差', hipR, hipL, '腰');
    }

    if (this.stance === 'standing') {
      addHorizontalMetric('knee', '膝の左右差', kneeR, kneeL, '膝');

      const ankleMid = midpoint(ankleR, ankleL);
      if (shMid && ankleMid) {
        const rightShift = (shMid.x - ankleMid.x) * rightDir;
        const dy = Math.max(40, ankleMid.y - shMid.y);
        const angle = deg(Math.atan2(Math.abs(rightShift), dy));
        const rank = rankByAngle(angle, 2.0, 4.5);
        const shiftCm = pxPerCm ? Math.abs(rightShift) / pxPerCm : null;
        const dir =
          Math.abs(rightShift) < 8 ? '中央で安定' : rightShift > 0 ? 'やや右寄り' : 'やや左寄り';
        metrics.push({
          id: 'center',
          label: '重心の左右ズレ',
          valueText: formatDeg(angle),
          detailText: shiftCm !== null && Math.abs(dx) >= 8 ? `${dir}（${formatCm(shiftCm)}）` : dir,
          rank,
          angle
        });
      }
    }

    return {
      angleType: 'front',
      stance: this.stance,
      metrics,
      lines,
      advice: this._buildAdvice(metrics, 'front'),
      pxPerCm
    };
  }

  _analyzeSide(lm) {
    const metrics = [];
    const lines = [];

    const rightScore =
      (lm[LM.RIGHT_EAR]?.visibility ?? 0) +
      (lm[LM.RIGHT_SHOULDER]?.visibility ?? 0) +
      (lm[LM.RIGHT_HIP]?.visibility ?? 0);
    const leftScore =
      (lm[LM.LEFT_EAR]?.visibility ?? 0) +
      (lm[LM.LEFT_SHOULDER]?.visibility ?? 0) +
      (lm[LM.LEFT_HIP]?.visibility ?? 0);

    const useRight = rightScore >= leftScore;
    const ear = useRight ? lm[LM.RIGHT_EAR] : lm[LM.LEFT_EAR];
    const sh = useRight ? lm[LM.RIGHT_SHOULDER] : lm[LM.LEFT_SHOULDER];
    const hip = useRight ? lm[LM.RIGHT_HIP] : lm[LM.LEFT_HIP];
    const knee = useRight ? lm[LM.RIGHT_KNEE] : lm[LM.LEFT_KNEE];
    const ankle = useRight ? lm[LM.RIGHT_ANKLE] : lm[LM.LEFT_ANKLE];
    const nose = lm[LM.NOSE];

    let facingDir = 1; // +1: 画面右向き, -1: 画面左向き
    if (isVisible(nose) && isVisible(ear)) {
      facingDir = nose.x >= ear.x ? 1 : -1;
    } else if (isVisible(nose) && isVisible(sh)) {
      facingDir = nose.x >= sh.x ? 1 : -1;
    }

    let pxPerCm = null;
    if (isVisible(sh) && isVisible(hip)) {
      const torsoPx = Math.hypot(sh.x - hip.x, sh.y - hip.y);
      if (torsoPx > 40) pxPerCm = torsoPx / 48; // 体幹長48cm目安
    } else if (isVisible(ear) && isVisible(sh)) {
      const neckPx = Math.hypot(ear.x - sh.x, ear.y - sh.y);
      if (neckPx > 20) pxPerCm = neckPx / 16;
    }

    // 1. 頭部の前方ズレ（耳〜肩）
    if (isVisible(ear) && isVisible(sh)) {
      const forwardDx = (ear.x - sh.x) * facingDir;
      const dy = Math.max(15, sh.y - ear.y);
      const angle = deg(Math.atan2(Math.abs(forwardDx), dy));
      const rank = rankByAngle(angle, 10, 18);
      const cm = pxPerCm ? Math.abs(forwardDx) / pxPerCm : null;
      const dir =
        Math.abs(forwardDx) < 6
          ? '良好（一直線）'
          : forwardDx > 0
            ? '前方へズレ'
            : '後方へ引きすぎ';
      metrics.push({
        id: 'head-forward',
        label: '頭部の前方ズレ',
        valueText: formatDeg(angle),
        detailText: cm !== null && Math.abs(forwardDx) >= 6 ? `${dir}（${formatCm(cm)}）` : dir,
        rank,
        angle
      });
      lines.push({ a: ear, b: sh, color: RANK_COLORS[rank], label: `頭部 ${formatDeg(angle)}` });
    }

    // 2. 体幹の前後傾（肩〜腰：猫背・反り傾向）
    if (isVisible(sh) && isVisible(hip)) {
      const forwardDx = (sh.x - hip.x) * facingDir;
      const dy = Math.max(25, hip.y - sh.y);
      const angle = deg(Math.atan2(Math.abs(forwardDx), dy));
      const rank = rankByAngle(angle, 5, 10);
      const cm = pxPerCm ? Math.abs(forwardDx) / pxPerCm : null;
      const dir =
        angle < 2.0 ? 'まっすぐ' : forwardDx > 0 ? '前傾（猫背傾向）' : '後傾（反り傾向）';
      metrics.push({
        id: 'trunk-side',
        label: '体幹の前後傾',
        valueText: formatDeg(angle),
        detailText: cm !== null && angle >= 2.0 ? `${dir}（${formatCm(cm)}）` : dir,
        rank,
        angle
      });
      lines.push({ a: sh, b: hip, color: RANK_COLORS[rank], label: `体幹 ${formatDeg(angle)}` });
    }

    // 3. 重心線からのズレ（立位時：足首基準の鉛直線）
    if (this.stance === 'standing' && isVisible(ankle) && isVisible(ear)) {
      const dx = (ear.x - ankle.x) * facingDir;
      const cm = pxPerCm ? Math.abs(dx) / pxPerCm : null;
      const angle = deg(Math.atan2(Math.abs(dx), Math.max(60, ankle.y - ear.y)));
      const rank = rankByAngle(angle, 4, 8);
      const dir = Math.abs(dx) < 8 ? '一直線に近い' : dx > 0 ? '耳がやや前方' : '耳がやや後方';
      metrics.push({
        id: 'plumb',
        label: '耳〜足首の一直線度',
        valueText: formatDeg(angle),
        detailText: cm !== null && Math.abs(dx) >= 8 ? `${dir}（${formatCm(cm)}）` : dir,
        rank,
        angle
      });
      lines.push({ a: { x: ankle.x, y: ear.y - 20 }, b: ankle, color: 'rgba(56, 189, 248, 0.85)', dashed: true });
    }

    return {
      angleType: 'side',
      stance: this.stance,
      metrics,
      lines,
      sideChain: [ear, sh, hip, ...(this.stance === 'standing' ? [knee, ankle] : [])].filter((p) => isVisible(p)),
      advice: this._buildAdvice(metrics, 'side'),
      pxPerCm
    };
  }

  _buildAdvice(metrics, angleType) {
    if (!metrics || metrics.length === 0) {
      return angleType === 'side'
        ? '横向きになって、耳・肩・腰が見える位置に調整してください。'
        : 'カメラに身体が映るように位置を調整してください。';
    }
    const worst = metrics.reduce((acc, m) => {
      const order = { good: 0, warn: 1, alert: 2 };
      return order[m.rank] > order[acc.rank] ? m : acc;
    }, metrics[0]);

    if (worst.rank === 'good') {
      return angleType === 'side'
        ? 'とても良い姿勢です！耳・肩・腰がきれいに並んでいます。'
        : 'とてもバランスの良い姿勢です！左右の差が少なく整っています。';
    }
    return `${worst.label}が気になります（${worst.detailText}）。力を抜いて深呼吸しながら整えてみましょう。`;
  }

  _renderSkeletonAndGuides(ctx, lm, analysis) {
    ctx.save();

    if (analysis.angleType === 'side') {
      // 横向きライン接続
      const chain = analysis.sideChain || [];
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < chain.length - 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(chain[i].x, chain[i].y);
        ctx.lineTo(chain[i + 1].x, chain[i + 1].y);
        ctx.stroke();
      }
    } else {
      // 正面骨格ライン接続
      const conns = this.stance === 'standing' ? STANDING_CONNECTIONS : SITTING_CONNECTIONS;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      for (const [a, b] of conns) {
        if (!isVisible(lm[a]) || !isVisible(lm[b])) continue;
        ctx.beginPath();
        ctx.moveTo(lm[a].x, lm[a].y);
        ctx.lineTo(lm[b].x, lm[b].y);
        ctx.stroke();
      }
    }

    // 評価色分けラインと角度ラベル
    for (const ln of analysis.lines || []) {
      ctx.save();
      ctx.strokeStyle = ln.color;
      ctx.lineWidth = ln.dashed ? 3 : 5.5;
      if (ln.dashed) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(ln.a.x, ln.a.y);
      ctx.lineTo(ln.b.x, ln.b.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (ln.label) {
        const mx = (ln.a.x + ln.b.x) * 0.5;
        const my = (ln.a.y + ln.b.y) * 0.5 - 16;
        ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        const tw = ctx.measureText(ln.label).width + 14;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        drawRoundRect(ctx, mx - tw * 0.5, my - 11, tw, 22, 11);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ln.label, mx, my + 0.5);
      }
      ctx.restore();
    }

    // 関節マーカー
    const keyIndices =
      this.stance === 'standing'
        ? [LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE, LM.LEFT_ANKLE, LM.RIGHT_ANKLE]
        : [LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];

    for (const idx of keyIndices) {
      const pt = lm[idx];
      if (!isVisible(pt)) continue;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  captureCurrent() {
    if (this.activeAngle === 'compare') return;
    if (!this.liveAnalysis) {
      this.audioManager.playBounce();
      return;
    }

    const snap = document.createElement('canvas');
    snap.width = this.canvas.width;
    snap.height = this.canvas.height;
    snap.getContext('2d').drawImage(this.canvas, 0, 0);

    const record = {
      imageCanvas: snap,
      analysis: this.liveAnalysis,
      stance: this.stance,
      angle: this.activeAngle,
      timestamp: formatTimestamp()
    };
    this.captures[this.activeAngle] = record;
    this.isFrozen = true;
    this.audioManager.playCalibrationConfirm();

    // 正面＋横向きモードで両方揃ったら比較タブへもすぐ行ける
    this._syncControls();
    this._renderPanel();
  }

  resumeLive() {
    if (this.activeAngle === 'compare') {
      this.activeAngle = 'front';
    }
    this.isFrozen = false;
    this._syncControls();
    this._renderPanel();
  }

  _renderStatic() {
    const { width: W, height: H } = this.viewport;
    const ctx = this.ctx;
    this._renderBackgroundOnly();

    if (this.activeAngle === 'compare' && this.captures.front && this.captures.side) {
      const gap = 10;
      const halfW = (W - gap) * 0.5;
      ctx.drawImage(this.captures.front.imageCanvas, 0, 0, halfW, H);
      ctx.drawImage(this.captures.side.imageCanvas, halfW + gap, 0, halfW, H);
      // ラベル
      for (const [x, label] of [[12, '正面'], [halfW + gap + 12, '横向き']]) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        ctx.beginPath();
        drawRoundRect(ctx, x, 12, 78, 30, 15);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x + 39, 27.5);
      }
      return;
    }

    const cap = this.captures[this.activeAngle];
    if (cap?.imageCanvas) {
      ctx.drawImage(cap.imageCanvas, 0, 0, W, H);
    }
  }

  _syncControls() {
    const hasFront = Boolean(this.captures.front);
    const hasSide = Boolean(this.captures.side);
    const isCompare = this.activeAngle === 'compare';

    this.captureBtn?.classList.toggle('is-hidden', this.isFrozen || isCompare);
    this.resumeBtn?.classList.toggle('is-hidden', !this.isFrozen && !isCompare);
    this.nextSideBtn?.classList.toggle(
      'is-hidden',
      !(this.checkMode === 'both' && this.activeAngle === 'front' && hasFront && !hasSide)
    );
    const canSave = hasFront || hasSide || Boolean(this.liveAnalysis);
    if (this.saveBtn) this.saveBtn.disabled = !canSave;

    if (this.cameraToggleBtn) {
      const isRear = this.facingMode === 'environment';
      this.cameraToggleBtn.textContent = isRear ? '📷 アウトカメラ' : '📷 インカメラ';
      this.cameraToggleBtn.classList.toggle('is-rear', isRear);
      this.cameraToggleBtn.setAttribute('aria-pressed', String(isRear));
    }

    if (this.angleTabsEl) {
      this.angleTabsEl.classList.toggle('is-hidden', this.checkMode !== 'both');
      const btns = this.angleTabsEl.querySelectorAll('[data-posture-tab]');
      btns.forEach((btn) => {
        const tab = btn.dataset.postureTab;
        btn.classList.toggle('is-active', tab === this.activeAngle);
        if (tab === 'compare') {
          btn.disabled = !(hasFront && hasSide);
        }
      });
    }
  }

  _renderPanel() {
    if (!this.metricsListEl || !this.adviceEl) return;

    const stanceLabel = this.stance === 'standing' ? '立位' : '座位';
    let metrics = [];
    let advice = '';

    if (this.activeAngle === 'compare' && this.captures.front && this.captures.side) {
      metrics = [
        ...this.captures.front.analysis.metrics.slice(0, 4).map((m) => ({ ...m, label: `正面・${m.label}` })),
        ...this.captures.side.analysis.metrics.slice(0, 3).map((m) => ({ ...m, label: `横向き・${m.label}` }))
      ];
      advice = `${stanceLabel}の正面・横向きを比較中です。右上の「画像保存」でレポートPNGを保存できます。`;
    } else {
      const cap = this.isFrozen ? this.captures[this.activeAngle] : null;
      const analysis = cap?.analysis || this.liveAnalysis;
      metrics = analysis?.metrics || [];
      advice = analysis?.advice || `${stanceLabel}でカメラに身体を映すと、ここに左右差が表示されます。`;
    }

    this.metricsListEl.innerHTML = '';
    if (metrics.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'posture-empty';
      empty.textContent = '身体のランドマークを検出しています…';
      this.metricsListEl.appendChild(empty);
    } else {
      for (const m of metrics) {
        const card = document.createElement('div');
        card.className = `posture-metric-card is-${m.rank}`;
        card.style.backgroundColor = RANK_BG[m.rank];
        card.style.borderColor = RANK_COLORS[m.rank];

        const top = document.createElement('div');
        top.className = 'posture-metric-top';

        const dot = document.createElement('span');
        dot.className = 'posture-dot';
        dot.style.backgroundColor = RANK_COLORS[m.rank];

        const label = document.createElement('span');
        label.className = 'posture-metric-label';
        label.textContent = m.label;

        const val = document.createElement('span');
        val.className = 'posture-metric-value';
        val.textContent = m.valueText;

        top.append(dot, label, val);

        const detail = document.createElement('div');
        detail.className = 'posture-metric-detail';
        detail.textContent = m.detailText;

        card.append(top, detail);
        this.metricsListEl.appendChild(card);
      }
    }

    this.adviceEl.textContent = advice;
  }

  saveReportPng() {
    // 撮影済みがあればそれを使い、未撮影なら現在のライブ画面をそのままレポート化
    let frontCap = this.captures.front;
    let sideCap = this.captures.side;
    if (!frontCap && !sideCap && this.liveAnalysis) {
      const snap = document.createElement('canvas');
      snap.width = this.canvas.width;
      snap.height = this.canvas.height;
      snap.getContext('2d').drawImage(this.canvas, 0, 0);
      const rec = {
        imageCanvas: snap,
        analysis: this.liveAnalysis,
        stance: this.stance,
        angle: this.activeAngle === 'side' ? 'side' : 'front',
        timestamp: formatTimestamp()
      };
      if (rec.angle === 'side') sideCap = rec;
      else frontCap = rec;
    }

    if (!frontCap && !sideCap) return;

    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 760;
    const ctx = out.getContext('2d');

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, out.width, out.height);

    // ヘッダー帯
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, out.width, 72);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 28px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const stanceText = this.stance === 'standing' ? '立位' : '座位';
    const camText = this.facingMode === 'environment' ? 'アウトカメラ' : 'インカメラ';
    ctx.fillText(`姿勢チェックレポート（${stanceText}・${camText}）`, 32, 36);
    ctx.font = '700 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(formatTimestamp(), out.width - 32, 36);

    const drawMetricList = (x, y, w, title, analysis) => {
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 19px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(title, x, y);
      let cy = y + 26;
      for (const m of analysis.metrics || []) {
        ctx.fillStyle = RANK_COLORS[m.rank];
        ctx.beginPath();
        ctx.arc(x + 8, cy + 12, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`${m.label}：${m.valueText}`, x + 22, cy + 12);

        ctx.fillStyle = '#475569';
        ctx.font = '700 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillText(m.detailText, x + 22, cy + 32);
        cy += 48;
      }
      ctx.fillStyle = '#0f766e';
      ctx.font = '700 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillText(`※ cm表記は肩幅38cm／体幹長48cm基準の目安値`, x, Math.min(726, cy + 12));
    };

    if (frontCap && sideCap) {
      // 2枚並びレポート
      ctx.drawImage(frontCap.imageCanvas, 28, 92, 598, 370);
      ctx.drawImage(sideCap.imageCanvas, 654, 92, 598, 370);
      drawMetricList(32, 488, 590, '正面（左右差）', frontCap.analysis);
      drawMetricList(658, 488, 590, '横向き（前後バランス）', sideCap.analysis);
    } else {
      const target = frontCap || sideCap;
      ctx.drawImage(target.imageCanvas, 28, 96, 760, 560);
      drawMetricList(
        816,
        112,
        430,
        target.angle === 'side' ? '横向き（前後バランス）' : '正面（左右差）',
        target.analysis
      );
      ctx.fillStyle = '#334155';
      ctx.font = '700 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`アドバイス：${target.analysis.advice}`, 32, 696);
    }

    // ダウンロード
    const filename = `posture-check-${formatFileStamp()}.png`;
    const triggerDownload = (url) => {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };

    if (typeof out.toBlob === 'function') {
      out.toBlob((blob) => {
        if (!blob) {
          triggerDownload(out.toDataURL('image/png'));
          return;
        }
        const url = URL.createObjectURL(blob);
        triggerDownload(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }, 'image/png');
    } else {
      triggerDownload(out.toDataURL('image/png'));
    }

    this.audioManager.playSoftPlace(true);
  }

  _showLoading(text, detail = '') {
    this.statusOverlayEl?.classList.remove('is-hidden');
    this.statusSpinnerEl?.classList.remove('is-hidden');
    this.statusActionsEl?.classList.add('is-hidden');
    if (this.statusTextEl) this.statusTextEl.textContent = text;
    if (this.statusDetailEl) this.statusDetailEl.textContent = detail;
  }

  _showError(text, detail = '') {
    this.statusOverlayEl?.classList.remove('is-hidden');
    this.statusSpinnerEl?.classList.add('is-hidden');
    this.statusActionsEl?.classList.remove('is-hidden');
    if (this.statusTextEl) this.statusTextEl.textContent = text;
    if (this.statusDetailEl) this.statusDetailEl.textContent = detail;
  }

  _hideOverlay() {
    this.statusOverlayEl?.classList.add('is-hidden');
  }
}
