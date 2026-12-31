import { BaseGame } from '../../core/baseGame.js?v=1.0.1';
import { MOUTH_OUTER_LOOP } from '../../core/faceDetector.js?v=1.0.1';
import { drawRoundRect } from '../../core/handGestureUtils.js?v=1.0.1';

const HOLD_CLEAR_SEC = 0.25;
const CLEAR_AFTERGLOW_SEC = 0.56;

const ACTIONS = {
  eat: {
    id: 'eat',
    title: 'あ〜ん！',
    guide: '口を大きく開けてパクッ！',
    color: '#ef4444',
    accent: '#f97316',
    items: [
      { emoji: '🍣', name: 'お寿司' },
      { emoji: '🍙', name: 'おにぎり' },
      { emoji: '🍰', name: 'ケーキ' },
      { emoji: '🍡', name: 'おだんご' },
      { emoji: '🍔', name: 'ハンバーガー' }
    ],
    thresholds: {
      easy: { min: 0.2, high: 0.44 },
      normal: { min: 0.3, high: 0.56 }
    }
  },
  blow: {
    id: 'blow',
    title: 'ふ〜っ！',
    guide: '口をすぼめて冷まそう！',
    color: '#0ea5e9',
    accent: '#38bdf8',
    items: [
      { emoji: '🍜', name: 'アツアツラーメン' },
      { emoji: '🐙', name: 'たこ焼き' },
      { emoji: '🍵', name: 'あついお茶' },
      { emoji: '🍲', name: 'おなべ' },
      { emoji: '🍛', name: 'カレーライス' }
    ],
    thresholds: {
      easy: { min: 0.24, high: 0.48 },
      normal: { min: 0.35, high: 0.62 }
    }
  },
  smile: {
    id: 'smile',
    title: 'にっこり！',
    guide: 'おいし〜い笑顔を作ろう！',
    color: '#ec4899',
    accent: '#f472b6',
    items: [
      { emoji: '😊', name: 'おいし〜い！' },
      { emoji: '🍨', name: 'ごほうびアイス' },
      { emoji: '🍓', name: 'あま〜いいちご' }
    ],
    thresholds: {
      easy: { min: 0.2, high: 0.44 },
      normal: { min: 0.32, high: 0.56 }
    }
  }
};

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

function getRawFeatures(blendshapes) {
  if (!blendshapes) {
    return { jawOpen: 0, puckerRaw: 0, smileRaw: 0 };
  }
  const jawOpen = blendshapes.jawOpen ?? 0;
  const mouthPucker = blendshapes.mouthPucker ?? 0;
  const mouthFunnel = blendshapes.mouthFunnel ?? 0;
  const smileAvg = ((blendshapes.mouthSmileLeft ?? 0) + (blendshapes.mouthSmileRight ?? 0)) * 0.5;
  const stretchAvg =
    ((blendshapes.mouthStretchLeft ?? 0) + (blendshapes.mouthStretchRight ?? 0)) * 0.5;
  return {
    jawOpen,
    puckerRaw: Math.max(mouthPucker, mouthPucker * 0.72 + mouthFunnel * 0.55),
    smileRaw: Math.max(smileAvg, smileAvg * 0.75 + stretchAvg * 0.55, stretchAvg * 0.85)
  };
}

/**
 * Game 6: もぐもぐグルメ食堂（FaceLandmarker・案A）
 * - 「あ〜ん！」（口を大きく開けてパクッ！）：食べ物が口元へ吸い込まれる
 * - 「ふ〜っ！」（口をすぼめて冷ます）：湯気が吹き飛んで消える
 * - 「にっこり！」（おいし〜い笑顔）：ハート＆花が舞うボーナス
 * - 改善点：0.25秒の短時間キープでテンポよくクリア＋カウントダウン中の自動ニュートラル顔補正
 */
