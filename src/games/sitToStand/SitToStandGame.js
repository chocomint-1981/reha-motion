import { BaseGame } from '../../core/baseGame.js?v=0.3.1';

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
  1: { points: 10, label: 'ちょい上げ！', color: '#0284c7', isGold: false },
  2: { points: 30, label: '通常クリア！', color: '#10b981', isGold: false },
  3: { points: 50, label: 'しっかり伸展！', color: '#f59e0b', isGold: true }
};

/**
 * Game 3: 立ち上がりチャレンジ（起立着座・3段階評価）
 * - カウントダウン前に「座った姿勢で基準を登録」で両肩の中点 Y 座標を記録
 * - ちょい上げ（10点）・通常クリア（30点）・しっかり伸展（50点）の3ラインを可視化
 * - ラインを超えて再び座位基準付近まで戻ると1回完了（判定後 0.8 秒クールダウン）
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
    this.peakTier = 0; // 0: none, 1: slight(10), 2: normal(30), 3: full(50)
    this.cooldown = 0;
    this.elapsed = 0;
    this.lastRepBannerTimer = 0;

    this.score = 0;
    this.repCount = 0;
    this.slightCount = 0;
    this.normalCount = 0;
    this.fullExtCount = 0;

    this.particles = [];
    this.floatingTexts = [];
  }

  init(viewport) {
    this.state = 'seated';
    this.peakTier = 0;
    this.cooldown = 0;
    this.elapsed = 0;
    this.lastRepBannerTimer = 0;

    this.score = 0;
    this.repCount = 0;
    this.slightCount = 0;
    this.normalCount = 0;
    this.fullExtCount = 0;

    this.particles = [];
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
      ? 'マウスを上下に動かして立ち上がりをテストできます'
      : '登録完了！ラインを目指して立ち上がりましょう';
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
      return inputState.pointer?.x ?? viewport.width * 0.5;
    }
    return inputState?.body?.shoulderMid?.x ?? viewport.width * 0.5;
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.lastRepBannerTimer = Math.max(0, this.lastRepBannerTimer - dt);

    const currentY = this._getCurrentShoulderY(inputState);
    const currentX = this._getCurrentShoulderX(inputState, viewport);

    if (this.cooldown === 0 && currentY !== null) {
      if (this.state === 'seated') {
        if (currentY <= this.highLineY) {
          this.state = 'standing';
          this.peakTier = 3;
        } else if (currentY <= this.normalLineY) {
          this.state = 'standing';
          this.peakTier = 2;
        } else if (currentY <= this.slightLineY) {
          this.state = 'standing';
          this.peakTier = 1;
        }
      } else {
        if (currentY <= this.highLineY && this.peakTier < 3) {
          this.peakTier = 3;
        } else if (currentY <= this.normalLineY && this.peakTier < 2) {
          this.peakTier = 2;
        }

        if (currentY >= this.returnLineY) {
          this._completeRep(currentX, currentY);
        }
      }
    }

    // パーティクル更新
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

    // フローティングテキスト更新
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

  _completeRep(x, y) {
    const tier = Math.max(1, Math.min(3, this.peakTier));
    const config = TIER_CONFIG[tier];
    const isFull = tier === 3;

    this.score += config.points;
    this.repCount += 1;
    if (tier === 3) {
      this.fullExtCount += 1;
    } else if (tier === 2) {
      this.normalCount += 1;
    } else {
      this.slightCount += 1;
    }

    this.audioManager.playStandRep(tier);
    this.onScoreChange(this.score);
    this.onScorePopup({
      text: `+${config.points}!`,
      subText: config.label,
      isGold: config.isGold,
      color: config.color
    });

    const palette =
      tier === 3
        ? ['#fde047', '#f59e0b', '#fef08a', '#ffffff']
        : tier === 2
          ? ['#34d399', '#10b981', '#ffffff']
          : ['#38bdf8', '#0284c7', '#e0f2fe'];
    const count = tier === 3 ? 22 : tier === 2 ? 15 : 10;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
      const speed = (tier === 3 ? 150 : 105) + Math.random() * 170;
      this.particles.push({
        x,
        y: Math.min(y, this.seatedY - 20),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 340,
        size: isFull ? 6 + Math.random() * 6 : 5 + Math.random() * 4,
        color: palette[i % palette.length],
        age: 0,
        life: 0.65 + Math.random() * 0.2
      });
    }

    this.floatingTexts.push({
      x,
      y: (tier === 1 ? this.slightLineY : this.normalLineY) - 12,
      vy: -65,
      text: `+${config.points}!`,
      tier,
      isGold: isFull,
      age: 0,
      life: 0.85
    });

    this.state = 'seated';
    this.peakTier = 0;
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
      this._renderTargetLines(ctx, viewport, { isPreview: true });
      this.seatedYRatio = oldRatio;
      this._computeLines(viewport);
    }

    // 両肩の検出可視化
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
    this._renderTargetLines(ctx, viewport, { isPreview: false });
    this._renderShoulderMarker(ctx, inputState, viewport);
  }

  render(ctx, inputState, viewport) {
    this._renderTargetLines(ctx, viewport, { isPreview: false });
    this._renderHeightGauge(ctx, inputState, viewport);
    this._renderShoulderMarker(ctx, inputState, viewport);
    this._renderStatusBanner(ctx, viewport);

    // パーティクル描画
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

    // ローカル得点テキスト描画
    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 52 : 44}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.tier === 3 ? '#451a03' : ft.tier === 2 ? '#064e3b' : '#0c4a6e';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
  }

  _renderTargetLines(ctx, viewport, { isPreview = false } = {}) {
    const { width: W } = viewport;
    const slightReached = !isPreview && this.peakTier >= 1;
    const normalReached = !isPreview && this.peakTier >= 2;
    const highReached = !isPreview && this.peakTier >= 3;

    const lines = [
      {
        y: this.highLineY,
        color: highReached ? '#facc15' : '#f59e0b',
        glow: highReached,
        label: 'しっかり伸展（50点）',
        dashed: false
      },
      {
        y: this.normalLineY,
        color: normalReached ? '#34d399' : '#10b981',
        glow: normalReached,
        label: '通常クリア（30点）',
        dashed: false
      },
      {
        y: this.slightLineY,
        color: slightReached ? '#38bdf8' : '#0284c7',
        glow: slightReached,
        label: 'ちょい上げ（10点）',
        dashed: false
      },
      {
        y: this.seatedY,
        color: isPreview ? '#38bdf8' : '#e2e8f0',
        glow: false,
        label: isPreview ? '登録される座位基準' : '座位基準ライン',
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
      ctx.globalAlpha = isPreview ? 0.78 : 0.96;
      if (line.dashed) {
        ctx.setLineDash([14, 10]);
      }
      ctx.beginPath();
      ctx.moveTo(22, line.y);
      ctx.lineTo(W - 22, line.y);
      ctx.stroke();
      ctx.restore();

      // 右端のわかりやすいラベルピル
      ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const tw = ctx.measureText(line.label).width;
      const pillW = tw + 26;
      const pillH = 34;
      const pillX = W - pillW - 20;
      const pillY = line.y - pillH * 0.5;

      ctx.fillStyle = line.dashed ? 'rgba(15, 23, 42, 0.85)' : line.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 17);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = line.dashed || !line.glow ? '#ffffff' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line.label, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);
    }
    ctx.restore();
  }

  _renderHeightGauge(ctx, inputState, viewport) {
    const currentY = this._getCurrentShoulderY(inputState);
    const gaugeX = 28;
    const gaugeW = 20;
    const topY = this.highLineY;
    const bottomY = this.seatedY;
    const span = Math.max(40, bottomY - topY);

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(gaugeX, topY, gaugeW, span, 10);
    ctx.fill();
    ctx.stroke();

    if (currentY !== null) {
      const clampedY = Math.min(bottomY, Math.max(topY, currentY));
      const fillH = bottomY - clampedY;
      ctx.fillStyle =
        currentY <= this.highLineY
          ? '#facc15'
          : currentY <= this.normalLineY
            ? '#34d399'
            : currentY <= this.slightLineY
              ? '#38bdf8'
              : '#94a3b8';
      ctx.beginPath();
      ctx.roundRect(gaugeX + 3, clampedY, gaugeW - 6, Math.max(0, fillH), 7);
      ctx.fill();
    }

    // ゲージ上の達成マーカー（通常クリア・ちょい上げ）
    for (const markerY of [this.normalLineY, this.slightLineY]) {
      const ratio = (bottomY - markerY) / span;
      if (ratio > 0 && ratio < 1) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(gaugeX - 4, markerY);
        ctx.lineTo(gaugeX + gaugeW + 4, markerY);
        ctx.stroke();
      }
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
      text = 'カウント完了！次の立ち上がりに備えましょう';
      bgColor = 'rgba(15, 118, 110, 0.92)';
    } else if (this.state === 'standing') {
      if (this.peakTier === 3) {
        text = 'しっかり伸展！ゆっくり座りましょう ↓';
        bgColor = 'rgba(180, 83, 9, 0.94)';
      } else if (this.peakTier === 2) {
        text = '通常クリア！ゆっくり座りましょう ↓';
        bgColor = 'rgba(5, 150, 105, 0.94)';
      } else {
        text = 'ちょい上げクリア！さらに上も目指せます ↑';
        bgColor = 'rgba(2, 132, 199, 0.94)';
      }
    } else {
      text = 'ラインまで立ち上がりましょう ↑';
      bgColor = 'rgba(15, 23, 42, 0.84)';
    }

    ctx.save();
    ctx.font = '900 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 52);
    const pillH = 52;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 24;

    ctx.fillStyle = bgColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 26);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, pillY + pillH * 0.5 + 1);
    ctx.restore();
  }

  getResult(aborted = false) {
    return {
      score: this.score,
      count: this.repCount,
      countLabel: '立ち上がり回数',
      countUnit: '回',
      aborted,
      breakdown: [
        {
          label: 'ちょい上げ（10点）',
          count: this.slightCount,
          unit: '回',
          color: '#0284c7'
        },
        {
          label: '通常クリア（30点）',
          count: this.normalCount,
          unit: '回',
          color: '#10b981'
        },
        {
          label: 'しっかり伸展（50点）',
          count: this.fullExtCount,
          unit: '回',
          color: '#f59e0b'
        }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
  }
}
