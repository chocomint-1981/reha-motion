import { BaseGame } from '../../core/baseGame.js?v=0.4.0';
import { HAND_CONNECTIONS, HAND_LANDMARKS as LM } from '../../core/handDetector.js?v=0.4.0';

const CLEAR_COOLDOWN_SEC = 0.5;
const HOLD_THRESHOLD_SEC = 0.12;

const PROMPTS = {
  open: {
    id: 'open',
    label: 'パー（指をすべて開く）',
    shortLabel: 'パー',
    points: 10,
    category: 'gu_pa',
    icon: '🖐️',
    color: '#0ea5e9',
    isPinch: false
  },
  fist: {
    id: 'fist',
    label: 'グー（手をしっかり握る）',
    shortLabel: 'グー',
    points: 10,
    category: 'gu_pa',
    icon: '✊',
    color: '#f97316',
    isPinch: false
  },
  pinch_index: {
    id: 'pinch_index',
    label: '親指と人差し指で輪を作る',
    shortLabel: '人差し指つまみ',
    points: 30,
    category: 'pinch',
    targetTip: LM.INDEX_TIP,
    icon: '👌',
    color: '#10b981',
    isPinch: true
  },
  pinch_middle: {
    id: 'pinch_middle',
    label: '親指と中指で輪を作る',
    shortLabel: '中指つまみ',
    points: 30,
    category: 'pinch',
    targetTip: LM.MIDDLE_TIP,
    icon: '🤏',
    color: '#8b5cf6',
    isPinch: true
  },
  pinch_ring: {
    id: 'pinch_ring',
    label: '親指と薬指で輪を作る',
    shortLabel: '薬指つまみ',
    points: 30,
    category: 'pinch',
    targetTip: LM.RING_TIP,
    icon: '🤏',
    color: '#ec4899',
    isPinch: true
  },
  pinch_pinky: {
    id: 'pinch_pinky',
    label: '親指と小指で輪を作る',
    shortLabel: '小指つまみ',
    points: 30,
    category: 'pinch',
    targetTip: LM.PINKY_TIP,
    icon: '🤏',
    color: '#f59e0b',
    isPinch: true
  }
};

const PINCH_IDS = ['pinch_index', 'pinch_middle', 'pinch_ring', 'pinch_pinky'];
const ALL_IDS = ['open', 'fist', ...PINCH_IDS];
const FINGER_TIPS = [
  { tip: LM.INDEX_TIP, pip: LM.INDEX_PIP, mcp: LM.INDEX_MCP },
  { tip: LM.MIDDLE_TIP, pip: LM.MIDDLE_PIP, mcp: LM.MIDDLE_MCP },
  { tip: LM.RING_TIP, pip: LM.RING_PIP, mcp: LM.RING_MCP },
  { tip: LM.PINKY_TIP, pip: LM.PINKY_PIP, mcp: LM.PINKY_MCP }
];

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Game 4: 手指トレーニング（グーパー＆つまみ）
 * - HandLandmarker を使用し、手の骨格ラインを薄く表示
 * - お題を1つずつ大きく表示し、達成で効果音＋エフェクト＋得点加算（0.5秒クールダウン）
 */
export class FingerTrainingGame extends BaseGame {
  constructor(context) {
    super(context);
    this.currentPrompt = PROMPTS.open;
    this.lastPromptId = null;

    this.cooldown = 0;
    this.holdTime = 0;
    this.clearFlash = 0;
    this.elapsed = 0;

    this.score = 0;
    this.clearCount = 0;
    this.openCount = 0;
    this.fistCount = 0;
    this.pinchCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.handStatus = { left: false, right: false, leftDetected: false, rightDetected: false };
  }

  getRequiredModel() {
    return 'hand';
  }

  init() {
    this.cooldown = 0;
    this.holdTime = 0;
    this.clearFlash = 0;
    this.elapsed = 0;
    this.lastPromptId = null;

    this.score = 0;
    this.clearCount = 0;
    this.openCount = 0;
    this.fistCount = 0;
    this.pinchCount = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.handStatus = { left: false, right: false, leftDetected: false, rightDetected: false };

    this.currentPrompt = this._pickInitialPrompt();
    this.lastPromptId = this.currentPrompt.id;
  }

