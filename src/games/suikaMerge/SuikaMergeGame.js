import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import {
  analyzeHand,
  drawRoundRect,
  PINCH_FINGER_LIST,
  PINCH_FINGERS,
  renderHandOverlay
} from '../../core/handGestureUtils.js?v=1.0.13';

const MATTER_ESM_URL = 'https://cdn.jsdelivr.net/npm/matter-js@0.20.0/+esm';
let matterPromise = null;

function loadMatter() {
  if (!matterPromise) {
    matterPromise = import(MATTER_ESM_URL).then((mod) => mod.default || mod);
  }
  return matterPromise;
}

// 9段階のフルーツ進化テーブル（腕の疲れ軽減のため大きめ設計・決着がつきやすいサイズ）
const FRUITS = [
  { tier: 0, id: 'cherry', name: 'さくらんぼ', emoji: '🍒', r: 22, points: 0, color: '#dc2626', bg: '#fee2e2' },
  { tier: 1, id: 'strawberry', name: 'いちご', emoji: '🍓', r: 29, points: 10, color: '#e11d48', bg: '#ffe4e6' },
  { tier: 2, id: 'grape', name: 'ぶどう', emoji: '🍇', r: 36, points: 20, color: '#7c3aed', bg: '#ede9fe' },
  { tier: 3, id: 'orange', name: 'みかん', emoji: '🍊', r: 44, points: 40, color: '#f97316', bg: '#ffedd5' },
  { tier: 4, id: 'apple', name: 'りんご', emoji: '🍎', r: 53, points: 60, color: '#ef4444', bg: '#fecaca' },
  { tier: 5, id: 'pear', name: 'なし', emoji: '🍐', r: 63, points: 90, color: '#84cc16', bg: '#ecfccb' },
  { tier: 6, id: 'peach', name: 'もも', emoji: '🍑', r: 74, points: 130, color: '#ec4899', bg: '#fce7f3' },
  { tier: 7, id: 'melon', name: 'メロン', emoji: '🍈', r: 86, points: 200, color: '#16a34a', bg: '#dcfce7' },
  { tier: 8, id: 'watermelon', name: 'スイカ', emoji: '🍉', r: 100, points: 500, color: '#15803d', bg: '#bbf7d0' }
];

const WATERMELON_TIER = 8;
const DOUBLE_WATERMELON_BONUS = 1000;
const FINGER_BONUS_POINTS = 10;

const DROP_WEIGHTS = [
  { tier: 0, weight: 0.26 },
  { tier: 1, weight: 0.3 },
  { tier: 2, weight: 0.26 },
  { tier: 3, weight: 0.18 }
];

const MODE_LABELS = {
  endless: '無限モード',
  suika_race: 'スイカができるまで',
  time_150: '150秒タイムアタック'
};

const MODE_BADGES = {
  endless: '♾️ 無限モード',
  suika_race: '⏱️ スイカ達成タイム',
  time_150: '⚡ 150秒アタック'
};

const FIXED_DT = 1 / 60;
const DROP_COOLDOWN_SEC = 0.55;
const OPEN_RELEASE_SEC = 0.07;
const LOST_PINCH_RELEASE_SEC = 0.2;
const CHAIN_WINDOW_SEC = 1.25;
const OVERFLOW_GRACE_AGE_SEC = 1.6;
const OVERFLOW_LIMIT_SEC = 2.6;
const GAMEOVER_PAUSE_SEC = 0.85;
const WALL_THICKNESS = 32;

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function pickDropTier() {
  const r = Math.random();
  let acc = 0;
  for (const entry of DROP_WEIGHTS) {
    acc += entry.weight;
    if (r <= acc) return entry.tier;
  }
  return 0;
}

/**
 * Game 5: スイカづくりドロップ（Matter.js 2D物理・指先つまみ落下マージゲーム）
 * - 果物を指先でつまんで左右へ狙い、離して落とす
 * - 同じ果物2つがくっつくと1段階大きな果物に進化して得点アップ
 * - 🍉スイカ完成で +500点ボーナス（スイカ同士で +1000点ダブルボーナス）
 * - 右手プレイ時は箱をやや左、左手プレイ時はやや右へ配置して手で隠れにくくする
 */
export class SuikaMergeGame extends BaseGame {
  constructor(context) {
    super(context);
    this.Matter = null;
    this.engine = null;
    this.world = null;
    this.walls = null; // { left, right, floor }
    this.matterError = null;
    this.destroyed = false;

    this.elapsed = 0;
    this.physicsAccum = 0;
    this.lastViewport = { width: 1024, height: 768, topHudHeight: 84 };

    this.state = 'playing'; // 'playing' | 'cleared' | 'gameover'
    this.clearTimeSec = null;
    this.gameOverTimer = 0;
    this.gameOverNotified = false;

    this.fruits = [];
    this.pendingMergePairs = [];
    this.nextFruitId = 1;

    this.currentFruit = null; // { tier, x, y, r, held, heldSide, requiredFinger, fingerBonus, spawnScale, openTimer, lostTimer }
    this.nextTier = 0;
    this.dropCooldown = 0;
    this.overflowTimer = 0;

    this.chainWindowTimer = 0;
    this.chainCount = 0;
    this.maxChain = 0;

    this.score = 0;
    this.mergeCount = 0;
    this.dropCount = 0;
    this.watermelonCount = 0;
    this.maxTierReached = 0;
    this.fingerBonusCount = 0;

    this.particles = [];
    this.mergeRings = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };

