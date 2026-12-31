import { drawRoundRect } from '../core/handGestureUtils.js?v=1.0.13';
import {
  evaluateAgainstRef,
  getAgeGroupMeta,
  STABILOMETRY_CITATION,
  STABILOMETRY_REF
} from '../data/stabilometryReference.js?v=1.0.13';

const HISTORY_STORAGE_KEY = 'reha-motion-balance-history';
const MAX_HISTORY_ENTRIES = 20;
const DEG_TO_CM = 100 * (Math.PI / 180); // 保持高さ約100cm基準の目安換算（1° ≒ 1.745cm）
const CHI2_95_2DOF = 5.991;
const COUNTDOWN_SEC = 3;
const CALIBRATION_TAIL_SEC = 0.7;
const SENSOR_TIMEOUT_MS = 1200;
const LPF_ALPHA = 0.22;

const RANK_COLORS = {
  good: '#10b981',
  warn: '#f59e0b',
  alert: '#ea580c'
};

const RANK_BG = {
  good: 'rgba(16, 185, 129, 0.14)',
  warn: 'rgba(245, 158, 11, 0.18)',
  alert: 'rgba(234, 88, 12, 0.18)'
};

const HOLD_MODES = {
  horizontal: { id: 'horizontal', label: '水平持ち（お盆）', short: '水平持ち' },
  vertical: { id: 'vertical', label: 'おへそ・体幹当て（垂直）', short: '体幹垂直' }
};

const CONDITIONS = {
  eyes_open: { id: 'eyes_open', label: '開眼・両脚立位' },
  eyes_closed: { id: 'eyes_closed', label: '閉眼・両脚立位' },
  single_right: { id: 'single_right', label: '片脚立位（右）' },
  single_left: { id: 'single_left', label: '片脚立位（左）' },
  tandem: { id: 'tandem', label: 'つぎ足立位' }
};

function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTimestamp(d = new Date()) {
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatFileStamp(d = new Date()) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function getScreenAngle() {
  const angle =
    typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : typeof window.orientation === 'number'
        ? window.orientation
        : 0;
  return ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
}

/**
 * 端末座標 (ax, ay, az) を画面向き (0/90/180/270) に合わせて補正
 */
function rotateToScreen(ax, ay, az, screenAngle) {
  if (screenAngle === 90) {
    return { x: -ay, y: ax, z: az };
  }
  if (screenAngle === 270) {
    return { x: ay, y: -ax, z: az };
  }
  if (screenAngle === 180) {
    return { x: -ax, y: -ay, z: az };
  }
  return { x: ax, y: ay, z: az };
}

function vecNorm(v) {
  return Math.hypot(v.x, v.y, v.z);
}

function vecNormalize(v) {
  const m = vecNorm(v);
  if (m < 0.1) return null;
  return { x: v.x / m, y: v.y / m, z: v.z / m };
}

function vecDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vecSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vecScale(v, s) {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function vecCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}

function buildBasis(u0, holdMode) {
  const rightRaw = { x: 1, y: 0, z: 0 };
  let eR = vecSub(rightRaw, vecScale(u0, vecDot(rightRaw, u0)));
  if (vecNorm(eR) < 0.25) {
    // 万が一 X 軸が重力と平行な場合のフォールバック
    eR = vecSub({ x: 0, y: 1, z: 0 }, vecScale(u0, vecDot({ x: 0, y: 1, z: 0 }, u0)));
  }
  eR = vecNormalize(eR) || { x: 1, y: 0, z: 0 };

  const fwdRaw = holdMode === 'horizontal' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  let eF = vecSub(fwdRaw, vecScale(u0, vecDot(fwdRaw, u0)));
  eF = vecSub(eF, vecScale(eR, vecDot(eF, eR)));
  if (vecNorm(eF) < 0.2) {
    eF = vecCross(u0, eR);
  }
  eF = vecNormalize(eF) || (holdMode === 'horizontal' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 });

  // iOS Safari（負の重力）と Android/W3C（正の反力）の符号差を自動補正
  const refComp = holdMode === 'horizontal' ? u0.z : u0.y;
  const sign = refComp >= 0 ? -1 : 1;

  return { u0, eR, eF, sign };
}

function formatBiasDirection(meanMl, meanAp) {
  const mag = Math.hypot(meanMl, meanAp);
  if (mag < 0.35) return 'ほぼ中央';

  let hText = '';
  let vText = '';
  if (Math.abs(meanMl) >= 0.3) hText = meanMl > 0 ? '右' : '左';
  if (Math.abs(meanAp) >= 0.3) vText = meanAp > 0 ? '前' : '後ろ';

  const prefix = mag >= 1.2 ? '' : 'やや';
  if (hText && vText) return `${prefix}${hText}${vText}寄り`;
  return `${prefix}${hText || vText}寄り`;
}

function computeConvexHullArea(points) {
  if (!points || points.length < 3) return 0;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  if (hull.length < 3) return 0;

  let area2 = 0;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area2) * 0.5;
}

function analyzeSway(samples, durationSec) {
  const n = samples.length;
  const safeDur = Math.max(0.5, durationSec);
  if (n < 2) {
    return {
      sampleCount: n,
      durationSec: safeDur,
      pathDeg: 0,
      pathCm: 0,
      path60Cm: 0,
      velDegPerSec: 0,
      velCmPerSec: 0,
      mlRangeDeg: 0,
      apRangeDeg: 0,
      rectAreaDeg2: 0,
      rectAreaCm2: 0,
      envAreaCm2: 0,
      rmsAreaCm2: 0,
      pathPerArea: 0,
      meanMl: 0,
      meanAp: 0,
      biasMag: 0,
      biasDirectionLabel: 'データ不足',
      leftPct: 50,
      rightPct: 50,
      frontPct: 50,
      backPct: 50,
      ellipse: { a: 0, b: 0, angle: 0, areaDeg2: 0, areaCm2: 0 },
      stabilityScore: 0,
      rank: 'warn',
      advice: '有効なセンサーデータが十分に取得できませんでした。もう一度計測してください。'
    };
  }

  let pathDeg = 0;
  let minMl = Infinity;
  let maxMl = -Infinity;
  let minAp = Infinity;
  let maxAp = -Infinity;
  let sumMl = 0;
  let sumAp = 0;
  let rightCnt = 0;
  let frontCnt = 0;

  for (let i = 0; i < n; i += 1) {
    const s = samples[i];
    if (i > 0) {
      const prev = samples[i - 1];
      pathDeg += Math.hypot(s.ml - prev.ml, s.ap - prev.ap);
    }
    if (s.ml < minMl) minMl = s.ml;
    if (s.ml > maxMl) maxMl = s.ml;
    if (s.ap < minAp) minAp = s.ap;
    if (s.ap > maxAp) maxAp = s.ap;
    sumMl += s.ml;
    sumAp += s.ap;
    if (s.ml >= 0) rightCnt += 1;
    if (s.ap >= 0) frontCnt += 1;
  }

  const meanMl = sumMl / n;
  const meanAp = sumAp / n;
  const biasMag = Math.hypot(meanMl, meanAp);
  const mlRangeDeg = maxMl - minMl;
  const apRangeDeg = maxAp - minAp;
  const rectAreaDeg2 = mlRangeDeg * apRangeDeg;

  // 2×2 共分散行列から 95%信頼楕円を算出
  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = samples[i].ml - meanMl;
    const dy = samples[i].ap - meanAp;
    cxx += dx * dx;
    cyy += dy * dy;
    cxy += dx * dy;
  }
  const denom = Math.max(1, n - 1);
  cxx /= denom;
  cyy /= denom;
  cxy /= denom;

  const trace = cxx + cyy;
  const diff = cxx - cyy;
  const disc = Math.sqrt(Math.max(0, diff * diff + 4 * cxy * cxy));
  const lam1 = Math.max(0, (trace + disc) * 0.5);
  const lam2 = Math.max(0, (trace - disc) * 0.5);
  const semiA = Math.sqrt(CHI2_95_2DOF * lam1);
  const semiB = Math.sqrt(CHI2_95_2DOF * lam2);
  const angle = Math.abs(cxy) < 1e-9 && Math.abs(diff) < 1e-9 ? 0 : 0.5 * Math.atan2(2 * cxy, diff);
  const areaDeg2 = Math.PI * semiA * semiB;
  const areaCm2 = areaDeg2 * DEG_TO_CM * DEG_TO_CM;

  const velDegPerSec = pathDeg / safeDur;
  const pathCm = pathDeg * DEG_TO_CM;
  const velCmPerSec = velDegPerSec * DEG_TO_CM;
  const path60Cm = velCmPerSec * 60;
  const cmPoints = samples.map((s) => ({ x: s.ml * DEG_TO_CM, y: s.ap * DEG_TO_CM }));
  const envAreaCm2 = computeConvexHullArea(cmPoints);
  const rmsAreaCm2 = Math.PI * (cxx + cyy) * DEG_TO_CM * DEG_TO_CM;
  const rectAreaCm2 = rectAreaDeg2 * DEG_TO_CM * DEG_TO_CM;
  const pathPerArea = path60Cm / Math.max(0.05, envAreaCm2);
  const rightPct = Math.round((rightCnt / n) * 100);
  const leftPct = 100 - rightPct;
  const frontPct = Math.round((frontCnt / n) * 100);
  const backPct = 100 - frontPct;

  let rank = 'good';
  if (velDegPerSec >= 2.8 || areaDeg2 >= 16) rank = 'alert';
  else if (velDegPerSec >= 1.5 || areaDeg2 >= 6.5) rank = 'warn';

  // 分かりやすい目安スコア（0〜100）
  const stabilityScore = Math.round(clamp(100 - velDegPerSec * 14 - Math.sqrt(areaDeg2) * 5, 15, 99));

  const biasDirectionLabel = formatBiasDirection(meanMl, meanAp);
  const notes = [];
  if (rank === 'good') {
    notes.push('とても安定した立位保持です！');
  } else if (rank === 'warn') {
    notes.push('おおむね安定していますが、やや揺れが見られました。');
  } else {
    notes.push('揺れが大きめでした。安全を確保して、目線を一点に定めて試しましょう。');
  }

  if (apRangeDeg > mlRangeDeg * 1.35 && apRangeDeg >= 1.2) {
    notes.push('左右より前後の揺れが大きめです。');
  } else if (mlRangeDeg > apRangeDeg * 1.35 && mlRangeDeg >= 1.2) {
    notes.push('前後より左右の揺れが大きめです。');
  }
  if (biasMag >= 0.8) {
    notes.push(`全体として「${biasDirectionLabel}（${biasMag.toFixed(1)}°）」に偏っています。`);
  }

  return {
    sampleCount: n,
    durationSec: safeDur,
    pathDeg,
    pathCm,
    velDegPerSec,
    velCmPerSec,
    mlRangeDeg,
    apRangeDeg,
    rectAreaDeg2,
    rectAreaCm2,
    envAreaCm2,
    rmsAreaCm2,
    path60Cm,
    pathPerArea,
    meanMl,
    meanAp,
    biasMag,
    biasDirectionLabel,
    leftPct,
    rightPct,
    frontPct,
    backPct,
    ellipse: { a: semiA, b: semiB, angle, areaDeg2, areaCm2 },
    stabilityScore,
    rank,
    advice: notes.join(' ')
  };
}

