import {
  EXAM_TEXTS,
  cyrillicToLatin,
  getVirtualMapForScript,
  getVisualKeyboardRows,
  getTypistClass
} from '../data/serbian.js';
import { TypingEngine, generateWordList } from './engine.js';
import { sound } from './sound.js';
import { renderResultChart } from './chart.js';

const STORAGE_KEY = 'daktilo_tip_state_v1';

const FINGER_NAMES = {
  L5: 'леви мали прст',
  L4: 'леви домали прст',
  L3: 'леви средњи прст',
  L2: 'леви кажипрст',
  R2: 'десни кажипрст',
  R3: 'десни средњи прст',
  R4: 'десни домали прст',
  R5: 'десни мали прст',
  THUMB: 'палац (размакница)'
};

let CHAR_TO_KEY = {};
function rebuildCharToKey(script) {
  CHAR_TO_KEY = {};
  const map = getVirtualMapForScript(script);
  for (const [code, pair] of Object.entries(map)) {
    const [normal, shifted] = pair;
    if (!CHAR_TO_KEY[normal]) CHAR_TO_KEY[normal] = { code, shift: false };
    if (shifted && !CHAR_TO_KEY[shifted]) CHAR_TO_KEY[shifted] = { code, shift: true };
  }
  CHAR_TO_KEY['„'] = { code: 'Digit2', shift: true };
  CHAR_TO_KEY['“'] = { code: 'Digit2', shift: true };
}

const DEFAULT_PERSISTENT = {
  settings: {
    theme: 'carbon',
    inputMode: 'virtual', // 'virtual' | 'system'
    caret: 'line', // 'line' | 'block' | 'underline'
    sound: 'soft', // 'soft' | 'mech' | 'off'
    showKeyboard: true,
    focusFade: true
  },
  config: {
    script: 'cyrillic', // 'cyrillic' | 'latin'
    mode: 'time', // 'time' | 'words' | 'text' | 'hard' | 'exam'
    timeValue: 30,
    wordsValue: 25,
    textIndex: 0,
    punctuation: false,
    numbers: false,
    uppercase: false
  },
  history: [],
  pbs: {} // кључ: `${mode}-${sub}`, вредност: { cpm, acc, date }
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_PERSISTENT);
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_PERSISTENT.settings, ...(parsed.settings || {}) },
      config: { ...DEFAULT_PERSISTENT.config, ...(parsed.config || {}) },
      history: Array.isArray(parsed.history) ? parsed.history : [],
      pbs: parsed.pbs || {}
    };
  } catch {
    return structuredClone(DEFAULT_PERSISTENT);
  }
}

const persisted = loadState();

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // ignore quota errors
  }
}

// DOM елементи
const appShell = document.getElementById('app');
const typingView = document.getElementById('typing-view');
const resultView = document.getElementById('result-view');
const typingContainer = document.getElementById('typing-container');
const hiddenInput = document.getElementById('hidden-input');
const focusOverlay = document.getElementById('focus-overlay');
const wordsViewport = document.getElementById('words-viewport');
const wordsEl = document.getElementById('words');
const caretEl = document.getElementById('caret');

const liveProgressEl = document.getElementById('live-progress');
const textMetaLabel = document.getElementById('text-meta-label');
const liveCpmEl = document.getElementById('live-cpm');
const liveAccEl = document.getElementById('live-acc');
const liveErrEl = document.getElementById('live-err');
const liveClassBadge = document.getElementById('live-class-badge');

const submodeGroup = document.getElementById('submode-group');
const modifierGroup = document.getElementById('modifier-group');
const modeGroup = document.getElementById('mode-group');

const latinWarning = document.getElementById('latin-warning');
const activeDrillBanner = document.getElementById('active-drill-banner');
const drillBannerText = document.getElementById('drill-banner-text');

const examSessionBar = document.getElementById('exam-session-bar');
const visualKeyboardWrap = document.getElementById('visual-keyboard-wrap');
const visualKeyboardEl = document.getElementById('visual-keyboard');
const vkNextHint = document.getElementById('vk-next-hint');

const layoutLabel = document.getElementById('layout-label');
const layoutDot = document.getElementById('layout-dot');
const brandSub = document.getElementById('brand-sub');
const scriptBadge = document.getElementById('script-badge');
const scriptLabel = document.getElementById('script-label');
const latinWarningText = document.getElementById('latin-warning-text');

// Стање сесије
let engine = null;
let currentWordsSource = [];
let currentMeta = null;
let timerInterval = null;
let remainingSec = 30;
let elapsedTicks = 0;
let scrollOffset = 0;
let targetLettersDrill = [];
let tabPressedAt = 0;

// Стање испитне серије (3 рада по 5 минута)
let examAttempts = [null, null, null];
let activeExamAttempt = 0;

// --- Иницијализација визуелне тастатуре ---
let vkKeyElements = {};

