// Cartão de captura para compartilhar: desenha uma imagem 1080x1350 num canvas, no aparelho.
// Por padrão não mostra o local (muita gente guarda o pesqueiro em segredo) e nunca mostra coordenadas.
const W = 1080, H = 1350;
const NAVY = '#0B2545', NAVY2 = '#071A33', SKY = '#7FB7E6', GOLD = '#F2C94C';

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function cover(ctx, bmp, x, y, w, h) {
  const s = Math.max(w / bmp.width, h / bmp.height), sw = w / s, sh = h / s;
  ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, x, y, w, h);
}
function fit(ctx, text, maxW, size, weight, family) {
  let s = size; ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 34) { s -= 2; ctx.font = `${weight} ${s}px ${family}`; }
  return s;
}
const fmtKg = (v) => (v == null ? '—' : `${String(Number(v)).replace('.', ',')} kg`);
const fmtCm = (v) => (v == null ? '—' : `${String(Number(v)).replace('.', ',')} cm`);
const fmtDate = (iso) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(iso));

/**
 * data: { species, weight_kg, length_cm, caught_at, username, place? }  (place só entra se showPlace)
 * assets: { photo: ImageBitmap|null, logo: ImageBitmap|null }
 */
export function drawCard(canvas, data, assets = {}, { showPlace = false } = {}) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const family = (typeof document !== 'undefined' && getComputedStyle(document.body).fontFamily) || 'system-ui, sans-serif';
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0F3260'); g.addColorStop(1, NAVY2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // foto
  const px = 60, py = 60, pw = W - 120, ph = 760;
  ctx.save(); rr(ctx, px, py, pw, ph, 40); ctx.clip();
  if (assets.photo) cover(ctx, assets.photo, px, py, pw, ph);
  else {
    const gg = ctx.createLinearGradient(px, py, px + pw, py + ph); gg.addColorStop(0, '#16365C'); gg.addColorStop(1, '#0B2545'); ctx.fillStyle = gg; ctx.fillRect(px, py, pw, ph);
    if (assets.logo) { const s = 420, lx = px + (pw - s) / 2, ly = py + (ph - s) / 2; ctx.save(); ctx.globalAlpha = 0.16; rr(ctx, lx, ly, s, s, 90); ctx.clip(); ctx.drawImage(assets.logo, lx, ly, s, s); ctx.restore(); }
  }
  const sh = ctx.createLinearGradient(0, py + ph - 260, 0, py + ph); sh.addColorStop(0, 'rgba(7,26,51,0)'); sh.addColorStop(1, 'rgba(7,26,51,.85)'); ctx.fillStyle = sh; ctx.fillRect(px, py + ph - 260, pw, 260);
  ctx.restore();
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(127,183,230,.55)'; rr(ctx, px, py, pw, ph, 40); ctx.stroke();
  // espécie
  ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
  const title = String(data.species || 'Captura');
  const ts = fit(ctx, title, W - 160, 96, 800, family); ctx.font = `800 ${ts}px ${family}`;
  ctx.fillText(title, 80, py + ph + 120);
  // linha de data / local
  ctx.fillStyle = SKY; ctx.font = `600 38px ${family}`;
  const sub = [data.caught_at ? fmtDate(data.caught_at) : null, showPlace && data.place ? String(data.place) : null].filter(Boolean).join('  ·  ');
  const subS = fit(ctx, sub, W - 160, 38, 600, family); ctx.font = `600 ${subS}px ${family}`; ctx.fillText(sub, 80, py + ph + 180);
  // números
  const bw = (W - 160 - 30) / 2, by = py + ph + 215, bh = 150;
  [['PESO', fmtKg(data.weight_kg)], ['COMPRIMENTO', fmtCm(data.length_cm)]].forEach(([lab, val], i) => {
    const bx = 80 + i * (bw + 30);
    ctx.fillStyle = 'rgba(255,255,255,.08)'; rr(ctx, bx, by, bw, bh, 28); ctx.fill();
    ctx.fillStyle = SKY; ctx.font = `700 28px ${family}`; ctx.fillText(lab, bx + 32, by + 52);
    ctx.fillStyle = '#fff'; const vs = fit(ctx, val, bw - 64, 64, 800, family); ctx.font = `800 ${vs}px ${family}`; ctx.fillText(val, bx + 32, by + 118);
  });
  // rodapé
  const fy = H - 52;
  if (assets.logo) { ctx.save(); rr(ctx, 80, fy - 62, 64, 64, 14); ctx.clip(); ctx.drawImage(assets.logo, 80, fy - 62, 64, 64); ctx.restore(); }
  ctx.fillStyle = '#fff'; ctx.font = `800 34px ${family}`; ctx.fillText('TRIBO', 160, fy - 22);
  ctx.fillStyle = SKY; ctx.font = `600 26px ${family}`; ctx.fillText('PESCA', 160, fy + 8);
  if (data.username) { ctx.fillStyle = GOLD; ctx.textAlign = 'right'; ctx.font = `700 34px ${family}`; ctx.fillText('@' + data.username, W - 80, fy); ctx.textAlign = 'left'; }
  return canvas;
}

export const cardBlob = (canvas) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Não foi possível gerar a imagem.'))), 'image/jpeg', 0.92));

/** Compartilha (folha do sistema) ou baixa. Devolve 'shared' | 'downloaded' | 'cancelled'. */
export async function shareCard(canvas, name, text) {
  const blob = await cardBlob(canvas);
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  return downloadCard(blob, name);
}
export function downloadCard(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}
