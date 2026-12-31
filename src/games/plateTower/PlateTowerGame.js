import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import {
  analyzeHand,
  drawRoundRect,
  PINCH_FINGER_LIST,
  PINCH_FINGERS,
  renderHandOverlay
} from '../../core/handGestureUtils.js?v=1.0.13';
import { HAND_LANDMARKS as LM } from '../../core/handDetector.js?v=1.0.13';

const MATTER_ESM_URL = 'https://cdn.jsdelivr.net/npm/matter-js@0.20.0/+esm';
let matterPromise = null;

function loadMatter() {
  if (!matterPromise) {
    matterPromise = import(MATTER_ESM_URL).then((mod) => mod.default || mod);
  }
  return matterPromise;
}

// すべて凸多角形のみで定義（poly-decomp 不要・見た目と物理判定を一致）
// 大きさ＋中身に応じた密度（density）で「重さ（質量）」を表現
const LARGE_ITEMS = [
  { id: 'bread', name: 'パン', emoji: '🍞', size: 'large', shape: 'rect', width: 98, height: 48, radius: 0, points: 10, softBonus: 5, color: '#d97706', bg: '#fef3c7', density: 0.0012, weightLabel: '中' },
  { id: 'onigiri', name: 'おにぎり', emoji: '🍙', size: 'large', shape: 'triangle', width: 92, height: 64, radius: 0, points: 10, softBonus: 5, color: '#334155', bg: '#f1f5f9', density: 0.0032, weightLabel: '重' },
  { id: 'pudding', name: 'プリン', emoji: '🍮', size: 'large', shape: 'trapezoid', width: 88, height: 52, slope: 0.24, radius: 0, points: 10, softBonus: 5, color: '#ca8a04', bg: '#fef9c3', density: 0.0018, weightLabel: '重' },
  { id: 'apple', name: 'リンゴ', emoji: '🍎', size: 'large', shape: 'poly', sides: 8, width: 72, height: 72, radius: 34, points: 10, softBonus: 5, color: '#ef4444', bg: '#fee2e2', density: 0.0029, weightLabel: '重' },
  { id: 'orange', name: 'ミカン', emoji: '🍊', size: 'large', shape: 'poly', sides: 8, width: 68, height: 68, radius: 32, points: 10, softBonus: 5, color: '#f97316', bg: '#ffedd5', density: 0.0026, weightLabel: '重' },
  { id: 'banana', name: 'バナナ', emoji: '🍌', size: 'large', shape: 'rect', width: 108, height: 34, radius: 0, points: 10, softBonus: 5, color: '#eab308', bg: '#fef9c3', density: 0.0015, weightLabel: '中' }
];

const SMALL_ITEMS = [
  { id: 'strawberry', name: 'いちご', emoji: '🍓', size: 'small', shape: 'triangle', width: 54, height: 48, radius: 0, points: 30, softBonus: 10, color: '#e11d48', bg: '#ffe4e6', density: 0.0013, weightLabel: '軽' },
  { id: 'tomato', name: 'ミニトマト', emoji: '🍅', size: 'small', shape: 'poly', sides: 10, width: 46, height: 46, radius: 22, points: 30, softBonus: 10, color: '#dc2626', bg: '#fee2e2', density: 0.0011, weightLabel: '軽' },
  { id: 'edamame', name: '枝豆', emoji: '🫛', size: 'small', shape: 'rect', width: 76, height: 26, radius: 0, points: 30, softBonus: 10, color: '#16a34a', bg: '#dcfce7', density: 0.00075, weightLabel: '軽' },
  { id: 'beans', name: 'お豆', emoji: '🫘', size: 'small', shape: 'poly', sides: 8, width: 44, height: 44, radius: 20, points: 30, softBonus: 10, color: '#92400e', bg: '#fef3c7', density: 0.00095, weightLabel: '軽' },
  { id: 'cheese', name: 'チーズ', emoji: '🧀', size: 'small', shape: 'trapezoid', width: 62, height: 42, slope: 0.42, radius: 0, points: 30, softBonus: 10, color: '#eab308', bg: '#fef9c3', density: 0.0011, weightLabel: '軽' }
];

const STABILITY_PRESETS = {
  easy: {
    friction: 0.99,
    frictionStatic: 6.5,
    restitution: 0.03,
    frictionAir: 0.035,
    slop: 0.018,
    angularDamp: 0.92,
    slopeGripMu: 0.72, // 約36°の傾斜まで静止摩擦で踏ん張る
    heavyLoadRatio: 2.2, // 上の食材が2.2倍超で重いと滑りやすくなる
    gripDamp: 0.65,
    softHeight: 68,
    highBounceHeight: 165,
    grabRadiusBonus: 48,
    plateWidthFactor: 0.27
  },
  normal: {
    friction: 0.92,
    frictionStatic: 4.0,
    restitution: 0.12,
    frictionAir: 0.018,
    slop: 0.025,
    angularDamp: 0.97,
    slopeGripMu: 0.52, // 約27°の傾斜まで静止摩擦で踏ん張る
    heavyLoadRatio: 1.7,
    gripDamp: 0.48,
    softHeight: 46,
    highBounceHeight: 125,
    grabRadiusBonus: 36,
    plateWidthFactor: 0.24
  }
};

