// UI — DOM overlay shell: title, song select, HUD, countdown, fail, results.
// All screens are built once and toggled; zero per-frame DOM churn except
// the score counter (single textContent write when value changes).

export class UI {
  constructor(root = document.body) {
    this.root = root;
    this.callbacks = {};
    this._build();
    this._lastScore = -1;
  }

  on(name, fn) { this.callbacks[name] = fn; return this; }
  _emit(name, ...args) { if (this.callbacks[name]) this.callbacks[name](...args); }

  _el(tag, cls, parent, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    (parent || this.root).appendChild(e);
    return e;
  }

  _build() {
    // ---------- title ----------
    this.title = this._el('div', 'screen', this.root);
    this.title.id = 'title-screen';
    this._el('div', 'glow-title', this.title, 'NEON<span class="alt">RUSH</span>');
    this._el('div', 'subtitle', this.title, 'cyberpunk rhythm engine');
    this.hiscoreEl = this._el('div', 'hiscore', this.title, '');
    this.pressKey = this._el('div', 'press-key', this.title, '— PRESS ANY KEY —');
    const kb = this._el('div', 'keybind-row', this.title, '<span style="opacity:.6">KEYS:</span>');
    this.kbDFJK = this._el('div', 'opt', kb, 'D F J K');
    this.kbASKL = this._el('div', 'opt', kb, 'A S K L');
    this.kbDFJK.addEventListener('click', (e) => { e.stopPropagation(); this._emit('keyset', 'DFJK'); });
    this.kbASKL.addEventListener('click', (e) => { e.stopPropagation(); this._emit('keyset', 'ASKL'); });

    // ---------- song select ----------
    this.select = this._el('div', 'screen', this.root);
    this.select.id = 'select-screen';
    this._el('div', 'select-header', this.select, ':: SELECT TRACK ::');
    this.songList = this._el('div', 'song-list', this.select);
    this.selectHint = this._el('div', 'hint', this.select, '←/→ NAVIGATE · ENTER PLAY · ESC BACK');

    // ---------- HUD ----------
    this.hud = this._el('div', '', this.root); this.hud.id = 'hud';
    const sb = this._el('div', '', this.hud); sb.id = 'score-box';
    this.scoreVal = this._el('div', '', sb, '0'); this.scoreVal.id = 'score-val';
    this._el('div', '', sb, 'SCORE').id = 'score-label';
    this.songNameHud = this._el('div', '', this.hud, ''); this.songNameHud.id = 'song-name-hud';
    this.feverBanner = this._el('div', '', this.hud, '⚡ FEVER ⚡'); this.feverBanner.id = 'fever-banner';

    // ---------- countdown ----------
    this.countdownEl = this._el('div', '', this.root, ''); this.countdownEl.id = 'countdown';

    // ---------- fail ----------
    this.failOverlay = this._el('div', '', this.root); this.failOverlay.id = 'fail-overlay';
    this._el('div', 'fail-text', this.failOverlay, 'CONNECTION LOST');

    // ---------- results ----------
    this.results = this._el('div', 'screen', this.root);
    this.results.id = 'results-screen';
    this.gradeEl = this._el('div', 'grade-big', this.results, 'S');
    this.resultRows = this._el('div', 'result-rows', this.results);
    this.newRecordEl = this._el('div', 'new-record', this.results, '◆ NEW RECORD ◆');
    this._el('div', 'hint', this.results, 'PRESS ANY KEY TO CONTINUE');
  }

  // ---------- screen control ----------

  _show(el) { el.classList.add('visible'); }
  _hide(el) { el.classList.remove('visible'); }

  hideAll() {
    for (const s of [this.title, this.select, this.results]) this._hide(s);
    this.hud.classList.remove('visible');
    this.failOverlay.classList.remove('visible');
  }

  showTitle(bestTotal, keyset) {
    this.hideAll();
    this.hiscoreEl.textContent = bestTotal > 0 ? `HI-SCORE ${String(bestTotal).padStart(7, '0')}` : 'NO RECORDS YET — JACK IN';
    this.setKeysetUI(keyset);
    this._show(this.title);
  }

  setKeysetUI(keyset) {
    this.kbDFJK.classList.toggle('active', keyset === 'DFJK');
    this.kbASKL.classList.toggle('active', keyset === 'ASKL');
  }

