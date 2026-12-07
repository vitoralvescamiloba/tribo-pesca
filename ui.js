// Utilitários de interface da Tribo Pesca
import { urls } from './api.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const num = (v, d = 1) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d });
export const kg = (v) => (v == null ? '—' : `${num(v, 3)} kg`);
export const cm = (v) => (v == null ? '—' : `${num(v, 1)} cm`);
export const fdate = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
export const fdt = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const ago = (iso) => { const s = (Date.now() - new Date(iso)) / 1000; return s < 60 ? 'agora' : s < 3600 ? `há ${Math.floor(s / 60)} min` : s < 86400 ? `há ${Math.floor(s / 3600)} h` : s < 604800 ? `há ${Math.floor(s / 86400)} d` : fdate(iso); };
const pad = (n) => String(n).padStart(2, '0');
export const localInput = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseNum = (t) => { const v = String(t || '').trim().replace(',', '.'); if (!v) return null; return /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN; };
export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
export const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
export const USERNAME_RE = /^[a-z0-9_.]{3,24}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MAP = [
  [/Invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/Email not confirmed/i, 'Confirme seu e-mail pelo link que enviamos antes de entrar.'],
  [/User already registered/i, 'Já existe uma conta com este e-mail.'],
  [/Password should be at least/i, 'A senha precisa ter pelo menos 8 caracteres.'],
  [/rate limit|too many/i, 'Muitas tentativas. Aguarde alguns minutos.'],
  [/row-level security|permission denied/i, 'Você não tem permissão para esta ação.'],
  [/profiles_username_key|duplicate key.*username/i, 'Este nome de usuário já está em uso.'],
  [/Failed to fetch|NetworkError|Load failed|network/i, 'Sem conexão com a internet.'],
  [/JWT expired/i, 'Sua sessão expirou. Entre novamente.'],
];
export function friendly(e) {
  const m = String(e?.message ?? e ?? '');
  if (e?.user) return m; // mensagens de validação do próprio app
  for (const [re, t] of MAP) if (re.test(m)) return t;
  if (/[áàâãéêíóôõúç]/i.test(m) && m.length < 220) return m;
  return 'Algo deu errado. Tente novamente.';
}

export function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 3000); }

let sheetClose = null;
export function sheet(html, onClose) {
  $('#sheet').innerHTML = html; $('#veil').hidden = false; $('#sheet').scrollTop = 0; sheetClose = onClose || null;
  hydrate($('#sheet'));
  return $('#sheet');
}
export function closeSheet() { $('#veil').hidden = true; $('#sheet').innerHTML = ''; const f = sheetClose; sheetClose = null; f?.(); }
export function confirmBox(title, msg, ok, fn) {
  const el = sheet(`<h2>${esc(title)}</h2>${msg ? `<p class="muted">${esc(msg)}</p>` : ''}<div class="row" style="margin-top:16px"><button class="btn sec" type="button" data-close>Cancelar</button><button class="btn danger-solid" type="button" id="cOk">${esc(ok)}</button></div>`);
  $('#cOk', el).onclick = async () => { $('#cOk').disabled = true; try { await fn(); closeSheet(); } catch (e) { toast(friendly(e)); $('#cOk').disabled = false; } };
}

/** Carrega imagens do Storage: <img data-b="bucket" data-p="caminho">. */
export async function hydrate(root = document) {
  const imgs = $$('img[data-p]', root).filter((i) => !i.src || i.dataset.done !== '1');
  const by = {};
  for (const i of imgs) (by[i.dataset.b] ??= new Set()).add(i.dataset.p);
  for (const [b, set] of Object.entries(by)) {
    try {
      const u = await urls(b, [...set]);
      for (const i of imgs) if (i.dataset.b === b && u[i.dataset.p]) { i.src = u[i.dataset.p]; i.dataset.done = '1'; }
    } catch { /* sem conexão: fica o fundo neutro */ }
  }
}
export const img = (bucket, path, cls = '', alt = '') => `<img class="${cls}" data-b="${esc(bucket)}" data-p="${esc(path)}" alt="${esc(alt)}" loading="lazy">`;

/** Botões Câmera / Galeria que entregam arquivos escolhidos. */
export function photoInputs(id, multiple = true) {
  return `<span class="row" style="gap:8px"><label class="btn sec sm">Câmera<input type="file" accept="image/*" capture="environment" data-ph="${id}" hidden></label><label class="btn sec sm">Galeria<input type="file" accept="image/*" ${multiple ? 'multiple' : ''} data-ph="${id}" hidden></label></span>`;
}
export function bindPhotos(root, id, files, max, onChange) {
  const draw = () => {
    const box = $(`#${id}`, root); if (!box) return;
    box.innerHTML = files.map((f, i) => `<span><img alt="" data-i="${i}"><button type="button" data-rm="${i}" aria-label="Remover foto">×</button></span>`).join('');
    $$('img', box).forEach((im) => (im.src = URL.createObjectURL(files[+im.dataset.i])));
    $$('[data-rm]', box).forEach((b) => (b.onclick = () => { files.splice(+b.dataset.rm, 1); draw(); onChange?.(); }));
  };
  $$(`[data-ph="${id}"]`, root).forEach((inp) => (inp.onchange = () => { files.push(...inp.files); files.splice(max); inp.value = ''; draw(); onChange?.(); }));
  draw();
}

export const fish = (s = 30) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12c3-5 9-6 13-3l5-3v12l-5-3c-4 3-10 2-13-3z"/><circle cx="8" cy="11" r="1"/></svg>`;
export const empty = (t, m, action) => `<div class="empty"><span class="eic">${fish()}</span><b>${esc(t)}</b>${m ? `<p class="muted">${esc(m)}</p>` : ''}${action || ''}</div>`;
export const loading = (t = 'Carregando…') => `<div class="empty"><span class="spin" aria-hidden="true"></span><p class="muted">${esc(t)}</p></div>`;
export const errBox = (m) => `<div class="errbox">${esc(m)}</div>`;

/** Coordenadas coladas: "-15.79, -47.88", "-15,79 -47,88" ou link do Google Maps. */
export function parseCoords(t) {
  const s = String(t || '');
  const m = s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/(-?\d{1,2}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)/);
  if (!m) return null;
  const lat = Number(m[1].replace(',', '.')), lng = Number(m[2].replace(',', '.'));
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
export function myPosition() {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}
const DIRS = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'];
export const windDir = (d) => DIRS[Math.round((d % 360) / 45) % 8];
export function wmo(code, precip) {
  // precip = chuva medida pelo modelo na última hora (mm). Se o código diz chuva mas não há chuva agora, não afirmamos que está chovendo.
  const dry = typeof precip === 'number' && precip < 0.1; // abaixo de 0,1 mm/h é traço: ninguém sente
  if (code === 0) return 'Céu limpo';
  if (code <= 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Neblina';
  if (code >= 51 && code <= 57) return dry ? 'Nublado, garoa possível' : 'Garoa';
  if (code >= 61 && code <= 67) return dry ? 'Nublado, chuva possível' : 'Chuva';
  if (code >= 80 && code <= 82) return dry ? 'Nublado, pancadas possíveis' : 'Pancadas de chuva';
  if (code >= 95) return 'Tempestade';
  return '—';
}