const DROP_GRACE_SEC = 0.25;
const FALL_OUT_LOCAL_Y = 140;
const FIXED_DT = 1 / 60;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getLocalPreviewVertices(tpl, angle = 0) {
  let pts = [];
  if (tpl.shape === 'rect') {
    const hw = tpl.width * 0.5;
    const hh = tpl.height * 0.5;
    pts = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh }
    ];
  } else if (tpl.shape === 'triangle') {
    const hw = tpl.width * 0.5;
    const hh = tpl.height * 0.5;
    pts = [
      { x: 0, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh }
    ];
  } else if (tpl.shape === 'trapezoid') {
    const hw = tpl.width * 0.5;
    const hh = tpl.height * 0.5;
    const inset = hw * (tpl.slope ?? 0.25);
    pts = [
      { x: -hw + inset, y: -hh },
      { x: hw - inset, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh }
    ];
  } else {
    const sides = tpl.sides || 8;
    const r = tpl.radius || 28;
    for (let i = 0; i < sides; i += 1) {
      const a = (Math.PI * 2 * i) / sides - Math.PI * 0.5;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
  }

  if (angle === 0) return pts;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return pts.map((p) => ({
    x: p.x * cos - p.y * sin,
    y: p.x * sin + p.y * cos
  }));
}

/**
 * Game 4: お皿つみあげタワー（どうぶつタワーバトル風・Matter.js 2D剛体物理）
 * - 横に並べる・橋渡し・手首の傾きで斜め置きに対応
 * - 右手プレイ時はお皿をやや左、左手プレイ時はやや右に配置して手で隠れにくくする
 * - 誰か1個でもお皿の外へ落下すると崩壊終了
 */
export class PlateTowerGame extends BaseGame {
  constructor(context) {
    super(context);
    this.Matter = null;
    this.engine = null;
    this.world = null;
    this.plateBody = null;
    this.matterError = null;
    this.destroyed = false;

    this.elapsed = 0;
    this.physicsAccum = 0;
    this.score = 0;

    this.stackedBodies = []; // Matter Body + meta 参照
    this.trayItem = null;
    this.heldItem = null;
    this.settlingBody = null;
    this.settlingMeta = null;
    this.settlingTimer = 0;
    this.stableTimer = 0;
    this.settlingContacted = false;

    this.state = 'playing'; // 'playing' | 'settling' | 'collapsing'
    this.collapseTimer = 0;
    this.collapseReason = '';

    this.cameraOffsetY = 0;
    this.maxHeightPx = 0;
    this.lastTraySide = 'left';
    this.nextItemId = 1;
    this.spawnDelay = 0;

    this.largeCount = 0;
    this.smallCount = 0;
    this.softCount = 0;
    this.bonusCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;
    this.debugRotation = 0;

    this.handStatus = { rightDetected: false, leftDetected: false };
    this.analyzedHands = [];
    this.highlightBySide = {};
    this.pinchGuideBySide = {};

    this._handleKeyDown = this._handleKeyDown.bind(this);
    this._handleWheel = this._handleWheel.bind(this);
  }

  getRequiredModel() {
    return 'hand';
  }

  init(viewport) {
    this.destroyed = false;
    this.matterError = null;
    this.elapsed = 0;
    this.physicsAccum = 0;
    this.score = 0;

    this.stackedBodies = [];
    this.trayItem = null;
    this.heldItem = null;
    this.settlingBody = null;
    this.settlingMeta = null;
    this.settlingTimer = 0;
    this.stableTimer = 0;
    this.settlingContacted = false;

    this.state = 'playing';
    this.collapseTimer = 0;
    this.collapseReason = '';

    this.cameraOffsetY = 0;
    this.maxHeightPx = 0;
    this.lastTraySide = 'left';
    this.nextItemId = 1;
    this.spawnDelay = 0;

    this.largeCount = 0;
    this.smallCount = 0;
    this.softCount = 0;
    this.bonusCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;
    this.debugRotation = 0;

    window.addEventListener('keydown', this._handleKeyDown);
    window.addEventListener('wheel', this._handleWheel, { passive: true });

    this._initPhysics(viewport);
    this._spawnNextItem(viewport);
  }

  async _initPhysics(viewport) {
    try {
      const Matter = await loadMatter();
      if (this.destroyed) return;
      this.Matter = Matter;
      this.engine = Matter.Engine.create({
        positionIterations: 12,
        velocityIterations: 10
      });
      this.engine.gravity.y = 1.55;
      this.world = this.engine.world;

      const layout = this._getLayout(viewport);
      this.plateBody = Matter.Bodies.rectangle(0, layout.plateH * 0.5, layout.plateW, layout.plateH, {
        isStatic: true,
        friction: 1.0,
        frictionStatic: 8.0,
        restitution: 0.02,
        slop: 0.015,
        label: 'plate'
      });
      Matter.Composite.add(this.world, this.plateBody);

      Matter.Events.on(this.engine, 'collisionActive', (event) => {
        this._applyContactSlopeFriction(event);
      });

      Matter.Events.on(this.engine, 'collisionStart', (event) => {
        if (!this.settlingBody) return;
        for (const pair of event.pairs) {
          if (pair.bodyA === this.settlingBody || pair.bodyB === this.settlingBody) {
            if (!this.settlingContacted) {
              this.settlingContacted = true;
              const isHigh = this.settlingMeta && this.settlingMeta.dropHeight > this._getPreset().softHeight;
              if (isHigh) {
                this.audioManager.playBounce();
                const screenX = this._getLayout(this._lastViewport || { width: 1024, height: 768 }).plateCx + this.settlingBody.position.x;
                const screenY = this._getLayout(this._lastViewport || { width: 1024, height: 768 }).plateSurfaceY + this.cameraOffsetY + this.settlingBody.position.y;
                if (this.settlingMeta.dropHeight > this._getPreset().highBounceHeight) {
                  this._addFloatingText(screenX, screenY - 38, 'ボヨン！', 'そっと置こう', false, '#fde047');
                }
              }
            }
          }
        }
      });
    } catch (err) {
      console.error('Matter.js の読み込みに失敗しました:', err);
      this.matterError = '物理エンジンの読み込みに失敗しました。インターネット接続を確認してください。';
    }
  }

