/**
 * 画面遷移マネージャー（menu / settings / play / result）
 * 遷移時に onLeave / onEnter を確実に呼び出し、ループやカメラの解放漏れを防ぐ
 */
export class ScreenManager {
  constructor(screenMap, hooks = {}) {
    this.screenMap = screenMap;
    this.hooks = hooks;
    this.current = null;
  }

  show(name, payload = undefined) {
    const nextEl = this.screenMap[name];
    if (!nextEl) {
      throw new Error(`未登録の画面名です: ${name}`);
    }

    const prevName = this.current;
    if (prevName && prevName !== name) {
      this.hooks.onLeave?.(prevName, name);
      this.screenMap[prevName]?.classList.remove('is-active');
    }

    Object.entries(this.screenMap).forEach(([key, el]) => {
      if (key === name) {
        el.classList.add('is-active');
      } else {
        el.classList.remove('is-active');
      }
    });

    this.current = name;
    this.hooks.onEnter?.(name, payload, prevName);
  }

  getCurrent() {
    return this.current;
  }
}
