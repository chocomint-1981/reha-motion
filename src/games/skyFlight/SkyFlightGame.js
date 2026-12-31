import { BaseGame } from '../../core/baseGame.js?v=1.0.13';
import { drawRoundRect } from '../../core/handGestureUtils.js?v=1.0.13';
import { LANDMARKS as POSE_LM } from '../../core/poseDetector.js?v=1.0.13';

const CRAFT_CONFIG = {
  glider: {
    id: 'glider',
    label: 'グライダー',
    icon: '✈️',
    rangeXMul: 1.0,
    rangeYMul: 1.0,
    flapFlight: false
  },
  paper: {
    id: 'paper',
    label: '紙ひこうき',
    icon: '📄',
    rangeXMul: 1.3,
    rangeYMul: 1.0,
    flapFlight: false
  },
  bird: {
    id: 'bird',
    label: 'あおどり',
    icon: '🐦',
    rangeXMul: 1.0,
    rangeYMul: 1.0,
    flapFlight: true
  }
};

const COURSE_CONFIG = {
  short: {
    id: 'short',
    label: '短いコース（のんびり渓谷）',
    length: 1050,
    baseSpeed: 23,
    boostMaxSpeed: 40,
    ringCount: 16,
    goldEvery: 4,
    obstacleCount: 4
  },
  long: {
    id: 'long',
    label: '長いコース（大空チャレンジ）',
    length: 1900,
    baseSpeed: 24,
    boostMaxSpeed: 42,
    ringCount: 28,
    goldEvery: 4,
    obstacleCount: 15
  }
};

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
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(lerp(ar, br, ct));
  const g = Math.round(lerp(ag, bg, ct));
  const bl = Math.round(lerp(ab, bb, ct));
  return `rgb(${r}, ${g}, ${bl})`;
}

function median(values) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

/**
 * Game 2: 大空フライト（体幹の前後左右・3D自然風景・リング加速）
 * - グライダー：やさしい（小さな動きで安定飛行）
 * - 紙ひこうき：しっかり（左右1.3倍・前後1.0倍の重心移動）
 * - あおどり：羽ばたき（左右は体幹、上昇は両腕パタパタでフワッと上昇）
 * - 短いコース／長いコース（障害物多め）をゴールまで飛ぶ完走制
 */
