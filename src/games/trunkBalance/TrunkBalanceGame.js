import { BaseGame } from '../../core/baseGame.js?v=0.4.0';

const ITEM_TYPES = {
  apple: {
    id: 'apple',
    label: 'リンゴ',
    points: 10,
    radiusFactor: 0.056,
    speedFactor: 0.165,
    color: '#ef4444',
    soundTier: 'large',
    weight: 36,
    isObstacle: false
  },
  mikan: {
    id: 'mikan',
    label: 'ミカン',
    points: 20,
    radiusFactor: 0.045,
    speedFactor: 0.205,
    color: '#f97316',
    soundTier: 'medium',
    weight: 32,
    isObstacle: false
  },
  strawberry: {
    id: 'strawberry',
    label: 'イチゴ',
    points: 30,
    radiusFactor: 0.036,
    speedFactor: 0.245,
    color: '#ec4899',
    soundTier: 'small',
    weight: 20,
    isObstacle: false
  },
  chestnut: {
    id: 'chestnut',
    label: 'イガグリ',
    points: -10,
    radiusFactor: 0.042,
    speedFactor: 0.195,
    color: '#78350f',
    weight: 18,
    isObstacle: true
  }
};

const MAX_ITEMS = 6;

/**
 * Game 2: 体幹バランス（座位での側屈・重心移動）
 * - 鼻または両肩の中点の X 座標に合わせて、画面下部の「カゴ」が左右に動く
 * - 大きいリンゴ(10点) / 中くらいのミカン(20点) / 小さいイチゴ(30点)
 * - お邪魔アイテム ON 時: イガグリ(-10点・低いブザー音)
 */
export class TrunkBalanceGame extends BaseGame {
  constructor(context) {
    super(context);
    this.items = [];
    this.particles = [];
    this.floatingTexts = [];

    this.nextId = 1;
    this.spawnTimer = 0.35;
    this.elapsed = 0;
    this.lastSpawnX = null;
    this.lastWasObstacle = false;

    this.basketX = 512;
    this.targetBasketX = 512;
    this.basketVelX = 0;
    this.basketW = 160;
    this.basketH = 72;
    this.basketY = 660;
    this.basketBounce = 0;
    this.basketShake = 0;
    this.basketFlash = 0;

    this.neutralXSamples = [];
    this.neutralX = null;
    this.lastTrackedX = null;

    this.score = 0;
    this.caughtTotal = 0;
    this.caughtByType = {
      apple: 0,
      mikan: 0,
      strawberry: 0,
      chestnut: 0
    };
  }

  init(viewport) {
    this.items = [];
    this.particles = [];
    this.floatingTexts = [];
    this.spawnTimer = 0.35;
    this.elapsed = 0;
    this.lastSpawnX = null;
    this.lastWasObstacle = false;

    this.neutralXSamples = [];
    this.neutralX = null;
    this.lastTrackedX = null;

    this.basketBounce = 0;
    this.basketShake = 0;
    this.basketFlash = 0;

    this.score = 0;
    this.caughtTotal = 0;
    this.caughtByType = {
      apple: 0,
      mikan: 0,
      strawberry: 0,
      chestnut: 0
    };

    this._updateBasketMetrics(viewport);
    this.basketX = viewport.width * 0.5;
    this.targetBasketX = this.basketX;
  }

  onResize(viewport) {
    this._updateBasketMetrics(viewport);
    const minX = this.basketW * 0.5 + 18;
    const maxX = Math.max(minX, viewport.width - this.basketW * 0.5 - 18);
    this.basketX = Math.min(maxX, Math.max(minX, this.basketX));
    this.targetBasketX = Math.min(maxX, Math.max(minX, this.targetBasketX));
    this.neutralX = null;

    const base = Math.min(viewport.width, viewport.height);
    const speedMult = this._getSpeedMultiplier();
    for (const item of this.items) {
      const def = ITEM_TYPES[item.type];
      item.radius = this._clampRadius(base * def.radiusFactor, def.id);
      item.speed = Math.max(80, viewport.height * def.speedFactor * speedMult);
      item.x = Math.min(
        Math.max(item.x, item.radius + 20),
        Math.max(item.radius + 20, viewport.width - item.radius - 20)
      );
    }
  }