export class MoguMoguGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.turnIndex = 0;
    this.currentAction = ACTIONS.eat;
    this.currentDish = ACTIONS.eat.items[0];
    this.lastActionId = null;

    this.holdProgress = 0; // 0..1
    this.intensity = 0;
    this.peakIntensity = 0;
    this.clearTimer = 0;
    this.dishSlide = 0;
    this.lastClearedHigh = false;
    this.faceDetected = false;
    this.mouthCenter = null;

    // 自動ニュートラル顔キャリブレーション
    this.neutralSamples = { jawOpen: [], puckerRaw: [], smileRaw: [] };
    this.baseline = { jawOpen: 0, puckerRaw: 0, smileRaw: 0 };
    this.baselineReady = false;

    this.score = 0;
    this.clearTotal = 0;
    this.highCount = 0;
    this.normalCount = 0;
    this.countsByAction = { eat: 0, blow: 0, smile: 0 };

    this.steams = [];
    this.particles = [];
    this.floatingTexts = [];
    this.flyDish = null;
  }

  getRequiredModel() {
    return 'face';
  }

  init() {
    this.elapsed = 0;
    this.turnIndex = 0;
    this.lastActionId = null;
    this.holdProgress = 0;
    this.intensity = 0;
    this.peakIntensity = 0;
    this.clearTimer = 0;
    this.dishSlide = 0;
    this.lastClearedHigh = false;
    this.faceDetected = false;
    this.mouthCenter = null;

    this.neutralSamples = { jawOpen: [], puckerRaw: [], smileRaw: [] };
    this.baseline = { jawOpen: 0, puckerRaw: 0, smileRaw: 0 };
    this.baselineReady = false;

    this.score = 0;
    this.clearTotal = 0;
    this.highCount = 0;
    this.normalCount = 0;
    this.countsByAction = { eat: 0, blow: 0, smile: 0 };

    this.steams = [];
    this.particles = [];
    this.floatingTexts = [];
    this.flyDish = null;

    this._nextDish();
  }

  onCountdownFrame(_dt, inputState) {
    if (inputState?.isDebugMouse || !inputState?.face?.detected) return;
    const f = getRawFeatures(inputState.face.blendshapes);
    this.neutralSamples.jawOpen.push(f.jawOpen);
    this.neutralSamples.puckerRaw.push(f.puckerRaw);
    this.neutralSamples.smileRaw.push(f.smileRaw);
    if (this.neutralSamples.jawOpen.length > 60) {
      this.neutralSamples.jawOpen.shift();
      this.neutralSamples.puckerRaw.shift();
      this.neutralSamples.smileRaw.shift();
    }
  }

  _finalizeBaseline() {
    if (this.baselineReady) return;
    this.baselineReady = true;
    if (this.neutralSamples.jawOpen.length > 0) {
      // 上限キャップを設けて、カウントダウン中に動いていても誤ロックしないようにする
      this.baseline = {
        jawOpen: Math.min(0.18, median(this.neutralSamples.jawOpen)),
        puckerRaw: Math.min(0.28, median(this.neutralSamples.puckerRaw)),
        smileRaw: Math.min(0.22, median(this.neutralSamples.smileRaw))
      };
    }
  }

  _getThresholds(action = this.currentAction) {
    const strictness = this.settings.strictness === 'normal' ? 'normal' : 'easy';
    return action.thresholds[strictness];
  }

  _nextDish() {
    // 3品ごとに「おいし〜い！」笑顔ボーナスを挟む食堂リズム
    let actionId;
    if (this.turnIndex > 0 && this.turnIndex % 3 === 2) {
      actionId = 'smile';
    } else {
      const pool = ['eat', 'blow'];
      if (this.lastActionId === 'eat') actionId = 'blow';
      else if (this.lastActionId === 'blow') actionId = 'eat';
      else actionId = pool[Math.floor(Math.random() * pool.length)];
    }

    this.turnIndex += 1;
    this.lastActionId = actionId;
    this.currentAction = ACTIONS[actionId];
    const items = this.currentAction.items;
    this.currentDish = items[Math.floor(Math.random() * items.length)];
    this.holdProgress = 0;
    this.intensity = 0;
    this.peakIntensity = 0;
    this.dishSlide = 0;
    this.flyDish = null;

    // ふ〜っ用の湯気を準備
    this.steams = [];
    if (actionId === 'blow') {
      for (let i = 0; i < 6; i += 1) {
        this.steams.push({
          ox: (i - 2.5) * 20,
          oy: -i * 12,
          phase: i * 1.1,
          blownX: 0,
          alpha: 0.78
        });
      }
    }
  }

  _evaluateIntensity(actionId, blendshapes) {
    const raw = getRawFeatures(blendshapes);
    const adjJaw = Math.max(0, raw.jawOpen - this.baseline.jawOpen * 0.85);
    const adjPucker = Math.max(0, raw.puckerRaw - this.baseline.puckerRaw * 0.85);
    const adjSmile = Math.max(0, raw.smileRaw - this.baseline.smileRaw * 0.85);

    if (actionId === 'eat') {
      return clamp01(adjJaw - Math.max(0, adjPucker - 0.35) * 0.45);
    }
    if (actionId === 'blow') {
      return clamp01(
        adjPucker - Math.max(0, adjJaw - 0.35) * 0.5 - Math.max(0, adjSmile - 0.28) * 0.45
      );
    }
    if (actionId === 'smile') {
      return clamp01(
        adjSmile - Math.max(0, adjPucker - 0.32) * 0.48 - Math.max(0, adjJaw - 0.42) * 0.32
      );
    }
    return 0;
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'クリック／長押しで食事アクションをテストできます（上＝30点／下＝10点）';
    }
    return 'リラックスしてお顔を枠に入れて準備しましょう';
  }

  onDebugClick(inputState, viewport) {
    if (this.clearTimer > 0) return;
    const threshold = this._getThresholds();
    const isUpper = (inputState?.pointer?.y ?? viewport.height * 0.5) < viewport.height * 0.5;
    const sim = isUpper ? Math.min(1, threshold.high * 1.15) : (threshold.min + threshold.high) * 0.48;
    this.intensity = sim;
    this.peakIntensity = Math.max(this.peakIntensity, sim);
    this.holdProgress = Math.min(1, this.holdProgress + 0.58);
    if (this.holdProgress >= 1) {
      this._clearCurrent(viewport);
    }
  }

  _getDishAnchor(viewport) {
    return {
      x: viewport.width * 0.5,
      y: viewport.height - 118
    };
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this._finalizeBaseline();
    this.dishSlide = Math.min(1, this.dishSlide + dt * 5);

    this._updateEffects(dt);

    // 口元中心 coordinates（吸い込みアニメや風の起点）
    const lm = inputState?.face?.landmarks;
    if (lm && lm[13] && lm[14]) {
      this.mouthCenter = {
        x: (lm[13].x + lm[14].x) * 0.5,
        y: (lm[13].y + lm[14].y) * 0.5
      };
    } else if (!inputState?.isDebugMouse) {
      this.mouthCenter = null;
    }

    // クリア余韻アニメ中
    if (this.clearTimer > 0) {
      this.clearTimer = Math.max(0, this.clearTimer - dt);
      if (this.flyDish) {
        this.flyDish.t = Math.min(1, this.flyDish.t + dt * 2.5);
      }
      if (this.currentAction.id === 'blow') {
        for (const s of this.steams) {
          s.blownX += dt * 360;
          s.alpha = Math.max(0, s.alpha - dt * 2.4);
        }
      }
      if (this.clearTimer === 0) {
        this._nextDish();
      }
      return;
    }

    const threshold = this._getThresholds();
    let cur = 0;

    if (inputState?.isDebugMouse) {
      this.faceDetected = true;
      this.mouthCenter = { x: viewport.width * 0.5, y: viewport.height * 0.44 };
      if (inputState.pointer?.isDown) {
        const isUpper = (inputState.pointer.y ?? viewport.height * 0.5) < viewport.height * 0.5;
        cur = isUpper ? Math.min(1, threshold.high * 1.15) : (threshold.min + threshold.high) * 0.48;
      }
    } else {
      const face = inputState?.face;
      this.faceDetected = Boolean(face && face.detected);
      if (this.faceDetected) {
        cur = this._evaluateIntensity(this.currentAction.id, face.blendshapes);
      }
    }

    this.intensity = cur;

    // 動作中の湯気アニメーション（ふ〜っ）
    if (this.currentAction.id === 'blow' && cur >= threshold.min * 0.6) {
      for (const s of this.steams) {
        s.blownX = Math.min(180, s.blownX + dt * (90 + cur * 220));
      }
    }

    // 0.25秒の短時間キープ判定
    if (cur >= threshold.min) {
      this.holdProgress = Math.min(1, this.holdProgress + dt / HOLD_CLEAR_SEC);
      this.peakIntensity = Math.max(this.peakIntensity, cur);
    } else {
      this.holdProgress = Math.max(0, this.holdProgress - dt * 1.6);
      if (this.holdProgress === 0) {
        this.peakIntensity = 0;
      }
    }

    if (this.holdProgress >= 1) {
      this._clearCurrent(viewport);
    }
  }

  _clearCurrent(viewport) {
    const action = this.currentAction;
    const threshold = this._getThresholds(action);
    const isHigh = this.peakIntensity >= threshold.high;
    const points = isHigh ? 30 : 10;

    this.score += points;
    this.clearTotal += 1;
    this.countsByAction[action.id] = (this.countsByAction[action.id] || 0) + 1;
    if (isHigh) this.highCount += 1;
    else this.normalCount += 1;

    this.lastClearedHigh = isHigh;
    this.clearTimer = CLEAR_AFTERGLOW_SEC;

    if (action.id === 'eat') {
      this.audioManager.playMoguChomp(isHigh);
    } else if (action.id === 'blow') {
      this.audioManager.playBlowClear(isHigh);
    } else {
      this.audioManager.playSmileChime(isHigh);
    }

    this.onScoreChange(this.score);
    const subMap = {
      eat: isHigh ? '大口パクッ！お見事！' : 'パクッ！おいしい！',
      blow: isHigh ? 'よく冷めたね！最高！' : 'ふ〜っ！冷めたよ！',
      smile: isHigh ? 'すてきな笑顔！+30！' : 'にっこり笑顔！'
    };
    this.onScorePopup({
      text: `+${points}!`,
      subText: subMap[action.id],
      isGold: isHigh,
      color: action.color
    });

    const dishAnchor = this._getDishAnchor(viewport);
    const targetPt = this.mouthCenter || { x: viewport.width * 0.5, y: viewport.height * 0.44 };

    // 食べ物が口へ吸い込まれる演出
    if (action.id === 'eat') {
      this.flyDish = {
        emoji: this.currentDish.emoji,
        fromX: dishAnchor.x,
        fromY: dishAnchor.y - 26,
        toX: targetPt.x,
        toY: targetPt.y,
        t: 0
      };
    }

    // エフェクト粒子（ハート・花・星・風）
    const fxPt = action.id === 'smile' ? targetPt : { x: dishAnchor.x, y: dishAnchor.y - 28 };
    const count = isHigh ? 24 : 14;
    const emojiList = action.id === 'smile'
      ? ['💖', '🌸', '✨', '🌼']
      : action.id === 'blow'
        ? ['💨', '✨', '🫧', '❄️']
        : ['✨', '⭐', '😋', '🌟'];
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = (isHigh ? 140 : 100) + Math.random() * 140;
      this.particles.push({
        x: fxPt.x,
        y: fxPt.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        emoji: i % 2 === 0 ? emojiList[i % emojiList.length] : null,
        color: isHigh ? '#fde047' : action.accent,
        size: 6 + Math.random() * 6,
        age: 0,
        life: 0.65 + Math.random() * 0.25
      });
    }

    this.floatingTexts.push({
      x: fxPt.x,
      y: fxPt.y - 34,
      vy: -62,
      text: isHigh ? `★ +${points}!` : `+${points}!`,
      subText: action.id === 'eat' ? 'パクッ！' : action.id === 'blow' ? 'ふ〜っ♪' : 'おいし〜い！',
      isGold: isHigh,
      age: 0,
      life: 0.85
    });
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
      p.vy += 180 * dt;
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

  renderCountdownOverlay(ctx, inputState) {
    this._renderMouthOverlay(ctx, inputState);
  }

  render(ctx, inputState, viewport) {
    // 1. 口元の薄いガイド輪郭
    this._renderMouthOverlay(ctx, inputState);

    // 2. 上部お題カード（動作名・イラスト口ガイド・パワーメーター）
    this._renderPromptCard(ctx, viewport);

    // 3. 下部カウンターとお皿の料理
    this._renderDishCounter(ctx, viewport);

    // 4. 吸い込まれる料理アニメ（「あ〜ん！」クリア時）
    if (this.flyDish) {
      const t = 1 - Math.pow(1 - this.flyDish.t, 3);
      const x = this.flyDish.fromX + (this.flyDish.toX - this.flyDish.fromX) * t;
      const y = this.flyDish.fromY + (this.flyDish.toY - this.flyDish.fromY) * t;
      const scale = 1 - t * 0.72;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t * 0.85);
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.font = '88px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.flyDish.emoji, 0, 0);
      ctx.restore();
    }

    // 5. パーティクル・フローティング得点
    this._renderEffects(ctx);

    // 6. 下部ヒントピル（未検出・デバッグ時）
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
        ? 'rgba(52, 211, 153, 0.9)'
        : 'rgba(255, 255, 255, 0.56)';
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
    const action = this.currentAction;
    const threshold = this._getThresholds(action);
    const isClearing = this.clearTimer > 0;
    const isHighNow = this.intensity >= threshold.high;
    const isActiveNow = this.intensity >= threshold.min;

    const cardW = Math.min(W - 36, 760);
    const cardH = Math.min(112, Math.max(88, H * 0.15));
    const cardX = (W - cardW) * 0.5;
    const cardY = topHudHeight + 6;

    ctx.save();
    ctx.fillStyle = isClearing ? 'rgba(5, 150, 105, 0.94)' : 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = isClearing ? '#fde047' : isHighNow ? '#facc15' : action.color;
    ctx.lineWidth = isClearing || isHighNow ? 5.5 : 4.5;
    ctx.beginPath();
    drawRoundRect(ctx, cardX, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();

    // イラスト風口ガイド
    const guideR = Math.min(36, (cardH - 22) * 0.5);
    const guideCx = cardX + 20 + guideR;
    const guideCy = cardY + cardH * 0.5;
    this._renderMouthGuide(ctx, guideCx, guideCy, guideR, action.id, isActiveNow);

    // 動作名＆ガイドテキスト
    const meterW = Math.min(184, Math.max(130, cardW * 0.25));
    const meterX = cardX + cardW - meterW - 20;
    const textLeft = guideCx + guideR + 18;

    ctx.font = '900 30px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = isClearing ? '#fef08a' : '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(isClearing ? 'クリア！' : action.title, textLeft, cardY + cardH * 0.36);

    ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = isHighNow ? '#fde047' : '#e2e8f0';
    ctx.fillText(
      isClearing ? '次の料理がくるよ…' : `${action.guide}（${this.currentDish.name}）`,
      textLeft,
      cardY + cardH * 0.69
    );

    // お口パワーメーター
    const meterH = 20;
    const meterY = cardY + cardH * 0.52;
    ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('お口パワー', meterX, meterY - 14);
    ctx.textAlign = 'right';
    ctx.fillStyle = isHighNow ? '#fde047' : isActiveNow ? '#6ee7b7' : '#94a3b8';
    ctx.fillText(isHighNow ? '★30!' : isActiveNow ? 'OK!' : `${Math.round(this.intensity * 100)}%`, meterX + meterW, meterY - 14);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    drawRoundRect(ctx, meterX, meterY, meterW, meterH, 10);
    ctx.fill();

    const fillW = Math.max(0, Math.min(1, this.intensity)) * meterW;
    if (fillW > 2) {
      ctx.fillStyle = isHighNow ? '#facc15' : isActiveNow ? '#34d399' : '#94a3b8';
      ctx.beginPath();
      drawRoundRect(ctx, meterX, meterY, fillW, meterH, 10);
      ctx.fill();
    }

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

    // ホールド進捗バー（0.25秒で即クリア）
    if (!isClearing && this.holdProgress > 0) {
      ctx.fillStyle = isHighNow ? '#facc15' : '#34d399';
      ctx.beginPath();
      drawRoundRect(ctx, cardX + 20, cardY + cardH - 9, (cardW - 40) * this.holdProgress, 5, 2.5);
      ctx.fill();
    }

    ctx.restore();
  }

  _renderMouthGuide(ctx, cx, cy, r, actionId, isActive) {
    const pulse = Math.sin(this.elapsed * 5.6) * (isActive ? 2.8 : 1.5);
    ctx.save();
    ctx.fillStyle = '#ffedd5';
    ctx.strokeStyle = isActive ? '#34d399' : '#fb923c';
    ctx.lineWidth = isActive ? 4 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 目
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(cx - r * 0.3, cy - r * 0.22, r * 0.085, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.3, cy - r * 0.22, r * 0.085, 0, Math.PI * 2);
    ctx.fill();

    if (actionId === 'eat') {
      ctx.fillStyle = '#b91c1c';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.3, r * 0.26, r * 0.3 + pulse * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.45, r * 0.14, r * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (actionId === 'blow') {
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.32, r * 0.14, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(cx + r * 0.44 + pulse * 0.8, cy + r * 0.3, r * 0.09, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.66 + pulse, cy + r * 0.24, r * 0.06, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ec4899';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.45, cy + r * 0.2);
      ctx.quadraticCurveTo(cx, cy + r * 0.14, cx + r * 0.45, cy + r * 0.2);
      ctx.quadraticCurveTo(cx, cy + r * 0.58, cx - r * 0.45, cy + r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderDishCounter(ctx, viewport) {
    const { width: W, height: H } = viewport;
    const anchor = this._getDishAnchor(viewport);
    const slide = 1 - Math.pow(1 - this.dishSlide, 3);
    const xOffset = (1 - slide) * 180;
    const plateX = anchor.x + xOffset;
    const plateY = anchor.y;

    ctx.save();
    // 食堂カウンター（画面下部）
    ctx.fillStyle = 'rgba(120, 53, 15, 0.72)';
    ctx.fillRect(0, H - 72, W, 72);
    ctx.fillStyle = 'rgba(254, 243, 199, 0.7)';
    ctx.fillRect(0, H - 74, W, 4);

    // お皿
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = this.currentAction.color;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(plateX, plateY + 24, 110, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 料理（eat クリア時はflyDishで飛んでいくので非表示）
    if (!(this.clearTimer > 0 && this.currentAction.id === 'eat')) {
      const bounce = this.holdProgress > 0 ? Math.sin(this.elapsed * 26) * 4 * this.holdProgress : 0;
      const lift = this.currentAction.id === 'eat' ? this.holdProgress * 42 : 0;
      ctx.save();
      ctx.translate(plateX + bounce, plateY - 26 - lift);
      ctx.scale(1 + this.holdProgress * 0.14, 1 + this.holdProgress * 0.14);
      ctx.font = '88px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.currentDish.emoji, 0, 0);
      ctx.restore();
    }

    // 「ふ〜っ！」の白い湯気
    if (this.currentAction.id === 'blow') {
      for (const s of this.steams) {
        const wave = Math.sin(this.elapsed * 4.5 + s.phase) * 8;
        ctx.save();
        ctx.globalAlpha = s.alpha * (1 - this.holdProgress * 0.35);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(plateX + s.ox + wave + s.blownX, plateY - 76 + s.oy, 14 + Math.sin(s.phase) * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 料理周囲のホールド進捗リング
    if (this.clearTimer <= 0 && this.holdProgress > 0.02) {
      ctx.beginPath();
      ctx.arc(plateX, plateY - 12, 74, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * this.holdProgress);
      ctx.strokeStyle = this.intensity >= this._getThresholds().high ? '#facc15' : '#34d399';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    ctx.restore();
  }

  _renderEffects(ctx) {
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.emoji) {
        ctx.font = '28px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.emoji, p.x, p.y);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 46 : 38}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '800 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 6;
        ctx.strokeText(ft.subText, 0, 30);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(ft.subText, 0, 30);
      }
      ctx.restore();
    }
  }

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';
    if (inputState?.isDebugMouse) {
      text = 'デバッグ：クリック・長押しでクリア（上半分＝30点／下半分＝10点）';
    } else if (!this.faceDetected) {
      text = 'お顔をカメラの中央に映してください';
    }
    if (!text) return;

    ctx.save();
    ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 40);
    const pillH = 36;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 12;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, pillX, pillY, pillW, pillH, 18);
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
      count: this.clearTotal,
      countLabel: 'クリア数',
      countUnit: '回',
      aborted,
      breakdown: [
        { label: '大満足（30点）', count: this.highCount, unit: '回', color: '#f59e0b' },
        { label: '通常クリア（10点）', count: this.normalCount, unit: '回', color: '#0f766e' },
        { label: 'あ〜ん（食べる）', count: this.countsByAction.eat || 0, unit: '回', color: '#ef4444' },
        { label: 'ふ〜っ（冷ます）', count: this.countsByAction.blow || 0, unit: '回', color: '#0ea5e9' },
        { label: 'にっこり（笑顔）', count: this.countsByAction.smile || 0, unit: '回', color: '#ec4899' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
    this.steams = [];
    this.flyDish = null;
  }
}
