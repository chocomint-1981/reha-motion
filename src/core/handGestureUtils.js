import { HAND_CONNECTIONS, HAND_LANDMARKS as LM } from './handDetector.js?v=1.0.13';

export const PINCH_FINGERS = {
  index: { id: 'index', tip: LM.INDEX_TIP, label: '人差し指', short: '人', color: '#10b981' },
  middle: { id: 'middle', tip: LM.MIDDLE_TIP, label: '中指', short: '中', color: '#8b5cf6' },
  ring: { id: 'ring', tip: LM.RING_TIP, label: '薬指', short: '薬', color: '#ec4899' },
  pinky: { id: 'pinky', tip: LM.PINKY_TIP, label: '小指', short: '小', color: '#f59e0b' }
};

export const PINCH_FINGER_LIST = ['index', 'middle', 'ring', 'pinky'];

const FINGER_JOINTS = [
  { id: 'index', tip: LM.INDEX_TIP, pip: LM.INDEX_PIP, mcp: LM.INDEX_MCP },
  { id: 'middle', tip: LM.MIDDLE_TIP, pip: LM.MIDDLE_PIP, mcp: LM.MIDDLE_MCP },
  { id: 'ring', tip: LM.RING_TIP, pip: LM.RING_PIP, mcp: LM.RING_MCP },
  { id: 'pinky', tip: LM.PINKY_TIP, pip: LM.PINKY_PIP, mcp: LM.PINKY_MCP }
];

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Safari 互換の角丸矩形パス描画ヘルパー
 */
export function drawRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * 手ランドマークを解析して「グー」「パー」「指先つまみ」と座標を返す
 * @param {{ side: 'left' | 'right', landmarks: Array<{x:number,y:number,z?:number}> }} hand
 */
export function analyzeHand(hand) {
  const lm = hand?.landmarks;
  if (!lm || lm.length < 21) return null;

  const wrist = lm[LM.WRIST];
  const palmSize = Math.max(
    26,
    dist(wrist, lm[LM.MIDDLE_MCP]),
    dist(lm[LM.INDEX_MCP], lm[LM.PINKY_MCP])
  );

  // 手のひら中心（手首と4指MCPの平均）
  const centerNodes = [wrist, lm[LM.INDEX_MCP], lm[LM.MIDDLE_MCP], lm[LM.RING_MCP], lm[LM.PINKY_MCP]];
  const palmCenter = {
    x: centerNodes.reduce((s, p) => s + p.x, 0) / centerNodes.length,
    y: centerNodes.reduce((s, p) => s + p.y, 0) / centerNodes.length
  };

  const thumbTip = lm[LM.THUMB_TIP];
  const pinchPoints = {};
  const pinchRatios = {};

  let bestFingerId = 'index';
  let bestRatio = Infinity;

  let curledCount = 0;
  let extendedCount = 0;
  let tipWristSum = 0;

  for (const fj of FINGER_JOINTS) {
    const tip = lm[fj.tip];
    const pip = lm[fj.pip];
    const mcp = lm[fj.mcp];

    const tipToWrist = dist(wrist, tip);
    const pipToWrist = dist(wrist, pip);
    const mcpToWrist = dist(wrist, mcp);
    tipWristSum += tipToWrist;

    if (tipToWrist < pipToWrist * 1.1 && tipToWrist < palmSize * 1.54) {
      curledCount += 1;
    }
    if (tipToWrist > pipToWrist * 1.07 && tipToWrist > mcpToWrist * 1.2) {
      extendedCount += 1;
    }

    const ratio = dist(thumbTip, tip) / palmSize;
    pinchRatios[fj.id] = ratio;
    pinchPoints[fj.id] = {
      x: (thumbTip.x + tip.x) * 0.5,
      y: (thumbTip.y + tip.y) * 0.5
    };
    if (ratio < bestRatio) {
      bestRatio = ratio;
      bestFingerId = fj.id;
    }
  }

  const avgTipToWrist = tipWristSum / FINGER_JOINTS.length;
  const thumbOpen = dist(thumbTip, lm[LM.INDEX_MCP]) > palmSize * 0.36;

  // 明確なパー（離す操作）
  const isOpen = extendedCount >= 3 && avgTipToWrist > palmSize * 1.52 && (thumbOpen || extendedCount === 4);

  // 明確なグー（つかみ開始）
  const isFist = curledCount >= 3 && avgTipToWrist < palmSize * 1.48;

  // 把持継続用の緩めヒステリシス（移動中の角度変化で落ちにくくする）
  const isFistHold = !isOpen && curledCount >= 2 && avgTipToWrist < palmSize * 1.62;

  const bestPinch = {
    fingerId: bestFingerId,
    ratio: bestRatio,
    point: pinchPoints[bestFingerId]
  };

  /**
   * 指先つまみ判定
   * @param {'any' | 'index' | 'middle' | 'ring' | 'pinky'} requiredFinger
   * @param {boolean} isHolding 把持継続中なら緩い閾値を使用
   */
  const checkPinch = (requiredFinger = 'any', isHolding = false) => {
    const threshold = isHolding ? 0.56 : 0.42;

    if (requiredFinger === 'any') {
      const matched = bestPinch.ratio < threshold && (isHolding || !isOpen);
      return {
        matched,
        fingerId: bestPinch.fingerId,
        point: bestPinch.point,
        ratio: bestPinch.ratio
      };
    }

    const targetRatio = pinchRatios[requiredFinger];
    const targetPoint = pinchPoints[requiredFinger];
    if (typeof targetRatio !== 'number' || !targetPoint) {
      return { matched: false, fingerId: requiredFinger, point: palmCenter, ratio: 1 };
    }

    // 握りこぶしとの誤判定を防ぐ（開始時のみ、他の指が少し伸びているか親指先と極めて近いこと）
    let notPureFist = true;
    if (!isHolding) {
      const targetTip = lm[PINCH_FINGERS[requiredFinger].tip];
      const otherSlightlyOpen = FINGER_JOINTS.some(
        (fj) => fj.id !== requiredFinger && dist(wrist, lm[fj.tip]) > dist(wrist, lm[fj.pip]) * 0.94
      );
      const veryClose = dist(thumbTip, targetTip) < dist(wrist, targetTip) * 0.42;
      notPureFist = otherSlightlyOpen || veryClose;
    }

    const matched = targetRatio < threshold && notPureFist && (isHolding || !isOpen);
    return {
      matched,
      fingerId: requiredFinger,
      point: targetPoint,
      ratio: targetRatio
    };
  };

  return {
    side: hand.side,
    landmarks: lm,
    palmSize,
    palmCenter,
    thumbTip,
    pinchPoints,
    pinchRatios,
    bestPinch,
    isFist,
    isFistHold,
    isOpen,
    curledCount,
    extendedCount,
    checkPinch
  };
}