  _updateBasketMetrics(viewport) {
    this.basketW = Math.min(196, Math.max(135, viewport.width * 0.16));
    this.basketH = Math.min(84, Math.max(64, viewport.height * 0.095));
    this.basketY = viewport.height - this.basketH * 0.5 - 26;
  }

  _clampRadius(rawRadius, typeId) {
    const limits = {
      apple: [32, 54],
      mikan: [26, 44],
      strawberry: [22, 36],
      chestnut: [25, 42]
    };
    const [minR, maxR] = limits[typeId] ?? [24, 46];
    return Math.min(maxR, Math.max(minR, rawRadius));
  }

  _getTrackedX(inputState) {
    if (inputState?.isDebugMouse) {
      return inputState.pointer?.x ?? null;
    }
    const body = inputState?.body;
    if (!body) return null;
    if (body.shoulderMid && body.nose) {
      return body.shoulderMid.x * 0.55 + body.nose.x * 0.45;
    }
    return body.shoulderMid?.x ?? body.nose?.x ?? null;
  }

  _getGain() {
    // 反応感度はやさしめ固定
    return 2.6;
  }

  _getSpeedMultiplier() {
    return this.settings.difficulty === 'hard' ? 1.35 : 0.85;
  }

  _updateBasketPosition(dt, inputState, viewport) {
    const trackedX = this._getTrackedX(inputState);
    this.lastTrackedX = trackedX;

    const minX = this.basketW * 0.5 + 18;
    const maxX = Math.max(minX, viewport.width - this.basketW * 0.5 - 18);

    if (trackedX !== null) {
      if (inputState.isDebugMouse) {
        this.targetBasketX = Math.min(maxX, Math.max(minX, trackedX));
      } else {
        const neutral = this.neutralX ?? viewport.width * 0.5;
        const delta = (trackedX - neutral) * this._getGain();
        this.targetBasketX = Math.min(maxX, Math.max(minX, viewport.width * 0.5 + delta));
      }
    }

    const prevX = this.basketX;
    const alpha = 1 - Math.exp(-14 * dt);
    this.basketX += (this.targetBasketX - this.basketX) * alpha;
    this.basketVelX = dt > 0 ? (this.basketX - prevX) / dt : 0;
  }

  getCountdownHint(isDebugMouse) {
    return isDebugMouse
      ? 'マウスを左右に動かしてカゴを操作しましょう'
      : 'まっすぐ座って準備してください（体を傾けてカゴが動きます）';
  }

  onCountdownFrame(dt, inputState, viewport) {
    const trackedX = this._getTrackedX(inputState);
    if (!inputState?.isDebugMouse && trackedX !== null) {
      this.neutralXSamples.push(trackedX);
      if (this.neutralXSamples.length > 90) {
        this.neutralXSamples.shift();
      }
      const avg =
        this.neutralXSamples.reduce((sum, v) => sum + v, 0) / this.neutralXSamples.length;
      const clampedNeutral = Math.min(viewport.width * 0.7, Math.max(viewport.width * 0.3, avg));
      this.neutralX = clampedNeutral;
    }

    this._updateBasketPosition(dt, inputState, viewport);
  }

