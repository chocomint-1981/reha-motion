import { BaseGame } from '../../core/baseGame.js?v=0.3.1';

const BALLOON_TYPES = {
  large: {
    id: 'large',
    label: '大の風船',
    points: 10,
    radiusFactor: 0.105,
    lifetime: 7.5,
    colors: ['#ef4444', '#f97316'],
    badgeColor: '#ef4444',
    weight: 38,
    isGold: false
  },
  medium: {
    id: 'medium',
    label: '中の風船',
    points: 20,
    radiusFactor: 0.08,
    lifetime: 6.2,
    colors: ['#3b82f6', '#10b981'],
    badgeColor: '#3b82f6',
    weight: 34,
    isGold: false
  },
  small: {
    id: 'small',
    label: '小の風船',
    points: 30,
    radiusFactor: 0.058,
    lifetime: 5.0,
    colors: ['#8b5cf6', '#ec4899'],
    badgeColor: '#8b5cf6',
    weight: 18,
    isGold: false
  },
  gold: {
    id: 'gold',
    label: '金の風船',
    points: 50,
    radiusFactor: 0.05,
    lifetime: 2.6,
    colors: ['#f59e0b'],
    badgeColor: '#f59e0b',
    weight: 10,
    isGold: true
  }
};

const SPAWN_BANDS = {
  low: { minY: 0.54, maxY: 0.86 },
  standard: { minY: 0.3, maxY: 0.72 },
  high: { minY: 0.18, maxY: 0.5 }
};

const MAX_BALLOONS = 5;

/**
 * Game 1: 風船タッチ
 */
export class BalloonTouchGame extends BaseGame {
  constructor(context) {
    super(context);
    this.balloons = [];
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];

    this.nextId = 1;
    this.spawnTimer = 0;
    this.elapsed = 0;

