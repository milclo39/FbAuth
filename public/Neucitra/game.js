(() => {
  const COLS = 5, ROWS = 8, SIZE = COLS * ROWS;
  const CAT_SPAWN_CHANCE = 0.06;
  const RARE_SPAWN_CHANCE = 0.06;
  const SAVE_KEY = 'eto-link-game-v1';
  const animals = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
  const rareAnimals = {
    2: { name: '白虎', image: 'ex5.png' },
    5: { name: '玄武', image: 'ex2.png' },
    9: { name: '朱雀', image: 'ex6.png' },
    10: { name: 'キツネ', image: 'ex4.png' },
    11: { name: 'ブタ', image: 'ex3.png' }
  };
  const hues = [345, 28, 48, 76, 145, 188, 215, 255, 280, 315, 8, 110];
  const board = document.querySelector('#board');
  const boardWrap = document.querySelector('#board-wrap');
  const line = document.querySelector('#path-line');
  const animationLayer = document.querySelector('#animation-layer');
  const scoreEl = document.querySelector('#score'), highestEl = document.querySelector('#highest');
  const hint = document.querySelector('#hint'), swapButton = document.querySelector('#swap'), swapCount = document.querySelector('#swap-count');
  const gameOver = document.querySelector('#game-over'), finalScore = document.querySelector('#final-score');
  const preview = document.querySelector('#preview');
  const bgm = document.querySelector('#bgm'), muteButton = document.querySelector('#mute');
  const helpPopup = document.querySelector('#help-popup'), recordPopup = document.querySelector('#record-popup');
  let cells, score, maxReached, swaps, selected, dragging, swapMode, swapFirst, ended, animating = false, animationSerial = 0, audioUnlocked = false, recordResolver = null;
  let effectsAudio, effectsVolume;

  const value = exp => 2 ** (exp % 12);
  const formatValue = exp => value(exp).toLocaleString('ja-JP');
  const lap = exp => Math.floor(exp / 12) + 1;
  const lowerBound = () => Math.max(0, maxReached - 9);
  const randomExp = () => lowerBound() + Math.floor(Math.random() * Math.min(6, maxReached - lowerBound() + 1));
  const indexOf = (row, col) => row * COLS + col;
  const rcOf = idx => [Math.floor(idx / COLS), idx % COLS];
  const adjacent = (a,b) => { const [ar,ac]=rcOf(a),[br,bc]=rcOf(b); return Math.max(Math.abs(ar-br),Math.abs(ac-bc)) === 1; };
  const isCat = cell => typeof cell === 'object' && cell !== null && cell.type === 'cat';
  const isRare = cell => cell?.type === 'rare';
  const exponentOf = cell => isRare(cell) ? cell.exp : typeof cell === 'number' ? cell : null;
  function appearanceOf(cell) {
    const zodiac = exponentOf(cell) % 12;
    return isRare(cell) ? rareAnimals[zodiac] : { name: animals[zodiac], image: `${zodiac + 1}.png` };
  }
  function createZodiacPanel(exp) {
    return rareAnimals[exp % 12] && Math.random() < RARE_SPAWN_CHANCE ? { type: 'rare', exp } : exp;
  }
  const catForCurrentLap = () => ({ type:'cat', armor: maxReached >= 84 ? 2 : maxReached >= 36 ? 1 : 0 });
  function randomPanel() {
    if (maxReached >= 12 && Math.random() < CAT_SPAWN_CHANCE) return catForCurrentLap();
    return createZodiacPanel(randomExp());
  }

  function saveGame() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 1, cells, score, maxReached, swaps }));
    } catch {
      // 保存が許可されていない環境でもゲーム自体は続けられる。
      setHint('保存できません。ブラウザの保存設定をご確認ください');
    }
  }
  function loadGame() {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!saved || saved.version !== 1 || !Array.isArray(saved.cells) || saved.cells.length !== SIZE ||
          !Number.isSafeInteger(saved.maxReached) || saved.maxReached < 5 ||
          !Number.isSafeInteger(saved.score) || saved.score < 0 ||
          ![0, 1].includes(saved.swaps)) return false;
      const min = Math.max(0, saved.maxReached - 9);
      if (!saved.cells.every(cell => {
        if (isCat(cell)) return Number.isInteger(cell.armor) && cell.armor >= 0 && cell.armor <= 2;
        const exp = exponentOf(cell);
        return Number.isSafeInteger(exp) && exp >= min && exp <= saved.maxReached &&
          (!isRare(cell) || !!rareAnimals[exp % 12]);
      })) return false;
      cells = saved.cells;
      score = saved.score;
      maxReached = saved.maxReached;
      swaps = saved.swaps;
      selected = []; dragging = false; swapMode = false; swapFirst = null; ended = false; animating = false;
      gameOver.hidden = true;
      render(); updateStatus(); setHint('前回のつづきから再開しました');
      checkGameOver();
      return true;
    } catch {
      return false;
    }
  }

  function updateMuteButton() {
    muteButton.textContent = bgm.muted ? '🔇' : '♫';
    muteButton.setAttribute('aria-label', bgm.muted ? 'BGMと効果音のミュートを解除' : 'BGMと効果音をミュート');
    if (effectsVolume) effectsVolume.gain.value = bgm.muted ? 0 : 1;
  }
  function unlockEffectsAudio() {
    if (document.hidden || bgm.muted) return;
    try {
      if (!effectsAudio) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        effectsAudio = new AudioContext();
        effectsVolume = effectsAudio.createGain();
        effectsVolume.connect(effectsAudio.destination);
      }
      if (effectsAudio.state !== 'running') void effectsAudio.resume().catch(() => {});
    } catch {
      // 音を初期化できない環境でもゲームは続けられる。
    }
  }
  function playMergeSound() {
    if (document.hidden || bgm.muted || effectsAudio?.state !== 'running') return;

    const now = effectsAudio.currentTime;
    const notes = [
      { start: now, from: 440, to: 680, duration: 0.13, volume: 0.13, type: 'triangle' },
      { start: now + 0.031, from: 820, to: 1060, duration: 0.145, volume: 0.07, type: 'sine' }
    ];
    for (const note of notes) {
      const oscillator = effectsAudio.createOscillator();
      const envelope = effectsAudio.createGain();
      const end = note.start + note.duration;
      oscillator.type = note.type;
      oscillator.frequency.setValueAtTime(note.from, note.start);
      oscillator.frequency.exponentialRampToValueAtTime(note.to, note.start + 0.045);
      envelope.gain.setValueAtTime(0.001, note.start);
      envelope.gain.exponentialRampToValueAtTime(note.volume, note.start + 0.009);
      envelope.gain.exponentialRampToValueAtTime(0.001, end);
      oscillator.connect(envelope);
      envelope.connect(effectsVolume);
      oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
      oscillator.start(note.start);
      oscillator.stop(end);
    }
  }
  function saveMuteSetting() { try { localStorage.setItem('eto-link-muted', String(bgm.muted)); } catch {} }
  async function activateMusic() {
    audioUnlocked = true;
    if (document.hidden || bgm.muted) return;
    try { await bgm.play(); } catch { /* ブラウザの再生制限中は次のユーザー操作で再試行 */ }
  }
  bgm.volume = 0.36;
  try { bgm.muted = localStorage.getItem('eto-link-muted') === 'true'; } catch { bgm.muted = false; }
  updateMuteButton();
  document.addEventListener('pointerdown', activateMusic, { once:true });
  document.addEventListener('keydown', activateMusic, { once:true });
  document.addEventListener('pointerdown', unlockEffectsAudio);
  document.addEventListener('pointerup', unlockEffectsAudio, { capture: true });
  document.addEventListener('keydown', unlockEffectsAudio);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) bgm.pause();
    else if (audioUnlocked) void activateMusic();
  });
  window.addEventListener('focus', () => { if (audioUnlocked) void activateMusic(); });
  muteButton.addEventListener('click', () => {
    bgm.muted = !bgm.muted;
    updateMuteButton(); saveMuteSetting();
    unlockEffectsAudio();
    if (audioUnlocked && !bgm.muted && !document.hidden) void activateMusic();
  });

  function init() {
    animationSerial++;
    animationLayer.replaceChildren();
    recordPopup.hidden = true;
    if (recordResolver) { recordResolver(); recordResolver = null; }
    score = 0; maxReached = 5; swaps = 1; selected = []; dragging = false; swapMode = false; swapFirst = null; ended = false; animating = false;
    do { cells = Array.from({length: SIZE}, randomPanel); } while (!hasConnectablePair());
    gameOver.hidden = true;
    render(); updateStatus(); setHint('同じ干支を2枚以上なぞってつなごう'); saveGame();
  }
  function tileMarkup(cell, i) {
    const cat = isCat(cell);
    const exp = exponentOf(cell);
    const selectedClass = selected.includes(i) ? ' selected' : '';
    const swapClass = swapMode && swapFirst === i ? ' swap-choice' : '';
    const maxClass = !cat && exp === maxReached ? ' max-tile' : '';
    if (cat) return `<button class="tile cat-tile${selectedClass}${swapClass}" data-index="${i}" aria-label="ネコパネル${cell.armor ? `、耐久プラス${cell.armor}` : ''}"><img draggable="false" src="eto/ex1.png" alt="ネコ"><span class="value cat-label">ネコ</span>${cell.armor ? `<i class="cat-armor">${'+'.repeat(cell.armor)}</i>` : ''}</button>`;
    const { name, image } = appearanceOf(cell);
    const rareBadge = isRare(cell) ? '<span class="rare-mark" aria-hidden="true">✦</span>' : '';
    const lapClass = lap(exp) % 2 === 0 ? ' lap-black' : ' lap-red';
    return `<button class="tile${selectedClass}${swapClass}${maxClass}" data-index="${i}" style="--hue:${hues[exp % 12]}" aria-label="${formatValue(exp)}・${name}${isRare(cell) ? '、レア' : ''}${exp === maxReached ? '、最高段階' : ''}"><img draggable="false" src="eto/${image}" alt="${name}"><span class="value">${formatValue(exp)}</span>${rareBadge}${lap(exp) > 1 ? `<i class="lap-dot${lapClass}" aria-label="${lap(exp)}周目"></i>` : ''}${exp === maxReached ? '<span class="best-crown" aria-hidden="true">👑</span>' : ''}</button>`;
  }
  function render() {
    board.innerHTML = cells.map(tileMarkup).join('');
    drawPath();
    updatePreview();
  }
  function updatePreview() {
    if (selected.length < 2) { preview.hidden = true; preview.innerHTML = ''; return; }
    const result = mergedExponent(selected.map(index => exponentOf(cells[index])));
    preview.innerHTML = `<img src="eto/${result % 12 + 1}.png" alt="${animals[result % 12]}"><strong>${formatValue(result)}</strong>`;
    preview.title = `このまま合体すると ${formatValue(result)}・${animals[result % 12]}（${lap(result)}周目）`;
    preview.setAttribute('aria-label', preview.title);
    preview.hidden = false;
  }
  function updateStatus() {
    scoreEl.textContent = score.toLocaleString('ja-JP');
    const highestRare = cells.find(cell => isRare(cell) && cell.exp === maxReached);
    const highest = appearanceOf(highestRare ?? maxReached);
    highestEl.src = `eto/${highest.image}`;
    highestEl.alt = highest.name;
    swapCount.textContent = String(swaps);
    const swapLabel = `位置交換（残り${swaps}回）`;
    swapButton.title = swapLabel;
    swapButton.setAttribute('aria-label', swapLabel);
    swapButton.disabled = !swaps || ended || animating;
    swapButton.classList.toggle('active', swapMode);
    swapButton.setAttribute('aria-pressed', String(swapMode));
  }
  function setHint(text) { hint.textContent = text; }
  function drawPath() {
    const rect = board.getBoundingClientRect();
    const points = selected.map(i => { const r=board.children[i].getBoundingClientRect(); return `${r.left-rect.left+r.width/2},${r.top-rect.top+r.height/2}`; });
    line.innerHTML = points.length > 1 ? `<polyline points="${points.join(' ')}"></polyline>` : '';
  }
  function tileAtPoint(x,y) {
    const target = document.elementFromPoint(x,y);
    const tile = target && target.closest('.tile');
    return tile && board.contains(tile) ? Number(tile.dataset.index) : null;
  }
  function canAppend(idx) {
    if (!selected.length) return true;
    if (selected.includes(idx) || !adjacent(selected.at(-1),idx)) return false;
    const exp = exponentOf(cells[idx]);
    if (exp === null) return false;
    // 最初の2枚は同じ段階。その後は直前と同じ段階、または1段階上をたどれる。
    if (selected.length < 2) return exp === exponentOf(cells[selected[0]]);
    const previous = exponentOf(cells[selected.at(-1)]);
    return exp === previous || exp === previous + 1;
  }
  function startDrag(idx) { selected = [idx]; dragging = true; render(); setHint('同じパネルをもう1枚つなげてください'); }
  function extendDrag(idx) {
    if (idx === null) return;
    // 直前のパネルへ戻ったら、最後に追加した1枚を経路から外して分岐できるようにする。
    if (selected.length > 1 && idx === selected[selected.length - 2]) {
      selected.pop();
      render();
      setHint(selected.length < 2 ? '同じパネルをもう1枚つなげてください' : '1手戻しました。同じ段階か1段階上を選べます');
      return;
    }
    if (!canAppend(idx)) return;
    selected.push(idx); render();
    setHint(selected.length < 2 ? '同じパネルをもう1枚つなげてください' : '同じ段階か、1段階上を続けてつなげられます');
  }
  function endDrag() {
    if (!dragging) return;
    dragging=false;
    if (selected.length >= 2) { preview.hidden = true; void merge(); }
    else { selected=[]; render(); setHint('同じ干支を2枚以上なぞってつなごう'); }
  }
  function mergedExponent(exps) {
    const high = Math.max(...exps);
    const scaled = exps.reduce((sum, exp) => sum + 2 ** (exp - high), 0);
    return high + Math.ceil(Math.log2(scaled));
  }
  const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
  function rectInAnimationLayer(element, layerRect = animationLayer.getBoundingClientRect()) {
    const rect = element.getBoundingClientRect();
    return { left: rect.left - layerRect.left, top: rect.top - layerRect.top, width: rect.width, height: rect.height };
  }
  function createFlyingTile(source, position) {
    const ghost = source.cloneNode(true);
    ghost.disabled = true;
    ghost.classList.remove('selected', 'swap-choice', 'merging-source');
    ghost.classList.add('flying-tile');
    Object.assign(ghost.style, { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px`, height: `${position.height}px`, opacity: '1' });
    animationLayer.append(ghost);
    return ghost;
  }
  function spawnMergeBurst(index) {
    const tile = board.children[index];
    if (!tile) return;
    const {left,top,width,height} = rectInAnimationLayer(tile);
    const x = left + width / 2, y = top + height / 2;
    const particles = [];
    const glow = document.createElement('span');
    glow.className = 'burst-glow'; glow.style.left = `${x}px`; glow.style.top = `${y}px`;
    animationLayer.append(glow); particles.push(glow);
    for (let i=0; i<10; i++) {
      const angle = (Math.PI * 2 * i / 10) + (Math.random() * .22);
      const radius = 34 + Math.random() * 26;
      const star = document.createElement('span');
      star.className = 'burst-star'; star.textContent = i % 3 === 0 ? '✦' : '★';
      star.style.left = `${x}px`; star.style.top = `${y}px`;
      star.style.setProperty('--dx', `${Math.cos(angle) * radius}px`);
      star.style.setProperty('--dy', `${Math.sin(angle) * radius}px`);
      animationLayer.append(star); particles.push(star);
    }
    for (let i=0; i<8; i++) {
      const flare = document.createElement('i');
      flare.className = 'burst-flare'; flare.style.left = `${x}px`; flare.style.top = `${y}px`;
      flare.style.setProperty('--angle', `${i * 45}deg`); animationLayer.append(flare); particles.push(flare);
    }
    window.setTimeout(() => particles.forEach(node => node.remove()), 900);
  }
  function groupPanelCounts(panels) {
    const counts = new Map();
    for (const panel of panels) {
      const key = `${exponentOf(panel)}:${isRare(panel)}`;
      if (!counts.has(key)) counts.set(key, { panel, count: 0 });
      counts.get(key).count++;
    }
    return [...counts.values()].sort((a, b) => exponentOf(a.panel) - exponentOf(b.panel));
  }
  function showRecordPopup(panel, removedGroups) {
    const created = document.querySelector('#record-created');
    const removed = document.querySelector('#record-removed');
    const exp = exponentOf(panel);
    const { name, image } = appearanceOf(panel);
    created.innerHTML = `<img src="eto/${image}" alt="${name}"><strong>${formatValue(exp)}・${name}</strong><span>${lap(exp)}周目の最高段階！</span>`;
    if (removedGroups.length) {
      removed.hidden = false;
      const items = removedGroups.map(({ panel, count }) => {
        const { name, image } = appearanceOf(panel);
        return `<span class="removed-item"><img src="eto/${image}" alt="${name}"><b>${formatValue(exponentOf(panel))} ×${count}</b></span>`;
      }).join('');
      removed.innerHTML = `盤面の下位パネルが消滅しました<div class="removed-list">${items}</div>`;
    } else {
      removed.hidden = false;
      removed.textContent = '今回は消滅する下位パネルはありません';
    }
    recordPopup.hidden = false;
    return new Promise(resolve => { recordResolver = resolve; });
  }
  function closeRecordPopup() {
    recordPopup.hidden = true;
    if (recordResolver) { const resolve = recordResolver; recordResolver = null; resolve(); }
  }
  function animateTile(tile, frames, timing) {
    if (!tile.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
    return tile.animate(frames, timing).finished.catch(() => {});
  }

  async function playMergeAnimation(path) {
    const tiles = path.map(index => board.children[index]);
    const positions = tiles.map(tile => ({ x: tile.offsetLeft, y: tile.offsetTop }));
    const step = Math.max(45, Math.min(145, 1250 / (tiles.length - 1)));
    line.replaceChildren();
    await Promise.all(tiles.slice(0, -1).map((tile, i) => {
      const dx = positions[i + 1].x - positions[i].x;
      const dy = positions[i + 1].y - positions[i].y;
      tile.style.zIndex = String(tiles.length - i);
      return animateTile(tile, [
        { transform: 'scale(.92)', opacity: 1 },
        { transform: `translate(${dx * .88}px, ${dy * .88}px) scale(.98)`, opacity: 1, offset: .78 },
        { transform: `translate(${dx}px, ${dy}px) scale(.86)`, opacity: 0 }
      ], { duration: step * 1.2, delay: i * step, easing: 'ease-in-out', fill: 'forwards' });
    }));
    tiles.slice(0, -1).forEach(tile => { tile.style.visibility = 'hidden'; });
  }

  function playBoardChanges(changes) {
    return Promise.all(changes.map(({index, kind}) => {
      const tile = board.children[index];
      if (kind === 'armor') {
        return animateTile(tile.querySelector('.cat-armor'), [
          { transform: 'scale(1)' }, { transform: 'scale(1.45) rotate(-10deg)' },
          { transform: 'scale(.6)', opacity: 0 }
        ], { duration: 340, fill: 'forwards' });
      }
      if (kind === 'cat') {
        return animateTile(tile, [
          { transform: 'translateY(0)' }, { transform: 'translateY(-18%) rotate(-9deg)', offset: .4 },
          { transform: 'translateY(-38%) rotate(8deg) scale(.65)', opacity: 0 }
        ], { duration: 380, fill: 'forwards' });
      }
      tile.style.outline = '3px solid #ffe475';
      tile.style.outlineOffset = '-3px';
      return animateTile(tile, [
        { transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.94)', opacity: 1, offset: .4 },
        { transform: 'scale(.45)', opacity: 0 }
      ], { duration: 430, easing: 'ease-out', fill: 'forwards' });
    }));
  }
  async function playFallAnimation(movements, previousRects, serial) {
    const falling = movements.filter(move => move.from === null || move.from !== move.to);
    if (!falling.length) return true;
    const rowGap = parseFloat(getComputedStyle(board).rowGap) || 0;
    const ghosts = falling.map(move => {
      const targetTile = board.children[move.to];
      const target = rectInAnimationLayer(targetTile);
      const start = move.from === null
        ? { ...target, top: -target.height - (Math.floor(move.to / COLS) * (target.height + rowGap)) }
        : previousRects[move.from];
      const ghost = createFlyingTile(targetTile, start);
      targetTile.style.opacity = '0';
      const distance = Math.abs(target.top - start.top);
      ghost.style.transitionDuration = `${Math.min(620, 220 + distance * .7)}ms`;
      return { ghost, dx: target.left - start.left, dy: target.top - start.top };
    });
    // 盤面上の最終タイルを隠してから、同じ絵柄の複製を開始位置に固定する。
    ghosts.forEach(({ghost}) => void ghost.offsetWidth);
    await new Promise(requestAnimationFrame);
    if (serial !== animationSerial) return false;
    ghosts.forEach(({ghost, dx, dy}) => { ghost.style.transform = `translate(${dx}px, ${dy}px)`; });
    await wait(650);
    if (serial !== animationSerial) return false;
    animationLayer.replaceChildren();
    board.querySelectorAll('.tile').forEach(tile => tile.style.opacity = '');
    return true;
  }
  async function merge() {
    const path = [...selected];
    const ingredients = path.map(i => cells[i]);
    const result = mergedExponent(ingredients.map(exponentOf));
    const scoreMultiplier = 1 + ingredients.filter(isRare).length;
    const endpoint = path.at(-1);
    const serial = ++animationSerial;
    animating = true;
    updateStatus();
    const previousRects = Array.from(board.children, tile => rectInAnimationLayer(tile));
    await playMergeAnimation(path);
    if (serial !== animationSerial) return;
    const previousWindowLower = lowerBound();
    path.forEach(i => cells[i] = null);
    const resultPanel = createZodiacPanel(result);
    cells[endpoint] = resultPanel;
    const madeNewMaximum = result > maxReached;
    maxReached = Math.max(maxReached, result);
    score += (result + 1) * path.length * 10 * scoreMultiplier;
    if (madeNewMaximum) swaps = 1;
    const { movements, changes, retiredPanels } = settleBoard(path, previousWindowLower);
    saveGame();
    selected = [];
    board.children[endpoint].outerHTML = tileMarkup(resultPanel, endpoint);
    updateStatus();
    const bonus = scoreMultiplier > 1 ? `（レア ×${scoreMultiplier}）` : '';
    setHint(`${path.length}枚を合体！ ${formatValue(result)}・${appearanceOf(resultPanel).name}ができました${bonus}`);
    playMergeSound();
    spawnMergeBurst(endpoint);
    await Promise.all([
      animateTile(board.children[endpoint], [
        { transform: 'scale(.85)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }
      ], { duration: 230 }),
      playBoardChanges(changes)
    ]);
    if (serial !== animationSerial) return;
    render();
    if (!await playFallAnimation(movements, previousRects, serial) || serial !== animationSerial) return;
    if (madeNewMaximum) {
      await showRecordPopup(resultPanel, groupPanelCounts(retiredPanels));
      if (serial !== animationSerial) return;
    }
    animating = false;
    updateStatus();
    checkGameOver();
  }
  function settleBoard(mergedIndices, previousWindowLower) {
    const min = lowerBound();
    const beforeCleanup = cells;
    const removedIndices = new Set(mergedIndices);
    const retiredIndices = new Set();
    cells.forEach((cell, index) => {
      const exp = exponentOf(cell);
      if (exp !== null && exp < min) {
        removedIndices.add(index);
        retiredIndices.add(index);
      }
    });
    const windowAdvanced = min > previousWindowLower;
    if (windowAdvanced) {
      cells = cells.map(cell => isCat(cell) ? null : cell);
    } else {
      const removed = [...removedIndices];
      cells = cells.map((cell, index) => {
        if (!isCat(cell)) return cell;
        const [row,col] = rcOf(index);
        const touched = removed.some(other => {
          const [otherRow,otherCol] = rcOf(other);
          return Math.abs(row-otherRow) + Math.abs(col-otherCol) === 1;
        });
        if (!touched) return cell;
        return cell.armor > 0 ? { type:'cat', armor:cell.armor - 1 } : null;
      });
    }
    cells = cells.map((cell, index) => retiredIndices.has(index) ? null : cell);
    const changes = [];
    beforeCleanup.forEach((cell, index) => {
      if (cell === cells[index]) return;
      let kind = 'retired';
      if (isCat(cell)) kind = cells[index] === null ? 'cat' : 'armor';
      changes.push({ index, kind });
    });
    const movements = [];
    for (let col=0; col<COLS; col++) {
      const stack=[];
      for (let row=ROWS-1; row>=0; row--) { const from=indexOf(row,col), v=cells[from]; if(v !== null) stack.push({value:v, from}); }
      for (let row=ROWS-1; row>=0; row--) {
        const to=indexOf(row,col), item=stack.shift();
        cells[to] = item ? item.value : randomPanel();
        movements.push({from:item?.from ?? null, to});
      }
    }
    return { movements, changes, retiredPanels: [...retiredIndices].map(index => beforeCleanup[index]) };
  }
  function hasConnectablePair() {
    return cells.some((cell, index) => {
      const exp = exponentOf(cell);
      return exp !== null && [index + 1, index + COLS, index + COLS + 1, index + COLS - 1]
        .some(neighbor => neighbor < SIZE && adjacent(index, neighbor) && exponentOf(cells[neighbor]) === exp);
    });
  }
  function checkGameOver() { if (!hasConnectablePair()) { ended=true; swapMode=false; finalScore.textContent=score.toLocaleString('ja-JP'); gameOver.hidden=false; updateStatus(); setHint('ゲームオーバー'); } }
  function useSwap(idx) {
    if (swapFirst === null) { swapFirst=idx; render(); setHint('入れ替えるもう1枚を選んでください'); return; }
    if (swapFirst === idx) { swapFirst=null; render(); return; }
    [cells[swapFirst],cells[idx]]=[cells[idx],cells[swapFirst]]; swaps=0; swapMode=false; swapFirst=null; render(); updateStatus(); setHint('位置を入れ替えました');
    saveGame();
    window.setTimeout(checkGameOver, 120);
  }
  boardWrap.addEventListener('pointerdown', e => { if(ended || animating) return; const idx=tileAtPoint(e.clientX,e.clientY); if(idx===null)return; if(swapMode) useSwap(idx); else if(!isCat(cells[idx])) { boardWrap.setPointerCapture(e.pointerId); startDrag(idx); } e.preventDefault(); });
  boardWrap.addEventListener('pointermove', e => { if(dragging) extendDrag(tileAtPoint(e.clientX,e.clientY)); });
  boardWrap.addEventListener('pointerup', endDrag); boardWrap.addEventListener('pointercancel', endDrag);
  swapButton.addEventListener('click', () => { if(!swaps || ended)return; swapMode=!swapMode; swapFirst=null; selected=[]; render(); updateStatus(); setHint(swapMode ? '入れ替えたい1枚目を選んでください' : '同じ干支を2枚以上なぞってつなごう'); });
  document.querySelector('#help').addEventListener('click', () => {
    helpPopup.showModal();
    helpPopup.querySelector('.tutorial-list').scrollTop = 0;
  });
  document.querySelector('#record-continue').addEventListener('click', closeRecordPopup);
  document.querySelector('#restart').addEventListener('click', init); document.querySelector('#play-again').addEventListener('click', init);
  document.querySelector('#legend-items').innerHTML = animals.map((name,i) => `<span class="legend-item"><img src="eto/${i+1}.png" alt="${name}"><b>${value(i)}</b></span>`).join('');
  document.querySelectorAll('.mini-tile').forEach(tile => {
    const exp = Number(tile.dataset.exp);
    tile.innerHTML = `<img src="eto/${exp % 12 + 1}.png" alt="${animals[exp % 12]}"><span>${formatValue(exp)}</span>${lap(exp) > 1 ? `<i class="lap-badge">${lap(exp)}周</i>` : ''}`;
  });
  if (!loadGame()) init();
})();
