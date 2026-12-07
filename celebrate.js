// Animação de conquista desbloqueada (Tribo Pesca).
// Só CSS e JavaScript, sem bibliotecas. Respeita "reduzir movimento" do aparelho.
// Recebe conquistas já validadas pelo servidor; não concede nada sozinha.
import { esc } from './ui.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const queue = [];
let busy = false;

// Emblema lendário: coroa sobre louros
const LEGEND_SVG = `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <defs><linearGradient id="lgG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4C2"/><stop offset=".55" stop-color="#F2C94C"/><stop offset="1" stop-color="#B8860B"/></linearGradient></defs>
  <path d="M14 26 18 14l8 8 6-12 6 12 8-8 4 12z" fill="url(#lgG)" stroke="#7A5A00" stroke-width="1.6"/>
  <path d="M15 30h34" stroke="#7A5A00" stroke-width="2.4"/>
  <path d="M18 54c-7-5-10-13-8-22M46 54c7-5 10-13 8-22" stroke="url(#lgG)" stroke-width="2.6"/>
  <path d="M11 44l-4-2M10 38l-4-1M13 49l-3-3M53 44l4-2M54 38l4-1M51 49l3-3" stroke="url(#lgG)" stroke-width="2.4"/>
  <circle cx="32" cy="42" r="7" fill="url(#lgG)" stroke="#7A5A00" stroke-width="1.6"/>
  <path d="M32 38.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z" fill="#7A5A00"/>
</svg>`;

/** Mostra uma ou mais conquistas, uma de cada vez. A Lenda Imortal fica por último. */
export function celebrate(list) {
  for (const a of list) if (!queue.some((q) => q.id === a.id)) queue.push(a);
  queue.sort((x, y) => (x.id === 'immortal_legend') - (y.id === 'immortal_legend'));
  if (!busy) next();
}

function particles(legend) {
  if (reduced()) return '';
  const out = [];
  if (legend) {
    for (let i = 0; i < 34; i++) {
      const x = (Math.random() * 2 - 1) * 150, d = 2.6 + Math.random() * 2.4, del = 0.6 + Math.random() * 2.2, s = 3 + Math.random() * 5;
      out.push(`<i class="cel-ember" style="--x:${x.toFixed(0)}px;--d:${d.toFixed(2)}s;--del:${del.toFixed(2)}s;--s:${s.toFixed(1)}px"></i>`);
    }
  } else {
    const colors = ['#C9A227', '#7FB7E6', '#3D86C6', '#F6EFD8', '#FFFFFF'];
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2 + Math.random() * 0.4, dist = 90 + Math.random() * 70;
      const x = Math.cos(ang) * dist, y = Math.sin(ang) * dist, r = Math.random() * 540 - 270;
      out.push(`<i class="cel-conf" style="--x:${x.toFixed(0)}px;--y:${y.toFixed(0)}px;--r:${r.toFixed(0)}deg;--c:${colors[i % colors.length]};--del:${(0.15 + Math.random() * 0.15).toFixed(2)}s"></i>`);
    }
  }
  return out.join('');
}

function countUp(el, to, delay) {
  if (reduced()) { el.textContent = to; return; }
  el.textContent = '0';
  setTimeout(() => {
    const t0 = performance.now(), dur = to >= 100 ? 1400 : 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }, delay);
}

function next() {
  const a = queue.shift();
  if (!a) { busy = false; document.documentElement.classList.remove('cel-lock'); return; }
  busy = true;
  const legend = a.id === 'immortal_legend';
  const prevFocus = document.activeElement;
  const left = queue.length;
  const el = document.createElement('div');
  el.className = 'cel' + (legend ? ' cel-legend' : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'celT');
  el.innerHTML = `<div class="cel-bg"></div>
    <div class="cel-card">
      <div class="cel-stage" aria-hidden="true">
        ${legend ? '<div class="cel-rays"></div>' : ''}<div class="cel-glow"></div><div class="cel-ring"></div>
        <div class="cel-parts">${particles(legend)}</div>
        <div class="cel-badge t-${esc(a.tier)}">${legend ? LEGEND_SVG : `<svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${a.iconSvg || ''}</svg>`}</div>
      </div>
      <p class="cel-kicker">${legend ? 'Conquista lendária' : 'Conquista desbloqueada!'}</p>
      <h2 id="celT" class="cel-title">${esc(a.title)}</h2>
      <p class="cel-desc">${legend ? 'Você se tornou uma Lenda Imortal da Tribo!' : esc(a.description)}</p>
      <p class="cel-pts">+<b>${a.points}</b> pontos</p>
      <button class="btn cel-btn" type="button">${left ? `Próxima conquista (${left})` : 'Continuar'}</button>
    </div>`;
  document.documentElement.classList.add('cel-lock');
  document.body.appendChild(el);
  countUp(el.querySelector('.cel-pts b'), a.points, legend ? 2300 : 650);
  if (!reduced() && navigator.vibrate) { try { navigator.vibrate(legend ? [40, 60, 40, 60, 120] : [25, 40, 25]); } catch { /* sem vibração */ } }
  const btn = el.querySelector('.cel-btn');
  setTimeout(() => btn.focus({ preventScroll: true }), legend && !reduced() ? 3000 : 50);
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey);
    el.classList.add('cel-out');
    setTimeout(() => { el.remove(); if (!queue.length && prevFocus?.focus) prevFocus.focus({ preventScroll: true }); next(); }, reduced() ? 0 : 220);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'Tab') { e.preventDefault(); btn.focus(); } };
  btn.addEventListener('click', close);
  if (!legend) el.querySelector('.cel-bg').addEventListener('click', close); // a lendária não fecha por toque acidental no fundo
  document.addEventListener('keydown', onKey);
}