/**
 * カメラ映像上に手の骨格と把持・ピンチガイドを薄く描画する
 */
export function renderHandOverlay(
  ctx,
  analyzedHands,
  { handMode = 'both', highlightBySide = {}, pinchGuideBySide = {} } = {}
) {
  if (!analyzedHands || analyzedHands.length === 0) return;

  for (const h of analyzedHands) {
    const lm = h.landmarks;
    const isTarget = handMode === 'both' || handMode === h.side;
    const hl = highlightBySide[h.side]; // { mode: 'fist' | 'pinch' | 'open', color, fingerId? } | null
    const pinchGuide = pinchGuideBySide[h.side]; // 'any' | 'index' | ... | null

    ctx.save();
    ctx.globalAlpha = isTarget ? (hl ? 0.85 : 0.62) : 0.22;

    // 骨格ライン
    ctx.strokeStyle =
      hl?.color || (h.side === 'right' ? '#7dd3fc' : '#fdba74');
    ctx.lineWidth = hl ? 4.5 : isTarget ? 3.5 : 2;
    ctx.lineCap = 'round';
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(lm[a].x, lm[a].y);
      ctx.lineTo(lm[b].x, lm[b].y);
      ctx.stroke();
    }

    // 関節ドット
    for (let i = 0; i < lm.length; i += 1) {
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.fillStyle = hl ? '#fde047' : isTip ? '#ffffff' : 'rgba(20, 184, 166, 0.9)';
      ctx.beginPath();
      ctx.arc(lm[i].x, lm[i].y, isTip ? 5.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // ピンチガイド（親指先〜対象指先の点線）
    if (isTarget && pinchGuide && pinchGuide !== 'any' && PINCH_FINGERS[pinchGuide]) {
      const fDef = PINCH_FINGERS[pinchGuide];
      const thumb = lm[LM.THUMB_TIP];
      const tip = lm[fDef.tip];
      ctx.globalAlpha = 0.94;
      ctx.strokeStyle = hl ? '#fde047' : fDef.color;
      ctx.lineWidth = 3.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(thumb.x, thumb.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const pt of [thumb, tip]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = fDef.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    // 把持中のカーソルリング
    if (isTarget && hl) {
      const center =
        hl.mode === 'pinch' && hl.point
          ? hl.point
          : h.palmCenter;
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = hl.color || '#fde047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(center.x, center.y, hl.mode === 'pinch' ? 20 : 30, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 手首ラベル（右手 / 左手）
    if (isTarget) {
      const wrist = lm[LM.WRIST];
      const label = h.side === 'right' ? '右手' : '左手';
      ctx.globalAlpha = 0.88;
      ctx.font = '800 14px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const bw = ctx.measureText(label).width + 16;
      const bh = 24;
      ctx.fillStyle = h.side === 'right' ? 'rgba(2, 132, 199, 0.88)' : 'rgba(234, 88, 12, 0.88)';
      ctx.beginPath();
      drawRoundRect(ctx, wrist.x - bw * 0.5, wrist.y + 12, bw, bh, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, wrist.x, wrist.y + 12 + bh * 0.5 + 1);
    }

    ctx.restore();
  }
}
