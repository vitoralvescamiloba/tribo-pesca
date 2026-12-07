// Lua e janelas de pesca, calculadas no próprio aparelho (sem internet e sem chave).
// Fórmulas astronômicas de baixa precisão: fase ±~3 h, nascer/pôr da lua ±~10 min. Suficiente para pesca.
const RAD = Math.PI / 180, DAY = 86400000, E = RAD * 23.4397;
const toDays = (ms) => ms / DAY + 2440587.5 - 2451545;
const norm2pi = (a) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
const normPi = (a) => { const x = norm2pi(a); return x > Math.PI ? x - 2 * Math.PI : x; };

function moonCoords(d) {
  const L = RAD * (218.316 + 13.176396 * d), M = RAD * (134.963 + 13.064993 * d), F = RAD * (93.272 + 13.22935 * d);
  const l = L + RAD * 6.289 * Math.sin(M), b = RAD * 5.128 * Math.sin(F), dist = 385001 - 20905 * Math.cos(M);
  return { lon: l, ra: Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l)), dec: Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l)), dist };
}
function sunLon(d) {
  const M = RAD * (357.5291 + 0.98560028 * d), C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  return M + C + RAD * 102.9372 + Math.PI;
}

// Fase: 0 = nova, 0.25 = quarto crescente, 0.5 = cheia, 0.75 = quarto minguante.
export function moonPhase(ms) {
  const d = toDays(ms);
  const phase = norm2pi(moonCoords(d).lon - sunLon(d)) / (2 * Math.PI);
  const fraction = (1 - Math.cos(phase * 2 * Math.PI)) / 2;
  return { phase, fraction };
}
export function phaseName(p) {
  const n = [['Lua nova', 0.03], ['Lua crescente', 0.22], ['Quarto crescente', 0.28], ['Gibosa crescente', 0.47], ['Lua cheia', 0.53], ['Gibosa minguante', 0.72], ['Quarto minguante', 0.78], ['Lua minguante', 0.97]];
  for (const [name, max] of n) if (p < max) return name;
  return 'Lua nova';
}

// Altura e ângulo horário da lua num lugar. lat/lng em graus (lng leste positivo).
function moonAt(ms, lat, lng) {
  const d = toDays(ms), c = moonCoords(d);
  const H = RAD * (280.16 + 360.9856235 * d) + RAD * lng - c.ra; // tempo sideral local - ascensão reta
  const phi = RAD * lat;
  const alt = Math.asin(Math.sin(phi) * Math.sin(c.dec) + Math.cos(phi) * Math.cos(c.dec) * Math.cos(H));
  const h0 = RAD * (0.7275 * Math.asin(6378.14 / c.dist) / RAD - 0.5667); // nascer/pôr aparente
  return { alt: alt - h0, H };
}

// Procura passagens por zero de f(t) subindo (neg → pos) entre [t0, t1], com passos de 10 min e refinamento.
function crossings(f, t0, t1, up) {
  const out = []; const step = 10 * 60e3;
  let a = t0, fa = f(a);
  for (let t = t0 + step; t <= t1 + step; t += step) {
    const fb = f(t);
    if (Number.isFinite(fa) && Number.isFinite(fb) && (up ? fa < 0 && fb >= 0 : fa > 0 && fb <= 0)) {
      let lo = a, hi = t;
      for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; const fm = f(mid); if (up ? fm < 0 : fm > 0) lo = mid; else hi = mid; }
      const r = (lo + hi) / 2; if (r >= t0 && r <= t1) out.push(r);
    }
    a = t; fa = fb;
  }
  return out;
}

// Eventos da lua no dia local que contém `ms`: nascer, pôr, passagem alta (acima de nós) e baixa (abaixo dos pés).
export function moonEvents(ms, lat, lng) {
  const s = new Date(ms); s.setHours(0, 0, 0, 0);
  const t0 = s.getTime(), t1 = t0 + DAY - 1;
  const alt = (t) => moonAt(t, lat, lng).alt;
  const upper = (t) => { const h = normPi(moonAt(t, lat, lng).H); return Math.abs(h) < 1.6 ? h : NaN; };
  const lower = (t) => { const h = normPi(moonAt(t, lat, lng).H - Math.PI); return Math.abs(h) < 1.6 ? h : NaN; };
  return { start: t0, rise: crossings(alt, t0, t1, true), set: crossings(alt, t0, t1, false), upper: crossings(upper, t0, t1, true), lower: crossings(lower, t0, t1, true) };
}

// Janelas "solunares" (tradição dos pescadores): principais = passagem da lua ±1 h; menores = nascer/pôr ±30 min.
export function solunar(ms, lat, lng) {
  const ev = moonEvents(ms, lat, lng);
  const mk = (t, kind, half) => ({ kind, from: t - half, to: t + half, at: t });
  const list = [...ev.upper.map((t) => mk(t, 'major', 60 * 60e3)), ...ev.lower.map((t) => mk(t, 'major', 60 * 60e3)), ...ev.rise.map((t) => mk(t, 'minor', 30 * 60e3)), ...ev.set.map((t) => mk(t, 'minor', 30 * 60e3))];
  list.sort((a, b) => a.from - b.from);
  return { windows: list, rise: ev.rise[0] ?? null, set: ev.set[0] ?? null };
}

// Tendência da pressão a partir de uma série horária (hPa) e do índice da hora atual: variação em 3 h.
export function pressureTrend(series, idx) {
  if (!Array.isArray(series) || idx == null || idx < 3 || series[idx] == null || series[idx - 3] == null) return null;
  const now = series[idx], d = now - series[idx - 3];
  const label = d >= 3 ? 'Subindo rápido' : d >= 1 ? 'Subindo' : d > -1 ? 'Estável' : d > -3 ? 'Caindo' : 'Caindo rápido';
  return { now, delta: d, label, dir: d >= 1 ? 'up' : d <= -1 ? 'down' : 'flat' };
}

// Ícone da lua (SVG): parte iluminada desenhada pela fase.
export function moonSvg(phase, size = 44) {
  const r = 20, c = 24, k = Math.cos(phase * 2 * Math.PI); // k: 1 nova → -1 cheia
  const waxing = phase < 0.5;
  // Terminador: elipse de semi-eixo |k|*r. Lado iluminado: direita se crescente, esquerda se minguante (hemisfério sul inverte: usamos a vista do Brasil).
  const sweepOuter = waxing ? 0 : 1; // lado iluminado visto do hemisfério sul: crescente = esquerda
  const rx = Math.abs(k) * r;
  const outer = `M ${c} ${c - r} A ${r} ${r} 0 0 ${sweepOuter} ${c} ${c + r}`;
  const inner = `A ${rx.toFixed(2)} ${r} 0 0 ${(k > 0) === waxing ? 1 : 0} ${c} ${c - r} Z`;
  return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${r}" fill="#1B3A63"/><path d="${outer} ${inner}" fill="#F2E9C9"/><circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#7FB7E6" stroke-opacity=".5"/></svg>`;
}
