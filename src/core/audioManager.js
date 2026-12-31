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
}
