/**
 * メインメニュー画面のレンダリング・イベント接続
 */
export function renderMenuView({ gridElement, catalog, onSelectGame }) {
  gridElement.innerHTML = '';

  for (const game of catalog) {
    const isReady = game.status === 'ready';

    const card = document.createElement('article');
    card.className = `game-card ${isReady ? 'is-ready' : 'is-coming-soon'}`;
    card.setAttribute('role', 'listitem');

    const top = document.createElement('div');
    top.className = 'game-card-top';

    const icon = document.createElement('div');
    icon.className = 'game-card-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = game.icon;

    const badge = document.createElement('span');
    badge.className = `game-badge ${isReady ? 'badge-ready' : 'badge-soon'}`;
    badge.textContent = isReady ? 'プレイ可能' : '準備中';

    top.append(icon, badge);

    const body = document.createElement('div');

    const title = document.createElement('h3');
    title.className = 'game-card-title';
    title.textContent = game.title;

    const desc = document.createElement('p');
    desc.className = 'game-card-desc';
    desc.textContent = game.subtitle;

    body.append(title, desc);

    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'game-card-action';
    if (isReady) {
      action.textContent = 'あそぶ';
      action.addEventListener('click', () => onSelectGame(game));
    } else {
      action.textContent = '準備中';
      action.disabled = true;
    }

    card.append(top, body, action);
    gridElement.appendChild(card);
  }
}
