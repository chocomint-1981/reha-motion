import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import { drawRoundRect } from '../../core/handGestureUtils.js?v=1.0.13';

const HEIGHT_PRESETS = {
  low: {
    slightH: 0.065,
    normalH: 0.14,
    highH: 0.24,
    highRoom: 0.82
  },
  standard: {
    slightH: 0.08,
    normalH: 0.2,
    highH: 0.31,
    highRoom: 0.88
  },
  high: {
    slightH: 0.09,
    normalH: 0.26,
    highH: 0.38,
    highRoom: 0.92
  }
};

const REP_COOLDOWN_SEC = 0.8;

const TIER_CONFIG = {
  1: { points: 10, label: '小ブースター！', color: '#0284c7', isGold: false },
  2: { points: 30, label: '大ブースター！', color: '#10b981', isGold: false },
  3: { points: 50, label: 'スーパー点火！', color: '#f59e0b', isGold: true }
};

const MILESTONES = [
  { alt: 333, name: 'タワー突破', emoji: '🗼' },
  { alt: 800, name: '雲の上へ', emoji: '☁️' },
  { alt: 1500, name: '成層圏突入', emoji: '🌅' },
  { alt: 2500, name: '宇宙に到着', emoji: '🛰️' },
  { alt: 3800, name: '月面到達', emoji: '🌕' }
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(hexA, hexB, t) {
  const ct = clamp(t, 0, 1);
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, ct));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, ct));
  const bl = Math.round(lerp(a & 255, b & 255, ct));
  return `rgb(${r}, ${g}, ${bl})`;
}

/**
 * Game 3: ロケット立ち上がり（高さ × 立ち上がり速度で高度アップ）
 * - カウントダウン前に「座った姿勢で基準を登録」で両肩中点の Y 座標を記録
 * - 立ち上がり中（上向き）の「到達高さ」と「ピーク上昇速度」を計測
 * - ゆっくり座って基準付近まで戻るとロケット噴射＆高度上昇（0.8秒クールダウン）
 */
