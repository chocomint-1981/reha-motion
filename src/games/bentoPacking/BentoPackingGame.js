import { BaseGame } from '../../core/baseGame.js?v=1.0.0';
import {
  analyzeHand,
  drawRoundRect,
  PINCH_FINGER_LIST,
  PINCH_FINGERS,
  renderHandOverlay
} from '../../core/handGestureUtils.js?v=1.0.0';

const LARGE_FOODS = [
  { id: 'onigiri', name: 'おにぎり', emoji: '🍙', size: 'large', points: 10, color: '#334155', bg: '#f8fafc' },
  { id: 'chicken', name: 'からあげ', emoji: '🍗', size: 'large', points: 10, color: '#b45309', bg: '#fef3c7' },
  { id: 'tamago', name: 'たまご焼', emoji: '🍳', size: 'large', points: 10, color: '#d97706', bg: '#fef9c3' },
  { id: 'apple', name: 'リンゴ', emoji: '🍎', size: 'large', points: 10, color: '#dc2626', bg: '#fee2e2' },
  { id: 'ebifry', name: 'えびフライ', emoji: '🍤', size: 'large', points: 10, color: '#ea580c', bg: '#ffedd5' },
  { id: 'sandwich', name: 'サンド', emoji: '🥪', size: 'large', points: 10, color: '#ca8a04', bg: '#fef9c3' }
];

const SMALL_FOODS = [
  { id: 'tomato', name: 'ミニトマト', emoji: '🍅', size: 'small', points: 30, color: '#dc2626', bg: '#fee2e2' },
  { id: 'edamame', name: '枝豆', emoji: '🫛', size: 'small', points: 30, color: '#16a34a', bg: '#dcfce7' },
  { id: 'broccoli', name: 'ブロッコリー', emoji: '🥦', size: 'small', points: 30, color: '#15803d', bg: '#dcfce7' },
  { id: 'beans', name: '黒豆', emoji: '🫘', size: 'small', points: 30, color: '#78350f', bg: '#fef3c7' },
  { id: 'strawberry', name: 'いちご', emoji: '🍓', size: 'small', points: 30, color: '#e11d48', bg: '#ffe4e6' },
  { id: 'grapes', name: 'ぶどう', emoji: '🍇', size: 'small', points: 30, color: '#7c3aed', bg: '#ede9fe' }
];

const BENTO_MENUS = [
  'にっこり行楽弁当',
  '元気いっぱい弁当',
  '彩りバランス弁当',
  'ごちそうランチ箱',
  '春風ピクニック弁当'
];

const DROP_GRACE_SEC = 0.25;
const COMPLETE_ANIM_SEC = 1.05;

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Game 5: おべんとう箱つめ
 * - 大きい枠には「グー」でつかんで「パー」で置く（10点）
 * - 小さい枠には「指先つまみ」で運んで離す（30点、ランダム指指定は+10点）
 * - 全枠が埋まると「お弁当完成！+50点」演出で次のメニューへ
 */
export class BentoPackingGame extends BaseGame {
  constructor(context) {
    super(context);
    this.elapsed = 0;
    this.score = 0;
    this.completedBoxes = 0;
    this.largeCount = 0;
    this.smallCount = 0;

    this.menuTitle = BENTO_MENUS[0];
    this.menuIndex = 0;
    this.slots = [];
    this.trayItems = [];
    this.heldByHand = new Map(); // handSide -> item
    this.completingTimer = 0;
    this.wrongFlashSlotId = null;
    this.wrongFlashTimer = 0;
    this.nextItemId = 1;

    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;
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
    this.completedBoxes = 0;
    this.largeCount = 0;
    this.smallCount = 0;
    this.menuIndex = 0;
    this.completingTimer = 0;
    this.wrongFlashSlotId = null;
    this.wrongFlashTimer = 0;
    this.heldByHand.clear();
    this.particles = [];
    this.floatingTexts = [];
    this.hintBanner = { text: '', timer: 0 };
    this.lastMouseDown = false;

    this._createNewBento(viewport);
  }

  onResize(viewport) {
    this._relayoutBentoAndTray(viewport);
  }

