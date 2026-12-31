import { GAME_CATALOG } from './config/gamesCatalog.js?v=0.3.1';
import { AudioManager } from './core/audioManager.js?v=0.3.1';
import { CameraManager } from './core/cameraManager.js?v=0.3.1';
import { VisionModelManager } from './core/visionModelManager.js?v=0.3.1';
import { ScreenManager } from './core/screenManager.js?v=0.3.1';
import { GameEngine } from './core/gameEngine.js?v=0.3.1';
import { renderMenuView } from './ui/menuView.js?v=0.3.1';
import { SettingsView } from './ui/settingsView.js?v=0.3.1';
import { ResultView } from './ui/resultView.js?v=0.3.1';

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

  // サウンド切替ボタン（メニュー画面 & プレイ画面HUD の両方を同期）
  const soundToggleBtn = document.getElementById('btn-sound-toggle');
  const playSoundBtn = document.getElementById('btn-play-sound');
  const syncSoundButton = () => {
    const muted = audioManager.isMuted();
    const icon = muted ? '🔇' : '🔊';
    soundToggleBtn.setAttribute('aria-pressed', String(muted));
    soundToggleBtn.querySelector('.btn-sound-icon').textContent = icon;
    soundToggleBtn.querySelector('.btn-sound-label').textContent = muted ? '音なし' : '音あり';

    if (playSoundBtn) {
      playSoundBtn.setAttribute('aria-pressed', String(muted));
      playSoundBtn.querySelector('.btn-sound-icon').textContent = icon;
    }
  };
  const handleSoundToggle = () => {
    audioManager.unlock();
    const muted = audioManager.toggleMute();
    syncSoundButton();
    if (!muted) {
      audioManager.playUiTap();
    }
  };
  soundToggleBtn.addEventListener('click', handleSoundToggle);
  playSoundBtn?.addEventListener('click', handleSoundToggle);
  syncSoundButton();

  let selectedGameDef = GAME_CATALOG[0];
  let lastSettings = { ...(selectedGameDef.defaultSettings || {}) };

  const screens = {
    menu: document.getElementById('screen-menu'),
    settings: document.getElementById('screen-settings'),
    play: document.getElementById('screen-play'),
    result: document.getElementById('screen-result')
  };

  let engine;

  const screenManager = new ScreenManager(screens, {
    onLeave(prevName) {
      if (prevName === 'play') {
        engine.stop({ releaseModel: false });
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

  // ページ離脱時はカメラとAIモデルを確実に解放
  const releaseAll = () => {
    engine.stop({ releaseModel: true });
  };
  window.addEventListener('pagehide', releaseAll);
  window.addEventListener('beforeunload', releaseAll);

  // 初期画面表示
  screenManager.show('menu');
}

bootstrap();