    this.handStatus = { rightDetected: false, leftDetected: false };
    this.analyzedHands = [];
    this.highlightBySide = {};
    this.pinchGuideBySide = {};
    this.lastMouseDown = false;
  }

  getRequiredModel() {
    return 'hand';
  }

  getDuration() {
    return this.settings.suikaMode === 'time_150' ? 150 : 0;
  }

  init(viewport) {
    this.destroyed = false;
    this.matterError = null;
    this.lastViewport = viewport || this.lastViewport;

    this.elapsed = 0;
    this.physicsAccum = 0;
    this.state = 'playing';
    this.clearTimeSec = null;
    this.gameOverTimer = 0;
    this.gameOverNotified = false;

    this.fruits = [];
    this.pendingMergePairs = [];
    this.nextFruitId = 1;

    this.dropCooldown = 0;
    this.overflowTimer = 0;
    this.chainWindowTimer = 0;
    this.chainCount = 0;
    this.maxChain = 0;

    this.score = 0;
    this.mergeCount = 0;
    this.dropCount = 0;
    this.watermelonCount = 0;
    this.maxTierReached = 0;
    this.fingerBonusCount = 0;

    this.particles = [];
    this.mergeRings = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };

    this.handStatus = { rightDetected: false, leftDetected: false };
    this.analyzedHands = [];
    this.highlightBySide = {};
    this.pinchGuideBySide = {};
    this.lastMouseDown = false;

    this.nextTier = pickDropTier();
    this._spawnReadyFruit(this.lastViewport);
    this._initPhysics(this.lastViewport);
  }

  async _initPhysics(viewport) {
    try {
      const Matter = await loadMatter();
      if (this.destroyed) return;
      this.Matter = Matter;
      this.engine = Matter.Engine.create({
        positionIterations: 8,
        velocityIterations: 6
      });
      this.engine.gravity.y = 1.6;
      this.world = this.engine.world;

      this._rebuildWalls(viewport);

      const enqueuePair = (event) => {
        if (this.state !== 'playing') return;
        for (const pair of event.pairs) {
          const a = pair.bodyA;
          const b = pair.bodyB;
          if (!a?.plugin || !b?.plugin) continue;
          if (typeof a.plugin.tier !== 'number' || typeof b.plugin.tier !== 'number') continue;
          if (a.plugin.merged || b.plugin.merged) continue;
          if (a.plugin.tier === b.plugin.tier) {
            this.pendingMergePairs.push({ a, b });
          }
        }
      };

      Matter.Events.on(this.engine, 'collisionStart', enqueuePair);
      Matter.Events.on(this.engine, 'collisionActive', enqueuePair);
    } catch (err) {
      console.error('Matter.js の読み込みに失敗しました:', err);
      this.matterError = '物理エンジンの読み込みに失敗しました。インターネット接続を確認してください。';
    }
  }

  _rebuildWalls(viewport) {
    if (!this.Matter || !this.world) return;
    const Matter = this.Matter;
    const layout = this._getLayout(viewport);

    if (this.walls) {
      Matter.Composite.remove(this.world, [this.walls.left, this.walls.right, this.walls.floor]);
      this.walls = null;
    }

    const wallOpts = {
      isStatic: true,
      friction: 0.4,
      restitution: 0.12,
      label: 'wall'
    };

    const wallHeight = layout.boxH + 220;
    const wallCy = layout.boxBottom - layout.boxH * 0.5 - 80;

    const leftWall = Matter.Bodies.rectangle(
      layout.boxLeft - WALL_THICKNESS * 0.5,
      wallCy,
      WALL_THICKNESS,
      wallHeight,
      wallOpts
    );
    const rightWall = Matter.Bodies.rectangle(
      layout.boxRight + WALL_THICKNESS * 0.5,
      wallCy,
      WALL_THICKNESS,
      wallHeight,
      wallOpts
    );
    const floorWall = Matter.Bodies.rectangle(
      layout.boxCx,
      layout.boxBottom + WALL_THICKNESS * 0.5,
      layout.boxW + WALL_THICKNESS * 2,
      WALL_THICKNESS,
      wallOpts
    );

    this.walls = { left: leftWall, right: rightWall, floor: floorWall };
    Matter.Composite.add(this.world, [leftWall, rightWall, floorWall]);

    // 既存フルーツが壁外に出ないよう内側に収める
    for (const body of this.fruits) {
      const r = FRUITS[body.plugin.tier].r;
      const clampedX = clamp(body.position.x, layout.boxLeft + r + 2, layout.boxRight - r - 2);
      const clampedY = Math.min(body.position.y, layout.boxBottom - r - 2);
      if (clampedX !== body.position.x || clampedY !== body.position.y) {
        Matter.Body.setPosition(body, { x: clampedX, y: clampedY });
      }
    }
  }

  onResize(viewport) {
    this.lastViewport = viewport;
    this._rebuildWalls(viewport);
    if (this.currentFruit) {
      const layout = this._getLayout(viewport);
      this.currentFruit.x = clamp(
        this.currentFruit.x,
        layout.boxLeft + this.currentFruit.r + 4,
        layout.boxRight - this.currentFruit.r - 4
      );
      this.currentFruit.y = layout.railY;
    }
  }

  /**
   * 手で箱が隠れないように配置（右手時はやや左、左手時はやや右）
   */
  _getLayout(viewport) {
    const W = viewport.width;
    const H = viewport.height;
    const topHudHeight = viewport.topHudHeight || 84;
    const handMode = this.settings.handMode || 'right';
    const isWide = (this.settings.boxSize || 'wide') !== 'normal';

    const boxW = isWide
      ? Math.min(365, Math.max(300, W * 0.33))
      : Math.min(320, Math.max(268, W * 0.285));
    const boxH = Math.min(410, Math.max(300, H - topHudHeight - 170));
    const boxBottom = H - 36;
    const boxTop = boxBottom - boxH;
    const railY = Math.max(topHudHeight + 52, boxTop - 48);
    const overflowY = boxTop + 18;

    let boxCx = W * 0.5;
    if (handMode === 'right') boxCx = W * 0.38;
    else if (handMode === 'left') boxCx = W * 0.62;

    const panelW = Math.min(248, Math.max(182, W * 0.21));
    let boxLeft = boxCx - boxW * 0.5;
    let boxRight = boxCx + boxW * 0.5;

    // 狭い画面でもサイドパネルがはみ出さないよう調整
    const minMargin = 20;
    if (handMode === 'left') {
      const minLeft = panelW + 26 + minMargin;
      if (boxLeft < minLeft) {
        boxLeft = minLeft;
        boxRight = boxLeft + boxW;
      }
      if (boxRight > W - minMargin) {
        boxRight = W - minMargin;
        boxLeft = boxRight - boxW;
      }
    } else {
      const maxRight = W - panelW - 26 - minMargin;
      if (boxRight > maxRight) {
        boxRight = maxRight;
        boxLeft = boxRight - boxW;
      }
      if (boxLeft < minMargin) {
        boxLeft = minMargin;
        boxRight = boxLeft + boxW;
      }
    }
    boxCx = (boxLeft + boxRight) * 0.5;

    const panelX = handMode === 'left'
      ? Math.max(minMargin, boxLeft - panelW - 24)
      : Math.min(W - panelW - minMargin, boxRight + (handMode === 'both' ? 22 : 26));
    const panelY = Math.max(topHudHeight + 12, boxTop - 42);

    return {
      W,
      H,
      topHudHeight,
      boxCx,
      boxLeft,
      boxRight,
      boxTop,
      boxBottom,
      boxW,
      boxH,
      railY,
      overflowY,
      panelX,
      panelY,
      panelW,
      panelH: Math.min(boxH + 42, H - panelY - 30)
    };
  }

  _chooseRequiredFinger() {
    const setting = this.settings.pinchFinger || 'any';
    if (setting === 'index') return 'index';
    if (setting === 'random') {
      return PINCH_FINGER_LIST[Math.floor(Math.random() * PINCH_FINGER_LIST.length)];
    }
    return 'any';
  }

  _spawnReadyFruit(viewport) {
    const layout = this._getLayout(viewport);
    const tier = this.nextTier;
    this.nextTier = pickDropTier();
    const def = FRUITS[tier];
    const requiredFinger = this._chooseRequiredFinger();
    const fingerBonus = this.settings.pinchFinger === 'random' ? FINGER_BONUS_POINTS : 0;

    this.maxTierReached = Math.max(this.maxTierReached, tier);
    this.currentFruit = {
      tier,
      x: layout.boxCx,
      y: layout.railY,
      r: def.r,
      held: false,
      heldSide: null,
      requiredFinger,
      fingerBonus,
      spawnScale: 0.25,
      openTimer: 0,
      lostTimer: 0
    };
  }

  _createFruitBody(tier, x, y, opts = {}) {
    const Matter = this.Matter;
    const def = FRUITS[tier];
    const body = Matter.Bodies.circle(x, y, def.r, {
      restitution: 0.18,
      friction: 0.35,
      frictionAir: 0.008,
      density: 0.0014 + tier * 0.00015,
      label: `fruit-${tier}`
    });
    body.plugin = {
      fruitId: this.nextFruitId++,
      tier,
      age: opts.age ?? 0,
      scaleAnim: opts.scaleAnim ?? 1,
      merged: false
    };
    return body;
  }

  _dropCurrentFruit(viewport, viaFingerBonus = false) {
    if (!this.currentFruit || !this.Matter || !this.world) return;
    const layout = this._getLayout(viewport);
    const cf = this.currentFruit;
    const dropX = clamp(cf.x, layout.boxLeft + cf.r + 4, layout.boxRight - cf.r - 4);
    const body = this._createFruitBody(cf.tier, dropX, layout.railY, { age: 0, scaleAnim: 1 });
    this.Matter.Composite.add(this.world, body);
    this.fruits.push(body);
    this.dropCount += 1;

    if (viaFingerBonus && cf.fingerBonus > 0) {
      this.score += cf.fingerBonus;
      this.fingerBonusCount += 1;
      this.onScoreChange(this.score);
      this._addFloatingText(dropX, layout.railY - cf.r - 12, `+${cf.fingerBonus}`, '指指定ボーナス！', true, '#fde047');
    }

    this.audioManager.playSoftPlace(true);
    this.currentFruit = null;
    this.dropCooldown = DROP_COOLDOWN_SEC;
    this.lastMouseDown = false;
  }

  _processMergeQueue(viewport) {
    if (!this.Matter || !this.world || this.pendingMergePairs.length === 0) return;
    const Matter = this.Matter;
    const layout = this._getLayout(viewport);
    const mergedThisStep = new Set();
    const queue = this.pendingMergePairs.splice(0, this.pendingMergePairs.length);

    for (const pair of queue) {
      const a = pair.a;
      const b = pair.b;
      if (!a || !b || a === b) continue;
      if (mergedThisStep.has(a.id) || mergedThisStep.has(b.id)) continue;
      if (a.plugin.merged || b.plugin.merged) continue;
      if (a.plugin.tier !== b.plugin.tier) continue;

      const idxA = this.fruits.indexOf(a);
      const idxB = this.fruits.indexOf(b);
      if (idxA === -1 || idxB === -1) continue;

      mergedThisStep.add(a.id);
      mergedThisStep.add(b.id);
      a.plugin.merged = true;
      b.plugin.merged = true;

      const tier = a.plugin.tier;
      const rawMx = (a.position.x + b.position.x) * 0.5;
      const rawMy = (a.position.y + b.position.y) * 0.5;
      const avgVx = (a.velocity.x + b.velocity.x) * 0.28;
      const avgVy = (a.velocity.y + b.velocity.y) * 0.22 - 1.2;

      Matter.Composite.remove(this.world, [a, b]);
      this.fruits = this.fruits.filter((body) => body !== a && body !== b);

      this.mergeCount += 1;
      if (this.chainWindowTimer > 0) {
        this.chainCount += 1;
      } else {
        this.chainCount = 1;
      }
      this.chainWindowTimer = CHAIN_WINDOW_SEC;
      if (this.chainCount > this.maxChain) {
        this.maxChain = this.chainCount;
      }

      if (tier === WATERMELON_TIER) {
        // ダブルスイカ合体！両方消えて大きなスペースが空く＋特大ボーナス
        this.watermelonCount += 1;
        this.score += DOUBLE_WATERMELON_BONUS;
        this.onScoreChange(this.score);
        this.audioManager.playWatermelonBonus();

        const cx = clamp(rawMx, layout.boxLeft + 50, layout.boxRight - 50);
        const cy = clamp(rawMy, layout.boxTop + 50, layout.boxBottom - 50);
        this._spawnMergeBurst(cx, cy, '#22c55e', 42, true);
        this._addMergeRing(cx, cy, 130, '#fde047');
        this._addFloatingText(cx, cy - 20, `+${DOUBLE_WATERMELON_BONUS}!`, 'ダブルスイカ！', true, '#fde047');
        this.onScorePopup({
          text: '🍉 ダブルスイカ！',
          subText: `+${DOUBLE_WATERMELON_BONUS}点スペシャル！`,
          isGold: true,
          color: '#16a34a'
        });
        continue;
      }

      const nextTier = tier + 1;
      const nextDef = FRUITS[nextTier];
      const nextX = clamp(rawMx, layout.boxLeft + nextDef.r + 2, layout.boxRight - nextDef.r - 2);
      const nextY = clamp(rawMy, layout.boxTop + 12, layout.boxBottom - nextDef.r - 2);

      const nextBody = this._createFruitBody(nextTier, nextX, nextY, {
        age: 0.6,
        scaleAnim: 0.45
      });
      Matter.Body.setVelocity(nextBody, { x: avgVx, y: avgVy });
      Matter.Composite.add(this.world, nextBody);
      this.fruits.push(nextBody);

      this.maxTierReached = Math.max(this.maxTierReached, nextTier);
      const chainBonus = this.chainCount > 1 ? (this.chainCount - 1) * 10 : 0;
      const pts = nextDef.points + chainBonus;
      this.score += pts;
      this.onScoreChange(this.score);

      if (nextTier === WATERMELON_TIER) {
        this.watermelonCount += 1;
        this.audioManager.playWatermelonBonus();
        this._spawnMergeBurst(nextX, nextY, nextDef.color, 34, true);
        this._addMergeRing(nextX, nextY, nextDef.r + 56, '#fde047');

        if (this.settings.suikaMode === 'suika_race' && this.state === 'playing') {
          this.clearTimeSec = this.elapsed;
          this.state = 'cleared';
          this.gameOverTimer = 0;
          this.currentFruit = null;
          this._addFloatingText(nextX, nextY - 30, '🍉 スイカ完成！', `${this.clearTimeSec.toFixed(1)}秒クリア！`, true, '#fde047');
          this.onScorePopup({
            text: '🍉 スイカ完成！',
            subText: `クリアタイム ${this.clearTimeSec.toFixed(1)}秒！`,
            isGold: true,
            color: '#16a34a'
          });
        } else {
          this._addFloatingText(nextX, nextY - 30, `🍉 +${pts}!`, 'スイカ完成ボーナス！', true, '#fde047');
          this.onScorePopup({
            text: '🍉 スイカ完成！',
            subText: `+${nextDef.points}点ボーナス！`,
            isGold: true,
            color: '#16a34a'
          });
        }
      } else {
        this.audioManager.playFruitMerge(nextTier, this.chainCount);
        this._spawnMergeBurst(nextX, nextY, nextDef.color, 12 + nextTier * 2, false);
        this._addMergeRing(nextX, nextY, nextDef.r + 26, nextDef.color);
        const sub = this.chainCount >= 2 ? `${this.chainCount}れんさ！` : nextDef.name;
        this._addFloatingText(nextX, nextY - nextDef.r * 0.6, `+${pts}`, sub, this.chainCount >= 2 || nextTier >= 6, nextDef.color);

        if (nextTier >= 4 || this.chainCount >= 2) {
          this.onScorePopup({
            text: this.chainCount >= 2 ? `${this.chainCount}れんさ！` : `${nextDef.emoji} ${nextDef.name}！`,
            subText: `+${pts}点`,
            isGold: nextTier >= 6 || this.chainCount >= 3,
            color: nextDef.color
          });
        }
      }
    }
  }

  _spawnMergeBurst(x, y, color, count, isRainbow) {
    const palette = isRainbow
      ? ['#fde047', '#fb7185', '#34d399', '#38bdf8', '#c084fc', '#fb923c']
      : [color, '#fef08a', '#ffffff'];
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = (isRainbow ? 150 : 90) + Math.random() * (isRainbow ? 210 : 120);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (isRainbow ? 70 : 30),
        size: (isRainbow ? 7 : 4.5) + Math.random() * 5,
        color: palette[i % palette.length],
        emoji: isRainbow && i % 4 === 0 ? ['✨', '🍉', '⭐'][i % 3] : null,
        age: 0,
        life: (isRainbow ? 0.85 : 0.48) + Math.random() * 0.25
      });
    }
  }

  _addMergeRing(x, y, maxR, color) {
    this.mergeRings.push({ x, y, r: 12, maxR, color, age: 0, life: 0.38 });
  }

  _addFloatingText(x, y, text, subText = '', isGold = false, color = '#ffffff') {
    this.floatingTexts.push({
      x,
      y,
      vy: -64,
      text,
      subText,
      isGold,
      color,
      age: 0,
      life: isGold ? 1.15 : 0.8
    });
  }

  _showHint(text, duration = 1.6) {
    this.hintBanner = { text, timer: duration };
  }

  _estimateLandingY(dropX, r, layout) {
    let landingY = layout.boxBottom - r;
    for (const body of this.fruits) {
      const br = FRUITS[body.plugin.tier].r;
      const dx = Math.abs(body.position.x - dropX);
      const sumR = br + r;
      if (dx < sumR) {
        const dy = Math.sqrt(sumR * sumR - dx * dx);
        const candidateY = body.position.y - dy;
        if (candidateY < landingY) {
          landingY = candidateY;
        }
      }
    }
    return Math.max(layout.railY, landingY);
  }

  _updateInput(dt, inputState, viewport) {
    const layout = this._getLayout(viewport);
    const handMode = this.settings.handMode || 'right';

    this.highlightBySide = {};
    this.pinchGuideBySide = {};
    this.handStatus = { rightDetected: false, leftDetected: false };
    this.analyzedHands = [];

    // 待機フルーツの補充
    if (!this.currentFruit && this.dropCooldown <= 0 && this.state === 'playing' && this.Matter) {
      this._spawnReadyFruit(viewport);
    }

    if (this.currentFruit) {
      this.currentFruit.spawnScale = Math.min(1, this.currentFruit.spawnScale + dt * 5.2);
    }

    // PC マウスデバッグ操作
    if (inputState?.isDebugMouse) {
      if (!this.currentFruit || this.state !== 'playing') return;
      const cf = this.currentFruit;
      const px = inputState.pointer?.x ?? layout.boxCx;
      const clampedX = clamp(px, layout.boxLeft + cf.r + 4, layout.boxRight - cf.r - 4);
      const follow = 1 - Math.exp(-20 * dt);
      cf.x += (clampedX - cf.x) * follow;
      cf.y = layout.railY;

      const isDown = Boolean(inputState.pointer?.isDown);
      if (isDown && !this.lastMouseDown) {
        cf.held = true;
        this.audioManager.playGrab(true);
      } else if (!isDown && this.lastMouseDown && cf.held) {
        this._dropCurrentFruit(viewport, this.settings.pinchFinger === 'random');
      }
      this.lastMouseDown = isDown;
      return;
    }

    // カメラ手指操作
    const rawHands = inputState?.handLandmarks || [];
    for (const h of rawHands) {
      const analyzed = analyzeHand(h);
      if (!analyzed) continue;
      this.analyzedHands.push(analyzed);
      if (analyzed.side === 'right') this.handStatus.rightDetected = true;
      if (analyzed.side === 'left') this.handStatus.leftDetected = true;
      if (this.currentFruit && (handMode === 'both' || handMode === analyzed.side)) {
        this.pinchGuideBySide[analyzed.side] = this.currentFruit.requiredFinger;
      }
    }

    if (!this.currentFruit || this.state !== 'playing') return;
    const cf = this.currentFruit;
    const allowedHands = this.analyzedHands.filter(
      (h) => handMode === 'both' || handMode === h.side
    );

    if (!cf.held) {
      // まだつかんでいない：対象手のピンチで把持開始
      for (const h of allowedHands) {
        const res = h.checkPinch(cf.requiredFinger, false);
        if (!res.matched) continue;
        const distToFruit = Math.hypot(res.point.x - cf.x, res.point.y - cf.y);
        const insideAimZone =
          res.point.x >= layout.boxLeft - 60 &&
          res.point.x <= layout.boxRight + 60 &&
          res.point.y <= layout.boxTop + layout.boxH * 0.45;
        if (distToFruit <= 140 || insideAimZone) {
          cf.held = true;
          cf.heldSide = h.side;
          cf.openTimer = 0;
          cf.lostTimer = 0;
          this.audioManager.playGrab(true);
          this.highlightBySide[h.side] = { mode: 'pinch', color: '#34d399', point: res.point };
          break;
        }
      }
      return;
    }

    // 把持中：同じ手（なければ許可された手）のピンチ点を追従
    const holder = allowedHands.find((h) => h.side === cf.heldSide) || null;
    if (!holder) {
      cf.lostTimer += dt;
      if (cf.lostTimer >= LOST_PINCH_RELEASE_SEC) {
        this._dropCurrentFruit(viewport, true);
      }
      return;
    }

    const holdRes = holder.checkPinch(cf.requiredFinger, true);
    const targetX = clamp(holdRes.point.x, layout.boxLeft + cf.r + 4, layout.boxRight - cf.r - 4);
    const smooth = 1 - Math.exp(-16 * dt);
    cf.x += (targetX - cf.x) * smooth;
    cf.y = layout.railY;

    if (holder.isOpen) {
      this.highlightBySide[holder.side] = { mode: 'open', color: '#38bdf8', point: holdRes.point };
      cf.openTimer += dt;
      cf.lostTimer = 0;
      if (cf.openTimer >= OPEN_RELEASE_SEC) {
        this._dropCurrentFruit(viewport, true);
      }
    } else if (holdRes.matched) {
      this.highlightBySide[holder.side] = { mode: 'pinch', color: '#fde047', point: holdRes.point };
      cf.openTimer = 0;
      cf.lostTimer = 0;
    } else {
      this.highlightBySide[holder.side] = { mode: 'pinch', color: '#fb923c', point: holdRes.point };
      cf.openTimer = 0;
      cf.lostTimer += dt;
      if (cf.lostTimer >= LOST_PINCH_RELEASE_SEC) {
        this._dropCurrentFruit(viewport, true);
      }
    }
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'マウスを左右に動かしてクリック／離すでフルーツを落とし、同じ果物で合体させよう！';
    }
    const hm = this.settings.handMode || 'right';
    if (hm === 'both') return '両手の指先でつまんで左右へ狙い、離して落とそう！';
    if (hm === 'left') return '左手の指先でつまんで、箱（やや右側）へ落とそう！';
    return '右手の指先でつまんで、箱（やや左側）へ落とそう！';
  }

  update(dt, inputState, viewport) {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.elapsed += safeDt;
    this.lastViewport = viewport;

    if (this.dropCooldown > 0) {
      this.dropCooldown = Math.max(0, this.dropCooldown - safeDt);
    }
    if (this.chainWindowTimer > 0) {
      this.chainWindowTimer = Math.max(0, this.chainWindowTimer - safeDt);
      if (this.chainWindowTimer === 0) {
        this.chainCount = 0;
      }
    }
    if (this.hintBanner.timer > 0) {
      this.hintBanner.timer = Math.max(0, this.hintBanner.timer - safeDt);
    }

    this._updateEffects(safeDt);

    if (this.state === 'cleared') {
      this.gameOverTimer += safeDt;
      if (this.gameOverTimer >= 1.25 && !this.gameOverNotified) {
        this.gameOverNotified = true;
        this.onGameOver({ playFanfare: false });
      }
      return;
    }

    if (this.state === 'gameover') {
      this.gameOverTimer += safeDt;
      if (this.gameOverTimer >= GAMEOVER_PAUSE_SEC && !this.gameOverNotified) {
        this.gameOverNotified = true;
        this.onGameOver({ aborted: false });
      }
      return;
    }

    this._updateInput(safeDt, inputState, viewport);

    // 固定ステップ物理更新＋合体キュー処理
    if (this.Matter && this.engine) {
      this.physicsAccum += safeDt;
      let steps = 0;
      while (this.physicsAccum >= FIXED_DT && steps < 4) {
        this.Matter.Engine.update(this.engine, FIXED_DT * 1000);
        this.physicsAccum -= FIXED_DT;
        steps += 1;
      }

      for (const body of this.fruits) {
        body.plugin.age += safeDt;
        if (body.plugin.scaleAnim < 1) {
          body.plugin.scaleAnim = Math.min(1, body.plugin.scaleAnim + safeDt * 5.6);
        }
      }

      this._processMergeQueue(viewport);

      // 溢れライン判定（落下直後の果物は除外）
      const layout = this._getLayout(viewport);
      let isOverflowing = false;
      for (const body of this.fruits) {
        if (body.plugin.age < OVERFLOW_GRACE_AGE_SEC) continue;
        const r = FRUITS[body.plugin.tier].r;
        if (body.position.y - r < layout.overflowY) {
          isOverflowing = true;
          break;
        }
      }

      if (isOverflowing) {
        this.overflowTimer += safeDt;
        if (this.overflowTimer >= OVERFLOW_LIMIT_SEC) {
          this.state = 'gameover';
          this.gameOverTimer = 0;
          this.audioManager.playTowerCollapse();
          this._showHint('箱がいっぱいになったよ！', 1.2);
          this.onScorePopup({
            text: 'ゲーム終了！',
            subText: 'いっぱい合体できたね！',
            isGold: false,
            color: '#ef4444'
          });
        }
      } else {
        this.overflowTimer = Math.max(0, this.overflowTimer - safeDt * 1.8);
      }
    }
  }

  _updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 260 * dt;
    }

    for (let i = this.mergeRings.length - 1; i >= 0; i -= 1) {
      const ring = this.mergeRings[i];
      ring.age += dt;
      if (ring.age >= ring.life) {
        this.mergeRings.splice(i, 1);
        continue;
      }
      const p = 1 - Math.pow(1 - ring.age / ring.life, 3);
      ring.r = 12 + (ring.maxR - 12) * p;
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
    const layout = this._getLayout(viewport);
    this._renderContainer(ctx, layout);
    const hands = [];
    for (const h of inputState?.handLandmarks || []) {
      const analyzed = analyzeHand(h);
      if (analyzed) hands.push(analyzed);
    }
    renderHandOverlay(ctx, hands, {
      handMode: this.settings.handMode || 'right'
    });
  }

  render(ctx, inputState, viewport) {
    const layout = this._getLayout(viewport);

    // 1. フルーツ箱コンテナ
    this._renderContainer(ctx, layout);

    // 2. 落下ガイドライン＆待機フルーツ
    if (this.currentFruit && this.state === 'playing') {
      this._renderAimAndReadyFruit(ctx, layout);
    }

    // 3. 箱内の物理フルーツ描画
    for (const body of this.fruits) {
      this._renderFruitCircle(
        ctx,
        body.position.x,
        body.position.y,
        body.plugin.tier,
        body.angle,
        body.plugin.scaleAnim
      );
    }

    // 4. 溢れ警告バッジ
    if (this.overflowTimer > 0.35 && this.state === 'playing') {
      const remain = Math.max(0, OVERFLOW_LIMIT_SEC - this.overflowTimer);
      this._renderOverflowWarning(ctx, layout, remain);
    }

    // 5. サイド情報パネル（NEXT / しんか表 / スイカ回数 / 指指定）
    this._renderSidePanel(ctx, layout);

    // 6. エフェクト（リング・粒子・フローティング文字）
    this._renderEffects(ctx);

    // 7. 手のオーバーレイ
    if (!inputState?.isDebugMouse) {
      renderHandOverlay(ctx, this.analyzedHands, {
        handMode: this.settings.handMode || 'right',
        highlightBySide: this.highlightBySide,
        pinchGuideBySide: this.pinchGuideBySide
      });
    }

    // 8. 読み込みエラー／下部ヒント
    if (this.matterError) {
      this._renderBanner(ctx, viewport, this.matterError, '#b91c1c');
    } else if (this.hintBanner.timer > 0) {
      this._renderBanner(ctx, viewport, this.hintBanner.text, 'rgba(15, 23, 42, 0.86)');
    } else {
      this._renderBottomHint(ctx, inputState, viewport);
    }
  }

  _renderContainer(ctx, layout) {
    const isWarn = this.overflowTimer > 0.35;
    const warnPulse = isWarn ? 0.55 + Math.sin(this.elapsed * 14) * 0.45 : 0;

    ctx.save();

    // ガラス容器の背景
    ctx.fillStyle = 'rgba(15, 23, 42, 0.54)';
    ctx.beginPath();
    drawRoundRect(ctx, layout.boxLeft, layout.boxTop, layout.boxW, layout.boxH, 18);
    ctx.fill();

    // うっすら縦ライン（狙いやすさ補助）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 3; i += 1) {
      const lx = layout.boxLeft + (layout.boxW * i) / 4;
      ctx.beginPath();
      ctx.moveTo(lx, layout.boxTop + 12);
      ctx.lineTo(lx, layout.boxBottom - 8);
      ctx.stroke();
    }

    // 溢れ警告ライン（点線）
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = isWarn
      ? `rgba(239, 68, 68, ${0.65 + warnPulse * 0.35})`
      : 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = isWarn ? 4 : 2.5;
    ctx.beginPath();
    ctx.moveTo(layout.boxLeft + 8, layout.overflowY);
    ctx.lineTo(layout.boxRight - 8, layout.overflowY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 温かい木枠（上側オープン）
    ctx.strokeStyle = isWarn ? '#f87171' : '#d97706';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(layout.boxLeft, layout.boxTop);
    ctx.lineTo(layout.boxLeft, layout.boxBottom);
    ctx.lineTo(layout.boxRight, layout.boxBottom);
    ctx.lineTo(layout.boxRight, layout.boxTop);
    ctx.stroke();

    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(layout.boxLeft - 2, layout.boxTop);
    ctx.lineTo(layout.boxLeft - 2, layout.boxBottom + 2);
    ctx.lineTo(layout.boxRight + 2, layout.boxBottom + 2);
    ctx.lineTo(layout.boxRight + 2, layout.boxTop);
    ctx.stroke();

    ctx.restore();
  }

  _renderAimAndReadyFruit(ctx, layout) {
    const cf = this.currentFruit;
    const def = FRUITS[cf.tier];
    const landY = this._estimateLandingY(cf.x, cf.r, layout);

    ctx.save();
    // 縦の落下予測点線
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = cf.held ? 'rgba(253, 224, 71, 0.85)' : 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = cf.held ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cf.x, cf.y + cf.r);
    ctx.lineTo(cf.x, landY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 着地予想の薄いゴースト円
    ctx.globalAlpha = cf.held ? 0.34 : 0.16;
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(cf.x, landY, cf.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 待機フルーツ本体
    this._renderFruitCircle(ctx, cf.x, cf.y, cf.tier, 0, cf.spawnScale);

    // 把持中の光るリング
    ctx.strokeStyle = cf.held ? '#fde047' : 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = cf.held ? 4.5 : 2.5;
    ctx.beginPath();
    ctx.arc(cf.x, cf.y, cf.r + (cf.held ? 8 : 5), 0, Math.PI * 2);
    ctx.stroke();

    if (!cf.held) {
      ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      const badgeLabel = cf.requiredFinger !== 'any' && PINCH_FINGERS[cf.requiredFinger]
        ? `${PINCH_FINGERS[cf.requiredFinger].label}でつまむ`
        : 'つまんで移動';
      const bw = ctx.measureText(badgeLabel).width + 18;
      ctx.beginPath();
      drawRoundRect(ctx, cf.x - bw * 0.5, cf.y - cf.r - 28, bw, 22, 11);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.fillText(badgeLabel, cf.x, cf.y - cf.r - 17);
    }

    ctx.restore();
  }

  _renderFruitCircle(ctx, x, y, tier, angle, scale = 1) {
    const def = FRUITS[tier] || FRUITS[0];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);

    // フルーツの円盤背景
    ctx.fillStyle = def.bg;
    ctx.strokeStyle = def.color;
    ctx.lineWidth = Math.max(2.5, def.r * 0.085);
    ctx.beginPath();
    ctx.arc(0, 0, def.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 左上のツヤ光沢
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-def.r * 0.34, -def.r * 0.36, def.r * 0.24, def.r * 0.14, -Math.PI * 0.22, 0, Math.PI * 2);
    ctx.fill();

    // 中央絵文字
    const fontSize = Math.round(def.r * 1.24);
    ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.emoji, 0, Math.max(1, def.r * 0.06));

    ctx.restore();
  }

  _renderOverflowWarning(ctx, layout, remainSec) {
    const label = `⚠️ あふれるまで ${remainSec.toFixed(1)}秒`;
    ctx.save();
    ctx.font = '900 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const w = ctx.measureText(label).width + 28;
    const x = layout.boxCx - w * 0.5;
    const y = layout.boxTop + 26;
    ctx.fillStyle = 'rgba(185, 28, 28, 0.92)';
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    drawRoundRect(ctx, x, y, w, 34, 17);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, layout.boxCx, y + 17);
    ctx.restore();
  }

  _renderSidePanel(ctx, layout) {
    const x = layout.panelX;
    let y = layout.panelY;
    const w = layout.panelW;

    // 1. NEXT カード
    const nextDef = FRUITS[this.nextTier];
    const nextH = 104;
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, x, y, w, nextH, 18);
    ctx.fill();
    ctx.stroke();

    ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('つぎの果物', x + 14, y + 20);

    const modeKey = this.settings.suikaMode || 'endless';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde68a';
    ctx.font = '800 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(MODE_BADGES[modeKey] || MODE_BADGES.endless, x + w - 12, y + 20);
    ctx.textAlign = 'left';

    const previewR = Math.min(28, nextDef.r * 0.85 + 6);
    this._renderFruitCircle(ctx, x + 48, y + 60, this.nextTier, 0, previewR / nextDef.r);

    ctx.font = '900 19px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(nextDef.name, x + 88, y + 60);
    ctx.restore();

    y += nextH + 12;

    // 2. しんか表（9段階）
    const evoH = Math.min(266, layout.boxBottom - y - (this.watermelonCount > 0 || this.settings.pinchFinger === 'random' ? 68 : 0));
    if (evoH >= 150) {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      drawRoundRect(ctx, x, y, w, evoH, 18);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('しんか表（スイカで+500）', x + 14, y + 20);

      const cols = 3;
      const cellW = (w - 24) / cols;
      const cellH = (evoH - 40) / 3;
      for (let i = 0; i < FRUITS.length; i += 1) {
        const f = FRUITS[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = x + 12 + col * cellW + cellW * 0.5;
        const cy = y + 34 + row * cellH + cellH * 0.5;
        const unlocked = i <= this.maxTierReached;
        const isMelon = i === WATERMELON_TIER;

        ctx.save();
        ctx.fillStyle = isMelon
          ? 'rgba(22, 163, 74, 0.36)'
          : unlocked
            ? 'rgba(255, 255, 255, 0.14)'
            : 'rgba(255, 255, 255, 0.05)';
        ctx.strokeStyle = isMelon ? '#fde047' : unlocked ? f.color : 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = isMelon ? 2.5 : 1.5;
        ctx.beginPath();
        drawRoundRect(ctx, cx - cellW * 0.44, cy - cellH * 0.43, cellW * 0.88, cellH * 0.86, 10);
        ctx.fill();
        ctx.stroke();

        ctx.globalAlpha = unlocked || isMelon ? 1 : 0.45;
        ctx.font = `${Math.min(26, Math.round(cellH * 0.44))}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.emoji, cx, cy - 8);

        ctx.font = '800 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = isMelon ? '#fef08a' : '#e2e8f0';
        ctx.fillText(isMelon ? '+500!' : f.name, cx, cy + cellH * 0.25);
        ctx.restore();
      }
      ctx.restore();
      y += evoH + 12;
    }

    // 3. スイカ完成カウンター／ランダム指指定カード
    if (this.watermelonCount > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 83, 45, 0.9)';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      drawRoundRect(ctx, x, y, w, 46, 14);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 19px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#fef08a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`🍉 スイカ × ${this.watermelonCount}`, x + w * 0.5, y + 23);
      ctx.restore();
      y += 54;
    } else if (
      this.settings.pinchFinger === 'random' &&
      this.currentFruit &&
      PINCH_FINGERS[this.currentFruit.requiredFinger]
    ) {
      const fDef = PINCH_FINGERS[this.currentFruit.requiredFinger];
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = fDef.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      drawRoundRect(ctx, x, y, w, 46, 14);
      ctx.fill();
      ctx.stroke();
      ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`親指＋${fDef.label}（+${FINGER_BONUS_POINTS}点）`, x + w * 0.5, y + 23);
      ctx.restore();
    }
  }

  _renderEffects(ctx) {
    for (const ring of this.mergeRings) {
      const alpha = Math.max(0, 1 - ring.age / ring.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 8 * alpha + 2;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const pt of this.particles) {
      const alpha = Math.max(0, 1 - pt.age / pt.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.emoji) {
        ctx.font = '24px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pt.emoji, pt.x, pt.y);
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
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
      ctx.font = `900 ${ft.isGold ? 34 : 26}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);
      if (ft.subText) {
        ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeText(ft.subText, 0, -24);
        ctx.fillStyle = ft.isGold ? '#fef9c3' : '#e2e8f0';
        ctx.fillText(ft.subText, 0, -24);
      }
      ctx.restore();
    }
  }

  _renderBanner(ctx, viewport, text, bg) {
    ctx.save();
    ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const w = Math.min(viewport.width - 40, ctx.measureText(text).width + 38);
    const x = (viewport.width - w) * 0.5;
    const y = viewport.height - 44;
    ctx.fillStyle = bg;
    ctx.beginPath();
    drawRoundRect(ctx, x, y, w, 34, 17);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, viewport.width * 0.5, y + 17);
    ctx.restore();
  }

  _renderBottomHint(ctx, inputState, viewport) {
    let text = '';
    if (inputState?.isDebugMouse) {
      text = 'PCテスト：マウスで左右移動 → クリック／離すでドロップ';
    } else if (!this.handStatus.rightDetected && !this.handStatus.leftDetected) {
      text = '手をカメラに映し、指先で果物をつまんで離しましょう';
    } else {
      return;
    }
    this._renderBanner(ctx, viewport, text, 'rgba(15, 23, 42, 0.78)');
  }

  getResult(aborted = false) {
    const modeKey = this.settings.suikaMode || 'endless';
    const modeLabel = MODE_LABELS[modeKey] || MODE_LABELS.endless;
    const bestFruit = FRUITS[this.maxTierReached] || FRUITS[0];

    if (modeKey === 'suika_race' && this.clearTimeSec !== null) {
      const raceBreakdown = [
        { label: 'モード', value: modeLabel, color: '#16a34a' },
        { label: '獲得スコア', value: `${this.score}点`, color: '#f59e0b' },
        { label: '落とした果物', value: `${this.dropCount}個`, color: '#0ea5e9' },
        { label: '最大れんさ', value: `${this.maxChain}れんさ`, color: '#ec4899' }
      ];
      if (this.settings.pinchFinger === 'random') {
        raceBreakdown.push({ label: '指指定ボーナス', value: `${this.fingerBonusCount}回`, color: '#8b5cf6' });
      }
      return {
        title: '🍉 スイカ完成おめでとう！',
        scoreLabel: 'クリアタイム',
        scoreDisplay: this.clearTimeSec.toFixed(1),
        scoreUnit: '秒',
        score: this.score,
        count: this.mergeCount,
        countLabel: '合体させた回数',
        countUnit: '回',
        breakdown: raceBreakdown,
        aborted
      };
    }

    const suikaText =
      modeKey === 'suika_race' && this.clearTimeSec === null
        ? '未達成'
        : `${this.watermelonCount}個`;
    const breakdown = [
      { label: 'モード', value: modeLabel, color: '#0f766e' },
      { label: '最大フルーツ', value: `${bestFruit.emoji} ${bestFruit.name}`, color: bestFruit.color },
      { label: 'スイカ完成', value: suikaText, color: '#16a34a' },
      { label: '経過時間', value: `${this.elapsed.toFixed(1)}秒`, color: '#6366f1' },
      { label: '落とした果物', value: `${this.dropCount}個`, color: '#0ea5e9' },
      { label: '最大れんさ', value: `${this.maxChain}れんさ`, color: '#ec4899' }
    ];
    if (this.settings.pinchFinger === 'random') {
      breakdown.push({ label: '指指定ボーナス', value: `${this.fingerBonusCount}回`, color: '#8b5cf6' });
    }
    return {
      score: this.score,
      count: this.mergeCount,
      countLabel: '合体させた回数',
      countUnit: '回',
      breakdown,
      aborted
    };
  }

  destroy() {
    this.destroyed = true;
    if (this.Matter && this.engine) {
      try {
        this.Matter.Events.off(this.engine);
        this.Matter.World.clear(this.engine.world, false);
        this.Matter.Engine.clear(this.engine);
      } catch {
        // 既に解放済みの場合は無視
      }
    }
    this.engine = null;
    this.world = null;
    this.walls = null;
    this.fruits = [];
    this.pendingMergePairs = [];
  }
}