  onResize(viewport) {
    this._lastViewport = viewport;
    if (this.trayItem && !this.heldItem) {
      const layout = this._getLayout(viewport);
      const tx = this.trayItem.side === 'left' ? layout.leftTrayX : layout.rightTrayX;
      this.trayItem.homeX = tx;
      this.trayItem.homeY = layout.trayY;
      this.trayItem.x = tx;
      this.trayItem.y = layout.trayY;
    }
  }

  _handleKeyDown(event) {
    if (event.key === 'q' || event.key === 'Q' || event.key === 'ArrowLeft') {
      this.debugRotation = clamp(this.debugRotation - Math.PI / 12, -Math.PI * 0.45, Math.PI * 0.45);
    } else if (event.key === 'e' || event.key === 'E' || event.key === 'ArrowRight') {
      this.debugRotation = clamp(this.debugRotation + Math.PI / 12, -Math.PI * 0.45, Math.PI * 0.45);
    }
  }

  _handleWheel(event) {
    if (!this.heldItem) return;
    const step = event.deltaY > 0 ? Math.PI / 18 : -Math.PI / 18;
    this.debugRotation = clamp(this.debugRotation + step, -Math.PI * 0.45, Math.PI * 0.45);
  }

  _getPreset() {
    return this.settings.stability === 'normal'
      ? STABILITY_PRESETS.normal
      : STABILITY_PRESETS.easy;
  }

  /**
   * 手で皿が隠れないよう、右手プレイ時はやや左、左手プレイ時はやや右にお皿を配置
   */
  _getLayout(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const preset = this._getPreset();
    const handMode = this.settings.handMode || 'right';

    const plateW = Math.min(310, Math.max(230, W * preset.plateWidthFactor));
    const plateH = 26;
    const plateSurfaceY = H - 68;

    let plateCx = W * 0.5;
    if (handMode === 'right') plateCx = W * 0.36;
    else if (handMode === 'left') plateCx = W * 0.64;

    const trayRadius = Math.min(76, Math.max(58, W * 0.066));
    const trayY = Math.max(topHudHeight + 130, H * 0.44);
    const leftTrayX = Math.max(trayRadius + 24, handMode === 'left' ? W * 0.18 : W * 0.14);
    const rightTrayX = Math.min(W - trayRadius - 24, handMode === 'right' ? W * 0.82 : W * 0.86);

    return {
      plateCx,
      plateW,
      plateH,
      plateSurfaceY,
      trayY,
      trayRadius,
      leftTrayX,
      rightTrayX
    };
  }

  _chooseTraySide() {
    const handMode = this.settings.handMode || 'right';
    if (handMode === 'left') return 'left';
    if (handMode === 'right') return 'right';
    this.lastTraySide = this.lastTraySide === 'right' ? 'left' : 'right';
    return this.lastTraySide;
  }