/**
 * 前後軸（AP）専用の呼吸リズム軽減フィルタ（0.15〜0.42 Hz の明確な単一周期のみ）
 * - 左右軸（ML）は一切変更しない
 * - 規則的な周期ピークが目立つときだけ 0.85 倍で差し引き、過剰補正を防ぐ
 */
function applyRespiratoryFilter(samples) {
  const noOp = {
    samples,
    meta: { applied: false, freqHz: 0, breathsPerMin: 0, ampDeg: 0 }
  };
  const n = samples?.length || 0;
  if (n < 60) return noOp;
  const totalDur = (samples[n - 1].t ?? 0) - (samples[0].t ?? 0);
  if (totalDur < 10) return noOp;

  let meanAp = 0;
  for (let i = 0; i < n; i += 1) meanAp += samples[i].ap;
  meanAp /= n;

  const y = new Array(n);
  let totalVar = 0;
  for (let i = 0; i < n; i += 1) {
    const d = samples[i].ap - meanAp;
    y[i] = d;
    totalVar += d * d;
  }
  totalVar /= n;
  if (totalVar < 0.005) return noOp;

  // 0.15〜0.42 Hz（9〜25 回/分）を 0.005 Hz 刻みで最小二乗スキャン
  let bestFreq = 0;
  let bestA = 0;
  let bestB = 0;
  let bestE = 0;
  let sumE = 0;
  let freqCount = 0;

  for (let f = 0.15; f <= 0.4201; f += 0.005) {
    const w = Math.PI * 2 * f;
    let sc = 0;
    let ss = 0;
    for (let i = 0; i < n; i += 1) {
      const ang = w * samples[i].t;
      sc += y[i] * Math.cos(ang);
      ss += y[i] * Math.sin(ang);
    }
    const a = (2 * sc) / n;
    const b = (2 * ss) / n;
    const energy = 0.5 * (a * a + b * b);
    sumE += energy;
    freqCount += 1;
    if (energy > bestE) {
      bestE = energy;
      bestFreq = f;
      bestA = a;
      bestB = b;
    }
  }

  const avgBandE = sumE / Math.max(1, freqCount);
  const bestAmp = Math.hypot(bestA, bestB);
  const prominence = bestE / Math.max(1e-6, avgBandE);
  const varianceShare = bestE / Math.max(1e-6, totalVar);

  if (bestAmp < 0.12 || prominence < 2.2 || varianceShare < 0.12) {
    return noOp;
  }

  const bestW = Math.PI * 2 * bestFreq;
  const gain = 0.85;
  const filtered = samples.map((s) => {
    const ang = bestW * s.t;
    const respWave = bestA * Math.cos(ang) + bestB * Math.sin(ang);
    return {
      t: s.t,
      ml: s.ml,
      ap: s.ap - gain * respWave
    };
  });

  return {
    samples: filtered,
    meta: {
      applied: true,
      freqHz: bestFreq,
      breathsPerMin: Math.round(bestFreq * 60),
      ampDeg: bestAmp
    }
  };
}

/**
 * 重心バランス計測ツール（iPad ジャイロ・加速度センサー）
 * - 水平持ち（お盆）とおへそ・体幹当て垂直持ちの両方に対応（重力ベクトル基準でジンバルロック回避）
 * - 単回計測／開眼・閉眼比較（ロンベルグ比目安）、検査モード／水準器練習モード
 * - 呼吸補正ON/OFF（前後軸ピーク自動軽減・補正前後の波形比較）、結果リセット＆履歴クリア
 * - localStorage 履歴保存＆前回比較、PNG レポート保存、PC サンプル試用モード
 */
export class BalanceChecker {
  constructor({
    canvasElement,
    metricsListElement,
    biasBarsElement,
    adviceElement,
    historyBoxElement,
    conditionSelectElement,
    ageSelectElement,
    startButton,
    cancelButton,
    nextClosedButton,
    sampleButton,
    resetButton,
    saveButton,
    respFilterButton,
    statusOverlayElement,
    statusSpinnerElement,
    statusTextElement,
    statusDetailElement,
    statusActionsElement,
    sampleFallbackButton,
    retryButton,
    overlayCloseButton,
    audioManager
  }) {
    this.canvas = canvasElement;
    this.ctx = canvasElement.getContext('2d');
    this.metricsListEl = metricsListElement;
    this.biasBarsEl = biasBarsElement;
    this.adviceEl = adviceElement;
    this.historyBoxEl = historyBoxElement;
    this.conditionSelectEl = conditionSelectElement;
    this.ageSelectEl = ageSelectElement;

    this.startBtn = startButton;
    this.cancelBtn = cancelButton;
    this.nextClosedBtn = nextClosedButton;
    this.sampleBtn = sampleButton;
    this.resetBtn = resetButton;
    this.saveBtn = saveButton;
    this.respFilterBtn = respFilterButton;

    this.statusOverlayEl = statusOverlayElement;
    this.statusSpinnerEl = statusSpinnerElement;
    this.statusTextEl = statusTextElement;
    this.statusDetailEl = statusDetailElement;
    this.statusActionsEl = statusActionsElement;

    this.audioManager = audioManager;

    this.holdMode = 'horizontal'; // 'horizontal' | 'vertical'
    this.durationSec = 60; // 15 | 30 | 60（論文基準と同じ60秒を標準）
    this.mode = 'single'; // 'single' | 'romberg'
    this.displayMode = 'exam'; // 'exam' | 'practice'
    this.condition = 'eyes_open';
    this.ageGroup = '70-79';
    this.respFilterEnabled = false;

    this.phase = 'idle'; // 'idle' | 'countdown' | 'measuring' | 'result'
    this.rombergStep = 1; // 1: 開眼, 2: 閉眼
    this.isSampleMode = false;

    this.running = false;
    this.rafId = null;
    this.listenersAttached = false;
    this.viewport = { width: 640, height: 480 };

    // センサー管理
    this.sensorActive = false;
    this.motionReceived = false;
    this.orientationReceived = false;
    this.lastMotionTime = 0;
    this.sensorStartWaitTimer = 0;
    this.latestRawVec = null; // 画面座標系正規化重力ベクトル
    this.latestOri = null; // フォールバック orientation
    this.basis = null;
    this.oriBaseline = null;
    this.calibVecs = [];
    this.calibOris = [];
    this.filteredMl = 0;
    this.filteredAp = 0;
    this.pointerNudge = { ml: 0, ap: 0, active: false };

    // 計測バッファ＆タイマー
    this.phaseElapsed = 0;
    this.lastFrameMs = 0;
    this.lastTickInt = -1;
    this.currentSamples = [];
    this.liveTrail = [];
    this.resultSingle = null;
    this.resultRomberg = { open: null, closed: null };
    this.activeReportTimestamp = null;
    this.history = this._loadHistory();

    this._handleResize = this._handleResize.bind(this);
    this._handleMotion = this._handleMotion.bind(this);
    this._handleOrientation = this._handleOrientation.bind(this);
    this._handlePointerMove = this._handlePointerMove.bind(this);
    this._handlePointerLeave = this._handlePointerLeave.bind(this);
    this._tick = this._tick.bind(this);

    this._bindButtons({ sampleFallbackButton, retryButton, overlayCloseButton });
    this._syncControlsUI();
    this._renderIdlePanel();
  }

