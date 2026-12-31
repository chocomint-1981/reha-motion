import { BaseGame } from '../../core/baseGame.js?v=0.4.0';
import { MOUTH_OUTER_LOOP } from '../../core/faceDetector.js?v=0.4.0';

const CLEAR_COOLDOWN_SEC = 0.65;

const PROMPTS = {
  a: {
    id: 'a',
    char: 'あ',
    guide: '口を大きく開けよう！',
    shortGuide: '口を大きく開ける',
    color: '#ef4444',
    highlight: '#f97316',
    dark: '#991b1b',
    thresholds: {
      easy: { min: 0.24, high: 0.48 },
      normal: { min: 0.36, high: 0.62 }
    }
  },
  u: {
    id: 'u',
    char: 'う',
    guide: '口を前にすぼめよう！',
    shortGuide: '口を前にすぼめる',
    color: '#0ea5e9',
    highlight: '#3b82f6',
    dark: '#075985',
    thresholds: {
      easy: { min: 0.32, high: 0.58 },
      normal: { min: 0.46, high: 0.72 }
    }
  },
  i: {
    id: 'i',
    char: 'い',
    guide: '口角を横にしっかり上げよう！',
    shortGuide: '口角を横に上げる',
    color: '#10b981',
    highlight: '#14b8a6',
    dark: '#065f46',
    thresholds: {
      easy: { min: 0.26, high: 0.50 },
      normal: { min: 0.38, high: 0.64 }
    }
  }
};

const PROMPT_IDS = ['a', 'u', 'i'];

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function evaluatePromptIntensity(promptId, blendshapes) {
  if (!blendshapes) return 0;
  const jawOpen = blendshapes.jawOpen ?? 0;
  const mouthPucker = blendshapes.mouthPucker ?? 0;
  const mouthFunnel = blendshapes.mouthFunnel ?? 0;
  const smileAvg = ((blendshapes.mouthSmileLeft ?? 0) + (blendshapes.mouthSmileRight ?? 0)) * 0.5;
  const stretchAvg =
    ((blendshapes.mouthStretchLeft ?? 0) + (blendshapes.mouthStretchRight ?? 0)) * 0.5;

  if (promptId === 'a') {
    return clamp01(jawOpen - Math.max(0, mouthPucker - 0.45) * 0.45);
  }

  if (promptId === 'u') {
    const puckerRaw = Math.max(mouthPucker, mouthPucker * 0.72 + mouthFunnel * 0.55);
    return clamp01(
      puckerRaw - Math.max(0, jawOpen - 0.38) * 0.55 - Math.max(0, smileAvg - 0.30) * 0.5
    );
  }

  if (promptId === 'i') {
    const rawI = Math.max(smileAvg, smileAvg * 0.75 + stretchAvg * 0.55, stretchAvg * 0.85);
    return clamp01(rawI - Math.max(0, mouthPucker - 0.35) * 0.5 - Math.max(0, jawOpen - 0.45) * 0.35);
  }

  return 0;
}

/**
 * Game 5: お口の体操バルーン
 * - FaceLandmarker（outputFaceBlendshapes: true）を使用
 * - 「あ・う・い」のお題に合わせて口を動かすと画面中央の風船が膨らみ、割れれば得点
 * - 通常クリア 10点 / 大きく動かせた（高スコア判定）30点
 */
export class OralExerciseGame extends BaseGame {
  constructor(context) {
    super(context);
    this.bag = [];
    this.currentPrompt = PROMPTS.a;
    this.lastPromptId = null;

    this.progress = 0;
    this.intensity = 0;
    this.peakIntensity = 0;
    this.highEffortTime = 0;
    this.cooldown = 0;
    this.elapsed = 0;
    this.faceDetected = false;

    this.score = 0;
    this.poppedTotal = 0;
    this.normalCount = 0;
    this.highCount = 0;
    this.countsByChar = { a: 0, u: 0, i: 0 };

    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.balloonSpawnScale = 0;
  }

  getRequiredModel() {
    return 'face';
  }

  init() {
    this.bag = [];
    this.lastPromptId = null;
    this.progress = 0;
    this.intensity = 0;
    this.peakIntensity = 0;
    this.highEffortTime = 0;
    this.cooldown = 0;
    this.elapsed = 0;
    this.faceDetected = false;

    this.score = 0;
    this.poppedTotal = 0;
    this.normalCount = 0;
    this.highCount = 0;
    this.countsByChar = { a: 0, u: 0, i: 0 };

    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.balloonSpawnScale = 0;

    this.currentPrompt = this._pickNextPrompt();
  }

