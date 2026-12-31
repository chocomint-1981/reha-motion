import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import { MOUTH_OUTER_LOOP } from '../../core/faceDetector.js?v=1.0.13';
import { drawRoundRect } from '../../core/handGestureUtils.js?v=1.0.13';

const DART_COOLDOWN_SEC = 0.38;
const CANNON_COOLDOWN_SEC = 0.95;
const CANNON_BLAST_RADIUS = 115;
const FEVER_DURATION_SEC = 4.2;
const FEVER_RECHARGE_SEC = 5.0;
const SMILE_TRIGGER_HOLD_SEC = 0.14;
const LOCK_ON_MULTIPLIER = 1.38;

const THRESHOLDS = {
  easy: { u: 0.21, a: 0.2, i: 0.2 },
  normal: { u: 0.32, a: 0.3, i: 0.3 }
};

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

function getRawBlendshapeFeatures(blendshapes) {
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

function getHeadPoseMetrics(landmarks) {
  if (!landmarks) return null;
  const nose = landmarks[1];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const cheekL = landmarks[234];
  const cheekR = landmarks[454];
  if (!nose) return null;

  const faceW =
    cheekL && cheekR
      ? Math.max(70, Math.hypot(cheekR.x - cheekL.x, cheekR.y - cheekL.y))
      : 160;
  const faceH =
    forehead && chin
      ? Math.max(90, Math.hypot(chin.x - forehead.x, chin.y - forehead.y))
      : 200;

  const cheekMidX = cheekL && cheekR ? (cheekL.x + cheekR.x) * 0.5 : nose.x;
  const vertMidY = forehead && chin ? (forehead.y + chin.y) * 0.5 : nose.y;

  return {
    noseX: nose.x,
    noseY: nose.y,
    faceW,
    faceH,
    yawRatio: (nose.x - cheekMidX) / faceW,
    pitchRatio: (nose.y - vertMidY) / faceH
  };
}

/**
 * Game 6: お口シューティング（吹き矢＆大砲 / FaceLandmarker）
 * - 顔の動き・向きで照準移動（高齢者向けに小さな動きで端まで届く＋マグネットロックオン）
 * - 「う」（口をすぼめる）→ 吹き矢ショット（連射 0.38s）
 * - 「あ」（口を大きく開ける）→ 特大キャノン砲（爆発半径 115px / 2ダメージ / 0.95s）
 * - 「い」（ニッコリ笑顔）→ スマイルフィーバー（4.2s 得点2倍＋金スター3個出現 / 5s再充電）
 */
export class MouthShooterGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.viewport = { width: 1024, height: 768, topHudHeight: 84 };

    // 照準・顔認識状態
    this.aimX = 512;
    this.aimY = 384;
    this.displayAimX = 512;
    this.displayAimY = 384;
    this.lockedTargetId = null;
    this.mouthCenter = null;
    this.faceDetected = false;
    this.isDebugMouse = false;

    // 現在の表情強度（0..1）
    this.uVal = 0;
    this.aVal = 0;
    this.iVal = 0;
    this.activeActionHint = null; // 'u' | 'a' | 'i' | null

    // 自動ニュートラル顔＆頭向きキャリブレーション
    this.samples = {
      noseX: [],
      noseY: [],
      faceW: [],
      faceH: [],
      yawRatio: [],
      pitchRatio: [],
      jawOpen: [],
      puckerRaw: [],
      smileRaw: []
    };
    this.baseline = {
      noseX: 512,
      noseY: 384,
      faceW: 160,
      faceH: 200,
      yawRatio: 0,
      pitchRatio: 0,
      jawOpen: 0,
      puckerRaw: 0,
      smileRaw: 0
    };
    this.baselineReady = false;

    // アクションのクールダウン・フィーバー
    this.dartCooldown = 0;
    this.cannonCooldown = 0;
    this.feverRemaining = 0;
    this.feverCharge = 1; // 初回から発動可能
    this.smileHold = 0;

    // 標的・弾・演出
    this.nextTargetId = 1;
    this.targets = [];
    this.projectiles = [];
    this.blastRings = [];
    this.particles = [];
    this.floatingTexts = [];
    this.spawnTimer = 0;
    this.shakeTimer = 0;
    this.shakeMag = 0;

    // 成績・集計
    this.score = 0;
    this.totalKills = 0;
    this.dartKills = 0;
    this.cannonKills = 0;
    this.rareKills = 0;
    this.feverCount = 0;

    // PC デバッグ入力リスナー
    this._lastPointerButton = 0;
    this._onPointerDownCapture = (e) => {
      this._lastPointerButton = e.button ?? 0;
    };
    this._onContextMenu = (e) => {
      if (!this.isDebugMouse) return;
      if (e.target && e.target.tagName === 'CANVAS') {
        e.preventDefault();
      }
    };
    this._onKeyDown = (e) => {
      if (!this.isDebugMouse || e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this._fireCannon(this.viewport);
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        this._tryActivateFever(this.viewport);
      }
    };
    this._listenersAttached = false;
  }

  getRequiredModel() {
    return 'face';
  }

  init(viewport) {
    this.viewport = viewport || this.viewport;
    this.elapsed = 0;
    this.aimX = this.viewport.width * 0.5;
    this.aimY = this._getPlayBounds(this.viewport).centerY;
    this.displayAimX = this.aimX;
    this.displayAimY = this.aimY;
    this.lockedTargetId = null;
    this.mouthCenter = null;
    this.faceDetected = false;

    this.uVal = 0;
    this.aVal = 0;
    this.iVal = 0;
    this.activeActionHint = null;

    this.samples = {
      noseX: [],
      noseY: [],
      faceW: [],
      faceH: [],
      yawRatio: [],
      pitchRatio: [],
      jawOpen: [],
      puckerRaw: [],
      smileRaw: []
    };
    this.baseline = {
      noseX: this.viewport.width * 0.5,
      noseY: this.viewport.height * 0.48,
      faceW: 160,
      faceH: 200,
      yawRatio: 0,
      pitchRatio: 0,
      jawOpen: 0,
      puckerRaw: 0,
      smileRaw: 0
    };
    this.baselineReady = false;

    this.dartCooldown = 0;
    this.cannonCooldown = 0;
    this.feverRemaining = 0;
    this.feverCharge = 1;
    this.smileHold = 0;

    this.nextTargetId = 1;
    this.targets = [];
    this.projectiles = [];
    this.blastRings = [];
    this.particles = [];
    this.floatingTexts = [];
    this.spawnTimer = 0.4;
    this.shakeTimer = 0;
    this.shakeMag = 0;

    this.score = 0;
    this.totalKills = 0;
    this.dartKills = 0;
    this.cannonKills = 0;
    this.rareKills = 0;
    this.feverCount = 0;

    this._seedInitialTargets(this.viewport);
    this._attachDebugListeners();
  }

  _attachDebugListeners() {
    if (this._listenersAttached) return;
    window.addEventListener('pointerdown', this._onPointerDownCapture, true);
    window.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('keydown', this._onKeyDown);
    this._listenersAttached = true;
  }

  _detachDebugListeners() {
    if (!this._listenersAttached) return;
    window.removeEventListener('pointerdown', this._onPointerDownCapture, true);
    window.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('keydown', this._onKeyDown);
    this._listenersAttached = false;
  }

  destroy() {
    this._detachDebugListeners();
  }

  onResize(viewport) {
    this.viewport = viewport;
    const b = this._getPlayBounds(viewport);
    this.aimX = clamp(this.aimX, b.left, b.right);
    this.aimY = clamp(this.aimY, b.top, b.bottom);
    this.displayAimX = clamp(this.displayAimX, b.left, b.right);
    this.displayAimY = clamp(this.displayAimY, b.top, b.bottom);
    for (const target of this.targets) {
      target.x = clamp(target.x, b.left + target.radius, b.right - target.radius);
      target.y = clamp(target.y, b.top + target.radius, b.bottom - target.radius);
      target.baseY = clamp(target.baseY, b.top + target.radius, b.bottom - target.radius);
    }
  }

  _getPlayBounds(viewport) {
    const W = viewport.width;
    const H = viewport.height;
    const barH = 66;
    const top = Math.min(H * 0.34, viewport.topHudHeight + barH + 16);
    const bottom = H - 56;
    const left = Math.max(46, W * 0.06);
    const right = Math.min(W - 46, W * 0.94);
    return {
      left,
      right,
      top,
      bottom,
      width: Math.max(120, right - left),
      height: Math.max(120, bottom - top),
      centerX: (left + right) * 0.5,
      centerY: (top + bottom) * 0.5,
      barY: viewport.topHudHeight + 6,
      barH
    };
  }

  _getThresholds() {
    return this.settings.strictness === 'normal' ? THRESHOLDS.normal : THRESHOLDS.easy;
  }

  onCountdownFrame(_dt, inputState) {
    if (inputState?.isDebugMouse || !inputState?.face?.detected) return;
    const lm = inputState.face.landmarks;
    const pose = getHeadPoseMetrics(lm);
    const f = getRawBlendshapeFeatures(inputState.face.blendshapes);
    if (!pose) return;

    this.samples.noseX.push(pose.noseX);
    this.samples.noseY.push(pose.noseY);
    this.samples.faceW.push(pose.faceW);
    this.samples.faceH.push(pose.faceH);
    this.samples.yawRatio.push(pose.yawRatio);
    this.samples.pitchRatio.push(pose.pitchRatio);
    this.samples.jawOpen.push(f.jawOpen);
    this.samples.puckerRaw.push(f.puckerRaw);
    this.samples.smileRaw.push(f.smileRaw);

    if (this.samples.noseX.length > 60) {
      for (const key of Object.keys(this.samples)) {
        this.samples[key].shift();
      }
    }
  }

  _finalizeBaseline(viewport) {
    if (this.baselineReady) return;
    this.baselineReady = true;
    if (this.samples.noseX.length > 0) {
      this.baseline = {
        noseX: median(this.samples.noseX),
        noseY: median(this.samples.noseY),
        faceW: Math.max(70, median(this.samples.faceW)),
        faceH: Math.max(90, median(this.samples.faceH)),
        yawRatio: median(this.samples.yawRatio),
        pitchRatio: median(this.samples.pitchRatio),
        jawOpen: Math.min(0.18, median(this.samples.jawOpen)),
        puckerRaw: Math.min(0.28, median(this.samples.puckerRaw)),
        smileRaw: Math.min(0.22, median(this.samples.smileRaw))
      };
    } else {
      this.baseline = {
        noseX: viewport.width * 0.5,
        noseY: viewport.height * 0.48,
        faceW: 160,
        faceH: 200,
        yawRatio: 0,
        pitchRatio: 0,
        jawOpen: 0,
        puckerRaw: 0,
        smileRaw: 0
      };
    }
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'マウスで狙って 左クリック＝吹き矢／右クリック・Space＝大砲／S＝フィーバー';
    }
    return 'お顔を正面に向けてリラックスしましょう（自動で基準を合わせます）';
  }

  onDebugClick(_inputState, viewport) {
    if (this._lastPointerButton === 2) {
      this._fireCannon(viewport);
    } else {
      this._fireDart(viewport);
    }
  }

  _seedInitialTargets(viewport) {
    const initialTypes = ['balloon', 'balloon', 'ghost', 'chest', 'balloon'];
    for (const type of initialTypes) {
      this._spawnTarget(viewport, type);
    }
  }

  _pickRandomTargetType() {
    const r = Math.random();
    if (r < 0.48) return 'balloon';
    if (r < 0.78) return 'ghost';
    return 'chest';
  }

  _spawnTarget(viewport, forcedType = null) {
    const bounds = this._getPlayBounds(viewport);
    const type = forcedType || this._pickRandomTargetType();

    const specMap = {
      balloon: { hp: 1, points: 10, radius: 40, speedX: 34 + Math.random() * 26 },
      ghost: { hp: 1, points: 30, radius: 40, speedX: 78 + Math.random() * 38 },
      chest: { hp: 2, points: 50, radius: 44, speedX: 26 + Math.random() * 18 },
      gold: { hp: 1, points: 50, radius: 42, speedX: 68 + Math.random() * 32 }
    };
    const spec = specMap[type] || specMap.balloon;
    const margin = spec.radius + 12;

    // 他ターゲットと極端に重ならない位置を探す
    let spawnX = bounds.centerX;
    let spawnY = bounds.centerY;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candX = bounds.left + margin + Math.random() * Math.max(40, bounds.width - margin * 2);
      const candY = bounds.top + margin + Math.random() * Math.max(40, bounds.height - margin * 2);
      let tooClose = false;
      for (const other of this.targets) {
        if (Math.hypot(candX - other.x, candY - other.y) < other.radius + spec.radius + 32) {
          tooClose = true;
          break;
        }
      }
      spawnX = candX;
      spawnY = candY;
      if (!tooClose) break;
    }

    const dir = Math.random() < 0.5 ? -1 : 1;
    this.targets.push({
      id: this.nextTargetId++,
      type,
      x: spawnX,
      y: spawnY,
      baseY: spawnY,
      vx: spec.speedX * dir,
      radius: spec.radius,
      hp: spec.hp,
      maxHp: spec.hp,
      points: spec.points,
      phase: Math.random() * Math.PI * 2,
      spawnScale: 0.2,
      hitFlash: 0,
      age: 0,
      maxAge: type === 'gold' ? 9 : 18
    });
  }

  _updateAim(dt, inputState, viewport) {
    const bounds = this._getPlayBounds(viewport);
    let targetX = this.aimX;
    let targetY = this.aimY;

    if (inputState?.isDebugMouse) {
      this.faceDetected = true;
      targetX = clamp(inputState.pointer?.x ?? bounds.centerX, bounds.left, bounds.right);
      targetY = clamp(inputState.pointer?.y ?? bounds.centerY, bounds.top, bounds.bottom);
      this.mouthCenter = { x: viewport.width * 0.5, y: viewport.height - 28 };
    } else {
      const face = inputState?.face;
      this.faceDetected = Boolean(face && face.detected);
      if (this.faceDetected && face.landmarks) {
        const pose = getHeadPoseMetrics(face.landmarks);
        const lm = face.landmarks;
        if (lm[13] && lm[14]) {
          this.mouthCenter = {
            x: (lm[13].x + lm[14].x) * 0.5,
            y: (lm[13].y + lm[14].y) * 0.5
          };
        }
        if (pose) {
          // 鼻の平行移動＋顔の向き（ヨー／ピッチ）を組み合わせ、小さな動きで画面端まで届くようにする
          const shiftX = (pose.noseX - this.baseline.noseX) / (this.baseline.faceW * 0.42);
          const shiftY = (pose.noseY - this.baseline.noseY) / (this.baseline.faceH * 0.36);
          const yawDelta = (pose.yawRatio - this.baseline.yawRatio) / 0.16;
          const pitchDelta = (pose.pitchRatio - this.baseline.pitchRatio) / 0.13;

          const normX = clamp(shiftX * 0.58 + yawDelta * 0.58, -1, 1);
          const normY = clamp(shiftY * 0.55 + pitchDelta * 0.55, -1, 1);

          targetX = bounds.centerX + normX * (bounds.width * 0.5);
          targetY = bounds.centerY + normY * (bounds.height * 0.5);
        }
      } else {
        this.mouthCenter = null;
      }
    }

    const follow = inputState?.isDebugMouse ? 1 : 1 - Math.exp(-12 * dt);
    this.aimX += (targetX - this.aimX) * follow;
    this.aimY += (targetY - this.aimY) * follow;

    // マグネットロックオン補助（radius * 1.38 以内で吸い寄せ）
    let bestTarget = null;
    let bestDist = Infinity;
    for (const target of this.targets) {
      const dist = Math.hypot(target.x - this.aimX, target.y - this.aimY);
      if (dist <= target.radius * LOCK_ON_MULTIPLIER && dist < bestDist) {
        bestDist = dist;
        bestTarget = target;
      }
    }

    if (bestTarget) {
      this.lockedTargetId = bestTarget.id;
      this.displayAimX += (bestTarget.x - this.displayAimX) * (1 - Math.exp(-20 * dt));
      this.displayAimY += (bestTarget.y - this.displayAimY) * (1 - Math.exp(-20 * dt));
    } else {
      this.lockedTargetId = null;
      this.displayAimX += (this.aimX - this.displayAimX) * (1 - Math.exp(-18 * dt));
      this.displayAimY += (this.aimY - this.displayAimY) * (1 - Math.exp(-18 * dt));
    }
  }

  _getShotDestination() {
    if (this.lockedTargetId !== null) {
      const locked = this.targets.find((t) => t.id === this.lockedTargetId);
      if (locked) return { x: locked.x, y: locked.y, targetId: locked.id };
    }
    return { x: this.displayAimX, y: this.displayAimY, targetId: null };
  }

  _fireDart(viewport) {
    if (this.dartCooldown > 0) return false;
    this.dartCooldown = DART_COOLDOWN_SEC;

    const origin = this.mouthCenter || { x: viewport.width * 0.5, y: viewport.height - 28 };
    const dest = this._getShotDestination();
    const dx = dest.x - origin.x;
    const dy = dest.y - origin.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const speed = 1500;

    this.projectiles.push({
      kind: 'dart',
      x: origin.x,
      y: origin.y,
      prevX: origin.x,
      prevY: origin.y,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      destX: dest.x,
      destY: dest.y,
      targetId: dest.targetId,
      travelled: 0,
      maxDist: dist + 24,
      age: 0,
      trail: []
    });

    this.audioManager.playDartShot();
    this._spawnMuzzleParticles(origin.x, origin.y, '#38bdf8', 5);
    return true;
  }

  _fireCannon(viewport) {
    if (this.cannonCooldown > 0) return false;
    this.cannonCooldown = CANNON_COOLDOWN_SEC;

    const origin = this.mouthCenter || { x: viewport.width * 0.5, y: viewport.height - 28 };
    const dest = this._getShotDestination();
    const dx = dest.x - origin.x;
    const dy = dest.y - origin.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const speed = 1120;

    this.projectiles.push({
      kind: 'cannon',
      x: origin.x,
      y: origin.y,
      prevX: origin.x,
      prevY: origin.y,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      destX: dest.x,
      destY: dest.y,
      targetId: dest.targetId,
      travelled: 0,
      maxDist: dist,
      age: 0,
      trail: []
    });

    this.audioManager.playCannonBlast();
    this._spawnMuzzleParticles(origin.x, origin.y, '#fb923c', 10);
    return true;
  }

  _tryActivateFever(viewport) {
    if (this.feverRemaining > 0 || this.feverCharge < 1) return false;
    this.feverRemaining = FEVER_DURATION_SEC;
    this.feverCharge = 0;
    this.smileHold = 0;
    this.feverCount += 1;

    this.audioManager.playFeverStart();
    this.onScorePopup({
      text: 'フィーバー！',
      subText: '得点2倍＆金スター出現✨',
      isGold: true,
      color: '#ec4899'
    });

    // 金スター標的を3個追加
    for (let k = 0; k < 3; k += 1) {
      this._spawnTarget(viewport, 'gold');
    }

    this._spawnConfetti(viewport.width * 0.5, viewport.height * 0.42, 26, ['✨', '⭐', '💖', '🌟']);
    return true;
  }

  _spawnMuzzleParticles(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        emoji: null,
        size: 4 + Math.random() * 4,
        age: 0,
        life: 0.25 + Math.random() * 0.14
      });
    }
  }

  _spawnConfetti(x, y, count, emojiList) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 110 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 50,
        color: ['#fde047', '#38bdf8', '#fb7185', '#34d399', '#fb923c'][i % 5],
        emoji: emojiList && i % 2 === 0 ? emojiList[i % emojiList.length] : null,
        size: 5 + Math.random() * 6,
        age: 0,
        life: 0.55 + Math.random() * 0.3
      });
    }
  }

  _damageTarget(target, damage, weaponKind) {
    target.hp -= damage;
    target.hitFlash = 0.2;

    if (target.hp > 0) {
      // 宝箱など残りHPあり
      this.audioManager.playPop('large');
      this.floatingTexts.push({
        x: target.x,
        y: target.y - target.radius - 8,
        vy: -55,
        text: 'ヒビ！',
        subText: 'もう1発！',
        isGold: false,
        color: '#fde047',
        age: 0,
        life: 0.55
      });
      this._spawnMuzzleParticles(target.x, target.y, '#fbbf24', 8);
      return false;
    }

    // 撃破！
    const multiplier = this.feverRemaining > 0 ? 2 : 1;
    const pts = target.points * multiplier;
    this.score += pts;
    this.totalKills += 1;
    if (weaponKind === 'cannon') this.cannonKills += 1;
    else this.dartKills += 1;
    if (target.type === 'chest' || target.type === 'gold') this.rareKills += 1;

    this.onScoreChange(this.score);

    const isRare = target.type === 'chest' || target.type === 'gold';
    if (isRare) {
      this.audioManager.playGoldSparkle();
    } else if (target.type === 'ghost') {
      this.audioManager.playPop('small');
    } else {
      this.audioManager.playPop('medium');
    }

    this.onScorePopup({
      text: `+${pts}!`,
      subText: multiplier > 1 ? 'フィーバー2倍！' : isRare ? 'お見事！' : weaponKind === 'cannon' ? 'ドカーン！' : 'ナイス！',
      isGold: isRare || multiplier > 1,
      color: weaponKind === 'cannon' ? '#f97316' : '#0ea5e9'
    });

    this.floatingTexts.push({
      x: target.x,
      y: target.y - 10,
      vy: -74,
      text: multiplier > 1 ? `2× +${pts}!` : `+${pts}!`,
      subText: target.type === 'gold' ? '金スター！' : target.type === 'chest' ? '宝箱！' : '',
      isGold: isRare || multiplier > 1,
      color: weaponKind === 'cannon' ? '#fb923c' : '#38bdf8',
      age: 0,
      life: 0.8
    });

    const emojis =
      target.type === 'gold'
        ? ['⭐', '✨', '🌟']
        : target.type === 'chest'
          ? ['💎', '✨', '🪙']
          : target.type === 'ghost'
            ? ['💨', '✨', '👻']
            : ['🎉', '✨'];
    this._spawnConfetti(target.x, target.y, isRare ? 20 : 12, emojis);
    return true;
  }

  _detonateCannon(x, y) {
    this.shakeTimer = 0.2;
    this.shakeMag = 7;

    this.blastRings.push({
      x,
      y,
      r: 18,
      maxR: CANNON_BLAST_RADIUS,
      age: 0,
      life: 0.36
    });
    this._spawnConfetti(x, y, 22, ['💥', '🔥', '✨']);

    let hitCount = 0;
    for (let i = this.targets.length - 1; i >= 0; i -= 1) {
      const target = this.targets[i];
      const dist = Math.hypot(target.x - x, target.y - y);
      if (dist <= CANNON_BLAST_RADIUS + target.radius * 0.65) {
        const killed = this._damageTarget(target, 2, 'cannon');
        hitCount += 1;
        if (killed) {
          this.targets.splice(i, 1);
        }
      }
    }

    if (hitCount >= 2) {
      this.floatingTexts.push({
        x,
        y: y - 52,
        vy: -56,
        text: `${hitCount}体ドカーン！`,
        subText: '',
        isGold: true,
        color: '#f97316',
        age: 0,
        life: 0.9
      });
    }
  }

  update(dt, inputState, viewport) {
    this.viewport = viewport;
    this.isDebugMouse = Boolean(inputState?.isDebugMouse);
    this.elapsed += dt;
    this._finalizeBaseline(viewport);

    // クールダウン・フィーバー更新
    this.dartCooldown = Math.max(0, this.dartCooldown - dt);
    this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);

    if (this.feverRemaining > 0) {
      this.feverRemaining = Math.max(0, this.feverRemaining - dt);
    } else if (this.feverCharge < 1) {
      this.feverCharge = Math.min(1, this.feverCharge + dt / FEVER_RECHARGE_SEC);
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    // 照準更新
    this._updateAim(dt, inputState, viewport);

    // 顔ブレンドシェイプ評価・アクション発動
    const thresholds = this._getThresholds();
    if (!this.isDebugMouse && this.faceDetected && inputState?.face?.blendshapes) {
      const raw = getRawBlendshapeFeatures(inputState.face.blendshapes);
      const adjJaw = Math.max(0, raw.jawOpen - this.baseline.jawOpen * 0.85);
      const adjPucker = Math.max(0, raw.puckerRaw - this.baseline.puckerRaw * 0.85);
      const adjSmile = Math.max(0, raw.smileRaw - this.baseline.smileRaw * 0.85);

      this.uVal = clamp(
        adjPucker - Math.max(0, adjJaw - 0.3) * 0.55 - Math.max(0, adjSmile - 0.25) * 0.48,
        0,
        1
      );
      this.aVal = clamp(adjJaw - Math.max(0, adjPucker - 0.34) * 0.45, 0, 1);
      this.iVal = clamp(
        adjSmile - Math.max(0, adjPucker - 0.28) * 0.52 - Math.max(0, adjJaw - 0.38) * 0.36,
        0,
        1
      );

      if (this.iVal >= thresholds.i && this.feverCharge >= 1 && this.feverRemaining <= 0) {
        this.smileHold += dt;
        this.activeActionHint = 'i';
        if (this.smileHold >= SMILE_TRIGGER_HOLD_SEC) {
          this._tryActivateFever(viewport);
        }
      } else {
        this.smileHold = Math.max(0, this.smileHold - dt * 2);
        if (this.aVal >= thresholds.a) {
          this.activeActionHint = 'a';
          this._fireCannon(viewport);
        } else if (this.uVal >= thresholds.u) {
          this.activeActionHint = 'u';
          this._fireDart(viewport);
        } else {
          this.activeActionHint = null;
        }
      }
    } else if (this.isDebugMouse) {
      this.uVal = 0;
      this.aVal = 0;
      this.iVal = 0;
      this.activeActionHint = null;
    }

    // 標的の更新・補充
    const bounds = this._getPlayBounds(viewport);
    for (let i = this.targets.length - 1; i >= 0; i -= 1) {
      const target = this.targets[i];
      target.age += dt;
      target.spawnScale = Math.min(1, target.spawnScale + dt * 5.2);
      target.hitFlash = Math.max(0, target.hitFlash - dt);

      target.x += target.vx * dt;
      const minX = bounds.left + target.radius;
      const maxX = bounds.right - target.radius;
      if (target.x < minX) {
        target.x = minX;
        target.vx = Math.abs(target.vx);
      } else if (target.x > maxX) {
        target.x = maxX;
        target.vx = -Math.abs(target.vx);
      }

      if (target.type === 'ghost') {
        target.y = clamp(
          target.baseY + Math.sin(this.elapsed * 3.4 + target.phase) * 34,
          bounds.top + target.radius,
          bounds.bottom - target.radius
        );
      } else if (target.type === 'gold') {
        target.y = clamp(
          target.baseY + Math.sin(this.elapsed * 4.2 + target.phase) * 26,
          bounds.top + target.radius,
          bounds.bottom - target.radius
        );
      } else if (target.type === 'balloon') {
        target.y = clamp(
          target.baseY + Math.sin(this.elapsed * 2.1 + target.phase) * 14,
          bounds.top + target.radius,
          bounds.bottom - target.radius
        );
      }

      if (target.age >= target.maxAge) {
        this.targets.splice(i, 1);
      }
    }

    // 画面上の標的数を 4〜6 個に維持
    const desiredCount = this.feverRemaining > 0 ? 6 : 5;
    this.spawnTimer -= dt;
    if (this.targets.length < 4 || (this.targets.length < desiredCount && this.spawnTimer <= 0)) {
      const spawnType =
        this.feverRemaining > 0 && Math.random() < 0.35 ? 'gold' : this._pickRandomTargetType();
      this._spawnTarget(viewport, spawnType);
      this.spawnTimer = this.feverRemaining > 0 ? 0.65 : 1.05;
    }

    // 弾の更新・当たり判定
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      proj.age += dt;
      proj.prevX = proj.x;
      proj.prevY = proj.y;

      // ロックオン中の標的に向かってわずかに追尾して爽快感を高める
      if (proj.targetId !== null) {
        const lockTarget = this.targets.find((t) => t.id === proj.targetId);
        if (lockTarget) {
          const toX = lockTarget.x - proj.x;
          const toY = lockTarget.y - proj.y;
          const toDist = Math.max(1, Math.hypot(toX, toY));
          const spd = Math.hypot(proj.vx, proj.vy);
          proj.vx = (toX / toDist) * spd;
          proj.vy = (toY / toDist) * spd;
          proj.destX = lockTarget.x;
          proj.destY = lockTarget.y;
        }
      }

      const stepX = proj.vx * dt;
      const stepY = proj.vy * dt;
      proj.x += stepX;
      proj.y += stepY;
      proj.travelled += Math.hypot(stepX, stepY);

      proj.trail.push({ x: proj.x, y: proj.y });
      if (proj.trail.length > 7) proj.trail.shift();

      if (proj.kind === 'dart') {
        let hitSomething = false;
        for (let j = this.targets.length - 1; j >= 0; j -= 1) {
          const target = this.targets[j];
          const hitDist = this._pointToSegmentDist(
            target.x,
            target.y,
            proj.prevX,
            proj.prevY,
            proj.x,
            proj.y
          );
          if (hitDist <= target.radius + 16) {
            const killed = this._damageTarget(target, 1, 'dart');
            if (killed) {
              this.targets.splice(j, 1);
            }
            hitSomething = true;
            break;
          }
        }
        if (hitSomething || proj.travelled >= proj.maxDist || proj.age > 1.2) {
          this.projectiles.splice(i, 1);
        }
      } else {
        // キャノン砲は標的直撃または照準点到達で大爆発
        const distToDest = Math.hypot(proj.destX - proj.x, proj.destY - proj.y);
        let directHit = false;
        for (const target of this.targets) {
          if (Math.hypot(target.x - proj.x, target.y - proj.y) <= target.radius + 20) {
            directHit = true;
            break;
          }
        }
        if (directHit || distToDest <= 28 || proj.travelled >= proj.maxDist || proj.age > 1.4) {
          this._detonateCannon(proj.x, proj.y);
          this.projectiles.splice(i, 1);
        }
      }
    }

    // 爆発リング・粒子・フローティング文字の更新
    for (let i = this.blastRings.length - 1; i >= 0; i -= 1) {
      const ring = this.blastRings[i];
      ring.age += dt;
      if (ring.age >= ring.life) {
        this.blastRings.splice(i, 1);
        continue;
      }
      const p = 1 - Math.pow(1 - ring.age / ring.life, 3);
      ring.r = 20 + (ring.maxR - 20) * p;
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 200 * dt;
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

  _pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  renderCountdownOverlay(ctx, inputState) {
    this._renderMouthOverlay(ctx, inputState);
  }

  render(ctx, inputState, viewport) {
    ctx.save();

    // 大砲の短い画面シェイク
    if (this.shakeTimer > 0) {
      const ratio = this.shakeTimer / 0.2;
      const sx = (Math.random() - 0.5) * 2 * this.shakeMag * ratio;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMag * ratio;
      ctx.translate(sx, sy);
    }

    // 1. 口元の薄いガイド輪郭
    this._renderMouthOverlay(ctx, inputState);

    // 2. フィーバー中のゴールデン枠
    if (this.feverRemaining > 0) {
      this._renderFeverFrame(ctx, viewport);
    }

    // 3. 標的の描画
    for (const target of this.targets) {
      this._renderTarget(ctx, target);
    }

    // 4. 弾＆爆発リング
    this._renderProjectiles(ctx);
    this._renderBlastRings(ctx);

    // 5. 照準レティクル（マグネットロックオン対応）
    this._renderReticle(ctx);

    // 6. 上部コンパクト操作バー（う／あ／い）
    this._renderActionBar(ctx, viewport);

    // 7. エフェクト・得点文字
    this._renderEffects(ctx);

    // 8. 下部ヒントピル
    this._renderBottomHint(ctx, inputState, viewport);

    ctx.restore();
  }

  _renderMouthOverlay(ctx, inputState) {
    const face = inputState?.face;
    if (!face?.detected || !face.landmarks) return;
    const lm = face.landmarks;
    const colorMap = {
      u: 'rgba(56, 189, 248, 0.92)',
      a: 'rgba(251, 146, 60, 0.95)',
      i: 'rgba(250, 204, 21, 0.95)'
    };
    const fillColorMap = {
      u: 'rgba(56, 189, 248, 0.16)',
      a: 'rgba(251, 146, 60, 0.16)',
      i: 'rgba(250, 204, 21, 0.16)'
    };
    const stroke = colorMap[this.activeActionHint] || 'rgba(255, 255, 255, 0.58)';

    ctx.save();
    ctx.beginPath();
    MOUTH_OUTER_LOOP.forEach((idx, i) => {
      const pt = lm[idx];
      if (!pt) return;
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.lineWidth = this.activeActionHint ? 4 : 2.5;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    if (this.activeActionHint && fillColorMap[this.activeActionHint]) {
      ctx.fillStyle = fillColorMap[this.activeActionHint];
      ctx.fill();
    }
    ctx.restore();
  }

  _renderFeverFrame(ctx, viewport) {
    const { width: W, height: H } = viewport;
    const pulse = 0.65 + Math.sin(this.elapsed * 14) * 0.35;
    ctx.save();
    ctx.strokeStyle = `rgba(250, 204, 21, ${0.6 + pulse * 0.35})`;
    ctx.lineWidth = 10 + pulse * 6;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.restore();
  }

  _renderTarget(ctx, target) {
    const isLocked = target.id === this.lockedTargetId;
    const scale = target.spawnScale * (target.hitFlash > 0 ? 1.16 : isLocked ? 1.08 : 1);

    ctx.save();
    ctx.translate(target.x, target.y);
    ctx.scale(scale, scale);

    // 視認性を上げるやわらかな円盤バック
    const bgColorMap = {
      balloon: 'rgba(254, 226, 226, 0.88)',
      ghost: 'rgba(224, 231, 255, 0.86)',
      chest: 'rgba(254, 243, 199, 0.92)',
      gold: 'rgba(254, 240, 138, 0.94)'
    };
    const borderColorMap = {
      balloon: '#ef4444',
      ghost: '#6366f1',
      chest: '#d97706',
      gold: '#eab308'
    };

    ctx.fillStyle = target.hitFlash > 0 ? '#ffffff' : bgColorMap[target.type] || '#ffffff';
    ctx.strokeStyle = isLocked ? '#ef4444' : borderColorMap[target.type] || '#0f172a';
    ctx.lineWidth = isLocked ? 5.5 : 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, target.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (target.type === 'gold') {
      const aura = 1 + Math.sin(this.elapsed * 10 + target.phase) * 0.14;
      ctx.save();
      ctx.scale(aura, aura);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, target.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (target.type === 'chest') {
      this._drawChestIcon(ctx, target.radius * 0.62, target.hp < target.maxHp);
    } else {
      const emojiMap = {
        balloon: '🎈',
        ghost: '👻',
        gold: '⭐'
      };
      ctx.font = `${Math.round(target.radius * 1.18)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(emojiMap[target.type] || '🎈', 0, 2);
    }

    // 宝箱などの HP ドット
    if (target.maxHp > 1) {
      const pipGap = 14;
      const startX = -((target.maxHp - 1) * pipGap) * 0.5;
      for (let i = 0; i < target.maxHp; i += 1) {
        ctx.beginPath();
        ctx.arc(startX + i * pipGap, -target.radius - 10, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = i < target.hp ? '#f59e0b' : 'rgba(15, 23, 42, 0.35)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
      }
    }

    // 得点バッジ
    const displayPts = this.feverRemaining > 0 ? target.points * 2 : target.points;
    ctx.font = '900 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const badgeY = target.radius + 11;
    ctx.fillStyle = this.feverRemaining > 0 ? '#ca8a04' : 'rgba(15, 23, 42, 0.8)';
    ctx.beginPath();
    drawRoundRect(ctx, -23, badgeY - 9, 46, 18, 9);
    ctx.fill();
    ctx.fillStyle = this.feverRemaining > 0 ? '#fef9c3' : '#ffffff';
    ctx.fillText(`+${displayPts}`, 0, badgeY);

    ctx.restore();
  }

  _drawChestIcon(ctx, size, cracked) {
    const w = size * 1.65;
    const h = size * 1.25;
    // 箱本体
    ctx.fillStyle = cracked ? '#92400e' : '#b45309';
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    drawRoundRect(ctx, -w * 0.5, -h * 0.42, w, h, 7);
    ctx.fill();
    ctx.stroke();

    // ふたのライン＆金帯
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-w * 0.5 + 2, -h * 0.06, w - 4, 6);
    ctx.fillRect(-5, -h * 0.14, 10, 14);
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-5, -h * 0.14, 10, 14);

    // 1発目のヒビ表現
    if (cracked) {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-w * 0.25, -h * 0.35);
      ctx.lineTo(-4, -2);
      ctx.lineTo(w * 0.2, h * 0.28);
      ctx.stroke();
    }
  }

  _renderProjectiles(ctx) {
    for (const proj of this.projectiles) {
      const ang = Math.atan2(proj.vy, proj.vx);

      // 軌跡
      if (proj.trail.length >= 2) {
        ctx.save();
        ctx.beginPath();
        proj.trail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle =
          proj.kind === 'cannon'
            ? 'rgba(251, 146, 60, 0.55)'
            : 'rgba(56, 189, 248, 0.65)';
        ctx.lineWidth = proj.kind === 'cannon' ? 14 : 6;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(proj.x, proj.y);
      ctx.rotate(ang);
      if (proj.kind === 'cannon') {
        ctx.fillStyle = '#ea580c';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#0ea5e9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(18, 0);
        ctx.lineTo(-10, -7);
        ctx.lineTo(-6, 0);
        ctx.lineTo(-10, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _renderBlastRings(ctx) {
    for (const ring of this.blastRings) {
      const alpha = Math.max(0, 1 - ring.age / ring.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 10 * alpha + 3;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(254, 215, 170, 0.32)';
      ctx.fill();
      ctx.restore();
    }
  }

  _renderReticle(ctx) {
    const isLocked = this.lockedTargetId !== null;
    const x = this.displayAimX;
    const y = this.displayAimY;
    const radius = isLocked ? 34 + Math.sin(this.elapsed * 16) * 3 : 28;
    const color = isLocked
      ? this.feverRemaining > 0
        ? '#facc15'
        : '#ef4444'
      : '#38bdf8';

    ctx.save();
    ctx.translate(x, y);

    // 外枠
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    // 十字ライン
    const len = radius + 12;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.lineTo(-10, 0);
    ctx.moveTo(10, 0);
    ctx.lineTo(len, 0);
    ctx.moveTo(0, -len);
    ctx.lineTo(0, -10);
    ctx.moveTo(0, 10);
    ctx.lineTo(0, len);
    ctx.stroke();

    // 中心ドット
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, isLocked ? 5.5 : 4, 0, Math.PI * 2);
    ctx.fill();

    if (isLocked) {
      ctx.font = '900 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      drawRoundRect(ctx, -30, radius + 14, 60, 18, 9);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.fillText('LOCK!', 0, radius + 23);
    }

    ctx.restore();
  }

  _renderActionBar(ctx, viewport) {
    const bounds = this._getPlayBounds(viewport);
    const totalW = Math.min(viewport.width - 32, 760);
    const startX = (viewport.width - totalW) * 0.5;
    const barY = bounds.barY;
    const barH = bounds.barH;
    const gap = 12;
    const cardW = (totalW - gap * 2) / 3;
    const thresholds = this._getThresholds();

    const dartReady = this.dartCooldown <= 0;
    const cannonReady = this.cannonCooldown <= 0;
    const feverActive = this.feverRemaining > 0;
    const feverReady = this.feverCharge >= 1 && !feverActive;

    const cards = [
      {
        badge: 'う',
        title: '吹き矢',
        sub: dartReady ? '口をすぼめる' : `あと ${this.dartCooldown.toFixed(1)}s`,
        color: '#0ea5e9',
        fill: this.uVal / Math.max(0.05, thresholds.u),
        ready: dartReady,
        cooldownRatio: this.dartCooldown / DART_COOLDOWN_SEC,
        active: this.activeActionHint === 'u'
      },
      {
        badge: 'あ',
        title: '大砲',
        sub: cannonReady ? '口を大きく開く' : `あと ${this.cannonCooldown.toFixed(1)}s`,
        color: '#f97316',
        fill: this.aVal / Math.max(0.05, thresholds.a),
        ready: cannonReady,
        cooldownRatio: this.cannonCooldown / CANNON_COOLDOWN_SEC,
        active: this.activeActionHint === 'a'
      },
      {
        badge: 'い',
        title: feverActive ? '2倍フィーバー中！' : 'スマイル2倍',
        sub: feverActive
          ? `のこり ${this.feverRemaining.toFixed(1)}s`
          : feverReady
            ? '笑顔で発動✨'
            : `チャージ ${Math.round(this.feverCharge * 100)}%`,
        color: feverActive ? '#eab308' : '#ec4899',
        fill: feverActive ? this.feverRemaining / FEVER_DURATION_SEC : this.feverCharge,
        ready: feverReady || feverActive,
        cooldownRatio: feverActive ? 0 : 1 - this.feverCharge,
        active: this.activeActionHint === 'i' || feverActive,
        highlight: feverReady || feverActive
      }
    ];

    cards.forEach((card, idx) => {
      const x = startX + idx * (cardW + gap);
      ctx.save();

      ctx.fillStyle = card.highlight
        ? 'rgba(131, 24, 67, 0.88)'
        : 'rgba(15, 23, 42, 0.82)';
      ctx.strokeStyle = card.active ? '#fde047' : card.ready ? card.color : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = card.active ? 4 : 2.5;
      ctx.beginPath();
      drawRoundRect(ctx, x, barY, cardW, barH, 16);
      ctx.fill();
      ctx.stroke();

      // 左のひらがな丸バッジ
      const badgeR = 20;
      const badgeX = x + 12 + badgeR;
      const badgeY = barY + barH * 0.5;
      ctx.fillStyle = card.ready ? card.color : '#475569';
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '900 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(card.badge, badgeX, badgeY + 1);

      // テキスト
      const textLeft = badgeX + badgeR + 10;
      const textW = cardW - (textLeft - x) - 12;
      ctx.textAlign = 'left';
      ctx.font = '900 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = card.highlight ? '#fef08a' : '#ffffff';
      ctx.fillText(card.title, textLeft, barY + 21);

      ctx.font = '700 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(card.sub, textLeft, barY + 40);

      // 下部メーター
      const meterY = barY + barH - 12;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      drawRoundRect(ctx, textLeft, meterY, textW, 6, 3);
      ctx.fill();

      const fillRatio = clamp(card.fill, 0, 1);
      if (fillRatio > 0.02) {
        ctx.fillStyle = card.highlight ? '#facc15' : card.color;
        ctx.beginPath();
        drawRoundRect(ctx, textLeft, meterY, textW * fillRatio, 6, 3);
        ctx.fill();
      }

      ctx.restore();
    });
  }

  _renderEffects(ctx) {
    for (const pt of this.particles) {
      const alpha = Math.max(0, 1 - pt.age / pt.life);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.emoji) {
        ctx.font = '26px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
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
      ctx.font = `900 ${ft.isGold ? 40 : 32}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isGold ? '#451a03' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeText(ft.subText, 0, -28);
        ctx.fillStyle = '#fef9c3';
        ctx.fillText(ft.subText, 0, -28);
      }
      ctx.restore();
    }
  }

  _renderBottomHint(ctx, inputState, viewport) {
    let text = '';
    if (inputState?.isDebugMouse) {
      text = 'PCテスト：マウスで狙う / 左クリック＝吹き矢(う) / 右クリック・Space＝大砲(あ) / S＝フィーバー(い)';
    } else if (!this.faceDetected) {
      text = 'お顔がカメラの枠に入るように映してください';
    } else {
      return;
    }

    ctx.save();
    ctx.font = '700 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const w = Math.min(viewport.width - 40, ctx.measureText(text).width + 36);
    const x = (viewport.width - w) * 0.5;
    const y = viewport.height - 42;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    drawRoundRect(ctx, x, y, w, 30, 15);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, viewport.width * 0.5, y + 15);
    ctx.restore();
  }

  getResult(aborted = false) {
    return {
      score: this.score,
      count: this.totalKills,
      countLabel: '撃ち抜いた数',
      countUnit: '個',
      breakdown: [
        { label: '吹き矢撃破（う）', value: `${this.dartKills}個` },
        { label: '大砲撃破（あ）', value: `${this.cannonKills}個` },
        { label: '宝箱／金スター', value: `${this.rareKills}個` },
        { label: 'スマイルフィーバー（い）', value: `${this.feverCount}回` }
      ],
      aborted
    };
  }
}
