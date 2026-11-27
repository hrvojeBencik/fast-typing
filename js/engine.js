import {
  COMMON_WORDS,
  HARD_LETTER_WORDS,
  EXAM_TEXTS,
  cyrillicToLatin,
  getTypistClass
} from '../data/serbian.js';

function capitalizeFirst(word) {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function pickRandom(arr, exclude) {
  if (arr.length <= 1) return arr[0];
  let item;
  let guard = 0;
  do {
    item = arr[Math.floor(Math.random() * arr.length)];
    guard++;
  } while (item === exclude && guard < 10);
  return item;
}

export function generateWordList(options = {}) {
  const {
    mode = 'time',
    script = 'cyrillic',
    count = 60,
    punctuation = false,
    numbers = false,
    uppercase = false,
    hardLetters = false,
    targetLetters = [],
    textIndex = null
  } = options;

  const convert = (txt) => (script === 'latin' ? cyrillicToLatin(txt) : txt);

  if (mode === 'text') {
    const idx =
      typeof textIndex === 'number' && textIndex >= 0 && textIndex < EXAM_TEXTS.length
        ? textIndex
        : Math.floor(Math.random() * EXAM_TEXTS.length);
    const chosen = EXAM_TEXTS[idx];
    const body = convert(chosen.text);
    return {
      words: body.split(/\s+/).filter(Boolean),
      meta: {
        title: convert(chosen.title),
        category: convert(chosen.category),
        textIndex: idx
      }
    };
  }

  if (mode === 'exam') {
    // 5-минутни симулатор испита: спајамо више реалистичних текстова насумичним редоследом
    const shuffled = [...EXAM_TEXTS].sort(() => Math.random() - 0.5);
    const combined = convert(shuffled.map((t) => t.text).join(' '));
    return {
      words: combined.split(/\s+/).filter(Boolean),
      meta: {
        title: script === 'latin' ? 'Ispit za klasu (5 min)' : 'Испит за класу (5 мин)',
        category: script === 'latin' ? 'Zvanična simulacija' : 'Званична симулација'
      }
    };
  }

  // Пул речи за режиме Време / Речи / Тешка слова
  const baseCommon = script === 'latin' ? COMMON_WORDS.map(cyrillicToLatin) : COMMON_WORDS;
  const baseHard = script === 'latin' ? HARD_LETTER_WORDS.map(cyrillicToLatin) : HARD_LETTER_WORDS;

  let pool = baseCommon;
  if (targetLetters && targetLetters.length > 0) {
    const lowerTargets = targetLetters.map((c) => c.toLowerCase());
    const matched = [...baseCommon, ...baseHard].filter((w) =>
      lowerTargets.some((ch) => w.toLowerCase().includes(ch))
    );
    if (matched.length >= 6) {
      pool = matched;
    }
  } else if (hardLetters || mode === 'hard') {
    pool = baseHard;
  }

  const words = [];
  let prev = '';
  let nextCapital = uppercase || punctuation;
  const punctMarks = [',', ',', ',', '.', '.', ':', ';', '?', '!'];
  const numberSamples = ['10', '15', '20', '24', '30', '45', '100', '160', '250', '300', '350', '2026'];
  const startsWithLetter = /^[а-яђјљњћџa-zčćđšž]/i;

  for (let i = 0; i < count; i++) {
    let word;
    if (numbers && i > 0 && Math.random() < 0.11) {
      word = pickRandom(numberSamples, prev);
    } else {
      word = pickRandom(pool, prev);
    }
    prev = word;

    if (nextCapital && startsWithLetter.test(word)) {
      word = capitalizeFirst(word);
      nextCapital = false;
    } else if (uppercase && Math.random() < 0.12 && startsWithLetter.test(word)) {
      word = capitalizeFirst(word);
    }

    if (punctuation && i < count - 1) {
      const roll = Math.random();
      if (roll < 0.18) {
        const mark = punctMarks[Math.floor(Math.random() * punctMarks.length)];
        word += mark;
        if (mark === '.' || mark === '?' || mark === '!') {
          nextCapital = true;
        }
      } else if (roll < 0.21 && word.length > 3) {
        word = `"${word}"`;
      }
    }

    if (punctuation && i === count - 1 && !/[.!?]$/.test(word)) {
      word += '.';
    }

    words.push(word);
  }

  return { words, meta: null };
}

export class TypingEngine {
  constructor(wordStrings, config = {}) {
    this.config = {
      mode: 'time',
      timeLimit: 30,
      strictExam: false,
      ...config
    };
    this.reset(wordStrings, this.config);
  }

  reset(wordStrings, config = this.config) {
    this.config = { ...this.config, ...config };
    this.words = wordStrings.map((target) => ({
      target,
      typed: '',
      submitted: false
    }));
    this.currentWordIndex = 0;
    this.started = false;
    this.finished = false;
    this.startTime = null;
    this.endTime = null;

    this.totalKeystrokes = 0;
    this.correctKeystrokes = 0;
    this.errorKeystrokes = 0;
    this.lastCharTime = null;

    // Праћење грешака и брзине по словима
    this.charStats = {}; // { 'ћ': { attempts: 0, errors: 0, totalMs: 0 } }

    // Временски снимци за графикон (по секунди)
    this.timeline = []; // { second, cpm, rawCpm, wpm, errors }
    this._secondErrors = 0;
  }

  appendWords(extraWords) {
    for (const target of extraWords) {
      this.words.push({ target, typed: '', submitted: false });
    }
  }

  get currentWord() {
    return this.words[this.currentWordIndex] || null;
  }

  get expectedChar() {
    const w = this.currentWord;
    if (!w) return null;
    if (w.typed.length < w.target.length) {
      return w.target[w.typed.length];
    }
    return ' ';
  }

  _ensureStart(now) {
    if (!this.started) {
      this.started = true;
      this.startTime = now;
      this.lastCharTime = now;
    }
  }

  _recordCharStat(expectedChar, isCorrect, now) {
    if (!expectedChar || expectedChar === ' ') return;
    const key = expectedChar.toLowerCase();
    if (!this.charStats[key]) {
      this.charStats[key] = { attempts: 0, errors: 0, totalMs: 0 };
    }
    this.charStats[key].attempts += 1;
    if (!isCorrect) {
      this.charStats[key].errors += 1;
    }
    if (this.lastCharTime) {
      const delta = Math.min(now - this.lastCharTime, 2500);
      this.charStats[key].totalMs += delta;
    }
  }

  typeChar(char, now = performance.now()) {
    if (this.finished) return { status: 'finished' };
    const word = this.currentWord;
    if (!word) return { status: 'finished' };

    this._ensureStart(now);

    if (char === ' ') {
      if (word.typed.length === 0) {
        return { status: 'ignored' };
      }
      word.submitted = true;
      // Прескочени знакови у речи рачунају се као грешка
      const missed = Math.max(0, word.target.length - word.typed.length);
      this.totalKeystrokes += 1;
      if (missed === 0 && word.typed === word.target) {
        this.correctKeystrokes += 1;
      } else {
        this.correctKeystrokes += 1; // размак сам по себи
        if (missed > 0) {
          this.errorKeystrokes += missed;
          this._secondErrors += missed;
          for (let i = word.typed.length; i < word.target.length; i++) {
            this._recordCharStat(word.target[i], false, now);
          }
        }
      }

      this.currentWordIndex += 1;
      this.lastCharTime = now;

      if (this.currentWordIndex >= this.words.length) {
        this.finish(now);
        return { status: 'word-complete', finished: true, correct: missed === 0 };
      }
      return { status: 'word-complete', finished: false, correct: missed === 0 };
    }

    // Ограничење вишка карактера на 10 по речи
    if (word.typed.length >= word.target.length + 10) {
      return { status: 'ignored' };
    }

    const pos = word.typed.length;
    const expected = pos < word.target.length ? word.target[pos] : null;
    const isCorrect = expected !== null && char === expected;

    word.typed += char;
    this.totalKeystrokes += 1;

    if (isCorrect) {
      this.correctKeystrokes += 1;
    } else {
      this.errorKeystrokes += 1;
      this._secondErrors += 1;
    }

    if (expected) {
      this._recordCharStat(expected, isCorrect, now);
    }

    this.lastCharTime = now;

    // Ако је последња реч у режиму речи/текста завршена тачно без чекања на размак (као Monkeytype)
    const isLastWord = this.currentWordIndex === this.words.length - 1;
    if (
      isLastWord &&
      this.config.mode !== 'time' &&
      this.config.mode !== 'exam' &&
      word.typed === word.target
    ) {
      word.submitted = true;
      this.finish(now);
      return { status: 'char', correct: isCorrect, finished: true };
    }

    return { status: 'char', correct: isCorrect, finished: false };
  }

  backspace(ctrlKey = false) {
    if (this.finished || !this.started) return false;
    const word = this.currentWord;
    if (!word) return false;

    if (word.typed.length > 0) {
      if (ctrlKey) {
        word.typed = '';
      } else {
        word.typed = word.typed.slice(0, -1);
      }
      return true;
    }

    // Повратак на претходну реч ако није била савршена
    if (this.currentWordIndex > 0) {
      const prev = this.words[this.currentWordIndex - 1];
      if (prev.typed !== prev.target) {
        this.currentWordIndex -= 1;
        prev.submitted = false;
        if (ctrlKey) {
          prev.typed = '';
        }
        return true;
      }
    }
    return false;
  }

  recordSecondSnapshot(second, now = performance.now()) {
    if (!this.started || this.finished) return;
    const metrics = this.getMetrics(now);
    this.timeline.push({
      second,
      cpm: metrics.cpm,
      rawCpm: metrics.rawCpm,
      wpm: metrics.wpm,
      errors: this._secondErrors
    });
    this._secondErrors = 0;
  }

  finish(now = performance.now()) {
    if (this.finished) return;
    this.finished = true;
    this.endTime = now;

    // Убележи финалну тачку на графикону
    const elapsedSec = Math.max(1, Math.round((now - (this.startTime || now)) / 1000));
    const lastSec = this.timeline.length > 0 ? this.timeline[this.timeline.length - 1].second : 0;
    if (elapsedSec > lastSec || this.timeline.length === 0) {
      const metrics = this.getMetrics(now);
      this.timeline.push({
        second: elapsedSec,
        cpm: metrics.cpm,
        rawCpm: metrics.rawCpm,
        wpm: metrics.wpm,
        errors: this._secondErrors
      });
      this._secondErrors = 0;
    }
  }

  getCharacterBreakdown() {
    let correct = 0;
    let incorrect = 0;
    let extra = 0;
    let missed = 0;

    for (let i = 0; i <= this.currentWordIndex && i < this.words.length; i++) {
      const w = this.words[i];
      const len = Math.min(w.typed.length, w.target.length);
      for (let j = 0; j < len; j++) {
        if (w.typed[j] === w.target[j]) {
          correct += 1;
        } else {
          incorrect += 1;
        }
      }
      if (w.typed.length > w.target.length) {
        extra += w.typed.length - w.target.length;
      }
      if (w.submitted && w.typed.length < w.target.length) {
        missed += w.target.length - w.typed.length;
      }
      // Исправан размак након предате речи броји се као тачан откуцај у дактилографији
      if (w.submitted && i < this.currentWordIndex) {
        correct += 1;
      }
    }

    return { correct, incorrect, extra, missed };
  }

  getMetrics(now = performance.now()) {
    const refTime = this.finished && this.endTime ? this.endTime : now;
    const elapsedMs = this.started && this.startTime ? Math.max(500, refTime - this.startTime) : 0;
    const elapsedMin = elapsedMs / 60000;

    const breakdown = this.getCharacterBreakdown();
    const netChars = breakdown.correct;

    const cpm = elapsedMin > 0 ? Math.round(netChars / elapsedMin) : 0;
    const rawCpm = elapsedMin > 0 ? Math.round(this.totalKeystrokes / elapsedMin) : 0;
    const wpm = Math.round(cpm / 5);
    const rawWpm = Math.round(rawCpm / 5);

    const accuracy =
      this.totalKeystrokes > 0
        ? Math.max(0, Math.min(100, Math.round((this.correctKeystrokes / this.totalKeystrokes) * 1000) / 10))
        : 100;

    // Конзистентност из серије сирове брзине по секунди
    let consistency = 100;
    if (this.timeline.length >= 2) {
      const vals = this.timeline.map((p) => p.rawCpm).filter((v) => v > 0);
      if (vals.length >= 2) {
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
        const cv = mean > 0 ? (Math.sqrt(variance) / mean) * 100 : 0;
        consistency = Math.max(0, Math.min(100, Math.round(100 - cv)));
      }
    }

    const totalErrors = this.errorKeystrokes;
    const typistClass = getTypistClass(cpm, totalErrors, this.config.strictExam);

    return {
      cpm,
      rawCpm,
      wpm,
      rawWpm,
      accuracy,
      consistency,
      totalErrors,
      elapsedSec: Math.round(elapsedMs / 1000),
      breakdown,
      typistClass
    };
  }

  getWeakLetters(limit = 5) {
    const entries = Object.entries(this.charStats)
      .filter(([, s]) => s.attempts >= 2)
      .map(([char, s]) => {
        const errorRate = s.errors / s.attempts;
        const avgMs = Math.round(s.totalMs / s.attempts);
        return {
          char,
          attempts: s.attempts,
          errors: s.errors,
          errorRate: Math.round(errorRate * 100),
          avgMs,
          score: errorRate * 100 + avgMs / 35
        };
      })
      .sort((a, b) => b.score - a.score);

    return entries.slice(0, limit);
  }
}