function buildVisualKeyboard() {
  vkKeyElements = {};
  visualKeyboardEl.innerHTML = '';
  const rows = getVisualKeyboardRows(persisted.config.script);
  for (const row of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = 'vk-row';
    for (const keyDef of row) {
      const keyEl = document.createElement('div');
      keyEl.className = `vk-key f-${keyDef.finger}`;
      if (keyDef.wide) keyEl.classList.add(keyDef.wide);
      if (keyDef.home) keyEl.classList.add('home-key');
      keyEl.dataset.code = keyDef.code;
      keyEl.dataset.finger = keyDef.finger;

      const mainSpan = document.createElement('span');
      mainSpan.textContent = keyDef.label;
      keyEl.appendChild(mainSpan);

      if (keyDef.shift) {
        const shiftSpan = document.createElement('span');
        shiftSpan.className = 'vk-shift';
        shiftSpan.textContent = keyDef.shift;
        keyEl.appendChild(shiftSpan);
      }

      vkKeyElements[keyDef.code] = keyEl;
      rowEl.appendChild(keyEl);
    }
    visualKeyboardEl.appendChild(rowEl);
  }
}

function updateVisualKeyboardHint() {
  // Очисти претходни target
  for (const el of Object.values(vkKeyElements)) {
    el.classList.remove('target');
  }

  if (!engine || engine.finished) {
    vkNextHint.innerHTML = 'Следећи тастер: <strong>—</strong>';
    return;
  }

  const nextChar = engine.expectedChar;
  if (!nextChar) return;

  const mapping = CHAR_TO_KEY[nextChar];
  if (mapping && vkKeyElements[mapping.code]) {
    const keyEl = vkKeyElements[mapping.code];
    keyEl.classList.add('target');
    const finger = keyEl.dataset.finger || '';
    if (mapping.shift) {
      if (finger.startsWith('L')) {
        vkKeyElements['ShiftRight']?.classList.add('target');
      } else {
        vkKeyElements['ShiftLeft']?.classList.add('target');
      }
    }
    const fingerText = FINGER_NAMES[finger] || '';
    const displayChar = nextChar === ' ' ? 'размак' : nextChar;
    vkNextHint.innerHTML = `Следећи тастер: <strong>${displayChar}</strong>${
      mapping.shift ? ' (+ Shift)' : ''
    } • ${fingerText}`;
  } else {
    vkNextHint.innerHTML = `Следећи тастер: <strong>${nextChar}</strong>`;
  }
}

function flashPressedKey(code) {
  const el = vkKeyElements[code];
  if (!el) return;
  el.classList.add('pressed');
  setTimeout(() => el.classList.remove('pressed'), 90);
}

// --- Примена подешавања ---
function applySettingsToUI() {
  const s = persisted.settings;
  document.documentElement.setAttribute('data-theme', s.theme);
  caretEl.className = `caret caret-${s.caret}`;
  sound.setMode(s.sound);
  appShell.classList.toggle('focus-fade-enabled', Boolean(s.focusFade));
  visualKeyboardWrap.classList.toggle('hidden', !s.showKeyboard);

  if (s.inputMode === 'virtual') {
    layoutLabel.textContent = 'Уграђена SR';
    layoutDot.classList.remove('system');
    latinWarning.classList.add('hidden');
  } else {
    layoutLabel.textContent = 'Системска (OS)';
    layoutDot.classList.add('system');
  }

  // Синхронизација писма
  const isLatin = persisted.config.script === 'latin';
  brandSub.textContent = isLatin ? 'srpska latinica' : 'српска ћирилица';
  scriptBadge.textContent = isLatin ? 'Lat' : 'Ћир';
  scriptLabel.textContent = isLatin ? 'Latinica' : 'Ћирилица';
  document.getElementById('set-script').value = persisted.config.script;

  // Синхронизација контрола у модалу
  document.getElementById('set-theme').value = s.theme;
  document.getElementById('set-input-mode').value = s.inputMode;
  document.getElementById('set-caret').value = s.caret;
  document.getElementById('set-sound').value = s.sound;
  document.getElementById('set-show-vk').checked = s.showKeyboard;
  document.getElementById('set-focus-fade').checked = s.focusFade;
}

