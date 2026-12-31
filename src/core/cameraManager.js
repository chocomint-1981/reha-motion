/**
 * インカメラ（フロントカメラ）の起動・停止を管理するモジュール
 * - iPad Safari 対策として playsinline / muted を確実に付与する
 * - 映像は端末内のみで処理し、外部送信・保存は一切行わない
 */
export class CameraManager {
  constructor() {
    this.stream = null;
    this.videoElement = null;
    this.facingMode = 'user';
  }

  getFacingMode() {
    return this.facingMode;
  }

  async start(videoElement, { facingMode = 'user' } = {}) {
    this.stop();
    this.videoElement = videoElement;
    const requestedFacing = facingMode === 'environment' ? 'environment' : 'user';

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      const err = new Error('このブラウザ環境ではカメラにアクセスできません。');
      err.userDetail =
        'iPad や別端末から開く場合は HTTPS 接続（または PC 上の localhost）が必要です。\nカメラなしで試す場合は「マウス操作デバッグで試す」を押してください。';
      throw err;
    }

    // iPad Safari 全画面化防止の属性を確実に設定
    videoElement.setAttribute('playsinline', '');
    videoElement.setAttribute('webkit-playsinline', '');
    videoElement.setAttribute('muted', '');
    videoElement.setAttribute('autoplay', '');
    videoElement.playsInline = true;
    videoElement.muted = true;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });
    } catch (rawErr) {
      const err = new Error('カメラを起動できませんでした。');
      err.userDetail = this._translateError(rawErr);
      throw err;
    }

    this.stream = stream;
    const trackSettings = stream.getVideoTracks?.()[0]?.getSettings?.();
    this.facingMode =
      trackSettings?.facingMode === 'environment'
        ? 'environment'
        : trackSettings?.facingMode === 'user'
          ? 'user'
          : requestedFacing;
    videoElement.srcObject = stream;

    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(Object.assign(new Error('カメラ映像の読み込みがタイムアウトしました。'), {
          userDetail: '他のアプリがカメラを使用していないか確認し、もう一度お試しください。'
        }));
      }, 10000);

      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(Object.assign(new Error('カメラ映像を表示できませんでした。'), {
          userDetail: 'カメラの許可設定を確認するか、「マウス操作デバッグで試す」をご利用ください。'
        }));
      };

      const cleanup = () => {
        window.clearTimeout(timer);
        videoElement.removeEventListener('loadedmetadata', onReady);
        videoElement.removeEventListener('error', onError);
      };

      if (videoElement.readyState >= 1 && videoElement.videoWidth > 0) {
        onReady();
        return;
      }

      videoElement.addEventListener('loadedmetadata', onReady, { once: true });
      videoElement.addEventListener('error', onError, { once: true });
    });

    try {
      await videoElement.play();
    } catch (playErr) {
      const err = new Error('カメラ映像の再生を開始できませんでした。');
      err.userDetail = '画面をタップしてから再試行するか、ブラウザ設定をご確認ください。';
      throw err;
    }

    return stream;
  }

  _translateError(rawErr) {
    const name = rawErr?.name || '';
    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return 'カメラの使用が許可されていません。\nブラウザのアドレスバー付近のカメラ設定から「許可」にして再試行してください。';
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return 'カメラが見つかりませんでした。\nカメラが接続されていない PC では「マウス操作デバッグで試す」をご利用ください。';
      case 'NotReadableError':
      case 'TrackStartError':
        return '他のアプリがカメラを使用中です。\n他のアプリやタブを閉じてから再試行してください。';
      case 'OverconstrainedError':
        return 'カメラの解像度設定に対応できませんでした。別のブラウザまたはデバッグモードをお試しください。';
      default:
        return 'カメラの接続状況と権限を確認してください。\nカメラなしの場合は「マウス操作デバッグで試す」をご利用ください。';
    }
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // 既に停止済みの場合は無視
        }
      });
      this.stream = null;
    }

    if (this.videoElement) {
      try {
        this.videoElement.pause();
      } catch {
        // 無視
      }
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }
  }

  isActive() {
    return Boolean(
      this.stream &&
        this.videoElement &&
        this.videoElement.readyState >= 2 &&
        this.videoElement.videoWidth > 0
    );
  }
}
