// Цртање Monkeytype-стил графикона на Canvas 2D елементу

function getCssVar(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

export function renderResultChart(canvas, timeline) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(300, rect.width || 540);
  const height = Math.max(180, rect.height || 230);

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const subColor = getCssVar('--sub', '#646669');
  const subBright = getCssVar('--sub-bright', '#909296');
  const accentColor = getCssVar('--accent', '#e2b714');
  const errorColor = getCssVar('--error', '#ca4754');
  const borderColor = getCssVar('--border', 'rgba(255,255,255,0.08)');

  ctx.clearRect(0, 0, width, height);

  const data = timeline && timeline.length > 0 ? timeline : [{ second: 1, cpm: 0, rawCpm: 0, errors: 0 }];

  const pad = { top: 20, right: 20, bottom: 28, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxRaw = Math.max(100, ...data.map((d) => Math.max(d.cpm, d.rawCpm)));
  const yMax = Math.ceil(maxRaw / 50) * 50 + 50;
  const yTicks = 4;

  // Хоризонталне линије мреже и Y ознаке (ОУМ)
  ctx.font = '11px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= yTicks; i++) {
    const val = Math.round((yMax / yTicks) * i);
    const y = pad.top + plotH - (val / yMax) * plotH;

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotW, y);
    ctx.stroke();

    ctx.fillStyle = subBright;
    ctx.fillText(String(val), pad.left - 8, y);
  }

  const xAt = (idx) => {
    if (data.length === 1) return pad.left + plotW / 2;
    return pad.left + (idx / (data.length - 1)) * plotW;
  };
  const yAt = (val) => pad.top + plotH - (Math.min(yMax, Math.max(0, val)) / yMax) * plotH;

  // X оса (секунде)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.ceil(data.length / 8));
  data.forEach((d, idx) => {
    if (idx % step === 0 || idx === data.length - 1) {
      ctx.fillStyle = subBright;
      ctx.fillText(`${d.second}s`, xAt(idx), pad.top + plotH + 8);
    }
  });

  // Линија сирове брзине (испрекидана)
  if (data.length >= 2) {
    ctx.save();
    ctx.strokeStyle = subColor;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    data.forEach((d, idx) => {
      const x = xAt(idx);
      const y = yAt(d.rawCpm);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // Блага испуна испод главне ОУМ криве
  if (data.length >= 2) {
    ctx.save();
    ctx.beginPath();
    data.forEach((d, idx) => {
      const x = xAt(idx);
      const y = yAt(d.cpm);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xAt(data.length - 1), pad.top + plotH);
    ctx.lineTo(xAt(0), pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = accentColor;
    ctx.globalAlpha = 0.1;
    ctx.fill();
    ctx.restore();
  }

  // Главна ОУМ линија
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  data.forEach((d, idx) => {
    const x = xAt(idx);
    const y = yAt(d.cpm);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Тачке на линији и црвени крстићи за грешке
  data.forEach((d, idx) => {
    const x = xAt(idx);
    const y = yAt(d.cpm);

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(x, y, 2.8, 0, Math.PI * 2);
    ctx.fill();

    if (d.errors > 0) {
      const ey = yAt(d.rawCpm);
      ctx.strokeStyle = errorColor;
      ctx.lineWidth = 2;
      const r = 4;
      ctx.beginPath();
      ctx.moveTo(x - r, ey - r);
      ctx.lineTo(x + r, ey + r);
      ctx.moveTo(x + r, ey - r);
      ctx.lineTo(x - r, ey + r);
      ctx.stroke();
    }
  });

  // Легенда у горњем десном углу
  ctx.font = '11px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = accentColor;
  ctx.fillText('— ОУМ', width - 16, 10);
  ctx.fillStyle = subBright;
  ctx.fillText('--- Сирово', width - 72, 10);
  ctx.fillStyle = errorColor;
  ctx.fillText('✕ Грешка', width - 146, 10);
}