  _getBoxRect(viewport) {
    const { width: W, height: H, topHudHeight } = viewport;
    const boxW = Math.min(460, Math.max(320, W * 0.44));
    const boxH = Math.min(286, Math.max(210, (H - topHudHeight) * 0.47));
    const boxX = (W - boxW) * 0.5;
    const boxY = H - boxH - 58;
    return { x: boxX, y: boxY, w: boxW, h: boxH };
  }

  _computeSlotRects(mode, box) {
    const pad = 16;
    const gap = 12;
    const innerX = box.x + pad;
    const innerY = box.y + pad;
    const innerW = box.w - pad * 2;
    const innerH = box.h - pad * 2;

    if (mode === 'gu_pa') {
      const cw = (innerW - gap) * 0.5;
      const ch = (innerH - gap) * 0.5;
      return [
        { idx: 0, size: 'large', x: innerX, y: innerY, w: cw, h: ch },
        { idx: 1, size: 'large', x: innerX + cw + gap, y: innerY, w: cw, h: ch },
        { idx: 2, size: 'large', x: innerX, y: innerY + ch + gap, w: cw, h: ch },
        { idx: 3, size: 'large', x: innerX + cw + gap, y: innerY + ch + gap, w: cw, h: ch }
      ];
    }

    if (mode === 'pinch') {
      const cw = (innerW - gap * 2) / 3;
      const ch = (innerH - gap) * 0.5;
      const list = [];
      for (let r = 0; r < 2; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          list.push({
            idx: r * 3 + c,
            size: 'small',
            x: innerX + c * (cw + gap),
            y: innerY + r * (ch + gap),
            w: cw,
            h: ch
          });
        }
      }
      return list;
    }