// --- Конфигурациона трака ---
function renderConfigBar() {
  const cfg = persisted.config;

  // Модификатори
  const disableMods = cfg.mode === 'text' || cfg.mode === 'exam';
  modifierGroup.querySelectorAll('.cfg-btn').forEach((btn) => {
    const mod = btn.dataset.mod;
    btn.classList.toggle('active', Boolean(cfg[mod]) && !disableMods);
    btn.disabled = disableMods;
    btn.style.opacity = disableMods ? '0.4' : '1';
  });

  // Режими
  modeGroup.querySelectorAll('.cfg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === cfg.mode);
  });

  // Под-опције
  submodeGroup.innerHTML = '';
  if (cfg.mode === 'time') {
    [15, 30, 60, 120, 300].forEach((sec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cfg-btn ${cfg.timeValue === sec ? 'active' : ''}`;
      btn.textContent = sec === 300 ? '5м' : String(sec);
      btn.title = sec === 300 ? '300 секунди (5 минута)' : `${sec} секунди`;
      btn.addEventListener('click', () => {
        cfg.timeValue = sec;
        saveState();
        renderConfigBar();
        startNewTest();
      });
      submodeGroup.appendChild(btn);
    });
  } else if (cfg.mode === 'words' || cfg.mode === 'hard') {
    [10, 25, 50, 100].forEach((cnt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cfg-btn ${cfg.wordsValue === cnt ? 'active' : ''}`;
      btn.textContent = String(cnt);
      btn.addEventListener('click', () => {
        cfg.wordsValue = cnt;
        saveState();
        renderConfigBar();
        startNewTest();
      });
      submodeGroup.appendChild(btn);
    });
  } else if (cfg.mode === 'text') {
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'cfg-btn';
    prevBtn.textContent = '◀';
    prevBtn.title = 'Претходни текст';
    prevBtn.addEventListener('click', () => {
      cfg.textIndex = (cfg.textIndex - 1 + EXAM_TEXTS.length) % EXAM_TEXTS.length;
      saveState();
      renderConfigBar();
      startNewTest();
    });

    const cat = cfg.script === 'latin'
      ? cyrillicToLatin(EXAM_TEXTS[cfg.textIndex].category)
      : EXAM_TEXTS[cfg.textIndex].category;

    const labelBtn = document.createElement('button');
    labelBtn.type = 'button';
    labelBtn.className = 'cfg-btn active';
    labelBtn.textContent = `${cfg.textIndex + 1}/${EXAM_TEXTS.length}: ${cat}`;
    labelBtn.addEventListener('click', () => {
      cfg.textIndex = (cfg.textIndex + 1) % EXAM_TEXTS.length;
      saveState();
      renderConfigBar();
      startNewTest();
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'cfg-btn';
    nextBtn.textContent = '▶';
    nextBtn.title = 'Следећи текст';
    nextBtn.addEventListener('click', () => {
      cfg.textIndex = (cfg.textIndex + 1) % EXAM_TEXTS.length;
      saveState();
      renderConfigBar();
      startNewTest();
    });

    const randomBtn = document.createElement('button');
    randomBtn.type = 'button';
    randomBtn.className = 'cfg-btn';
    randomBtn.textContent = 'насумични';
    randomBtn.title = 'Изабери насумични текст';
    randomBtn.addEventListener('click', () => {
      pickRandomTextIndex();
      saveState();
      renderConfigBar();
      startNewTest();
    });

    submodeGroup.append(prevBtn, labelBtn, nextBtn, randomBtn);
  } else if (cfg.mode === 'exam') {
    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'cfg-btn active';
    infoBtn.textContent = `Рад ${activeExamAttempt + 1}/3 • 5 мин`;
    submodeGroup.appendChild(infoBtn);
  }
}

// --- Рендеровање речи и курсора ---
function createWordElement(wordObj) {
  const wordDiv = document.createElement('div');
  wordDiv.className = 'word';
  for (const ch of wordObj.target) {
    const span = document.createElement('span');
    span.className = 'letter';
    span.textContent = ch;
    wordDiv.appendChild(span);
  }
  return wordDiv;
}

function renderAllWords() {
  wordsEl.innerHTML = '';
  scrollOffset = 0;
  wordsEl.style.transform = 'translateY(0px)';

  const frag = document.createDocumentFragment();
  for (const wordObj of engine.words) {
    frag.appendChild(createWordElement(wordObj));
  }
  wordsEl.appendChild(frag);
  syncWordDOM(0);
  updateCaretPosition();
}

function syncWordDOM(wordIdx) {
  const wordObj = engine.words[wordIdx];
  const wordEl = wordsEl.children[wordIdx];
  if (!wordObj || !wordEl) return;

  const targetLen = wordObj.target.length;
  const typedLen = wordObj.typed.length;

  // Уклони старе extra елементе ако је обрисано
  while (wordEl.children.length > targetLen) {
    wordEl.removeChild(wordEl.lastChild);
  }

  for (let i = 0; i < targetLen; i++) {
    const letterEl = wordEl.children[i];
    letterEl.classList.remove('correct', 'incorrect');
    if (i < typedLen) {
      if (wordObj.typed[i] === wordObj.target[i]) {
        letterEl.classList.add('correct');
      } else {
        letterEl.classList.add('incorrect');
      }
    }
  }

  for (let i = targetLen; i < typedLen; i++) {
    const extraSpan = document.createElement('span');
    extraSpan.className = 'letter extra';
    extraSpan.textContent = wordObj.typed[i];
    wordEl.appendChild(extraSpan);
  }

  const hasError =
    wordObj.submitted &&
    wordObj.typed !== wordObj.target;
  wordEl.classList.toggle('error-word', hasError);
}

function updateCaretPosition() {
  if (!engine || !wordsEl.children.length) return;
  const wordIdx = Math.min(engine.currentWordIndex, wordsEl.children.length - 1);
  const wordEl = wordsEl.children[wordIdx];
  const wordObj = engine.words[wordIdx];
  if (!wordEl || !wordObj) return;

  const lineHeight = wordEl.offsetHeight || 48;
  const row = Math.round(wordEl.offsetTop / lineHeight);
  const targetOffset = row >= 2 ? (row - 1) * lineHeight : 0;

  if (targetOffset !== scrollOffset) {
    scrollOffset = targetOffset;
    wordsEl.style.transform = `translateY(-${scrollOffset}px)`;
  }

  const typedLen = wordObj.typed.length;
  let left = wordEl.offsetLeft;
  let top = wordEl.offsetTop;

  if (typedLen < wordEl.children.length) {
    const letterEl = wordEl.children[typedLen];
    left = wordEl.offsetLeft + letterEl.offsetLeft;
    top = wordEl.offsetTop + letterEl.offsetTop;
  } else if (wordEl.children.length > 0) {
    const lastEl = wordEl.children[wordEl.children.length - 1];
    left = wordEl.offsetLeft + lastEl.offsetLeft + lastEl.offsetWidth;
    top = wordEl.offsetTop + lastEl.offsetTop;
  }

  const caretStyle = persisted.settings.caret;
  const topAdjust = caretStyle === 'underline' ? 40 : 7;

  caretEl.style.left = `${left}px`;
  caretEl.style.top = `${top - scrollOffset + topAdjust}px`;
}

// --- Живи HUD и тајмер ---
function updateLiveHUD() {
  if (!engine) return;
  const cfg = persisted.config;

  if (cfg.mode === 'time' || cfg.mode === 'exam') {
    liveProgressEl.textContent = formatSeconds(remainingSec);
  } else {
    liveProgressEl.textContent = `${engine.currentWordIndex}/${engine.words.length}`;
  }

  if (!engine.started) {
    liveCpmEl.textContent = '0';
    liveAccEl.textContent = '100%';
    liveErrEl.textContent = '0';
    liveClassBadge.textContent = '—';
    return;
  }

  const m = engine.getMetrics();
  liveCpmEl.textContent = String(m.cpm);
  liveAccEl.textContent = `${m.accuracy}%`;
  liveErrEl.textContent = String(m.totalErrors);
  liveClassBadge.textContent = m.typistClass.label;
  liveClassBadge.style.color = m.typistClass.color;
}

function formatSeconds(sec) {
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  return String(sec);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function startTimerLoop() {
  stopTimer();
  const cfg = persisted.config;
  const isTimed = cfg.mode === 'time' || cfg.mode === 'exam';
  elapsedTicks = 0;

  timerInterval = setInterval(() => {
    if (!engine || engine.finished || !engine.started) return;
    elapsedTicks += 1;
    engine.recordSecondSnapshot(elapsedTicks);

    if (isTimed) {
      remainingSec = Math.max(0, remainingSec - 1);
      if (remainingSec === 0) {
        completeTest();
        return;
      }
    }
    updateLiveHUD();
  }, 1000);
}

function pickRandomTextIndex() {
  const cfg = persisted.config;
  if (EXAM_TEXTS.length <= 1) return 0;
  let next;
  do {
    next = Math.floor(Math.random() * EXAM_TEXTS.length);
  } while (next === cfg.textIndex);
  cfg.textIndex = next;
  return next;
}

function setScript(nextScript) {
  persisted.config.script = nextScript === 'latin' ? 'latin' : 'cyrillic';
  targetLettersDrill = [];
  saveState();
  rebuildCharToKey(persisted.config.script);
  buildVisualKeyboard();
  applySettingsToUI();
  renderConfigBar();
  startNewTest();
}

// --- Покретање и завршетак теста ---
function startNewTest({ repeatSame = false } = {}) {
  stopTimer();
  appShell.classList.remove('is-typing');
  typingView.classList.remove('hidden');
  resultView.classList.add('hidden');
  latinWarning.classList.add('hidden');

  const cfg = persisted.config;
  const isTimed = cfg.mode === 'time' || cfg.mode === 'exam';
  const timeLimit = cfg.mode === 'exam' ? 300 : cfg.timeValue;
  remainingSec = timeLimit;

  if (!repeatSame || currentWordsSource.length === 0) {
    const count =
      cfg.mode === 'time'
        ? Math.max(80, Math.round(cfg.timeValue * 2.2))
        : cfg.wordsValue;

    const generated = generateWordList({
      mode: cfg.mode,
      script: cfg.script,
      count,
      punctuation: cfg.punctuation,
      numbers: cfg.numbers,
      uppercase: cfg.uppercase,
      hardLetters: cfg.mode === 'hard',
      targetLetters: targetLettersDrill,
      textIndex: cfg.textIndex
    });
    currentWordsSource = generated.words;
    currentMeta = generated.meta;
  }

  engine = new TypingEngine(currentWordsSource, {
    mode: cfg.mode,
    timeLimit,
    strictExam: cfg.mode === 'exam'
  });

  // Банери
  if (targetLettersDrill.length > 0 && (cfg.mode === 'time' || cfg.mode === 'words' || cfg.mode === 'hard')) {
    activeDrillBanner.classList.remove('hidden');
    drillBannerText.innerHTML = `Циљана вежба слабих слова: <strong>${targetLettersDrill.join(', ')}</strong>`;
  } else {
    activeDrillBanner.classList.add('hidden');
  }

  if (currentMeta) {
    textMetaLabel.classList.remove('hidden');
    textMetaLabel.textContent = `${currentMeta.category} — ${currentMeta.title}`;
  } else {
    textMetaLabel.classList.add('hidden');
  }

  examSessionBar.classList.toggle('hidden', cfg.mode !== 'exam');
  if (cfg.mode === 'exam') {
    updateExamSessionBar();
  }

  renderAllWords();
  updateLiveHUD();
  updateVisualKeyboardHint();
  focusTypingInput();
}

function updateExamSessionBar() {
  let best = null;
  for (let i = 0; i < 3; i++) {
    const scoreEl = document.getElementById(`exam-score-${i}`);
    const stepEl = examSessionBar.querySelector(`[data-attempt="${i}"]`);
    stepEl.classList.toggle('current', i === activeExamAttempt);

    const attempt = examAttempts[i];
    if (attempt) {
      scoreEl.textContent = `${attempt.cpm} оум (${attempt.errors} гр)`;
      if (!best || attempt.cpm > best.cpm) {
        best = attempt;
      }
    } else {
      scoreEl.textContent = '—';
    }
  }
  const bestEl = document.getElementById('exam-best-score');
  if (best) {
    const cls = getTypistClass(best.cpm, best.errors, true);
    bestEl.textContent = `${best.cpm} оум • ${cls.label}`;
  } else {
    bestEl.textContent = '—';
  }
}

function completeTest() {
  stopTimer();
  engine.finish();
  appShell.classList.remove('is-typing');
  sound.playFinish();

  const metrics = engine.getMetrics();
  const cfg = persisted.config;

  // Сачувај у историју и ПБ
  const scriptTag = cfg.script === 'latin' ? 'лат' : 'ћир';
  const baseMode =
    cfg.mode === 'time'
      ? `време ${cfg.timeValue}с`
      : cfg.mode === 'words'
      ? `речи ${cfg.wordsValue}`
      : cfg.mode === 'text'
      ? `текст`
      : cfg.mode === 'hard'
      ? `тешка слова`
      : `испит 5м`;
  const modeKey = `${baseMode} (${scriptTag})`;

  persisted.history.unshift({
    mode: modeKey,
    cpm: metrics.cpm,
    wpm: metrics.wpm,
    acc: metrics.accuracy,
    errors: metrics.totalErrors,
    classLabel: metrics.typistClass.label,
    date: new Date().toLocaleString('sr-Cyrl-RS', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  });
  persisted.history = persisted.history.slice(0, 30);

  if (!persisted.pbs[modeKey] || metrics.cpm > persisted.pbs[modeKey].cpm) {
    persisted.pbs[modeKey] = {
      cpm: metrics.cpm,
      acc: metrics.accuracy,
      classLabel: metrics.typistClass.label
    };
  }
  saveState();

  // Испитна серија (3 рада)
  if (cfg.mode === 'exam') {
    examAttempts[activeExamAttempt] = {
      cpm: metrics.cpm,
      errors: metrics.totalErrors,
      acc: metrics.accuracy
    };
    activeExamAttempt = (activeExamAttempt + 1) % 3;
    updateExamSessionBar();
    renderConfigBar();
  }

  // Прикажи екран резултата
  typingView.classList.add('hidden');
  resultView.classList.remove('hidden');

  document.getElementById('res-cpm').textContent = String(metrics.cpm);
  document.getElementById('res-acc').textContent = `${metrics.accuracy}%`;
  document.getElementById('res-wpm').textContent = String(metrics.wpm);
  document.getElementById('res-raw-cpm').textContent = String(metrics.rawCpm);
  const b = metrics.breakdown;
  document.getElementById('res-chars').textContent = `${b.correct}/${b.incorrect}/${b.extra}/${b.missed}`;
  document.getElementById('res-errors').textContent = String(metrics.totalErrors);
  document.getElementById('res-consistency').textContent = `${metrics.consistency}%`;
  document.getElementById('res-time').textContent = `${metrics.elapsedSec}s`;

  const badge = document.getElementById('res-class-badge');
  badge.textContent = metrics.typistClass.label;
  badge.style.color = metrics.typistClass.color;
  document.getElementById('res-class-desc').textContent = metrics.typistClass.desc;

  const warnEl = document.getElementById('res-class-warning');
  if (metrics.typistClass.warning) {
    warnEl.textContent = metrics.typistClass.warning;
    warnEl.classList.remove('hidden');
  } else {
    warnEl.classList.add('hidden');
  }

  // Слаба слова
  const weak = engine.getWeakLetters(5).filter((w) => w.errors > 0 || w.avgMs > 320);
  const weakPanel = document.getElementById('weak-letters-panel');
  const weakList = document.getElementById('weak-letters-list');
  if (weak.length > 0) {
    weakPanel.classList.remove('hidden');
    weakList.innerHTML = '';
    weak.forEach((item) => {
      const chip = document.createElement('span');
      chip.className = 'weak-chip';
      chip.innerHTML = `<strong>${item.char}</strong> ${item.errors} гр · ${item.avgMs} ms`;
      weakList.appendChild(chip);
    });
    document.getElementById('btn-practice-weak').onclick = () => {
      targetLettersDrill = weak.map((w) => w.char);
      if (persisted.config.mode === 'text' || persisted.config.mode === 'exam') {
        persisted.config.mode = 'words';
        persisted.config.wordsValue = 25;
      }
      saveState();
      renderConfigBar();
      startNewTest();
    };
  } else {
    weakPanel.classList.add('hidden');
  }

  requestAnimationFrame(() => {
    renderResultChart(document.getElementById('result-chart'), engine.timeline);
  });
}

// --- Обрада уноса са тастатуре ---
function ensureExtraWordsIfNeeded() {
  const cfg = persisted.config;
  if ((cfg.mode === 'time' || cfg.mode === 'exam') && engine.words.length - engine.currentWordIndex < 25) {
    const more = generateWordList({
      mode: cfg.mode === 'exam' ? 'exam' : 'time',
      script: cfg.script,
      count: 40,
      punctuation: cfg.punctuation,
      numbers: cfg.numbers,
      uppercase: cfg.uppercase,
      targetLetters: targetLettersDrill
    });
    const startIdx = engine.words.length;
    engine.appendWords(more.words);
    const frag = document.createDocumentFragment();
    for (let i = startIdx; i < engine.words.length; i++) {
      frag.appendChild(createWordElement(engine.words[i]));
    }
    wordsEl.appendChild(frag);
  }
}

function handleCharInput(char) {
  if (!engine || engine.finished) return;
  const wasStarted = engine.started;
  const prevWordIdx = engine.currentWordIndex;

  const res = engine.typeChar(char);
  if (res.status === 'ignored') return;

  if (!wasStarted && engine.started) {
    appShell.classList.add('is-typing');
    startTimerLoop();
  }

  if (res.status === 'word-complete') {
    sound.playClick();
    syncWordDOM(prevWordIdx);
    ensureExtraWordsIfNeeded();
  } else if (res.status === 'char') {
    if (res.correct) sound.playClick();
    else sound.playError();
    syncWordDOM(engine.currentWordIndex);
  }

  updateCaretPosition();
  updateLiveHUD();
  updateVisualKeyboardHint();

  if (res.finished) {
    completeTest();
  }
}

function handleBackspace(ctrlKey) {
  if (!engine || engine.finished) return;
  const prevIdx = engine.currentWordIndex;
  const changed = engine.backspace(ctrlKey);
  if (!changed) return;

  sound.playClick();
  syncWordDOM(prevIdx);
  if (engine.currentWordIndex !== prevIdx) {
    syncWordDOM(engine.currentWordIndex);
  }
  updateCaretPosition();
  updateLiveHUD();
  updateVisualKeyboardHint();
}

function mapVirtualKey(e) {
  const pair = getVirtualMapForScript(persisted.config.script)[e.code];
  if (!pair) return null;
  const [normal, shifted] = pair;
  const isLetter = /^Key[A-Z]$/.test(e.code) || ['BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote'].includes(e.code);
  if (isLetter) {
    const caps = e.getModifierState && e.getModifierState('CapsLock');
    const useUpper = Boolean(e.shiftKey) !== Boolean(caps);
    return useUpper ? shifted : normal;
  }
  return e.shiftKey ? shifted : normal;
}

function isAnyModalOpen() {
  return !document.querySelector('.modal-backdrop:not(.hidden)');
}

function focusTypingInput() {
  if (resultView.classList.contains('hidden') && isAnyModalOpen()) {
    hiddenInput.focus({ preventScroll: true });
    focusOverlay.classList.add('hidden');
  }
}

// Слушачи догађаја за унос
document.addEventListener('keydown', (e) => {
  // Глобалне пречице
  if (e.key === 'Escape') {
    const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
    if (openModal) {
      openModal.classList.add('hidden');
      focusTypingInput();
      return;
    }
    e.preventDefault();
    startNewTest();
    return;
  }

  if (e.key === 'Tab') {
    if (!isAnyModalOpen()) return;
    e.preventDefault();
    tabPressedAt = performance.now();
    return;
  }

  if (e.key === 'Enter' && performance.now() - tabPressedAt < 900) {
    e.preventDefault();
    tabPressedAt = 0;
    startNewTest();
    return;
  }

  if (!isAnyModalOpen() || !resultView.classList.contains('hidden')) {
    return;
  }

  if (document.activeElement !== hiddenInput) {
    focusTypingInput();
  }

  if (e.ctrlKey || e.metaKey || e.altKey) {
    if (e.key === 'Backspace' && (e.ctrlKey || e.altKey)) {
      e.preventDefault();
      handleBackspace(true);
    }
    return;
  }

  if (e.key === 'Backspace') {
    e.preventDefault();
    flashPressedKey('Backspace');
    handleBackspace(false);
    return;
  }

  if (e.isComposing || e.key === 'Process') {
    return;
  }

  if (persisted.settings.inputMode === 'virtual') {
    const mapped = mapVirtualKey(e);
    if (mapped) {
      e.preventDefault();
      flashPressedKey(e.code);
      handleCharInput(mapped);
    }
    return;
  }

  // Системски режим уноса
  if (e.key.length === 1) {
    e.preventDefault();
    flashPressedKey(e.code);
    const expected = engine.expectedChar || '';
    const isCyrInput = /[а-яА-ЯђјљњћџЂЈЉЊЋЏ]/.test(e.key);
    const isLatInput = /[a-zA-ZčćđšžČĆĐŠŽ]/.test(e.key);

    if (persisted.config.script === 'cyrillic') {
      if (isLatInput && /[а-яА-ЯђјљњћџЂЈЉЊЋЏ]/.test(expected)) {
        latinWarningText.innerHTML = 'Примећен је унос латиницом. Пребаците системску тастатуру на <strong>Српску ћирилицу</strong> или укључите уграђени распоред.';
        latinWarning.classList.remove('hidden');
      } else if (isCyrInput) {
        latinWarning.classList.add('hidden');
      }
    } else {
      if (isCyrInput && /[a-zA-ZčćđšžČĆĐŠŽ]/.test(expected)) {
        latinWarningText.innerHTML = 'Примећен је унос ћирилицом. Пребаците системску тастатуру на <strong>Српску латиницу</strong> или укључите уграђени распоред.';
        latinWarning.classList.remove('hidden');
      } else if (isLatInput) {
        latinWarning.classList.add('hidden');
      }
    }
    handleCharInput(e.key);
  }
});

// Подршка за мобилне тастатуре / IME преко input догађаја
hiddenInput.addEventListener('input', () => {
  const val = hiddenInput.value;
  if (!val) return;
  hiddenInput.value = '';
  for (const ch of val) {
    handleCharInput(ch);
  }
});

hiddenInput.addEventListener('blur', () => {
  setTimeout(() => {
    if (
      document.activeElement !== hiddenInput &&
      resultView.classList.contains('hidden') &&
      isAnyModalOpen() &&
      engine?.started &&
      !engine?.finished
    ) {
      focusOverlay.classList.remove('hidden');
    }
  }, 120);
});

typingContainer.addEventListener('click', () => {
  focusTypingInput();
});

focusOverlay.addEventListener('click', () => {
  focusTypingInput();
});

// --- UI Контроле и модали ---
modifierGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-mod]');
  if (!btn || btn.disabled) return;
  const mod = btn.dataset.mod;
  persisted.config[mod] = !persisted.config[mod];
  saveState();
  renderConfigBar();
  startNewTest();
});

modeGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-mode]');
  if (!btn) return;
  persisted.config.mode = btn.dataset.mode;
  saveState();
  renderConfigBar();
  startNewTest();
});

function goNextTest() {
  if (persisted.config.mode === 'text') {
    pickRandomTextIndex();
    saveState();
    renderConfigBar();
  }
  startNewTest();
}

document.getElementById('btn-restart').addEventListener('click', () => startNewTest({ repeatSame: true }));
document.getElementById('btn-next-test').addEventListener('click', goNextTest);
document.getElementById('brand-reset').addEventListener('click', () => {
  setScript(persisted.config.script === 'cyrillic' ? 'latin' : 'cyrillic');
});
document.getElementById('btn-res-next').addEventListener('click', goNextTest);
document.getElementById('btn-res-repeat').addEventListener('click', () => startNewTest({ repeatSame: true }));

document.getElementById('btn-script-toggle').addEventListener('click', () => {
  setScript(persisted.config.script === 'cyrillic' ? 'latin' : 'cyrillic');
});

document.getElementById('btn-clear-drill').addEventListener('click', () => {
  targetLettersDrill = [];
  startNewTest();
});

document.getElementById('btn-reset-exam').addEventListener('click', () => {
  examAttempts = [null, null, null];
  activeExamAttempt = 0;
  renderConfigBar();
  startNewTest();
});

