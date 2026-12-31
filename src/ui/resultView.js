/**
 * リザルト画面の表示・イベント接続
 */
export class ResultView {
  constructor({
    titleElement,
    gameNameElement,
    scoreLabelElement,
    scoreElement,
    countLabelElement,
    countElement,
    breakdownElement,
    playAgainButton,
    backMenuButton,
    onPlayAgain,
    onBackMenu
  }) {
    this.titleEl = titleElement;
    this.gameNameEl = gameNameElement;
    this.scoreLabelEl = scoreLabelElement;
    this.scoreEl = scoreElement;
    this.countLabelEl = countLabelElement;
    this.countEl = countElement;
    this.breakdownEl = breakdownElement;

    playAgainButton.addEventListener('click', () => onPlayAgain?.());
    backMenuButton.addEventListener('click', () => onBackMenu?.());
  }

  show({ result, gameDef }) {
    this.titleEl.textContent = result.aborted
      ? 'ゲームを中断しました'
      : result.title || 'おつかれさまでした！';
    this.gameNameEl.textContent = gameDef?.title || '';

    if (this.scoreLabelEl) {
      this.scoreLabelEl.textContent = result.scoreLabel || '合計スコア';
    }
    this.scoreEl.innerHTML = '';
    const primaryVal = result.scoreDisplay !== undefined ? result.scoreDisplay : (result.score ?? 0);
    this.scoreEl.append(document.createTextNode(`${primaryVal}`));
    const scoreUnit = document.createElement('small');
    scoreUnit.textContent = result.scoreUnit || '点';
    this.scoreEl.appendChild(scoreUnit);

    this.countLabelEl.textContent = result.countLabel || '割った数';
    this.countEl.innerHTML = '';
    this.countEl.append(document.createTextNode(`${result.count ?? 0}`));
    const countUnit = document.createElement('small');
    countUnit.textContent = result.countUnit || '個';
    this.countEl.appendChild(countUnit);

    this.breakdownEl.innerHTML = '';
    const items = result.breakdown || [];
    for (const item of items) {
      const pill = document.createElement('div');
      pill.className = 'breakdown-pill';

      const dot = document.createElement('span');
      dot.className = 'breakdown-dot';
      dot.style.backgroundColor = item.color || '#0f766e';

      const text = document.createElement('span');
      if (item.value !== undefined) {
        text.textContent = `${item.label}：${item.value}`;
      } else {
        const unit = item.unit || result.countUnit || '個';
        text.textContent = `${item.label}：${item.count ?? 0}${unit}`;
      }

      pill.append(dot, text);
      this.breakdownEl.appendChild(pill);
    }
  }
}
