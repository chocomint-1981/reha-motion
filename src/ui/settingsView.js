/**
 * 開始前設定画面のレンダリング・選択状態管理
 */
export class SettingsView {
  constructor({
    iconElement,
    titleElement,
    descElement,
    optionsContainer,
    backButton,
    startButton,
    onBack,
    onStart,
    onOptionTap
  }) {
    this.iconEl = iconElement;
    this.titleEl = titleElement;
    this.descEl = descElement;
    this.optionsEl = optionsContainer;
    this.onOptionTap = onOptionTap || (() => {});

    this.savedSettings = new Map();
    this.currentGame = null;
    this.currentValues = {};

    backButton.addEventListener('click', () => onBack?.());
    startButton.addEventListener('click', () => {
      if (this.currentGame) {
        onStart?.(this.currentGame, { ...this.currentValues });
      }
    });
  }

  showGame(gameDef) {
    this.currentGame = gameDef;
    const saved = this.savedSettings.get(gameDef.id);
    this.currentValues = {
      ...(gameDef.defaultSettings || {}),
      ...(saved || {})
    };
    this.savedSettings.set(gameDef.id, this.currentValues);

    this.iconEl.textContent = gameDef.icon;
    this.titleEl.textContent = gameDef.title;
    this.descEl.textContent = gameDef.subtitle;

    this._renderOptions();
  }

  getCurrentSettings() {
    return { ...this.currentValues };
  }

  _renderOptions() {
    this.optionsEl.innerHTML = '';
    const schema = this.currentGame?.settingsSchema || [];
    this.optionsEl.classList.toggle('is-grid-2col', schema.length >= 4);

    for (const group of schema) {
      const isPinchDisabled = group.key === 'pinchFinger' && this.currentValues.mode === 'gu_pa';
      const section = document.createElement('section');
      section.className = `setting-group${isPinchDisabled ? ' is-dimmed' : ''}`;

      const heading = document.createElement('h2');
      heading.className = 'setting-group-label';
      heading.textContent = isPinchDisabled
        ? `${group.label}（指先つまみ選択時に有効）`
        : group.label;

      const grid = document.createElement('div');
      grid.className = 'setting-choices';
      grid.setAttribute('role', 'radiogroup');
      grid.setAttribute('aria-label', group.label);

      for (const option of group.options) {
        const isSelected = this.currentValues[group.key] === option.value;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `choice-btn${isSelected ? ' is-selected' : ''}`;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(isSelected));

        const main = document.createElement('span');
        main.className = 'choice-main';
        main.textContent = isSelected ? `✓ ${option.label}` : option.label;
        btn.appendChild(main);

        if (option.sub) {
          const sub = document.createElement('span');
          sub.className = 'choice-sub';
          sub.textContent = option.sub;
          btn.appendChild(sub);
        }

        btn.addEventListener('click', () => {
          this.onOptionTap();
          this.currentValues[group.key] = option.value;
          this.savedSettings.set(this.currentGame.id, { ...this.currentValues });
          this._renderOptions();
        });

        grid.appendChild(btn);
      }

      section.append(heading, grid);
      this.optionsEl.appendChild(section);
    }
  }
}