    this.score = 0;
    this.poppedTotal = 0;
    this.poppedByType = {
      large: 0,
      medium: 0,
      small: 0,
      gold: 0
    };
  }

  init(viewport) {
    this.balloons = [];
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.spawnTimer = 0.75;
    this.elapsed = 0;
    this.score = 0;
    this.poppedTotal = 0;
    this.poppedByType = { large: 0, medium: 0, small: 0, gold: 0 };

    // 開始直後から3つ表示（初回は通常風船のみ）
    for (let i = 0; i < 3; i += 1) {
      this._spawnBalloon(viewport, null, { allowGold: false });
    }
  }

  onResize(viewport) {
    const base = Math.min(viewport.width, viewport.height);
    for (const b of this.balloons) {
      const def = BALLOON_TYPES[b.type];
      b.radius = this._clampRadius(base * def.radiusFactor, def.id);
      b.x = Math.min(Math.max(b.x, b.radius + 20), viewport.width - b.radius - 20);
      b.y = Math.min(
        Math.max(b.y, viewport.topHudHeight + b.radius + 10),
        viewport.height - b.radius - 24
      );
    }
  }

  _clampRadius(rawRadius, typeId) {
    const limits = {
      large: [46, 92],
      medium: [36, 70],
      small: [28, 52],
      gold: [26, 46]
    };
    const [minR, maxR] = limits[typeId] ?? [30, 70];
    return Math.min(maxR, Math.max(minR, rawRadius));
  }

  _getCursorRadius(viewport) {
    const base = Math.min(viewport.width, viewport.height);
    return Math.min(42, Math.max(28, base * 0.045));
  }

  _getActiveHands(inputState) {
    const mode = this.settings.handMode || 'both';
    const result = [];
    if (!inputState?.hands) return result;

    if ((mode === 'both' || mode === 'right') && inputState.hands.right) {
      result.push({
        side: 'right',
        label: inputState.isDebugMouse ? '手' : '右',
        color: '#0284c7',
        fill: 'rgba(2, 132, 199, 0.34)',
        ...inputState.hands.right
      });
    }
    if ((mode === 'both' || mode === 'left') && inputState.hands.left) {
      result.push({
        side: 'left',
        label: inputState.isDebugMouse ? '手' : '左',
        color: '#ea580c',
        fill: 'rgba(234, 88, 12, 0.34)',
        ...inputState.hands.left
      });
    }
    return result;
  }

  _pickType({ allowGold = true } = {}) {
    const hasGold = this.balloons.some((b) => b.type === 'gold');
    const pool = Object.values(BALLOON_TYPES).filter((def) => {
      if (def.isGold && (!allowGold || hasGold)) return false;
      return true;
    });

    const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
    let roll = Math.random() * totalWeight;
    for (const item of pool) {
      roll -= item.weight;
      if (roll <= 0) return item;
    }
    return pool[0];
  }

  _spawnBalloon(viewport, inputState, options = {}) {
    const { width: W, height: H, topHudHeight } = viewport;
    const def = this._pickType(options);
    const base = Math.min(W, H);
    const radius = this._clampRadius(base * def.radiusFactor, def.id);
    const cursorRadius = this._getCursorRadius(viewport);

    const band = SPAWN_BANDS[this.settings.spawnHeight] || SPAWN_BANDS.standard;
    const minX = Math.max(radius + 24, W * 0.1);
    const maxX = Math.max(minX + 10, Math.min(W - radius - 24, W * 0.9));

    const rawMinY = H * band.minY;
    const rawMaxY = H * band.maxY;
    const minY = Math.max(topHudHeight + radius + 14, rawMinY);
    const maxY = Math.max(minY + 10, Math.min(H - radius - 28, rawMaxY));

    const activeHands = this._getActiveHands(inputState);

    let bestX = (minX + maxX) * 0.5;
    let bestY = (minY + maxY) * 0.5;

    for (let attempt = 0; attempt < 16; attempt += 1) {
      const cx = minX + Math.random() * (maxX - minX);
      const cy = minY + Math.random() * (maxY - minY);

      const overlapsBalloon = this.balloons.some((other) => {
        const dist = Math.hypot(cx - other.x, cy - other.y);
        return dist < radius + other.radius + 16;
      });

      const overlapsHand = activeHands.some((hand) => {
        const dist = Math.hypot(cx - hand.x, cy - hand.y);
        return dist < radius + cursorRadius + 44;
      });

      bestX = cx;
      bestY = cy;
      if (!overlapsBalloon && !overlapsHand) {
        break;
      }
    }

    const color = def.colors[Math.floor(Math.random() * def.colors.length)];
    this.balloons.push({
      id: this.nextId++,
      type: def.id,
      points: def.points,
      isGold: def.isGold,
      color,
      x: bestX,
      y: bestY,
      radius,
      age: 0,
      lifetime: def.lifetime,
      bobPhase: Math.random() * Math.PI * 2,
      bobSpeed: def.isGold ? 3.2 : 1.7 + Math.random() * 0.7,
      bobAmp: def.isGold ? 10 : 7 + Math.random() * 5
    });
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;

    // 出現タイマー管理
    this.spawnTimer -= dt;
    const minNeeded = this.balloons.length < 2;
    if (this.balloons.length < MAX_BALLOONS && (this.spawnTimer <= 0 || minNeeded)) {
      this._spawnBalloon(viewport, inputState, { allowGold: true });
      this.spawnTimer = this.balloons.length < 3 ? 0.45 : 0.85;
    }

    const cursorRadius = this._getCursorRadius(viewport);
    const activeHands = this._getActiveHands(inputState);

    // 風船の更新と当たり判定
    for (let i = this.balloons.length - 1; i >= 0; i -= 1) {
      const b = this.balloons[i];
      b.age += dt;

      if (b.age >= b.lifetime) {
        this.balloons.splice(i, 1);
        continue;
      }

      const drawY = b.y + Math.sin(b.age * b.bobSpeed + b.bobPhase) * b.bobAmp;
      let hit = false;
      for (const hand of activeHands) {
        const dist = Math.hypot(hand.x - b.x, hand.y - drawY);
        if (dist <= b.radius + cursorRadius * 0.88) {
          hit = true;
          break;
        }
      }

      if (hit) {
        this._popBalloon(b, drawY);
        this.balloons.splice(i, 1);
      }
    }

    // 衝撃波の更新
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.duration) {
        this.shockwaves.splice(i, 1);
      }
    }

    // パーティクルの更新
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
      p.vx *= 0.985;
      p.rotation += p.spin * dt;
    }

    // 風船上のローカル得点テキスト更新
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

  _popBalloon(b, drawY) {
    this.score += b.points;
    this.poppedTotal += 1;
    this.poppedByType[b.type] = (this.poppedByType[b.type] || 0) + 1;

    this.onScoreChange(this.score);

    if (b.isGold) {
      this.audioManager.playGoldSparkle();
      this.onScorePopup({
        text: `+${b.points}!`,
        subText: '金の風船！',
        isGold: true,
        color: '#f59e0b'
      });
    } else {
      this.audioManager.playPop(b.type);
      this.onScorePopup({
        text: `+${b.points}!`,
        isGold: false,
        color: b.color
      });
    }

    this.shockwaves.push({
      x: b.x,
      y: drawY,
      startR: b.radius * 0.85,
      endR: b.radius * (b.isGold ? 2.4 : 1.9),
      color: b.isGold ? '#fde047' : b.color,
      age: 0,
      duration: b.isGold ? 0.42 : 0.3
    });

    const count = b.isGold ? 26 : 16;
    const palette = b.isGold
      ? ['#fde047', '#f59e0b', '#fef08a', '#ffffff']
      : [b.color, '#ffffff', '#fde68a'];

    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = (b.isGold ? 160 : 120) + Math.random() * 210;
      this.particles.push({
        x: b.x,
        y: drawY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        gravity: 340,
        size: b.isGold ? 7 + Math.random() * 7 : 5 + Math.random() * 6,
        color: palette[i % palette.length],
        shape: b.isGold ? 'star' : i % 2 === 0 ? 'circle' : 'confetti',
        rotation: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 9,
        age: 0,
        life: (b.isGold ? 0.72 : 0.52) + Math.random() * 0.25
      });
    }

    this.floatingTexts.push({
      x: b.x,
      y: drawY - 10,
      vy: -76,
      text: `+${b.points}!`,
      isGold: b.isGold,
      color: b.isGold ? '#f59e0b' : b.color,
      age: 0,
      life: 0.78
    });
  }

  renderCountdownOverlay(ctx, inputState, viewport) {
    this._renderHandCursors(ctx, inputState, viewport);
  }

  render(ctx, inputState, viewport) {
    // 1. 風船描画
    for (const b of this.balloons) {
      this._renderBalloon(ctx, b);
    }

    // 2. 衝撃波リング
    for (const sw of this.shockwaves) {
      const p = sw.age / sw.duration;
      const r = sw.startR + (sw.endR - sw.startR) * (1 - (1 - p) * (1 - p));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = Math.max(2, 8 * (1 - p));
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 破裂パーティクル
    for (const p of this.particles) {
      const ratio = 1 - p.age / p.life;
      ctx.save();
      ctx.globalAlpha = Math.max(0, ratio);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'star') {
        this._drawStar(ctx, 0, 0, 5, p.size, p.size * 0.45);
        ctx.fill();
      } else if (p.shape === 'confetti') {
        ctx.fillRect(-p.size * 0.7, -p.size * 0.4, p.size * 1.4, p.size * 0.8);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. 風船位置のポップアップスコア
    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      const scale = t < 0.2 ? 0.7 + (t / 0.2) * 0.45 : 1.15 - (t - 0.2) * 0.2;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.scale(scale, scale);
      ctx.font = `900 ${ft.isGold ? 46 : 38}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }

    // 5. 手首カーソル描画（最前面）
    this._renderHandCursors(ctx, inputState, viewport);
  }

  _renderBalloon(ctx, b) {
    const drawY = b.y + Math.sin(b.age * b.bobSpeed + b.bobPhase) * b.bobAmp;
    const popIn = Math.min(1, b.age / 0.22);
    const scale = 0.35 + popIn * 0.65 + (popIn < 1 ? Math.sin(popIn * Math.PI) * 0.14 : 0);

    const remaining = b.lifetime - b.age;
    let alpha = 1;
    if (remaining < 0.75) {
      alpha = 0.45 + 0.55 * Math.abs(Math.sin(this.elapsed * 14));
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(b.x, drawY);
    ctx.scale(scale, scale);

    // ゆらゆらひも
    const sway = Math.sin(b.age * 2.5 + b.bobPhase) * 8;
    ctx.strokeStyle = b.isGold ? 'rgba(180, 83, 9, 0.85)' : 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, b.radius * 1.12);
    ctx.quadraticCurveTo(sway, b.radius * 1.48, -sway * 0.6, b.radius * 1.85);
    ctx.stroke();

    // 結び目
    ctx.fillStyle = b.isGold ? '#d97706' : b.color;
    ctx.beginPath();
    ctx.moveTo(-7, b.radius * 1.16);
    ctx.lineTo(7, b.radius * 1.16);
    ctx.lineTo(0, b.radius * 1.02);
    ctx.closePath();
    ctx.fill();

    // 金の風船の光輪
    if (b.isGold) {
      ctx.save();
      const glow = ctx.createRadialGradient(0, 0, b.radius * 0.4, 0, 0, b.radius * 1.55);
      glow.addColorStop(0, 'rgba(253, 224, 71, 0.75)');
      glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 1.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 風船本体（少し縦長の楕円）
    const bodyGrad = ctx.createRadialGradient(
      -b.radius * 0.3,
      -b.radius * 0.32,
      b.radius * 0.1,
      0,
      0,
      b.radius * 1.25
    );
    if (b.isGold) {
      bodyGrad.addColorStop(0, '#fef9c3');
      bodyGrad.addColorStop(0.45, '#facc15');
      bodyGrad.addColorStop(1, '#b45309');
    } else {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.22, b.color);
      bodyGrad.addColorStop(1, this._darkenHex(b.color, 0.24));
    }

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.radius * 0.96, b.radius * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = b.isGold ? 4 : 3;
    ctx.strokeStyle = b.isGold ? '#fffbeb' : 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();

    // つやハイライト
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-b.radius * 0.34, -b.radius * 0.4, b.radius * 0.19, b.radius * 0.33, -0.45, 0, Math.PI * 2);
    ctx.fill();

    // 金の風船まわりのきらきら星
    if (b.isGold) {
      for (let i = 0; i < 3; i += 1) {
        const angle = this.elapsed * 2.6 + (Math.PI * 2 * i) / 3;
        const sx = Math.cos(angle) * (b.radius * 1.22);
        const sy = Math.sin(angle) * (b.radius * 1.25);
        const starScale = 0.7 + 0.35 * Math.sin(this.elapsed * 8 + i * 2);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(starScale, starScale);
        ctx.fillStyle = '#fef9c3';
        this._drawStar(ctx, 0, 0, 4, 10, 4);
        ctx.fill();
        ctx.restore();
      }
    }

    // 点数表示（高齢者にもくっきり見えるサイズ・縁取り）
    const fontSize = Math.round(b.radius * 0.74);
    ctx.font = `900 ${fontSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, fontSize * 0.16);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = b.isGold ? 'rgba(69, 26, 3, 0.85)' : 'rgba(15, 23, 42, 0.68)';
    ctx.strokeText(`${b.points}`, 0, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${b.points}`, 0, 2);

    ctx.restore();
  }

  _renderHandCursors(ctx, inputState, viewport) {
    const hands = this._getActiveHands(inputState);
    if (hands.length === 0) return;

    const r = this._getCursorRadius(viewport);
    const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.08;

    for (const hand of hands) {
      ctx.save();
      ctx.translate(hand.x, hand.y);

      // 外側のやさしい脈動リング
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.28 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = hand.color;
      ctx.globalAlpha = 0.38;
      ctx.lineWidth = 4;
      ctx.stroke();

      // 半透明フィル
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = hand.fill;
      ctx.fill();

      // くっきり白い外枠＋色枠
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = hand.color;
      ctx.stroke();

      // 中央ラベル（右 / 左 / 手）
      ctx.font = `900 ${Math.round(r * 0.72)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.strokeText(hand.label, 0, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(hand.label, 0, 1);

      ctx.restore();
    }
  }

  _drawStar(ctx, cx, cy, spikes, outerR, innerR) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i += 1) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
  }

  _darkenHex(hex, amount) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    const r = Math.max(0, Math.round(((num >> 16) & 255) * (1 - amount)));
    const g = Math.max(0, Math.round(((num >> 8) & 255) * (1 - amount)));
    const b = Math.max(0, Math.round((num & 255) * (1 - amount)));
    return `rgb(${r}, ${g}, ${b})`;
  }

  getResult(aborted = false) {
    return {
      score: this.score,
      count: this.poppedTotal,
      countLabel: '割った数',
      countUnit: '個',
      aborted,
      breakdown: [
        {
          label: '大（10点）',
          count: this.poppedByType.large || 0,
          color: BALLOON_TYPES.large.badgeColor
        },
        {
          label: '中（20点）',
          count: this.poppedByType.medium || 0,
          color: BALLOON_TYPES.medium.badgeColor
        },
        {
          label: '小（30点）',
          count: this.poppedByType.small || 0,
          color: BALLOON_TYPES.small.badgeColor
        },
        {
          label: '金（50点）',
          count: this.poppedByType.gold || 0,
          color: BALLOON_TYPES.gold.badgeColor
        }
      ]
    };
  }

  destroy() {
    this.balloons = [];
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
  }
}