document.getElementById('btn-layout-toggle').addEventListener('click', () => {
  persisted.settings.inputMode = persisted.settings.inputMode === 'virtual' ? 'system' : 'virtual';
  saveState();
  applySettingsToUI();
  focusTypingInput();
});

document.getElementById('btn-switch-builtin').addEventListener('click', () => {
  persisted.settings.inputMode = 'virtual';
  saveState();
  applySettingsToUI();
  focusTypingInput();
});

document.getElementById('btn-keyboard-toggle').addEventListener('click', () => {
  persisted.settings.showKeyboard = !persisted.settings.showKeyboard;
  saveState();
  applySettingsToUI();
  focusTypingInput();
});

// Модали
function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
  focusTypingInput();
}

document.getElementById('btn-guide').addEventListener('click', () => openModal('modal-guide'));
document.getElementById('btn-settings').addEventListener('click', () => openModal('modal-settings'));
document.getElementById('btn-history').addEventListener('click', () => {
  renderHistoryModal();
  openModal('modal-history');
});

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      closeModal(backdrop.id);
    }
  });
});

// Подешавања
document.getElementById('set-theme').addEventListener('change', (e) => {
  persisted.settings.theme = e.target.value;
  saveState();
  applySettingsToUI();
  if (!resultView.classList.contains('hidden')) {
    renderResultChart(document.getElementById('result-chart'), engine.timeline);
  }
});