  _bindButtons({ sampleFallbackButton, retryButton, overlayCloseButton }) {
    this.startBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.rombergStep = 1;
      if (this.mode === 'romberg') {
        this.resultRomberg = { open: null, closed: null };
      }
      this.startMeasurement({ useSample: false });
    });

    this.cancelBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.cancelMeasurement();
    });

    this.nextClosedBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.rombergStep = 2;
      this.startMeasurement({ useSample: this.isSampleMode });
    });

    this.sampleBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      if (this.phase === 'result' && this.mode === 'romberg' && this.rombergStep === 1 && !this.resultRomberg.closed) {
        this.rombergStep = 2;
      } else {
        this.rombergStep = 1;
        this.resultRomberg = { open: null, closed: null };
      }
      this.startMeasurement({ useSample: true });
    });

    this.resetBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.resetResults();
    });

    this.saveBtn?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.saveReport();
    });

    // 履歴クリアボタン（動的生成のためイベント委譲で1回だけ登録）
    this.historyBoxEl?.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('[data-balance-clear-history]');
      if (!btn) return;
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this.clearHistory();
    });

    sampleFallbackButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this._hideOverlay();
      this.startMeasurement({ useSample: true });
    });

    retryButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this._hideOverlay();
      this.startMeasurement({ useSample: false });
    });

    overlayCloseButton?.addEventListener('click', () => {
      this.audioManager.unlock();
      this.audioManager.playUiTap();
      this._hideOverlay();
      this.cancelMeasurement();
    });
  }

  open() {
    this.running = true;
    this._attachListeners();
    this._handleResize();
    this._syncControlsUI();
    if (!this.rafId) {
      this.lastFrameMs = performance.now();
      this.rafId = window.requestAnimationFrame(this._tick);
    }
    this._renderHistoryCard();
  }

  stop() {
    this.running = false;
    this._detachSensorListeners();
    this._detachListeners();
    this._hideOverlay();
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.phase === 'countdown' || this.phase === 'measuring') {
      this.phase = 'idle';
      this._syncControlsUI();
    }
  }

  setHoldMode(mode) {
    if (!HOLD_MODES[mode]) return;
    this.holdMode = mode;
    this._renderHistoryCard();
    if (this.phase === 'idle') this._renderIdlePanel();
  }

  setDuration(sec) {
    const n = Number(sec);
    if (![15, 30, 60].includes(n)) return;
    this.durationSec = n;
    this._syncControlsUI();
  }

  setMode(mode) {
    if (mode !== 'single' && mode !== 'romberg') return;
    this.mode = mode;
    this.rombergStep = 1;
    this.resultRomberg = { open: null, closed: null };
    if (this.conditionSelectEl) {
      this.conditionSelectEl.disabled = mode === 'romberg';
    }
    this._syncControlsUI();
    this._renderHistoryCard();
    if (this.phase === 'idle') this._renderIdlePanel();
  }

  setDisplayMode(displayMode) {
    if (displayMode !== 'exam' && displayMode !== 'practice') return;
    this.displayMode = displayMode;
  }

  setCondition(conditionId) {
    if (!CONDITIONS[conditionId]) return;
    this.condition = conditionId;
    this._syncControlsUI();
    this._renderHistoryCard();
  }

  setRespFilter(enabled) {
    this.respFilterEnabled = Boolean(enabled);
    if (this.respFilterBtn) {
      this.respFilterBtn.setAttribute('aria-pressed', String(this.respFilterEnabled));
      this.respFilterBtn.classList.toggle('is-active', this.respFilterEnabled);
      this.respFilterBtn.textContent = this.respFilterEnabled ? '🫁 呼吸補正 ON' : '🫁 呼吸補正 OFF';
    }
    if (this.phase === 'result' && this._hasResultToShow()) {
      this._renderResultSidePanel();
    }
  }

  resetResults() {
    this._detachSensorListeners();
    this.resultSingle = null;
    this.resultRomberg = { open: null, closed: null };
    this.currentSamples = [];
    this.liveTrail = [];
    this.rombergStep = 1;
    this.phase = 'idle';
    this._syncControlsUI();
    this._renderIdlePanel();
  }

  clearHistory() {
    const ok = window.confirm('端末内に保存された重心バランスの履歴をすべて削除しますか？');
    if (!ok) return;
    this.history = [];
    try {
      window.localStorage?.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // 無視
    }
    this._renderHistoryCard();
  }

  _resolveRecord(record) {
    if (!record) return null;
    const rawSamples = record.rawSamples || record.samples || [];
    if (!this.respFilterEnabled) {
      return {
        ...record,
        rawSamples,
        samples: rawSamples,
        analysis: record.analysis || analyzeSway(rawSamples, record.durationSec),
        respMeta: { applied: false, freqHz: 0, breathsPerMin: 0, ampDeg: 0 }
      };
    }
    const res = applyRespiratoryFilter(rawSamples);
    return {
      ...record,
      rawSamples,
      samples: res.samples,
      analysis: analyzeSway(res.samples, record.durationSec),
      respMeta: res.meta
    };
  }

  setAgeGroup(ageGroupId) {
    if (!STABILOMETRY_REF[ageGroupId]) return;
    this.ageGroup = ageGroupId;
    if (this.ageSelectEl && this.ageSelectEl.value !== ageGroupId) {
      this.ageSelectEl.value = ageGroupId;
    }
    if (this.phase === 'result' && this._hasResultToShow()) {
      this._renderResultSidePanel();
    }
  }

  _getCurrentConditionId() {
    if (this.mode === 'romberg') {
      return this.rombergStep === 2 ? 'eyes_closed' : 'eyes_open';
    }
    return this.condition;
  }

  _attachListeners() {
    if (this.listenersAttached) return;
    window.addEventListener('resize', this._handleResize);
    window.addEventListener('orientationchange', this._handleResize);
    this.canvas?.addEventListener('pointermove', this._handlePointerMove);
    this.canvas?.addEventListener('pointerleave', this._handlePointerLeave);
    this.listenersAttached = true;
  }

  _detachListeners() {
    if (!this.listenersAttached) return;
    window.removeEventListener('resize', this._handleResize);
    window.removeEventListener('orientationchange', this._handleResize);
    this.canvas?.removeEventListener('pointermove', this._handlePointerMove);
    this.canvas?.removeEventListener('pointerleave', this._handlePointerLeave);
    this.listenersAttached = false;
  }

  _attachSensorListeners() {
    if (this.sensorActive) return;
    this.motionReceived = false;
    this.orientationReceived = false;
    this.latestRawVec = null;
    this.latestOri = null;
    window.addEventListener('devicemotion', this._handleMotion, true);
    window.addEventListener('deviceorientation', this._handleOrientation, true);
    this.sensorActive = true;
  }

  _detachSensorListeners() {
    if (!this.sensorActive) return;
    window.removeEventListener('devicemotion', this._handleMotion, true);
    window.removeEventListener('deviceorientation', this._handleOrientation, true);
    this.sensorActive = false;
  }

  _handleResize() {
    const parent = this.canvas?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const width = Math.max(240, Math.round(rect.width));
    const height = Math.max(200, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.viewport = { width, height };
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _handlePointerMove(event) {
    if (!this.isSampleMode || this.displayMode !== 'practice') return;
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    this.pointerNudge = {
      ml: clamp(nx * 4.5, -5.5, 5.5),
      ap: clamp(-ny * 4.5, -5.5, 5.5),
      active: true
    };
  }

  _handlePointerLeave() {
    this.pointerNudge.active = false;
  }

  _handleMotion(event) {
    const g = event.accelerationIncludingGravity;
    if (!g || g.x === null || g.y === null || g.z === null) return;
    const angle = getScreenAngle();
    const rotated = rotateToScreen(g.x, g.y, g.z, angle);
    const norm = vecNormalize(rotated);
    if (!norm) return;
    this.latestRawVec = norm;
    this.motionReceived = true;
    this.lastMotionTime = performance.now();
  }

  _handleOrientation(event) {
    if (event.beta === null || event.gamma === null) return;
    const angle = getScreenAngle();
    let ml = event.gamma;
    let ap = event.beta;
    if (angle === 90) {
      ml = event.beta;
      ap = -event.gamma;
    } else if (angle === 270) {
      ml = -event.beta;
      ap = event.gamma;
    } else if (angle === 180) {
      ml = -event.gamma;
      ap = -event.beta;
    }
    this.latestOri = { ml, ap };
    this.orientationReceived = true;
  }

  async _requestSensorPermissions() {
    // iOS 13+ Safari ではユーザータップ直後に requestPermission() を呼ぶ必要がある
    try {
      const promises = [];
      if (typeof window.DeviceMotionEvent?.requestPermission === 'function') {
        promises.push(window.DeviceMotionEvent.requestPermission());
      }
      if (typeof window.DeviceOrientationEvent?.requestPermission === 'function') {
        promises.push(window.DeviceOrientationEvent.requestPermission());
      }
      if (promises.length === 0) return { ok: true };
      const results = await Promise.allSettled(promises);
      const granted = results.some((r) => r.status === 'fulfilled' && r.value === 'granted');
      if (!granted) {
        return {
          ok: false,
          message: 'モーションと方向へのアクセスが許可されませんでした。',
          detail: 'Safari の設定で「モーションと方向」を許可するか、「サンプル計測で試す」をご利用ください。'
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        message: 'センサー許可の確認に失敗しました。',
        detail: 'PC ブラウザや非対応環境では「サンプル計測で試す」で全機能を確認できます。'
      };
    }
  }

  async startMeasurement({ useSample = false } = {}) {
    this.isSampleMode = Boolean(useSample);
    this._hideOverlay();

    if (!this.isSampleMode) {
      const perm = await this._requestSensorPermissions();
      if (!perm.ok) {
        this._showSensorError(perm.message, perm.detail);
        return;
      }
      this._attachSensorListeners();
    } else {
      this._detachSensorListeners();
    }

    this.phase = 'countdown';
    this.phaseElapsed = 0;
    this.lastTickInt = -1;
    this.sensorStartWaitTimer = 0;
    this.basis = null;
    this.oriBaseline = null;
    this.calibVecs = [];
    this.calibOris = [];
    this.filteredMl = 0;
    this.filteredAp = 0;
    this.currentSamples = [];
    this.liveTrail = [];
    this.pointerNudge = { ml: 0, ap: 0, active: false };

    if (!this.rafId) {
      this.running = true;
      this.lastFrameMs = performance.now();
      this.rafId = window.requestAnimationFrame(this._tick);
    }

    this._syncControlsUI();
    this._renderCountdownSideText();
  }

  cancelMeasurement() {
    this._detachSensorListeners();
    this.phase = this._hasResultToShow() ? 'result' : 'idle';
    this._syncControlsUI();
    if (this.phase === 'idle') {
      this._renderIdlePanel();
    }
  }

  _hasResultToShow() {
    return Boolean(this.resultSingle || this.resultRomberg.open || this.resultRomberg.closed);
  }

  _finalizeCalibration() {
    if (this.isSampleMode) {
      this.basis = null;
      return;
    }

    if (this.calibVecs.length > 0) {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const v of this.calibVecs) {
        sx += v.x;
        sy += v.y;
        sz += v.z;
      }
      const u0 = vecNormalize({ x: sx, y: sy, z: sz });
      if (u0) {
        this.basis = buildBasis(u0, this.holdMode);
      }
    } else if (this.latestRawVec) {
      this.basis = buildBasis(this.latestRawVec, this.holdMode);
    }

    if (!this.basis && this.calibOris.length > 0) {
      let sMl = 0;
      let sAp = 0;
      for (const o of this.calibOris) {
        sMl += o.ml;
        sAp += o.ap;
      }
      this.oriBaseline = { ml: sMl / this.calibOris.length, ap: sAp / this.calibOris.length };
    } else if (!this.basis && this.latestOri) {
      this.oriBaseline = { ...this.latestOri };
    }
  }

  _sampleCurrentTilt(elapsedSec) {
    if (this.isSampleMode) {
      const isClosed = this.mode === 'romberg' && this.rombergStep === 2;
      const amp = isClosed ? 1.85 : this.holdMode === 'vertical' ? 0.95 : 1.15;
      const biasMl = isClosed ? 0.72 : 0.36;
      const biasAp = isClosed ? -0.64 : 0.25;
      let ml =
        biasMl +
        Math.sin(elapsedSec * 1.45 + 0.4) * amp * 0.55 +
        Math.sin(elapsedSec * 2.95 + 1.1) * amp * 0.3 +
        Math.sin(elapsedSec * 4.8 + 0.2) * amp * 0.15;
      let ap =
        biasAp +
        Math.cos(elapsedSec * 1.25 + 0.8) * amp * 0.62 +
        Math.sin(elapsedSec * 2.45 + 2.0) * amp * 0.28 +
        Math.cos(elapsedSec * 4.2 + 0.6) * amp * 0.12;
      if (this.pointerNudge.active) {
        ml += this.pointerNudge.ml;
        ap += this.pointerNudge.ap;
      }
      return { ml, ap };
    }

    if (this.basis && this.latestRawVec) {
      const projR = clamp(vecDot(this.latestRawVec, this.basis.eR), -1, 1);
      const projF = clamp(vecDot(this.latestRawVec, this.basis.eF), -1, 1);
      const rawMl = this.basis.sign * (Math.asin(projR) * 180) / Math.PI;
      const rawAp = this.basis.sign * (Math.asin(projF) * 180) / Math.PI;
      return {
        ml: clamp(rawMl, -20, 20),
        ap: clamp(rawAp, -20, 20)
      };
    }

    if (this.oriBaseline && this.latestOri) {
      return {
        ml: clamp(this.latestOri.ml - this.oriBaseline.ml, -20, 20),
        ap: clamp(this.latestOri.ap - this.oriBaseline.ap, -20, 20)
      };
    }

    return { ml: 0, ap: 0 };
  }

  _finishMeasurement() {
    this._detachSensorListeners();
    this.audioManager.playFinishFanfare();

    const rawSamples = [...this.currentSamples];
    const analysis = analyzeSway(rawSamples, this.durationSec);
    const condId = this._getCurrentConditionId();
    const record = {
      timestamp: formatTimestamp(),
      holdMode: this.holdMode,
      condition: condId,
      durationSec: this.durationSec,
      isSample: this.isSampleMode,
      rawSamples,
      samples: rawSamples,
      analysis
    };
    this.activeReportTimestamp = record.timestamp;

    if (this.mode === 'romberg') {
      if (this.rombergStep === 1) {
        this.resultRomberg = { open: record, closed: null };
        this.resultSingle = record;
      } else {
        this.resultRomberg = { ...this.resultRomberg, closed: record };
        this.resultSingle = record;
      }
    } else {
      this.resultSingle = record;
    }

    // 履歴保存（サンプルモードでも動作確認用に残さない方が正確だが、前回比較を見やすくするため実測のみ保存）
    if (!this.isSampleMode) {
      this._pushHistory({
        timestamp: record.timestamp,
        holdMode: record.holdMode,
        condition: record.condition,
        durationSec: record.durationSec,
        pathDeg: Number(analysis.pathDeg.toFixed(2)),
        velDegPerSec: Number(analysis.velDegPerSec.toFixed(2)),
        areaDeg2: Number(analysis.ellipse.areaDeg2.toFixed(2)),
        stabilityScore: analysis.stabilityScore,
        biasDirectionLabel: analysis.biasDirectionLabel
      });
    }

    this.phase = 'result';
    this._syncControlsUI();
    this._renderResultSidePanel();
    this._renderHistoryCard();
  }

  _tick(nowMs) {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.phase === 'countdown') {
      this.phaseElapsed += dt;

      if (!this.isSampleMode && !this.motionReceived && !this.orientationReceived) {
        this.sensorStartWaitTimer += dt * 1000;
        if (this.sensorStartWaitTimer >= SENSOR_TIMEOUT_MS) {
          this._detachSensorListeners();
          this.phase = 'idle';
          this._syncControlsUI();
          this._showSensorError(
            'ジャイロ／加速度センサーが見つかりません。',
            'iPad Safari の実機で開いてお試しください。\nPC ブラウザでは「サンプル計測で試す」で分析グラフやレポート保存を体験できます。'
          );
          this._renderCanvas();
          this.rafId = window.requestAnimationFrame(this._tick);
          return;
        }
      }

      const remainSec = Math.ceil(COUNTDOWN_SEC - this.phaseElapsed);
      if (remainSec >= 1 && remainSec <= 3 && remainSec !== this.lastTickInt) {
        this.lastTickInt = remainSec;
        this.audioManager.playCountdownTick(remainSec);
      }

      // カウントダウン末尾で水平ゼロ点を収集
      if (this.phaseElapsed >= COUNTDOWN_SEC - CALIBRATION_TAIL_SEC) {
        if (this.latestRawVec) this.calibVecs.push({ ...this.latestRawVec });
        if (this.latestOri) this.calibOris.push({ ...this.latestOri });
      }

      if (this.phaseElapsed >= COUNTDOWN_SEC) {
        this._finalizeCalibration();
        this.phase = 'measuring';
        this.phaseElapsed = 0;
        this.lastTickInt = -1;
        this.currentSamples = [];
        this.liveTrail = [];
        this.filteredMl = 0;
        this.filteredAp = 0;
        this.audioManager.playStartChime();
        this._syncControlsUI();
      }
    } else if (this.phase === 'measuring') {
      this.phaseElapsed += dt;
      const raw = this._sampleCurrentTilt(this.phaseElapsed);
      this.filteredMl += (raw.ml - this.filteredMl) * LPF_ALPHA;
      this.filteredAp += (raw.ap - this.filteredAp) * LPF_ALPHA;

      this.currentSamples.push({
        t: this.phaseElapsed,
        ml: this.filteredMl,
        ap: this.filteredAp
      });
      this.liveTrail.push({
        t: this.phaseElapsed,
        ml: this.filteredMl,
        ap: this.filteredAp
      });
      if (this.liveTrail.length > 90) {
        this.liveTrail.shift();
      }

      const remain = this.durationSec - this.phaseElapsed;
      const remainInt = Math.ceil(remain);
      if (remainInt >= 1 && remainInt <= 3 && remainInt !== this.lastTickInt) {
        this.lastTickInt = remainInt;
        this.audioManager.playCountdownTick(remainInt);
      }

      if (this.phaseElapsed >= this.durationSec) {
        this._finishMeasurement();
      }
    }

    this._renderCanvas();
    this.rafId = window.requestAnimationFrame(this._tick);
  }

  _renderCanvas() {
    const ctx = this.ctx;
    const { width: W, height: H } = this.viewport;
    ctx.clearRect(0, 0, W, H);

    // 落ち着いたダークスレート背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    if (this.phase === 'idle') {
      this._renderIdleCanvas(ctx, W, H);
    } else if (this.phase === 'countdown') {
      this._renderCountdownCanvas(ctx, W, H);
    } else if (this.phase === 'measuring') {
      if (this.displayMode === 'practice') {
        this._renderPracticeLevelCanvas(ctx, W, H);
      } else {
        this._renderExamMeasuringCanvas(ctx, W, H);
      }
    } else if (this.phase === 'result') {
      this._renderResultCanvas(ctx, W, H);
    }
  }

  _renderIdleCanvas(ctx, W, H) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const r = Math.min(W, H) * 0.31;

    ctx.save();
    // ガイドターゲット円
    for (const ratio of [0.33, 0.66, 1]) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = ratio === 1 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r * ratio, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - r - 12, cy);
    ctx.lineTo(cx + r + 12, cy);
    ctx.moveTo(cx, cy - r - 12);
    ctx.lineTo(cx, cy + r + 12);
    ctx.stroke();

    ctx.fillStyle = '#5eead4';
    ctx.font = '900 28px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.holdMode === 'vertical' ? '📱 おへそ・体幹当て（垂直）' : '🤲 水平持ち（お盆）', cx, cy - 30);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const guideLine = this.holdMode === 'vertical'
      ? '呼吸の揺れを抑えるため、おへそ〜下腹部に軽く当てて立ちます'
      : 'iPad を両手でお盆のように水平に持って立ちます';
    ctx.fillText(guideLine, cx, cy + 12);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const subText = this.mode === 'romberg'
      ? '開眼 → 閉眼の順で2回計測し、重ね比較します'
      : `${CONDITIONS[this.condition]?.label || '開眼'} · ${this.durationSec}秒`;
    ctx.fillText(subText, cx, cy + 44);
    ctx.restore();
  }

  _renderCountdownCanvas(ctx, W, H) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const remain = Math.max(1, Math.ceil(COUNTDOWN_SEC - this.phaseElapsed));
    const frac = 1 - (this.phaseElapsed % 1);
    const condLabel = CONDITIONS[this._getCurrentConditionId()]?.label || '';

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, 88, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, 88, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * frac);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 92px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(remain), cx, cy + 4);

    ctx.fillStyle = '#fde047';
    ctx.font = '800 21px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(`ゼロ点調整中…（${condLabel}）`, cx, cy - 122);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText('そのまま自然に立って静止してください', cx, cy + 124);
    ctx.restore();
  }

  _renderExamMeasuringCanvas(ctx, W, H) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const remain = Math.max(0, this.durationSec - this.phaseElapsed);
    const progress = clamp(this.phaseElapsed / this.durationSec, 0, 1);
    const r = Math.min(W, H) * 0.31;
    const condLabel = CONDITIONS[this._getCurrentConditionId()]?.label || '';

    ctx.save();
    // 落ち着いた背景リング（視覚補正を抑えるため軌跡は見せない）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = remain <= 5 ? '#f59e0b' : '#14b8a6';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * progress);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`計測中（${condLabel}）`, cx, cy - 52);

    ctx.fillStyle = remain <= 5 ? '#fde047' : '#ffffff';
    ctx.font = '900 84px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText(`${Math.ceil(remain)}`, cx, cy + 8);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText('そのままリラックスして静止しましょう', cx, cy + 68);

    // センサー動作インジケーター
    const pulse = 0.6 + Math.sin(this.phaseElapsed * 8) * 0.4;
    ctx.fillStyle = `rgba(52, 211, 153, ${pulse})`;
    ctx.beginPath();
    ctx.arc(cx - 56, H - 28, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(this.isSampleMode ? 'サンプル計測中' : 'センサー計測中', cx - 44, H - 28);
    ctx.restore();
  }

  _renderPracticeLevelCanvas(ctx, W, H) {
    const cx = W * 0.5;
    const cy = H * 0.52;
    const maxDeg = 6;
    const rOuter = Math.min(W, H) * 0.36;
    const pxPerDeg = rOuter / maxDeg;
    const remain = Math.max(0, this.durationSec - this.phaseElapsed);

    ctx.save();
    // 水準器ゾーン（緑 ±1.5° / 黄 ±3.5° / 外 ±6°）
    const zones = [
      { deg: 6, fill: 'rgba(234, 88, 12, 0.14)', stroke: 'rgba(251, 146, 60, 0.65)' },
      { deg: 3.5, fill: 'rgba(245, 158, 11, 0.16)', stroke: 'rgba(251, 191, 36, 0.7)' },
      { deg: 1.5, fill: 'rgba(16, 185, 129, 0.24)', stroke: 'rgba(52, 211, 153, 0.9)' }
    ];
    for (const z of zones) {
      ctx.fillStyle = z.fill;
      ctx.strokeStyle = z.stroke;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, z.deg * pxPerDeg, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 十字・方位ラベル
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - rOuter - 8, cy);
    ctx.lineTo(cx + rOuter + 8, cy);
    ctx.moveTo(cx, cy - rOuter - 8);
    ctx.lineTo(cx, cy + rOuter + 8);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('前', cx, cy - rOuter - 18);
    ctx.fillText('後', cx, cy + rOuter + 18);
    ctx.fillText('左', cx - rOuter - 18, cy);
    ctx.fillText('右', cx + rOuter + 18, cy);

    // 短い軌跡尾
    if (this.liveTrail.length >= 2) {
      ctx.beginPath();
      this.liveTrail.forEach((p, idx) => {
        const tx = cx + clamp(p.ml, -maxDeg, maxDeg) * pxPerDeg;
        const ty = cy - clamp(p.ap, -maxDeg, maxDeg) * pxPerDeg;
        if (idx === 0) ctx.moveTo(tx, ty);
        else ctx.lineTo(tx, ty);
      });
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // バブル（玉）
    const distDeg = Math.hypot(this.filteredMl, this.filteredAp);
    const bx = cx + clamp(this.filteredMl, -maxDeg, maxDeg) * pxPerDeg;
    const by = cy - clamp(this.filteredAp, -maxDeg, maxDeg) * pxPerDeg;
    const bColor = distDeg <= 1.5 ? '#34d399' : distDeg <= 3.5 ? '#fbbf24' : '#fb923c';

    ctx.fillStyle = bColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(bx, by, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 上部カウントダウンバー
    ctx.fillStyle = '#fde047';
    ctx.font = '900 22px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`のこり ${Math.ceil(remain)}秒`, 18, 28);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`左右 ${this.filteredMl.toFixed(1)}° / 前後 ${this.filteredAp.toFixed(1)}°`, W - 18, 28);
    ctx.restore();
  }

  _drawStabilogram(ctx, cx, cy, size, primaryRecord, compareRecord = null) {
    const rOuter = size * 0.5;
    const allSamples = [
      ...(primaryRecord?.samples || []),
      ...(compareRecord?.samples || [])
    ];
    let maxAbs = 2.5;
    for (const s of allSamples) {
      maxAbs = Math.max(maxAbs, Math.abs(s.ml), Math.abs(s.ap));
    }
    const maxDeg = Math.min(12, Math.max(3, Math.ceil(maxAbs * 1.25)));
    const pxPerDeg = rOuter / maxDeg;

    ctx.save();
    // 背景円盤
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.fill();

    // 同心円目盛り
    const ticks = maxDeg <= 4 ? [1, 2, 3, 4] : maxDeg <= 6 ? [2, 4, 6] : [2, 4, 6, 8, 10, 12];
    ctx.font = '700 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const d of ticks) {
      if (d > maxDeg) continue;
      ctx.strokeStyle = d === maxDeg ? 'rgba(148, 163, 184, 0.55)' : 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = d === maxDeg ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, d * pxPerDeg, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${d}°`, cx + 4, cy - d * pxPerDeg + 10);
    }

    // 十字軸
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - rOuter, cy);
    ctx.lineTo(cx + rOuter, cy);
    ctx.moveTo(cx, cy - rOuter);
    ctx.lineTo(cx, cy + rOuter);
    ctx.stroke();

    // 方位ラベル
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('前', cx, cy - rOuter - 12);
    ctx.fillText('後', cx, cy + rOuter + 12);
    ctx.fillText('左', cx - rOuter - 14, cy);
    ctx.fillText('右', cx + rOuter + 14, cy);

    const drawEllipse = (analysis, color) => {
      const el = analysis?.ellipse;
      if (!el || el.a <= 0 || el.b <= 0) return;
      ctx.save();
      ctx.translate(cx + analysis.meanMl * pxPerDeg, cy - analysis.meanAp * pxPerDeg);
      ctx.rotate(-el.angle);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, el.a * pxPerDeg, el.b * pxPerDeg, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };

    const drawMeanStar = (analysis, color) => {
      const sx = cx + clamp(analysis.meanMl, -maxDeg, maxDeg) * pxPerDeg;
      const sy = cy - clamp(analysis.meanAp, -maxDeg, maxDeg) * pxPerDeg;
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    if (compareRecord) {
      // 開眼（シアン）＋ 閉眼（オレンジ）重ね表示
      const drawSolidTrail = (samples, color) => {
        if (!samples || samples.length < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        samples.forEach((s, i) => {
          const px = cx + clamp(s.ml, -maxDeg, maxDeg) * pxPerDeg;
          const py = cy - clamp(s.ap, -maxDeg, maxDeg) * pxPerDeg;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      };
      drawSolidTrail(primaryRecord.samples, 'rgba(56, 189, 248, 0.85)');
      drawEllipse(primaryRecord.analysis, '#38bdf8');
      drawMeanStar(primaryRecord.analysis, '#0ea5e9');

      drawSolidTrail(compareRecord.samples, 'rgba(251, 146, 60, 0.85)');
      drawEllipse(compareRecord.analysis, '#fb923c');
      drawMeanStar(compareRecord.analysis, '#ea580c');
    } else if (primaryRecord?.samples?.length >= 2) {
      // 単回：時間グラデーション（青 → 緑 → 橙）
      const pts = primaryRecord.samples;
      const step = Math.max(1, Math.floor(pts.length / 260));
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      for (let i = step; i < pts.length; i += step) {
        const p0 = pts[i - step];
        const p1 = pts[i];
        const t = i / pts.length;
        ctx.strokeStyle = t < 0.5 ? '#38bdf8' : t < 0.8 ? '#10b981' : '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(cx + clamp(p0.ml, -maxDeg, maxDeg) * pxPerDeg, cy - clamp(p0.ap, -maxDeg, maxDeg) * pxPerDeg);
        ctx.lineTo(cx + clamp(p1.ml, -maxDeg, maxDeg) * pxPerDeg, cy - clamp(p1.ap, -maxDeg, maxDeg) * pxPerDeg);
        ctx.stroke();
      }
      drawEllipse(primaryRecord.analysis, '#fde047');
      drawMeanStar(primaryRecord.analysis, '#ef4444');
    }

    ctx.restore();
  }

  _drawTimeSeries(ctx, x, y, w, h, record, labelPrefix = '') {
    const samples = record?.samples || [];
    const rawSamples = record?.rawSamples || samples;
    const respApplied = Boolean(this.respFilterEnabled && record?.respMeta?.applied);
    const dur = Math.max(1, record?.durationSec || this.durationSec);
    let maxAbs = 2.0;
    for (const s of rawSamples) {
      maxAbs = Math.max(maxAbs, Math.abs(s.ml), Math.abs(s.ap));
    }
    const maxDeg = Math.min(12, Math.max(2.5, Math.ceil(maxAbs * 1.15)));
    const midY = y + h * 0.5;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    drawRoundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();

    // ゼロ線
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.3)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x + 8, midY);
    ctx.lineTo(x + w - 8, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    const plotX = x + 32;
    const plotW = Math.max(40, w - 44);
    const plotHalfH = h * 0.38;

    const plotLine = (src, key, color, dashed = false, lineWidth = 2) => {
      if (src.length < 2) return;
      ctx.save();
      if (dashed) ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      src.forEach((s, idx) => {
        const px = plotX + clamp(s.t / dur, 0, 1) * plotW;
        const py = midY - clamp(s[key] / maxDeg, -1, 1) * plotHalfH;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    };

    if (respApplied) {
      plotLine(rawSamples, 'ap', 'rgba(251, 146, 60, 0.38)', true, 1.5);
    }
    plotLine(samples, 'ml', '#38bdf8');
    plotLine(samples, 'ap', '#fb923c');

    ctx.font = '700 11px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const respSuffix = respApplied ? ` · 呼吸補正(${record.respMeta.breathsPerMin}回/分)` : '';
    ctx.fillText(`${labelPrefix}時系列（±${maxDeg}°）${respSuffix}`, plotX, y + 12);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('— 左右', x + w - 62, y + 12);
    ctx.fillStyle = '#fb923c';
    ctx.fillText('— 前後', x + w - 12, y + 12);

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText('0s', plotX, y + h - 10);
    ctx.textAlign = 'right';
    ctx.fillText(`${dur}s`, x + w - 12, y + h - 10);
    ctx.restore();
  }

  _renderResultCanvas(ctx, W, H) {
    const isRombergBoth = Boolean(this.mode === 'romberg' && this.resultRomberg.open && this.resultRomberg.closed);
    const primary = this._resolveRecord(isRombergBoth ? this.resultRomberg.open : this.resultSingle);
    const secondary = isRombergBoth ? this._resolveRecord(this.resultRomberg.closed) : null;
    if (!primary) return;

    const topLabelY = 22;
    const tsH = Math.min(118, Math.max(82, H * 0.25));
    const tsY = H - tsH - 12;
    const stabTop = 40;
    const stabAvailH = tsY - stabTop - 22;
    const stabSize = Math.min(W - 96, Math.max(150, stabAvailH));
    const stabCx = W * 0.5;
    const stabCy = stabTop + stabAvailH * 0.5;

    ctx.save();
    ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    const title = isRombergBoth
      ? '開眼 vs 閉眼 重ね比較（スタビログラム）'
      : `重心軌跡図（${CONDITIONS[primary.condition]?.label || ''}）`;
    ctx.fillText(title, 18, topLabelY);

    ctx.textAlign = 'right';
    ctx.font = '700 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    if (isRombergBoth) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('● 開眼', W - 78, topLabelY);
      ctx.fillStyle = '#fb923c';
      ctx.fillText('● 閉眼', W - 18, topLabelY);
    } else {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('青(序盤)→緑(中盤)→橙(終盤)  ●平均位置', W - 18, topLabelY);
    }
    ctx.restore();

    this._drawStabilogram(ctx, stabCx, stabCy, stabSize, primary, secondary);
    this._drawTimeSeries(
      ctx,
      16,
      tsY,
      W - 32,
      tsH,
      secondary || primary,
      secondary ? '閉眼 ' : ''
    );
  }

  _renderIdlePanel() {
    if (this.metricsListEl) {
      this.metricsListEl.innerHTML =
        '<p class="posture-empty">「計測スタート」を押すと、総軌跡長・揺れ幅・95%楕円面積・偏り方向が表示されます。</p>';
    }
    if (this.biasBarsEl) this.biasBarsEl.innerHTML = '';
    if (this.adviceEl) {
      this.adviceEl.textContent =
        this.holdMode === 'vertical'
          ? '呼吸の影響を減らすため、胸ではなく「おへそ〜下腹部（骨盤の前）」に軽く当てて両手で支えましょう。'
          : 'iPad を両手でお盆のように水平に持ち、「計測スタート」を押してください。';
    }
    this._renderHistoryCard();
  }

  _renderCountdownSideText() {
    if (this.adviceEl) {
      this.adviceEl.textContent = '3・2・1 のあいだに自然に立って静止すると、その姿勢が中心 (0, 0) に自動補正されます。';
    }
  }

  _buildComparisonCards(active, isRombergBoth, openResolved = null) {
    const a = active.analysis;
    const ageMeta = getAgeGroupMeta(this.ageGroup);
    const refGroup = STABILOMETRY_REF[this.ageGroup];
    // 論文（浅井ら2021）との比較はノイズを避けるため「開眼・両脚立位・60秒」のみに表示
    const showRef = !isRombergBoth && active.condition === 'eyes_open' && active.durationSec === 60;
    const condRef = showRef && refGroup ? refGroup.eyes_open : null;
    const respNote = this.respFilterEnabled
      ? active.respMeta?.applied
        ? ` / 呼吸補正ON（約${active.respMeta.breathsPerMin}回/分の前後波軽減）`
        : ' / 呼吸補正ON（明確な周期波なし）'
      : '';
    const cards = [
      {
        label: '安定度スコア（目安）',
        value: `${a.stabilityScore}点`,
        detail: `${HOLD_MODES[active.holdMode]?.short || ''}・${CONDITIONS[active.condition]?.label || ''}・${active.durationSec}秒${active.isSample ? '（サンプル）' : ''}${respNote}`,
        rank: a.rank,
        refMeta: null
      }
    ];

    if (isRombergBoth && openResolved) {
      const openA = openResolved.analysis;
      const pathRatio = a.pathCm / Math.max(0.1, openA.pathCm);
      const envRatio = a.envAreaCm2 / Math.max(0.05, openA.envAreaCm2);
      cards.push(
        {
          label: 'ロンベルグ率（総軌跡長）',
          value: `${pathRatio.toFixed(2)}倍`,
          detail: `開眼 ${openA.pathCm.toFixed(1)}cm → 閉眼 ${a.pathCm.toFixed(1)}cm（参考：基準値比較は開眼単独時）`,
          rank: pathRatio < 1.5 ? 'good' : pathRatio < 2.2 ? 'warn' : 'alert',
          refMeta: null
        },
        {
          label: 'ロンベルグ率（外周面積）',
          value: `${envRatio.toFixed(2)}倍`,
          detail: `開眼 ${openA.envAreaCm2.toFixed(2)}cm² → 閉眼 ${a.envAreaCm2.toFixed(2)}cm²`,
          rank: envRatio < 1.8 ? 'good' : envRatio < 2.6 ? 'warn' : 'alert',
          refMeta: null
        }
      );
    }

    if (condRef) {
      const evalUnit = evaluateAgainstRef(a.velCmPerSec, condRef.unitPath, 'upper');
      const evalTotal = evaluateAgainstRef(a.pathCm, condRef.totalPath, 'upper');
      const evalEnvArea = evaluateAgainstRef(a.envAreaCm2, condRef.envArea, 'upper');
      const evalRmsArea = evaluateAgainstRef(a.rmsAreaCm2, condRef.rmsArea, 'upper');
      const evalRectArea = evaluateAgainstRef(a.rectAreaCm2, condRef.rectArea, 'upper');
      const evalPpa = evaluateAgainstRef(a.pathPerArea, condRef.pathPerArea, 'lower');

      cards.push(
        {
          label: '単位軌跡長（cm/秒）',
          value: `${a.velCmPerSec.toFixed(2)} cm/s`,
          detail: `${ageMeta.short}平均 ${condRef.unitPath.m.toFixed(2)}±${condRef.unitPath.sd.toFixed(2)}（上限 ${condRef.unitPath.p95.toFixed(2)}〜${condRef.unitPath.upper2sd.toFixed(2)}）`,
          rank: evalUnit.rank,
          refMeta: evalUnit
        },
        {
          label: '総軌跡長（60秒・cm）',
          value: `${a.pathCm.toFixed(1)} cm`,
          detail: `${ageMeta.short}平均 ${condRef.totalPath.m.toFixed(1)}±${condRef.totalPath.sd.toFixed(1)}`,
          rank: evalTotal.rank,
          refMeta: evalTotal
        },
        {
          label: '外周面積（cm²）',
          value: `${a.envAreaCm2.toFixed(2)} cm²`,
          detail: `${ageMeta.short}平均 ${condRef.envArea.m.toFixed(2)}±${condRef.envArea.sd.toFixed(2)}（上限 ${condRef.envArea.p95.toFixed(2)}〜${condRef.envArea.upper2sd.toFixed(2)}）`,
          rank: evalEnvArea.rank,
          refMeta: evalEnvArea
        },
        {
          label: '実効値面積（cm²）',
          value: `${a.rmsAreaCm2.toFixed(2)} cm²`,
          detail: `${ageMeta.short}平均 ${condRef.rmsArea.m.toFixed(2)}±${condRef.rmsArea.sd.toFixed(2)}`,
          rank: evalRmsArea.rank,
          refMeta: evalRmsArea
        },
        {
          label: '矩形面積（cm²）',
          value: `${a.rectAreaCm2.toFixed(2)} cm²`,
          detail: `${ageMeta.short}平均 ${condRef.rectArea.m.toFixed(2)}±${condRef.rectArea.sd.toFixed(2)}`,
          rank: evalRectArea.rank,
          refMeta: evalRectArea
        },
        {
          label: '単位面積軌跡長（1/cm）',
          value: `${a.pathPerArea.toFixed(1)}`,
          detail: `${ageMeta.short}平均 ${condRef.pathPerArea.m.toFixed(1)}±${condRef.pathPerArea.sd.toFixed(1)}（下限 ${condRef.pathPerArea.lower2sd.toFixed(1)}〜${condRef.pathPerArea.p5.toFixed(1)}）`,
          rank: evalPpa.rank,
          refMeta: evalPpa
        }
      );
    } else {
      cards.push(
        {
          label: '総軌跡長（線長）',
          value: `${a.pathDeg.toFixed(1)}°`,
          detail: `約 ${a.pathCm.toFixed(1)}cm（${active.durationSec}秒間）`,
          rank: a.rank,
          refMeta: null
        },
        {
          label: '単位時間軌跡長（速度）',
          value: `${a.velDegPerSec.toFixed(2)}°/秒`,
          detail: `約 ${a.velCmPerSec.toFixed(2)}cm/秒`,
          rank: a.velDegPerSec < 1.5 ? 'good' : a.velDegPerSec < 2.8 ? 'warn' : 'alert',
          refMeta: null
        },
        {
          label: '動揺の幅（左右 × 前後）',
          value: `${a.mlRangeDeg.toFixed(1)}° × ${a.apRangeDeg.toFixed(1)}°`,
          detail: `矩形面積 ${a.rectAreaCm2.toFixed(1)} cm² / 外周 ${a.envAreaCm2.toFixed(1)} cm²`,
          rank: Math.max(a.mlRangeDeg, a.apRangeDeg) < 3.0 ? 'good' : Math.max(a.mlRangeDeg, a.apRangeDeg) < 5.0 ? 'warn' : 'alert',
          refMeta: null
        },
        {
          label: '95%楕円面積',
          value: `${a.ellipse.areaDeg2.toFixed(1)} deg²`,
          detail: `約 ${a.ellipse.areaCm2.toFixed(1)} cm²`,
          rank: a.ellipse.areaDeg2 < 6.5 ? 'good' : a.ellipse.areaDeg2 < 16 ? 'warn' : 'alert',
          refMeta: null
        }
      );
    }

    cards.push({
      label: '平均の偏り方向',
      value: a.biasDirectionLabel,
      detail: `左右 ${a.meanMl >= 0 ? '+' : ''}${a.meanMl.toFixed(1)}° / 前後 ${a.meanAp >= 0 ? '+' : ''}${a.meanAp.toFixed(1)}°`,
      rank: a.biasMag < 0.8 ? 'good' : a.biasMag < 1.6 ? 'warn' : 'alert',
      refMeta: null
    });

    return { cards, hasRef: Boolean(condRef) };
  }

  _renderResultSidePanel() {
    const isRombergBoth = Boolean(this.mode === 'romberg' && this.resultRomberg.open && this.resultRomberg.closed);
    const openResolved = isRombergBoth ? this._resolveRecord(this.resultRomberg.open) : null;
    const active = this._resolveRecord(isRombergBoth ? this.resultRomberg.closed : this.resultSingle);
    if (!active) return;

    const a = active.analysis;
    const { cards, hasRef } = this._buildComparisonCards(active, isRombergBoth, openResolved);

    if (this.metricsListEl) {
      this.metricsListEl.innerHTML = cards
        .map((c) => {
          const badgeHtml = c.refMeta
            ? `<span class="balance-ref-badge is-${c.refMeta.rank}">${c.refMeta.label}</span>`
            : '';
          const barHtml = c.refMeta
            ? `<div class="balance-ref-bar">
                 <div class="balance-ref-fill" style="width:${c.refMeta.barPct.toFixed(1)}%;background:${RANK_COLORS[c.rank]}"></div>
                 <span class="balance-ref-mean" style="left:${(c.refMeta.meanPct ?? 50).toFixed(1)}%" title="同年代平均"></span>
               </div>`
            : '';
          return `
          <div class="posture-metric-card" style="background:${RANK_BG[c.rank]};border-color:${RANK_COLORS[c.rank]}">
            <div class="posture-metric-top">
              <span class="posture-dot" style="background:${RANK_COLORS[c.rank]}"></span>
              <span class="posture-metric-label">${c.label}</span>
              ${badgeHtml}
              <span class="posture-metric-value">${c.value}</span>
            </div>
            <div class="posture-metric-detail">${c.detail}</div>
            ${barHtml}
          </div>`;
        })
        .join('');
    }

    if (this.biasBarsEl) {
      this.biasBarsEl.innerHTML = `
        <div class="balance-bias-row">
          <div class="balance-bias-labels"><span>左 ${a.leftPct}%</span><span>左右バランス</span><span>右 ${a.rightPct}%</span></div>
          <div class="balance-bias-track">
            <div class="balance-bias-left" style="width:${a.leftPct}%"></div>
            <div class="balance-bias-right" style="width:${a.rightPct}%"></div>
          </div>
        </div>
        <div class="balance-bias-row">
          <div class="balance-bias-labels"><span>後ろ ${a.backPct}%</span><span>前後バランス</span><span>前 ${a.frontPct}%</span></div>
          <div class="balance-bias-track">
            <div class="balance-bias-back" style="width:${a.backPct}%"></div>
            <div class="balance-bias-front" style="width:${a.frontPct}%"></div>
          </div>
        </div>`;
    }

    if (this.adviceEl) {
      if (this.mode === 'romberg' && this.rombergStep === 1 && !this.resultRomberg.closed) {
        this.adviceEl.textContent =
          '開眼の計測が終わりました！安全を確認して「👁️ 閉眼を計測」を押すと重ね比較できます。';
      } else if (!hasRef) {
        this.adviceEl.textContent = `${a.advice}（基準値比較は「開眼・両脚・60秒」計測時のみ表示されます）`;
      } else {
        this.adviceEl.textContent = a.advice;
      }
    }
  }

  _syncControlsUI() {
    const busy = this.phase === 'countdown' || this.phase === 'measuring';
    const hasResult = this.phase === 'result' && this._hasResultToShow();
    const waitClosed = this.phase === 'result' && this.mode === 'romberg' && this.rombergStep === 1 && !this.resultRomberg.closed;

    this.startBtn?.classList.toggle('is-hidden', busy);
    this.sampleBtn?.classList.toggle('is-hidden', busy);
    this.cancelBtn?.classList.toggle('is-hidden', !busy);
    this.nextClosedBtn?.classList.toggle('is-hidden', !waitClosed);
    this.resetBtn?.classList.toggle('is-hidden', !(hasResult && !busy));
    if (this.saveBtn) {
      this.saveBtn.disabled = !hasResult;
    }
    if (this.conditionSelectEl) {
      this.conditionSelectEl.disabled = this.mode === 'romberg' || busy;
    }
    if (this.ageSelectEl) {
      const canCompare = this.durationSec === 60 && this.mode === 'single' && this.condition === 'eyes_open';
      this.ageSelectEl.disabled = busy || !canCompare;
    }
    if (this.startBtn) {
      this.startBtn.textContent = hasResult ? '↻ もう一度計測' : '▶ 計測スタート';
    }
  }

  _loadHistory() {
    try {
      const raw = window.localStorage?.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _pushHistory(entry) {
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY_ENTRIES) {
      this.history.length = MAX_HISTORY_ENTRIES;
    }
    try {
      window.localStorage?.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.history));
    } catch {
      // 保存容量制限等は無視
    }
  }

  _renderHistoryCard() {
    if (!this.historyBoxEl) return;
    const cond = this._getCurrentConditionId();
    const matching = this.history.filter(
      (item) => item.holdMode === this.holdMode && item.condition === cond
    );
    const clearBtnHtml = this.history.length > 0
      ? '<button type="button" class="balance-history-clear" data-balance-clear-history>🗑️ 履歴クリア</button>'
      : '';

    if (matching.length === 0) {
      this.historyBoxEl.innerHTML = `
        <div class="balance-history-header">
          <span class="balance-history-title">前回との比較（端末内履歴）</span>
          ${clearBtnHtml}
        </div>
        <p class="balance-history-text">実測データがまだありません（同じ持ち方・条件で記録されます）。</p>`;
      return;
    }

    const latest = matching[0];
    const prev = matching.length >= 2 ? matching[1] : null;
    let deltaText = '';
    if (prev && this.phase === 'result' && this.resultSingle && !this.resultSingle.isSample) {
      const dv = latest.velDegPerSec - prev.velDegPerSec;
      const sign = dv > 0 ? '+' : '';
      deltaText = `前回比 速度 ${sign}${dv.toFixed(2)}°/秒（${dv <= 0 ? '安定↑' : '揺れ増'}）`;
    }

    this.historyBoxEl.innerHTML = `
      <div class="balance-history-header">
        <span class="balance-history-title">端末内履歴（同条件 ${matching.length}件）</span>
        ${clearBtnHtml}
      </div>
      <p class="balance-history-text">
        最新：${latest.timestamp} ／ 線長 ${latest.pathDeg}° ／ ${latest.velDegPerSec}°/秒
        ${deltaText ? `<br><strong>${deltaText}</strong>` : ''}
      </p>`;
  }

  saveReport() {
    if (!this._hasResultToShow()) return;
    const isRombergBoth = Boolean(this.mode === 'romberg' && this.resultRomberg.open && this.resultRomberg.closed);
    const primary = this._resolveRecord(isRombergBoth ? this.resultRomberg.open : this.resultSingle);
    const secondary = isRombergBoth ? this._resolveRecord(this.resultRomberg.closed) : null;
    if (!primary) return;

    const active = secondary || primary;
    const a = active.analysis;

    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 960;
    const ctx = out.getContext('2d');

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, out.width, out.height);

    // ヘッダー帯
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, out.width, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 28px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const holdText = HOLD_MODES[active.holdMode]?.short || '';
    const condText = isRombergBoth ? '開眼＋閉眼比較' : CONDITIONS[active.condition]?.label || '';
    const ageMeta = getAgeGroupMeta(this.ageGroup);
    const showRef = !isRombergBoth && active.condition === 'eyes_open' && active.durationSec === 60;
    const refTag = showRef ? `・${ageMeta.label}基準` : '';
    const respTag = this.respFilterEnabled ? '・呼吸補正ON' : '';
    ctx.fillText(
      `重心バランスレポート（${holdText}・${condText}・${active.durationSec}秒${refTag}${respTag}）`,
      32,
      38
    );
    ctx.font = '700 18px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(active.timestamp || formatTimestamp(), out.width - 32, 38);

    // 左：スタビログラム＋時系列
    this._drawStabilogram(ctx, 356, 336, 400, primary, secondary);
    this._drawTimeSeries(ctx, 32, 592, 648, 140, active, secondary ? '閉眼 ' : '');

    // 右：計測値＋同年代基準値比較カード
    const rx = 716;
    const rw = 532;
    let ry = 98;
    const { cards } = this._buildComparisonCards(active, isRombergBoth, isRombergBoth ? primary : null);
    const shownCards = cards.slice(0, 8);
    const rowH = shownCards.length >= 8 ? 50 : 54;
    const rowGap = 6;
    for (const c of shownCards) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = RANK_COLORS[c.rank] || '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      drawRoundRect(ctx, rx, ry, rw, rowH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.label, rx + 14, ry + 17);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillText(c.detail, rx + 14, ry + 36);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 17px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'right';
      const valText = c.refMeta ? `${c.value}（${c.refMeta.label}）` : c.value;
      ctx.fillText(valText, rx + rw - 14, ry + 19);
      ry += rowH + rowGap;
    }

    // 4方向滞在割合バー
    const drawBar = (yPos, leftLbl, rightLbl, leftPct, colorL, colorR) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${leftLbl} ${leftPct}%`, rx, yPos);
      ctx.textAlign = 'right';
      ctx.fillText(`${rightLbl} ${100 - leftPct}%`, rx + rw, yPos);

      const bwL = (rw * leftPct) / 100;
      ctx.fillStyle = colorL;
      ctx.fillRect(rx, yPos + 10, bwL, 12);
      ctx.fillStyle = colorR;
      ctx.fillRect(rx + bwL, yPos + 10, rw - bwL, 12);
    };
    const barStartY = Math.min(640, ry + 8);
    drawBar(barStartY, '左', '右', a.leftPct, '#0ea5e9', '#14b8a6');
    drawBar(barStartY + 38, '後ろ', '前', a.backPct, '#f97316', '#facc15');

    // アドバイス
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`コメント：${a.advice}`, 32, 754);

    // 📖 項目の見方（お持ち帰り用かんたんガイド）
    const guideX = 32;
    const guideY = 776;
    const guideW = 1216;
    const guideH = 148;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    drawRoundRect(ctx, guideX, guideY, guideW, guideH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#5eead4';
    ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('📖 項目の見方（お持ち帰り用かんたんガイド）', guideX + 18, guideY + 22);

    const guideItems = showRef
      ? [
          ['単位軌跡長', '1秒あたりの揺れの速さ。小さいほど姿勢が安定しています。'],
          ['総軌跡長', '計測中に重心が動いた線の合計。短いほど揺れが少ない目安です。'],
          ['外周面積', '揺れた範囲の一番外側の広さ。小さいほど狭い範囲で保てています。'],
          ['実効値面積', '平均的な揺れの広がり。一時的なグラつきに影響されにくい指標です。'],
          ['矩形面積', '左右幅×前後幅の四角の広さ。最大でどれだけ揺れたかの目安です。'],
          ['単位面積軌跡長', '狭い範囲で細かく支える力。大きいほど微調整が上手な傾向です。'],
          ['平均の偏り／バー', '中心から前後左右のどちらに体重が寄っていたかの割合です。'],
          ['判定バッジ', '同年代平均と比べた目安（緑＝範囲内／黄＝要注意／橙＝大きめ）。']
        ]
      : [
          ['総軌跡長（線長）', '計測中に重心が動いた線の合計。短いほど揺れが少ない目安です。'],
          ['単位時間軌跡長', '1秒あたりの揺れの速さ。小さいほど姿勢が安定しています。'],
          ['動揺の幅', '左右・前後に最大でどれだけ揺れたかの幅です。'],
          ['95%楕円／外周面積', '揺れの95%が収まる広がり。小さいほど安定しています。'],
          ['平均の偏り／バー', '中心から前後左右のどちらに体重が寄っていたかの割合です。'],
          ['スタビログラム', '上から見た揺れの軌跡（青→緑→橙の順、●が平均位置）。'],
          ['時系列グラフ', '時間ごとの左右（青）・前後（橙）の揺れ。グラついた瞬間がわかります。'],
          isRombergBoth
            ? ['ロンベルグ率', '閉眼÷開眼の倍率。大きいほど視覚に頼って立っている目安です。']
            : ['安定度スコア', '揺れの速さと広がりから算出した分かりやすい目安点です。']
        ];

    const colW = 584;
    const colGap = 16;
    const startGuideY = guideY + 48;
    const rowStep = 26;
    for (let i = 0; i < guideItems.length; i += 1) {
      const col = i < 4 ? 0 : 1;
      const row = i % 4;
      const gx = guideX + 18 + col * (colW + colGap);
      const gy = startGuideY + row * rowStep;
      const [term, desc] = guideItems[i];
      ctx.fillStyle = '#fde68a';
      ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const termText = `・${term}：`;
      ctx.fillText(termText, gx, gy);
      const tw = ctx.measureText(termText).width;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      ctx.fillText(desc, gx + tw, gy);
    }

    // 出典・免責注記
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    if (showRef) {
      ctx.fillText(`出典：${STABILOMETRY_CITATION}`, 32, 942);
    } else {
      ctx.fillText('※ 基準値比較は開眼・両脚立位（60秒）計測時のみ表示', 32, 942);
    }
    ctx.textAlign = 'right';
    ctx.fillText('※ 端末傾き換算による目安値であり医療診断ではありません', out.width - 32, 942);

    const filename = `balance-report-${formatFileStamp()}.png`;
    const triggerDownload = (url) => {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    };

    if (typeof out.toBlob === 'function') {
      out.toBlob((blob) => {
        if (!blob) {
          triggerDownload(out.toDataURL('image/png'));
          return;
        }
        const url = URL.createObjectURL(blob);
        triggerDownload(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }, 'image/png');
    } else {
      triggerDownload(out.toDataURL('image/png'));
    }

    this.audioManager.playSoftPlace(true);
  }

  _showSensorError(text, detail = '') {
    this.statusOverlayEl?.classList.remove('is-hidden');
    this.statusSpinnerEl?.classList.add('is-hidden');
    this.statusActionsEl?.classList.remove('is-hidden');
    if (this.statusTextEl) this.statusTextEl.textContent = text;
    if (this.statusDetailEl) this.statusDetailEl.textContent = detail;
  }

  _hideOverlay() {
    this.statusOverlayEl?.classList.add('is-hidden');
  }
}
