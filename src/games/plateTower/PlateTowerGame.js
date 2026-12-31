import { BaseGame } from '../../core/baseGame.js?v=1.0.1';
import {
  analyzeHand,
  drawRoundRect,
  PINCH_FINGER_LIST,
  PINCH_FINGERS,
  renderHandOverlay
} from '../../core/handGestureUtils.js?v=1.0.1';

const LARGE_ITEMS = [
  { id: 'apple', name: 'リンゴ', emoji: '🍎', size: 'large', width: 96, height: 50, points: 10, softBonus: 5, color: '#ef4444', bg: '#fee2e2' },
  { id: 'orange', name: 'ミカン', emoji: '🍊', size: 'large', width: 94, height: 48, points: 10, softBonus: 5, color: '#f97316', bg: '#ffedd5' },
  { id: 'onigiri', name: 'おにぎり', emoji: '🍙', size: 'large', width: 100, height: 52, points: 10, softBonus: 5, color: '#334155', bg: '#f1f5f9' },
  { id: 'bread', name: 'パン', emoji: '🍞', size: 'large', width: 108, height: 46, points: 10, softBonus: 5, color: '#d97706', bg: '#fef3c7' },
  { id: 'pudding', name: 'プリン', emoji: '🍮', size: 'large', width: 92, height: 48, points: 10, softBonus: 5, color: '#eab308', bg: '#fef9c3' }
];

const SMALL_ITEMS = [
  { id: 'strawberry', name: 'いちご', emoji: '🍓', size: 'small', width: 64, height: 40, points: 30, softBonus: 10, color: '#e11d48', bg: '#ffe4e6' },
  { id: 'tomato', name: 'ミニトマト', emoji: '🍅', size: 'small', width: 62, height: 38, points: 30, softBonus: 10, color: '#dc2626', bg: '#fee2e2' },
  { id: 'edamame', name: '枝豆', emoji: '🫛', size: 'small', width: 72, height: 34, points: 30, softBonus: 10, color: '#16a34a', bg: '#dcfce7' },
  { id: 'beans', name: 'お豆', emoji: '🫘', size: 'small', width: 66, height: 34, points: 30, softBonus: 10, color: '#92400e', bg: '#fef3c7' },
  { id: 'cherry', name: 'さくらんぼ', emoji: '🍒', size: 'small', width: 64, height: 38, points: 30, softBonus: 10, color: '#be123c', bg: '#ffe4e6' }
];

const STABILITY_PRESETS = {
  easy: {
    softHeight: 64,
    highBounceHeight: 165,
    maxDropHeight: 330,
    tiltLimit: 0.24,
    swayDamping: 3.1,
    bounceSlipScale: 0.34,
    supportMargin: 28,
    grabRadiusBonus: 48
  },
  normal: {
    softHeight: 44,
    highBounceHeight: 125,
    maxDropHeight: 250,
    tiltLimit: 0.16,
    swayDamping: 2.3,
    bounceSlipScale: 0.56,
    supportMargin: 16,
    grabRadiusBonus: 36
  }
};

const DROP_GRACE_SEC = 0.25;
const GRAVITY = 1350;

/**
 * Game 4: お皿つみあげタワー
 * - 大きい食材は「グー」で掴み、お皿／タワーの上で「パー」して離す（10点＋そっと置き+5点）
 * - 小さい食材は「指先つまみ」で運び、指を離す（30点＋そっと置き+10点、ランダム指指定は+10点）
 * - 高い位置から落とすと跳ねて横ズレ＋グラグラ揺れ、崩れると終了
 */