export class SitToStandGame extends BaseGame {
  constructor(context) {
    super(context);
    this.seatedYRatio = 0.72;
    this.seatedY = 500;
    this.slightLineY = 440;
    this.normalLineY = 360;
    this.highLineY = 260;
    this.returnLineY = 475;

    this.state = 'seated'; // 'seated' | 'standing'
    this.peakTier = 0; // 0..3
    this.peakY = 500;
    this.peakNormSpeed = 0;
    this.currentNormSpeed = 0;
    this.yHistory = [];

    this.cooldown = 0;
    this.elapsed = 0;
    this.lastRepBannerTimer = 0;
    this.launchTimer = 0;
    this.lastLaunchPower = 0;
    this.lastMilestoneIdx = -1;

    this.score = 0;
    this.targetAltitude = 0;
    this.displayAltitude = 0;
    this.repCount = 0;
    this.slightCount = 0;
    this.normalCount = 0;
    this.fullExtCount = 0;
    this.speedBonusCount = 0;

    this.particles = [];
    this.shaftFlames = [];
    this.floatingTexts = [];
    this.stars = Array.from({ length: 24 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.2 + Math.random() * 1.8
    }));
  }

  init(viewport) {
    this.state = 'seated';
    this.peakTier = 0;
    this.peakY = this.seatedY;
    this.peakNormSpeed = 0;
    this.currentNormSpeed = 0;
    this.yHistory = [];

    this.cooldown = 0;
    this.elapsed = 0;
    this.lastRepBannerTimer = 0;
    this.launchTimer = 0;
    this.lastLaunchPower = 0;
    this.lastMilestoneIdx = -1;

    this.score = 0;
    this.targetAltitude = 0;
    this.displayAltitude = 0;
    this.repCount = 0;
    this.slightCount = 0;
    this.normalCount = 0;
    this.fullExtCount = 0;
    this.speedBonusCount = 0;

    this.particles = [];
    this.shaftFlames = [];
    this.floatingTexts = [];

    this.seatedYRatio = 0.72;
    this._computeLines(viewport);
  }

  onResize(viewport) {
    this._computeLines(viewport);
  }

  needsCalibration() {
    return true;
  }

  getCalibrationConfig() {
    return {
      buttonText: '座った姿勢で基準を登録',
      hint: '椅子に座り、両肩が画面に映った状態で下のボタンを押してください'
    };
  }

  calibrate(inputState, viewport) {
    const { height: H } = viewport;
    if (inputState?.isDebugMouse) {
      const py = inputState.pointer?.y ?? H * 0.72;
      this.seatedYRatio = Math.min(0.88, Math.max(0.48, py / H));
      this._computeLines(viewport);
      return { ok: true };
    }

    const shoulderMid = inputState?.body?.shoulderMid;
    if (!shoulderMid) {
      return {
        ok: false,
        message: '両肩が検出できませんでした。カメラに上半身が映るように座ってからもう一度押してください。'
      };
    }

    this.seatedYRatio = Math.min(0.9, Math.max(0.38, shoulderMid.y / H));
    this._computeLines(viewport);
    return { ok: true };
  }

  getCountdownHint(isDebugMouse) {
    return isDebugMouse
      ? 'マウスを素早く上げ下げしてロケット発射をテストできます'
      : '高く・勢いよく立って、ゆっくり座るとロケットが発射！';
  }

  _computeLines(viewport) {
    const { height: H, topHudHeight } = viewport;
    const preset = HEIGHT_PRESETS[this.settings.targetHeight] || HEIGHT_PRESETS.standard;

    const seatedY = Math.min(H - 36, Math.max(topHudHeight + 130, this.seatedYRatio * H));
    const headroom = Math.max(110, seatedY - (topHudHeight + 40));

    const highRise = Math.max(96, Math.min(H * preset.highH, headroom * preset.highRoom));
    const normalRise = Math.max(64, Math.min(H * preset.normalH, highRise * 0.64));
    const slightRise = Math.max(22, Math.min(H * preset.slightH, normalRise * 0.45));

    this.seatedY = seatedY;
    this.highLineY = Math.max(topHudHeight + 18, seatedY - highRise);
    this.normalLineY = Math.max(this.highLineY + 32, seatedY - normalRise);
    this.slightLineY = Math.max(this.normalLineY + 32, seatedY - slightRise);
    this.returnLineY = seatedY - Math.max(14, Math.min(slightRise * 0.45, 28));
  }

  _getCurrentShoulderY(inputState) {
    if (inputState?.isDebugMouse) {
      return inputState.pointer?.y ?? null;
    }
    return inputState?.body?.shoulderMid?.y ?? null;
  }

  _getCurrentShoulderX(inputState, viewport) {
    if (inputState?.isDebugMouse) {
      return inputState.pointer?.x ?? viewport.width * 0.56;
    }
    return inputState?.body?.shoulderMid?.x ?? viewport.width * 0.56;
  }

  _getShaftRect(viewport) {
    const top = viewport.topHudHeight + 12;
    const bottom = viewport.height - 22;
    return {
      x: 16,
      y: top,
      w: 146,
      h: Math.max(220, bottom - top)
    };
  }

  _getStageInfo(altitude) {
    let current = { alt: 0, name: '地上発射台', emoji: '🌱' };
    let next = MILESTONES[0];
    for (let i = 0; i < MILESTONES.length; i += 1) {
      if (altitude >= MILESTONES[i].alt) {
        current = MILESTONES[i];
        next = MILESTONES[i + 1] || null;
      } else {
        next = MILESTONES[i];
        break;
      }
    }
    return { current, next };
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.lastRepBannerTimer = Math.max(0, this.lastRepBannerTimer - dt);
    this.launchTimer = Math.max(0, this.launchTimer - dt);

    // 高度カウンターを滑らかに追従させる
    if (this.displayAltitude < this.targetAltitude) {
      const diff = this.targetAltitude - this.displayAltitude;
      this.displayAltitude += Math.max(diff * Math.min(1, dt * 6.5), Math.min(diff, 40 * dt));
    }

    const currentY = this._getCurrentShoulderY(inputState);
    const currentX = this._getCurrentShoulderX(inputState, viewport);
    const riseSpan = Math.max(80, this.seatedY - this.highLineY);

    // 上向き移動速度（直近4サンプル移動平均でブレを軽減）
    if (currentY !== null) {
      this.yHistory.push({ y: currentY, t: this.elapsed });
      if (this.yHistory.length > 5) this.yHistory.shift();
      const oldest = this.yHistory[0];
      const dtWin = this.elapsed - oldest.t;
      if (dtWin >= 0.03 && oldest.y > currentY) {
        const upSpeedPx = (oldest.y - currentY) / dtWin;
        this.currentNormSpeed = clamp(upSpeedPx / riseSpan, 0, 3.2);
      } else {
        this.currentNormSpeed = Math.max(0, this.currentNormSpeed - dt * 5);
      }
    }

    if (this.cooldown === 0 && currentY !== null) {
      if (this.state === 'seated') {
        if (currentY <= this.slightLineY) {
          this.state = 'standing';
          this.peakY = currentY;
          this.peakNormSpeed = this.currentNormSpeed;
          this.peakTier =
            currentY <= this.highLineY ? 3 : currentY <= this.normalLineY ? 2 : 1;
        }
      } else {
        // 立ち上がり中は最高点とピーク上昇速度を記録
        if (currentY < this.peakY) {
          this.peakY = currentY;
        }
        if (this.currentNormSpeed > this.peakNormSpeed) {
          this.peakNormSpeed = this.currentNormSpeed;
        }
        if (currentY <= this.highLineY && this.peakTier < 3) {
          this.peakTier = 3;
        } else if (currentY <= this.normalLineY && this.peakTier < 2) {
          this.peakTier = 2;
        }

        // ゆっくり座って基準付近に戻ったらロケット噴射＆カウント完了
        if (currentY >= this.returnLineY) {
          this._completeRep(currentX, currentY, viewport);
        }
      }
    }

    // 噴射炎パーティクル（発射時）
    if (this.launchTimer > 0) {
      const shaft = this._getShaftRect(viewport);
      const count = this.lastLaunchPower >= 2 ? 3 : 2;
      for (let i = 0; i < count; i += 1) {
        this.shaftFlames.push({
          x: shaft.x + shaft.w * 0.5 + (Math.random() - 0.5) * 24,
          y: shaft.y + shaft.h * 0.62,
          vx: (Math.random() - 0.5) * 50,
          vy: 140 + Math.random() * 160,
          r: 8 + Math.random() * 12,
          color: Math.random() < 0.45 ? '#fde047' : Math.random() < 0.7 ? '#f97316' : '#e2e8f0',
          age: 0,
          life: 0.42 + Math.random() * 0.18
        });
      }
    }

    for (let i = this.shaftFlames.length - 1; i >= 0; i -= 1) {
      const fl = this.shaftFlames[i];
      fl.age += dt;
      if (fl.age >= fl.life) {
        this.shaftFlames.splice(i, 1);
        continue;
      }
      fl.x += fl.vx * dt;
      fl.y += fl.vy * dt;
    }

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

  _completeRep(x, y, viewport) {
    const tier = Math.max(1, Math.min(3, this.peakTier));
    const config = TIER_CONFIG[tier];
    const riseSpan = Math.max(80, this.seatedY - this.highLineY);
    const heightRatio = clamp((this.seatedY - this.peakY) / riseSpan, 0.2, 1.25);

    // 立ち上がり速度による倍率とボーナス（ゆっくりでもOK、勢いがいいとさらに伸びる）
    let speedLevel = 0;
    let speedMult = 1.0;
    let speedBonusPts = 0;
    let speedTag = '';
    if (this.peakNormSpeed >= 1.75) {
      speedLevel = 2;
      speedMult = clamp(1.35 + (this.peakNormSpeed - 1.75) * 0.14, 1.35, 1.55);
      speedBonusPts = 15;
      speedTag = '勢い◎ +15!';
      this.speedBonusCount += 1;
    } else if (this.peakNormSpeed >= 1.05) {
      speedLevel = 1;
      speedMult = lerp(1.15, 1.35, (this.peakNormSpeed - 1.05) / 0.7);
      speedBonusPts = 5;
      speedTag = 'スムーズ +5!';
      this.speedBonusCount += 1;
    }

    // 高さ × 勢い で獲得高度を決定（5m刻み）
    const baseAlt =
      tier === 3
        ? 330 + heightRatio * 190
        : tier === 2
          ? 200 + heightRatio * 170
          : 90 + heightRatio * 140;
    const gainedM = Math.max(50, Math.round((baseAlt * speedMult) / 5) * 5);

    this.targetAltitude += gainedM;
    const totalPts = config.points + speedBonusPts;
    this.score += totalPts;
    this.repCount += 1;
    if (tier === 3) this.fullExtCount += 1;
    else if (tier === 2) this.normalCount += 1;
    else this.slightCount += 1;

    this.launchTimer = 0.65 + speedLevel * 0.18;
    this.lastLaunchPower = speedLevel;

    // マイルストーン達成チェック
    let milestoneHit = null;
    for (let i = MILESTONES.length - 1; i > this.lastMilestoneIdx; i -= 1) {
      if (this.targetAltitude >= MILESTONES[i].alt) {
        this.lastMilestoneIdx = i;
        milestoneHit = MILESTONES[i];
        break;
      }
    }

    this.audioManager.playRocketLaunch(tier, speedLevel);
    this.onScoreChange(this.score);

    if (milestoneHit) {
      this.audioManager.playGoldSparkle();
      this.onScorePopup({
        text: `${milestoneHit.emoji} ${milestoneHit.name}！`,
        subText: `+${gainedM}m 上昇 / +${totalPts}点`,
        isGold: true
      });
    } else {
      this.onScorePopup({
        text: `🚀 +${gainedM}m！`,
        subText: speedTag ? `${config.label} ${speedTag}` : `${config.label} +${totalPts}点`,
        isGold: config.isGold || speedLevel === 2,
        color: config.color
      });
    }

    const palette =
      tier === 3 || speedLevel === 2
        ? ['#fde047', '#f59e0b', '#fef08a', '#ffffff']
        : tier === 2
          ? ['#34d399', '#10b981', '#ffffff']
          : ['#38bdf8', '#0284c7', '#e0f2fe'];
    const count = tier === 3 ? 22 : tier === 2 ? 16 : 10;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
      const speed = (tier === 3 ? 150 : 105) + Math.random() * 170;
      this.particles.push({
        x,
        y: Math.min(y, this.seatedY - 20),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 340,
        size: tier === 3 ? 6 + Math.random() * 6 : 5 + Math.random() * 4,
        color: palette[i % palette.length],
        age: 0,
        life: 0.65 + Math.random() * 0.2
      });
    }

    this.floatingTexts.push({
      x: Math.max(240, Math.min(viewport.width - 120, x)),
      y: (tier === 1 ? this.slightLineY : this.normalLineY) - 10,
      vy: -62,
      text: `+${gainedM}m!`,
      subText: speedTag || `+${totalPts}点`,
      tier,
      isGold: tier === 3 || speedLevel === 2,
      age: 0,
      life: 0.9
    });

    this.state = 'seated';
    this.peakTier = 0;
    this.peakNormSpeed = 0;
    this.cooldown = REP_COOLDOWN_SEC;
    this.lastRepBannerTimer = 0.85;
  }

  renderCalibrationOverlay(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    const currentY = this._getCurrentShoulderY(inputState);

    if (currentY !== null) {
      const previewSeatedY = inputState?.isDebugMouse
        ? Math.min(H * 0.88, Math.max(H * 0.48, currentY))
        : Math.min(H * 0.9, Math.max(H * 0.38, currentY));
      const oldRatio = this.seatedYRatio;
      this.seatedYRatio = previewSeatedY / H;
      this._computeLines(viewport);
      this._renderTargetLines(ctx, viewport, { isPreview: true, leftX: 22 });
      this.seatedYRatio = oldRatio;
      this._computeLines(viewport);
    }

    if (!inputState?.isDebugMouse && inputState?.body) {
      const { leftShoulder, rightShoulder, shoulderMid } = inputState.body;
      ctx.save();
      if (leftShoulder && rightShoulder) {
        ctx.strokeStyle = '#14b8a6';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(leftShoulder.x, leftShoulder.y);
        ctx.lineTo(rightShoulder.x, rightShoulder.y);
        ctx.stroke();
      }
      for (const pt of [leftShoulder, rightShoulder]) {
        if (!pt) continue;
        ctx.fillStyle = '#0d9488';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (shoulderMid) {
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(shoulderMid.x, shoulderMid.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (inputState?.isDebugMouse && currentY !== null) {
      ctx.save();
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(W * 0.5, currentY, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  renderCountdownOverlay(ctx, inputState, viewport) {
    this._renderRocketShaft(ctx, viewport);
    this._renderTargetLines(ctx, viewport, { isPreview: false, leftX: 178 });
    this._renderShoulderMarker(ctx, inputState, viewport);
  }

  render(ctx, inputState, viewport) {
    this._renderTargetLines(ctx, viewport, { isPreview: false, leftX: 178 });
    this._renderRocketShaft(ctx, viewport);
    this._renderShoulderMarker(ctx, inputState, viewport);
    this._renderStatusBanner(ctx, viewport);

    // パーティクル
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ローカル高度テキスト
    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 48 : 40}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.tier === 3 ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);
      if (ft.subText) {
        ctx.font = '800 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 6;
        ctx.strokeText(ft.subText, 0, 32);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(ft.subText, 0, 32);
      }
      ctx.restore();
    }
  }

  _renderRocketShaft(ctx, viewport) {
    const shaft = this._getShaftRect(viewport);
    const alt = Math.round(this.displayAltitude);
    const altNorm = clamp(this.displayAltitude / 3800, 0, 1);
    const { current, next } = this._getStageInfo(this.displayAltitude);

    ctx.save();
    // 高度で変わる空背景
    const topCol =
      altNorm < 0.45
        ? lerpColor('#0284c7', '#1e3a8a', altNorm / 0.45)
        : lerpColor('#1e3a8a', '#020617', (altNorm - 0.45) / 0.55);
    const botCol =
      altNorm < 0.45
        ? lerpColor('#bae6fd', '#38bdf8', altNorm / 0.45)
        : lerpColor('#38bdf8', '#1e1b4b', (altNorm - 0.45) / 0.55);

    const grad = ctx.createLinearGradient(0, shaft.y, 0, shaft.y + shaft.h);
    grad.addColorStop(0, topCol);
    grad.addColorStop(1, botCol);
    ctx.fillStyle = grad;
    ctx.strokeStyle = this.launchTimer > 0 ? '#fde047' : 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = this.launchTimer > 0 ? 5 : 3.5;
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x, shaft.y, shaft.w, shaft.h, 22);
    ctx.fill();
    ctx.stroke();

    // クリップして中の星・炎・ロケットを描画
    ctx.save();
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x + 2, shaft.y + 2, shaft.w - 4, shaft.h - 4, 20);
    ctx.clip();

    // 星（成層圏以降で見えてくる）
    if (altNorm > 0.25) {
      const starAlpha = clamp((altNorm - 0.25) / 0.4, 0, 0.9);
      const scrollY = (this.displayAltitude * 0.25) % shaft.h;
      ctx.fillStyle = `rgba(255, 255, 255, ${starAlpha})`;
      for (const st of this.stars) {
        const sy = shaft.y + ((st.y * shaft.h + scrollY) % shaft.h);
        ctx.beginPath();
        ctx.arc(shaft.x + st.x * shaft.w, sy, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 月（月面到達が近いと上に見える）
    if (altNorm > 0.72) {
      const moonY = lerp(shaft.y - 30, shaft.y + 120, (altNorm - 0.72) / 0.28);
      ctx.font = '46px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🌕', shaft.x + shaft.w * 0.5, moonY);
    }

    // 噴射炎パーティクル
    for (const fl of this.shaftFlames) {
      ctx.globalAlpha = Math.max(0, 1 - fl.age / fl.life);
      ctx.fillStyle = fl.color;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // ロケット位置（立ち上がり中はチャージで上下揺れ、発射中はぐっと上昇）
    const cx = shaft.x + shaft.w * 0.5;
    const baseRocketY = shaft.y + shaft.h * 0.6;
    const launchLift = this.launchTimer > 0 ? Math.sin((this.launchTimer / 0.8) * Math.PI) * 58 : 0;
    const chargeJitter =
      this.state === 'standing' ? Math.sin(this.elapsed * 32) * (1.5 + this.peakTier * 1.2) : 0;
    const rocketY = baseRocketY - launchLift - this.peakTier * 10;

    // 立ち上がり中の点火チャージ炎
    if (this.state === 'standing' || this.launchTimer > 0) {
      const flameH =
        this.launchTimer > 0
          ? 64 + this.lastLaunchPower * 22
          : 22 + this.peakTier * 14 + Math.min(20, this.peakNormSpeed * 8);
      ctx.fillStyle = this.peakTier === 3 || this.lastLaunchPower === 2 ? '#fde047' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx - 18, rocketY + 26);
      ctx.lineTo(cx, rocketY + 26 + flameH + Math.sin(this.elapsed * 40) * 6);
      ctx.lineTo(cx + 18, rocketY + 26);
      ctx.closePath();
      ctx.fill();
    }

    // ロケット絵文字（上向きに少し回転補正）
    ctx.save();
    ctx.translate(cx + chargeJitter, rocketY);
    ctx.rotate(-Math.PI * 0.25);
    ctx.font = '64px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🚀', 0, 0);
    ctx.restore();

    ctx.restore(); // clip 終了

    // 上部高度表示ボックス
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x + 10, shaft.y + 10, shaft.w - 20, 74, 14);
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('現在高度', cx, shaft.y + 26);

    ctx.fillStyle = '#fde047';
    ctx.font = '900 28px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(`${alt}m`, cx, shaft.y + 52);

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '800 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(`${current.emoji} ${current.name}`, cx, shaft.y + 74);

    // 下部：次の目標まで進捗
    const botY = shaft.y + shaft.h - 46;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.76)';
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x + 10, botY, shaft.w - 20, 36, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const nextText = next
      ? `次 ${next.emoji}${next.alt}m`
      : '🌕 月面制覇！';
    ctx.fillText(nextText, cx, botY + 13);

    const progBarW = shaft.w - 36;
    const prevAlt = current.alt;
    const segProg = next ? clamp((this.displayAltitude - prevAlt) / Math.max(1, next.alt - prevAlt), 0, 1) : 1;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x + 18, botY + 24, progBarW, 7, 3.5);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    drawRoundRect(ctx, shaft.x + 18, botY + 24, Math.max(4, progBarW * segProg), 7, 3.5);
    ctx.fill();

    ctx.restore();
  }

  _renderTargetLines(ctx, viewport, { isPreview = false, leftX = 178 } = {}) {
    const { width: W } = viewport;
    const slightReached = !isPreview && this.peakTier >= 1;
    const normalReached = !isPreview && this.peakTier >= 2;
    const highReached = !isPreview && this.peakTier >= 3;

    const lines = [
      {
        y: this.highLineY,
        color: highReached ? '#facc15' : '#f59e0b',
        glow: highReached,
        label: 'スーパー点火（50点）',
        dashed: false
      },
      {
        y: this.normalLineY,
        color: normalReached ? '#34d399' : '#10b981',
        glow: normalReached,
        label: '大ブースター（30点）',
        dashed: false
      },
      {
        y: this.slightLineY,
        color: slightReached ? '#38bdf8' : '#0284c7',
        glow: slightReached,
        label: '小ブースター（10点）',
        dashed: false
      },
      {
        y: this.seatedY,
        color: isPreview ? '#38bdf8' : '#e2e8f0',
        glow: false,
        label: isPreview ? '登録される座位基準' : '着座で発射！',
        dashed: true
      }
    ];

    ctx.save();
    for (const line of lines) {
      ctx.save();
      if (line.glow) {
        ctx.shadowColor = line.color;
        ctx.shadowBlur = 18;
      }
      ctx.strokeStyle = line.color;
      ctx.lineWidth = line.glow ? 8 : 5;
      ctx.globalAlpha = isPreview ? 0.78 : 0.94;
      if (line.dashed) ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(leftX, line.y);
      ctx.lineTo(W - 20, line.y);
      ctx.stroke();
      ctx.restore();

      ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const tw = ctx.measureText(line.label).width;
      const pillW = tw + 24;
      const pillH = 32;
      const pillX = W - pillW - 18;
      const pillY = line.y - pillH * 0.5;

      ctx.fillStyle = line.dashed ? 'rgba(15, 23, 42, 0.85)' : line.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      drawRoundRect(ctx, pillX, pillY, pillW, pillH, 16);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = line.dashed || !line.glow ? '#ffffff' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line.label, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);
    }
    ctx.restore();
  }

  _renderShoulderMarker(ctx, inputState, viewport) {
    const currentY = this._getCurrentShoulderY(inputState);
    if (currentY === null) return;
    const currentX = this._getCurrentShoulderX(inputState, viewport);

    const color =
      this.peakTier === 3 || currentY <= this.highLineY
        ? '#facc15'
        : this.peakTier === 2 || currentY <= this.normalLineY
          ? '#34d399'
          : this.peakTier === 1 || currentY <= this.slightLineY
            ? '#38bdf8'
            : '#e2e8f0';

    ctx.save();
    if (!inputState?.isDebugMouse && inputState?.body?.leftShoulder && inputState?.body?.rightShoulder) {
      const { leftShoulder, rightShoulder } = inputState.body;
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(leftShoulder.x, leftShoulder.y);
      ctx.lineTo(rightShoulder.x, rightShoulder.y);
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(currentX, currentY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.fillText('肩', currentX, currentY + 1);
    ctx.restore();
  }

  _renderStatusBanner(ctx, viewport) {
    const { width: W, height: H } = viewport;
    let text;
    let bgColor;

    if (this.lastRepBannerTimer > 0) {
      text = '🚀 発射完了！次の立ち上がりに備えましょう';
      bgColor = 'rgba(15, 118, 110, 0.92)';
    } else if (this.state === 'standing') {
      const speedBadge = this.peakNormSpeed >= 1.75 ? '🔥勢い◎！' : this.peakNormSpeed >= 1.05 ? '✨スムーズ！' : '';
      if (this.peakTier === 3) {
        text = `${speedBadge}スーパー点火準備完了！ゆっくり座って発射 ↓`;
        bgColor = 'rgba(180, 83, 9, 0.94)';
      } else if (this.peakTier === 2) {
        text = `${speedBadge}大ブースター！ゆっくり座って発射 ↓`;
        bgColor = 'rgba(5, 150, 105, 0.94)';
      } else {
        text = `${speedBadge}小ブースター！もっと上でも座ってもOK`;
        bgColor = 'rgba(2, 132, 199, 0.94)';
      }
    } else {
      text = '高く・勢いよく立ち上がってパワーを溜めよう ↑';
      bgColor = 'rgba(15, 23, 42, 0.84)';
    }

    ctx.save();
    ctx.font = '900 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 210, tw + 46);
    const pillH = 48;
    const pillX = 178 + (W - 196 - pillW) * 0.5;
    const pillY = H - pillH - 22;

    ctx.fillStyle = bgColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    drawRoundRect(ctx, pillX, pillY, pillW, pillH, 24);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);
    ctx.restore();
  }

  getResult(aborted = false) {
    const { current } = this._getStageInfo(this.targetAltitude);
    return {
      score: this.score,
      count: Math.round(this.targetAltitude),
      countLabel: '到達高度',
      countUnit: 'm',
      aborted,
      breakdown: [
        { label: `${current.emoji} ${current.name}`, count: this.repCount, unit: '回立ち上がり', color: '#0f766e' },
        { label: 'スーパー点火（50点）', count: this.fullExtCount, unit: '回', color: '#f59e0b' },
        { label: '大ブースター（30点）', count: this.normalCount, unit: '回', color: '#10b981' },
        { label: '小ブースター（10点）', count: this.slightCount, unit: '回', color: '#0284c7' },
        { label: '勢いボーナス', count: this.speedBonusCount, unit: '回', color: '#ea580c' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.shaftFlames = [];
    this.floatingTexts = [];
  }
}