    // mix: 上段 大枠2 + 下段 小枠3（計5枠）
    const topH = innerH * 0.54 - gap * 0.5;
    const botH = innerH - topH - gap;
    const largeW = (innerW - gap) * 0.5;
    const smallW = (innerW - gap * 2) / 3;
    return [
      { idx: 0, size: 'large', x: innerX, y: innerY, w: largeW, h: topH },
      { idx: 1, size: 'large', x: innerX + largeW + gap, y: innerY, w: largeW, h: topH },
      { idx: 2, size: 'small', x: innerX, y: innerY + topH + gap, w: smallW, h: botH },
      { idx: 3, size: 'small', x: innerX + smallW + gap, y: innerY + topH + gap, w: smallW, h: botH },
      { idx: 4, size: 'small', x: innerX + (smallW + gap) * 2, y: innerY + topH + gap, w: smallW, h: botH }
    ];
  }

  _createNewBento(viewport) {
    const mode = this.settings.mode || 'mix';
    this.menuTitle = BENTO_MENUS[this.menuIndex % BENTO_MENUS.length];
    this.menuIndex += 1;

    const box = this._getBoxRect(viewport);
    const rects = this._computeSlotRects(mode, box);
    const largePool = shuffle(LARGE_FOODS);
    const smallPool = shuffle(SMALL_FOODS);
    let li = 0;
    let si = 0;

    this.slots = [];
    this.trayItems = [];
    this.heldByHand.clear();

    for (const r of rects) {
      const food = r.size === 'large'
        ? largePool[li++ % largePool.length]
        : smallPool[si++ % smallPool.length];
      const isSmall = r.size === 'small';
      let requiredFinger = null;
      if (isSmall) {
        if (this.settings.pinchFinger === 'index') requiredFinger = 'index';
        else if (this.settings.pinchFinger === 'random') {
          requiredFinger = PINCH_FINGER_LIST[Math.floor(Math.random() * PINCH_FINGER_LIST.length)];
        } else {
          requiredFinger = 'any';
        }
      }

      const slotId = `slot-${r.idx}`;
      this.slots.push({
        id: slotId,
        ...r,
        expectedSize: r.size,
        expectedFood: food,
        filledItem: null
      });

      this.trayItems.push({
        id: this.nextItemId++,
        slotId,
        ...food,
        requiredFinger,
        fingerBonus: isSmall && this.settings.pinchFinger === 'random' ? 10 : 0,
        homeX: 0,
        homeY: 0,
        x: 0,
        y: 0,
        radius: isSmall ? 34 : 44,
        side: 'right',
        isHighlighted: false
      });
    }

    this.trayItems = shuffle(this.trayItems);
    this._relayoutBentoAndTray(viewport);
  }

  _relayoutBentoAndTray(viewport) {
    const mode = this.settings.mode || 'mix';
    const box = this._getBoxRect(viewport);
    const rects = this._computeSlotRects(mode, box);

    this.slots.forEach((slot, i) => {
      if (rects[i]) {
        slot.x = rects[i].x;
        slot.y = rects[i].y;
        slot.w = rects[i].w;
        slot.h = rects[i].h;
      }
    });

    const handMode = this.settings.handMode || 'right';
    const { width: W, height: H, topHudHeight } = viewport;
    const minY = Math.max(topHudHeight + 110, 195);
    const maxY = Math.max(minY + 120, H - 105);

    const placeColumn = (items, colX) => {
      const n = items.length;
      if (n === 0) return;
      const step = n === 1 ? 0 : (maxY - minY) / (n - 1);
      items.forEach((item, idx) => {
        const y = n === 1 ? (minY + maxY) * 0.5 : minY + idx * step;
        item.homeX = colX;
        item.homeY = y;
        item.x = colX;
        item.y = y;
      });
    };

    const leftX = Math.max(82, box.x * 0.5);
    const rightX = Math.min(W - 82, box.x + box.w + (W - (box.x + box.w)) * 0.5);

    if (handMode === 'left') {
      // 全部左側に並べる（多い時は2列）
      if (this.trayItems.length <= 4) {
        this.trayItems.forEach((it) => { it.side = 'left'; });
        placeColumn(this.trayItems, leftX);
      } else {
        const half = Math.ceil(this.trayItems.length / 2);
        const col1 = this.trayItems.slice(0, half);
        const col2 = this.trayItems.slice(half);
        this.trayItems.forEach((it) => { it.side = 'left'; });
        placeColumn(col1, Math.max(58, leftX - 42));
        placeColumn(col2, Math.min(box.x - 54, leftX + 46));
      }
    } else if (handMode === 'right') {
      if (this.trayItems.length <= 4) {
        this.trayItems.forEach((it) => { it.side = 'right'; });
        placeColumn(this.trayItems, rightX);
      } else {
        const half = Math.ceil(this.trayItems.length / 2);
        const col1 = this.trayItems.slice(0, half);
        const col2 = this.trayItems.slice(half);
        this.trayItems.forEach((it) => { it.side = 'right'; });
        placeColumn(col1, Math.max(box.x + box.w + 54, rightX - 46));
        placeColumn(col2, Math.min(W - 58, rightX + 42));
      }
    } else {
      // 両手モード：左右トレイに分けて配置
      const leftItems = [];
      const rightItems = [];
      this.trayItems.forEach((it, idx) => {
        if (idx % 2 === 0) {
          it.side = 'left';
          leftItems.push(it);
        } else {
          it.side = 'right';
          rightItems.push(it);
        }
      });
      placeColumn(leftItems, leftX);
      placeColumn(rightItems, rightX);
    }
  }

  getCountdownHint(isDebugMouse) {
    if (isDebugMouse) {
      return 'おかずをドラッグしてお弁当箱の枠に入れてね';
    }
    const hm = this.settings.handMode || 'right';
    if (hm === 'both') return '両手で左右のおかずをお弁当箱へ詰めましょう';
    if (hm === 'left') return '左手でおかずをお弁当箱へ詰めましょう';
    return '右手でおかずをお弁当箱へ詰めましょう';
  }

  _showHint(text, duration = 1.6) {
    this.hintBanner = { text, timer: duration };
  }

  _spawnParticles(x, y, colors, count = 20) {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 130 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 300,
        size: 6 + Math.random() * 6,
        color: colors[i % colors.length],
        age: 0,
        life: 0.65 + Math.random() * 0.25
      });
    }
  }

  _addFloatingText(x, y, text, subText = '', isGold = false, color = '#ffffff') {
    this.floatingTexts.push({
      x,
      y,
      vy: -58,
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
    if (this.hintBanner.timer > 0) this.hintBanner.timer = Math.max(0, this.hintBanner.timer - dt);
    if (this.wrongFlashTimer > 0) {
      this.wrongFlashTimer = Math.max(0, this.wrongFlashTimer - dt);
      if (this.wrongFlashTimer === 0) this.wrongFlashSlotId = null;
    }

    this._updateEffects(dt);

    // 完成演出中
    if (this.completingTimer > 0) {
      this.completingTimer = Math.max(0, this.completingTimer - dt);
      if (this.completingTimer === 0) {
        this._createNewBento(viewport);
      }
      return;
    }

    this.highlightBySide = {};
    this.pinchGuideBySide = {};

    if (inputState?.isDebugMouse) {
      this.analyzedHands = [];
      this.handStatus = { rightDetected: true, leftDetected: true };
      this._updateDebugMouse(dt, inputState, viewport);
    } else {
      this._updateCameraHands(dt, inputState, viewport);
    }
  }

  _updateDebugMouse(dt, inputState, viewport) {
    const px = inputState?.pointer?.x ?? viewport.width * 0.5;
    const py = inputState?.pointer?.y ?? viewport.height * 0.5;
    const isDown = Boolean(inputState?.pointer?.isDown);
    const justPressed = isDown && !this.lastMouseDown;
    const justReleased = !isDown && this.lastMouseDown;
    this.lastMouseDown = isDown;

    const held = this.heldByHand.get('mouse');
    for (const item of this.trayItems) {
      item.isHighlighted = !held && Math.hypot(px - item.x, py - item.y) <= item.radius + 36;
    }

    if (justPressed && !held) {
      let closest = null;
      let bestD = Infinity;
      for (const item of this.trayItems) {
        const d = Math.hypot(px - item.x, py - item.y);
        if (d <= item.radius + 36 && d < bestD) {
          bestD = d;
          closest = item;
        }
      }
      if (closest) {
        this._grabItem('mouse', closest, { x: px, y: py });
      }
    } else if (held) {
      held.x += (px - held.x) * Math.min(1, dt * 18);
      held.y += (py - held.y) * Math.min(1, dt * 18);
      if (justReleased) {
        this._releaseItem('mouse', viewport);
      }
    }
  }

  _updateCameraHands(dt, inputState, viewport) {
    const handMode = this.settings.handMode || 'right';
    const rawHands = inputState?.handLandmarks || [];
    this.analyzedHands = rawHands.map((h) => analyzeHand(h)).filter(Boolean);

    this.handStatus = {
      rightDetected: this.analyzedHands.some((h) => h.side === 'right'),
      leftDetected: this.analyzedHands.some((h) => h.side === 'left')
    };

    for (const item of this.trayItems) {
      item.isHighlighted = false;
    }

    const targetSides = handMode === 'both' ? ['left', 'right'] : [handMode];

    for (const side of targetSides) {
      const h = this.analyzedHands.find((hand) => hand.side === side);
      const held = this.heldByHand.get(side);

      if (held) {
        const isSmall = held.size === 'small';
        if (isSmall && held.requiredFinger) {
          this.pinchGuideBySide[side] = held.requiredFinger;
        }

        if (!h) {
          held.graceTimer += dt;
          if (held.graceTimer >= DROP_GRACE_SEC) {
            this._releaseItem(side, viewport);
          }
          continue;
        }

        const pinchRes = isSmall ? h.checkPinch(held.requiredFinger || 'any', true) : null;
        const cursor = isSmall ? (pinchRes?.point || h.palmCenter) : h.palmCenter;
        const stillHolding = isSmall ? pinchRes.matched : h.isFistHold;
        const explicitRelease = isSmall ? !pinchRes.matched : h.isOpen;

        held.x += (cursor.x - held.x) * Math.min(1, dt * 18);
        held.y += (cursor.y - held.y) * Math.min(1, dt * 18);

        this.highlightBySide[side] = {
          mode: isSmall ? 'pinch' : 'fist',
          point: cursor,
          color: '#facc15'
        };

        if (stillHolding) {
          held.graceTimer = 0;
        } else if (explicitRelease && !isSmall) {
          this._releaseItem(side, viewport);
        } else {
          held.graceTimer += dt;
          if (held.graceTimer >= DROP_GRACE_SEC) {
            this._releaseItem(side, viewport);
          }
        }
        continue;
      }

      // 空き手のとき、近くの食材を吸着候補としてチェック
      if (!h) continue;
      let nearest = null;
      let bestDist = Infinity;
      let nearestCursor = h.palmCenter;
      let nearestGrabbed = false;

      for (const item of this.trayItems) {
        const isSmall = item.size === 'small';
        const pinchRes = isSmall ? h.checkPinch(item.requiredFinger || 'any', false) : null;
        const cursor = isSmall ? (pinchRes?.point || h.palmCenter) : h.palmCenter;
        const d = Math.hypot(cursor.x - item.x, cursor.y - item.y);
        const grabR = item.radius + 42;
        if (d <= grabR && d < bestDist) {
          bestDist = d;
          nearest = item;
          nearestCursor = cursor;
          nearestGrabbed = isSmall ? pinchRes.matched : h.isFist;
        }
      }

      if (nearest) {
        nearest.isHighlighted = true;
        if (nearest.size === 'small' && nearest.requiredFinger) {
          this.pinchGuideBySide[side] = nearest.requiredFinger;
        }
        if (nearestGrabbed) {
          this._grabItem(side, nearest, nearestCursor);
          this.highlightBySide[side] = {
            mode: nearest.size === 'small' ? 'pinch' : 'fist',
            point: nearestCursor,
            color: '#34d399'
          };
        }
      }
    }
  }

  _grabItem(handKey, item, cursor) {
    const idx = this.trayItems.indexOf(item);
    if (idx >= 0) this.trayItems.splice(idx, 1);
    item.graceTimer = 0;
    item.x = cursor.x;
    item.y = cursor.y;
    this.heldByHand.set(handKey, item);
    this.audioManager.playGrab(item.size === 'small');
  }

  _releaseItem(handKey, viewport) {
    const item = this.heldByHand.get(handKey);
    if (!item) return;
    this.heldByHand.delete(handKey);

    // 同じ食材の空き枠、なければ同サイズの空き枠を探す（広めのスナップ余白24px）
    const margin = 24;
    const hitSlot = this.slots.find(
      (s) =>
        !s.filledItem &&
        item.x >= s.x - margin &&
        item.x <= s.x + s.w + margin &&
        item.y >= s.y - margin &&
        item.y <= s.y + s.h + margin
    );

    if (hitSlot && hitSlot.expectedSize === item.size) {
      // 正しい大きさの枠に入った！（同じおかずの枠を優先して収める）
      const exactSlot = this.slots.find((s) => !s.filledItem && s.id === item.slotId);
      const targetSlot = hitSlot.id === item.slotId || !exactSlot ? hitSlot : hitSlot;
      targetSlot.filledItem = item;

      const isSmall = item.size === 'small';
      const gained = item.points + (item.fingerBonus || 0);
      this.score += gained;
      if (isSmall) this.smallCount += 1;
      else this.largeCount += 1;

      this.onScoreChange(this.score);
      this.audioManager.playSoftPlace(isSmall);

      const cx = targetSlot.x + targetSlot.w * 0.5;
      const cy = targetSlot.y + targetSlot.h * 0.5;
      this._addFloatingText(cx, cy - 18, `+${gained}!`, item.name, isSmall, item.color);
      this._spawnParticles(cx, cy, [item.color, '#fde68a', '#ffffff'], 12);

      // 全枠が埋まったら完成！
      if (this.slots.every((s) => s.filledItem)) {
        this._completeBento(viewport);
      }
      return;
    }

    // 違う枠 or 箱外 → 減点なしでトレイへ戻す＋やさしい案内
    item.x = item.homeX;
    item.y = item.homeY;
    this.trayItems.push(item);

    const correctSlot = this.slots.find((s) => !s.filledItem && s.id === item.slotId)
      || this.slots.find((s) => !s.filledItem && s.expectedSize === item.size);
    if (correctSlot) {
      this.wrongFlashSlotId = correctSlot.id;
      this.wrongFlashTimer = 1.1;
    }

    if (hitSlot && hitSlot.expectedSize !== item.size) {
      this._showHint(
        item.size === 'large'
          ? '大きいおかずは上の大きな枠に入れよう！'
          : '小さいおかずは下の小さな枠に入れよう！',
        1.7
      );
    } else {
      this._showHint('光っている枠の上まで運んで離そう！', 1.4);
    }
  }

  _completeBento(viewport) {
    this.completedBoxes += 1;
    this.score += 50;
    this.completingTimer = COMPLETE_ANIM_SEC;

    this.onScoreChange(this.score);
    this.audioManager.playBentoComplete();
    this.onScorePopup({
      text: 'お弁当完成！ +50',
      subText: `${this.menuTitle}（${this.completedBoxes}箱目）`,
      isGold: true
    });

    const box = this._getBoxRect(viewport);
    const cx = box.x + box.w * 0.5;
    const cy = box.y + box.h * 0.5;
    this._spawnParticles(cx, cy, ['#fde047', '#f97316', '#34d399', '#38bdf8', '#ffffff'], 34);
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
    this._renderBentoBox(ctx, viewport);
    if (!inputState?.isDebugMouse) {
      const rawHands = inputState?.handLandmarks || [];
      const analyzed = rawHands.map((h) => analyzeHand(h)).filter(Boolean);
      renderHandOverlay(ctx, analyzed, { handMode: this.settings.handMode || 'right' });
    }
  }

  render(ctx, inputState, viewport) {
    // 1. 上部ステータス（メニュー名・完成箱数）
    this._renderTopStatus(ctx, viewport);

    // 2. 中央下のお弁当箱と仕切り枠
    this._renderBentoBox(ctx, viewport);

    // 3. 左右トレイの未配置おかず
    this._renderTrayItems(ctx);

    // 4. 手で運んでいるおかず
    for (const item of this.heldByHand.values()) {
      this._renderFoodToken(ctx, item.x, item.y, item, true);
    }

    // 5. 手の骨格ガイド（カメラ時）
    if (!inputState?.isDebugMouse) {
      renderHandOverlay(ctx, this.analyzedHands, {
        handMode: this.settings.handMode || 'right',
        highlightBySide: this.highlightBySide,
        pinchGuideBySide: this.pinchGuideBySide
      });
    }

    // 6. 完成お祝いスタンプオーバーレイ
    if (this.completingTimer > 0) {
      this._renderCompleteStamp(ctx, viewport);
    }

    // 7. エフェクト
    this._renderEffects(ctx);

    // 8. 下部ヒントピル
    this._renderBottomHint(ctx, inputState, viewport);
  }

  _renderTopStatus(ctx, viewport) {
    const { width: W, topHudHeight } = viewport;
    const y = topHudHeight + 8;
    const text = `🍱 ${this.menuTitle}　｜　完成：${this.completedBoxes}箱`;

    ctx.save();
    ctx.font = '900 21px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const bw = Math.min(W - 40, ctx.measureText(text).width + 42);
    const bh = 44;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    drawRoundRect(ctx, W * 0.5 - bw * 0.5, y, bw, bh, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W * 0.5, y + bh * 0.5 + 1);
    ctx.restore();
  }

  _renderBentoBox(ctx, viewport) {
    const box = this._getBoxRect(viewport);
    const heldItems = Array.from(this.heldByHand.values());
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 8);

    ctx.save();
    // 影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.beginPath();
    drawRoundRect(ctx, box.x + 6, box.y + 10, box.w, box.h, 24);
    ctx.fill();

    // お弁当箱本体（木目・漆風）
    ctx.fillStyle = '#7c2d12';
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 5;
    ctx.beginPath();
    drawRoundRect(ctx, box.x, box.y, box.w, box.h, 24);
    ctx.fill();
    ctx.stroke();

    // 各仕切り枠
    for (const slot of this.slots) {
      const matchesHeld =
        !slot.filledItem && heldItems.some((it) => it.size === slot.expectedSize);
      const isWrongFlash = this.wrongFlashSlotId === slot.id && this.wrongFlashTimer > 0;
      const isExactHeld =
        !slot.filledItem && heldItems.some((it) => it.slotId === slot.id);

      ctx.fillStyle = slot.filledItem
        ? '#fefce8'
        : isWrongFlash
          ? 'rgba(250, 204, 21, 0.55)'
          : matchesHeld
            ? `rgba(52, 211, 153, ${0.24 + pulse * 0.18})`
            : 'rgba(255, 251, 235, 0.9)';
      ctx.strokeStyle = isWrongFlash || isExactHeld
        ? '#facc15'
        : matchesHeld
          ? '#34d399'
          : '#b45309';
      ctx.lineWidth = matchesHeld || isWrongFlash ? 4.5 : 3;
      ctx.beginPath();
      drawRoundRect(ctx, slot.x, slot.y, slot.w, slot.h, 16);
      ctx.fill();
      ctx.stroke();

      const cx = slot.x + slot.w * 0.5;
      const cy = slot.y + slot.h * 0.5;

      if (slot.filledItem) {
        ctx.font = `${Math.round(Math.min(slot.w, slot.h) * 0.62)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(slot.filledItem.emoji, cx, cy + 2);
      } else {
        // 空き枠シルエットガイド
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.font = `${Math.round(Math.min(slot.w, slot.h) * 0.5)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(slot.expectedFood.emoji, cx, cy - 8);
        ctx.restore();

        ctx.font = '800 13px "Hiragino Sans", "Yu Gothic UI", sans-serif';
        ctx.fillStyle = matchesHeld ? '#065f46' : '#78350f';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const hint = matchesHeld
          ? slot.expectedSize === 'large'
            ? 'ここでパー！'
            : 'ここで離そう！'
          : `${slot.expectedFood.name}`;
        ctx.fillText(hint, cx, slot.y + slot.h - 14);
      }
    }

    ctx.restore();
  }

  _renderTrayItems(ctx) {
    for (const item of this.trayItems) {
      this._renderFoodToken(ctx, item.x, item.y, item, item.isHighlighted);
    }
  }

  _renderFoodToken(ctx, x, y, item, highlighted = false) {
    const r = item.radius;
    const isSmall = item.size === 'small';
    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = item.bg || '#ffffff';
    ctx.strokeStyle = highlighted ? '#facc15' : item.color || '#0f766e';
    ctx.lineWidth = highlighted ? 5.5 : 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = `${Math.round(r * 1.12)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.emoji, 0, 2);

    // 動作ヒントの小さなピル
    let actionShort = isSmall ? 'つまむ' : 'グー';
    if (isSmall && item.requiredFinger && item.requiredFinger !== 'any') {
      const f = PINCH_FINGERS[item.requiredFinger];
      if (f) {
        actionShort = `${f.short}指`;
      }
    }
    ctx.font = '900 12px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    const pw = ctx.measureText(actionShort).width + 14;
    ctx.fillStyle = isSmall ? '#059669' : '#ea580c';
    ctx.beginPath();
    drawRoundRect(ctx, -pw * 0.5, r - 8, pw, 20, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(actionShort, 0, r + 2.5);

    ctx.restore();
  }

  _renderCompleteStamp(ctx, viewport) {
    const box = this._getBoxRect(viewport);
    const t = 1 - this.completingTimer / COMPLETE_ANIM_SEC;
    const scale = t < 0.25 ? 0.5 + (t / 0.25) * 0.6 : 1.1 - Math.min(0.1, (t - 0.25) * 0.4);

    ctx.save();
    ctx.translate(box.x + box.w * 0.5, box.y + box.h * 0.5);
    ctx.scale(scale, scale);

    ctx.fillStyle = 'rgba(250, 204, 21, 0.94)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    drawRoundRect(ctx, -180, -54, 360, 108, 28);
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 36px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillStyle = '#451a03';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🍱 お弁当完成！', 0, -12);
    ctx.font = '900 24px "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.fillText('ボーナス +50点 ✨', 0, 26);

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
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.isGold ? '#fde047' : '#ffffff';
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

  _renderBottomHint(ctx, inputState, viewport) {
    const { width: W, height: H } = viewport;
    let text = '';

    if (this.hintBanner.timer > 0) {
      text = this.hintBanner.text;
    } else if (inputState?.isDebugMouse) {
      text = 'デバッグ：おかずをドラッグしてお弁当箱の枠に置こう';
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
    const pillY = H - pillH - 10;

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
      count: this.completedBoxes,
      countLabel: '完成したお弁当',
      countUnit: '箱',
      aborted,
      breakdown: [
        { label: '完成したお弁当', count: this.completedBoxes, unit: '箱', color: '#f59e0b' },
        { label: '大きいおかず（グー→パー）', count: this.largeCount, unit: '個', color: '#ea580c' },
        { label: '小さいおかず（つまみ）', count: this.smallCount, unit: '個', color: '#10b981' }
      ]
    };
  }

  destroy() {
    this.particles = [];
    this.floatingTexts = [];
    this.heldByHand.clear();
  }
}