  _pickType() {
    const allowObstacles = this.settings.obstacles !== false;
    const pool = Object.values(ITEM_TYPES).filter((def) => {
      if (def.isObstacle && (!allowObstacles || this.lastWasObstacle)) return false;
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

  _spawnItem(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const def = this._pickType();
    const base = Math.min(W, H);
    const radius = this._clampRadius(base * def.radiusFactor, def.id);
    const minX = Math.max(radius + 32, W * 0.08);
    const maxX = Math.max(minX + 10, Math.min(W - radius - 32, W * 0.92));

    let x = minX + Math.random() * (maxX - minX);
    if (this.lastSpawnX !== null) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = minX + Math.random() * (maxX - minX);
        if (Math.abs(candidate - this.lastSpawnX) >= W * 0.14) {
          x = candidate;
          break;
        }
      }
    }

    this.lastSpawnX = x;
    this.lastWasObstacle = def.isObstacle;

    this.items.push({
      id: this.nextId++,
      type: def.id,
      label: def.label,
      points: def.points,
      isObstacle: def.isObstacle,
      color: def.color,
      soundTier: def.soundTier,
      x,
      y: topHudHeight - radius * 0.3,
      radius,
      speed:
        Math.max(80, H * def.speedFactor * this._getSpeedMultiplier()) *
        (0.94 + Math.random() * 0.14),
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 1.8 + Math.random() * 1.1,
      swayAmp: def.isObstacle ? 5 : 8,
      rotation: (Math.random() - 0.5) * 0.35
    });
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this._updateBasketPosition(dt, inputState, viewport);

    // アニメーション減衰
    this.basketBounce = Math.max(0, this.basketBounce - dt * 4.5);
    this.basketShake = Math.max(0, this.basketShake - dt * 3.8);
    this.basketFlash = Math.max(0, this.basketFlash - dt * 3.2);

    // アイテム出現
    this.spawnTimer -= dt;
    if (this.items.length < MAX_ITEMS && this.spawnTimer <= 0) {
      this._spawnItem(viewport);
      this.spawnTimer =
        this.settings.difficulty === 'hard'
          ? 0.88 + Math.random() * 0.28
          : 1.15 + Math.random() * 0.32;
    }

    const basketTop = this.basketY - this.basketH * 0.5;
    const catchHalfW = this.basketW * 0.52;

    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const item = this.items[i];
      item.y += item.speed * dt;
      const drawX =
        item.x + Math.sin(this.elapsed * item.swaySpeed + item.swayPhase) * item.swayAmp;

      // 画面下に落ちたら削除
      if (item.y - item.radius > viewport.height + 20) {
        this.items.splice(i, 1);
        continue;
      }

      // カゴの口とのキャッチ判定（高齢者にも気持ちよく入るよう少し広め）
      const horizOk = Math.abs(drawX - this.basketX) <= catchHalfW + item.radius * 0.45;
      const vertOk =
        item.y + item.radius >= basketTop &&
        item.y - item.radius <= basketTop + this.basketH * 0.65;

      if (horizOk && vertOk) {
        this._handleCatch(item, drawX, basketTop);
        this.items.splice(i, 1);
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

  _handleCatch(item, drawX, basketTop) {
    if (item.isObstacle) {
      this.score = Math.max(0, this.score + item.points);
      this.caughtByType.chestnut = (this.caughtByType.chestnut || 0) + 1;
      this.basketShake = 1;
      this.basketFlash = 1;

      this.audioManager.playPenaltyBuzzer();
      this.onScoreChange(this.score);
      this.onScorePopup({
        text: `${item.points}`,
        subText: `${item.label}！`,
        isPenalty: true
      });

      this._spawnBurst(drawX, basketTop, ['#78350f', '#dc2626', '#fbbf24'], 12);
      this.floatingTexts.push({
        x: drawX,
        y: basketTop - 16,
        vy: -58,
        text: `${item.points}`,
        isPenalty: true,
        age: 0,
        life: 0.78
      });
      return;
    }

    this.score += item.points;
    this.caughtTotal += 1;
    this.caughtByType[item.type] = (this.caughtByType[item.type] || 0) + 1;
    this.basketBounce = 1;

    this.audioManager.playCatch(item.soundTier);
    this.onScoreChange(this.score);
    this.onScorePopup({
      text: `+${item.points}!`,
      subText: `${item.label}！`,
      color: item.color
    });

    this._spawnBurst(drawX, basketTop, [item.color, '#fde047', '#ffffff'], 14);
    this.floatingTexts.push({
      x: drawX,
      y: basketTop - 18,
      vy: -74,
      text: `+${item.points}!`,
      isPenalty: false,
      color: item.color,
      age: 0,
      life: 0.75
    });
  }

  _spawnBurst(x, y, palette, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.PI + (Math.PI * i) / Math.max(1, count - 1) + (Math.random() - 0.5) * 0.4;
      const speed = 110 + Math.random() * 170;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 400,
        size: 5 + Math.random() * 5,
        color: palette[i % palette.length],
        age: 0,
        life: 0.48 + Math.random() * 0.22
      });
    }
  }