document.getElementById('set-script').addEventListener('change', (e) => {
  setScript(e.target.value);
});

document.getElementById('set-input-mode').addEventListener('change', (e) => {
  persisted.settings.inputMode = e.target.value;
  saveState();
  applySettingsToUI();
});

document.getElementById('set-caret').addEventListener('change', (e) => {
  persisted.settings.caret = e.target.value;
  saveState();
  applySettingsToUI();
  updateCaretPosition();
});

document.getElementById('set-sound').addEventListener('change', (e) => {
  persisted.settings.sound = e.target.value;
  saveState();
  applySettingsToUI();
});

document.getElementById('set-show-vk').addEventListener('change', (e) => {
  persisted.settings.showKeyboard = e.target.checked;
  saveState();
  applySettingsToUI();
});

document.getElementById('set-focus-fade').addEventListener('change', (e) => {
  persisted.settings.focusFade = e.target.checked;
  saveState();
  applySettingsToUI();
});

// Историја модал
function renderHistoryModal() {
  const pbGrid = document.getElementById('pb-grid');
  const historyList = document.getElementById('history-list');

  pbGrid.innerHTML = '';
  const pbEntries = Object.entries(persisted.pbs);
  if (pbEntries.length === 0) {
    pbGrid.innerHTML = '<div class="pb-card"><span>Нема рекорда</span><strong>—</strong><small>Заврши први тест</small></div>';
  } else {
    pbEntries.forEach(([mode, pb]) => {
      const card = document.createElement('div');
      card.className = 'pb-card';
      card.innerHTML = `<span>${mode}</span><strong>${pb.cpm} оум</strong><small>${pb.acc}% • ${pb.classLabel}</small>`;
      pbGrid.appendChild(card);
    });
  }

  historyList.innerHTML = '';
  if (persisted.history.length === 0) {
    historyList.innerHTML = '<p style="color: var(--sub-bright); font-size: 0.9rem;">Још нема сачуваних тестова.</p>';
  } else {
    persisted.history.forEach((h) => {
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <span>${h.mode}</span>
        <strong>${h.cpm} оум</strong>
        <span>${h.acc}% (${h.errors} гр)</span>
        <span style="color: var(--accent)">${h.classLabel}</span>
        <span class="h-date">${h.date}</span>
      `;
      historyList.appendChild(row);
    });
  }
}

document.getElementById('btn-clear-history').addEventListener('click', () => {
  persisted.history = [];
  persisted.pbs = {};
  saveState();
  renderHistoryModal();
});

window.addEventListener('resize', () => {
  updateCaretPosition();
  if (!resultView.classList.contains('hidden') && engine) {
    renderResultChart(document.getElementById('result-chart'), engine.timeline);
  }
});

// Покретање апликације
rebuildCharToKey(persisted.config.script);
buildVisualKeyboard();
applySettingsToUI();
renderConfigBar();
startNewTest();