export class SkyFlightGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.flightTime = 0;
    this.distance = 0;
    this.speed = 23;
    this.course = COURSE_CONFIG.short;
    this.craftCfg = CRAFT_CONFIG.glider;

    this.birdAlt = 0.14;
    this.prevArmRelY = null;
    this.smoothedArmVel = 0;
    this.prevFlapDir = 0;
    this.flapCooldown = 0;
    this.flapVisualTimer = 0;
    this.flapCount = 0;
    this.debugFlapKeyDown = false;
    this._listenersAttached = false;
    this._onKeyDown = (e) => {
      if (e.code === 'Space') {
        this.debugFlapKeyDown = true;
      }
    };
    this._onKeyUp = (e) => {
      if (e.code === 'Space') {
        this.debugFlapKeyDown = false;
      }
    };

    this.playerX = 0; // -1..1
    this.playerY = 0.06; // -1..1 (上がプラス)
    this.targetX = 0;
    this.targetY = 0.06;
    this.roll = 0;
    this.pitch = 0;

    this.neutralXSamples = [];
    this.neutralYSamples = [];
    this.neutralSpanSamples = [];
    this.neutralX = null;
    this.neutralY = null;
    this.neutralSpan = 220;
    this.lastNormInput = { x: 0, y: 0, detected: false };

    this.boostTimer = 0;
    this.slowTimer = 0;
    this.shakeTimer = 0;
    this.combo = 0;
    this.maxCombo = 0;

    this.objects = [];
    this.trees = [];
    this.clouds = [];
    this.particles = [];
    this.floatingTexts = [];
    this.speedLines = [];
    this.contrail = [];

    this.score = 0;
    this.blueRingCount = 0;
    this.goldRingCount = 0;
    this.obstacleHitCount = 0;
    this.clearBonus = 0;

    this.state = 'playing'; // 'playing' | 'finished'
    this.finishTimer = 0;
  }

  getRequiredModel() {
    return 'pose';
  }

  init(viewport) {
    this.course = this.settings.course === 'long' ? COURSE_CONFIG.long : COURSE_CONFIG.short;
    this.craftCfg = CRAFT_CONFIG[this.settings.craft] || CRAFT_CONFIG.glider;
    this.elapsed = 0;
    this.flightTime = 0;
    this.distance = 0;
    this.speed = this.course.baseSpeed;

    this.birdAlt = 0.14;
    this.prevArmRelY = null;
    this.smoothedArmVel = 0;
    this.prevFlapDir = 0;
    this.flapCooldown = 0;
    this.flapVisualTimer = 0;
    this.flapCount = 0;
    this.debugFlapKeyDown = false;

    if (!this._listenersAttached) {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      this._listenersAttached = true;
    }

    this.playerX = 0;
    this.playerY = 0.06;
    this.targetX = 0;
    this.targetY = 0.06;
    this.roll = 0;
    this.pitch = 0;

    this.neutralXSamples = [];
    this.neutralYSamples = [];
    this.neutralSpanSamples = [];
    this.neutralX = null;
    this.neutralY = null;
    this.neutralSpan = Math.max(140, viewport.width * 0.2);
    this.lastNormInput = { x: 0, y: 0, detected: false };

    this.boostTimer = 0;
    this.slowTimer = 0;
    this.shakeTimer = 0;
    this.combo = 0;
    this.maxCombo = 0;

    this.score = 0;
    this.blueRingCount = 0;
    this.goldRingCount = 0;
    this.obstacleHitCount = 0;
    this.clearBonus = 0;

    this.state = 'playing';
    this.finishTimer = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.contrail = [];
    this.speedLines = Array.from({ length: 18 }, () => ({
      angle: Math.random() * Math.PI * 2,
      dist: 0.35 + Math.random() * 0.55,
      len: 30 + Math.random() * 55,
      speed: 1.5 + Math.random() * 1.4
    }));

    this._generateCourse();
    this._generateScenery();
  }

  _generateCourse() {
    this.objects = [];
    const cfg = this.course;
    const startZ = 75;
    const endZ = cfg.length - 75;
    const ringSpacing = (endZ - startZ) / Math.max(1, cfg.ringCount - 1);

    const ringPositions = [];
    for (let i = 0; i < cfg.ringCount; i += 1) {
      const z = startZ + i * ringSpacing;
      const isGold = i > 0 && (i + 1) % cfg.goldEvery === 0;
      const x = clamp(Math.sin(i * 1.15) * 0.55 + (Math.random() - 0.5) * 0.25, -0.7, 0.7);
      const y = clamp(Math.cos(i * 0.92) * 0.34 + (isGold ? 0.16 : 0), -0.45, 0.62);
      ringPositions.push({ z, x, y });
      this.objects.push({
        id: `ring-${i}`,
        kind: isGold ? 'gold_ring' : 'blue_ring',
        z,
        x,
        y,
        radius: isGold ? 0.3 : 0.33,
        resolved: false,
        hitAnim: 0
      });
    }

    // 障害物はリングから離れた位置に配置（後半になるほど少し増える）
    let placed = 0;
    let attempts = 0;
    while (placed < cfg.obstacleCount && attempts < 200) {
      attempts += 1;
      const progressBias = Math.pow(Math.random(), 0.72); // 後半多め
      const z = lerp(110, cfg.length - 105, progressBias);
      const nearRing = ringPositions.some((rp) => Math.abs(rp.z - z) < 22);
      const nearOther = this.objects.some(
        (o) => (o.kind === 'balloon' || o.kind === 'storm') && Math.abs(o.z - z) < 26
      );
      if (nearRing || nearOther) continue;

      const isStorm = Math.random() < 0.45;
      const x = (Math.random() * 1.3 - 0.65);
      const y = isStorm ? 0.08 + (Math.random() * 0.55 - 0.15) : -0.2 + (Math.random() * 0.55);

      this.objects.push({
        id: `obs-${placed}`,
        kind: isStorm ? 'storm' : 'balloon',
        z,
        x: clamp(x, -0.68, 0.68),
        y: clamp(y, -0.4, 0.55),
        radius: isStorm ? 0.25 : 0.23,
        resolved: false,
        hitAnim: 0,
        color: ['#ef4444', '#f97316', '#a855f7'][placed % 3]
      });
      placed += 1;
    }

    // ゴールゲート
    this.objects.push({
      id: 'goal-gate',
      kind: 'goal',
      z: cfg.length,
      x: 0,
      y: 0.05,
      radius: 1.5,
      resolved: false,
      hitAnim: 0
    });

    this.objects.sort((a, b) => a.z - b.z);
  }

  _generateScenery() {
    this.trees = [];
    for (let i = 0; i < 42; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      this.trees.push({
        side,
        x: side * (1.2 + Math.random() * 2.6),
        y: -1.15 - Math.random() * 0.12,
        z: 10 + Math.random() * 210,
        scale: 0.7 + Math.random() * 0.75,
        hue: Math.random() < 0.5 ? '#15803d' : '#166534'
      });
    }

    this.clouds = [];
    for (let i = 0; i < 16; i += 1) {
      this.clouds.push({
        x: (Math.random() - 0.5) * 6.5,
        y: 0.68 + Math.random() * 0.75,
        z: 15 + Math.random() * 210,
        scale: 0.8 + Math.random() * 1.1
      });
    }
  }

  _getTrackedBodyPoint(inputState) {
    const body = inputState?.body;
    if (!body) return null;
    let pt = null;
    if (body.shoulderMid && body.nose) {
      pt = {
        x: body.shoulderMid.x * 0.55 + body.nose.x * 0.45,
        y: body.shoulderMid.y * 0.55 + body.nose.y * 0.45
      };
    } else if (body.shoulderMid) {
      pt = { x: body.shoulderMid.x, y: body.shoulderMid.y };
    } else if (body.nose) {
      pt = { x: body.nose.x, y: body.nose.y };
    }
    if (!pt) return null;

    let span = null;
    if (body.leftShoulder && body.rightShoulder) {
      span = Math.abs(body.rightShoulder.x - body.leftShoulder.x);
    }
    return { x: pt.x, y: pt.y, span };
  }

  onCountdownFrame(_dt, inputState) {
    if (inputState?.isDebugMouse) return;
    const tracked = this._getTrackedBodyPoint(inputState);
    if (!tracked) return;
    this.neutralXSamples.push(tracked.x);
    this.neutralYSamples.push(tracked.y);
    if (tracked.span && tracked.span > 40) {
      this.neutralSpanSamples.push(tracked.span);
    }
    if (this.neutralXSamples.length > 60) {
      this.neutralXSamples.shift();
      this.neutralYSamples.shift();
    }
    if (this.neutralSpanSamples.length > 60) {
      this.neutralSpanSamples.shift();
    }
  }

  _getArmRelativeHeight(inputState) {
    const lm = inputState?.poseLandmarks;
    if (!lm) return null;
    const body = inputState?.body;
    let shoulderY = body?.shoulderMid?.y ?? null;
    if (shoulderY === null) {
      const ls = lm[POSE_LM.LEFT_SHOULDER];
      const rs = lm[POSE_LM.RIGHT_SHOULDER];
      if (ls && rs && (ls.visibility ?? 1) >= 0.35 && (rs.visibility ?? 1) >= 0.35) {
        shoulderY = (ls.y + rs.y) * 0.5;
      }
    }
    if (shoulderY === null) return null;

    const pickAvgY = (idxA, idxB) => {
      const a = lm[idxA];
      const b = lm[idxB];
      const vals = [];
      if (a && (a.visibility ?? 1) >= 0.35) vals.push(a.y);
      if (b && (b.visibility ?? 1) >= 0.35) vals.push(b.y);
      if (vals.length === 0) return null;
      return vals.reduce((s, v) => s + v, 0) / vals.length;
    };

    const wristY = pickAvgY(POSE_LM.LEFT_WRIST, POSE_LM.RIGHT_WRIST);
    const elbowY = pickAvgY(POSE_LM.LEFT_ELBOW, POSE_LM.RIGHT_ELBOW);
    let weightedArmY = null;
    if (wristY !== null && elbowY !== null) {
      weightedArmY = wristY * 0.65 + elbowY * 0.35;
    } else if (wristY !== null) {
      weightedArmY = wristY;
    } else if (elbowY !== null) {
      weightedArmY = elbowY;
    }
    if (weightedArmY === null) return null;

    // 腕が上に上がるほどプラス値
    return (shoulderY - weightedArmY) / Math.max(80, this.neutralSpan);
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      if (this.craftCfg.flapFlight) {
        return 'マウス左右で旋回、クリック長押し／Spaceで羽ばたき上昇！';
      }
      if (this.craftCfg.id === 'paper') {
        return '紙ひこうき：左右は少し大きめ（1.3倍）に動かして飛びましょう！';
      }
      return 'マウスを上下左右に動かして空を飛びましょう！';
    }
    if (this.craftCfg.flapFlight) {
      return '左右は体を傾けて旋回、両腕をパタパタ上下に振って上昇します！';
    }
    if (this.craftCfg.id === 'paper') {
      return '紙ひこうき：左右へ少し大きく（1.3倍）重心移動して飛びましょう！';
    }
    return '楽に座った姿勢で準備しましょう（体を上下左右に少し動かすだけでOK）';
  }

  _ensureNeutral(viewport) {
    if (this.neutralX === null && this.neutralXSamples.length > 0) {
      this.neutralX = median(this.neutralXSamples);
      this.neutralY = median(this.neutralYSamples);
      if (this.neutralSpanSamples.length > 0) {
        this.neutralSpan = clamp(median(this.neutralSpanSamples), 90, viewport.width * 0.5);
      }
    }
  }

  _spawnParticles(x, y, colors, count = 18, speedBase = 150) {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = speedBase + Math.random() * 170;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        age: 0,
        life: 0.55 + Math.random() * 0.25
      });
    }
  }

  _addFloatingText(x, y, text, subText = '', isGold = false, isPenalty = false) {
    this.floatingTexts.push({
      x,
      y,
      vy: -56,
      text,
      subText,
      isGold,
      isPenalty,
      age: 0,
      life: 0.9
    });
  }

  update(dt, inputState, viewport) {
    this.elapsed += dt;
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    this._updateEffects(dt);

    if (this.state === 'finished') {
      this.finishTimer += dt;
      this.speed = Math.max(8, this.speed - dt * 16);
      this.distance += this.speed * dt;
      if (this.finishTimer >= 1.4) {
        this.onGameOver({ playFanfare: false });
      }
      return;
    }

    this.flightTime += dt;
    this.flapCooldown = Math.max(0, this.flapCooldown - dt);
    this.flapVisualTimer = Math.max(0, this.flapVisualTimer - dt);
    this._ensureNeutral(viewport);

    // 入力更新（機種ごとの操作感度・羽ばたきモード対応）
    const rangeX = Math.max(58, this.neutralSpan * 0.34) * this.craftCfg.rangeXMul;
    const rangeY = Math.max(36, this.neutralSpan * 0.22) * this.craftCfg.rangeYMul;

    if (inputState?.isDebugMouse) {
      const px = inputState.pointer?.x ?? viewport.width * 0.5;
      const py = inputState.pointer?.y ?? viewport.height * 0.5;
      this.targetX = clamp(((px / viewport.width - 0.5) * 2.1) / this.craftCfg.rangeXMul, -0.88, 0.88);
      if (this.craftCfg.flapFlight) {
        const isFlapping = Boolean(inputState.pointer?.isDown || this.debugFlapKeyDown);
        if (isFlapping) {
          this.birdAlt += 0.88 * dt;
          this.flapVisualTimer = 0.25;
          if (this.flapCooldown <= 0) {
            this.flapCount += 1;
            this.flapCooldown = 0.28;
          }
        } else {
          this.birdAlt -= 0.28 * dt;
        }
        this.birdAlt = clamp(this.birdAlt, -0.78, 0.84);
        this.targetY = this.birdAlt;
      } else {
        this.targetY = clamp(((0.52 - py / viewport.height) * 2.1) / this.craftCfg.rangeYMul, -0.78, 0.82);
      }
      this.lastNormInput = { x: this.targetX, y: this.targetY, detected: true };
    } else {
      const tracked = this._getTrackedBodyPoint(inputState);
      if (tracked) {
        if (this.neutralX === null) {
          this.neutralX = tracked.x;
          this.neutralY = tracked.y;
          if (tracked.span && tracked.span > 40) {
            this.neutralSpan = clamp(tracked.span, 90, viewport.width * 0.5);
          }
        }
        const nx = (tracked.x - this.neutralX) / rangeX;
        this.targetX = clamp(nx, -0.88, 0.88);

        if (this.craftCfg.flapFlight) {
          const armRelY = this._getArmRelativeHeight(inputState);
          let gravity = -0.28;
          if (armRelY !== null) {
            if (armRelY > 0.22) {
              gravity = -0.1; // 腕を高めに保つとゆっくり滑空
            }
            if (this.prevArmRelY !== null) {
              const rawVel = (armRelY - this.prevArmRelY) / Math.max(0.016, dt);
              this.smoothedArmVel += (rawVel - this.smoothedArmVel) * Math.min(1, dt * 14);
              const absVel = Math.abs(this.smoothedArmVel);
              if (absVel > 0.38) {
                const climb = clamp(absVel * 0.56, 0.28, 1.05);
                this.birdAlt += climb * dt;
                this.flapVisualTimer = 0.28;
                const dir = this.smoothedArmVel > 0 ? 1 : -1;
                if (dir !== this.prevFlapDir && this.flapCooldown <= 0) {
                  this.prevFlapDir = dir;
                  this.flapCount += 1;
                  this.flapCooldown = 0.22;
                  const planePos = this._getPlaneScreenPos(viewport);
                  this._spawnParticles(
                    planePos.sx,
                    planePos.sy + 12,
                    ['#e0f2fe', '#7dd3fc', '#ffffff'],
                    5,
                    60
                  );
                }
              }
            }
            this.prevArmRelY = armRelY;
          } else {
            this.prevArmRelY = null;
          }
          this.birdAlt = clamp(this.birdAlt + gravity * dt, -0.78, 0.84);
          this.targetY = this.birdAlt;
        } else {
          const ny = (this.neutralY - tracked.y) / rangeY; // 上に上がるとプラス（上昇）
          this.targetY = clamp(ny, -0.78, 0.84);
        }
        this.lastNormInput = { x: this.targetX, y: this.targetY, detected: true };
      } else {
        this.prevArmRelY = null;
        this.lastNormInput.detected = false;
      }
    }

    // 滑らかな飛行追従
    const follow = 1 - Math.exp(-7.5 * dt);
    const prevX = this.playerX;
    const prevY = this.playerY;
    this.playerX += (this.targetX - this.playerX) * follow;
    this.playerY += (this.targetY - this.playerY) * follow;
    const vx = (this.playerX - prevX) / Math.max(0.001, dt);
    const vy = (this.playerY - prevY) / Math.max(0.001, dt);
    this.roll = lerp(this.roll, clamp(vx * 0.28, -0.58, 0.58), Math.min(1, dt * 10));
    this.pitch = lerp(this.pitch, clamp(vy * 0.24, -0.35, 0.35), Math.min(1, dt * 10));

    // スピード制御（リング加速・障害物減速）
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);

    let targetSpeed = this.course.baseSpeed;
    if (this.slowTimer > 0) {
      targetSpeed = this.course.baseSpeed * 0.62;
    } else if (this.boostTimer > 0) {
      const comboBoost = Math.min(6, this.combo * 1.4);
      targetSpeed = Math.min(this.course.boostMaxSpeed + 4, this.course.baseSpeed + 11 + comboBoost);
    }
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 4.5);

    const prevDist = this.distance;
    this.distance += this.speed * dt;

    // 飛行機雲履歴
    if (this.boostTimer > 0) {
      this.contrail.push({ x: this.playerX, y: this.playerY, age: 0 });
      if (this.contrail.length > 18) this.contrail.shift();
    }
    for (let i = this.contrail.length - 1; i >= 0; i -= 1) {
      this.contrail[i].age += dt;
      if (this.contrail[i].age > 0.5) this.contrail.splice(i, 1);
    }

    // 風景ループ
    const dz = this.speed * dt;
    for (const tr of this.trees) {
      tr.z -= dz;
      if (tr.z < 2) {
        tr.z += 210;
        tr.x = tr.side * (1.2 + Math.random() * 2.6);
      }
    }
    for (const cl of this.clouds) {
      cl.z -= dz * 0.65;
      if (cl.z < 2) {
        cl.z += 210;
        cl.x = (Math.random() - 0.5) * 6.5;
      }
    }

    // オブジェクト通過判定
    const planeDist = 3.2;
    const hitZ = this.distance + planeDist;
    const prevHitZ = prevDist + planeDist;
    const { sx, sy } = this._getPlaneScreenPos(viewport);

    for (const obj of this.objects) {
      if (obj.resolved) continue;
      if (obj.kind === 'goal') {
        if (hitZ >= obj.z) {
          obj.resolved = true;
          this._finishCourse(viewport);
        }
        continue;
      }

      if (prevHitZ <= obj.z && hitZ >= obj.z) {
        obj.resolved = true;
        const d = Math.hypot(this.playerX - obj.x, this.playerY - obj.y);
        if (obj.kind === 'blue_ring' || obj.kind === 'gold_ring') {
          if (d <= obj.radius * 1.48) {
            const isGold = obj.kind === 'gold_ring';
            this.combo += 1;
            this.maxCombo = Math.max(this.maxCombo, this.combo);
            const points = isGold ? 50 : 20;
            this.score += points;
            if (isGold) this.goldRingCount += 1;
            else this.blueRingCount += 1;
            this.boostTimer = Math.max(this.boostTimer, isGold ? 3.2 : 2.3);

            this.onScoreChange(this.score);
            this.audioManager.playRingBoost(isGold, this.combo);
            if (isGold) {
              this.onScorePopup({
                text: `+${points}!`,
                subText: '金色リング スピードアップ！',
                isGold: true
              });
            }
            this._addFloatingText(
              sx,
              sy - 54,
              `+${points}!`,
              this.combo >= 2 ? `${this.combo}連続加速！` : '加速！',
              isGold,
              false
            );
            this._spawnParticles(
              sx,
              sy,
              isGold ? ['#fde047', '#f59e0b', '#ffffff'] : ['#38bdf8', '#7dd3fc', '#ffffff'],
              isGold ? 24 : 14
            );
          } else {
            this.combo = 0;
          }
        } else {
          // 障害物（気球 / 雷雲）
          if (d <= obj.radius * 0.82) {
            this.combo = 0;
            this.obstacleHitCount += 1;
            this.score = Math.max(0, this.score - 10);
            this.slowTimer = 1.15;
            this.boostTimer = 0;
            this.shakeTimer = 0.28;

            this.onScoreChange(this.score);
            this.audioManager.playPenaltyBuzzer();
            this.onScorePopup({
              text: '−10…',
              subText: obj.kind === 'storm' ? '雷雲にぶつかった！' : '気球にぶつかった！',
              isPenalty: true
            });
            this._addFloatingText(sx, sy - 50, '−10', '減速…', false, true);
            this._spawnParticles(sx, sy, ['#fca5a5', '#ef4444', '#ffffff'], 12, 130);
          }
        }
      }
    }
  }

  _finishCourse(viewport) {
    this.state = 'finished';
    this.finishTimer = 0;

    const ringTotal = this.blueRingCount + this.goldRingCount;
    const clearBonus = 50 + Math.min(50, ringTotal * 4);
    this.clearBonus = clearBonus;
    this.score += clearBonus;
    this.onScoreChange(this.score);
    this.audioManager.playFinishFanfare();
    this.onScorePopup({
      text: `🏁 ゴール！ +${clearBonus}`,
      subText: `クリアタイム ${this.flightTime.toFixed(1)}秒`,
      isGold: true
    });
    this._spawnParticles(
      viewport.width * 0.5,
      viewport.height * 0.42,
      ['#fde047', '#38bdf8', '#34d399', '#f97316', '#ffffff'],
      36,
      200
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

    for (const sl of this.speedLines) {
      sl.dist += sl.speed * dt * (this.boostTimer > 0 ? 1.5 : 0.6);
      if (sl.dist > 1.25) {
        sl.dist = 0.25 + Math.random() * 0.15;
        sl.angle = Math.random() * Math.PI * 2;
      }
    }
  }

  _getPlaneScreenPos(viewport) {
    const { width: W, height: H } = viewport;
    const horizonY = H * 0.46;
    const sx = W * 0.5 + this.playerX * (W * 0.34);
    const sy = horizonY + H * 0.12 - this.playerY * (H * 0.28);
    return { sx, sy };
  }

  _project(wx, wy, relZ, viewport) {
    const { width: W, height: H } = viewport;
    const horizonY = H * 0.46;
    const focal = 15;
    const depth = Math.max(0.5, relZ + focal);
    const scale = focal / depth;
    const camX = this.playerX * 0.55;
    const camY = this.playerY * 0.42;
    const sx = W * 0.5 + (wx - camX) * (W * 0.46) * scale;
    const sy = horizonY - (wy - camY) * (H * 0.42) * scale;
    return { sx, sy, scale };
  }

  renderCountdownOverlay(ctx, inputState, viewport) {
    this._renderEnvironment(ctx, viewport);
    this._renderPlane(ctx, viewport);
    this._renderCameraWipe(ctx, inputState, viewport);
  }

  render(ctx, inputState, viewport) {
    ctx.save();
    if (this.shakeTimer > 0) {
      const amp = 9 * (this.shakeTimer / 0.28);
      ctx.translate((Math.random() - 0.5) * amp * 2, (Math.random() - 0.5) * amp * 2);
    }

    // 1. 自然風景（空・山・渓谷・川・雲・木）
    this._renderEnvironment(ctx, viewport);

    // 2. リング・障害物・ゴールゲート（奥から手前へ Z ソート）
    this._renderObjects(ctx, viewport);

    // 3. 飛行機雲 & 自機
    this._renderContrail(ctx, viewport);
    this._renderPlane(ctx, viewport);

    // 4. ブースト風切り線
    if (this.boostTimer > 0) {
      this._renderSpeedLines(ctx, viewport);
    }

    // 5. パーティクル・フローティング得点
    this._renderEffects(ctx);

    // 6. 上部進捗バー & スピード表示
    this._renderProgressBar(ctx, viewport);

    // 7. 左下カメラ小窓ワイプ＋姿勢インジケーター
    this._renderCameraWipe(ctx, inputState, viewport);

    // 8. ゴール演出
    if (this.state === 'finished') {
      this._renderGoalBanner(ctx, viewport);
    }

    ctx.restore();
  }

  _renderEnvironment(ctx, viewport) {
    const { width: W, height: H } = viewport;
    const prog = clamp(this.distance / this.course.length, 0, 1);
    const horizonY = H * 0.46;

    // 空グラデーション（高原の青空 → 爽やかな昼 → 夕焼けゴール）
    const skyTop = prog < 0.65
      ? lerpColor('#0284c7', '#0ea5e9', prog / 0.65)
      : lerpColor('#0ea5e9', '#ea580c', (prog - 0.65) / 0.35);
    const skyBottom = prog < 0.65
      ? lerpColor('#bae6fd', '#e0f2fe', prog / 0.65)
      : lerpColor('#e0f2fe', '#fef08a', (prog - 0.65) / 0.35);

    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 40);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(1, skyBottom);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, horizonY + 40);

    // 太陽
    const sunX = W * 0.72 - this.playerX * 36;
    const sunY = lerp(horizonY * 0.38, horizonY * 0.85, prog);
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 120);
    sunGlow.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
    sunGlow.addColorStop(0.35, 'rgba(254, 240, 138, 0.45)');
    sunGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 120, 0, Math.PI * 2);
    ctx.fill();

    // 遠景の山並み（2層パララックス）
    this._renderMountainLayer(
      ctx,
      W,
      horizonY + 8,
      H * 0.22,
      lerpColor('#475569', '#64748b', prog),
      -this.playerX * 38,
      0.0045
    );
    this._renderMountainLayer(
      ctx,
      W,
      horizonY + 26,
      H * 0.14,
      lerpColor('#15803d', '#0f766e', prog),
      -this.playerX * 72,
      0.0068
    );

    // 雲
    for (const cl of this.clouds) {
      const p = this._project(cl.x, cl.y, cl.z, viewport);
      if (p.scale < 0.05 || p.sx < -200 || p.sx > W + 200) continue;
      const r = 42 * cl.scale * p.scale;
      ctx.save();
      ctx.globalAlpha = Math.min(0.82, p.scale * 1.4);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.arc(p.sx - r * 0.78, p.sy + r * 0.2, r * 0.72, 0, Math.PI * 2);
      ctx.arc(p.sx + r * 0.78, p.sy + r * 0.2, r * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 谷底の草原
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    groundGrad.addColorStop(0, '#166534');
    groundGrad.addColorStop(0.5, '#16a34a');
    groundGrad.addColorStop(1, '#22c55e');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    // スピード帯（芝生ライン）
    const stripePhase = (this.distance * 0.12) % 1;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let i = 0; i < 8; i += 1) {
      const t0 = (i + stripePhase) / 8;
      const t1 = Math.min(1, t0 + 0.05);
      const y0 = horizonY + Math.pow(t0, 2.2) * (H - horizonY);
      const y1 = horizonY + Math.pow(t1, 2.2) * (H - horizonY);
      ctx.fillRect(0, y0, W, Math.max(1, y1 - y0));
    }

    // 中央を流れる川
    const riverTopX = W * 0.5 - this.playerX * 85;
    const riverBotX = W * 0.5 - this.playerX * 220;
    const riverGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    riverGrad.addColorStop(0, '#38bdf8');
    riverGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = riverGrad;
    ctx.beginPath();
    ctx.moveTo(riverTopX - 24, horizonY);
    ctx.lineTo(riverTopX + 24, horizonY);
    ctx.lineTo(riverBotX + W * 0.24, H);
    ctx.lineTo(riverBotX - W * 0.24, H);
    ctx.closePath();
    ctx.fill();

    // 渓谷の木々（奥から手前へ）
    const sortedTrees = [...this.trees].sort((a, b) => b.z - a.z);
    for (const tr of sortedTrees) {
      const p = this._project(tr.x, tr.y, tr.z, viewport);
      if (p.scale < 0.04 || p.sx < -120 || p.sx > W + 120) continue;
      const h = 110 * tr.scale * p.scale;
      const w = 52 * tr.scale * p.scale;
      ctx.fillStyle = tr.hue;
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - h);
      ctx.lineTo(p.sx - w * 0.5, p.sy);
      ctx.lineTo(p.sx + w * 0.5, p.sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  _renderMountainLayer(ctx, W, baseY, peakH, color, shiftX, freq) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, baseY + 60);
    for (let x = 0; x <= W + 40; x += 28) {
      const sx = x - shiftX;
      const h =
        (Math.sin(sx * freq) * 0.5 + 0.5) * peakH * 0.65 +
        (Math.cos(sx * freq * 1.9 + 1.2) * 0.5 + 0.5) * peakH * 0.35;
      ctx.lineTo(x, baseY - h);
    }
    ctx.lineTo(W, baseY + 60);
    ctx.closePath();
    ctx.fill();
  }

  _renderObjects(ctx, viewport) {
    const visible = this.objects
      .map((obj) => ({ obj, relZ: obj.z - this.distance }))
      .filter((item) => item.relZ > 0.5 && item.relZ < 175)
      .sort((a, b) => b.relZ - a.relZ);

    for (const { obj, relZ } of visible) {
      const p = this._project(obj.x, obj.y, relZ, viewport);
      const alpha = clamp(1 - (relZ - 140) / 35, 0, 1);

      ctx.save();
      ctx.globalAlpha = obj.resolved && obj.kind !== 'goal' ? alpha * 0.25 : alpha;

      if (obj.kind === 'blue_ring' || obj.kind === 'gold_ring') {
        const isGold = obj.kind === 'gold_ring';
        const r = Math.min(viewport.width * 0.45, obj.radius * viewport.height * 0.85 * p.scale);
        ctx.strokeStyle = isGold ? '#facc15' : '#38bdf8';
        ctx.lineWidth = Math.max(4, 18 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, 5 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.stroke();

        if (r > 24 && !obj.resolved) {
          ctx.font = `900 ${Math.max(12, Math.round(r * 0.34))}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isGold ? '#fef08a' : '#e0f2fe';
          ctx.fillText(isGold ? '+50' : '+20', p.sx, p.sy - r - 12 * p.scale);
        }
      } else if (obj.kind === 'balloon') {
        const r = Math.min(130, obj.radius * viewport.height * 0.72 * p.scale);
        // 気球カゴ
        ctx.fillStyle = '#78350f';
        ctx.fillRect(p.sx - r * 0.28, p.sy + r * 0.9, r * 0.56, r * 0.36);
        // 気球本体
        ctx.fillStyle = obj.color || '#ef4444';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, 4 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // 注意マーク
        if (r > 18) {
          ctx.font = `${Math.round(r * 0.95)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🎈', p.sx, p.sy + 2);
        }
      } else if (obj.kind === 'storm') {
        const r = Math.min(140, obj.radius * viewport.height * 0.72 * p.scale);
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r * 0.85, 0, Math.PI * 2);
        ctx.arc(p.sx - r * 0.7, p.sy + r * 0.2, r * 0.65, 0, Math.PI * 2);
        ctx.arc(p.sx + r * 0.7, p.sy + r * 0.2, r * 0.65, 0, Math.PI * 2);
        ctx.fill();
        if (r > 16) {
          ctx.font = `${Math.round(r * 1.05)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚡', p.sx, p.sy + r * 0.22);
        }
      } else if (obj.kind === 'goal') {
        const archW = Math.min(viewport.width * 0.8, 720 * p.scale);
        const archH = Math.min(viewport.height * 0.6, 360 * p.scale);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = Math.max(8, 28 * p.scale);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy + archH * 0.3, archW * 0.5, Math.PI, 0);
        ctx.stroke();

        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = Math.max(3, 12 * p.scale);
        ctx.setLineDash([16, 12]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (archW > 90) {
          ctx.font = `900 ${Math.max(18, Math.round(52 * p.scale))}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#991b1b';
          ctx.lineWidth = Math.max(3, 8 * p.scale);
          ctx.strokeText('🏁 ゴール！', p.sx, p.sy - archH * 0.26);
          ctx.fillText('🏁 ゴール！', p.sx, p.sy - archH * 0.26);
        }
      }

      ctx.restore();
    }
  }

  _renderContrail(ctx, viewport) {
    if (this.contrail.length < 2) return;
    const { width: W, height: H } = viewport;
    const horizonY = H * 0.46;

    ctx.save();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      this.contrail.forEach((pt, idx) => {
        const px = W * 0.5 + pt.x * (W * 0.34) + side * 52;
        const py = horizonY + H * 0.12 - pt.y * (H * 0.28) + pt.age * 70;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderPlane(ctx, viewport) {
    const { sx, sy } = this._getPlaneScreenPos(viewport);
    const craft = this.settings.craft || 'glider';

    ctx.save();
    ctx.translate(sx, sy + Math.sin(this.elapsed * 4.5) * 3.5);
    ctx.rotate(this.roll);
    ctx.scale(1, 1 - Math.abs(this.pitch) * 0.15);

    // ブーストオーラ
    if (this.boostTimer > 0) {
      const aura = ctx.createRadialGradient(0, 0, 12, 0, 0, 88);
      aura.addColorStop(0, 'rgba(250, 204, 21, 0.45)');
      aura.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 88, 0, Math.PI * 2);
      ctx.fill();
    }

    if (craft === 'paper') {
      // 紙ひこうき
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(-76, 16);
      ctx.lineTo(-14, 12);
      ctx.lineTo(0, 26);
      ctx.lineTo(14, 12);
      ctx.lineTo(76, 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (craft === 'bird') {
      // あおどり（羽ばたき中は力強く上下、滑空時はゆったり翼を広げる）
      const isFlapActive = this.flapVisualTimer > 0 || this.boostTimer > 0;
      const flap = isFlapActive
        ? Math.sin(this.elapsed * (this.boostTimer > 0 ? 18 : 16)) * 26
        : Math.sin(this.elapsed * 3.8) * 5;
      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.quadraticCurveTo(-48, -22 - flap, -84, 8 - flap);
      ctx.quadraticCurveTo(-42, 10, -14, 14);
      ctx.lineTo(14, 14);
      ctx.quadraticCurveTo(42, 10, 84, 8 - flap);
      ctx.quadraticCurveTo(48, -22 - flap, 0, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, -2, 18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // グライダー（既定）
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-88, 2);
      ctx.lineTo(0, -12);
      ctx.lineTo(88, 2);
      ctx.lineTo(80, 14);
      ctx.lineTo(0, 6);
      ctx.lineTo(-80, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 胴体と尾翼
      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-22, -26);
      ctx.lineTo(22, -26);
      ctx.lineTo(16, -16);
      ctx.lineTo(-16, -16);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  _renderSpeedLines(ctx, viewport) {
    const cx = viewport.width * 0.5;
    const cy = viewport.height * 0.46;
    const maxR = Math.hypot(cx, cy);

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const sl of this.speedLines) {
      const r0 = sl.dist * maxR;
      const r1 = r0 + sl.len;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(sl.angle) * r0, cy + Math.sin(sl.angle) * r0);
      ctx.lineTo(cx + Math.cos(sl.angle) * r1, cy + Math.sin(sl.angle) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderProgressBar(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const barW = Math.min(460, W - 120);
    const barH = 18;
    const barX = (W - barW) * 0.5;
    const barY = topHudHeight + 12;
    const prog = clamp(this.distance / this.course.length, 0, 1);

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    drawRoundRect(ctx, barX - 18, barY - 12, barW + 36, 48, 24);
    ctx.fill();

    // トラック
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    drawRoundRect(ctx, barX, barY + 4, barW, barH - 4, 7);
    ctx.fill();

    // 進行塗り
    ctx.fillStyle = this.boostTimer > 0 ? '#facc15' : '#38bdf8';
    ctx.beginPath();
    drawRoundRect(ctx, barX, barY + 4, Math.max(12, barW * prog), barH - 4, 7);
    ctx.fill();

    // 自機アイコン
    ctx.font = '20px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.craftCfg.icon || '✈️', barX + barW * prog, barY + 11);

    // ゴール旗
    ctx.fillText('🏁', barX + barW + 4, barY + 11);

    // サブ表示（スピード状態）
    ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = this.boostTimer > 0 ? '#fde047' : this.slowTimer > 0 ? '#fca5a5' : '#e2e8f0';
    const basePrompt = this.craftCfg.flapFlight
      ? `両腕パタパタで上昇！（羽ばたき ${this.flapCount}回）`
      : this.craftCfg.id === 'paper'
        ? '左右にしっかり重心移動してリングへ！'
        : '高度・左右を合わせてリングへ！';
    const statusText = this.boostTimer > 0
      ? `⚡ スピードアップ中！ ${Math.round(this.speed * 4)}km/h`
      : this.slowTimer > 0
        ? '減速中…体勢を立て直そう'
        : `${basePrompt} (${Math.round(this.speed * 4)}km/h)`;
    ctx.fillText(statusText, W * 0.5, barY + 28);

    ctx.restore();
  }

  _renderCameraWipe(ctx, inputState, viewport) {
    const wipeW = 164;
    const wipeH = 108;
    const wx = 18;
    const wy = viewport.height - wipeH - 18;

    ctx.save();
    // 枠と背景
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = this.lastNormInput.detected ? '#34d399' : '#f59e0b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    drawRoundRect(ctx, wx, wy, wipeW, wipeH, 16);
    ctx.fill();
    ctx.stroke();

    // カメラ映像を角丸クリップして鏡像描画
    const video = inputState?.videoElement;
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      ctx.save();
      ctx.beginPath();
      drawRoundRect(ctx, wx + 2, wy + 2, wipeW - 4, wipeH - 4, 14);
      ctx.clip();
      ctx.translate(wx + wipeW, wy);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, wipeW, wipeH);
      ctx.restore();
    }

    // 基準十字
    const cx = wx + wipeW * 0.5;
    const cy = wy + wipeH * 0.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 28, cy);
    ctx.lineTo(cx + 28, cy);
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx, cy + 22);
    ctx.stroke();

    // 現在の動きドット
    const dx = this.playerX * 42;
    const dy = -this.playerY * 32;
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // ラベル
    ctx.font = '800 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = inputState?.isDebugMouse ? 'マウス操作' : this.lastNormInput.detected ? '姿勢ガイド' : '体を見せてね';
    ctx.fillText(label, cx, wy + wipeH - 12);

    ctx.restore();
  }

  _renderGoalBanner(ctx, viewport) {
    const cx = viewport.width * 0.5;
    const cy = viewport.height * 0.44;
    const t = Math.min(1, this.finishTimer / 0.35);
    const scale = 0.7 + t * 0.3;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    ctx.fillStyle = 'rgba(250, 204, 21, 0.96)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    drawRoundRect(ctx, -200, -64, 400, 128, 30);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 44px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#451a03';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🏁 ゴール！', 0, -16);
    ctx.font = '900 24px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(`タイム ${this.flightTime.toFixed(1)}秒 / +${this.clearBonus}点`, 0, 30);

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
      ctx.font = `900 ${ft.isGold ? 42 : 34}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.isPenalty ? '#7f1d1d' : '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : ft.isPenalty ? '#fca5a5' : '#ffffff';
      ctx.fillText(ft.text, 0, 0);
      if (ft.subText) {
        ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeText(ft.subText, 0, 28);
        ctx.fillStyle = '#fef08a';
        ctx.fillText(ft.subText, 0, 28);
      }
      ctx.restore();
    }
  }

  getResult(aborted = false) {
    const breakdown = [
      { label: '機体', value: `${this.craftCfg.icon} ${this.craftCfg.label}`, color: '#38bdf8' },
      { label: 'クリアタイム', count: this.flightTime.toFixed(1), unit: '秒', color: '#0f766e' },
      { label: '青リング（+20点）', count: this.blueRingCount, unit: '個', color: '#0284c7' },
      { label: '金リング（+50点）', count: this.goldRingCount, unit: '個', color: '#f59e0b' },
      { label: '障害物接触（−10点）', count: this.obstacleHitCount, unit: '回', color: '#dc2626' },
      { label: '完走ボーナス', count: this.clearBonus, unit: '点', color: '#10b981' }
    ];
    if (this.craftCfg.flapFlight) {
      breakdown.push({ label: '羽ばたき回数', count: this.flapCount, unit: '回', color: '#0ea5e9' });
    }
    return {
      score: this.score,
      count: this.blueRingCount + this.goldRingCount,
      countLabel: 'くぐったリング',
      countUnit: '個',
      aborted,
      breakdown
    };
  }

  destroy() {
    if (this._listenersAttached) {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      this._listenersAttached = false;
    }
    this.particles = [];
    this.floatingTexts = [];
    this.contrail = [];
  }
}
