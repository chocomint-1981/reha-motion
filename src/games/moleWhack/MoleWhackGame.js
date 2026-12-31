import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import {
  analyzeHand,
  drawRoundRect,
  renderHandOverlay
} from '../../core/handGestureUtils.js?v=1.0.13';

const RECENT_FIST_GRACE_SEC = 0.15;
const CROC_TELEGRAPH_SEC = 0.38;

/**
 * Game 1: もぐら＆ワニたたき（HandLandmarker・案B）
 * - モグラ（+10点）・金モグラ（+50点）は「パー✋」で叩く
 * - ワニは「グー👊🔨」で叩くと撃退（+50点）、「パー✋」で触れると −10点
 * - ラスト5秒はワニなしで「もぐらラッシュ！」
 * - マス数は 3×3（9マス）または 5×5（25マス）
 */
export class MoleWhackGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.gridSize = 3;
    this.holes = [];
    this.spawnTimer = 0.45;
    this.rushActive = false;
    this.rushTriggered = false;

    this.score = 0;
    this.hitTotal = 0;
    this.moleCount = 0;
    this.goldMoleCount = 0;
    this.crocSmashCount = 0;
    this.crocBiteCount = 0;
    this.combo = 0;
    this.maxCombo = 0;

    this.shakeTimer = 0;
    this.biteFlash = 0;
    this.particles = [];
    this.floatingTexts = [];
    this.flyingCrocs = [];

    this.handState = {
      right: { prevFist: false, recentFistTimer: 0, swingTimer: 0, lastPos: null },
      left: { prevFist: false, recentFistTimer: 0, swingTimer: 0, lastPos: null }
    };
    this.analyzedHands = [];
    this.activeCursors = [];
    this.handDetected = { right: false, left: false };
  }

  getRequiredModel() {
    return 'hand';
  }

  init(viewport) {
    this.gridSize = Number(this.settings.gridSize) === 5 ? 5 : 3;
    this.elapsed = 0;
    this.spawnTimer = 0.4;
    this.rushActive = false;
    this.rushTriggered = false;

    this.score = 0;
    this.hitTotal = 0;
    this.moleCount = 0;
    this.goldMoleCount = 0;
    this.crocSmashCount = 0;
    this.crocBiteCount = 0;
    this.combo = 0;
    this.maxCombo = 0;

    this.shakeTimer = 0;
    this.biteFlash = 0;
    this.particles = [];
    this.floatingTexts = [];
    this.flyingCrocs = [];

    this.handState = {
      right: { prevFist: false, recentFistTimer: 0, swingTimer: 0, lastPos: null },
      left: { prevFist: false, recentFistTimer: 0, swingTimer: 0, lastPos: null }
    };

    this._buildHoles(viewport);
  }

  onResize(viewport) {
    this._layoutHoles(viewport);
  }

  _buildHoles(viewport) {
    const total = this.gridSize * this.gridSize;
    this.holes = [];
    for (let i = 0; i < total; i += 1) {
      this.holes.push({
        idx: i,
        row: Math.floor(i / this.gridSize),
        col: i % this.gridSize,
        cx: 0,
        cy: 0,
        rx: 50,
        ry: 24,
        hitRadius: 50,
        state: 'empty', // 'empty' | 'telegraph' | 'up' | 'hit' | 'bite'
        type: 'mole', // 'mole' | 'gold_mole' | 'croc'
        timer: 0,
        stayDuration: 2.2,
        popRatio: 0,
        bounceCooldown: 0,
        cooldown: 0
      });
    }
    this._layoutHoles(viewport);
  }

  _getBoardRect(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const is5 = this.gridSize === 5;
    const topSafe = topHudHeight + (is5 ? 52 : 56);
    const bottomSafe = H - 46;
    const availH = Math.max(220, bottomSafe - topSafe);
    const availW = Math.max(300, W - (is5 ? 64 : 110));

    const boardW = Math.min(availW, is5 ? 920 : 760);
    const boardH = is5 ? availH * 0.94 : Math.min(availH * 0.8, 490);
    const boardX = (W - boardW) * 0.5;

    let boardY = topSafe + (availH - boardH) * 0.5;
    const spawnHeight = this.settings.spawnHeight || 'standard';
    if (availH - boardH > 12) {
      const free = availH - boardH;
      if (spawnHeight === 'high') boardY = topSafe + free * 0.08;
      else if (spawnHeight === 'low') boardY = topSafe + free * 0.92;
      else boardY = topSafe + free * 0.5;
    }

    return { x: boardX, y: boardY, w: boardW, h: boardH };
  }

  _layoutHoles(viewport) {
    const n = this.gridSize;
    const board = this._getBoardRect(viewport);
    const cellW = board.w / n;
    const cellH = board.h / n;
    const is5 = n === 5;

    for (const hole of this.holes) {
      hole.cx = board.x + (hole.col + 0.5) * cellW;
      // 穴をセルの少し下に配置し、キャラが上へニョキッと飛び出すスペースを確保
      hole.cy = board.y + (hole.row + (is5 ? 0.72 : 0.74)) * cellH;
      hole.rx = Math.min(cellW * (is5 ? 0.36 : 0.37), is5 ? 54 : 84);
      hole.ry = Math.max(12, hole.rx * 0.38);
      hole.charRadius = Math.min(cellW * (is5 ? 0.3 : 0.33), cellH * (is5 ? 0.36 : 0.38), is5 ? 36 : 56);
      hole.hitRadius = hole.charRadius * (is5 ? 1.05 : 1.15);
    }
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'マウス移動＝パー✋（モグラ）、左クリック長押し＝グー👊（ワニ撃退）';
    }
    return '手がよく映る距離で準備しましょう（モグラ＝パー✋／ワニ＝グー👊）';
  }

  _spawnParticles(x, y, colors, count = 16, speedBase = 140) {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = speedBase + Math.random() * 150;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 70,
        gravity: 360,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        age: 0,
        life: 0.48 + Math.random() * 0.25
      });
    }
  }

  _addFloatingText(x, y, text, subText = '', isGold = false, isPenalty = false) {
    this.floatingTexts.push({
      x,
      y,
      vy: -62,
      text,
      subText,
      isGold,
      isPenalty,
      age: 0,
      life: 0.85
    });
  }

  update(dt, inputState) {
    this.elapsed += dt;
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    this.biteFlash = Math.max(0, this.biteFlash - dt * 2.8);

    // ラスト5秒ラッシュ突入判定
    const rem = inputState?.remainingTime;
    if (typeof rem === 'number' && rem <= 5 && rem > 0) {
      this.rushActive = true;
      if (!this.rushTriggered) {
        this.rushTriggered = true;
        this.audioManager.playRushStart();
        this.onScorePopup({
          text: '🔥 ラスト5秒！',
          subText: 'もぐらラッシュ開始！',
          isGold: true
        });
        // 出現中・予兆中のワニを即座に引っ込める
        for (const h of this.holes) {
          if (h.type === 'croc' && (h.state === 'up' || h.state === 'telegraph')) {
            h.state = 'empty';
            h.popRatio = 0;
            h.cooldown = 0.1;
          }
        }
        this.spawnTimer = 0.08;
      }
    }

    // 手カーソルの更新
    this._updateCursors(dt, inputState);

    // 穴・キャラの状態更新
    this._updateHoles(dt);

    // スポーン処理
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._trySpawn();
    }

    // 当たり判定
    this._checkHits();

    // エフェクト更新
    this._updateEffects(dt);
  }

  _updateCursors(dt, inputState) {
    this.activeCursors = [];

    if (inputState?.isDebugMouse) {
      this.analyzedHands = [];
      this.handDetected = { right: true, left: true };
      const st = this.handState.right;
      const isFist = Boolean(inputState?.pointer?.isDown);
      if (isFist) st.recentFistTimer = RECENT_FIST_GRACE_SEC;
      else st.recentFistTimer = Math.max(0, st.recentFistTimer - dt);
      st.swingTimer = Math.max(0, st.swingTimer - dt);
      st.prevFist = isFist;
      const pos = {
        x: inputState?.pointer?.x ?? 512,
        y: inputState?.pointer?.y ?? 384
      };
      st.lastPos = pos;
      this.activeCursors.push({
        side: 'right',
        x: pos.x,
        y: pos.y,
        isFist,
        recentFist: st.recentFistTimer > 0,
        swingTimer: st.swingTimer,
        isDebug: true
      });
      return;
    }

    const handMode = this.settings.handMode || 'both';
    const rawHands = inputState?.handLandmarks || [];
    this.analyzedHands = rawHands.map((h) => analyzeHand(h)).filter(Boolean);

    this.handDetected = {
      right: this.analyzedHands.some((h) => h.side === 'right'),
      left: this.analyzedHands.some((h) => h.side === 'left')
    };

    const sides = ['right', 'left'];
    for (const side of sides) {
      const st = this.handState[side];
      st.swingTimer = Math.max(0, st.swingTimer - dt);
      const h = this.analyzedHands.find((item) => item.side === side);
      const isAllowed = handMode === 'both' || handMode === side;

      if (!h || !isAllowed) {
        st.prevFist = false;
        st.recentFistTimer = Math.max(0, st.recentFistTimer - dt);
        continue;
      }

      const isFist = h.isFist || (st.prevFist && h.isFistHold);
      st.prevFist = isFist;
      if (isFist) {
        st.recentFistTimer = RECENT_FIST_GRACE_SEC;
      } else {
        st.recentFistTimer = Math.max(0, st.recentFistTimer - dt);
      }
      st.lastPos = h.palmCenter;

      this.activeCursors.push({
        side,
        x: h.palmCenter.x,
        y: h.palmCenter.y,
        isFist,
        recentFist: st.recentFistTimer > 0,
        swingTimer: st.swingTimer,
        isDebug: false
      });
    }
  }

  _updateHoles(dt) {
    for (const h of this.holes) {
      if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
      if (h.bounceCooldown > 0) h.bounceCooldown = Math.max(0, h.bounceCooldown - dt);

      if (h.state === 'empty') {
        h.popRatio = Math.max(0, h.popRatio - dt * 5);
        continue;
      }

      if (h.state === 'telegraph') {
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'up';
          h.timer = h.stayDuration;
        }
        continue;
      }

      if (h.state === 'up') {
        h.popRatio = Math.min(1, h.popRatio + dt * (this.rushActive ? 9 : 6.5));
        h.timer -= dt;
        if (h.timer <= 0) {
          h.state = 'empty';
          h.cooldown = this.rushActive ? 0.14 : 0.45;
        }
        continue;
      }

      if (h.state === 'hit' || h.state === 'bite') {
        h.timer -= dt;
        h.popRatio = Math.max(0, h.popRatio - dt * 4.2);
        if (h.timer <= 0) {
          h.state = 'empty';
          h.popRatio = 0;
          h.cooldown = this.rushActive ? 0.14 : 0.36;
        }
      }
    }
  }

  _trySpawn() {
    const is5 = this.gridSize === 5;
    const activeCount = this.holes.filter((h) => h.state === 'up' || h.state === 'telegraph').length;
    const maxActive = this.rushActive
      ? is5
        ? 9
        : 5
      : is5
        ? 4
        : 3;

    if (activeCount >= maxActive) {
      this.spawnTimer = 0.16;
      return;
    }

    const candidates = this.holes.filter((h) => h.state === 'empty' && h.cooldown <= 0);
    if (candidates.length === 0) {
      this.spawnTimer = 0.12;
      return;
    }

    const spawnBatch = this.rushActive ? (is5 ? 2 : 1) : 1;
    for (let b = 0; b < spawnBatch; b += 1) {
      const pool = this.holes.filter((h) => h.state === 'empty' && h.cooldown <= 0);
      if (pool.length === 0) break;

      const roll = Math.random();
      let type = 'mole';
      if (this.rushActive) {
        type = roll < 0.28 ? 'gold_mole' : 'mole';
      } else {
        if (roll < 0.25) type = 'croc';
        else if (roll < 0.38) type = 'gold_mole';
        else type = 'mole';
      }

      // ワニは手がすぐ近くにある穴には出さない（理不尽な即マイナス防止）
      let pickPool = pool;
      if (type === 'croc') {
        const safePool = pool.filter((hole) => {
          const targetY = hole.cy - hole.charRadius * 0.55;
          return this.activeCursors.every(
            (c) => Math.hypot(c.x - hole.cx, c.y - targetY) > hole.hitRadius + 70
          );
        });
        if (safePool.length === 0) {
          type = 'mole';
        } else {
          pickPool = safePool;
        }
      }

      const target = pickPool[Math.floor(Math.random() * pickPool.length)];
      target.type = type;
      target.popRatio = 0;
      target.bounceCooldown = 0;

      if (type === 'croc') {
        target.state = 'telegraph';
        target.timer = CROC_TELEGRAPH_SEC;
        target.stayDuration = is5 ? 2.15 : 2.35;
      } else {
        target.state = 'up';
        const baseStay = type === 'gold_mole' ? 1.55 : is5 ? 2.05 : 2.35;
        target.stayDuration = this.rushActive ? baseStay * 0.72 : baseStay;
        target.timer = target.stayDuration;
      }
    }

    if (this.rushActive) {
      this.spawnTimer = is5 ? 0.17 : 0.25;
    } else {
      const baseInterval = is5 ? 0.56 : 0.82;
      this.spawnTimer = baseInterval + (Math.random() - 0.4) * 0.18;
    }
  }

  _checkHits() {
    if (this.activeCursors.length === 0) return;

    for (const h of this.holes) {
      if (h.state !== 'up' || h.popRatio < 0.32) continue;

      const charY = h.cy - h.charRadius * 0.62 * h.popRatio;

      for (const c of this.activeCursors) {
        const d = Math.hypot(c.x - h.cx, c.y - charY);
        const cursorBonus = this.gridSize === 5 ? 12 : 20;
        if (d > h.hitRadius + cursorBonus) continue;

        const st = this.handState[c.side];

        if (h.type === 'croc') {
          if (c.isFist || c.recentFist) {
            // ワニをグーで撃退！ +50点
            this._handleCrocSmash(h, charY, st);
          } else {
            // ワニにパーで触れて噛まれた！ -10点
            this._handleCrocBite(h, charY);
          }
          break;
        }

        // モグラ / 金モグラ
        if (c.isFist) {
          // 案B：モグラをグーで触った場合は減点なしで軽く弾く
          if (h.bounceCooldown <= 0) {
            h.bounceCooldown = 0.45;
            st.swingTimer = 0.18;
            this.audioManager.playBounce();
            this._addFloatingText(h.cx, charY - 26, '✋パーでたたこう！', '', false, false);
          }
        } else {
          this._handleMoleHit(h, charY, st);
          break;
        }
      }
    }
  }

  _handleMoleHit(hole, charY, handSt) {
    const isGold = hole.type === 'gold_mole';
    hole.state = 'hit';
    hole.timer = 0.32;
    handSt.swingTimer = 0.2;

    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.hitTotal += 1;
    if (isGold) this.goldMoleCount += 1;
    else this.moleCount += 1;

    let points = isGold ? 50 : 10;
    const comboBonus = this.combo > 0 && this.combo % 5 === 0 ? 10 : 0;
    points += comboBonus;
    this.score += points;

    this.onScoreChange(this.score);
    this.audioManager.playMoleHit(isGold);

    if (isGold) {
      this.onScorePopup({
        text: `+${points}!`,
        subText: comboBonus ? `金モグラ＆${this.combo}コンボ！` : '金モグラ ヒット！',
        isGold: true
      });
    } else if (comboBonus > 0) {
      this.onScorePopup({
        text: `+${points}!`,
        subText: `${this.combo}コンボ ボーナス+10！`,
        isGold: true
      });
    }

    this._addFloatingText(
      hole.cx,
      charY - 22,
      `+${points}!`,
      this.combo >= 3 ? `${this.combo}コンボ!` : '',
      isGold || comboBonus > 0,
      false
    );
    this._spawnParticles(
      hole.cx,
      charY,
      isGold ? ['#fde047', '#f59e0b', '#ffffff'] : ['#fde68a', '#38bdf8', '#ffffff'],
      isGold ? 20 : 12,
      isGold ? 160 : 120
    );
  }

  _handleCrocSmash(hole, charY, handSt) {
    hole.state = 'empty';
    hole.popRatio = 0;
    hole.cooldown = 0.48;
    handSt.swingTimer = 0.26;

    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.hitTotal += 1;
    this.crocSmashCount += 1;

    const comboBonus = this.combo > 0 && this.combo % 5 === 0 ? 10 : 0;
    const points = 50 + comboBonus;
    this.score += points;

    this.onScoreChange(this.score);
    this.audioManager.playGoldSparkle();
    this.onScorePopup({
      text: `+${points}!`,
      subText: '👊 ワニ撃退！ナイスグー！',
      isGold: true
    });

    // ワニを吹き飛ばすアニメ
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.flyingCrocs.push({
      x: hole.cx,
      y: charY,
      vx: dir * (280 + Math.random() * 140),
      vy: -360,
      rot: 0,
      vr: dir * 12,
      r: hole.charRadius,
      age: 0,
      life: 0.72
    });

    this._addFloatingText(hole.cx, charY - 28, `撃退 +${points}!`, 'ナイスグー！', true, false);
    this._spawnParticles(hole.cx, charY, ['#fde047', '#22c55e', '#f97316', '#ffffff'], 24, 180);
  }

  _handleCrocBite(hole, charY) {
    hole.state = 'bite';
    hole.timer = 0.38;

    this.combo = 0;
    this.crocBiteCount += 1;
    this.score = Math.max(0, this.score - 10);
    this.shakeTimer = 0.28;
    this.biteFlash = 0.85;

    this.onScoreChange(this.score);
    this.audioManager.playPenaltyBuzzer();
    this.onScorePopup({
      text: '−10…',
      subText: 'ワニはグー👊で叩こう！',
      isPenalty: true
    });

    this._addFloatingText(hole.cx, charY - 22, 'ガブッ！−10', 'ワニはグー👊', false, true);
    this._spawnParticles(hole.cx, charY, ['#ef4444', '#fca5a5'], 12, 120);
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
    }

    for (let i = this.flyingCrocs.length - 1; i >= 0; i -= 1) {
      const fc = this.flyingCrocs[i];
      fc.age += dt;
      if (fc.age >= fc.life) {
        this.flyingCrocs.splice(i, 1);
        continue;
      }
      fc.vy += 900 * dt;
      fc.x += fc.vx * dt;
      fc.y += fc.vy * dt;
      fc.rot += fc.vr * dt;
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

  renderCountdownOverlay(ctx, inputState, viewport) {
    this._renderFieldAndHoles(ctx, viewport);
    if (!inputState?.isDebugMouse) {
      const rawHands = inputState?.handLandmarks || [];
      const analyzed = rawHands.map((h) => analyzeHand(h)).filter(Boolean);
      renderHandOverlay(ctx, analyzed, { handMode: this.settings.handMode || 'both' });
    }
  }

  render(ctx, inputState, viewport) {
    ctx.save();

    // ワニ噛み時の軽い画面シェイク
    if (this.shakeTimer > 0) {
      const amp = 9 * (this.shakeTimer / 0.28);
      ctx.translate((Math.random() - 0.5) * amp * 2, (Math.random() - 0.5) * amp * 2);
    }

    // 1. 草原フィールドと穴・キャラクター
    this._renderFieldAndHoles(ctx, viewport);

    // 2. 撃退で吹き飛ぶワニ
    for (const fc of this.flyingCrocs) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - fc.age / fc.life);
      ctx.translate(fc.x, fc.y);
      ctx.rotate(fc.rot);
      this._drawCrocSprite(ctx, 0, 0, fc.r, true);
      ctx.restore();
    }

    // 3. 手の骨格（薄く表示）
    if (!inputState?.isDebugMouse) {
      const highlightBySide = {};
      for (const c of this.activeCursors) {
        highlightBySide[c.side] = {
          mode: c.isFist ? 'fist' : 'open',
          color: c.isFist ? '#facc15' : c.side === 'right' ? '#38bdf8' : '#fb923c'
        };
      }
      renderHandOverlay(ctx, this.analyzedHands, {
        handMode: this.settings.handMode || 'both',
        highlightBySide
      });
    }

    // 4. 手指カーソル（パー＝手のひら / グー＝ピコピコハンマー）
    this._renderCursors(ctx);

    // 5. パーティクル・フローティング得点
    this._renderEffects(ctx);

    // 6. 上部ルールミニガイド・コンボ・ラスト5秒バナー
    this._renderTopBanner(ctx, viewport);

    // 7. 下部ヒントピル
    this._renderBottomHint(ctx, inputState, viewport);

    // 8. ワニ噛み赤フラッシュ
    if (this.biteFlash > 0) {
      ctx.fillStyle = `rgba(220, 38, 38, ${this.biteFlash * 0.28})`;
      ctx.fillRect(0, 0, viewport.width, viewport.height);
    }

    ctx.restore();
  }

  _renderFieldAndHoles(ctx, viewport) {
    const board = this._getBoardRect(viewport);
    const is5 = this.gridSize === 5;

    ctx.save();
    // 半透明の草原プレート
    ctx.fillStyle = this.rushActive
      ? 'rgba(254, 240, 138, 0.34)'
      : 'rgba(22, 163, 74, 0.28)';
    ctx.strokeStyle = this.rushActive
      ? 'rgba(250, 204, 21, 0.92)'
      : 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = this.rushActive ? 5 : 3;
    ctx.beginPath();
    drawRoundRect(ctx, board.x - 10, board.y - 6, board.w + 20, board.h + 16, 28);
    ctx.fill();
    ctx.stroke();

    // 各穴と飛び出すキャラクター
    for (const h of this.holes) {
      // 穴の奥（暗い楕円）
      ctx.fillStyle = '#3f2e21';
      ctx.beginPath();
      ctx.ellipse(h.cx, h.cy, h.rx, h.ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // 予兆（ワニの目・波紋）
      if (h.state === 'telegraph') {
        const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 22);
        ctx.strokeStyle = `rgba(34, 197, 94, ${0.45 + pulse * 0.45})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(h.cx, h.cy, h.rx * (1.05 + pulse * 0.14), h.ry * (1.1 + pulse * 0.18), 0, 0, Math.PI * 2);
        ctx.stroke();

        // 光る緑の目
        const eyeY = h.cy - h.ry * 0.22;
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(h.cx - h.rx * 0.26, eyeY, is5 ? 4 : 6, 0, Math.PI * 2);
        ctx.arc(h.cx + h.rx * 0.26, eyeY, is5 ? 4 : 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 穴からニョキッと出るクリッピング描画
      if (h.popRatio > 0.02) {
        const r = h.charRadius;
        const charY = h.cy + r * 0.85 - r * 1.48 * h.popRatio;

        ctx.save();
        ctx.beginPath();
        ctx.rect(h.cx - h.rx * 1.35, h.cy - r * 2.5, h.rx * 2.7, r * 2.5 + 3);
        ctx.clip();

        if (h.type === 'croc') {
          this._drawCrocSprite(ctx, h.cx, charY, r, h.state === 'bite');
        } else {
          this._drawMoleSprite(ctx, h.cx, charY, r, h.type === 'gold_mole', h.state === 'hit');
        }
        ctx.restore();

        // 小さなルールバッジ（出現中のみ）
        if (h.state === 'up' && h.popRatio > 0.65 && !is5) {
          const badgeY = charY - r * 1.1;
          const badgeText = h.type === 'croc' ? '👊50 / ✋×' : h.type === 'gold_mole' ? '✋+50' : '✋+10';
          ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
          const bw = ctx.measureText(badgeText).width + 14;
          ctx.fillStyle = h.type === 'croc' ? 'rgba(21, 128, 61, 0.92)' : 'rgba(15, 23, 42, 0.82)';
          ctx.beginPath();
          drawRoundRect(ctx, h.cx - bw * 0.5, badgeY - 11, bw, 22, 11);
          ctx.fill();
          ctx.fillStyle = h.type === 'gold_mole' ? '#fde047' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, h.cx, badgeY + 0.5);
        }
      }

      // 手前の土フチ（キャラの根本を自然に隠す）
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = is5 ? 5 : 8;
      ctx.beginPath();
      ctx.ellipse(h.cx, h.cy + 1, h.rx + 2, h.ry + 2, 0, 0.05 * Math.PI, 0.95 * Math.PI);
      ctx.stroke();

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = is5 ? 2 : 3;
      ctx.beginPath();
      ctx.ellipse(h.cx, h.cy + 2, h.rx + 3, h.ry + 3, 0, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawMoleSprite(ctx, cx, cy, r, isGold, isHit) {
    ctx.save();
    ctx.translate(cx, cy);

    // 胴体
    ctx.fillStyle = isGold ? '#f59e0b' : '#92400e';
    ctx.strokeStyle = isGold ? '#fef08a' : '#451a03';
    ctx.lineWidth = isGold ? 4 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.88, Math.PI, 0);
    ctx.lineTo(r * 0.88, r * 0.95);
    ctx.lineTo(-r * 0.88, r * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 鼻まわり（明るい楕円）
    ctx.fillStyle = isGold ? '#fef3c7' : '#fde68a';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.16, r * 0.42, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // 鼻
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(0, r * 0.06, r * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // 目
    if (isHit) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.5;
      for (const sx of [-1, 1]) {
        const ex = sx * r * 0.34;
        const ey = -r * 0.2;
        ctx.beginPath();
        ctx.moveTo(ex - r * 0.12, ey - r * 0.12);
        ctx.lineTo(ex + r * 0.12, ey + r * 0.12);
        ctx.moveTo(ex + r * 0.12, ey - r * 0.12);
        ctx.lineTo(ex - r * 0.12, ey + r * 0.12);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-r * 0.32, -r * 0.22, r * 0.11, 0, Math.PI * 2);
      ctx.arc(r * 0.32, -r * 0.22, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-r * 0.35, -r * 0.26, r * 0.04, 0, Math.PI * 2);
      ctx.arc(r * 0.29, -r * 0.26, r * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }

    // ひげ
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * r * 0.34, r * 0.14);
      ctx.lineTo(sx * r * 0.72, r * 0.06);
      ctx.moveTo(sx * r * 0.34, r * 0.24);
      ctx.lineTo(sx * r * 0.7, r * 0.28);
      ctx.stroke();
    }

    // 金モグラの王冠
    if (isGold) {
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, -r * 0.72);
      ctx.lineTo(-r * 0.5, -r * 1.12);
      ctx.lineTo(-r * 0.16, -r * 0.9);
      ctx.lineTo(0, -r * 1.2);
      ctx.lineTo(r * 0.16, -r * 0.9);
      ctx.lineTo(r * 0.5, -r * 1.12);
      ctx.lineTo(r * 0.42, -r * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawCrocSprite(ctx, cx, cy, r, isBiting) {
    ctx.save();
    ctx.translate(cx, cy);

    // 緑のワニ顔
    ctx.fillStyle = '#16a34a';
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.88, Math.PI, 0);
    ctx.lineTo(r * 0.92, r * 0.95);
    ctx.lineTo(-r * 0.92, r * 0.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 口（大きく開いた赤い口）
    const mouthH = isBiting ? r * 0.55 : r * 0.38;
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    drawRoundRect(ctx, -r * 0.68, r * 0.04, r * 1.36, mouthH, r * 0.18);
    ctx.fill();

    // ギザギザの歯
    ctx.fillStyle = '#ffffff';
    const teethCount = 4;
    const tw = (r * 1.18) / teethCount;
    for (let i = 0; i < teethCount; i += 1) {
      const tx = -r * 0.59 + i * tw;
      ctx.beginPath();
      ctx.moveTo(tx, r * 0.04);
      ctx.lineTo(tx + tw * 0.5, r * 0.04 + r * 0.18);
      ctx.lineTo(tx + tw, r * 0.04);
      ctx.closePath();
      ctx.fill();
    }

    // 怒り目
    for (const sx of [-1, 1]) {
      const ex = sx * r * 0.34;
      const ey = -r * 0.3;
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.08, 0, Math.PI * 2);
      ctx.fill();

      // まゆげ
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ex - sx * r * 0.22, ey - r * 0.24);
      ctx.lineTo(ex + sx * r * 0.2, ey - r * 0.08);
      ctx.stroke();
    }

    ctx.restore();
  }

  _renderCursors(ctx) {
    for (const c of this.activeCursors) {
      const isRight = c.side === 'right';
      const baseColor = isRight ? '#0284c7' : '#ea580c';
      const swingAngle = c.swingTimer > 0 ? Math.sin((c.swingTimer / 0.26) * Math.PI) * -0.9 : 0;

      ctx.save();
      ctx.translate(c.x, c.y);

      if (c.isFist) {
        // グー：金色オーラ＋ピコピコハンマー🔨
        ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.rotate(swingAngle);
        ctx.font = '46px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🔨', 0, -2);
      } else {
        // パー：色リング＋手のひら✋
        ctx.fillStyle = isRight ? 'rgba(2, 132, 199, 0.28)' : 'rgba(234, 88, 12, 0.28)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 3.5;
        ctx.stroke();

        ctx.font = '38px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✋', 0, 2);
      }

      ctx.restore();
    }
  }

  _renderTopBanner(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const y = topHudHeight + 6;

    ctx.save();
    if (this.rushActive) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 16);
      const text = '🔥 ラスト5秒！もぐらラッシュ！（ワニなし）';
      ctx.font = '900 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const bw = Math.min(W - 36, ctx.measureText(text).width + 44);
      ctx.fillStyle = pulse > 0.5 ? '#ea580c' : '#dc2626';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      drawRoundRect(ctx, W * 0.5 - bw * 0.5, y, bw, 42, 21);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, W * 0.5, y + 22);
      ctx.restore();
      return;
    }

    // 通常時：ルールミニガイド＋コンボバッジ
    const guideText = `モグラ＝✋パー(+10)　｜　ワニ＝👊グー(+50) / ✋パー(−10)`;
    ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const gw = Math.min(W - 180, ctx.measureText(guideText).width + 36);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    drawRoundRect(ctx, W * 0.5 - gw * 0.5, y, gw, 38, 19);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(guideText, W * 0.5, y + 20);

    if (this.combo >= 2) {
      const cText = `${this.combo}コンボ！`;
      ctx.font = '900 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const cw = ctx.measureText(cText).width + 24;
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      drawRoundRect(ctx, W * 0.5 + gw * 0.5 + 10, y + 3, cw, 32, 16);
      ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.fillText(cText, W * 0.5 + gw * 0.5 + 10 + cw * 0.5, y + 20);
    }

    ctx.restore();
  }

  _renderEffects(ctx) {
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

    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 36 : 28}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isPenalty ? '#7f1d1d' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : ft.isPenalty ? '#fca5a5' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeText(ft.subText, 0, 24);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(ft.subText, 0, 24);
      }
      ctx.restore();
    }
  }

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';

    if (inputState?.isDebugMouse) {
      text = 'デバッグ：移動＝パー✋ ／ 左ボタン長押し＝グー👊🔨（ワニ撃退）';
    } else {
      const mode = this.settings.handMode || 'both';
      const missR = (mode === 'right' || mode === 'both') && !this.handDetected.right;
      const missL = (mode === 'left' || mode === 'both') && !this.handDetected.left;
      if (missR && missL) text = '両手をカメラの前に見せてください';
      else if (missR) text = '右手をカメラの前に見せてください';
      else if (missL) text = '左手をカメラの前に見せてください';
    }

    if (!text) return;

    ctx.save();
    ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 40);
    const pillH = 36;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 8;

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
      count: this.hitTotal,
      countLabel: 'たたいた数',
      countUnit: '匹',
      aborted,
      breakdown: [
        { label: 'モグラ（+10点）', count: this.moleCount, unit: '匹', color: '#92400e' },
        { label: '金モグラ（+50点）', count: this.goldMoleCount, unit: '匹', color: '#f59e0b' },
        { label: 'ワニ撃退（+50点）', count: this.crocSmashCount, unit: '匹', color: '#16a34a' },
        { label: 'ワニに噛まれた（−10点）', count: this.crocBiteCount, unit: '回', color: '#dc2626' },
        { label: '最大コンボ', count: this.maxCombo, unit: '連続', color: '#0284c7' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
    this.flyingCrocs = [];
  }
}