  renderCountdownOverlay(ctx, inputState, viewport) {
    this._renderTrackingGuide(ctx, inputState, viewport);
    this._renderBasket(ctx);
  }

  render(ctx, inputState, viewport) {
    this._renderTrackingGuide(ctx, inputState, viewport);

    // 落下アイテム描画
    for (const item of this.items) {
      const drawX =
        item.x + Math.sin(this.elapsed * item.swaySpeed + item.swayPhase) * item.swayAmp;
      this._renderItem(ctx, item, drawX);
    }

    // カゴ描画
    this._renderBasket(ctx);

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
      ctx.font = '900 40px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isPenalty ? '#450a0a' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isPenalty ? '#fca5a5' : '#fde047';
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
  }

  _renderTrackingGuide(ctx, inputState, viewport) {
    // 画面下部にうっすらとした移動レール
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(28, this.basketY + 8);
    ctx.lineTo(viewport.width - 28, this.basketY + 8);
    ctx.stroke();
    ctx.setLineDash([]);

    // カメラ検出時は鼻／両肩中点のトラッキングドットとガイドラインを描画
    if (!inputState?.isDebugMouse && inputState?.body) {
      const body = inputState.body;
      const anchor =
        body.shoulderMid && body.nose
          ? {
              x: body.shoulderMid.x * 0.55 + body.nose.x * 0.45,
              y: body.shoulderMid.y * 0.55 + body.nose.y * 0.45
            }
          : body.shoulderMid || body.nose;

      if (anchor) {
        ctx.strokeStyle = 'rgba(15, 118, 110, 0.5)';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(this.basketX, this.basketY - this.basketH * 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#14b8a6';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _renderItem(ctx, item, drawX) {
    ctx.save();
    ctx.translate(drawX, item.y);
    ctx.rotate(item.rotation + Math.sin(this.elapsed * 2 + item.swayPhase) * 0.08);

    const r = item.radius;
    if (item.type === 'apple') {
      // リンゴ
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(-r * 0.24, r * 0.05, r * 0.78, 0, Math.PI * 2);
      ctx.arc(r * 0.24, r * 0.05, r * 0.78, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.04, r * 0.98, r * 0.92, 0, 0, Math.PI * 2);
      ctx.stroke();

      // ヘタと葉
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = Math.max(4, r * 0.12);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.75);
      ctx.lineTo(r * 0.08, -r * 1.15);
      ctx.stroke();

      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.ellipse(r * 0.34, -r * 0.92, r * 0.34, r * 0.16, -0.45, 0, Math.PI * 2);
      ctx.fill();

      // ツヤ
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.36, -r * 0.26, r * 0.16, r * 0.28, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'mikan') {
      // ミカン
      const grad = ctx.createRadialGradient(-r * 0.28, -r * 0.28, r * 0.12, 0, 0, r * 1.05);
      grad.addColorStop(0, '#fed7aa');
      grad.addColorStop(0.32, '#fb923c');
      grad.addColorStop(1, '#ea580c');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.04, r * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      // ヘタ
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(0, -r * 0.85, r * 0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.36, -r * 0.24, r * 0.18, r * 0.24, -0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (item.type === 'strawberry') {
      // イチゴ
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(0, r * 1.06);
      ctx.bezierCurveTo(-r * 1.05, r * 0.48, -r * 1.02, -r * 0.82, 0, -r * 0.72);
      ctx.bezierCurveTo(r * 1.02, -r * 0.82, r * 1.05, r * 0.48, 0, r * 1.06);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      // タネ
      ctx.fillStyle = '#fde68a';
      const seeds = [
        [-0.35, -0.15],
        [0.35, -0.15],
        [-0.22, 0.35],
        [0.22, 0.35],
        [0, 0.08]
      ];
      for (const [sx, sy] of seeds) {
        ctx.beginPath();
        ctx.arc(sx * r, sy * r, Math.max(2.2, r * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }

      // 葉っぱ
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.moveTo(-r * 0.56, -r * 0.65);
      ctx.lineTo(-r * 0.2, -r * 0.98);
      ctx.lineTo(0, -r * 0.68);
      ctx.lineTo(r * 0.2, -r * 0.98);
      ctx.lineTo(r * 0.56, -r * 0.65);
      ctx.closePath();
      ctx.fill();
    } else {
      // イガグリ（お邪魔アイテム）
      ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.32, 0, Math.PI * 2);
      ctx.fill();

      const spikes = 12;
      ctx.fillStyle = '#78350f';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i += 1) {
        const angle = (Math.PI * i) / spikes;
        const dist = i % 2 === 0 ? r * 1.18 : r * 0.72;
        const px = Math.cos(angle) * dist;
        const py = Math.sin(angle) * dist;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }

    // 点数表示
    const labelText = item.isObstacle ? `${item.points}` : `${item.points}`;
    const fontSize = Math.round(r * (item.isObstacle ? 0.62 : 0.68));
    ctx.font = `900 ${fontSize}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, fontSize * 0.18);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeText(labelText, 0, item.type === 'strawberry' ? 3 : 1);
    ctx.fillStyle = item.isObstacle ? '#fecaca' : '#ffffff';
    ctx.fillText(labelText, 0, item.type === 'strawberry' ? 3 : 1);

    ctx.restore();
  }

  _renderBasket(ctx) {
    const w = this.basketW;
    const h = this.basketH;
    const shakeX = this.basketShake > 0 ? Math.sin(this.elapsed * 48) * 10 * this.basketShake : 0;
    const bounceScaleY = 1 + Math.sin(this.basketBounce * Math.PI) * 0.18;
    const bounceScaleX = 1 - Math.sin(this.basketBounce * Math.PI) * 0.08;
    const tilt = Math.max(-0.14, Math.min(0.14, this.basketVelX / 1800));

    ctx.save();
    ctx.translate(this.basketX + shakeX, this.basketY);
    ctx.rotate(tilt);
    ctx.scale(bounceScaleX, bounceScaleY);

    // 影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, h * 0.52, w * 0.44, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // カゴ本体（台形）
    ctx.fillStyle = this.basketFlash > 0.2 ? '#b91c1c' : '#d97706';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-w * 0.48, -h * 0.38);
    ctx.lineTo(w * 0.48, -h * 0.38);
    ctx.lineTo(w * 0.36, h * 0.48);
    ctx.lineTo(-w * 0.36, h * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 編み目模様
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.48)';
    ctx.lineWidth = 3;
    for (let x = -w * 0.45; x <= w * 0.45; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, -h * 0.4);
      ctx.lineTo(x * 0.8, h * 0.5);
      ctx.stroke();
    }
    for (let y = -h * 0.16; y <= h * 0.36; y += 18) {
      ctx.beginPath();
      ctx.moveTo(-w * 0.5, y);
      ctx.lineTo(w * 0.5, y);
      ctx.stroke();
    }
    ctx.restore();

    // カゴの上のフチ
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-w * 0.52, -h * 0.52, w * 1.04, h * 0.24, 12);
    ctx.fill();
    ctx.stroke();

    // カゴのラベル
    ctx.font = '900 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(69, 26, 3, 0.85)';
    ctx.strokeText('キャッチ！', 0, h * 0.1);
    ctx.fillStyle = '#fffbeb';
    ctx.fillText('キャッチ！', 0, h * 0.1);

    ctx.restore();
  }

  getResult(aborted = false) {
    const breakdown = [
      { label: 'リンゴ（10点）', count: this.caughtByType.apple || 0, color: '#ef4444' },
      { label: 'ミカン（20点）', count: this.caughtByType.mikan || 0, color: '#f97316' },
      { label: 'イチゴ（30点）', count: this.caughtByType.strawberry || 0, color: '#ec4899' }
    ];

    if (this.settings.obstacles !== false) {
      breakdown.push({
        label: 'イガグリ（-10点）',
        count: this.caughtByType.chestnut || 0,
        color: '#78350f'
      });
    }

    return {
      score: this.score,
      count: this.caughtTotal,
      countLabel: 'キャッチ数',
      countUnit: '個',
      aborted,
      breakdown
    };
  }

  destroy() {
    this.items = [];
    this.particles = [];
    this.floatingTexts = [];
    this.neutralXSamples = [];
  }
}