  showSelect(songs, bests, focused) {
    this.hideAll();
    this.songList.innerHTML = '';
    this.cards = songs.map((s, i) => {
      const card = this._el('div', 'song-card', this.songList);
      card.style.setProperty('--song-color', s.color);
      card.style.setProperty('--song-glow', s.color + '88');
      card.innerHTML = `
        <h3>${s.name}</h3>
        <div class="bpm">${s.bpm}<small> BPM</small></div>
        <div class="diff" style="color:${s.color}">${s.difficulty}</div>
        <div class="best">${bests[s.id] ? 'BEST ' + String(bests[s.id].score).padStart(7, '0') + ' · ' + bests[s.id].grade : '— UNPLAYED —'}</div>`;
      card.addEventListener('click', () => this._emit('songPick', i));
      card.addEventListener('mouseenter', () => this._emit('songFocus', i));
      return card;
    });
    this.focusSong(focused || 0);
    this._show(this.select);
  }

  focusSong(i) {
    if (!this.cards) return;
    this.cards.forEach((c, j) => c.classList.toggle('focused', i === j));
  }

  showHUD(songName) {
    this.songNameHud.textContent = '▸ ' + songName;
    this.scoreVal.textContent = '0';
    this._lastScore = 0;
    this.hud.classList.add('visible');
  }
  hideHUD() { this.hud.classList.remove('visible'); }

  setScore(v) {
    if (v !== this._lastScore) {
      this.scoreVal.textContent = String(v).padStart(7, '0');
      this._lastScore = v;
    }
  }

  setFever(on, tier) {
    this.feverBanner.classList.toggle('on', on);
    if (on) this.feverBanner.textContent = tier >= 2 ? '⚡⚡ MAX FEVER ⚡⚡' : '⚡ FEVER ⚡';
  }

  /** n: 3,2,1 then 'GO'. */
  countdown(n) {
    const el = this.countdownEl;
    el.textContent = n === 0 ? 'GO!!' : String(n);
    el.style.transition = 'none';
    el.style.opacity = '1';
    el.style.transform = 'scale(1.4)';
    void el.offsetWidth; // reflow
    el.style.transition = 'opacity .8s ease, transform .8s ease';
    el.style.opacity = '0';
    el.style.transform = 'scale(0.9)';
  }

  showFail() { this.failOverlay.classList.add('visible'); }
  hideFail() { this.failOverlay.classList.remove('visible'); }

  /** stats: {score, maxCombo, counts:{...}, grade, accuracy, newRecord} */
  showResults(stats) {
    this.hideAll();
    this.gradeEl.textContent = stats.grade;
    this.gradeEl.classList.remove('shown');
    const gradeColors = { 'S+': '#ffd24a', 'S': '#ffd24a', 'A': '#00f0ff', 'B': '#7bff9e', 'C': '#ff9d4a', 'F': '#ff2050' };
    const gc = gradeColors[stats.grade] || '#fff';
    this.gradeEl.style.background = `linear-gradient(180deg, #fff, ${gc})`;
    this.gradeEl.style.webkitBackgroundClip = 'text';
    this.gradeEl.style.backgroundClip = 'text';
    this.gradeEl.style.filter = `drop-shadow(0 0 26px ${gc})`;

    const rows = [
      ['TOTAL SCORE', String(stats.score).padStart(7, '0'), ''],
      ['MAX COMBO', stats.maxCombo + 'x', ''],
      ['ACCURACY', (stats.accuracy * 100).toFixed(1) + '%', ''],
      ['MARVELOUS', stats.counts.marvelous, 'r-marv'],
      ['PERFECT', stats.counts.perfect, 'r-perf'],
      ['GREAT', stats.counts.great, 'r-great'],
      ['MISS', stats.counts.miss, 'r-miss']
    ];
    this.resultRows.innerHTML = '';
    const rowEls = rows.map(([k, v, cls]) => {
      const r = this._el('div', 'result-row ' + cls, this.resultRows);
      r.innerHTML = `<span class="k">${k}</span><span class="v">${v}</span>`;
      return r;
    });
    this.newRecordEl.classList.remove('shown');
    this._show(this.results);

    // staged fade-in sequence
    setTimeout(() => this.gradeEl.classList.add('shown'), 200);
    rowEls.forEach((r, i) => setTimeout(() => r.classList.add('shown'), 550 + i * 120));
    if (stats.newRecord) {
      setTimeout(() => this.newRecordEl.classList.add('shown'), 550 + rowEls.length * 120 + 200);
    }
  }
}
