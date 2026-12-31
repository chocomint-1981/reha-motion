import { GAME_CATALOG } from './config/gamesCatalog.js?v=1.0.1';
import { AudioManager } from './core/audioManager.js?v=1.0.1';
import { CameraManager } from './core/cameraManager.js?v=1.0.1';
import { VisionModelManager } from './core/visionModelManager.js?v=1.0.1';
import { ScreenManager } from './core/screenManager.js?v=1.0.1';
import { GameEngine } from './core/gameEngine.js?v=1.0.1';
import { PostureChecker } from './tools/postureChecker.js?v=1.0.1';
import { renderMenuView } from './ui/menuView.js?v=1.0.1';
import { SettingsView } from './ui/settingsView.js?v=1.0.1';
import { ResultView } from './ui/resultView.js?v=1.0.1';

function bootstrap() {
  const audioManager = new AudioManager();
  const cameraManager = new CameraManager();
  const visionModelManager = new VisionModelManager();

  // iPad Safari 対策: interrupted / suspended からの復帰も考慮してタップ毎に再アンロック
  const ensureAudioUnlocked = () => {
    if (!audioManager.isRunning()) {
      audioManager.unlock();
    }
  };
  document.addEventListener('pointerdown', ensureAudioUnlocked, { passive: true });
  document.addEventListener('touchstart', ensureAudioUnlocked, { passive: true });
  document.addEventListener('click', ensureAudioUnlocked, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureAudioUnlocked();
    }
  });

  // 音量スライダー＆ミュートボタン（全画面・全5ゲームで一括同期）
  const muteButtons = Array.from(document.querySelectorAll('[data-volume-mute]'));
  const volumeSliders = Array.from(document.querySelectorAll('[data-volume-slider]'));
  const volumeLabels = Array.from(document.querySelectorAll('[data-volume-label]'));

  const syncVolumeUI = () => {
    const muted = audioManager.isMuted();
    const volPct = Math.round((muted ? 0 : audioManager.getVolume()) * 100);
    const icon = muted || volPct === 0 ? '🔇' : volPct < 50 ? '🔉' : '🔊';
    const text = muted ? '消音' : `${volPct}%`;

    for (const btn of muteButtons) {
      btn.setAttribute('aria-pressed', String(muted));
      const iconEl = btn.querySelector('.btn-sound-icon');
      if (iconEl) iconEl.textContent = icon;
    }

    for (const slider of volumeSliders) {
      slider.value = String(volPct);
      slider.setAttribute('aria-valuetext', muted ? '消音' : `${volPct}パーセント`);
    }

    for (const label of volumeLabels) {
      label.textContent = text;
    }
  };

  const handleSoundToggle = () => {
    audioManager.unlock();
    const muted = audioManager.toggleMute();
    syncVolumeUI();
    if (!muted) {
      audioManager.playUiTap();
    }
  };

  for (const btn of muteButtons) {
    btn.addEventListener('click', handleSoundToggle);
  }
  for (const slider of volumeSliders) {
    slider.addEventListener('input', () => {
      audioManager.unlock();
      audioManager.setVolume(Number(slider.value) / 100);
      syncVolumeUI();
    });
    slider.addEventListener('change', () => {
      if (!audioManager.isMuted()) {
        audioManager.playUiTap();
      }
    });
  }
  syncVolumeUI();

  let selectedGameDef = GAME_CATALOG[0];
  let lastSettings = { ...(selectedGameDef.defaultSettings || {}) };

  const screens = {
    menu: document.getElementById('screen-menu'),
    settings: document.getElementById('screen-settings'),
    play: document.getElementById('screen-play'),
    result: document.getElementById('screen-result'),
    posture: document.getElementById('screen-posture')
  };

  let engine;
  let postureChecker;

  const screenManager = new ScreenManager(screens, {
    onLeave(prevName) {
      if (prevName === 'play') {
        engine.stop({ releaseModel: false });
      } else if (prevName === 'posture') {
        postureChecker.stop();
      }
    }
  });

  const resultView = new ResultView({
    titleElement: document.getElementById('result-title'),
    gameNameElement: document.getElementById('result-game-name'),
    scoreElement: document.getElementById('result-score'),
    countLabelElement: document.getElementById('result-count-label'),
    countElement: document.getElementById('result-count'),
    breakdownElement: document.getElementById('result-breakdown'),
    playAgainButton: document.getElementById('btn-play-again'),
    backMenuButton: document.getElementById('btn-back-menu'),
    onPlayAgain: () => {
      audioManager.unlock();
      audioManager.playUiTap();
      startGameSession(selectedGameDef, lastSettings);
    },
    onBackMenu: () => {
      audioManager.unlock();
      audioManager.playUiTap();
      screenManager.show('menu');
    }
  });

  engine = new GameEngine({
    videoElement: document.getElementById('camera-video'),
    canvasElement: document.getElementById('game-canvas'),
    hudTimeElement: document.getElementById('hud-time'),
    hudTimeLabelElement: document.getElementById('hud-time-label'),
    hudScoreElement: document.getElementById('hud-score'),
    hudElement: document.getElementById('play-hud'),
    popupLayerElement: document.getElementById('score-popup-layer'),
    statusOverlayElement: document.getElementById('play-status-overlay'),
    statusSpinnerElement: document.getElementById('play-status-spinner'),
    statusTextElement: document.getElementById('play-status-text'),
    statusDetailElement: document.getElementById('play-status-detail'),
    statusActionsElement: document.getElementById('play-status-actions'),
    calibrationOverlayElement: document.getElementById('calibration-overlay'),
    calibrationHintElement: document.getElementById('calibration-hint'),
    calibrationButtonElement: document.getElementById('btn-calibrate'),
    debugToggleElement: document.getElementById('toggle-mouse-debug'),
    debugBadgeElement: document.getElementById('debug-mode-badge'),
    cameraManager,
    visionModelManager,
    audioManager,
    onComplete(result, gameDef) {
      resultView.show({ result, gameDef });
      screenManager.show('result');
    }
  });

  const startGameSession = (gameDef, settings) => {
    selectedGameDef = gameDef;
    lastSettings = { ...settings };
    screenManager.show('play');
    engine.start(gameDef, settings);
  };

  const settingsView = new SettingsView({
    iconElement: document.getElementById('settings-game-icon'),
    titleElement: document.getElementById('settings-game-title'),
    descElement: document.getElementById('settings-game-desc'),
    optionsContainer: document.getElementById('settings-options'),
    backButton: document.getElementById('btn-settings-back'),
    startButton: document.getElementById('btn-start-game'),
    onBack: () => {
      audioManager.unlock();
      audioManager.playUiTap();
      screenManager.show('menu');
    },
    onStart: (gameDef, settings) => {
      audioManager.unlock();
      audioManager.playUiTap();
      startGameSession(gameDef, settings);
    },
    onOptionTap: () => {
      audioManager.unlock();
      audioManager.playUiTap();
    }
  });

  renderMenuView({
    gridElement: document.getElementById('menu-grid'),
    catalog: GAME_CATALOG,
    onSelectGame: (gameDef) => {
      audioManager.unlock();
      audioManager.playUiTap();
      selectedGameDef = gameDef;
      settingsView.showGame(gameDef);
      screenManager.show('settings');
    }
  });

  // 基準姿勢登録ボタン（立ち上がりチャレンジ等で使用）
  document.getElementById('btn-calibrate').addEventListener('click', () => {
    audioManager.unlock();
    engine.triggerCalibration();
  });

  // プレイ画面の「おわる（中断）」ボタン
  document.getElementById('btn-abort-game').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    const result = engine.abort();
    if (result) {
      resultView.show({ result, gameDef: selectedGameDef });
      screenManager.show('result');
    } else {
      screenManager.show('menu');
    }
  });

  // カメラエラー時のオーバーレイボタン
  document.getElementById('btn-fallback-debug').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    engine.setDebugMouseMode(true);
  });

  document.getElementById('btn-retry-camera').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    engine.retryCamera();
  });

  document.getElementById('btn-status-back').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    engine.stop({ releaseModel: false });
    settingsView.showGame(selectedGameDef);
    screenManager.show('settings');
  });

  // 姿勢チェックツール（ゲームとは独立した立位・座位チェック画面）
  postureChecker = new PostureChecker({
    videoElement: document.getElementById('camera-video'),
    canvasElement: document.getElementById('posture-canvas'),
    metricsListElement: document.getElementById('posture-metrics-list'),
    adviceElement: document.getElementById('posture-advice'),
    angleTabsElement: document.getElementById('posture-angle-tabs'),
    captureButton: document.getElementById('btn-posture-capture'),
    resumeButton: document.getElementById('btn-posture-resume'),
    nextSideButton: document.getElementById('btn-posture-next-side'),
    saveButton: document.getElementById('btn-posture-save'),
    statusOverlayElement: document.getElementById('posture-status-overlay'),
    statusSpinnerElement: document.getElementById('posture-status-spinner'),
    statusTextElement: document.getElementById('posture-status-text'),
    statusDetailElement: document.getElementById('posture-status-detail'),
    statusActionsElement: document.getElementById('posture-status-actions'),
    sampleButton: document.getElementById('btn-posture-sample'),
    retryButton: document.getElementById('btn-posture-retry'),
    backButton: document.getElementById('btn-posture-error-back'),
    onBack: () => {
      screenManager.show('menu');
    },
    cameraManager,
    visionModelManager,
    audioManager
  });

  document.getElementById('btn-open-posture').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    screenManager.show('posture');
    postureChecker.start();
  });

  document.getElementById('btn-posture-back').addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    screenManager.show('menu');
  });

  document.querySelectorAll('[data-posture-stance]').forEach((btn) => {
    btn.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playUiTap();
      document.querySelectorAll('[data-posture-stance]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      postureChecker.setStance(btn.dataset.postureStance);
    });
  });

  document.querySelectorAll('[data-posture-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playUiTap();
      document.querySelectorAll('[data-posture-mode]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      postureChecker.setCheckMode(btn.dataset.postureMode);
    });
  });

  const gridBtn = document.getElementById('btn-posture-grid');
  gridBtn.addEventListener('click', () => {
    audioManager.unlock();
    audioManager.playUiTap();
    const next = gridBtn.getAttribute('aria-pressed') !== 'true';
    gridBtn.setAttribute('aria-pressed', String(next));
    gridBtn.classList.toggle('is-active', next);
    postureChecker.setShowGrid(next);
  });

  document.querySelectorAll('[data-posture-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      audioManager.unlock();
      audioManager.playUiTap();
      postureChecker.switchAngle(btn.dataset.postureTab);
    });
  });

  // ページ離脱時はカメラとAIモデルを確実に解放
  const releaseAll = () => {
    postureChecker.stop();
    engine.stop({ releaseModel: true });
  };
  window.addEventListener('pagehide', releaseAll);
  window.addEventListener('beforeunload', releaseAll);

  // 初期画面表示
  screenManager.show('menu');
}

bootstrap();
