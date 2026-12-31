const VOLUME_STORAGE_KEY = 'reha-motion-volume';
const MUTED_STORAGE_KEY = 'reha-motion-muted';

/**
 * Web Audio API を使った効果音マネージャー
 * - 外部音声ファイル不要
 * - マスターゲインで全5ゲームの音量を一括調整（localStorage で永続化）
 * - iPad Safari 対策として最初のタップ時に AudioContext をアンロックする
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.volume = 0.8;
    this.lastNonZeroVolume = 0.8;
    this.noiseBuffer = null;

    this._loadSettings();
  }

  _loadSettings() {
    try {
      const savedVol = window.localStorage?.getItem(VOLUME_STORAGE_KEY);
      if (savedVol !== null) {
        const parsed = Number(savedVol);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          this.volume = parsed;
          if (parsed > 0) {
            this.lastNonZeroVolume = parsed;
          }
        }
      }
      const savedMuted = window.localStorage?.getItem(MUTED_STORAGE_KEY);
      if (savedMuted !== null) {
        this.muted = savedMuted === 'true';
      }
      if (this.volume === 0) {
        this.muted = true;
      }
    } catch {
      // localStorage が使えない環境は無視
    }
  }

  _persistSettings() {
    try {
      window.localStorage?.setItem(VOLUME_STORAGE_KEY, String(this.volume));
      window.localStorage?.setItem(MUTED_STORAGE_KEY, String(this.muted));
    } catch {
      // 無視
    }
  }

  _applyMasterGain() {
    if (!this.masterGain || !this.ctx) return;
    const target = this.muted ? 0 : this.volume;
    try {
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  _configureAudioSession() {
    try {
      if ('audioSession' in navigator && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // 未対応環境は無視
    }
  }

  _ensureContext() {
    this._configureAudioSession();
    if (this.ctx && this.ctx.state === 'closed') {
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.ctx.addEventListener('statechange', () => {
        if (!this.muted && this.ctx && (this.ctx.state === 'interrupted' || this.ctx.state === 'suspended')) {
          this.ctx.resume().catch(() => {});
        }
      });
      this._createNoiseBuffer();
    }
    return this.ctx;
  }

  isRunning() {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.25);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  /**
   * ユーザー操作で呼び出し、iPad Safari の再生ロックや interrupted 状態を解除する
   */
  unlock() {
    this._configureAudioSession();
    const ctx = this._ensureContext();
    if (!ctx) return;

    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
    }

    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // 古いブラウザでの無音バッファ失敗は無視
    }
  }

  getVolume() {
    return this.volume;
  }

  setVolume(value) {
    const clamped = Math.max(0, Math.min(1, Number(value)));
    if (!Number.isFinite(clamped)) return this.volume;
    this.volume = clamped;
    if (clamped > 0) {
      this.lastNonZeroVolume = clamped;
      this.muted = false;
    } else {
      this.muted = true;
    }
    this._applyMasterGain();
    this._persistSettings();
    return this.volume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.muted && this.volume === 0) {
      this.volume = this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 0.8;
    }
    this._applyMasterGain();
    this._persistSettings();
  }

  isMuted() {
    return this.muted || this.volume <= 0;
  }

  toggleMute() {
    if (this.isMuted()) {
      this.muted = false;
      if (this.volume === 0) {
        this.volume = this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 0.8;
      }
    } else {
      this.muted = true;
    }
    this._applyMasterGain();
    this._persistSettings();
    return this.isMuted();
  }

  _canPlay() {
    if (this.muted || this.volume <= 0) return false;
    const ctx = this._ensureContext();
    if (!ctx || !this.masterGain) return false;
    if (ctx.state !== 'running') {
      // iPad Safari の suspended / interrupted の両方を復帰させる
      ctx.resume().catch(() => {});
    }
    return true;
  }

  playUiTap() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.04);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playCountdownTick(num = 3) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freqMap = { 3: 494, 2: 523, 1: 587 };
    const freq = freqMap[num] ?? 523;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playStartChime() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, delay: 0, dur: 0.18 }, // C5
      { freq: 783.99, delay: 0.11, dur: 0.34 } // G5
    ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  /**
   * 通常風船の心地よい破裂音
   * @param {'large' | 'medium' | 'small'} sizeType
   */
  playPop(sizeType = 'medium') {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const presets = {
      large: { f0: 270, f1: 520, dur: 0.12, filterFreq: 900, gain: 0.24 },
      medium: { f0: 380, f1: 740, dur: 0.105, filterFreq: 1350, gain: 0.22 },
      small: { f0: 540, f1: 980, dur: 0.095, filterFreq: 1900, gain: 0.2 }
    };
    const p = presets[sizeType] ?? presets.medium;

    // ぽんっ！という丸みのあるスイープ音
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(p.f0, now);
    osc.frequency.exponentialRampToValueAtTime(p.f1, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(p.f0 * 0.75, now + p.dur);

    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(p.gain, now + 0.008);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + p.dur + 0.02);

    // パンっという軽いノイズバースト
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(p.filterFreq, now);
      filter.Q.setValueAtTime(1.4, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.18, now + 0.004);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.085);
    }
  }

  /**
   * 金の風船用の特別なきらきら効果音
   */
  playGoldSparkle() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 最初に心地よい破裂音も重ねる
    this.playPop('small');

    // きらきら高音アルペジオ（C6, E6, G6, B6, C7）
    const sparkleNotes = [1046.5, 1318.5, 1568.0, 1975.5, 2093.0];
    sparkleNotes.forEach((freq, idx) => {
      const start = now + 0.02 + idx * 0.045;
      const dur = 0.28 + idx * 0.05;

      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(freq * 1.5, start);

      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.04, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      harmonic.connect(harmGain);
      harmGain.connect(gain);
      gain.connect(this.masterGain);

      osc.start(start);
      harmonic.start(start);
      osc.stop(start + dur + 0.02);
      harmonic.stop(start + dur + 0.02);
    });
  }

  playFinishFanfare() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const melody = [
      { freq: 523.25, delay: 0, dur: 0.2 }, // C5
      { freq: 659.25, delay: 0.12, dur: 0.2 }, // E5
      { freq: 783.99, delay: 0.24, dur: 0.2 }, // G5
      { freq: 1046.5, delay: 0.36, dur: 0.55 } // C6
    ];

    for (const note of melody) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.04);
    }
  }

  /**
   * 果物キャッチ時の心地よいチャイム音（Game 2）
   * @param {'large' | 'medium' | 'small'} tier
   */
  playCatch(tier = 'medium') {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const pairs = {
      large: [523.25, 659.25], // C5 -> E5
      medium: [587.33, 739.99], // D5 -> F#5
      small: [659.25, 880.0] // E5 -> A5
    };
    const [f1, f2] = pairs[tier] ?? pairs.medium;

    [f1, f2].forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const dur = idx === 0 ? 0.11 : 0.2;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }

  /**
   * イガグリ等のお邪魔アイテム用の低いブザー音（Game 2）
   */
  playPenaltyBuzzer() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, now);

    const buzzGain = ctx.createGain();
    buzzGain.gain.setValueAtTime(0.0001, now);
    buzzGain.gain.linearRampToValueAtTime(0.2, now + 0.015);
    buzzGain.gain.setValueAtTime(0.18, now + 0.18);
    buzzGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(150, now);
    osc1.frequency.linearRampToValueAtTime(112, now + 0.26);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(144, now);
    osc2.frequency.linearRampToValueAtTime(106, now + 0.26);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(buzzGain);
    buzzGain.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.29);
    osc2.stop(now + 0.29);
  }

  /**
   * 立ち上がり完了時の達成音（Game 3・3段階対応）
   * @param {1 | 2 | 3 | boolean} tier 1: ちょい上げ(10点), 2: 通常クリア(30点), 3: しっかり伸展(50点)
   */
  playStandRep(tier = 2) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const normalizedTier =
      typeof tier === 'boolean' ? (tier ? 3 : 2) : tier;

    const noteSets = {
      1: [
        { freq: 523.25, delay: 0, dur: 0.14 }, // C5
        { freq: 659.25, delay: 0.08, dur: 0.24 } // E5
      ],
      2: [
        { freq: 783.99, delay: 0, dur: 0.15 }, // G5
        { freq: 1046.5, delay: 0.075, dur: 0.28 } // C6
      ],
      3: [
        { freq: 783.99, delay: 0, dur: 0.18 }, // G5
        { freq: 987.77, delay: 0.055, dur: 0.2 }, // B5
        { freq: 1174.66, delay: 0.11, dur: 0.24 }, // D6
        { freq: 1567.98, delay: 0.165, dur: 0.34 } // G6
      ]
    };

    const notes = noteSets[normalizedTier] || noteSets[2];
    const isFull = normalizedTier === 3;

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isFull ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(isFull ? 0.18 : 0.2, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.03);
    }
  }

  /**
   * 基準姿勢登録完了のやさしい確認音
   */
  playCalibrationConfirm() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, delay: 0, dur: 0.14 }, // C5
      { freq: 783.99, delay: 0.08, dur: 0.24 } // G5
    ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  /**
   * 手指トレーニング達成音（Game 4）
   * @param {boolean} isPinch true のとき指先つまみ（30点）
   */
  playFingerClear(isPinch = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const notes = isPinch
      ? [
          { freq: 880.0, delay: 0, dur: 0.16 }, // A5
          { freq: 1108.73, delay: 0.06, dur: 0.18 }, // C#6
          { freq: 1318.51, delay: 0.12, dur: 0.28 } // E6
        ]
      : [
          { freq: 659.25, delay: 0, dur: 0.13 }, // E5
          { freq: 880.0, delay: 0.065, dur: 0.22 } // A5
        ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isPinch ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(isPinch ? 0.18 : 0.2, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.03);
    }
  }

  /**
   * 食材をつかむ／つまむときの軽快な音（Game 4 / 5）
   * @param {boolean} isSmall true のとき指先つまみ
   */
  playGrab(isSmall = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isSmall ? 'sine' : 'triangle';
    const f0 = isSmall ? 580 : 340;
    const f1 = isSmall ? 840 : 490;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + 0.06);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * そっと着地／お弁当枠へ収まったときの心地よいチャイム音（Game 4 / 5）
   * @param {boolean} isSmall true のとき指先つまみ食材（高め）
   */
  playSoftPlace(isSmall = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = isSmall
      ? [
          { freq: 659.25, delay: 0, dur: 0.12 }, // E5
          { freq: 987.77, delay: 0.055, dur: 0.24 } // B5
        ]
      : [
          { freq: 523.25, delay: 0, dur: 0.11 }, // C5
          { freq: 659.25, delay: 0.055, dur: 0.22 } // E5
        ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isSmall ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.19, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  /**
   * 高い位置から落として跳ねたときの「ボヨン」音（Game 4）
   */
  playBounce() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.16);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /**
   * タワー崩壊時のコミカルな下降ガラガラ音（Game 4）
   */
  playTowerCollapse() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const notes = [
      { freq: 440, delay: 0, dur: 0.14 },
      { freq: 349.23, delay: 0.09, dur: 0.14 },
      { freq: 261.63, delay: 0.18, dur: 0.18 },
      { freq: 174.61, delay: 0.29, dur: 0.34 }
    ];
    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);
      osc.frequency.linearRampToValueAtTime(note.freq * 0.72, start + note.dur);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.03);
    }

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(700, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 0.3);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.18, now + 0.01);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.25);
    }
  }

  /**
   * お弁当完成時の華やかな達成ファンファーレ（Game 5）
   */
  playBentoComplete() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const melody = [
      { freq: 523.25, delay: 0, dur: 0.16 }, // C5
      { freq: 659.25, delay: 0.08, dur: 0.16 }, // E5
      { freq: 783.99, delay: 0.16, dur: 0.18 }, // G5
      { freq: 1046.5, delay: 0.25, dur: 0.36 }, // C6
      { freq: 1318.51, delay: 0.34, dur: 0.44 } // E6
    ];

    for (const note of melody) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.03);
    }
  }

  /**
   * もぐらたたきヒット時の軽快な「ポカッ！」音（Game 1）
   * @param {boolean} isGold true のとき金モグラ（きらきら音を重ねる）
   */
  playMoleHit(isGold = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGold ? 460 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(isGold ? 780 : 190, now + 0.085);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isGold ? 1800 : 1100, now);
      filter.Q.setValueAtTime(1.6, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.16, now + 0.004);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.065);
    }

    if (isGold) {
      const sparkle = [1046.5, 1318.5, 1568.0, 2093.0];
      sparkle.forEach((freq, idx) => {
        const start = now + 0.02 + idx * 0.04;
        const sOsc = ctx.createOscillator();
        const sGain = ctx.createGain();
        sOsc.type = 'triangle';
        sOsc.frequency.setValueAtTime(freq, start);
        sGain.gain.setValueAtTime(0.0001, start);
        sGain.gain.linearRampToValueAtTime(0.14, start + 0.01);
        sGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
        sOsc.connect(sGain);
        sGain.connect(this.masterGain);
        sOsc.start(start);
        sOsc.stop(start + 0.26);
      });
    }
  }

  /**
   * ラスト5秒もぐらラッシュ突入時の盛り上げチャイム（Game 1）
   */
  playRushStart() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, delay: 0, dur: 0.1 },
      { freq: 659.25, delay: 0.07, dur: 0.1 },
      { freq: 783.99, delay: 0.14, dur: 0.1 },
      { freq: 1046.5, delay: 0.21, dur: 0.28 }
    ];
    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  /**
   * リング通過スピードアップ音（Game 2: 大空フライト）
   * @param {boolean} isGold true のとき金色リング
   * @param {number} combo 連続通過コンボ数
   */
  playRingBoost(isGold = false, combo = 1) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pitchBoost = Math.pow(1.04, Math.min(6, Math.max(0, combo - 1)));

    const notes = isGold
      ? [
          { freq: 659.25 * pitchBoost, delay: 0, dur: 0.14 },
          { freq: 880.0 * pitchBoost, delay: 0.06, dur: 0.16 },
          { freq: 1174.66 * pitchBoost, delay: 0.12, dur: 0.28 }
        ]
      : [
          { freq: 523.25 * pitchBoost, delay: 0, dur: 0.12 },
          { freq: 783.99 * pitchBoost, delay: 0.065, dur: 0.22 }
        ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isGold ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);
      osc.frequency.exponentialRampToValueAtTime(note.freq * 1.12, start + note.dur);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(isGold ? 0.2 : 0.18, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }

    // 爽快な風切りノイズ
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.18);
      filter.Q.setValueAtTime(2.0, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.14, now + 0.03);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.24);
    }
  }

  /**
   * 「あ〜ん！パクッ！」の食べ音（Game 6: もぐもぐグルメ食堂）
   * @param {boolean} isHigh true のとき大口パクッ（30点）
   */
  playMoguChomp(isHigh = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    [0, 0.09].forEach((delay, idx) => {
      const start = now + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseF = idx === 0 ? 340 : 460;
      osc.frequency.setValueAtTime(baseF, start);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.45, start + 0.055);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.72, start + 0.11);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.125);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.135);
    });

    if (isHigh) {
      this._playMiniSparkle(now + 0.08);
    }
  }

  /**
   * 「ふ〜っ！」冷ましクリア音（Game 6）
   * @param {boolean} isHigh true のときしっかり吹けた（30点）
   */
  playBlowClear(isHigh = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(650, now);
      filter.frequency.exponentialRampToValueAtTime(1600, now + 0.18);
      filter.Q.setValueAtTime(1.8, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.16, now + 0.03);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.24);
    }

    const notes = isHigh
      ? [783.99, 1046.5, 1318.51]
      : [659.25, 987.77];
    notes.forEach((freq, idx) => {
      const start = now + 0.04 + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  /**
   * 「おいし〜い！」にっこり笑顔チャイム（Game 6）
   * @param {boolean} isHigh true のとき満面の笑顔（30点）
   */
  playSmileChime(isHigh = false) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = isHigh
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
      : [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(isHigh ? 0.18 : 0.16, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  }

  _playMiniSparkle(startTime) {
    const ctx = this.ctx;
    [1046.5, 1318.5, 1568.0].forEach((freq, idx) => {
      const start = startTime + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  /**
   * ロケット発射音（Game 3: ロケット立ち上がり）
   * @param {1 | 2 | 3} tier 到達高さティア
   * @param {0 | 1 | 2} speedLevel 立ち上がり速度レベル
   */
  playRocketLaunch(tier = 2, speedLevel = 0) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const intensity = Math.min(1.3, 0.72 + tier * 0.14 + speedLevel * 0.16);

    // 噴射ノイズ「ゴォーッ！」
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);
      filter.frequency.exponentialRampToValueAtTime(1100 + speedLevel * 350, now + 0.14);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.42);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.2 * intensity, now + 0.04);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.46);
    }

    // 達成チャイム（高さ＋勢いで音が豪華に）
    const noteSets = {
      1: [523.25, 659.25],
      2: [659.25, 880.0],
      3: [783.99, 1046.5, 1318.51]
    };
    const notes = noteSets[tier] || noteSets[2];
    notes.forEach((freq, idx) => {
      const start = now + 0.03 + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = speedLevel >= 2 || tier === 3 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * (1.06 + speedLevel * 0.04), start + 0.18);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /**
   * 吹き矢ショット音（Game 6: お口シューティング・う）
   */
  playDartShot() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, now);
      filter.frequency.exponentialRampToValueAtTime(3400, now + 0.085);
      filter.Q.setValueAtTime(2.6, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.22, now + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.11);
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.065);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * 特大キャノン砲の発射・爆発音（Game 6: お口シューティング・あ）
   */
  playCannonBlast() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200, now);
      filter.frequency.exponentialRampToValueAtTime(150, now + 0.34);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.28, now + 0.01);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.38);
    }

    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(185, now);
    bass.frequency.exponentialRampToValueAtTime(48, now + 0.32);

    bassGain.gain.setValueAtTime(0.0001, now);
    bassGain.gain.linearRampToValueAtTime(0.32, now + 0.008);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    bass.connect(bassGain);
    bassGain.connect(this.masterGain);
    bass.start(now);
    bass.stop(now + 0.37);

    const punch = ctx.createOscillator();
    const punchGain = ctx.createGain();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(360, now);
    punch.frequency.exponentialRampToValueAtTime(120, now + 0.14);

    punchGain.gain.setValueAtTime(0.0001, now);
    punchGain.gain.linearRampToValueAtTime(0.18, now + 0.005);
    punchGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    punch.connect(punchGain);
    punchGain.connect(this.masterGain);
    punch.start(now);
    punch.stop(now + 0.17);
  }

  /**
   * スマイルフィーバー突入ファンファーレ（Game 6: お口シューティング・い）
   */
  playFeverStart() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [
      { freq: 523.25, delay: 0, dur: 0.13 },
      { freq: 659.25, delay: 0.06, dur: 0.13 },
      { freq: 783.99, delay: 0.12, dur: 0.14 },
      { freq: 1046.5, delay: 0.18, dur: 0.18 },
      { freq: 1318.51, delay: 0.25, dur: 0.38 }
    ];

    for (const note of notes) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.03);
    }

    this._playMiniSparkle(now + 0.2);
  }

  /**
   * フルーツ合体音（Game 5: スイカづくりドロップ）
   * @param {number} tier 合体後のフルーツ段階（1..8）
   * @param {number} chain 連続合体数（1..）
   */
  playFruitMerge(tier = 1, chain = 1) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 段階と連鎖数で少しずつ音程が上がる（最大 +8 半音程度）
    const semitoneSteps = Math.min(8, Math.max(0, Math.floor(tier * 0.55) + Math.max(0, chain - 1)));
    const pitchMul = Math.pow(2, semitoneSteps / 12);

    // ぽよん！という合体ポップ音
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(290 * pitchMul, now);
    popOsc.frequency.exponentialRampToValueAtTime(620 * pitchMul, now + 0.08);
    popOsc.frequency.exponentialRampToValueAtTime(440 * pitchMul, now + 0.14);

    popGain.gain.setValueAtTime(0.0001, now);
    popGain.gain.linearRampToValueAtTime(0.22, now + 0.008);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.155);

    popOsc.connect(popGain);
    popGain.connect(this.masterGain);
    popOsc.start(now);
    popOsc.stop(now + 0.17);

    // 明るいチャイム和音
    const notes = chain >= 2
      ? [523.25 * pitchMul, 659.25 * pitchMul, 783.99 * pitchMul]
      : [523.25 * pitchMul, 659.25 * pitchMul];

    notes.forEach((freq, idx) => {
      const start = now + 0.025 + idx * 0.045;
      const dur = 0.18 + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }

  /**
   * スイカ完成・ダブルスイカ時の特別ボーナスファンファーレ（Game 5）
   */
  playWatermelonBonus() {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const melody = [
      { freq: 523.25, delay: 0, dur: 0.14 }, // C5
      { freq: 659.25, delay: 0.07, dur: 0.14 }, // E5
      { freq: 783.99, delay: 0.14, dur: 0.16 }, // G5
      { freq: 1046.5, delay: 0.22, dur: 0.2 }, // C6
      { freq: 1318.51, delay: 0.3, dur: 0.24 }, // E6
      { freq: 1567.98, delay: 0.38, dur: 0.48 } // G6
    ];

    for (const note of melody) {
      const start = now + note.delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + note.dur + 0.04);
    }

    this._playMiniSparkle(now + 0.24);
  }
}