  _pickInitialPrompt() {
    const mode = this.settings.mode || 'mix';
    if (mode === 'pinch') return PROMPTS.pinch_index;
    return PROMPTS.open;
  }

  _pickNextPrompt() {
    const mode = this.settings.mode || 'mix';
    if (mode === 'gu_pa') {
      return this.lastPromptId === 'open' ? PROMPTS.fist : PROMPTS.open;
    }

    if (mode === 'pinch') {
      const candidates = PINCH_IDS.filter((id) => id !== this.lastPromptId);
      return PROMPTS[candidates[Math.floor(Math.random() * candidates.length)]];
    }

    // ミックス: グーパーとつまみの両方がバランスよく出るように抽選
    const lastWasPinch = this.lastPromptId?.startsWith('pinch_');
    let pool;
    if (lastWasPinch) {
      pool = Math.random() < 0.55 ? ['open', 'fist'] : PINCH_IDS.filter((id) => id !== this.lastPromptId);
    } else {
      pool = Math.random() < 0.55 ? PINCH_IDS : ALL_IDS.filter((id) => id !== this.lastPromptId);
    }
    return PROMPTS[pool[Math.floor(Math.random() * pool.length)]];
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'プレイ中は画面をクリックしてお題クリアをテストできます';
    }
    const hm = this.settings.handMode || 'right';
    if (hm === 'both') return '両手をカメラの前に見せて準備しましょう';
    if (hm === 'left') return '左手をカメラの前に見せて準備しましょう';
    return '右手をカメラの前に見せて準備しましょう';
  }

  onDebugClick(inputState, viewport) {
    if (this.cooldown > 0) return;
    const x = inputState?.pointer?.x ?? viewport.width * 0.5;
    const y = inputState?.pointer?.y ?? viewport.height * 0.55;
    this._completePrompt([{ x, y }]);
  }

  _getHandBySide(inputState, side) {
    const list = inputState?.handLandmarks || [];
    return list.find((h) => h.side === side) || null;
  }

  _evaluateGesture(hand, prompt) {
    const lm = hand?.landmarks;
    if (!lm || lm.length < 21) return false;

    const wrist = lm[LM.WRIST];
    const palmSize = Math.max(24, dist(wrist, lm[LM.MIDDLE_MCP]), dist(lm[LM.INDEX_MCP], lm[LM.PINKY_MCP]));

    if (prompt.id === 'open') {
      // パー: 4本指がしっかり伸び、親指も外へ開き、つまみ状態ではない
      const fingersExtended = FINGER_TIPS.every(
        ({ tip, pip, mcp }) =>
          dist(wrist, lm[tip]) > dist(wrist, lm[pip]) * 1.08 &&
          dist(wrist, lm[tip]) > dist(wrist, lm[mcp]) * 1.2
      );
      const thumbOpen = dist(lm[LM.THUMB_TIP], lm[LM.INDEX_MCP]) > palmSize * 0.4;
      const notPinching = FINGER_TIPS.every(
        ({ tip }) => dist(lm[LM.THUMB_TIP], lm[tip]) / palmSize > 0.42
      );
      return fingersExtended && thumbOpen && notPinching;
    }

    if (prompt.id === 'fist') {
      // グー: 4本指すべてが手のひら側にしっかり曲がっている
      return FINGER_TIPS.every(
        ({ tip, pip }) =>
          dist(wrist, lm[tip]) < dist(wrist, lm[pip]) * 1.08 &&
          dist(wrist, lm[tip]) < palmSize * 1.48
      );
    }

    if (prompt.isPinch) {
      const targetTipIdx = prompt.targetTip;
      const thumbTip = lm[LM.THUMB_TIP];
      const targetTip = lm[targetTipIdx];
      const targetRatio = dist(thumbTip, targetTip) / palmSize;

      if (targetRatio >= 0.38) return false;

      // グーとの誤判定防止: 他の指のいずれかが少し開いているか、親指・対象指先が非常に近いこと
      const otherExtended = FINGER_TIPS.some(
        ({ tip, pip }) =>
          tip !== targetTipIdx && dist(wrist, lm[tip]) > dist(wrist, lm[pip]) * 0.96
      );
      const veryClose = dist(thumbTip, targetTip) < dist(wrist, targetTip) * 0.42;
      if (!otherExtended && !veryClose) return false;

      // 対象の指先が親指に最も近い指であること（少し余裕を持たせて誤判定を軽減）
      const targetDist = dist(thumbTip, targetTip);
      const isClosest = FINGER_TIPS.every(
        ({ tip }) => tip === targetTipIdx || targetDist <= dist(thumbTip, lm[tip]) * 1.18
      );
      return isClosest;
    }

    return false;
  }

  update(dt, inputState) {
    this.elapsed += dt;
    this.clearFlash = Math.max(0, this.clearFlash - dt * 2.4);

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

    // クールダウン中（0.5秒）は判定を止め、終了時に次のお題へ切り替え
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      if (this.cooldown === 0) {
        this.currentPrompt = this._pickNextPrompt();
        this.lastPromptId = this.currentPrompt.id;
        this.holdTime = 0;
      }
      return;
    }

    if (inputState?.isDebugMouse) {
      return;
    }

    const handMode = this.settings.handMode || 'right';
    const leftHand = this._getHandBySide(inputState, 'left');
    const rightHand = this._getHandBySide(inputState, 'right');

    const leftMatch = leftHand ? this._evaluateGesture(leftHand, this.currentPrompt) : false;
    const rightMatch = rightHand ? this._evaluateGesture(rightHand, this.currentPrompt) : false;

    this.handStatus = {
      left: leftMatch,
      right: rightMatch,
      leftDetected: Boolean(leftHand),
      rightDetected: Boolean(rightHand)
    };

    let allMatched = false;
    const fxPoints = [];
    if (handMode === 'right') {
      allMatched = rightMatch;
      if (rightHand) fxPoints.push(rightHand.landmarks[LM.MIDDLE_MCP]);
    } else if (handMode === 'left') {
      allMatched = leftMatch;
      if (leftHand) fxPoints.push(leftHand.landmarks[LM.MIDDLE_MCP]);
    } else {
      allMatched = leftMatch && rightMatch;
      if (leftHand) fxPoints.push(leftHand.landmarks[LM.MIDDLE_MCP]);
      if (rightHand) fxPoints.push(rightHand.landmarks[LM.MIDDLE_MCP]);
    }

    if (allMatched) {
      this.holdTime += dt;
      if (this.holdTime >= HOLD_THRESHOLD_SEC) {
        this._completePrompt(fxPoints);
      }
    } else {
      this.holdTime = Math.max(0, this.holdTime - dt * 2.5);
    }
  }

  _completePrompt(fxPoints) {
    const p = this.currentPrompt;
    this.score += p.points;
    this.clearCount += 1;
    if (p.id === 'open') this.openCount += 1;
    else if (p.id === 'fist') this.fistCount += 1;
    else this.pinchCount += 1;

    this.audioManager.playFingerClear(p.isPinch);
    this.onScoreChange(this.score);
    this.onScorePopup({
      text: `+${p.points}!`,
      subText: `${p.shortLabel} クリア！`,
      isGold: p.isPinch,
      color: p.color
    });

    const palette = p.isPinch
      ? ['#fde047', p.color, '#ffffff']
      : [p.color, '#fde68a', '#ffffff'];
    for (const pt of fxPoints) {
      const count = p.isPinch ? 20 : 14;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const speed = 120 + Math.random() * 190;
        this.particles.push({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          gravity: 280,
          size: p.isPinch ? 6 + Math.random() * 6 : 5 + Math.random() * 5,
          color: palette[i % palette.length],
          age: 0,
          life: 0.55 + Math.random() * 0.22
        });
      }

      this.floatingTexts.push({
        x: pt.x,
        y: pt.y - 24,
        vy: -70,
        text: `+${p.points}!`,
        isGold: p.isPinch,
        age: 0,
        life: 0.72
      });
    }

    this.cooldown = CLEAR_COOLDOWN_SEC;
    this.holdTime = 0;
    this.clearFlash = 1;
  }

  renderCountdownOverlay(ctx, inputState) {
    this._renderHandSkeletons(ctx, inputState);
  }

  render(ctx, inputState, viewport) {
    // 1. 手の骨格ライン（薄く描画して認識を可視化）
    this._renderHandSkeletons(ctx, inputState);

    // 2. 上部のお題カード
    this._renderPromptCard(ctx, viewport);

    // 3. 未検出時／デバッグ時の案内ピル
    this._renderBottomHint(ctx, inputState, viewport);

    // 4. パーティクル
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

    // 5. ローカル得点テキスト
    for (const ft of this.floatingTexts) {
      const t = ft.age / ft.life;
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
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
  }

  _renderHandSkeletons(ctx, inputState) {
    const hands = inputState?.handLandmarks || [];
    if (hands.length === 0) return;

    const handMode = this.settings.handMode || 'right';
    const isPinchPrompt = this.currentPrompt.isPinch;

    for (const hand of hands) {
      const lm = hand.landmarks;
      if (!lm || lm.length < 21) continue;

      const isTargetHand = handMode === 'both' || handMode === hand.side;
      const isMatched = hand.side === 'right' ? this.handStatus.right : this.handStatus.left;

      ctx.save();
      ctx.globalAlpha = isTargetHand ? 0.72 : 0.28;

      // 骨格ライン
      ctx.strokeStyle = isMatched ? '#34d399' : hand.side === 'right' ? '#7dd3fc' : '#fdba74';
      ctx.lineWidth = isTargetHand ? 4.5 : 2.5;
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
        ctx.fillStyle = isMatched ? '#fde047' : isTip ? '#ffffff' : 'rgba(20, 184, 166, 0.9)';
        ctx.beginPath();
        ctx.arc(lm[i].x, lm[i].y, isTip ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // ピンチお題のときは親指先と対象指先をガイド表示
      if (isTargetHand && isPinchPrompt && this.currentPrompt.targetTip != null) {
        const thumb = lm[LM.THUMB_TIP];
        const target = lm[this.currentPrompt.targetTip];
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = isMatched ? '#fde047' : this.currentPrompt.color;
        ctx.lineWidth = 4;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(thumb.x, thumb.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of [thumb, target]) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 13, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = isMatched ? '#facc15' : this.currentPrompt.color;
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      }

      // 手首付近の「右手 / 左手」ラベル
      const wrist = lm[LM.WRIST];
      const label = hand.side === 'right' ? '右手' : '左手';
      ctx.globalAlpha = isTargetHand ? 0.92 : 0.45;
      ctx.font = '800 16px "Hiragino Sans", "Yu Gothic UI", sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + 20;
      const bh = 28;
      ctx.fillStyle = isMatched
        ? '#059669'
        : hand.side === 'right'
          ? 'rgba(2, 132, 199, 0.88)'
          : 'rgba(234, 88, 12, 0.88)';
      ctx.beginPath();
      ctx.roundRect(wrist.x - bw * 0.5, wrist.y + 14, bw, bh, 14);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, wrist.x, wrist.y + 14 + bh * 0.5 + 1);

      ctx.restore();
    }
  }

  _renderPromptCard(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const p = this.currentPrompt;
    const isClearing = this.cooldown > 0;
    const cardW = Math.min(W - 36, 700);
    const cardH = Math.min(116, Math.max(94, viewport.height * 0.145));
    const cardX = (W - cardW) * 0.5;
    const cardY = topHudHeight + 6;

    ctx.save();
    // 背景カード
    ctx.fillStyle = isClearing
      ? 'rgba(5, 150, 105, 0.94)'
      : 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = isClearing ? '#fde047' : p.color;
    ctx.lineWidth = isClearing ? 6 : 5;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();

    // 左端アイコン
    ctx.font = `${Math.round(cardH * 0.54)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isClearing ? '⭕' : p.icon, cardX + 54, cardY + cardH * 0.52);

    // お題タイトルテキスト
    const displayText = isClearing ? 'クリア！次のお題へ…' : p.label;
    const maxTextW = cardW - 210;
    let fontSize = Math.min(34, Math.max(22, cardW * 0.048));
    ctx.font = `900 ${Math.round(fontSize)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    while (fontSize > 18 && ctx.measureText(displayText).width > maxTextW) {
      fontSize -= 2;
      ctx.font = `900 ${Math.round(fontSize)}px "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textCenterY = this.settings.handMode === 'both' ? cardY + cardH * 0.39 : cardY + cardH * 0.5;
    ctx.fillText(displayText, cardX + 102, textCenterY);

    // 両手モード時の個別ステータス
    if (this.settings.handMode === 'both' && !isClearing) {
      const items = [
        { label: '左手', ok: this.handStatus.left },
        { label: '右手', ok: this.handStatus.right }
      ];
      items.forEach((item, idx) => {
        const bx = cardX + 102 + idx * 116;
        const by = cardY + cardH * 0.65;
        ctx.fillStyle = item.ok ? '#10b981' : 'rgba(255, 255, 255, 0.16)';
        ctx.beginPath();
        ctx.roundRect(bx, by, 102, 26, 13);
        ctx.fill();
        ctx.font = '800 15px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.ok ? `✓ ${item.label}` : `・${item.label}`, bx + 51, by + 13.5);
      });
    }

    // 右端の得点バッジ
    const badgeW = 92;
    const badgeH = 54;
    const badgeX = cardX + cardW - badgeW - 18;
    const badgeY = cardY + (cardH - badgeH) * 0.5;
    ctx.fillStyle = p.isPinch ? '#f59e0b' : p.color;
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 18);
    ctx.fill();

    ctx.font = '900 24px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = p.isPinch ? '#451a03' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${p.points}点`, badgeX + badgeW * 0.5, badgeY + badgeH * 0.5 + 1);

    // 達成ホールド進捗バー
    if (!isClearing && this.holdTime > 0) {
      const ratio = Math.min(1, this.holdTime / HOLD_THRESHOLD_SEC);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.roundRect(cardX + 18, cardY + cardH - 10, (cardW - 36) * ratio, 6, 3);
      ctx.fill();
    }

    ctx.restore();
  }

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';

    if (inputState?.isDebugMouse) {
      text = 'デバッグモード：画面をクリックするとお題クリアになります';
    } else {
      const mode = this.settings.handMode || 'right';
      const missingRight = (mode === 'right' || mode === 'both') && !this.handStatus.rightDetected;
      const missingLeft = (mode === 'left' || mode === 'both') && !this.handStatus.leftDetected;
      if (missingRight && missingLeft) {
        text = '両手をカメラの前にかざしてください';
      } else if (missingRight) {
        text = '右手をカメラの前にかざしてください';
      } else if (missingLeft) {
        text = '左手をカメラの前にかざしてください';
      }
    }

    if (!text) return;

    ctx.save();
    ctx.font = '800 20px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pillW = Math.min(W - 44, tw + 48);
    const pillH = 46;
    const pillX = (W - pillW) * 0.5;
    const pillY = H - pillH - 22;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 23);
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
      count: this.clearCount,
      countLabel: '達成数',
      countUnit: '回',
      aborted,
      breakdown: [
        { label: 'パー（10点）', count: this.openCount, unit: '回', color: '#0ea5e9' },
        { label: 'グー（10点）', count: this.fistCount, unit: '回', color: '#f97316' },
        { label: '指先つまみ（30点）', count: this.pinchCount, unit: '回', color: '#10b981' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
  }
}