  _chooseItemTemplate() {
    const mode = this.settings.mode || 'mix';
    let isSmall = false;
    if (mode === 'pinch') isSmall = true;
    else if (mode === 'gu_pa') isSmall = false;
    else {
      isSmall = this.stackedBodies.length === 0 ? Math.random() < 0.25 : Math.random() < 0.46;
    }
    const pool = isSmall ? SMALL_ITEMS : LARGE_ITEMS;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _choosePinchFinger(isSmall) {
    if (!isSmall) return null;
    const setting = this.settings.pinchFinger || 'any';
    if (setting === 'index') return 'index';
    if (setting === 'random') {
      return PINCH_FINGER_LIST[Math.floor(Math.random() * PINCH_FINGER_LIST.length)];
    }
    return 'any';
  }

  _spawnNextItem(viewport) {
    const layout = this._getLayout(viewport);
    const tpl = this._chooseItemTemplate();
    const isSmall = tpl.size === 'small';
    const side = this._chooseTraySide();
    const requiredFinger = this._choosePinchFinger(isSmall);
    const bonusForFinger = isSmall && this.settings.pinchFinger === 'random' ? 10 : 0;

    const tx = side === 'left' ? layout.leftTrayX : layout.rightTrayX;
    this.debugRotation = 0;

    this.trayItem = {
      id: this.nextItemId++,
      ...tpl,
      side,
      requiredFinger,
      fingerBonus: bonusForFinger,
      homeX: tx,
      homeY: layout.trayY,
      x: tx,
      y: layout.trayY,
      angle: 0,
      spawnScale: 0,
      isHighlighted: false
    };
  }

  _createPhysicsBody(item, localX, localY, angle) {
    const Matter = this.Matter;
    const preset = this._getPreset();
    const common = {
      angle,
      friction: preset.friction,
      frictionStatic: preset.frictionStatic,
      restitution: preset.restitution,
      frictionAir: preset.frictionAir,
      slop: preset.slop,
      density: item.density || 0.0014,
      chamfer: { radius: item.size === 'small' ? 4 : 6 }
    };

    let body;
    if (item.shape === 'rect') {
      body = Matter.Bodies.rectangle(localX, localY, item.width, item.height, common);
    } else if (item.shape === 'triangle') {
      // 平らな底辺を持つ正三角形に近い凸台形（poly-decomp 不要・重心安定）
      body = Matter.Bodies.trapezoid(localX, localY, item.width, item.height, 0.96, common);
    } else if (item.shape === 'trapezoid') {
      body = Matter.Bodies.trapezoid(localX, localY, item.width, item.height, item.slope ?? 0.25, common);
    } else {
      body = Matter.Bodies.polygon(localX, localY, item.sides || 8, item.radius || 28, common);
    }

    body.plugin = { meta: item };
    return body;
  }

  /**
   * 接触法線ベクトル・傾斜角・上下質量比から静止摩擦の踏ん張り判定を行う
   * - 小さな傾斜・近い重さ同士は接線方向速度を減衰させてズレにくくする
   * - 明らかに重い食材が上（massRatio > heavyLoadRatio）の場合は実効摩擦を下げ、滑りやすくする
   */
  _applyContactSlopeFriction(event) {
    if (!this.Matter || this.state === 'collapsing') return;
    const preset = this._getPreset();
    for (const pair of event.pairs) {
      const a = pair.bodyA;
      const b = pair.bodyB;
      if (!a || !b || (a.isStatic && b.isStatic)) continue;

      let upper;
      let lower;
      if (a.isStatic) {
        upper = b;
        lower = a;
      } else if (b.isStatic) {
        upper = a;
        lower = b;
      } else if (a.position.y <= b.position.y) {
        upper = a;
        lower = b;
      } else {
        upper = b;
        lower = a;
      }
      if (upper.isStatic) continue;

      const normal = pair.collision?.normal;
      if (!normal) continue;
      const nx = normal.x;
      const ny = normal.y;
      const tanSlope = Math.abs(nx) / Math.max(0.08, Math.abs(ny));
      const tx = -ny;
      const ty = nx;

      const massRatio = lower.isStatic ? 1 : upper.mass / Math.max(0.5, lower.mass);
      const effectiveMu =
        massRatio > preset.heavyLoadRatio
          ? preset.slopeGripMu / (1 + (massRatio - preset.heavyLoadRatio) * 0.45)
          : preset.slopeGripMu;

      const relVx = upper.velocity.x - (lower.isStatic ? 0 : lower.velocity.x);
      const relVy = upper.velocity.y - (lower.isStatic ? 0 : lower.velocity.y);
      const vTan = relVx * tx + relVy * ty;

      if (tanSlope <= effectiveMu && Math.abs(vTan) < 2.2) {
        const damp = vTan * preset.gripDamp;
        this.Matter.Body.setVelocity(upper, {
          x: upper.velocity.x - tx * damp,
          y: upper.velocity.y - ty * damp
        });
        if (Math.abs(upper.angularVelocity) < 0.08) {
          this.Matter.Body.setAngularVelocity(upper, upper.angularVelocity * 0.86);
        }
      }
    }
  }

  _getHandTiltAngle(hand) {
    const lm = hand?.landmarks;
    if (!lm || !lm[LM.WRIST] || !lm[LM.MIDDLE_MCP]) return 0;
    const dx = lm[LM.MIDDLE_MCP].x - lm[LM.WRIST].x;
    const dy = lm[LM.WRIST].y - lm[LM.MIDDLE_MCP].y;
    if (dy < 16) return 0;
    const rawDeg = (Math.atan2(dx, dy) * 180) / Math.PI;
    // ±12度以内は自動水平補正（高齢者でも普通に運べば真っすぐ置ける）
    if (Math.abs(rawDeg) < 12) return 0;
    const adjusted = Math.sign(rawDeg) * (Math.abs(rawDeg) - 12) * 1.1;
    return clamp((adjusted * Math.PI) / 180, -Math.PI * 0.27, Math.PI * 0.27);
  }

  _computeTowerHeightPx() {
    let minY = 0;
    for (const b of this.stackedBodies) {
      if (b.bounds.min.y < minY) minY = b.bounds.min.y;
    }
    return Math.max(0, -minY);
  }

  _estimateDropSurfaceLocalY(localX, item) {
    // お皿の上面(0)を基準とし、指定X付近にある既存ボディの上端 Y（負値＝高い）を探す
    let surfaceY = 0;
    const halfSpan = item.width * 0.42;
    for (const b of this.stackedBodies) {
      if (b.bounds.max.x >= localX - halfSpan && b.bounds.min.x <= localX + halfSpan) {
        if (b.bounds.min.y < surfaceY) {
          surfaceY = b.bounds.min.y;
        }
      }
    }
    return surfaceY;
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return '食材をドラッグして配置（横・斜め・橋渡しもOK！ホイール/Q・Eで回転）';
    }
    const hm = this.settings.handMode || 'right';
    if (hm === 'both') return '両手で左右から食材を運び、お皿に自由に積み上げよう！';
    if (hm === 'left') return '左手でお皿（やや右側）に自由に積み上げよう！';
    return '右手でお皿（やや左側）に自由に積み上げよう！';
  }

  _showHint(text, duration = 1.6) {
    this.hintBanner = { text, timer: duration };
  }