  _refillBag() {
    const items = [...PROMPT_IDS];
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    if (this.lastPromptId && items[0] === this.lastPromptId && items.length > 1) {
      const swapIdx = 1 + Math.floor(Math.random() * (items.length - 1));
      [items[0], items[swapIdx]] = [items[swapIdx], items[0]];
    }
    this.bag = items;
  }

  _pickNextPrompt() {
    if (this.bag.length === 0) {
      this._refillBag();
    }
    const id = this.bag.shift();
    this.lastPromptId = id;
    return PROMPTS[id] || PROMPTS.a;
  }

  _getThresholds(prompt = this.currentPrompt) {
    const strictness = this.settings.strictness === 'normal' ? 'normal' : 'easy';
    return prompt.thresholds[strictness];
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'プレイ中は画面を長押し（または連打）で風船を膨らませます';
    }
    return 'お顔が枠の中に入るようにして準備しましょう';
  }

  onDebugClick(inputState, viewport) {
    if (this.cooldown > 0) return;
    const threshold = this._getThresholds();
    const isUpperHalf = (inputState?.pointer?.y ?? viewport.height * 0.5) < viewport.height * 0.5;
    const simulatedIntensity = isUpperHalf
      ? Math.min(1, threshold.high * 1.15)
      : (threshold.min + threshold.high) * 0.45;

    this.intensity = simulatedIntensity;
    this.peakIntensity = Math.max(this.peakIntensity, simulatedIntensity);
    if (isUpperHalf) {
      this.highEffortTime += 0.2;
    }
    this.progress = Math.min(1, this.progress + 0.42);
    if (this.progress >= 1) {
      this._popBalloon(viewport);
    }
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this.balloonSpawnScale = Math.min(1, this.balloonSpawnScale + dt * 4.5);

    this._updateEffects(dt);

    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (this.cooldown === 0) {
        this.currentPrompt = this._pickNextPrompt();
        this.progress = 0;
        this.intensity = 0;
        this.peakIntensity = 0;
        this.highEffortTime = 0;
        this.balloonSpawnScale = 0;
      }
      return;
    }

    const threshold = this._getThresholds();
    let currentIntensity = 0;

    if (inputState?.isDebugMouse) {
      this.faceDetected = true;
      if (inputState.pointer?.isDown) {
        const isUpperHalf = (inputState.pointer.y ?? viewport.height * 0.5) < viewport.height * 0.5;
        currentIntensity = isUpperHalf
          ? Math.min(1, threshold.high * 1.15)
          : (threshold.min + threshold.high) * 0.45;
      } else {
        currentIntensity = 0;
      }
    } else {
      const face = inputState?.face;
      this.faceDetected = Boolean(face && face.detected);
      if (this.faceDetected) {
        currentIntensity = evaluatePromptIntensity(this.currentPrompt.id, face.blendshapes);
      }
    }

    this.intensity = currentIntensity;

    if (currentIntensity >= threshold.min) {
      const span = Math.max(0.05, threshold.high - threshold.min);
      const effort = clamp01((currentIntensity - threshold.min) / span);
      this.progress = Math.min(1, this.progress + dt * (0.62 + effort * 0.68));
      this.peakIntensity = Math.max(this.peakIntensity, currentIntensity);
      if (currentIntensity >= threshold.high) {
        this.highEffortTime += dt;
      }
    } else {
      this.progress = Math.max(0, this.progress - dt * 0.28);
      if (this.progress === 0) {
        this.peakIntensity = 0;
        this.highEffortTime = 0;
      }
    }

    if (this.progress >= 1) {
      this._popBalloon(viewport);
    }
  }

  _updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.rotation += p.spin * dt;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.life) {
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      if (ft.age >= ft.life) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
    }
  }

  _getBalloonCenter(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const cardH = Math.min(118, Math.max(92, H * 0.16));
    const cardBottom = topHudHeight + 6 + cardH;
    const availableTop = cardBottom + 18;
    const availableBottom = H - 72;
    const cy = availableTop + Math.max(120, availableBottom - availableTop) * 0.5;
    const baseMaxR = Math.min(W * 0.2, (availableBottom - availableTop) * 0.41, 152);
    const maxR = Math.max(76, baseMaxR);
    const minR = maxR * 0.46;
    return { cx: W * 0.5, cy, minR, maxR, cardH };
  }

  _popBalloon(viewport) {
    const prompt = this.currentPrompt;
    const threshold = this._getThresholds(prompt);
    const isHigh = this.highEffortTime >= 0.16 || this.peakIntensity >= threshold.high * 1.08;
    const points = isHigh ? 30 : 10;

    this.score += points;
    this.poppedTotal += 1;
    this.countsByChar[prompt.id] = (this.countsByChar[prompt.id] || 0) + 1;
    if (isHigh) {
      this.highCount += 1;
      this.audioManager.playGoldSparkle();
    } else {
      this.normalCount += 1;
      this.audioManager.playPop('medium');
    }

    this.onScoreChange(this.score);
    this.onScorePopup({
      text: isHigh ? '+30!' : '+10!',
      subText: isHigh
        ? `「${prompt.char}」大きく動かせた！`
        : `「${prompt.char}」クリア！`,
      isGold: isHigh,
      color: prompt.color
    });

    const { cx, cy, maxR } = this._getBalloonCenter(viewport);
    this.shockwaves.push({
      x: cx,
      y: cy,
      startR: maxR * 0.72,
      endR: maxR * 1.85,
      color: isHigh ? '#fde047' : prompt.color,
      age: 0,
      life: 0.52
    });

    const palette = isHigh
      ? ['#fde047', '#f59e0b', prompt.color, '#ffffff']
      : [prompt.color, prompt.highlight, '#fde68a', '#ffffff'];
    const particleCount = isHigh ? 34 : 22;
    for (let i = 0; i < particleCount; i += 1) {
      const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.25;
      const speed = (isHigh ? 190 : 150) + Math.random() * 240;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 340,
        size: (isHigh ? 8 : 6) + Math.random() * 8,
        color: palette[i % palette.length],
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 10,
        isConfetti: i % 2 === 0,
        age: 0,
        life: 0.65 + Math.random() * 0.3
      });
    }

    this.floatingTexts.push({
      x: cx,
      y: cy - 10,
      vy: -72,
      text: isHigh ? '★ +30!' : '+10!',
      subText: isHigh ? 'ばっちり！' : 'ナイス！',
      isGold: isHigh,
      age: 0,
      life: 0.85
    });

    this.cooldown = CLEAR_COOLDOWN_SEC;
    this.progress = 1;
  }

  renderCountdownOverlay(ctx, inputState) {
    this._renderMouthOverlay(ctx, inputState);
  }

  render(ctx, inputState, viewport) {
    // 1. 口元の薄いガイド輪郭（カメラ認識時）
    this._renderMouthOverlay(ctx, inputState);

    // 2. 上部お題カード（文字＋イラスト風口ガイド＋パワーメーター）
    this._renderPromptCard(ctx, viewport);

    // 3. 画面中央の風船
    if (this.cooldown <= 0) {
      this._renderBalloon(ctx, viewport);
    }

    // 4. 破裂エフェクト（衝撃波・紙吹雪・得点テキスト）
    this._renderEffects(ctx);

    // 5. 下部ヒントピル
    this._renderBottomHint(ctx, inputState, viewport);
  }

  _renderMouthOverlay(ctx, inputState) {
    const face = inputState?.face;
    if (!face?.detected || !face.landmarks) return;
    const lm = face.landmarks;
    const threshold = this._getThresholds();
    const isHigh = this.intensity >= threshold.high;
    const isActive = this.intensity >= threshold.min;

    ctx.save();
    ctx.beginPath();
    MOUTH_OUTER_LOOP.forEach((idx, i) => {
      const pt = lm[idx];
      if (!pt) return;
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();

    ctx.lineWidth = isHigh ? 4.5 : isActive ? 3.5 : 2.5;
    ctx.strokeStyle = isHigh
      ? 'rgba(250, 204, 21, 0.92)'
      : isActive
        ? 'rgba(52, 211, 153, 0.88)'
        : 'rgba(255, 255, 255, 0.58)';
    ctx.stroke();

    if (isActive) {
      ctx.fillStyle = isHigh
        ? 'rgba(250, 204, 21, 0.16)'
        : 'rgba(52, 211, 153, 0.12)';
      ctx.fill();
    }
    ctx.restore();
  }

  _renderPromptCard(ctx, viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const prompt = this.currentPrompt;
    const threshold = this._getThresholds(prompt);
    const isClearing = this.cooldown > 0;
    const isHighNow = this.intensity >= threshold.high;
    const isActiveNow = this.intensity >= threshold.min;

    const cardW = Math.min(W - 36, 760);
    const cardH = Math.min(118, Math.max(92, H * 0.16));
    const cardX = (W - cardW) * 0.5;
    const cardY = topHudHeight + 6;

    ctx.save();
    ctx.fillStyle = isClearing
      ? 'rgba(5, 150, 105, 0.94)'
      : 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = isClearing ? '#fde047' : isHighNow ? '#facc15' : prompt.color;
    ctx.lineWidth = isClearing || isHighNow ? 5.5 : 4.5;
    ctx.beginPath();
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();

    // 左端：お題文字バッジ（「あ」「う」「い」）
    const badgeSize = cardH - 22;
    const badgeX = cardX + 14;
    const badgeY = cardY + 11;
    ctx.fillStyle = prompt.color;
    ctx.beginPath();
    roundRectPath(ctx, badgeX, badgeY, badgeSize, badgeSize, 20);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(badgeSize * 0.66)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prompt.char, badgeX + badgeSize * 0.5, badgeY + badgeSize * 0.52);

    // イラスト風口ガイド
    const guideCx = badgeX + badgeSize + 52;
    const guideCy = cardY + cardH * 0.5;
    const guideR = Math.min(39, badgeSize * 0.44);
    this._renderMouthIllustration(ctx, guideCx, guideCy, guideR, prompt.id, isActiveNow);

    // 中央：案内テキスト
    const meterW = Math.min(188, Math.max(132, cardW * 0.25));
    const textLeft = guideCx + guideR + 22;
    const meterX = cardX + cardW - meterW - 20;
    const maxTextW = Math.max(120, meterX - textLeft - 14);

    const titleText = isClearing ? 'クリア！次の風船へ…' : prompt.guide;
    let fontSize = Math.min(30, Math.max(20, cardW * 0.04));
    ctx.font = `900 ${Math.round(fontSize)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    while (fontSize > 16 && ctx.measureText(titleText).width > maxTextW) {
      fontSize -= 2;
      ctx.font = `900 ${Math.round(fontSize)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(titleText, textLeft, cardY + cardH * 0.39);

    // サブ表記（得点目安）
    ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = isHighNow ? '#fde047' : '#cbd5e1';
    const subText = isHighNow
      ? '★ そのままキープで 30点！'
      : '通常 10点 ／ 大きく動かすと 30点';
    ctx.fillText(subText, textLeft, cardY + cardH * 0.69);

    // 右側：お口パワーメーター
    const meterH = 22;
    const meterY = cardY + cardH * 0.54;
    ctx.font = '800 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('お口パワー', meterX, meterY - 16);

    ctx.textAlign = 'right';
    ctx.fillStyle = isHighNow ? '#fde047' : isActiveNow ? '#6ee7b7' : '#94a3b8';
    ctx.fillText(
      isHighNow ? '★大！' : isActiveNow ? 'OK!' : `${Math.round(this.intensity * 100)}%`,
      meterX + meterW,
      meterY - 16
    );

    // メーター枠
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    roundRectPath(ctx, meterX, meterY, meterW, meterH, 11);
    ctx.fill();

    // メーター中身
    const fillW = Math.max(0, Math.min(1, this.intensity)) * meterW;
    if (fillW > 2) {
      ctx.fillStyle = isHighNow ? '#facc15' : isActiveNow ? '#34d399' : '#94a3b8';
      ctx.beginPath();
      roundRectPath(ctx, meterX, meterY, fillW, meterH, 11);
      ctx.fill();
    }

    // 10点ライン & ★30点ラインの目盛り
    const minX = meterX + threshold.min * meterW;
    const highX = meterX + threshold.high * meterW;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(minX, meterY - 3);
    ctx.lineTo(minX, meterY + meterH + 3);
    ctx.stroke();

    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(highX, meterY - 4);
    ctx.lineTo(highX, meterY + meterH + 4);
    ctx.stroke();

    ctx.font = '800 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('10', minX, meterY + meterH + 14);
    ctx.fillStyle = '#fde047';
    ctx.fillText('★30', highX, meterY + meterH + 14);

    ctx.restore();
  }

  _renderMouthIllustration(ctx, cx, cy, r, promptId, isActive) {
    const pulse = Math.sin(this.elapsed * 5.2) * (isActive ? 2.8 : 1.6);

    ctx.save();
    // 丸顔背景
    ctx.fillStyle = '#ffedd5';
    ctx.strokeStyle = isActive ? '#34d399' : '#fb923c';
    ctx.lineWidth = isActive ? 4 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // ほっぺ
    ctx.fillStyle = 'rgba(244, 63, 94, 0.25)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.5, cy + r * 0.14, r * 0.15, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.5, cy + r * 0.14, r * 0.15, 0, Math.PI * 2);
    ctx.fill();

    // 目
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(cx - r * 0.3, cy - r * 0.22, r * 0.085, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.3, cy - r * 0.22, r * 0.085, 0, Math.PI * 2);
    ctx.fill();

    // 口の形と動き矢印
    if (promptId === 'a') {
      // 大きく開けた「あ」
      ctx.fillStyle = '#b91c1c';
      ctx.strokeStyle = '#7f1d1d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.32, r * 0.25, r * 0.3 + pulse * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 舌
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.46, r * 0.15, r * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();

      // 上下の開き矢印
      this._drawSmallArrow(ctx, cx, cy - r * 0.02 - pulse * 0.5, 0, -1, '#ef4444');
      this._drawSmallArrow(ctx, cx, cy + r * 0.72 + pulse * 0.5, 0, 1, '#ef4444');
    } else if (promptId === 'u') {
      // 前にすぼめた「う」
      ctx.fillStyle = '#e11d48';
      ctx.strokeStyle = '#881337';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.32, r * 0.15 - pulse * 0.18, r * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#4c0519';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.32, r * 0.075, r * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();

      // 内向きにすぼめる矢印
      this._drawSmallArrow(ctx, cx - r * 0.42 + pulse * 0.5, cy + r * 0.32, 1, 0, '#0284c7');
      this._drawSmallArrow(ctx, cx + r * 0.42 - pulse * 0.5, cy + r * 0.32, -1, 0, '#0284c7');
    } else {
      // 口角を横に上げた笑顔の「い」
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.46, cy + r * 0.22);
      ctx.quadraticCurveTo(cx, cy + r * 0.15, cx + r * 0.46, cy + r * 0.22);
      ctx.quadraticCurveTo(cx, cy + r * 0.58, cx - r * 0.46, cy + r * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 歯の線
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.34, cy + r * 0.31);
      ctx.lineTo(cx + r * 0.34, cy + r * 0.31);
      ctx.stroke();

      // 左右外向きの矢印
      this._drawSmallArrow(ctx, cx - r * 0.62 - pulse * 0.5, cy + r * 0.22, -1, 0, '#059669');
      this._drawSmallArrow(ctx, cx + r * 0.62 + pulse * 0.5, cy + r * 0.22, 1, 0, '#059669');
    }

    ctx.restore();
  }

  _drawSmallArrow(ctx, x, y, dx, dy, color) {
    const len = 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(len, 0);
    ctx.lineTo(-len * 0.7, -5.2);
    ctx.lineTo(-len * 0.7, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _renderBalloon(ctx, viewport) {
    const prompt = this.currentPrompt;
    const threshold = this._getThresholds(prompt);
    const { cx, cy, minR, maxR } = this._getBalloonCenter(viewport);

    const easeSpawn = 1 - Math.pow(1 - this.balloonSpawnScale, 3);
    const baseR = minR + (maxR - minR) * this.progress;
    const isNearPop = this.progress > 0.78;
    const jitterX = isNearPop ? Math.sin(this.elapsed * 42) * 3.5 * ((this.progress - 0.78) / 0.22) : 0;
    const jitterY = isNearPop ? Math.cos(this.elapsed * 37) * 2.5 * ((this.progress - 0.78) / 0.22) : 0;
    const floatY = Math.sin(this.elapsed * 2.4) * 5;
    const r = baseR * easeSpawn;

    const isHighReady = this.highEffortTime >= 0.16 || this.peakIntensity >= threshold.high * 1.08;
    const isHighNow = this.intensity >= threshold.high;

    const bx = cx + jitterX;
    const by = cy + floatY + jitterY;

    ctx.save();

    // 周囲の進捗リング
    const ringR = maxR + 18;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.stroke();

    if (this.progress > 0.005) {
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * this.progress);
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.strokeStyle = isHighReady ? '#facc15' : '#34d399';
      ctx.stroke();
    }

    // 高スコア達成オーラ
    if (isHighReady || isHighNow) {
      const auraGrad = ctx.createRadialGradient(bx, by, r * 0.65, bx, by, r * 1.48);
      auraGrad.addColorStop(0, 'rgba(250, 204, 21, 0.48)');
      auraGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(bx, by, r * 1.48, 0, Math.PI * 2);
      ctx.fill();
    }

    // 風船のひも
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(bx, by + r * 1.08);
    ctx.bezierCurveTo(
      bx - 16,
      by + r * 1.28,
      bx + 18,
      by + r * 1.5,
      bx + Math.sin(this.elapsed * 3) * 10,
      by + r * 1.66
    );
    ctx.stroke();

    // 風船の結び目
    ctx.fillStyle = prompt.dark;
    ctx.beginPath();
    ctx.moveTo(bx - 10, by + r * 1.02);
    ctx.lineTo(bx + 10, by + r * 1.02);
    ctx.lineTo(bx + 14, by + r * 1.15);
    ctx.lineTo(bx - 14, by + r * 1.15);
    ctx.closePath();
    ctx.fill();

    // 風船本体（少し縦長の楕円）
    const bodyGrad = ctx.createRadialGradient(
      bx - r * 0.32,
      by - r * 0.32,
      r * 0.12,
      bx,
      by,
      r * 1.12
    );
    if (isHighReady) {
      bodyGrad.addColorStop(0, '#fef9c3');
      bodyGrad.addColorStop(0.55, prompt.highlight);
      bodyGrad.addColorStop(1, prompt.dark);
    } else {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.28, prompt.highlight);
      bodyGrad.addColorStop(0.88, prompt.color);
      bodyGrad.addColorStop(1, prompt.dark);
    }

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(bx, by, r * 0.96, r * 1.04, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = isHighReady ? 5.5 : 4;
    ctx.strokeStyle = isHighReady ? '#fef08a' : 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();

    // 光沢ハイライト
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(bx - r * 0.36, by - r * 0.34, r * 0.19, r * 0.32, 0.52, 0, Math.PI * 2);
    ctx.fill();

    // 風船中央のお題文字
    const charSize = Math.max(42, Math.round(r * 0.88));
    ctx.font = `900 ${charSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(6, Math.round(charSize * 0.14));
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.6)';
    ctx.strokeText(prompt.char, bx, by + 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(prompt.char, bx, by + 2);

    // 30点チャンスバッジ
    if (isHighReady) {
      const badgeW = 196;
      const badgeH = 38;
      const badgeX = cx - badgeW * 0.5;
      const badgeY = cy - ringR - badgeH - 8;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 19);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#451a03';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★ 30点チャンス！', cx, badgeY + badgeH * 0.5 + 1);
    }

    ctx.restore();
  }

  _renderEffects(ctx) {
    // 衝撃波
    for (const sw of this.shockwaves) {
      const t = sw.age / sw.life;
      const r = sw.startR + (sw.endR - sw.startR) * (1 - Math.pow(1 - t, 3));
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.lineWidth = 10 * (1 - t) + 2;
      ctx.strokeStyle = sw.color;
      ctx.stroke();
      ctx.restore();
    }

    // パーティクル
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.isConfetti) {
        ctx.fillRect(-p.size * 0.65, -p.size * 0.35, p.size * 1.3, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 中央フローティングテキスト
    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 64 : 54}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 11;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '900 26px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 7;
        ctx.strokeText(ft.subText, 0, 48);
        ctx.fillStyle = ft.isGold ? '#fef08a' : '#a7f3d0';
        ctx.fillText(ft.subText, 0, 48);
      }
      ctx.restore();
    }
  }

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';

    if (inputState?.isDebugMouse) {
      text = 'デバッグ：画面長押し・連打で膨らみます（上半分＝30点／下半分＝10点）';
    } else if (!this.faceDetected) {
      text = 'お顔をカメラの中央に映してください';
    }

    if (!text) return;

    ctx.save();
    ctx.font = '800 19px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 46);
    const pillH = 44;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 18;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    roundRectPath(ctx, pillX, pillY, pillW, pillH, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, pillY + pillH * 0.5 + 1);
    ctx.restore();
  }

  getResult(aborted = false) {
    return {
      score: this.score,
      count: this.poppedTotal,
      countLabel: '割った数',
      countUnit: '個',
      aborted,
      breakdown: [
        { label: '大きく動かせた（30点）', count: this.highCount, unit: '個', color: '#f59e0b' },
        { label: '通常クリア（10点）', count: this.normalCount, unit: '個', color: '#0f766e' },
        { label: 'あ', count: this.countsByChar.a || 0, unit: '個', color: '#ef4444' },
        { label: 'う', count: this.countsByChar.u || 0, unit: '個', color: '#0ea5e9' },
        { label: 'い', count: this.countsByChar.i || 0, unit: '個', color: '#10b981' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
  }
}