export class PlateTowerGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.score = 0;
    this.stack = [];
    this.trayItem = null;
    this.heldItem = null;
    this.fallingItem = null;
    this.collapsedPieces = [];

    this.state = 'playing'; // 'playing' | 'collapsing'
    this.collapseTimer = 0;
    this.collapseReason = '';

    this.cameraOffsetY = 0;
    this.swayAngle = 0;
    this.swayVel = 0;
    this.dangerRatio = 0;
    this.lastTraySide = 'left';
    this.nextItemId = 1;

    this.largeCount = 0;
    this.smallCount = 0;
    this.softCount = 0;
    this.heightBonusCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;
    this.spawnDelay = 0;
    this.handStatus = { rightDetected: false, leftDetected: false };
    this.analyzedHands = [];
    this.highlightBySide = {};
    this.pinchGuideBySide = {};
  }

  getRequiredModel() {
    return 'hand';
  }

  init(viewport) {
    this.elapsed = 0;
    this.score = 0;
    this.stack = [];
    this.trayItem = null;
    this.heldItem = null;
    this.fallingItem = null;
    this.collapsedPieces = [];

    this.state = 'playing';
    this.collapseTimer = 0;
    this.collapseReason = '';

    this.cameraOffsetY = 0;
    this.swayAngle = 0;
    this.swayVel = 0;
    this.dangerRatio = 0;
    this.lastTraySide = 'left';
    this.nextItemId = 1;

    this.largeCount = 0;
    this.smallCount = 0;
    this.softCount = 0;
    this.heightBonusCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;
    this.spawnDelay = 0;

    this._spawnNextItem(viewport);
  }

  _getPreset() {
    return this.settings.stability === 'normal'
      ? STABILITY_PRESETS.normal
      : STABILITY_PRESETS.easy;
  }

  _getLayout(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const plateCx = W * 0.5;
    const plateW = Math.min(280, Math.max(210, W * 0.25));
    const plateH = 30;
    const plateSurfaceY = H - 64;

    const trayY = Math.max(topHudHeight + 135, H * 0.44);
    const trayRadius = Math.min(78, Math.max(60, W * 0.068));
    const leftTrayX = Math.max(trayRadius + 24, W * 0.14);
    const rightTrayX = Math.min(W - trayRadius - 24, W * 0.86);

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
      // ミックス：少しだけ大きい食材を多めにして土台を作りやすくする
      isSmall = this.stack.length === 0 ? Math.random() < 0.25 : Math.random() < 0.48;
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
    const ty = layout.trayY;

    this.trayItem = {
      id: this.nextItemId++,
      ...tpl,
      side,
      requiredFinger,
      fingerBonus: bonusForFinger,
      homeX: tx,
      homeY: ty,
      x: tx,
      y: ty,
      spawnScale: 0,
      isHighlighted: false
    };
  }

  _getCurrentTopSurface(layout) {
    if (this.stack.length === 0) {
      return {
        surfaceY: layout.plateSurfaceY,
        supportCx: layout.plateCx,
        supportHalfW: layout.plateW * 0.46,
        isPlate: true
      };
    }
    const top = this.stack[this.stack.length - 1];
    return {
      surfaceY: layout.plateSurfaceY + this.cameraOffsetY - top.topOffsetFromPlate,
      supportCx: layout.plateCx + top.xOffset,
      supportHalfW: top.width * 0.5,
      isPlate: false
    };
  }

  _getStackTotalHeight() {
    if (this.stack.length === 0) return 0;
    return this.stack[this.stack.length - 1].topOffsetFromPlate;
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return '食材をドラッグしてお皿の上で離すと積めます（そっと置くとボーナス！）';
    }
    const hm = this.settings.handMode || 'right';
    if (hm === 'both') return '両手をカメラに見せて準備しましょう';
    if (hm === 'left') return '左手をカメラに見せて準備しましょう';
    return '右手をカメラに見せて準備しましょう';
  }

  _showHint(text, duration = 1.6) {
    this.hintBanner = { text, timer: duration };
  }

  _spawnParticles(x, y, colors, count = 14, speedBase = 140) {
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
    this.elapsed += dt;
    if (this.hintBanner.timer > 0) {
      this.hintBanner.timer = Math.max(0, this.hintBanner.timer - dt);
    }

    this._updateEffects(dt);

    // 崩壊演出中
    if (this.state === 'collapsing') {
      this.collapseTimer += dt;
      for (const piece of this.collapsedPieces) {
        piece.vy += GRAVITY * 0.9 * dt;
        piece.x += piece.vx * dt;
        piece.y += piece.vy * dt;
        piece.rot += piece.vr * dt;
      }
      if (this.collapseTimer >= 1.28) {
        this.onGameOver({ playFanfare: false });
      }
      return;
    }

    const layout = this._getLayout(viewport);
    const preset = this._getPreset();

    // タワー高さに応じてカメラを滑らかに下へパン
    const desiredHeightVisible = Math.min(viewport.height * 0.42, 300);
    const totalH = this._getStackTotalHeight();
    const targetOffset = Math.max(0, totalH - desiredHeightVisible);
    this.cameraOffsetY += (targetOffset - this.cameraOffsetY) * Math.min(1, dt * 5);

    // 重心と揺れの物理更新（バネダンパー）
    const { staticTilt, danger } = this._computeBalance(layout, preset);
    this.dangerRatio = danger;
    const springK = 14;
    const accel = (staticTilt - this.swayAngle) * springK - this.swayVel * preset.swayDamping;
    this.swayVel += accel * dt;
    this.swayAngle += this.swayVel * dt;

    // 出現アニメ
    if (this.trayItem) {
      this.trayItem.spawnScale = Math.min(1, this.trayItem.spawnScale + dt * 5);
    }

    // 落下中アイテムの処理
    if (this.fallingItem) {
      this._updateFallingItem(dt, layout, preset, viewport);
      return;
    }

    // 次のアイテム出現待ち
    if (!this.trayItem && !this.heldItem) {
      this.spawnDelay -= dt;
      if (this.spawnDelay <= 0) {
        this._spawnNextItem(viewport);
      }
      return;
    }

    // 入力処理（マウス操作デバッグ vs カメラ手指認識）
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
      const distToItem = Math.hypot(px - this.trayItem.x, py - this.trayItem.y);
      const grabR = Math.max(this.trayItem.width, this.trayItem.height) * 0.65 + preset.grabRadiusBonus;
      this.trayItem.isHighlighted = distToItem <= grabR;
      if (justPressed && distToItem <= grabR) {
        this._grabItem('right', { x: px, y: py });
      }
      return;
    }

    if (this.heldItem) {
      this.heldItem.x += (px - this.heldItem.x) * Math.min(1, dt * 18);
      this.heldItem.y += (py - this.heldItem.y) * Math.min(1, dt * 18);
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

    // つかみ待ち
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

    // 把持中
    if (this.heldItem) {
      const h = this.analyzedHands.find((hand) => hand.side === this.heldItem.heldBy);
      const isSmall = this.heldItem.size === 'small';

      if (!h) {
        // 認識が一瞬途切れても 0.25秒の落下猶予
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

      // マグネット滑らか追従
      this.heldItem.x += (cursor.x - this.heldItem.x) * Math.min(1, dt * 18);
      this.heldItem.y += (cursor.y - this.heldItem.y) * Math.min(1, dt * 18);

      this.highlightBySide[h.side] = {
        mode: isSmall ? 'pinch' : 'fist',
        point: cursor,
        color: '#facc15'
      };

      if (stillHolding) {
        this.heldItem.graceTimer = 0;
      } else if (explicitRelease && !isSmall) {
        // 大食材で明確にパーしたら即離す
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
      x: cursor.x,
      y: cursor.y
    };
    this.trayItem = null;
    this.audioManager.playGrab(this.heldItem.size === 'small');
  }

  _releaseHeldItem(layout) {
    const item = this.heldItem;
    this.heldItem = null;
    if (!item) return;

    // お皿から大きく離れた場所で離した場合は崩れにせずトレイへ戻す
    const distFromPlateX = Math.abs(item.x - layout.plateCx);
    if (distFromPlateX > layout.plateW * 0.92) {
      this.trayItem = {
        ...item,
        x: item.homeX,
        y: item.homeY,
        spawnScale: 0.4,
        isHighlighted: false
      };
      this._showHint('お皿の上まで運んでから離そう！', 1.6);
      return;
    }

    const topInfo = this._getCurrentTopSurface(layout);
    const dropHeight = Math.max(0, topInfo.surfaceY - (item.y + item.height * 0.5));

    this.fallingItem = {
      ...item,
      vy: 40,
      vx: 0,
      rot: 0,
      dropHeight,
      bounced: false,
      missFalling: false,
      startBottomY: item.y + item.height * 0.5
    };
  }

  _updateFallingItem(dt, layout, preset, viewport) {
    const f = this.fallingItem;
    f.vy += GRAVITY * dt;
    f.y += f.vy * dt;
    f.x += f.vx * dt;

    if (f.missFalling) {
      f.rot += f.vx * 0.015 * dt;
      if (f.y > viewport.height + 90) {
        this._triggerCollapse(layout, 'お皿の外に落ちちゃった！', f);
        this.fallingItem = null;
      }
      return;
    }

    const topInfo = this._getCurrentTopSurface(layout);
    const targetCenterY = topInfo.surfaceY - f.height * 0.5;
    if (f.y < targetCenterY) return;

    // 着地判定
    const dx = f.x - topInfo.supportCx;
    const allowedHalfW = topInfo.supportHalfW + f.width * 0.24 + preset.supportMargin;

    // すでに土台から外れていた場合
    if (Math.abs(dx) > allowedHalfW) {
      f.y = targetCenterY;
      f.missFalling = true;
      f.vx = Math.sign(dx || 1) * (170 + Math.abs(dx) * 1.4);
      f.vy = -120;
      this.audioManager.playBounce();
      this._showHint('端すぎた！もう少し真ん中に乗せよう', 1.4);
      return;
    }

    // 高い位置からの落下（跳ね・横ズレ発生）
    if (!f.bounced && f.dropHeight > preset.softHeight) {
      const severity = Math.min(1.5, (f.dropHeight - preset.softHeight) / (preset.maxDropHeight - preset.softHeight));
      f.bounced = true;
      f.y = targetCenterY;
      const bounceDir = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
      const slipSpeed = (32 + severity * 145) * preset.bounceSlipScale;
      f.vx = bounceDir * slipSpeed;
      f.vy = -(165 + severity * 210);
      this.swayVel += bounceDir * (0.45 + severity * 0.9);
      this.audioManager.playBounce();

      if (f.dropHeight > preset.maxDropHeight) {
        f.missFalling = true;
        f.vx = bounceDir * 240;
        f.vy = -260;
        this._showHint('高すぎて大きく跳ねちゃった！', 1.4);
        return;
      }

      if (f.dropHeight > preset.highBounceHeight) {
        this._addFloatingText(f.x, f.y - 36, 'ボヨン！', 'そっと置こう', false, '#fde047');
      }
      return;
    }

    // 積み上げ成功！
    f.y = targetCenterY;
    const finalDx = f.x - layout.plateCx;
    const prevTop = this._getStackTotalHeight();
    const stacked = {
      id: f.id,
      name: f.name,
      emoji: f.emoji,
      size: f.size,
      width: f.width,
      height: f.height,
      color: f.color,
      bg: f.bg,
      xOffset: finalDx,
      topOffsetFromPlate: prevTop + f.height,
      bottomOffsetFromPlate: prevTop,
      rot: (finalDx - (this.stack[this.stack.length - 1]?.xOffset || 0)) * 0.0022
    };
    this.stack.push(stacked);
    this.fallingItem = null;

    const isSmall = f.size === 'small';
    const isSoft = f.dropHeight <= preset.softHeight;
    let gained = f.points + (f.fingerBonus || 0);
    if (isSmall) this.smallCount += 1;
    else this.largeCount += 1;
    if (isSoft) {
      gained += f.softBonus;
      this.softCount += 1;
    }

    // 5段ごとに高さボーナス
    const level = this.stack.length;
    const gotHeightBonus = level > 0 && level % 5 === 0;
    if (gotHeightBonus) {
      gained += 30;
      this.heightBonusCount += 1;
    }

    this.score += gained;
    this.onScoreChange(this.score);

    if (gotHeightBonus) {
      this.audioManager.playGoldSparkle();
      this.onScorePopup({
        text: `${level}段達成！+${gained}`,
        subText: isSoft ? 'そっと置き＆高さボーナス！' : '高さボーナス +30点！',
        isGold: true
      });
    } else if (isSoft) {
      this.audioManager.playSoftPlace(isSmall);
      this.onScorePopup({
        text: `+${gained}!`,
        subText: `${f.name} そっと置けた！（+${f.softBonus}）`,
        isGold: isSmall,
        color: f.color
      });
    } else {
      this.audioManager.playSoftPlace(isSmall);
      this.onScorePopup({
        text: `+${gained}!`,
        subText: `${f.name} を乗せた！`,
        isGold: false,
        color: f.color
      });
    }

    this._addFloatingText(
      f.x,
      f.y - 24,
      `+${gained}!`,
      isSoft ? 'そっと置き✨' : '',
      isSoft && isSmall,
      isSoft ? '#6ee7b7' : '#ffffff'
    );
    this._spawnParticles(
      f.x,
      f.y + f.height * 0.35,
      isSoft ? ['#fde047', '#34d399', '#ffffff'] : [f.color, '#fde68a', '#ffffff'],
      isSoft ? 16 : 10,
      isSoft ? 120 : 95
    );

    // 積み上げ後の重心チェック
    const { staticTilt, isCollapsed } = this._computeBalance(layout, preset);
    if (isCollapsed) {
      this.swayAngle = staticTilt;
      this._triggerCollapse(layout, 'バランスが崩れちゃった！');
      return;
    }

    // 揺れを少しだけ加える（高い位置から落とすと大きく揺れる）
    const landingImpact = isSoft ? 0.08 : 0.28 + Math.min(0.6, f.dropHeight / 300);
    this.swayVel += Math.sign(finalDx || 1) * landingImpact;

    this.spawnDelay = 0.22;
  }

  _computeBalance(layout, preset) {
    if (this.stack.length === 0) {
      return { staticTilt: 0, danger: 0, isCollapsed: false };
    }

    // 全段の重心（上にある段ほどわずかに重み付け）
    let weightSum = 0;
    let momentSum = 0;
    this.stack.forEach((s, idx) => {
      const w = (s.size === 'large' ? 1.2 : 0.7) * (1 + idx * 0.16);
      weightSum += w;
      momentSum += s.xOffset * w;
    });
    const comOffset = momentSum / Math.max(0.01, weightSum);

    // 直前の段からの極端なズレも加味
    const top = this.stack[this.stack.length - 1];
    const baseHalfW = layout.plateW * 0.44;
    const rawTilt = (comOffset / baseHalfW) * 0.22 + (top.xOffset / baseHalfW) * 0.04;
    const danger = Math.min(1.5, Math.abs(rawTilt) / preset.tiltLimit);
    return {
      staticTilt: rawTilt,
      danger,
      isCollapsed: Math.abs(rawTilt) >= preset.tiltLimit
    };
  }

  _triggerCollapse(layout, reason, extraPiece = null) {
    if (this.state === 'collapsing') return;
    this.state = 'collapsing';
    this.collapseTimer = 0;
    this.collapseReason = reason;
    this.audioManager.playTowerCollapse();

    const dir = Math.sign(this.swayAngle || (Math.random() < 0.5 ? -1 : 1));
    this.collapsedPieces = this.stack.map((s, idx) => ({
      ...s,
      x: layout.plateCx + s.xOffset,
      y: layout.plateSurfaceY + this.cameraOffsetY - s.bottomOffsetFromPlate - s.height * 0.5,
      vx: dir * (110 + idx * 28) + (Math.random() - 0.5) * 90,
      vy: -(120 + idx * 22 + Math.random() * 80),
      vr: dir * (3 + Math.random() * 5)
    }));

    if (extraPiece) {
      this.collapsedPieces.push({
        ...extraPiece,
        vr: Math.sign(extraPiece.vx || 1) * 6
      });
    }

    this._addFloatingText(
      layout.plateCx,
      layout.plateSurfaceY - 120,
      'あっ！崩れた！',
      `${this.stack.length}段 積めたよ！`,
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

    // 1. お皿とテーブル面
    this._renderPlate(ctx, layout);

    // 2. タワー（積み上げ済み食材）または崩壊中パーツ
    if (this.state === 'collapsing') {
      for (const piece of this.collapsedPieces) {
        this._renderFoodBlock(ctx, piece.x, piece.y, piece, piece.rot);
      }
    } else {
      this._renderStack(ctx, layout);
    }

    // 3. サイドトレイ＆待機中食材
    this._renderTray(ctx, layout);

    // 4. 把持中の落下予測ライン＆高さガイド
    if (this.heldItem && this.state === 'playing') {
      this._renderDropGuide(ctx, this.heldItem, layout, preset);
    }

    // 5. 把持中・落下中の食材
    if (this.heldItem) {
      this._renderFoodBlock(ctx, this.heldItem.x, this.heldItem.y, this.heldItem, 0, true);
    }
    if (this.fallingItem) {
      this._renderFoodBlock(
        ctx,
        this.fallingItem.x,
        this.fallingItem.y,
        this.fallingItem,
        this.fallingItem.rot
      );
    }

    // 6. 手の骨格ガイド（カメラ時）
    if (!inputState?.isDebugMouse) {
      renderHandOverlay(ctx, this.analyzedHands, {
        handMode: this.settings.handMode || 'right',
        highlightBySide: this.highlightBySide,
        pinchGuideBySide: this.pinchGuideBySide
      });
    }

    // 7. 上部ステータス（段数・バランス警告・次のお題ガイド）
    this._renderTopStatus(ctx, viewport);

    // 8. エフェクト
    this._renderEffects(ctx);

    // 9. 下部ヒントピル
    this._renderBottomHint(ctx, inputState, viewport);
  }

  _renderPlate(ctx, layout) {
    const y = layout.plateSurfaceY + this.cameraOffsetY;
    const { plateCx, plateW, plateH } = layout;

    ctx.save();
    // テーブルライン（お皿の下）
    ctx.fillStyle = 'rgba(120, 53, 15, 0.25)';
    ctx.fillRect(0, y + plateH - 4, plateCx * 2, 160);

    // 皿の影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
    ctx.beginPath();
    ctx.ellipse(plateCx, y + plateH + 2, plateW * 0.44, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // お皿本体
    const plateGrad = ctx.createLinearGradient(0, y, 0, y + plateH);
    plateGrad.addColorStop(0, '#ffffff');
    plateGrad.addColorStop(0.6, '#e2e8f0');
    plateGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = plateGrad;
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(plateCx - plateW * 0.52, y);
    ctx.lineTo(plateCx + plateW * 0.52, y);
    ctx.lineTo(plateCx + plateW * 0.4, y + plateH);
    ctx.lineTo(plateCx - plateW * 0.4, y + plateH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 皿のフチライン
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(plateCx - plateW * 0.47, y + 6);
    ctx.lineTo(plateCx + plateW * 0.47, y + 6);
    ctx.stroke();

    ctx.restore();
  }

  _renderStack(ctx, layout) {
    if (this.stack.length === 0) return;
    const pivotX = layout.plateCx;
    const pivotY = layout.plateSurfaceY + this.cameraOffsetY;

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(this.swayAngle);
    for (const s of this.stack) {
      const cy = -s.bottomOffsetFromPlate - s.height * 0.5;
      this._renderFoodBlock(ctx, s.xOffset, cy, s, s.rot);
    }
    ctx.restore();
  }

  _renderTray(ctx, layout) {
    const item = this.trayItem;
    const side = item ? item.side : (this.settings.handMode === 'left' ? 'left' : 'right');
    const tx = side === 'left' ? layout.leftTrayX : layout.rightTrayX;
    const ty = layout.trayY;
    const r = layout.trayRadius;

    ctx.save();
    ctx.fillStyle = item?.isHighlighted
      ? 'rgba(52, 211, 153, 0.3)'
      : 'rgba(255, 255, 255, 0.78)';
    ctx.strokeStyle = item?.isHighlighted ? '#10b981' : '#94a3b8';
    ctx.lineWidth = item?.isHighlighted ? 5 : 3;
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // トレイ下部ラベル
    if (item) {
      const isSmall = item.size === 'small';
      let actionLabel = isSmall ? 'つまもう！' : 'グーでつかむ';
      if (isSmall && item.requiredFinger && item.requiredFinger !== 'any') {
        const f = PINCH_FINGERS[item.requiredFinger];
        actionLabel = `${f.label}でつまむ`;
      }
      ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const lw = ctx.measureText(actionLabel).width + 22;
      const ly = ty + r + 10;
      ctx.fillStyle = isSmall ? '#059669' : '#ea580c';
      ctx.beginPath();
      drawRoundRect(ctx, tx - lw * 0.5, ly, lw, 30, 15);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(actionLabel, tx, ly + 15.5);

      const scale = 1 - Math.pow(1 - item.spawnScale, 3);
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.scale(scale, scale);
      this._renderFoodBlock(ctx, 0, 0, item, 0, item.isHighlighted);
      ctx.restore();
    }
    ctx.restore();
  }

  _renderFoodBlock(ctx, x, y, item, rot = 0, highlighted = false) {
    const w = item.width;
    const h = item.height;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // ブロック本体（積みやすさがひと目でわかる角丸ピル型）
    ctx.fillStyle = item.bg || '#ffffff';
    ctx.strokeStyle = highlighted ? '#facc15' : item.color || '#0f766e';
    ctx.lineWidth = highlighted ? 5 : 3.5;
    ctx.beginPath();
    drawRoundRect(ctx, -w * 0.5, -h * 0.5, w, h, Math.min(18, h * 0.45));
    ctx.fill();
    ctx.stroke();

    // 絵文字アイコン
    const emojiSize = Math.round(h * 0.72);
    ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.emoji, 0, 2);

    // 指指定バッジ（ランダム指定モード時）
    if (item.size === 'small' && item.requiredFinger && item.requiredFinger !== 'any') {
      const f = PINCH_FINGERS[item.requiredFinger];
      if (f) {
        ctx.fillStyle = f.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w * 0.42, -h * 0.42, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '900 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(f.short, w * 0.42, -h * 0.42 + 1);
      }
    }

    ctx.restore();
  }

  _renderDropGuide(ctx, item, layout, preset) {
    const topInfo = this._getCurrentTopSurface(layout);
    const overPlate = Math.abs(item.x - layout.plateCx) <= layout.plateW * 0.92;
    if (!overPlate) return;

    const itemBottom = item.y + item.height * 0.5;
    const dropH = Math.max(0, topInfo.surfaceY - itemBottom);
    const isSoft = dropH <= preset.softHeight;
    const isTooHigh = dropH > preset.highBounceHeight;
    const color = isSoft ? '#10b981' : isTooHigh ? '#ef4444' : '#f59e0b';

    ctx.save();
    // 真下の予測点線
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(item.x, itemBottom);
    ctx.lineTo(item.x, topInfo.surfaceY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 着地予定ライン
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    drawRoundRect(ctx, item.x - item.width * 0.48, topInfo.surfaceY - 4, item.width * 0.96, 8, 4);
    ctx.fill();
    ctx.globalAlpha = 1;

    // そっと置きOK／もう少し低くガイド
    const guideText = isSoft
      ? item.size === 'small'
        ? 'そっと置ける！離そう'
        : 'そっと置ける！パーしよう'
      : isTooHigh
        ? '高すぎ！下に下げよう'
        : 'もう少し低く下げよう';
    ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const gw = ctx.measureText(guideText).width + 24;
    const gy = Math.max(layout.trayY - 120, item.y - item.height * 0.5 - 42);
    ctx.fillStyle = color;
    ctx.beginPath();
    drawRoundRect(ctx, item.x - gw * 0.5, gy, gw, 30, 15);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(guideText, item.x, gy + 15.5);

    ctx.restore();
  }

  _renderTopStatus(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const y = topHudHeight + 8;

    ctx.save();
    // 左中央：積んだ段数ピル
    const text = `積んだ段数：${this.stack.length}段`;
    ctx.font = '900 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const bw = ctx.measureText(text).width + 38;
    const bh = 44;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.strokeStyle = this.dangerRatio > 0.72 ? '#ef4444' : '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    drawRoundRect(ctx, W * 0.5 - bw * 0.5, y, bw, bh, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, y + bh * 0.5 + 1);

    // バランス警告
    if (this.dangerRatio > 0.68 && this.state === 'playing') {
      const warnText = '⚠️ グラグラ！反対側に乗せてね';
      ctx.font = '800 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const ww = ctx.measureText(warnText).width + 28;
      ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
      ctx.beginPath();
      drawRoundRect(ctx, W * 0.5 - ww * 0.5, y + bh + 6, ww, 32, 16);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(warnText, W * 0.5, y + bh + 22.5);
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
      const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.font = `900 ${ft.isGold ? 44 : 36}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : ft.color;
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

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';

    if (this.hintBanner.timer > 0) {
      text = this.hintBanner.text;
    } else if (inputState?.isDebugMouse) {
      text = 'デバッグ：食材をドラッグして、お皿の上でボタンを離そう';
    } else {
      const mode = this.settings.handMode || 'right';
      const missR = (mode === 'right' || mode === 'both') && !this.handStatus.rightDetected;
      const missL = (mode === 'left' || mode === 'both') && !this.handStatus.leftDetected;
      if (missR && missL) text = '両手をカメラの前に見せてください';
      else if (missR) text = '右手をカメラの前に見せてください';
      else if (missL) text = '左手をカメラの前に見せてください';
    }

    if (!text) return;

    ctx.save();
    ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 42);
    const pillH = 40;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 12;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, pillX, pillY, pillW, pillH, 20);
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
      count: this.stack.length,
      countLabel: '積んだ段数',
      countUnit: '段',
      aborted,
      breakdown: [
        { label: '大きい食材（グー→パー）', count: this.largeCount, unit: '個', color: '#ea580c' },
        { label: '小さい食材（つまみ）', count: this.smallCount, unit: '個', color: '#10b981' },
        { label: 'そっと置き成功', count: this.softCount, unit: '回', color: '#0284c7' },
        { label: '高さボーナス（5段毎）', count: this.heightBonusCount, unit: '回', color: '#f59e0b' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
    this.collapsedPieces = [];
  }
}