  _spawnParticles(x, y, colors, count = 14, speedBase = 130) {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = speedBase + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 340,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        age: 0,
        life: 0.5 + Math.random() * 0.25
      });
    }
  }

  _addFloatingText(x, y, text, subText = '', isGold = false, color = '#ffffff') {
    this.floatingTexts.push({
      x,
      y,
      vy: -56,
      text,
      subText,
      isGold,
      color,
      age: 0,
      life: 0.95
    });
  }

  update(dt, inputState, viewport) {
    this._lastViewport = viewport;
    this.elapsed += dt;
    if (this.hintBanner.timer > 0) this.hintBanner.timer = Math.max(0, this.hintBanner.timer - dt);
    this._updateEffects(dt);

    if (!this.engine || !this.Matter) {
      return;
    }

    const layout = this._getLayout(viewport);
    const preset = this._getPreset();

    // 固定タイムステップで Matter.js 物理演算を更新
    this.physicsAccum = Math.min(this.physicsAccum + dt, FIXED_DT * 3);
    while (this.physicsAccum >= FIXED_DT) {
      this.Matter.Engine.update(this.engine, FIXED_DT * 1000);
      // やさしめモード時はわずかに角速度を落ち着かせて積みやすくする
      if (this.settings.stability !== 'normal') {
        for (const b of this.stackedBodies) {
          this.Matter.Body.setAngularVelocity(b, b.angularVelocity * preset.angularDamp);
        }
        if (this.settlingBody) {
          this.Matter.Body.setAngularVelocity(
            this.settlingBody,
            this.settlingBody.angularVelocity * preset.angularDamp
          );
        }
      }
      this.physicsAccum -= FIXED_DT;
    }

    // タワー高さに応じてカメラを滑らかに下へパン
    const curHeight = this._computeTowerHeightPx();
    const visibleLimit = Math.min(viewport.height * 0.42, 290);
    const targetOffset = Math.max(0, curHeight - visibleLimit);
    this.cameraOffsetY += (targetOffset - this.cameraOffsetY) * Math.min(1, dt * 4.5);

    // 崩壊演出中
    if (this.state === 'collapsing') {
      this.collapseTimer += dt;
      if (this.collapseTimer >= 1.3) {
        this.onGameOver({ playFanfare: false });
      }
      return;
    }

    // いずれかの食材がお皿から落ちたら崩壊終了！
    const allDynamic = [...this.stackedBodies, ...(this.settlingBody ? [this.settlingBody] : [])];
    const fallen = allDynamic.find((b) => b.position.y > FALL_OUT_LOCAL_Y);
    if (fallen) {
      this._triggerCollapse(layout, 'お皿から落ちちゃった！');
      return;
    }

    // 落下・静止待ち中
    if (this.state === 'settling' && this.settlingBody) {
      this.settlingTimer += dt;
      let maxSpeed = this.settlingBody.speed;
      let maxAng = Math.abs(this.settlingBody.angularVelocity);
      for (const b of this.stackedBodies) {
        if (b.speed > maxSpeed) maxSpeed = b.speed;
        if (Math.abs(b.angularVelocity) > maxAng) maxAng = Math.abs(b.angularVelocity);
      }

      if (this.settlingContacted && maxSpeed < 0.48 && maxAng < 0.04) {
        this.stableTimer += dt;
      } else {
        this.stableTimer = 0;
      }

      if (this.stableTimer >= 0.3 || (this.settlingContacted && this.settlingTimer >= 1.85)) {
        this._finalizePlacedBody(layout);
      }
      return;
    }

    // 出現アニメ
    if (this.trayItem) {
      this.trayItem.spawnScale = Math.min(1, this.trayItem.spawnScale + dt * 5);
    } else if (!this.heldItem) {
      this.spawnDelay -= dt;
      if (this.spawnDelay <= 0) {
        this._spawnNextItem(viewport);
      }
      return;
    }

    // 入力処理
    this.highlightBySide = {};
    this.pinchGuideBySide = {};
    if (inputState?.isDebugMouse) {
      this.analyzedHands = [];
      this.handStatus = { rightDetected: true, leftDetected: true };
      this._updateDebugMouse(dt, inputState, layout, preset);
    } else {
      this._updateCameraHands(dt, inputState, layout, preset);
    }
  }

  _updateDebugMouse(dt, inputState, layout, preset) {
    const px = inputState?.pointer?.x ?? layout.plateCx;
    const py = inputState?.pointer?.y ?? layout.trayY;
    const isDown = Boolean(inputState?.pointer?.isDown);
    const justPressed = isDown && !this.lastMouseDown;
    const justReleased = !isDown && this.lastMouseDown;
    this.lastMouseDown = isDown;

    if (this.trayItem && !this.heldItem) {
      const d = Math.hypot(px - this.trayItem.x, py - this.trayItem.y);
      const grabR = Math.max(this.trayItem.width, this.trayItem.height) * 0.65 + preset.grabRadiusBonus;
      this.trayItem.isHighlighted = d <= grabR;
      if (justPressed && d <= grabR) {
        this._grabItem('right', { x: px, y: py });
      }
      return;
    }

    if (this.heldItem) {
      this.heldItem.x += (px - this.heldItem.x) * Math.min(1, dt * 18);
      this.heldItem.y += (py - this.heldItem.y) * Math.min(1, dt * 18);
      this.heldItem.angle += (this.debugRotation - this.heldItem.angle) * Math.min(1, dt * 16);
      if (justReleased) {
        this._releaseHeldItem(layout);
      }
    }
  }

  _updateCameraHands(dt, inputState, layout, preset) {
    const handMode = this.settings.handMode || 'right';
    const rawHands = inputState?.handLandmarks || [];
    this.analyzedHands = rawHands.map((h) => analyzeHand(h)).filter(Boolean);

    this.handStatus = {
      rightDetected: this.analyzedHands.some((h) => h.side === 'right'),
      leftDetected: this.analyzedHands.some((h) => h.side === 'left')
    };

    const targetHands = this.analyzedHands.filter(
      (h) => handMode === 'both' || h.side === handMode
    );

    const activeItem = this.heldItem || this.trayItem;
    if (activeItem?.size === 'small' && activeItem.requiredFinger) {
      for (const h of targetHands) {
        this.pinchGuideBySide[h.side] = activeItem.requiredFinger;
      }
    }

    if (this.trayItem && !this.heldItem) {
      this.trayItem.isHighlighted = false;
      const isSmall = this.trayItem.size === 'small';
      const grabR = Math.max(this.trayItem.width, this.trayItem.height) * 0.65 + preset.grabRadiusBonus;

      for (const h of targetHands) {
        const pinchRes = isSmall ? h.checkPinch(this.trayItem.requiredFinger || 'any', false) : null;
        const cursor = isSmall ? (pinchRes?.point || h.palmCenter) : h.palmCenter;
        const d = Math.hypot(cursor.x - this.trayItem.x, cursor.y - this.trayItem.y);

        if (d <= grabR) {
          this.trayItem.isHighlighted = true;
          const grabbed = isSmall ? pinchRes.matched : h.isFist;
          if (grabbed) {
            this._grabItem(h.side, cursor);
            this.highlightBySide[h.side] = {
              mode: isSmall ? 'pinch' : 'fist',
              point: cursor,
              color: '#34d399'
            };
            break;
          }
        }
      }
      return;
    }

    if (this.heldItem) {
      const h = this.analyzedHands.find((hand) => hand.side === this.heldItem.heldBy);
      const isSmall = this.heldItem.size === 'small';

      if (!h) {
        this.heldItem.graceTimer += dt;
        if (this.heldItem.graceTimer >= DROP_GRACE_SEC) {
          this._releaseHeldItem(layout);
        }
        return;
      }

      const pinchRes = isSmall ? h.checkPinch(this.heldItem.requiredFinger || 'any', true) : null;
      const cursor = isSmall ? (pinchRes?.point || h.palmCenter) : h.palmCenter;
      const stillHolding = isSmall ? pinchRes.matched : h.isFistHold;
      const explicitRelease = isSmall ? !pinchRes.matched : h.isOpen;
      const targetAngle = this._getHandTiltAngle(h);

      this.heldItem.x += (cursor.x - this.heldItem.x) * Math.min(1, dt * 18);
      this.heldItem.y += (cursor.y - this.heldItem.y) * Math.min(1, dt * 18);
      this.heldItem.angle += (targetAngle - this.heldItem.angle) * Math.min(1, dt * 10);

      this.highlightBySide[h.side] = {
        mode: isSmall ? 'pinch' : 'fist',
        point: cursor,
        color: '#facc15'
      };

      if (stillHolding) {
        this.heldItem.graceTimer = 0;
      } else if (explicitRelease && !isSmall) {
        this._releaseHeldItem(layout);
      } else {
        this.heldItem.graceTimer += dt;
        if (this.heldItem.graceTimer >= DROP_GRACE_SEC) {
          this._releaseHeldItem(layout);
        }
      }
    }
  }

  _grabItem(handSide, cursor) {
    if (!this.trayItem) return;
    this.heldItem = {
      ...this.trayItem,
      heldBy: handSide,
      graceTimer: 0,
      angle: 0,
      x: cursor.x,
      y: cursor.y
    };
    this.trayItem = null;
    this.debugRotation = 0;
    this.audioManager.playGrab(this.heldItem.size === 'small');
  }

  _releaseHeldItem(layout) {
    const item = this.heldItem;
    this.heldItem = null;
    if (!item || !this.Matter || !this.world) return;

    const localX = item.x - layout.plateCx;
    const localY = item.y - (layout.plateSurfaceY + this.cameraOffsetY);

    // トレイ付近などお皿から大きく離れて離した場合は戻すだけ（理不尽な即終了防止）
    if (Math.abs(localX) > layout.plateW * 0.96) {
      this.trayItem = {
        ...item,
        x: item.homeX,
        y: item.homeY,
        angle: 0,
        spawnScale: 0.45,
        isHighlighted: false
      };
      this._showHint('お皿の上まで運んでから離そう！', 1.6);
      return;
    }

    const surfaceY = this._estimateDropSurfaceLocalY(localX, item);
    const dropHeight = Math.max(0, surfaceY - (localY + item.height * 0.45));

    const body = this._createPhysicsBody(item, localX, localY, item.angle || 0);
    this.Matter.Composite.add(this.world, body);

    this.settlingBody = body;
    this.settlingMeta = { ...item, dropHeight };
    this.settlingTimer = 0;
    this.stableTimer = 0;
    this.settlingContacted = false;
    this.state = 'settling';
  }

  _finalizePlacedBody(layout) {
    const body = this.settlingBody;
    const meta = this.settlingMeta;
    this.settlingBody = null;
    this.settlingMeta = null;
    if (!body || !meta) {
      this.state = 'playing';
      return;
    }

    this.stackedBodies.push(body);
    this.maxHeightPx = Math.max(this.maxHeightPx, this._computeTowerHeightPx());

    const preset = this._getPreset();
    const isSmall = meta.size === 'small';
    const isSoft = meta.dropHeight <= preset.softHeight;
    let gained = meta.points + (meta.fingerBonus || 0);
    if (isSmall) this.smallCount += 1;
    else this.largeCount += 1;
    if (isSoft) {
      gained += meta.softBonus;
      this.softCount += 1;
    }

    const count = this.stackedBodies.length;
    const gotBonus = count > 0 && count % 5 === 0;
    if (gotBonus) {
      gained += 30;
      this.bonusCount += 1;
    }

    this.score += gained;
    this.onScoreChange(this.score);

    const sx = layout.plateCx + body.position.x;
    const sy = layout.plateSurfaceY + this.cameraOffsetY + body.position.y;

    if (gotBonus) {
      this.audioManager.playGoldSparkle();
      this.onScorePopup({
        text: `${count}個達成！+${gained}`,
        subText: '5個ボーナス +30点！',
        isGold: true
      });
    } else {
      this.audioManager.playSoftPlace(isSmall);
      this.onScorePopup({
        text: `+${gained}!`,
        subText: isSoft ? `${meta.name} そっと置けた！（+${meta.softBonus}）` : `${meta.name} を置いた！`,
        isGold: isSoft && isSmall,
        color: meta.color
      });
    }

    this._addFloatingText(sx, sy - 26, `+${gained}!`, isSoft ? 'そっと置き✨' : '', isSoft && isSmall, isSoft ? '#6ee7b7' : '#ffffff');
    this._spawnParticles(sx, sy + 12, isSoft ? ['#fde047', '#34d399', '#ffffff'] : [meta.color, '#fde68a', '#ffffff'], isSoft ? 16 : 10);

    this.state = 'playing';
    this.spawnDelay = 0.2;
  }

  _triggerCollapse(layout, reason) {
    if (this.state === 'collapsing') return;
    this.state = 'collapsing';
    this.collapseTimer = 0;
    this.collapseReason = reason;
    this.audioManager.playTowerCollapse();
    this._addFloatingText(
      layout.plateCx,
      layout.plateSurfaceY - 120,
      'あっ！崩れた！',
      `${this.stackedBodies.length}個 積めたよ！`,
      false,
      '#fca5a5'
    );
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
    this._renderPlate(ctx, layout);
    if (!inputState?.isDebugMouse) {
      const rawHands = inputState?.handLandmarks || [];
      const analyzed = rawHands.map((h) => analyzeHand(h)).filter(Boolean);
      renderHandOverlay(ctx, analyzed, { handMode: this.settings.handMode || 'right' });
    }
  }

  render(ctx, inputState, viewport) {
    const layout = this._getLayout(viewport);
    const preset = this._getPreset();

    // 1. お皿とテーブル
    this._renderPlate(ctx, layout);

    // 2. 積載済み＋落下中の物理ボディ
    for (const b of this.stackedBodies) {
      this._renderPhysicsBody(ctx, b, layout);
    }
    if (this.settlingBody) {
      this._renderPhysicsBody(ctx, this.settlingBody, layout);
    }

    // 3. トレイ＆待機食材
    this._renderTray(ctx, layout);

    // 4. 把持中の予測ガイドライン＆回転角バッジ
    if (this.heldItem && this.state === 'playing') {
      this._renderDropGuide(ctx, this.heldItem, layout, preset);
      this._renderHeldItem(ctx, this.heldItem);
    }

    // 5. 手の骨格ガイド
    if (!inputState?.isDebugMouse) {
      renderHandOverlay(ctx, this.analyzedHands, {
        handMode: this.settings.handMode || 'right',
        highlightBySide: this.highlightBySide,
        pinchGuideBySide: this.pinchGuideBySide
      });
    }

    // 6. 上部ステータス
    this._renderTopStatus(ctx, viewport);

    // 7. エフェクト
    this._renderEffects(ctx);

    // 8. 下部ヒント（エラーまたは案内）
    this._renderBottomHint(ctx, inputState, viewport);
  }

  _renderPlate(ctx, layout) {
    const y = layout.plateSurfaceY + this.cameraOffsetY;
    const { plateCx, plateW, plateH } = layout;

    ctx.save();
    ctx.fillStyle = 'rgba(120, 53, 15, 0.25)';
    ctx.fillRect(0, y + plateH - 2, 2400, 180);

    // 皿影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
    ctx.beginPath();
    ctx.ellipse(plateCx, y + plateH + 3, plateW * 0.45, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // お皿本体（上面フラット）
    const plateGrad = ctx.createLinearGradient(0, y, 0, y + plateH);
    plateGrad.addColorStop(0, '#ffffff');
    plateGrad.addColorStop(0.65, '#e2e8f0');
    plateGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = plateGrad;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(plateCx - plateW * 0.5, y);
    ctx.lineTo(plateCx + plateW * 0.5, y);
    ctx.lineTo(plateCx + plateW * 0.4, y + plateH);
    ctx.lineTo(plateCx - plateW * 0.4, y + plateH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(plateCx - plateW * 0.46, y + 6);
    ctx.lineTo(plateCx + plateW * 0.46, y + 6);
    ctx.stroke();

    ctx.restore();
  }

  _renderPhysicsBody(ctx, body, layout) {
    const meta = body.plugin?.meta;
    if (!meta) return;
    const baseY = layout.plateSurfaceY + this.cameraOffsetY;

    ctx.save();
    ctx.beginPath();
    body.vertices.forEach((v, i) => {
      const sx = layout.plateCx + v.x;
      const sy = baseY + v.y;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = meta.bg || '#ffffff';
    ctx.strokeStyle = meta.color || '#0f766e';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();

    const cx = layout.plateCx + body.position.x;
    const cy = baseY + body.position.y;
    ctx.translate(cx, cy);
    ctx.rotate(body.angle);
    const emojiSize = Math.round(Math.min(meta.width, meta.height) * 0.8);
    ctx.font = `${Math.max(24, emojiSize)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.emoji, 0, 2);
    ctx.restore();
  }

  _renderPreviewShape(ctx, cx, cy, item, angle = 0, highlighted = false) {
    const pts = getLocalPreviewVertices(item, angle);
    ctx.save();
    ctx.translate(cx, cy);

    ctx.beginPath();
    pts.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = item.bg || '#ffffff';
    ctx.strokeStyle = highlighted ? '#facc15' : item.color || '#0f766e';
    ctx.lineWidth = highlighted ? 5.5 : 3.5;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();

    ctx.rotate(angle);
    const emojiSize = Math.round(Math.min(item.width, item.height) * 0.8);
    ctx.font = `${Math.max(24, emojiSize)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.emoji, 0, 2);

    if (item.size === 'small' && item.requiredFinger && item.requiredFinger !== 'any') {
      const f = PINCH_FINGERS[item.requiredFinger];
      if (f) {
        ctx.fillStyle = f.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(item.width * 0.36, -item.height * 0.36, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '900 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(f.short, item.width * 0.36, -item.height * 0.36 + 1);
      }
    }

    ctx.restore();
  }

  _renderHeldItem(ctx, item) {
    this._renderPreviewShape(ctx, item.x, item.y, item, item.angle || 0, true);
  }

  _renderTray(ctx, layout) {
    const item = this.trayItem;
    const side = item ? item.side : this.settings.handMode === 'left' ? 'left' : 'right';
    const tx = side === 'left' ? layout.leftTrayX : layout.rightTrayX;
    const ty = layout.trayY;
    const r = layout.trayRadius;

    ctx.save();
    ctx.fillStyle = item?.isHighlighted ? 'rgba(52, 211, 153, 0.3)' : 'rgba(255, 255, 255, 0.78)';
    ctx.strokeStyle = item?.isHighlighted ? '#10b981' : '#94a3b8';
    ctx.lineWidth = item?.isHighlighted ? 5 : 3;
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (item) {
      const isSmall = item.size === 'small';
      const weightTxt = item.weightLabel ? `（${item.weightLabel}）` : '';
      let actionLabel = isSmall ? `つまもう！${weightTxt}` : `グーでつかむ${weightTxt}`;
      if (isSmall && item.requiredFinger && item.requiredFinger !== 'any') {
        actionLabel = `${PINCH_FINGERS[item.requiredFinger].label}でつまむ${weightTxt}`;
      }
      ctx.font = '800 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const lw = ctx.measureText(actionLabel).width + 20;
      const ly = ty + r + 10;
      ctx.fillStyle = isSmall ? '#059669' : '#ea580c';
      ctx.beginPath();
      drawRoundRect(ctx, tx - lw * 0.5, ly, lw, 28, 14);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(actionLabel, tx, ly + 14.5);

      const scale = 1 - Math.pow(1 - item.spawnScale, 3);
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(scale, scale);
      this._renderPreviewShape(ctx, 0, 0, item, 0, item.isHighlighted);
      ctx.restore();
    }
    ctx.restore();
  }

  _renderDropGuide(ctx, item, layout, preset) {
    const localX = item.x - layout.plateCx;
    if (Math.abs(localX) > layout.plateW * 0.96) return;

    const surfaceLocalY = this._estimateDropSurfaceLocalY(localX, item);
    const surfaceScreenY = layout.plateSurfaceY + this.cameraOffsetY + surfaceLocalY;
    const itemBottom = item.y + item.height * 0.45;
    const dropH = Math.max(0, surfaceScreenY - itemBottom);
    const isSoft = dropH <= preset.softHeight;
    const isTooHigh = dropH > preset.highBounceHeight;
    const color = isSoft ? '#10b981' : isTooHigh ? '#ef4444' : '#f59e0b';

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(item.x, itemBottom);
    ctx.lineTo(item.x, surfaceScreenY);
    ctx.stroke();
    ctx.setLineDash([]);

    const degVal = Math.round(((item.angle || 0) * 180) / Math.PI);
    const tiltTxt = Math.abs(degVal) >= 8 ? `（傾き ${degVal}°）` : '';
    const guideText = isSoft
      ? item.size === 'small'
        ? `そっと置ける！離そう ${tiltTxt}`
        : `そっと置ける！パーしよう ${tiltTxt}`
      : isTooHigh
        ? `高すぎ！下に下げよう ${tiltTxt}`
        : `もう少し低くしよう ${tiltTxt}`;
    ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const gw = ctx.measureText(guideText).width + 22;
    const gy = Math.max(88, item.y - item.height * 0.65 - 32);
    ctx.fillStyle = color;
    ctx.beginPath();
    drawRoundRect(ctx, item.x - gw * 0.5, gy, gw, 28, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(guideText, item.x, gy + 14.5);
    ctx.restore();
  }

  _renderTopStatus(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const y = topHudHeight + 8;
    const count = this.stackedBodies.length;
    const heightCm = Math.round(this.maxHeightPx * 0.25);
    const text = `積んだ数：${count}個　｜　高さ：約${heightCm}cm`;

    ctx.save();
    ctx.font = '900 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const bw = Math.min(W - 40, ctx.measureText(text).width + 38);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = this.state === 'collapsing' ? '#ef4444' : '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    drawRoundRect(ctx, W * 0.5 - bw * 0.5, y, bw, 42, 21);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, y + 22);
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
      const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 42 : 34}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : ft.color;
      ctx.fillText(ft.text, 0, 0);
      if (ft.subText) {
        ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 6;
        ctx.strokeText(ft.subText, 0, 28);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(ft.subText, 0, 28);
      }
      ctx.restore();
    }
  }

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';
    if (this.matterError) {
      text = this.matterError;
    } else if (this.hintBanner.timer > 0) {
      text = this.hintBanner.text;
    } else if (inputState?.isDebugMouse) {
      text = 'デバッグ：ドラッグで配置（横・斜め・橋渡しOK／ホイール or Q・Eで回転）';
    } else {
      const mode = this.settings.handMode || 'right';
      const missR = (mode === 'right' || mode === 'both') && !this.handStatus.rightDetected;
      const missL = (mode === 'left' || mode === 'both') && !this.handStatus.leftDetected;
      if (missR && missL) text = '両手をカメラの前に見せてください';
      else if (missR) text = '右手をカメラの前に見せてください（手首の傾きで斜め置き）';
      else if (missL) text = '左手をカメラの前に見せてください（手首の傾きで斜め置き）';
    }
    if (!text) return;

    ctx.save();
    ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 38);
    const pillH = 38;
    ctx.fillStyle = this.matterError ? 'rgba(185, 28, 28, 0.9)' : 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, (W - pillW) * 0.5, H - pillH - 10, pillW, pillH, 19);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, H - pillH * 0.5 - 9);
    ctx.restore();
  }

  getResult(aborted = false) {
    return {
      score: this.score,
      count: this.stackedBodies.length,
      countLabel: '積んだ数',
      countUnit: '個',
      aborted,
      breakdown: [
        { label: '大きい食材（グー→パー）', count: this.largeCount, unit: '個', color: '#ea580c' },
        { label: '小さい食材（つまみ）', count: this.smallCount, unit: '個', color: '#10b981' },
        { label: 'そっと置き成功', count: this.softCount, unit: '回', color: '#0284c7' },
        { label: '最高到達高さ（目安）', count: Math.round(this.maxHeightPx * 0.25), unit: 'cm', color: '#f59e0b' }
      ]
    };
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('keydown', this._handleKeyDown);
    window.removeEventListener('wheel', this._handleWheel);
    if (this.engine && this.Matter) {
      this.Matter.Events.off(this.engine);
      this.Matter.Composite.clear(this.engine.world, false);
      this.Matter.Engine.clear(this.engine);
    }
    this.engine = null;
    this.world = null;
    this.stackedBodies = [];
    this.particles = [];
    this.floatingTexts = [];
  }
}
