// Tribo Pesca — aplicativo web (rotas, telas e formulários)
import * as api from './api.js';
import * as Q from './offline.js';
import { celebrate } from './celebrate.js';
import { moonPhase, phaseName, solunar, moonSvg } from './astro.js';
import { analyze, speciesOptions, leader } from './stats.js';
import { catchesCsv, buildBackup, buildGroupBackup, groupCatchesCsv, saveFile, stamp } from './export.js';
import { drawCard, shareCard, downloadCard, cardBlob } from './card.js';
import { $, $$, esc, kg, cm, fdate, fdt, ago, localInput, localDate, parseNum, norm, greeting, USERNAME_RE, EMAIL_RE, friendly, toast, sheet, closeSheet, confirmBox, hydrate, img, photoInputs, bindPhotos, fish, empty, loading, errBox, parseCoords, myPosition, windDir, wmo } from './ui.js';

const userErr = (m) => Object.assign(new Error(m), { user: true });
const MODES = ['Pesque e solte', 'Embarcada', 'Barranco', 'Arremesso', 'Fly', 'Corrico', 'Vertical', 'Pesqueiro', 'Outra'];
const GEAR = { vara: 'Vara', carretilha: 'Carretilha', molinete: 'Molinete', linha: 'Linha', anzol: 'Anzol', isca_artificial: 'Isca artificial', isca_natural: 'Isca natural', acessorio: 'Acessório' };
const METRIC = { biggest_weight: 'Maior peso', biggest_length: 'Maior comprimento', most_catches: 'Mais capturas', species_count: 'Mais espécies' };
const ROLE = { owner: 'Dono', admin: 'Admin', member: 'Integrante' };
const fmtMetric = (m, v) => (m === 'biggest_weight' ? kg(v) : m === 'biggest_length' ? cm(v) : m === 'most_catches' ? `${v} ${v == 1 ? 'captura' : 'capturas'}` : `${v} ${v == 1 ? 'espécie' : 'espécies'}`);

const S = { session: null, uid: null, profile: null, groups: [], recovery: false, pending: [] };
const main = $('#main');
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const activeGroups = () => S.groups.filter((g) => g.my_status === 'active');
const currentGroup = () => activeGroups().find((g) => g.id === store.get('tp.group')) || activeGroups()[0] || null;
const isAdmin = (g) => g && g.my_status === 'active' && (g.my_role === 'owner' || g.my_role === 'admin');
const avatar = (p, size = 36) => (p?.avatar_path ? `<img class="av" style="width:${size}px;height:${size}px" src="${esc(api.publicUrl('avatars', p.avatar_path))}" alt="">` : `<span class="av ini" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${esc((p?.full_name || p?.username || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase())}</span>`);
const pname = (p) => p?.full_name || p?.username || 'Pescador';
const spName = (c) => c.species?.common_name || c.species_custom || 'Espécie não informada';
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };

// ---------- Inicialização ----------
async function boot() {
  if (!api.configured) {
    main.innerHTML = `<div class="wrap" style="padding-top:40px"><div class="card pad"><h2>Falta configurar o Supabase</h2><p>Edite o arquivo <b>config.js</b> no GitHub e cole a <b>Project URL</b> e a <b>anon public key</b> do seu projeto Supabase. Depois recarregue esta página.</p><p class="muted">O passo a passo está no LEIA-ME.</p></div></div>`;
    return;
  }
  // IMPORTANTE: dentro deste callback o supabase-js mantém um bloqueio interno. Chamar o Supabase
  // aqui (loadMe) e esperar a resposta trava o app para sempre. Por isso o trabalho é adiado.
  api.onAuth((ev, s) => {
    if (ev === 'INITIAL_SESSION') return; // a sessão inicial é lida logo abaixo
    if (ev === 'PASSWORD_RECOVERY') S.recovery = true;
    const changed = (s?.user.id || null) !== S.uid;
    S.session = s; S.uid = s?.user.id || null;
    if (changed || ev === 'PASSWORD_RECOVERY') setTimeout(async () => { await loadMe(); route(); }, 0);
  });
  // Rede de segurança: se algo travar, mostra uma saída em vez de ficar na tela de abertura.
  setTimeout(() => {
    if (!main.querySelector('.splash')) return;
    main.innerHTML = `<div class="wrap" style="padding-top:40px"><div class="card pad"><h2>Não foi possível abrir</h2><p class="muted">Confira a internet e tente de novo.</p><button class="btn full" type="button" id="rl2">Recarregar</button></div></div>`;
    $('#rl2').addEventListener('click', () => location.reload());
  }, 12000);
  S.session = await api.getSession().catch(() => null);
  S.uid = S.session?.user.id || null;
  await loadMe();
  window.addEventListener('hashchange', route);
  window.addEventListener('online', () => syncQueue(true));
  route();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
}
async function loadMe() {
  if (!S.uid) { S.profile = null; S.groups = []; return; }
  try { [S.profile, S.groups] = await Promise.all([api.getProfile(S.uid), api.myGroups(S.uid)]); } catch { /* offline */ }
  await refreshQueue();
  syncQueue(false);
  checkAchievements();
}
// Mostra a animação das conquistas novas. Quem concede é o servidor; aqui só lemos as
// que ainda não foram vistas, marcamos como vistas (no banco e no aparelho) e animamos.
let achChecking = null;
function checkAchievements() {
  if (!S.uid || !navigator.onLine) return Promise.resolve();
  return (achChecking ??= (async () => {
    const uid = S.uid, key = 'tp.cel.' + uid;
    try {
      let prev = []; try { prev = JSON.parse(store.get(key) || '[]'); } catch { /* ignora */ }
      const seen = new Set(prev);
      const fresh = (await api.pendingAchievements(uid)).filter((a) => !seen.has(a.id));
      if (!fresh.length || uid !== S.uid) return;
      fresh.forEach((a) => seen.add(a.id)); store.set(key, JSON.stringify([...seen]));
      api.markNotified(fresh.map((a) => a.id)).catch(() => {});
      celebrate(fresh.map((a) => ({ ...a, iconSvg: ICONS[a.icon] || ICONS.star })));
    } catch { /* sem conexão: tenta na próxima vez */ } finally { achChecking = null; }
  })());
}
async function refreshQueue() { S.pending = S.uid ? await Q.list(S.uid).catch(() => []) : []; const b = $('#navBadge'); if (b) { b.hidden = !S.pending.length; b.textContent = S.pending.length; } }
async function syncQueue(notify) {
  if (!S.uid) return;
  if (!navigator.onLine) { await refreshQueue(); return; }
  const sent = await Q.sync(S.uid, friendly).catch(() => 0);
  await refreshQueue();
  if (sent && notify) toast(`${sent} ${sent === 1 ? 'captura enviada' : 'capturas enviadas'}.`);
  if (sent) checkAchievements();
  if (sent && ['', 'capturas', 'inicio'].includes(parts()[0] || '')) route();
}

// ---------- Rotas ----------
const parts = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/').filter(Boolean).map(decodeURIComponent);
const NAV = { '': 'inicio', inicio: 'inicio', grupos: 'grupos', grupo: 'grupos', entrar: 'grupos', mapa: 'mapa', ponto: 'mapa', capturas: 'capturas', captura: 'capturas', perfil: 'perfil', especies: 'perfil', especie: 'perfil', clima: 'inicio', equipamentos: 'perfil', conquistas: 'perfil', padroes: 'perfil', post: 'grupos', desafio: 'grupos' };
async function route() {
  closeSheet();
  const [p, a, b] = parts();
  if (p === 'entrar' && a && !S.uid) { sessionStorage.setItem('tp.join', a); }
  const nav = $('#nav');
  if (S.recovery) { nav.hidden = true; return viewReset(); }
  if (!S.uid) { nav.hidden = true; return p === 'cadastro' ? viewRegister() : p === 'esqueci' ? viewForgot() : viewLogin(); }
  const join = sessionStorage.getItem('tp.join');
  if (join) { sessionStorage.removeItem('tp.join'); return go(`#/entrar/${join}`); }
  nav.hidden = false;
  $$('#nav [data-nav]').forEach((x) => x.toggleAttribute('aria-current', x.dataset.nav === (NAV[p || ''] || 'inicio')));
  window.scrollTo(0, 0);
  const views = { '': viewHome, inicio: viewHome, grupos: viewGroups, grupo: () => (a === 'novo' ? viewNewGroup() : b === 'integrantes' ? viewMembers(a) : b === 'config' ? viewGroupSettings(a) : viewGroup(a, b || 'mural')), entrar: () => viewJoin(a),
    mapa: viewMap, ponto: () => viewSpot(a), capturas: viewCatches, captura: () => (a === 'nova' ? catchForm() : viewCatch(a)), perfil: () => (a ? viewUser(a) : viewProfile()),
    especies: viewSpecies, especie: () => viewSpeciesOne(a), equipamentos: viewEquipment, conquistas: viewAchievements, padroes: viewPatterns, clima: viewWeather, post: () => viewPost(a), desafio: () => viewCompetition(a) };
  try { await (views[p] || viewHome)(); } catch (e) { main.innerHTML = `<div class="wrap pt">${errBox(friendly(e))}<button class="btn sec" type="button" id="rl">Recarregar</button></div>`; $('#rl')?.addEventListener('click', () => location.reload()); }
  hydrate(main);
}
const page = (title, body, { back } = {}) => `<div class="bar"><div class="wrap row">${back ? `<a class="back" href="${esc(back)}" aria-label="Voltar">‹</a>` : ''}<h1>${esc(title)}</h1></div></div><div class="wrap pt">${body}</div>`;

// ---------- Acesso ----------
const authShell = (title, sub, body) => `<div class="auth"><div class="authtop">${LOGO_WHITE}<div class="wm"><b>TRIBO</b><small>PESCA</small></div></div><div class="authcard"><h2>${esc(title)}</h2><p class="muted">${esc(sub)}</p>${body}</div></div>`;
const LOGO_WHITE = `<svg width="64" height="64" viewBox="0 0 1024 1024" aria-hidden="true"><circle cx="402" cy="250" r="30" fill="#7FB7E6"/><circle cx="512" cy="214" r="34" fill="#C9A227"/><circle cx="622" cy="250" r="30" fill="#7FB7E6"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"><circle cx="590" cy="372" r="34" stroke-width="40"/><path d="M590 406 L590 676 A110 110 0 0 1 370 676 L370 628" stroke-width="48"/><path d="M370 640 L370 556 L420 612" stroke-width="40"/></g><path d="M330 836 q45 -30 90 0 t90 0 t90 0 t90 0" stroke="#7FB7E6" stroke-width="22" fill="none" stroke-linecap="round"/></svg>`;
function formHandler(id, fn) {
  const f = $(id); const btn = $('button[type=submit],button:not([type])', f); const err = $('.err', f);
  f.onsubmit = async (e) => { e.preventDefault(); err.textContent = ''; btn.disabled = true; try { await fn(new FormData(f), err); } catch (x) { err.textContent = friendly(x); } finally { btn.disabled = false; } };
}
function viewLogin() {
  main.innerHTML = authShell('Bem-vindo de volta', 'Entre para ver as capturas da sua tribo.', `<form id="f" novalidate>
    <label class="f"><span>E-mail</span><input name="email" type="email" autocomplete="email" required></label>
    <label class="f"><span>Senha</span><input name="pw" type="password" autocomplete="current-password" required></label>
    <div class="err"></div><button class="btn full">Entrar</button></form>
    <p class="center"><a href="#/esqueci">Esqueci minha senha</a></p><p class="center muted">Ainda não tem conta? <a href="#/cadastro"><b>Criar conta</b></a></p>`);
  formHandler('#f', async (d) => { if (!d.get('email') || !d.get('pw')) throw userErr('Preencha e-mail e senha.'); await api.signIn(d.get('email'), d.get('pw')); });
}
function viewRegister() {
  main.innerHTML = authShell('Criar conta', 'Monte sua tribo e registre cada captura.', `<form id="f" novalidate>
    <label class="f"><span>Nome</span><input name="name" autocomplete="name" maxlength="80"></label>
    <label class="f"><span>Nome de usuário</span><input name="user" autocapitalize="none" maxlength="24" placeholder="ex.: joao.pesca"><small>3 a 24 caracteres: letras minúsculas, números, ponto ou _</small></label>
    <label class="f"><span>E-mail</span><input name="email" type="email" autocomplete="email"></label>
    <label class="f"><span>Senha</span><input name="pw" type="password" autocomplete="new-password"><small>Mínimo de 8 caracteres</small></label>
    <label class="f"><span>Confirmar senha</span><input name="pw2" type="password" autocomplete="new-password"></label>
    <div class="err"></div><button class="btn full">Criar conta</button></form><p class="center muted">Já tem conta? <a href="#/login"><b>Entrar</b></a></p>`);
  formHandler('#f', async (d, err) => {
    const user = String(d.get('user')).trim().toLowerCase(), email = String(d.get('email')).trim(), pw = String(d.get('pw'));
    if (!String(d.get('name')).trim()) throw userErr('Informe seu nome.');
    if (!USERNAME_RE.test(user)) throw userErr('Nome de usuário inválido: use 3 a 24 letras minúsculas, números, ponto ou _.');
    if (!EMAIL_RE.test(email)) throw userErr('Informe um e-mail válido.');
    if (pw.length < 8) throw userErr('A senha precisa ter pelo menos 8 caracteres.');
    if (pw !== d.get('pw2')) throw userErr('As senhas não conferem.');
    const r = await api.signUp({ email, password: pw, username: user, fullName: String(d.get('name')).trim() });
    if (r.needsConfirmation) { main.innerHTML = authShell('Confirme seu e-mail', 'Enviamos um link de confirmação.', '<p>Abra o e-mail, toque no link e depois entre com sua senha.</p><a class="btn full" href="#/login">Ir para o login</a>'); }
  });
}
function viewForgot() {
  main.innerHTML = authShell('Recuperar senha', 'Enviaremos um link para você criar uma nova senha.', `<form id="f" novalidate><label class="f"><span>E-mail</span><input name="email" type="email"></label><div class="err"></div><button class="btn full">Enviar link</button></form><p class="center"><a href="#/login">Voltar para o login</a></p>`);
  formHandler('#f', async (d) => {
    if (!EMAIL_RE.test(String(d.get('email')).trim())) throw userErr('Informe um e-mail válido.');
    await api.resetPassword(d.get('email'));
    main.innerHTML = authShell('Verifique seu e-mail', 'Se houver uma conta com este e-mail, o link chega em instantes.', '<p>Abra o link <b>neste mesmo navegador</b> para criar a nova senha.</p><a class="btn sec full" href="#/login">Voltar</a>');
  });
}
function viewReset() {
  main.innerHTML = authShell('Nova senha', 'Escolha uma senha com pelo menos 8 caracteres.', `<form id="f" novalidate><label class="f"><span>Nova senha</span><input name="pw" type="password" autocomplete="new-password"></label><label class="f"><span>Confirmar</span><input name="pw2" type="password"></label><div class="err"></div><button class="btn full">Salvar nova senha</button></form>`);
  formHandler('#f', async (d) => {
    if (String(d.get('pw')).length < 8) throw userErr('A senha precisa ter pelo menos 8 caracteres.');
    if (d.get('pw') !== d.get('pw2')) throw userErr('As senhas não conferem.');
    await api.updatePassword(d.get('pw')); S.recovery = false; toast('Senha alterada.'); go('#/');
  });
}

// ---------- Componentes ----------
function catchCard(c, { owner } = {}) {
  const p = [...(c.photos || [])].sort((a, b) => a.position - b.position)[0];
  return `<a class="ccard" href="#/captura/${esc(c.id)}">${p ? img('catch-photos', p.storage_path, 'ph') : `<span class="ph">${fish()}</span>`}
    <span class="bd"><b class="t">${esc(spName(c))}</b><span class="meta">${esc(kg(c.weight_kg))} · ${esc(cm(c.length_cm))}</span><span class="meta">${esc(fdt(c.caught_at))}${c.location_name ? ' · ' + esc(c.location_name) : ''}</span>
    <span class="tags">${owner && c.owner ? `<span class="tag sky">@${esc(c.owner.username)}</span>` : ''}<span class="tag ${c.visibility === 'group' ? 'sky' : ''}">${c.visibility === 'group' ? 'Grupo' : 'Privada'}</span>${c.disqualified ? '<span class="tag red">Fora do ranking</span>' : ''}</span></span></a>`;
}
const hm = (ms) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
function tileCard(c) {
  const p = [...(c.photos || [])].sort((a, b) => a.position - b.position)[0];
  const sz = c.weight_kg ? kg(c.weight_kg) : c.length_cm ? cm(c.length_cm) : '';
  return `<a class="tile" href="#/captura/${esc(c.id)}">${p ? img('catch-photos', p.storage_path, 'ph') : `<span class="ph">${fish()}</span>`}<span class="sp">${esc(spName(c))}</span>${sz ? `<span class="sz">${esc(sz)}</span>` : ''}<span class="lc">${esc(c.location_name || '')}${c.location_name ? ' · ' : ''}${esc(fdt(c.caught_at))}</span></a>`;
}
const RC = 2 * Math.PI * 1;
function ringSvg(now, so, sunrise, sunset) {
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const frac = (ms) => (((ms - dayStart.getTime()) / 864e5) % 1 + 1) % 1;
  const pt = (f, r) => { const a = f * 2 * Math.PI - Math.PI / 2; return [60 + r * Math.cos(a), 60 + r * Math.sin(a)]; };
  const arc = (f0, f1, r, col, w, op = 1) => {
    let d = (f1 - f0 + 1) % 1; if (d < 0.002) d = 0.002;
    const [x0, y0] = pt(f0, r), [x1, y1] = pt(f0 + d, r);
    return `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${d > 0.5 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-opacity="${op}"/>`;
  };
  const tms = (iso) => { if (!iso) return null; const m = /T(\d\d):(\d\d)/.exec(iso); return m ? (+m[1] * 60 + +m[2]) / 1440 : null; };
  const sr = tms(sunrise), ss = tms(sunset);
  const [nx, ny] = pt(frac(now), 52);
  const hh = new Date(now);
  return `<svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label="Anel de 24 horas com as janelas da lua e a hora atual"><circle cx="60" cy="60" r="52" fill="none" stroke="#16365C" stroke-width="9"/>
    ${sr != null && ss != null ? arc(sr, ss, 41, '#F2C94C', 3, 0.35) : ''}
    ${so.windows.map((x) => arc(frac(x.from), frac(x.to), 52, x.kind === 'major' ? '#F2C94C' : '#7FB7E6', 9)).join('')}
    <circle cx="${nx.toFixed(2)}" cy="${ny.toFixed(2)}" r="5.5" fill="#fff" stroke="#071A33" stroke-width="2"/>
    <text class="rt" x="60" y="66" text-anchor="middle" font-size="26">${String(hh.getHours()).padStart(2, '0')}:${String(hh.getMinutes()).padStart(2, '0')}</text><text class="rs" x="60" y="80" text-anchor="middle" font-size="9">agora</text></svg>`;
}
function astroCard(w, p) {
  const now = Date.now(), mp = moonPhase(now), so = solunar(now, p.lat, p.lng);
  const win = (x) => { const live = now >= x.from && now <= x.to, past = now > x.to; return `<span class="sw ${x.kind}${live ? ' live' : ''}${past ? ' past' : ''}">${hm(x.from)}–${hm(x.to)}</span>`; };
  const maj = so.windows.filter((x) => x.kind === 'major'), min = so.windows.filter((x) => x.kind === 'minor');
  const live = so.windows.find((x) => now >= x.from && now <= x.to);
  const tr = w.press, arrow = tr ? (tr.dir === 'up' ? '↗' : tr.dir === 'down' ? '↘' : '→') : '';
  const sun = (iso) => (iso ? String(iso).slice(11, 16) : null);
  const rg = (a) => (a.length ? a.map((x) => hm(x.from)).join(' · ') : '—');
  return `<div class="wx astro"><p class="lb up">Pesca hoje</p>
    <div class="ring">${ringSvg(now, so, w.sunrise, w.sunset)}<dl>
      <div><dt><i style="background:#F2C94C"></i>Principais</dt><dd>${rg(maj)}</dd></div>
      <div><dt><i style="background:#7FB7E6"></i>Menores</dt><dd>${rg(min)}</dd></div>
      <div class="sep"><dt>Pressão</dt><dd>${tr ? Math.round(tr.now) + ' hPa ' + arrow : '—'}</dd></div>
      <div><dt>Sol</dt><dd>${esc(sun(w.sunrise) || '—')} – ${esc(sun(w.sunset) || '—')}</dd></div></dl></div>
    <div class="row" style="gap:12px;margin-top:10px">${moonSvg(mp.phase, 36)}<span><b>${esc(phaseName(mp.phase))}</b><br><span class="lb">${Math.round(mp.fraction * 100)}% iluminada${so.rise ? ' · nasce ' + hm(so.rise) : ''}${so.set ? ' · põe ' + hm(so.set) : ''}</span></span></div>
    <p class="lb" style="margin-top:6px">${tr ? esc(tr.label) + ' (' + (tr.delta > 0 ? '+' : '') + tr.delta.toFixed(1).replace('.', ',') + ' hPa em 3 h)' : ''}</p>
    <div class="sol"><p class="lb">${live ? (live.kind === 'major' ? 'Agora: janela principal da lua' : 'Agora: janela menor da lua') : 'Janelas da lua hoje'}</p>
      <div class="swl"><span class="lb">Principais</span>${maj.length ? maj.map(win).join('') : '<span class="lb">—</span>'}</div>
      <div class="swl"><span class="lb">Menores</span>${min.length ? min.map(win).join('') : '<span class="lb">—</span>'}</div></div>
    <p class="lb sm">Lua e janelas calculadas no aparelho. As janelas são uma tradição de pescadores, sem comprovação científica forte; use como referência, não como garantia.</p></div>`;
}
async function weatherCard(el, pos, title) {
  el.innerHTML = '<div class="wx"><p class="lb">Consultando o clima…</p></div>';
  try {
    const p = pos || (await myPosition());
    if (!p) { el.innerHTML = '<div class="wx"><b>Ative a localização para ver o clima</b><p class="lb">Ou abra um ponto de pesca para ver o clima do local.</p></div>'; return; }
    const w = await api.weather(p.lat, p.lng);
    const wd = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
    el.innerHTML = `<div class="wx">${title ? `<p class="lb up">${esc(title)}</p>` : ''}<div class="row" style="gap:14px"><span class="big">${Math.round(w.temp)}°</span><span><b>${esc(wmo(w.code, w.precip))}</b><br><span class="lb">Sensação ${Math.round(w.feels)}°</span></span></div>
      <div class="row wxm"><span>Vento <b>${Math.round(w.wind)} km/h ${windDir(w.windDir)}</b></span><span>Chuva <b>${w.rain ?? '—'}%</b></span></div>
      <div class="days">${w.days.map((d) => `<span><span class="lb">${esc(wd.format(new Date(d.date + 'T12:00:00')).replace('.', ''))}</span><b>${Math.round(d.max)}°/${Math.round(d.min)}°</b><span class="lb">${d.rain ?? '—'}%</span></span>`).join('')}</div>
      <p class="lb sm">Agora: ${w.precip != null ? String(w.precip).replace('.', ',') + ' mm' : '—'}${w.hum != null ? ' · umidade ' + Math.round(w.hum) + '%' : ''}${w.cloud != null ? ' · nuvens ' + Math.round(w.cloud) + '%' : ''}</p>
      <p class="lb sm">Previsão por modelo (Open-Meteo), não é medição local · das ${esc(String(w.time).slice(11, 16))}</p></div>` + astroCard(w, p);
  } catch (e) { el.innerHTML = `<button class="wx" type="button" style="width:100%;text-align:left">${esc(friendly(e) === 'Algo deu errado. Tente novamente.' ? 'Previsão indisponível agora.' : friendly(e))}<br><span class="lb">Toque para tentar de novo</span></button>`; el.firstChild.onclick = () => weatherCard(el, pos, title); }
}
function rankList(rows, metric) {
  return rows.length ? `<div class="list">${rows.map((r) => `<a class="li" href="${r.catch_id ? `#/captura/${esc(r.catch_id)}` : `#/perfil/${esc(r.user_id)}`}"><span class="rk ${r.rank == 1 ? 'gold' : ''}">${r.rank}º</span>${avatar({ avatar_path: r.avatar_path, username: r.username }, 32)}<span class="grow">@${esc(r.username)}</span><b class="nw">${esc(fmtMetric(metric, Number(r.value)))}</b></a>`).join('')}</div>`
    : empty('Sem capturas válidas no período', 'Capturas compartilhadas com o grupo entram aqui.');
}

// ---------- Início ----------
async function viewHome() {
  const g = currentGroup();
  main.innerHTML = `<header class="hero"><div class="wrap"><div class="row"><span class="brand">${LOGO_WHITE.replace('width="64" height="64"', 'width="30" height="30"')}<b>TRIBO</b> <small>PESCA</small></span><a href="#/perfil" class="ml" aria-label="Meu perfil">${avatar(S.profile, 42)}</a></div>
    <span class="dt">${esc(new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()))}</span><h1>${esc(greeting())}, ${esc(pname(S.profile).split(' ')[0])}</h1>
    ${activeGroups().length ? `<label class="gsel"><span class="sr">Grupo selecionado</span><select id="gsel">${activeGroups().map((x) => `<option value="${esc(x.id)}" ${x.id === g?.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : '<a class="gsel" href="#/grupos">Crie ou entre em um grupo ›</a>'}
    </div><svg class="water" viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14 q25 -12 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" fill="none" stroke="#7FB7E6" stroke-width="2"/><path d="M0 30 q25 -10 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" fill="none" stroke="#3D86C6" stroke-width="2"/></svg></header>
    <div class="wrap pt">
      ${!navigator.onLine ? '<p class="note">Sem conexão: você pode registrar capturas normalmente, elas serão enviadas depois.</p>' : ''}
      <div id="wx"></div><p class="right sm" style="margin:6px 2px 0"><a href="#/clima">Clima nos seus pontos ›</a></p>
      <div class="row" style="margin-top:14px"><a class="btn sec grow" href="#/mapa">Mapa dos pontos</a></div>
      ${g ? `<a class="card li" style="margin-top:12px" href="#/grupo/${esc(g.id)}"><span class="grow"><b>${esc(g.name)}</b><span class="muted db">Mural, ranking e desafios do grupo</span></span>›</a>` : ''}
      <div class="h2"><h2>Capturas recentes</h2><a href="#/capturas">Ver todas</a></div>
      ${S.pending.length ? `<p class="note">${S.pending.length} ${S.pending.length === 1 ? 'captura aguardando' : 'capturas aguardando'} envio.</p>` : ''}
      <div id="recent">${loading()}</div>
      <div class="h2"><h2>Sua semana</h2></div><div class="stats" id="week">${loading('')}</div>
    </div>`;
  $('#gsel')?.addEventListener('change', (e) => { store.set('tp.group', e.target.value); viewHome().then(() => hydrate(main)); });
  weatherCard($('#wx'));
  try {
    const [list, w] = await Promise.all([api.myCatches(S.uid, 4), api.weekly()]);
    $('#recent').innerHTML = list.length ? `<div class="tiles">${list.map(tileCard).join('')}</div>` : empty('Nenhuma captura ainda', 'Registre o primeiro peixe e comece seu histórico.');
    $('#week').innerHTML = [[w.catches ?? 0, 'Capturas'], [w.species ?? 0, 'Espécies'], [w.heaviest_kg ? kg(w.heaviest_kg) : '—', 'Mais pesado'], [w.longest_cm ? cm(w.longest_cm) : '—', 'Maior']].map(([v, l]) => `<span><b>${esc(v)}</b><small>${l}</small></span>`).join('');
    hydrate(main);
  } catch (e) { $('#recent').innerHTML = errBox(friendly(e)); $('#week').innerHTML = ''; }
}

// ---------- Grupos ----------
async function viewGroups() {
  S.groups = await api.myGroups(S.uid).catch(() => S.groups);
  main.innerHTML = page('Grupos', `<p class="muted">Suas tribos de pesca, cada uma com mural, ranking e pontos próprios.</p>
    <div class="row" style="margin:14px 0"><a class="btn grow" href="#/grupo/novo">+ Criar grupo</a><button class="btn sec grow" type="button" id="joinBtn">Entrar com código</button></div>
    ${S.groups.length ? S.groups.map((g) => `<a class="gcard" href="${g.my_status === 'active' ? `#/grupo/${esc(g.id)}` : '#/grupos'}">${g.cover_path ? `<img src="${esc(api.publicUrl('group-covers', g.cover_path))}" alt="">` : '<span class="gcov"></span>'}<span class="bd"><b>${esc(g.name)}</b>${g.description ? `<span class="muted db clamp">${esc(g.description)}</span>` : ''}<span class="tags">${g.my_status === 'pending' ? '<span class="tag gold">Aguardando aprovação</span>' : `<span class="tag ${g.my_role === 'member' ? '' : 'sky'}">${ROLE[g.my_role]}</span>`}</span></span></a>`).join('')
      : empty('Você ainda não participa de grupos', 'Crie um grupo para seus amigos ou entre com um código de convite.')}`);
  $('#joinBtn').onclick = () => {
    const el = sheet(`<h2>Entrar em um grupo</h2><form id="jf" novalidate><label class="f"><span>Código do convite</span><input name="code" autocapitalize="characters" maxlength="12" placeholder="Ex.: K7M2QX9P"></label><div class="err"></div><button class="btn full">Continuar</button></form>`);
    formHandler('#jf', async (d) => { const c = String(d.get('code')).trim().toUpperCase(); if (c.length < 6) throw userErr('Digite o código completo.'); closeSheet(); go(`#/entrar/${c}`); });
  };
}
async function viewJoin(code) {
  main.innerHTML = page('Convite', loading('Verificando convite…'), { back: '#/grupos' });
  const p = await api.previewInvite(code).catch(() => null);
  if (!p) { main.innerHTML = page('Convite', errBox('Convite inválido ou expirado. Peça um novo código a um integrante.'), { back: '#/grupos' }); return; }
  main.innerHTML = page('Convite', `<div class="card" style="overflow:hidden">${p.cover_path ? `<img src="${esc(api.publicUrl('group-covers', p.cover_path))}" alt="" style="width:100%;height:150px;object-fit:cover">` : '<div class="gcov" style="height:80px"></div>'}<div class="pad"><h2>${esc(p.name)}</h2>${p.description ? `<p>${esc(p.description)}</p>` : ''}<p class="muted">${p.member_count} ${Number(p.member_count) === 1 ? 'integrante' : 'integrantes'}${p.require_approval ? ' · entrada com aprovação' : ''}</p><button class="btn full" id="jg" type="button">Entrar no grupo</button></div></div>`, { back: '#/grupos' });
  $('#jg').onclick = async () => {
    $('#jg').disabled = true;
    try {
      const r = await api.joinGroup(code); S.groups = await api.myGroups(S.uid);
      if (r.status === 'active') { store.set('tp.group', r.group_id); toast('Bem-vindo à tribo!'); go(`#/grupo/${r.group_id}`); }
      else { toast('Pedido enviado. Um administrador precisa aprovar.'); go('#/grupos'); }
    } catch (e) { toast(friendly(e)); $('#jg').disabled = false; }
  };
}
function viewNewGroup() {
  const files = [];
  main.innerHTML = page('Novo grupo', `<form id="f" novalidate>
    <div class="f"><span>Foto de capa</span><div class="thumbs" id="cov"></div>${photoInputs('cov', false)}</div>
    <label class="f"><span>Nome do grupo *</span><input name="name" maxlength="60" placeholder="Ex.: A Tribo do Anzol"></label>
    <label class="f"><span>Descrição</span><textarea name="desc" rows="3" maxlength="500"></textarea></label>
    <label class="check"><input type="checkbox" name="appr" checked> Aprovar novos integrantes antes de entrarem</label>
    <div class="err"></div><button class="btn full">Criar grupo</button></form>`, { back: '#/grupos' });
  bindPhotos(main, 'cov', files, 1);
  formHandler('#f', async (d) => {
    const name = String(d.get('name')).trim(); if (name.length < 2) throw userErr('O nome deve ter pelo menos 2 caracteres.');
    const g = await api.createGroup(S.uid, { name, description: d.get('desc'), requireApproval: !!d.get('appr'), cover: files[0] });
    S.groups = await api.myGroups(S.uid); store.set('tp.group', g.id); go(`#/grupo/${g.id}`);
  });
}
const TABS = { mural: 'Mural', ranking: 'Ranking', desafios: 'Desafios', capturas: 'Capturas', pontos: 'Pontos', atividade: 'Atividade' };
async function viewGroup(id, tab) {
  const [g] = await Promise.all([api.getGroup(id), api.myGroups(S.uid).then((x) => (S.groups = x)).catch(() => {})]);
  if (!g) { main.innerHTML = page('Grupo', errBox('Grupo não encontrado ou você ainda não foi aprovado.'), { back: '#/grupos' }); return; }
  store.set('tp.group', id);
  const me = S.groups.find((x) => x.id === id);
  main.innerHTML = `<div class="bar"><div class="wrap row"><a class="back" href="#/grupos" aria-label="Voltar">‹</a><h1 class="grow">${esc(g.name)}</h1><a class="btn ghost sm" href="#/grupo/${esc(id)}/config">${isAdmin(me) ? 'Configurar' : 'Opções'}</a></div></div>
    ${g.cover_path ? `<img class="cover" src="${esc(api.publicUrl('group-covers', g.cover_path))}" alt="">` : '<div class="gcov" style="height:70px"></div>'}
    <div class="wrap pt">${g.description ? `<p class="muted">${esc(g.description)}</p>` : ''}
      <div class="row"><a class="btn sec sm" href="#/grupo/${esc(id)}/integrantes">Integrantes</a>${isAdmin(me) || g.members_can_invite ? '<button class="btn sec sm" id="inv" type="button">Convidar</button>' : ''}</div>
      <div class="chips" style="margin-top:14px">${Object.entries(TABS).map(([k, l]) => `<a class="chip" href="#/grupo/${esc(id)}/${k}" aria-pressed="${tab === k}">${l}</a>`).join('')}</div>
      <div id="tab" style="margin-top:14px">${loading()}</div></div>`;
  const inv = $('#inv'); if (inv) inv.onclick = () => shareInvite(g);
  const el = $('#tab');
  ({ mural: tabMural, ranking: tabRanking, desafios: tabComps, capturas: tabGroupCatches, pontos: tabGroupSpots, atividade: tabActivity }[tab] || tabMural)(el, g, me);
}
async function shareInvite(g) {
  try {
    const inv = await api.createInvite(g.id, S.uid);
    const text = `Entre no grupo "${g.name}" na Tribo Pesca!\nCódigo: ${inv.code}\n${api.inviteLink(inv.code)}\n(vale por 7 dias)`;
    if (navigator.share) await navigator.share({ title: 'Convite Tribo Pesca', text }).catch(() => {});
    else { await navigator.clipboard.writeText(text).catch(() => {}); }
    sheet(`<h2>Convite criado</h2><p class="code">${esc(inv.code)}</p><p class="muted">Envie o código ou o link para quem você quer na tribo.</p><input readonly value="${esc(api.inviteLink(inv.code))}" class="inp" id="invl"><div class="row" style="margin-top:12px"><button class="btn" type="button" id="cp">Copiar mensagem</button><button class="btn ghost" type="button" data-close>Fechar</button></div>`);
    $('#invl').onclick = () => $('#invl').select();
    $('#cp').onclick = () => navigator.clipboard.writeText(text).then(() => toast('Copiado.'), () => toast('Não foi possível copiar.'));
  } catch (e) { toast(friendly(e)); }
}
async function tabMural(el, g) {
  const files = [];
  el.innerHTML = `<form class="card pad" id="pf" novalidate><textarea name="t" rows="2" maxlength="2000" placeholder="Conte como foi a pescaria…" aria-label="Texto da publicação" class="bare"></textarea><div class="thumbs" id="pph"></div>
    <div class="row sb" style="margin-top:8px">${photoInputs('pph')}<button class="btn sm">Publicar</button></div><div class="err"></div></form><div id="feed" style="margin-top:14px">${loading()}</div><div id="more"></div>`;
  bindPhotos(el, 'pph', files, 6);
  formHandler('#pf', async (d) => {
    const t = String(d.get('t')).trim(); if (!t && !files.length) throw userErr('Escreva algo ou adicione uma foto.');
    await api.createPost(g.id, S.uid, t, files, null); toast('Publicado.'); route();
  });
  let last = null;
  const load = async (append) => {
    const list = await api.posts(g.id, last);
    const people = await api.profilesByIds(list.map((p) => p.author_id));
    if (list.length) last = list[list.length - 1].created_at;
    const html = list.map((p) => postCard(p, people[p.author_id], g)).join('');
    if (append) $('#feed').insertAdjacentHTML('beforeend', html); else $('#feed').innerHTML = html || empty('O mural está vazio', 'Compartilhe a primeira foto da tribo.');
    $('#more').innerHTML = list.length === 20 ? '<button class="btn sec full" type="button" id="mb">Carregar mais</button>' : '';
    if ($('#mb')) $('#mb').onclick = () => load(true);
    hydrate(el);
  };
  await load(false);
}
function postCard(p, a, g) {
  return `<article class="post" data-post="${esc(p.id)}"><div class="hd"><a class="who" href="#/perfil/${esc(p.author_id)}">${avatar(a)}<span><b>${esc(pname(a))}</b><span class="muted db">@${esc(a?.username || '')} · ${esc(ago(p.created_at))}</span></span></a></div>
    ${p.image_paths?.length ? `<div class="gal">${p.image_paths.map((x) => img('post-photos', x)).join('')}</div>` : ''}
    ${p.caption ? `<p class="tx">${esc(p.caption)}</p>` : ''}${p.catch_id ? `<p class="tx"><a href="#/captura/${esc(p.catch_id)}">Ver captura registrada ›</a></p>` : ''}
    <div class="ft"><button type="button" data-like="${esc(p.id)}" data-liked="${p.liked_by_me}" aria-label="${p.liked_by_me ? 'Descurtir' : 'Curtir'}"><span class="${p.liked_by_me ? 'red' : ''}">${p.liked_by_me ? '♥' : '♡'}</span> <span>${p.like_count}</span></button><a href="#/post/${esc(p.id)}">Comentários ${p.comment_count}</a></div></article>`;
}
document.addEventListener('click', async (e) => {
  const lb = e.target.closest('[data-like]'); if (lb) {
    const liked = lb.dataset.liked === 'true', n = $('span:last-child', lb);
    lb.dataset.liked = String(!liked); $('span', lb).textContent = liked ? '♡' : '♥'; $('span', lb).className = liked ? '' : 'red'; n.textContent = Number(n.textContent) + (liked ? -1 : 1);
    try { await api.toggleLike(lb.dataset.like, S.uid, liked); } catch (x) { toast(friendly(x)); }
    return;
  }
  if (e.target.closest('[data-close]')) closeSheet();
});
$('#veil').addEventListener('click', (e) => { if (e.target.id === 'veil') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

async function viewPost(id) {
  const p = await api.getPost(id);
  if (!p) { main.innerHTML = page('Publicação', errBox('Publicação não encontrada.'), { back: '#/grupos' }); return; }
  const g = S.groups.find((x) => x.id === p.group_id);
  const cms = await api.comments(id);
  const people = await api.profilesByIds([p.author_id, ...cms.map((c) => c.author_id)]);
  const canDel = p.author_id === S.uid || isAdmin(g);
  main.innerHTML = page('Publicação', `${postCard(p, people[p.author_id], g)}${canDel ? '<button class="btn danger sm" type="button" id="dp">Excluir publicação</button>' : ''}
    <div class="h2"><h2>Comentários (${cms.length})</h2></div>
    ${cms.map((c) => `<div class="cm">${avatar(people[c.author_id], 30)}<div><b>${esc(pname(people[c.author_id]))}</b> <span class="muted">${esc(ago(c.created_at))}</span>${c.author_id === S.uid || isAdmin(g) ? ` <button class="lnk" type="button" data-dc="${esc(c.id)}">Excluir</button>` : ''}<p>${esc(c.body)}</p></div></div>`).join('')}
    <form id="cf" class="row" novalidate style="margin-top:10px"><input name="b" class="inp grow" maxlength="1000" placeholder="Escreva um comentário" aria-label="Comentário"><button class="btn sm">Enviar</button><div class="err" style="width:100%"></div></form>`, { back: `#/grupo/${p.group_id}/mural` });
  formHandler('#cf', async (d) => { const b = String(d.get('b')).trim(); if (!b) throw userErr('Escreva um comentário.'); await api.addComment(id, S.uid, b); route(); });
  if ($('#dp')) $('#dp').onclick = () => confirmBox('Excluir publicação?', 'Esta ação não pode ser desfeita.', 'Excluir', async () => { await api.deletePost(p); go(`#/grupo/${p.group_id}/mural`); });
  $$('[data-dc]').forEach((b) => (b.onclick = () => confirmBox('Excluir comentário?', '', 'Excluir', async () => { await api.deleteComment(b.dataset.dc); route(); })));
}

async function tabRanking(el, g) {
  const st = { metric: store.get('tp.metric') || 'biggest_weight', period: store.get('tp.period') || 'month' };
  const start = (p) => { const d = new Date(); return p === 'week' ? new Date(Date.now() - 7 * 864e5) : p === 'month' ? new Date(d.getFullYear(), d.getMonth(), 1) : p === 'year' ? new Date(d.getFullYear(), 0, 1) : null; };
  const draw = async () => {
    el.innerHTML = `<div class="chips">${Object.entries(METRIC).map(([k, l]) => `<button class="chip" type="button" data-m="${k}" aria-pressed="${st.metric === k}">${l}</button>`).join('')}</div>
      <div class="chips" style="margin-top:8px">${[['week', '7 dias'], ['month', 'Este mês'], ['year', 'Este ano'], ['all', 'Sempre']].map(([k, l]) => `<button class="chip" type="button" data-p="${k}" aria-pressed="${st.period === k}">${l}</button>`).join('')}</div>
      <div id="rk" style="margin-top:12px">${loading()}</div><div class="h2"><h2>Espécies mais capturadas</h2></div><div id="tsp"></div>
      <p class="note">Contam só capturas compartilhadas com o grupo e não desclassificadas por um administrador.</p>`;
    $$('[data-m]', el).forEach((b) => (b.onclick = () => { st.metric = b.dataset.m; store.set('tp.metric', st.metric); draw(); }));
    $$('[data-p]', el).forEach((b) => (b.onclick = () => { st.period = b.dataset.p; store.set('tp.period', st.period); draw(); }));
    const [rows, sp] = await Promise.all([api.ranking(g.id, st.metric, start(st.period)), api.topSpecies(g.id, start(st.period))]);
    $('#rk').innerHTML = rankList(rows, st.metric);
    $('#tsp').innerHTML = sp.length ? `<div class="list">${sp.slice(0, 5).map((s, i) => `<div class="li"><span class="grow">${i + 1}. ${esc(s.species_name)}</span><b>${s.total}</b></div>`).join('')}</div>` : '<p class="muted">Nenhuma espécie no período.</p>';
  };
  await draw();
}
async function tabComps(el, g) {
  const list = await api.competitions(g.id);
  const now = new Date();
  el.innerHTML = `<div class="row sb"><p class="muted grow" style="margin:0">Competições por período, para todo o grupo ou entre integrantes escolhidos.</p><button class="btn sm" type="button" id="nc">+ Novo desafio</button></div>
    <div style="margin-top:12px">${list.length ? `<div class="list">${list.map((c) => { const live = new Date(c.starts_at) <= now && new Date(c.ends_at) > now; return `<a class="li" href="#/desafio/${esc(c.id)}"><span class="grow"><b>${esc(c.title)}</b><span class="muted db">${esc(METRIC[c.metric])} · ${esc(fdate(c.starts_at))} a ${esc(fdate(new Date(new Date(c.ends_at) - 1).toISOString()))}</span></span><span class="tag ${live ? 'gold' : ''}">${live ? 'Em andamento' : new Date(c.ends_at) <= now ? 'Encerrado' : 'Em breve'}</span></a>`; }).join('')}</div>` : empty('Nenhum desafio ainda', 'Crie uma competição para o feriado ou o fim de semana.')}</div>`;
  $('#nc').onclick = () => compForm(g);
}
async function compForm(g) {
  const [mem, sp] = await Promise.all([api.members(g.id), api.species()]);
  const act = mem.filter((m) => m.status === 'active');
  const el = sheet(`<h2>Novo desafio</h2><form id="kf" novalidate>
    <label class="f"><span>Título *</span><input name="title" maxlength="80" placeholder="Ex.: Desafio do feriado"></label>
    <label class="f"><span>Descrição</span><textarea name="desc" rows="2" maxlength="500"></textarea></label>
    <div class="two"><label class="f"><span>Critério</span><select name="metric">${Object.entries(METRIC).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label class="f"><span>Espécie</span><select name="sp"><option value="">Qualquer</option>${sp.map((s) => `<option value="${esc(s.id)}">${esc(s.common_name)}</option>`).join('')}</select></label></div>
    <div class="two"><label class="f"><span>Início</span><input type="date" name="start" value="${localDate()}"></label><label class="f"><span>Fim</span><input type="date" name="end" value="${localDate(new Date(Date.now() + 2 * 864e5))}"></label></div>
    <label class="check"><input type="checkbox" name="all" checked> Todos os integrantes</label>
    <div id="pp" hidden>${act.map((m) => `<label class="check"><input type="checkbox" name="p" value="${esc(m.user_id)}" ${m.user_id === S.uid ? 'checked' : ''}> @${esc(m.profile?.username)}</label>`).join('')}</div>
    <p class="note">Contam capturas compartilhadas com o grupo, dentro do período e não desclassificadas.</p><div class="err"></div><button class="btn full">Criar desafio</button></form>`);
  $('[name=all]', el).onchange = (e) => ($('#pp').hidden = e.target.checked);
  formHandler('#kf', async (d) => {
    const title = String(d.get('title')).trim(); if (title.length < 2) throw userErr('Dê um título ao desafio.');
    const [sy, sm, sd] = String(d.get('start')).split('-').map(Number), [ey, em, ed] = String(d.get('end')).split('-').map(Number);
    const s = new Date(sy, sm - 1, sd), e = new Date(ey, em - 1, ed + 1);
    if (!sy || !ey || e <= s) throw userErr('O fim deve ser no mesmo dia ou depois do início.');
    const parts = d.get('all') ? null : d.getAll('p');
    if (parts && parts.length < 2) throw userErr('Escolha pelo menos dois participantes.');
    const id = await api.createCompetition({ group_id: g.id, created_by: S.uid, title, description: String(d.get('desc')).trim() || null, metric: d.get('metric'), species_id: d.get('sp') || null, starts_at: s.toISOString(), ends_at: e.toISOString(), participant_ids: parts });
    closeSheet(); go(`#/desafio/${id}`);
  });
}
async function viewCompetition(id) {
  const c = await api.getCompetition(id);
  if (!c) { main.innerHTML = page('Desafio', errBox('Desafio não encontrado.'), { back: '#/grupos' }); return; }
  const g = S.groups.find((x) => x.id === c.group_id);
  const [rows, people] = await Promise.all([api.competitionRanking(id), c.participant_ids ? api.profilesByIds(c.participant_ids) : {}]);
  const now = new Date(), status = now < new Date(c.starts_at) ? 'Em breve' : now >= new Date(c.ends_at) ? 'Encerrado' : 'Em andamento';
  main.innerHTML = page(c.title, `<div class="card navy pad"><span class="tag gold">${status}</span><h2 style="margin-top:8px">${esc(c.title)}</h2>${c.description ? `<p>${esc(c.description)}</p>` : ''}
    <p>${esc(METRIC[c.metric])}${c.species ? ' · ' + esc(c.species.common_name) : ''}</p><p class="lb">${esc(fdate(c.starts_at))} a ${esc(fdate(new Date(new Date(c.ends_at) - 1).toISOString()))}</p>
    <p class="lb">${c.participant_ids ? 'Entre: ' + esc(Object.values(people).map((p) => '@' + p.username).join(', ')) : 'Todos os integrantes'}</p></div>
    <div class="h2"><h2>${status === 'Encerrado' ? 'Resultado final' : 'Classificação'}</h2></div>${rankList(rows, c.metric)}
    ${c.created_by === S.uid || isAdmin(g) ? '<button class="btn danger sm" type="button" id="dc" style="margin-top:16px">Excluir desafio</button>' : ''}`, { back: `#/grupo/${c.group_id}/desafios` });
  if ($('#dc')) $('#dc').onclick = () => confirmBox('Excluir desafio?', '', 'Excluir', async () => { await api.deleteCompetition(id); go(`#/grupo/${c.group_id}/desafios`); });
}
async function tabGroupCatches(el, g) {
  const list = await api.groupCatches(g.id);
  el.innerHTML = list.length ? list.map((c) => catchCard(c, { owner: true })).join('') : empty('Nenhuma captura compartilhada');
  hydrate(el);
}
async function tabGroupSpots(el, g) {
  const list = (await api.spots()).filter((s) => s.group_id === g.id && s.visibility === 'group');
  el.innerHTML = list.length ? `<div class="list">${list.map((s) => `<a class="li" href="#/ponto/${esc(s.id)}"><span class="pin sky">●</span><span class="grow"><b>${esc(s.name)}</b>${s.notes ? `<span class="muted db clamp">${esc(s.notes)}</span>` : ''}</span>›</a>`).join('')}</div>` : empty('Nenhum ponto compartilhado', 'Pontos privados nunca aparecem aqui.');
}
const ACT = { group_created: () => 'criou o grupo', member_joined: () => 'entrou no grupo', member_requested: () => 'pediu para entrar', member_removed: () => 'removeu um integrante', ownership_transferred: () => 'transferiu a propriedade do grupo',
  catch_shared: (p) => `registrou ${p.species || 'uma captura'}${p.weight_kg ? ` de ${kg(p.weight_kg)}` : ''}`, post_created: () => 'publicou no mural', competition_created: (p) => `criou o desafio "${p.title}"`, spot_shared: (p) => `compartilhou o ponto "${p.name}"` };
async function tabActivity(el, g) {
  const list = await api.activity(g.id);
  const link = (a) => (a.type === 'catch_shared' ? `#/captura/${a.entity_id}` : a.type === 'post_created' ? `#/post/${a.entity_id}` : a.type === 'competition_created' ? `#/desafio/${a.entity_id}` : a.type === 'spot_shared' ? `#/ponto/${a.entity_id}` : null);
  el.innerHTML = list.length ? `<div class="list">${list.map((a) => { const l = link(a); return `<${l ? `a href="${esc(l)}"` : 'div'} class="li">${avatar(a.actor, 32)}<span class="grow"><b>@${esc(a.actor?.username || 'alguém')}</b> ${esc((ACT[a.type] || (() => 'fez uma atividade'))(a.payload || {}))}<span class="muted db">${esc(ago(a.created_at))}</span></span>${l ? '›' : ''}</${l ? 'a' : 'div'}>`; }).join('')}</div>` : empty('Sem atividades ainda');
}
async function viewMembers(id) {
  const [g, list] = await Promise.all([api.getGroup(id), api.members(id)]);
  const me = S.groups.find((x) => x.id === id), owner = me?.my_role === 'owner', admin = isAdmin(me);
  const row = (m) => `<div class="li">${avatar(m.profile, 40)}<a class="grow" href="#/perfil/${esc(m.user_id)}"><b>${esc(pname(m.profile))}</b><span class="muted db">@${esc(m.profile?.username)}</span></a>
    ${m.status === 'pending' && admin ? `<button class="btn sm" type="button" data-ap="${esc(m.user_id)}">Aprovar</button><button class="btn danger sm" type="button" data-rm="${esc(m.user_id)}">Recusar</button>`
      : `<span class="tag ${m.role === 'owner' ? 'gold' : m.role === 'admin' ? 'sky' : ''}">${ROLE[m.role]}</span>${admin && m.user_id !== S.uid && m.role !== 'owner' && (owner || m.role === 'member') ? `<button class="btn ghost sm" type="button" data-mg="${esc(m.user_id)}" aria-label="Gerenciar">⋯</button>` : ''}`}</div>`;
  const pend = list.filter((m) => m.status === 'pending'), act = list.filter((m) => m.status === 'active');
  main.innerHTML = page('Integrantes', `${admin && pend.length ? `<div class="h2"><h2>Pedidos de entrada (${pend.length})</h2></div><div class="list">${pend.map(row).join('')}</div>` : ''}
    <div class="h2"><h2>Integrantes (${act.length})</h2></div><div class="list">${act.map(row).join('')}</div>`, { back: `#/grupo/${id}` });
  const run = async (fn, msg) => { try { await fn(); if (msg) toast(msg); route(); } catch (e) { toast(friendly(e)); } };
  $$('[data-ap]').forEach((b) => (b.onclick = () => run(() => api.approveMember(id, b.dataset.ap), 'Integrante aprovado.')));
  $$('[data-rm]').forEach((b) => (b.onclick = () => run(() => api.removeMember(id, b.dataset.rm), 'Pedido recusado.')));
  $$('[data-mg]').forEach((b) => (b.onclick = () => {
    const m = list.find((x) => x.user_id === b.dataset.mg);
    const el = sheet(`<h2>@${esc(m.profile?.username)}</h2><div class="stack">
      ${owner && m.role === 'member' ? '<button class="btn sec full" type="button" data-o="admin">Tornar administrador</button>' : ''}
      ${owner && m.role === 'admin' ? '<button class="btn sec full" type="button" data-o="member">Remover de administrador</button>' : ''}
      ${owner ? '<button class="btn sec full" type="button" data-o="owner">Transferir propriedade do grupo</button>' : ''}
      <button class="btn danger full" type="button" data-o="remove">Remover do grupo</button><button class="btn ghost full" type="button" data-close>Cancelar</button></div>`);
    $$('[data-o]', el).forEach((x) => (x.onclick = () => {
      const o = x.dataset.o;
      if (o === 'admin' || o === 'member') run(() => api.setRole(id, m.user_id, o), 'Permissão atualizada.');
      if (o === 'owner') confirmBox('Transferir o grupo?', `@${m.profile?.username} passará a ser o dono. Você vira administrador.`, 'Transferir', async () => { await api.transferOwnership(id, m.user_id); S.groups = await api.myGroups(S.uid); route(); });
      if (o === 'remove') confirmBox('Remover integrante?', 'A pessoa perde o acesso ao grupo. As capturas dela continuam com ela.', 'Remover', async () => { await api.removeMember(id, m.user_id); route(); });
    }));
  }));
}
async function viewGroupSettings(id) {
  const g = await api.getGroup(id);
  const me = S.groups.find((x) => x.id === id), admin = isAdmin(me), owner = me?.my_role === 'owner';
  const inv = admin ? await api.invites(id) : [];
  const files = [];
  main.innerHTML = page(admin ? 'Configurações do grupo' : 'Opções do grupo', `${admin ? `<form id="f" novalidate class="card pad">
      <div class="f"><span>Foto de capa</span>${g.cover_path ? `<img src="${esc(api.publicUrl('group-covers', g.cover_path))}" alt="" style="width:100%;height:120px;object-fit:cover;border-radius:12px;margin-bottom:8px">` : ''}<div class="thumbs" id="cov"></div>${photoInputs('cov', false)}</div>
      <label class="f"><span>Nome</span><input name="name" maxlength="60" value="${esc(g.name)}"></label>
      <label class="f"><span>Descrição</span><textarea name="desc" rows="3" maxlength="500">${esc(g.description)}</textarea></label>
      <label class="check"><input type="checkbox" name="ra" ${g.require_approval ? 'checked' : ''}> Aprovar novos integrantes</label>
      <label class="check"><input type="checkbox" name="mi" ${g.members_can_invite ? 'checked' : ''}> Integrantes podem convidar</label>
      <label class="check"><input type="checkbox" name="ms" ${g.members_can_add_spots ? 'checked' : ''}> Integrantes podem compartilhar pontos</label>
      <div class="err"></div><button class="btn full">Salvar</button></form>
    <div class="h2"><h2>Convites ativos</h2><button class="lnk" type="button" id="ni">+ Novo convite</button></div>
    ${inv.length ? `<div class="list">${inv.map((i) => `<div class="li"><span class="grow"><b class="code sm">${esc(i.code)}</b><span class="muted db">${i.uses} uso(s)${i.expires_at ? ' · vence ' + esc(fdate(i.expires_at)) : ''}</span></span><button class="btn ghost sm" type="button" data-cp="${esc(i.code)}">Copiar</button><button class="btn danger sm" type="button" data-rv="${esc(i.id)}">Revogar</button></div>`).join('')}</div>` : '<p class="muted">Nenhum convite ativo.</p>'}` : ''}
    ${admin ? '<div class="h2"><h2>Backup do grupo</h2></div><p class="note">Baixa integrantes, capturas, mural e desafios que o grupo enxerga. Não inclui fotos, convites nem coordenadas privadas.</p><div class="stack"><button class="btn sec full" type="button" id="bkj">Baixar backup (JSON)</button><button class="btn sec full" type="button" id="bkc">Baixar capturas (planilha)</button></div>' : ''}
    <div class="h2"><h2>Zona de cuidado</h2></div><div class="stack">
    ${!owner ? '<button class="btn danger full" type="button" id="lv">Sair do grupo</button>' : ''}
    ${owner ? '<button class="btn danger full" type="button" id="del">Encerrar grupo</button><p class="note">Remove mural, convites e rankings. As capturas de cada integrante são preservadas como privadas.</p>' : ''}</div>`, { back: `#/grupo/${id}` });
  if (admin) {
    bindPhotos(main, 'cov', files, 1);
    formHandler('#f', async (d) => {
      const name = String(d.get('name')).trim(); if (name.length < 2) throw userErr('Nome muito curto.');
      await api.updateGroup(id, { name, description: String(d.get('desc')).trim() || null, require_approval: !!d.get('ra'), members_can_invite: !!d.get('mi'), members_can_add_spots: !!d.get('ms') });
      if (files[0]) await api.setGroupCover(g, files[0]);
      S.groups = await api.myGroups(S.uid); toast('Grupo atualizado.'); route();
    });
    $('#ni').onclick = () => shareInvite(g);
    const slug = (g.name || 'grupo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'grupo';
    const bkRun = (btn, mk) => (btn.onclick = async () => { btn.disabled = true; try { const raw = await api.exportGroup(id); const [name, text, mime] = mk(raw); await saveFile(name, text, mime); toast('Arquivo gerado.'); } catch (e) { toast(friendly(e)); } btn.disabled = false; });
    bkRun($('#bkj'), (raw) => [`tribo-pesca-${slug}-${stamp()}.json`, buildGroupBackup(raw), 'application/json']);
    bkRun($('#bkc'), (raw) => [`tribo-pesca-${slug}-capturas-${stamp()}.csv`, groupCatchesCsv(raw.catches), 'text/csv']);
    $$('[data-cp]').forEach((b) => (b.onclick = () => navigator.clipboard.writeText(`Código: ${b.dataset.cp}\n${api.inviteLink(b.dataset.cp)}`).then(() => toast('Copiado.'), () => toast(b.dataset.cp))));
    $$('[data-rv]').forEach((b) => (b.onclick = async () => { try { await api.revokeInvite(b.dataset.rv); route(); } catch (e) { toast(friendly(e)); } }));
  }
  if ($('#lv')) $('#lv').onclick = () => confirmBox('Sair do grupo?', 'Seus pontos compartilhados voltam a ser privados.', 'Sair', async () => { await api.leaveGroup(id); S.groups = await api.myGroups(S.uid); go('#/grupos'); });
  if ($('#del')) $('#del').onclick = () => confirmBox(`Encerrar "${g.name}"?`, 'O grupo será encerrado definitivamente.', 'Encerrar', async () => { await api.deleteGroup(id); S.groups = await api.myGroups(S.uid); go('#/grupos'); });
}

// ---------- Capturas ----------
async function viewCatches() {
  const f = store.get('tp.cf') || 'all';
  main.innerHTML = page('Capturas', `<div class="row sb"><div class="chips">${[['all', 'Todas'], ['private', 'Privadas'], ['group', 'Grupo']].map(([k, l]) => `<button class="chip" type="button" data-f="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div><a class="btn sm" href="#/captura/nova">+ Registrar</a></div>
    <div id="pend"></div><input id="q" class="inp" type="search" placeholder="Buscar por espécie, local ou isca" aria-label="Buscar" style="margin-top:12px"><div id="list" style="margin-top:12px">${loading()}</div>`);
  $$('[data-f]').forEach((b) => (b.onclick = () => { store.set('tp.cf', b.dataset.f); route(); }));
  await refreshQueue();
  if (S.pending.length) {
    $('#pend').innerHTML = `<div class="card pad slate" style="margin-top:12px"><div class="row sb"><b>Aguardando envio (${S.pending.length})</b><button class="btn sec sm" type="button" id="sy" ${navigator.onLine ? '' : 'disabled'}>Enviar agora</button></div>
      ${S.pending.map((p) => `<div class="li" style="padding-left:0;padding-right:0"><span class="grow"><b>${esc(p.label)}</b><span class="muted db">${p.status === 'error' ? 'Falha: ' + esc(p.error) : navigator.onLine ? 'Na fila' : 'Será enviada quando a conexão voltar'}${p.blobs?.length ? ` · ${p.blobs.length} foto(s)` : ''}</span></span>${p.status === 'error' ? `<button class="btn danger sm" type="button" data-ds="${esc(p.client_id)}">Descartar</button>` : ''}</div>`).join('')}</div>`;
    $('#sy').onclick = () => syncQueue(true);
    $$('[data-ds]').forEach((b) => (b.onclick = () => confirmBox('Descartar registro?', 'Os dados desta captura serão apagados do celular.', 'Descartar', async () => { await Q.discard(b.dataset.ds); await refreshQueue(); route(); })));
  }
  try {
    const all = await api.myCatches(S.uid);
    const draw = () => {
      const q = norm($('#q').value);
      const list = all.filter((c) => (f === 'all' || c.visibility === f) && (!q || [spName(c), c.location_name, c.bait, c.modality].some((v) => norm(v).includes(q))));
      $('#list').innerHTML = list.length ? list.map((c) => catchCard(c)).join('') : empty('Nada por aqui', q ? 'Nenhuma captura corresponde à busca.' : 'Suas capturas aparecerão nesta lista.', q ? '' : '<a class="btn sm" href="#/captura/nova">Registrar captura</a>');
      hydrate($('#list'));
    };
    $('#q').oninput = draw; draw();
  } catch (e) { $('#list').innerHTML = errBox(friendly(e)); }
}
async function viewCatch(id) {
  const c = await api.getCatch(id);
  if (!c) { main.innerHTML = page('Captura', errBox('Captura não encontrada ou sem permissão.'), { back: '#/capturas' }); return; }
  const mine = c.owner_id === S.uid, g = S.groups.find((x) => x.id === c.group_id), spots = await api.spots().catch(() => []);
  const sp = spots.find((s) => s.id === c.spot_id);
  const rows = [['Data e horário', fdt(c.caught_at)], ['Modalidade', c.modality], ['Isca', c.bait], ['Local', c.location_name], ['Ponto', sp?.name], ...(c.equipment || []).map((e) => ['Equipamento', `${e.name} · ${GEAR[e.category]}${e.brand ? ' · ' + e.brand : ''}`])].filter((r) => r[1]);
  main.innerHTML = page(spName(c), `${c.photos.length ? `<div class="gal r">${c.photos.map((p) => img('catch-photos', p.storage_path)).join('')}</div>` : ''}
    <div class="row sb" style="margin-top:12px"><span>${c.species?.scientific_name ? `<i class="muted">${esc(c.species.scientific_name)}</i>` : ''}</span><span class="tag ${c.visibility === 'group' ? 'sky' : ''}">${c.visibility === 'group' ? esc(g?.name || 'Grupo') : 'Privada'}</span></div>
    ${c.disqualified ? `<p><span class="tag red">Fora do ranking${c.disqualified_reason ? ': ' + esc(c.disqualified_reason) : ''}</span></p>` : ''}
    <div class="stats two-col" style="margin-top:12px"><span><b>${esc(kg(c.weight_kg))}</b><small>Peso</small></span><span><b>${esc(cm(c.length_cm))}</b><small>Comprimento</small></span></div>
    ${!mine && c.owner ? `<a class="who" href="#/perfil/${esc(c.owner_id)}" style="margin-top:14px">${avatar(c.owner)}<b>@${esc(c.owner.username)}</b></a>` : ''}
    <div class="list" style="margin-top:14px">${rows.map(([l, v]) => `<div class="li"><span class="muted">${esc(l)}</span><b class="grow" style="text-align:right">${esc(v)}</b></div>`).join('')}
      ${c.location ? `<a class="li" href="https://www.google.com/maps/dir/?api=1&destination=${c.location.latitude},${c.location.longitude}" target="_blank" rel="noopener"><span class="muted">Coordenadas</span><b class="grow" style="text-align:right">${c.location.latitude.toFixed(5)}, ${c.location.longitude.toFixed(5)} ›</b></a>${mine ? `<p class="note" style="padding:0 16px 10px">${c.location.share_with_group ? 'Coordenadas visíveis ao grupo.' : 'Coordenadas privadas: só você vê.'}</p>` : ''}` : ''}</div>
    ${c.species?.slug ? `<a class="btn ghost sm" href="#/especie/${esc(c.species.id)}">Ver ficha da espécie ›</a>` : ''}
    ${c.notes ? `<div class="h2"><h2>Observações</h2></div><p class="pre">${esc(c.notes)}</p>` : ''}
    ${mine ? `<div class="stack" style="margin-top:16px"><button class="btn full" type="button" id="card">Compartilhar cartão</button><a class="btn sec full" href="#/captura/nova?id=${esc(c.id)}" id="ed">Editar</a>${c.visibility === 'group' && c.group_id ? '<button class="btn sec full" type="button" id="pub">Publicar no mural</button>' : ''}<button class="btn danger full" type="button" id="del">Excluir</button></div>` : ''}
    ${isAdmin(g) && c.visibility === 'group' ? `<div class="card pad slate" style="margin-top:16px"><b>Administração do ranking</b><p class="muted">Capturas desclassificadas não contam em rankings e desafios.</p>${c.disqualified ? '' : '<input class="inp" id="why" maxlength="300" placeholder="Motivo (opcional)" style="margin-bottom:8px">'}<button class="btn ${c.disqualified ? 'sec' : 'danger'} sm" type="button" id="dq">${c.disqualified ? 'Reintegrar ao ranking' : 'Desclassificar'}</button></div>` : ''}`, { back: mine ? '#/capturas' : g ? `#/grupo/${g.id}/capturas` : '#/' });
  if ($('#ed')) $('#ed').onclick = (e) => { e.preventDefault(); catchForm(c); };
  if ($('#card')) $('#card').onclick = () => cardSheet(c);
  if ($('#pub')) $('#pub').onclick = () => {
    const el = sheet(`<h2>Publicar no mural</h2><form id="pf" novalidate><label class="f"><span>Legenda</span><textarea name="t" rows="3" maxlength="2000" placeholder="Conte como foi"></textarea></label><div class="err"></div><button class="btn full">Publicar</button></form>`);
    formHandler('#pf', async (d) => { await api.createPost(c.group_id, S.uid, String(d.get('t')).trim(), [], c.id); closeSheet(); toast('Publicado no mural.'); });
  };
  if ($('#del')) $('#del').onclick = () => confirmBox('Excluir captura?', 'Esta ação não pode ser desfeita.', 'Excluir', async () => { await api.deleteCatch(c); go('#/capturas'); });
  if ($('#dq')) $('#dq').onclick = async () => { try { await api.disqualify(c.id, !c.disqualified, $('#why')?.value); route(); } catch (e) { toast(friendly(e)); } };
}
async function catchForm(existing) {
  if (!existing) { const qid = new URLSearchParams(location.hash.split('?')[1] || '').get('id'); if (qid) existing = await api.getCatch(qid); }
  const c = existing || null;
  const [sp, eq, spots] = await Promise.all([api.species().catch(() => []), api.equipment(S.uid).catch(() => []), api.spots().catch(() => [])]);
  const g0 = c?.group_id || currentGroup()?.id || '';
  const d0 = c ? new Date(c.caught_at) : new Date();
  const eqIds = new Set((c?.equipment || []).map((e) => e.id));
  const files = []; let coords = c?.location ? { lat: c.location.latitude, lng: c.location.longitude } : null;
  main.innerHTML = page(c ? 'Editar captura' : 'Registrar captura', `${!navigator.onLine && !c ? '<p class="note">Sem conexão: a captura fica salva no celular e é enviada depois.</p>' : ''}
    <form id="f" novalidate>
    <div class="f"><span>Fotografias</span>${c?.photos?.length ? `<div class="thumbs">${c.photos.map((p) => `<span>${img('catch-photos', p.storage_path)}<button type="button" data-dp="${esc(p.id)}" aria-label="Excluir foto">×</button></span>`).join('')}</div>` : ''}<div class="thumbs" id="cph"></div>${photoInputs('cph')}</div>
    <label class="f"><span>Espécie *</span><input name="species" list="spl" maxlength="80" placeholder="Ex.: Tucunaré-açu" value="${esc(c ? spName(c) : '')}"><datalist id="spl">${sp.map((s) => `<option value="${esc(s.common_name)}">`).join('')}</datalist></label>
    <div class="two"><label class="f"><span>Peso (kg)</span><input name="kg" inputmode="decimal" placeholder="2,5" value="${esc(c?.weight_kg != null ? String(c.weight_kg).replace('.', ',') : '')}"></label><label class="f"><span>Comprimento (cm)</span><input name="cm" inputmode="decimal" placeholder="48" value="${esc(c?.length_cm != null ? String(c.length_cm).replace('.', ',') : '')}"></label></div>
    <label class="f"><span>Data e horário</span><input name="at" type="datetime-local" value="${esc(localInput(d0))}"></label>
    <div class="f"><span>Modalidade</span><select name="mode"><option value="">—</option>${MODES.map((m) => `<option ${c?.modality === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
    <label class="f"><span>Isca utilizada</span><input name="bait" maxlength="120" placeholder="Hélice, tuvira, massa…" value="${esc(c?.bait)}"></label>
    <div class="f"><span>Equipamento utilizado</span>${eq.length ? eq.map((e) => `<label class="check"><input type="checkbox" name="eq" value="${esc(e.id)}" ${eqIds.has(e.id) ? 'checked' : ''}> ${esc(e.name)} <span class="muted">· ${esc(GEAR[e.category])}</span></label>`).join('') : '<p class="muted">Cadastre seus equipamentos no Perfil para escolher aqui.</p>'}</div>
    <div class="h2"><h2>Localização</h2></div>
    <label class="f"><span>Nome do local</span><input name="place" maxlength="120" placeholder="Ex.: Rio Araguaia" value="${esc(c?.location_name)}"></label>
    <label class="f"><span>Ponto de pesca salvo</span><select name="spot"><option value="">Nenhum</option>${spots.map((s) => `<option value="${esc(s.id)}" ${c?.spot_id === s.id ? 'selected' : ''}>${esc(s.name)}${s.owner_id === S.uid ? '' : ' (grupo)'}</option>`).join('')}</select></label>
    <div class="row"><button class="btn sec sm" type="button" id="gps">Usar minha localização</button><span id="co" class="muted"></span></div>
    <label class="check" id="shareRow" hidden><input type="checkbox" name="share" ${c?.location?.share_with_group ? 'checked' : ''}> Mostrar as coordenadas ao grupo</label>
    <div class="h2"><h2>Visibilidade</h2></div>
    <label class="f"><span>Quem vê</span><select name="vis"><option value="private">Só eu (privada)</option><option value="group" ${c?.visibility === 'group' ? 'selected' : ''}>Um grupo (entra no ranking)</option></select></label>
    <label class="f" id="grpRow"><span>Grupo</span><select name="group">${activeGroups().map((g) => `<option value="${esc(g.id)}" ${g.id === g0 ? 'selected' : ''}>${esc(g.name)}</option>`).join('') || '<option value="">Você ainda não participa de grupos</option>'}</select></label>
    ${c ? '' : '<label class="check" id="postRow"><input type="checkbox" name="post"> Publicar também no mural do grupo</label>'}
    <label class="f"><span>Observações</span><textarea name="notes" rows="3" maxlength="2000" placeholder="Condições da água, comportamento do peixe…">${esc(c?.notes)}</textarea></label>
    <div class="err"></div><button class="btn full">${c ? 'Salvar alterações' : 'Registrar captura'}</button></form>`, { back: c ? `#/captura/${c.id}` : '#/' });
  hydrate(main);
  bindPhotos(main, 'cph', files, 10);
  const f = $('#f');
  const syncVis = () => { const grp = f.vis.value === 'group'; $('#grpRow').hidden = !grp; if ($('#postRow')) $('#postRow').hidden = !grp; };
  const showCo = () => { $('#co').textContent = coords ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : ''; $('#shareRow').hidden = !coords; };
  f.vis.onchange = syncVis; syncVis(); showCo();
  $('#gps').onclick = async () => { $('#co').textContent = 'Obtendo localização…'; coords = await myPosition(); if (!coords) toast('Permita o acesso à localização no navegador.'); showCo(); };
  $$('[data-dp]').forEach((b) => (b.onclick = () => confirmBox('Excluir foto?', '', 'Excluir', async () => { await api.deleteCatchPhoto(c.photos.find((p) => p.id === b.dataset.dp)); catchForm(await api.getCatch(c.id)); })));
  formHandler('#f', async (d) => {
    const name = String(d.get('species')).trim(); if (!name) throw userErr('Informe a espécie.');
    const w = parseNum(d.get('kg')), l = parseNum(d.get('cm')), at = new Date(String(d.get('at')));
    if (Number.isNaN(w) || (w !== null && (w <= 0 || w >= 500))) throw userErr('Peso inválido.');
    if (Number.isNaN(l) || (l !== null && (l <= 0 || l >= 600))) throw userErr('Comprimento inválido.');
    if (Number.isNaN(at.getTime()) || at > new Date(Date.now() + 5 * 60e3)) throw userErr('Data inválida ou no futuro.');
    const vis = String(d.get('vis')), gid = vis === 'group' ? String(d.get('group')) : null;
    if (vis === 'group' && !gid) throw userErr('Escolha o grupo.');
    const s = sp.find((x) => norm(x.common_name) === norm(name));
    const input = { group_id: gid, visibility: vis, species_id: s?.id || null, species_custom: s ? null : name, weight_kg: w, length_cm: l, caught_at: at.toISOString(), spot_id: d.get('spot') || null, location_name: String(d.get('place')).trim() || null, bait: String(d.get('bait')).trim() || null, modality: d.get('mode') || null, notes: String(d.get('notes')).trim() || null };
    const extras = { location: coords ? { latitude: coords.lat, longitude: coords.lng, share_with_group: !!d.get('share') } : null, equipment_ids: d.getAll('eq') };
    if (c) { await api.updateCatch(c, S.uid, input, extras, files); toast('Captura atualizada.'); go(`#/captura/${c.id}`); return; }
    const cid = crypto.randomUUID();
    await Q.enqueue(S.uid, { ...input, client_id: cid }, extras, files, `${name}${w ? ' · ' + kg(w) : ''}`);
    await refreshQueue();
    await syncQueue(false);
    const still = (await Q.list(S.uid)).some((p) => p.client_id === cid);
    if (!still && d.get('post') && gid) {
      const catchId = await api.catchIdByClient(S.uid, cid);
      if (catchId) await api.createPost(gid, S.uid, '', [], catchId).catch(() => toast('Captura salva, mas não foi possível publicar no mural.'));
    }
    toast(still ? 'Captura salva no celular. Será enviada quando a conexão voltar.' : 'Captura registrada. Boa pescaria!');
    go(still ? '#/capturas' : '#/');
  });
}

// ---------- Mapa e pontos ----------
let leaflet = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return (leaflet ??= new Promise((ok, no) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='; css.crossOrigin = ''; document.head.append(css);
    const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='; s.crossOrigin = ''; s.onload = () => ok(window.L); s.onerror = () => { leaflet = null; no(new Error('Mapa indisponível sem conexão.')); }; document.head.append(s);
  }));
}
const pinIcon = (L, mine) => L.divIcon({ className: '', iconSize: [28, 36], iconAnchor: [14, 34], html: `<svg width="28" height="36" viewBox="0 0 28 36"><path d="M14 35s-12-10-12-20a12 12 0 0 1 24 0c0 10-12 20-12 20z" fill="${mine ? '#0B2545' : '#3D86C6'}" stroke="#fff" stroke-width="2"/><circle cx="14" cy="14" r="4.5" fill="#fff"/></svg>` });
async function viewMap() {
  const filter = store.get('tp.mf') || 'all';
  main.innerHTML = `<div class="mapwrap"><div id="map" class="map"></div><div class="mapbar card"><b>Mapa de pesca</b><span class="muted db">Toque e segure no mapa para salvar um ponto.</span><div class="chips" style="margin-top:6px">${[['all', 'Todos'], ['mine', 'Meus'], ['group', 'Do grupo']].map(([k, l]) => `<button class="chip sm" type="button" data-mf="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div></div>
    <div class="fabs"><button class="fab sec" type="button" id="lst" aria-label="Lista de pontos">☰</button><button class="fab" type="button" id="add" aria-label="Novo ponto na minha localização">+</button></div></div>`;
  $$('[data-mf]').forEach((b) => (b.onclick = () => { store.set('tp.mf', b.dataset.mf); viewMap(); }));
  const list = (await api.spots().catch(() => [])).filter((s) => filter === 'all' || (filter === 'mine' ? s.owner_id === S.uid : s.owner_id !== S.uid));
  $('#lst').onclick = () => sheet(`<h2>Pontos de pesca</h2>${list.length ? `<div class="list">${list.map((s) => `<a class="li" href="#/ponto/${esc(s.id)}"><span class="pin ${s.owner_id === S.uid ? '' : 'sky'}">●</span><span class="grow"><b>${esc(s.name)}</b><span class="muted db">${s.owner_id === S.uid ? (s.visibility === 'private' ? 'Seu · privado' : 'Seu · compartilhado') : 'Do grupo'}</span></span>›</a>`).join('')}</div>` : empty('Nenhum ponto salvo')}<button class="btn ghost full" type="button" data-close>Fechar</button>`);
  $('#add').onclick = async () => { const p = await myPosition(); spotForm(null, p); };
  try {
    const L = await loadLeaflet();
    const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([-14.2, -51.9], 4);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    const pts = list.map((s) => L.marker([s.latitude, s.longitude], { icon: pinIcon(L, s.owner_id === S.uid) }).addTo(map).bindPopup(`<b>${esc(s.name)}</b><br><a href="#/ponto/${esc(s.id)}">Abrir ponto ›</a>`));
    if (pts.length) map.fitBounds(L.featureGroup(pts).getBounds().pad(0.3), { maxZoom: 14 });
    else myPosition().then((p) => p && map.setView([p.lat, p.lng], 12));
    map.on('contextmenu', (e) => spotForm(null, { lat: e.latlng.lat, lng: e.latlng.lng }));
  } catch (e) { $('#map').innerHTML = `<div class="empty">${errBox(friendly(e))}<p class="muted">Use a lista de pontos (☰) enquanto isso.</p></div>`; }
}
async function viewWeather() {
  const list = await api.spots().catch(() => []);
  const sel = new URLSearchParams(location.hash.split('?')[1] || '').get('p') || '';
  main.innerHTML = page('Clima', `<label class="f"><span>Local</span><select id="wsel"><option value="">Minha localização</option>${list.map((s) => `<option value="${esc(s.id)}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <div id="wx"></div>${list.length ? '' : '<p class="muted">Salve pontos de pesca no mapa para consultar o clima de cada um.</p>'}<p class="muted sm">Previsão do Open-Meteo, sem cadastro. A localização só é usada no seu aparelho para buscar a previsão.</p>`, { back: '#/' });
  const show = () => { const s = list.find((x) => x.id === $('#wsel').value); weatherCard($('#wx'), s ? { lat: s.latitude, lng: s.longitude } : null, s ? s.name : 'Onde você está'); };
  $('#wsel').addEventListener('change', () => { history.replaceState(null, '', '#/clima' + ($('#wsel').value ? '?p=' + encodeURIComponent($('#wsel').value) : '')); show(); });
  show();
}
async function viewSpot(id) {
  const s = (await api.spots()).find((x) => x.id === id);
  if (!s) { main.innerHTML = page('Ponto', errBox('Ponto não encontrado ou privado.'), { back: '#/mapa' }); return; }
  const mine = s.owner_id === S.uid, g = S.groups.find((x) => x.id === s.group_id);
  main.innerHTML = page(s.name, `${s.photo_paths.length ? `<div class="gal r">${s.photo_paths.map((p) => img('spot-photos', p)).join('')}</div>` : ''}
    <p style="margin-top:12px"><span class="tag ${s.visibility === 'group' ? 'sky' : ''}">${s.visibility === 'group' ? 'Compartilhado · ' + esc(g?.name || 'grupo') : 'Privado'}</span> <span class="muted">Salvo em ${esc(fdate(s.created_at))}</span></p>
    ${s.notes ? `<p class="pre">${esc(s.notes)}</p>` : ''}<p class="muted">${s.latitude.toFixed(5)}, ${s.longitude.toFixed(5)}</p>
    <div class="row"><a class="btn grow" href="https://www.google.com/maps/dir/?api=1&destination=${s.latitude},${s.longitude}" target="_blank" rel="noopener">Traçar rota</a><button class="btn sec" type="button" id="cp">Copiar coordenadas</button></div>
    <div class="h2"><h2>Condições no local</h2></div><div id="wx"></div>
    ${mine ? `<div class="stack" style="margin-top:16px"><button class="btn sec full" type="button" id="ed">Editar ponto</button><button class="btn danger full" type="button" id="del">Excluir ponto</button></div>` : ''}`, { back: '#/mapa' });
  weatherCard($('#wx'), { lat: s.latitude, lng: s.longitude });
  $('#cp').onclick = () => navigator.clipboard.writeText(`${s.latitude}, ${s.longitude}`).then(() => toast('Coordenadas copiadas.'), () => toast(`${s.latitude}, ${s.longitude}`));
  if (mine) {
    $('#ed').onclick = () => spotForm(s);
    $('#del').onclick = () => confirmBox('Excluir ponto?', 'As capturas vinculadas continuam salvas.', 'Excluir', async () => { await api.deleteSpot(s); go('#/mapa'); });
  }
}
function spotForm(s, pos) {
  const files = [];
  const p0 = s ? { lat: s.latitude, lng: s.longitude } : pos;
  const el = sheet(`<h2>${s ? 'Editar ponto' : 'Novo ponto de pesca'}</h2><form id="sf" novalidate>
    <label class="f"><span>Nome *</span><input name="name" maxlength="80" placeholder="Ex.: Remanso da pedra" value="${esc(s?.name)}"></label>
    <label class="f"><span>Coordenadas *</span><input name="co" placeholder="-15.79380, -47.88280 ou link do Google Maps" value="${p0 ? `${p0.lat.toFixed(6)}, ${p0.lng.toFixed(6)}` : ''}"></label>
    <button class="btn sec sm" type="button" id="gp">Usar minha localização</button>
    <label class="f" style="margin-top:12px"><span>Observações</span><textarea name="notes" rows="3" maxlength="2000" placeholder="Acesso, profundidade, melhor horário…">${esc(s?.notes)}</textarea></label>
    ${s?.photo_paths?.length ? `<div class="thumbs">${s.photo_paths.map((p) => `<span>${img('spot-photos', p)}<button type="button" data-rp="${esc(p)}" aria-label="Excluir foto">×</button></span>`).join('')}</div>` : ''}
    <div class="f"><span>Fotografias</span><div class="thumbs" id="sph"></div>${photoInputs('sph')}</div>
    <label class="f"><span>Privacidade</span><select name="vis"><option value="private">Privado (só eu vejo as coordenadas)</option><option value="group" ${s?.visibility === 'group' ? 'selected' : ''}>Compartilhar com um grupo</option></select></label>
    <label class="f" id="sg"><span>Grupo</span><select name="group">${activeGroups().map((g) => `<option value="${esc(g.id)}" ${g.id === (s?.group_id || currentGroup()?.id) ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
    <div class="err"></div><div class="row"><button class="btn grow">Salvar ponto</button><button class="btn ghost" type="button" data-close>Cancelar</button></div></form>`);
  bindPhotos(el, 'sph', files, 6);
  const f = $('#sf'); const sv = () => ($('#sg').hidden = f.vis.value !== 'group'); f.vis.onchange = sv; sv();
  $('#gp').onclick = async () => { const p = await myPosition(); if (p) f.co.value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`; else toast('Permita o acesso à localização.'); };
  $$('[data-rp]', el).forEach((b) => (b.onclick = async () => { try { await api.removeSpotPhoto(s, b.dataset.rp); s.photo_paths = s.photo_paths.filter((x) => x !== b.dataset.rp); b.parentElement.remove(); } catch (e) { toast(friendly(e)); } }));
  formHandler('#sf', async (d) => {
    const name = String(d.get('name')).trim(); if (!name) throw userErr('Dê um nome ao ponto.');
    const co = parseCoords(d.get('co')); if (!co) throw userErr('Coordenadas não reconhecidas. Ex.: -15.7938, -47.8828');
    const vis = String(d.get('vis')); if (vis === 'group' && !d.get('group')) throw userErr('Escolha o grupo.');
    const saved = await api.saveSpot(S.uid, { name, notes: String(d.get('notes')).trim() || null, latitude: co.lat, longitude: co.lng, visibility: vis, group_id: d.get('group') || null }, files, s);
    closeSheet(); toast('Ponto salvo.'); go(`#/ponto/${saved.id}`);
  });
}

// ---------- Perfil, conquistas, equipamentos, espécies ----------
async function viewProfile() {
  const [prof, ach] = await Promise.all([api.getProfile(S.uid).catch(() => S.profile), api.achievements(S.uid).catch(() => null)]);
  S.profile = prof;
  const p = S.profile || {};
  const pts = ach ? totalPoints(ach.all, ach.earned) : null, legend = !!ach?.earned.immortal_legend;
  main.innerHTML = page('Perfil', `<div class="card pad center">${avatar(p, 88)}<h2 style="margin-top:10px">${esc(pname(p))}</h2><p class="muted">@${esc(p.username)} · ${esc(S.session?.user.email)}</p>${legend ? `<span class="legendtag"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.crown}</svg>Lenda Imortal</span>` : ''}${pts !== null ? `<p class="muted" style="margin:8px 0"><b style="color:var(--goldink)">${pts}</b> pontos de conquistas</p>` : ''}${p.bio ? `<p class="pre">${esc(p.bio)}</p>` : ''}<button class="btn sec sm" type="button" id="ed">Editar perfil</button></div>
    <div class="list" style="margin-top:16px"><a class="li" href="#/conquistas"><span class="grow"><b>Conquistas</b><span class="muted db">Medalhas da sua trajetória</span></span>›</a><a class="li" href="#/equipamentos"><span class="grow"><b>Meus equipamentos</b><span class="muted db">Varas, carretilhas, iscas…</span></span>›</a><a class="li" href="#/especies"><span class="grow"><b>Catálogo de espécies</b><span class="muted db">Peixes brasileiros</span></span>›</a><a class="li" href="#/mapa"><span class="grow"><b>Meus pontos de pesca</b></span>›</a><a class="li" href="#/padroes"><span class="grow"><b>Seus padrões de pesca</b><span class="muted db">Horários, lua, iscas e pontos</span></span>›</a></div>
    <div class="list" style="margin-top:16px"><button class="li" type="button" id="bk"><span class="grow"><b>Baixar meus dados</b><span class="muted db">Backup das suas capturas e pontos</span></span>›</button><button class="li" type="button" id="pw"><span class="grow">Alterar senha</span>›</button><button class="li" type="button" id="out"><span class="grow">Sair</span>›</button><button class="li red" type="button" id="dl"><span class="grow">Excluir minha conta</span>›</button></div>
    <p class="center muted sm" style="margin-top:24px">Tribo Pesca · versão 1.0</p>`);
  $('#ed').onclick = () => {
    let file = null;
    const el = sheet(`<h2>Editar perfil</h2><form id="pf" novalidate><div class="row" style="margin-bottom:12px">${avatar(p, 64)}${photoInputs('av', false)}</div><div class="thumbs" id="av"></div>${p.avatar_path ? '<button class="btn sec sm" type="button" id="rmav" style="margin-bottom:12px">Remover foto atual</button>' : ''}
      <label class="f"><span>Nome</span><input name="n" maxlength="80" value="${esc(p.full_name)}"></label><label class="f"><span>Nome de usuário</span><input name="u" maxlength="24" autocapitalize="none" value="${esc(p.username)}"></label>
      <label class="f"><span>Sobre você</span><textarea name="b" rows="2" maxlength="300">${esc(p.bio)}</textarea></label><div class="err"></div><button class="btn full">Salvar</button></form>`);
    const arr = []; bindPhotos(el, 'av', arr, 1, () => (file = arr[0] || null));
    $('#rmav')?.addEventListener('click', () => confirmBox('Remover foto do perfil?', '', 'Remover', async () => { await api.removeAvatar(S.uid, p.avatar_path); closeSheet(); toast('Foto removida.'); route(); }));
    formHandler('#pf', async (d) => {
      const u = String(d.get('u')).trim().toLowerCase(); if (!USERNAME_RE.test(u)) throw userErr('Nome de usuário inválido.');
      await api.updateProfile(S.uid, { full_name: String(d.get('n')).trim() || null, username: u, bio: String(d.get('b')).trim() || null });
      if (file) await api.setAvatar(S.uid, file, p.avatar_path);
      closeSheet(); toast('Perfil atualizado.'); route();
    });
  };
  $('#bk').onclick = () => backupSheet();
  $('#pw').onclick = async () => { try { await api.resetPassword(S.session.user.email); toast('Enviamos um link para seu e-mail.'); } catch (e) { toast(friendly(e)); } };
  $('#out').onclick = () => confirmBox('Sair da conta?', '', 'Sair', async () => { await api.signOut(); location.hash = '#/'; });
  $('#dl').onclick = () => confirmBox('Excluir conta definitivamente?', 'Capturas, fotos, pontos, equipamentos e publicações serão apagados. Se você for dono de grupos com outros integrantes, transfira a propriedade antes.', 'Excluir conta', () => api.deleteAccount());
}
async function viewUser(id) {
  if (id === S.uid) return viewProfile();
  const [p, list, ach, ug] = await Promise.all([api.getProfile(id), api.myCatches(id, 200), api.achievements(id), api.userGroups(id).catch(() => [])]);
  if (!p) { main.innerHTML = page('Perfil', errBox('Perfil indisponível.'), { back: '#/grupos' }); return; }
  const got = ach.all.filter((a) => ach.earned[a.id]).sort((x, y) => (y.id === 'immortal_legend') - (x.id === 'immortal_legend'));
  const mine = new Set(activeGroups().map((x) => x.id)), common = ug.filter((m) => m.group && mine.has(m.group.id));
  const sp = new Map(); list.forEach((c) => sp.set(spName(c), (sp.get(spName(c)) || 0) + 1));
  const top = [...sp.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const heavy = list.reduce((m, c) => (c.weight_kg > (m?.weight_kg || 0) ? c : m), null), long = list.reduce((m, c) => (c.length_cm > (m?.length_cm || 0) ? c : m), null);
  const pts = totalPoints(ach.all, ach.earned), legend = !!ach.earned.immortal_legend;
  main.innerHTML = page('@' + p.username, `<div class="card pad center">${avatar(p, 88)}<h2 style="margin-top:10px">${esc(pname(p))}</h2><p class="muted">@${esc(p.username)} · na Tribo Pesca desde ${esc(fdate(p.created_at))}</p>${legend ? `<span class="legendtag"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.crown}</svg>Lenda Imortal</span>` : ''}${p.bio ? `<p class="pre" style="margin:10px 0 0">${esc(p.bio)}</p>` : ''}
      ${common.length ? `<div class="tags" style="justify-content:center;margin-top:12px">${common.map((m) => `<a class="tag sky" href="#/grupo/${esc(m.group.id)}">${esc(m.group.name)}</a>`).join('')}</div>` : ''}</div>
    <div class="stats" style="margin-top:12px"><span><b>${list.length}</b><small>Capturas</small></span><span><b>${sp.size}</b><small>Espécies</small></span><span><b>${heavy?.weight_kg ? esc(kg(heavy.weight_kg)) : '—'}</b><small>Mais pesado</small></span><span><b>${long?.length_cm ? esc(cm(long.length_cm)) : '—'}</b><small>Maior</small></span></div>
    <p class="note">Contagens das capturas que essa pessoa compartilhou nos grupos que vocês têm em comum.</p>
    ${top.length ? `<div class="h2"><h2>Espécies mais pescadas</h2></div><div class="tags">${top.map(([n, k]) => `<span class="tag sky">${esc(n)} · ${k}</span>`).join('')}</div>` : ''}
    <div class="h2"><h2>Conquistas${got.length ? ' (' + got.length + ')' : ''}</h2><span class="muted"><b style="color:var(--goldink)">${pts}</b> pts</span></div>${got.length ? medals(got, ach.earned) : '<p class="muted">Nenhuma conquista ainda.</p>'}
    <div class="h2"><h2>Capturas compartilhadas</h2></div>${list.length ? `<div class="tiles">${list.slice(0, 30).map(tileCard).join('')}</div>` : empty('Nenhuma captura visível', 'Só aparecem capturas que essa pessoa compartilhou em grupos que você também participa.')}`, { back: '#/' });
  hydrate(main);
}
const TIER = { bronze: '#B08D57', silver: '#8A99AB', gold: '#C9A227', legend: '#F2C94C' };
const ICONS = { droplet: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>', crown: '<path d="M4 18 3 7l5 4 4-7 4 7 5-4-1 11z"/><path d="M4 21h16"/>', fish: '<path d="M3 12c3-5 9-6 13-3l5-3v12l-5-3c-4 3-10 2-13-3z"/>', star: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>', layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>', award: '<circle cx="12" cy="9" r="5"/><path d="M8.5 13l-2 8 5.5-3 5.5 3-2-8"/>', 'map-pin': '<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>', 'trending-up': '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>', trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>' };
// A conquista secreta só aparece para quem a conquistou (o banco também esconde dos demais).
const visibleAch = (all, earned) => all.filter((a) => !a.secret || earned[a.id]);
const totalPoints = (all, earned) => all.reduce((t, a) => t + (earned[a.id] ? a.points || 0 : 0), 0);
const medals = (list, earned) => `<div class="ach">${list.map((a) => { const at = earned[a.id]; const lg = a.id === 'immortal_legend'; return `<div class="medal ${at ? 'got' : ''} ${lg ? 'legend' : ''}"><span class="ic"><svg width="${lg ? 28 : 20}" height="${lg ? 28 : 20}" viewBox="0 0 24 24" fill="none" stroke="${at ? TIER[a.tier] || TIER.gold : 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[a.icon] || ICONS.star}</svg></span><span class="pt">${a.points || 0} pts</span><b>${esc(a.title)}</b><p>${esc(a.description)}</p><small>${at ? 'Conquistada em ' + esc(fdate(at)) : 'Bloqueada'}</small></div>`; }).join('')}</div>`;
async function viewAchievements() {
  const a = await api.achievements(S.uid);
  const list = visibleAch(a.all, a.earned), got = list.filter((x) => a.earned[x.id]).length;
  const lg = list.filter((x) => x.secret), rest = list.filter((x) => !x.secret);
  main.innerHTML = page('Conquistas', `<div class="card ptsbox"><span><span class="muted db">Seus pontos</span><b>${totalPoints(a.all, a.earned)}</b></span><span class="muted right">${got} de ${list.length} conquistas</span></div><p class="muted">Elas são concedidas automaticamente pelo servidor quando você registra capturas.</p>${lg.length ? medals(lg, a.earned) : ''}${medals(rest, a.earned)}`, { back: '#/perfil' });
}
async function viewEquipment() {
  const list = await api.equipment(S.uid);
  main.innerHTML = page('Meus equipamentos', `<button class="btn full" type="button" id="ne">+ Cadastrar equipamento</button>
    ${list.length ? Object.keys(GEAR).filter((k) => list.some((e) => e.category === k)).map((k) => `<div class="h2"><h2>${GEAR[k]}</h2></div><div class="list">${list.filter((e) => e.category === k).map((e) => `<button class="li" type="button" data-e="${esc(e.id)}">${e.photo_path ? img('catch-photos', e.photo_path, 'av sq') : `<span class="av sq ini">${fish(18)}</span>`}<span class="grow"><b>${esc(e.name)}</b><span class="muted db">${esc([e.brand, e.model].filter(Boolean).join(' · ') || 'Sem marca/modelo')}</span></span>›</button>`).join('')}</div>`).join('')
      : empty('Nenhum equipamento', 'Cadastre varas, carretilhas e iscas para associar às capturas.')}`, { back: '#/perfil' });
  const form = (e) => {
    const files = [];
    const el = sheet(`<h2>${e ? 'Editar equipamento' : 'Novo equipamento'}</h2><form id="ef" novalidate>
      <label class="f"><span>Categoria</span><select name="cat">${Object.entries(GEAR).map(([k, l]) => `<option value="${k}" ${e?.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>Nome *</span><input name="name" maxlength="80" value="${esc(e?.name)}"></label>
      <div class="two"><label class="f"><span>Marca</span><input name="brand" maxlength="60" value="${esc(e?.brand)}"></label><label class="f"><span>Modelo</span><input name="model" maxlength="60" value="${esc(e?.model)}"></label></div>
      <div class="f"><span>Foto</span><div class="thumbs" id="eph"></div>${photoInputs('eph', false)}</div>
      <label class="f"><span>Observações</span><textarea name="notes" rows="2" maxlength="1000">${esc(e?.notes)}</textarea></label>
      <div class="err"></div><div class="row"><button class="btn grow">Salvar</button>${e ? '<button class="btn danger" type="button" id="de">Excluir</button>' : ''}</div></form>`);
    bindPhotos(el, 'eph', files, 1);
    formHandler('#ef', async (d) => {
      const name = String(d.get('name')).trim(); if (!name) throw userErr('Dê um nome ao equipamento.');
      await api.saveEquipment(S.uid, { category: d.get('cat'), name, brand: String(d.get('brand')).trim() || null, model: String(d.get('model')).trim() || null, notes: String(d.get('notes')).trim() || null }, files[0], e);
      closeSheet(); route();
    });
    if (e) $('#de').onclick = () => confirmBox(`Excluir "${e.name}"?`, '', 'Excluir', async () => { await api.deleteEquipment(e); route(); });
  };
  $('#ne').onclick = () => form(null);
  $$('[data-e]').forEach((b) => (b.onclick = () => form(list.find((x) => x.id === b.dataset.e))));
}

// ---------- Padrões de pesca ----------
const PER = [['all', 'Tudo', null], ['365', '12 meses', 365], ['90', '90 dias', 90]];
async function viewPatterns() {
  main.innerHTML = page('Seus padrões', loading(), { back: '#/perfil' });
  const [all, spots] = await Promise.all([api.myCatches(S.uid, 2000), api.spots().catch(() => [])]);
  const spotsById = Object.fromEntries(spots.map((s) => [s.id, s]));
  const st = { per: store.get('tp.pp') || 'all', sp: '' };
  const opts = speciesOptions(all);
  const bars = (items, n, { cols = false } = {}) => { const mx = Math.max(1, ...items.map((i) => i.count)); return `<div class="bars${cols ? ' cols' : ''}">${items.map((i) => `<div class="br"><span class="bl">${esc(i.label ?? i.name)}${i.range ? `<small>${esc(i.range)}</small>` : ''}</span><span class="bt"><i style="width:${Math.round((i.count / mx) * 100)}%"></i></span><span class="bn"><b>${i.count}</b><small>${n ? Math.round((i.count / n) * 100) : 0}%</small></span></div>`).join('')}</div>`; };
  const lead = (items, n, what) => { const l = leader(items, n); return l ? `<p class="insight">${esc(what)}: <b>${esc(l.label)}</b> (${l.count} de ${n}, ${l.pct}%)${l.tie ? ' · empate com outros' : ''}</p>` : ''; };
  const draw = () => {
    const per = PER.find((p) => p[0] === st.per) || PER[0];
    const a = analyze(all, { speciesKey: st.sp || null, sinceMs: per[2] ? Date.now() - per[2] * 864e5 : null, spotsById });
    const n = a.n;
    $('#pp').innerHTML = !all.length ? empty('Sem capturas ainda', 'Registre suas capturas e os padrões aparecem aqui.')
      : !n ? empty('Nada neste filtro', 'Tente outro período ou espécie.')
      : `${a.confidence === 'low' ? `<p class="note warn">Só ${n} ${n === 1 ? 'captura' : 'capturas'} neste filtro. Com tão poucas, o que aparece é mais coincidência do que padrão. Com 30 ou mais fica mais confiável.</p>` : a.confidence === 'mid' ? `<p class="note">${n} capturas: já dá uma ideia, mas ainda é pouco para ter certeza.</p>` : ''}
      <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:12px"><span><b>${n}</b><small>Capturas</small></span><span><b>${a.speciesCount}</b><small>${a.speciesCount === 1 ? 'Espécie' : 'Espécies'}</small></span><span><b>${esc(a.totalKg ? kg(Math.round(a.totalKg * 100) / 100) : '—')}</b><small>Peso somado</small></span></div>
      ${a.records.weight || a.records.length ? `<div class="list" style="margin-top:12px">${a.records.weight ? `<a class="li" href="#/captura/${esc(a.records.weight.id)}"><span class="muted">Maior peso</span><b class="grow" style="text-align:right">${esc(kg(a.records.weight.value))} · ${esc(a.records.weight.name)}</b>›</a>` : ''}${a.records.length ? `<a class="li" href="#/captura/${esc(a.records.length.id)}"><span class="muted">Maior comprimento</span><b class="grow" style="text-align:right">${esc(cm(a.records.length.value))} · ${esc(a.records.length.name)}</b>›</a>` : ''}</div>` : ''}
      <div class="h2"><h2>Horário</h2></div><div class="card pad">${lead(a.slots, n, 'Mais capturas')}${bars(a.slots, n)}</div>
      <div class="h2"><h2>Dia da semana</h2></div><div class="card pad">${lead(a.weekdays, n, 'Mais capturas')}${bars(a.weekdays, n, { cols: true })}</div>
      <div class="h2"><h2>Mês</h2></div><div class="card pad">${lead(a.months, n, 'Mais capturas')}${bars(a.months.filter((m) => m.count), n)}</div>
      <div class="h2"><h2>Fase da lua</h2></div><div class="card pad">${bars(a.moon, n)}<p class="muted sm" style="margin:10px 0 0">Se a lua não fizesse diferença, cada fase ficaria perto de 25%.</p></div>
      ${a.baits.length ? `<div class="h2"><h2>Iscas</h2></div><div class="card pad">${bars(a.baits, n)}</div>` : ''}
      ${a.spots.length ? `<div class="h2"><h2>Pontos e locais</h2></div><div class="card pad">${bars(a.spots, n)}</div>` : ''}
      ${a.modalities.length ? `<div class="h2"><h2>Modalidade</h2></div><div class="card pad">${bars(a.modalities, n)}</div>` : ''}
      ${st.sp ? '' : `<div class="h2"><h2>Espécies</h2></div><div class="card pad">${bars(a.species, n)}</div>`}
      <p class="note" style="margin-top:16px">Isto mostra quando você <b>pescou e registrou</b>, não quando o peixe mais come. Se você pesca mais aos sábados de manhã, esse horário vai aparecer em destaque só por rotina. Use como pista, não como regra.</p>`;
    $$('[data-per]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.per === st.per)));
  };
  main.innerHTML = page('Seus padrões', `<div class="chips">${PER.map(([k, l]) => `<button class="chip" type="button" data-per="${k}" aria-pressed="${k === st.per}">${l}</button>`).join('')}</div>
    <label class="f" style="margin-top:12px"><span>Espécie</span><select id="spf" class="inp"><option value="">Todas</option>${opts.map((o) => `<option value="${esc(o.key)}">${esc(o.name)} (${o.count})</option>`).join('')}</select></label><div id="pp"></div>`, { back: '#/perfil' });
  $$('[data-per]').forEach((b) => (b.onclick = () => { st.per = b.dataset.per; store.set('tp.pp', st.per); draw(); }));
  $('#spf').onchange = (e) => { st.sp = e.target.value; draw(); };
  draw();
}

// ---------- Backup dos meus dados ----------
function backupSheet() {
  const el = sheet(`<h2>Baixar meus dados</h2><p class="muted">Cópia das suas capturas (com coordenadas), pontos, equipamentos, conquistas e grupos. As <b>fotos não vão no arquivo</b>, só os nomes delas. Guarde o arquivo em lugar seguro: ele tem seus pontos de pesca.</p>
    <div class="stack" style="margin-top:12px"><button class="btn full" type="button" id="bj">Backup completo (JSON)</button><button class="btn sec full" type="button" id="bc">Planilha de capturas (CSV)</button><button class="btn ghost full" type="button" data-close>Fechar</button></div><div class="err" role="status"></div>`);
  const run = (btn, mk) => (btn.onclick = async () => {
    btn.disabled = true; $('.err', el).textContent = '';
    try {
      const raw = await api.exportMine(S.uid);
      const [name, text, mime] = mk(raw);
      await saveFile(name, text, mime); toast('Arquivo gerado.'); closeSheet();
    } catch (e) { $('.err', el).textContent = friendly(e); btn.disabled = false; }
  });
  run($('#bj', el), (raw) => [`tribo-pesca-backup-${stamp()}.json`, buildBackup(raw), 'application/json']);
  run($('#bc', el), (raw) => [`tribo-pesca-capturas-${stamp()}.csv`, catchesCsv(raw.catches, { spotsById: Object.fromEntries(raw.spots.map((s) => [s.id, s])), groupsById: Object.fromEntries(raw.groups.filter((g) => g.group).map((g) => [g.group.id, g.group])) }), 'text/csv']);
}

// ---------- Cartão de captura ----------
async function cardSheet(c) {
  const el = sheet(`<h2>Cartão da captura</h2><div class="cardprev"><canvas id="cv" aria-label="Prévia do cartão"></canvas></div>
    <label class="check"><input type="checkbox" id="cplace"> Mostrar o local no cartão</label><p class="note" style="margin-top:4px">Fica desligado por padrão: muita gente guarda o pesqueiro em segredo. As coordenadas nunca aparecem.</p>
    <div class="err" role="status"></div><div class="stack" style="margin-top:12px"><button class="btn full" type="button" id="csh">Compartilhar</button><button class="btn sec full" type="button" id="cdl">Salvar imagem</button></div>`);
  const cv = $('#cv', el);
  const assets = {};
  const draw = () => drawCard(cv, { species: spName(c), weight_kg: c.weight_kg, length_cm: c.length_cm, caught_at: c.caught_at, username: S.profile?.username, place: c.location_name }, assets, { showPlace: $('#cplace', el).checked });
  draw();
  const bmp = async (blob) => { try { return await createImageBitmap(blob); } catch { return null; } };
  try { assets.logo = await bmp(await (await fetch('icon-192.png')).blob()); } catch {}
  const p = c.photos?.[0];
  if (p) { try { assets.photo = await bmp(await api.downloadFile('catch-photos', p.storage_path)); } catch {} }
  if (!$('#cv')) return;
  draw();
  $('#cplace', el).onchange = draw;
  const name = `tribo-pesca-${(spName(c) || 'captura').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}-${stamp()}.jpg`;
  const text = `${spName(c)}${c.weight_kg ? ' · ' + kg(c.weight_kg) : ''} · Tribo Pesca`;
  $('#csh', el).onclick = async () => { try { const r = await shareCard(cv, name, text); if (r === 'downloaded') toast('Imagem salva.'); } catch (e) { $('.err', el).textContent = friendly(e); } };
  $('#cdl', el).onclick = async () => { try { downloadCard(await cardBlob(cv), name); toast('Imagem salva.'); } catch (e) { $('.err', el).textContent = friendly(e); } };
}
async function viewSpecies() {
  const all = await api.species();
  const st = { q: '', f: 'all' };
  main.innerHTML = page('Catálogo de espécies', `<input id="q" class="inp" type="search" placeholder="Buscar por nome popular ou científico" aria-label="Buscar espécie"><div class="chips" style="margin:10px 0">${[['all', 'Todas'], ['native', 'Nativas'], ['exotic', 'Exóticas']].map(([k, l]) => `<button class="chip" type="button" data-f="${k}" aria-pressed="${k === 'all'}">${l}</button>`).join('')}</div><div id="l"></div><p class="note">Conteúdo inicial com fontes em cada ficha. Consulte sempre as regras de pesca do seu estado.</p>`, { back: '#/perfil' });
  const draw = () => {
    const q = norm(st.q);
    const list = all.filter((s) => (st.f === 'all' || (st.f === 'native' ? s.is_native : !s.is_native)) && (!q || [s.common_name, s.scientific_name, s.family, ...(s.other_names || [])].some((v) => norm(v).includes(q))));
    $('#l').innerHTML = list.length ? `<div class="list">${list.map((s) => `<a class="li" href="#/especie/${esc(s.id)}">${s.photo_path ? `<img class="av sq" src="${esc(api.publicUrl('species', s.photo_path))}" alt="">` : `<span class="av sq ini">${fish(18)}</span>`}<span class="grow"><b>${esc(s.common_name)}</b><i class="muted db">${esc(s.scientific_name)}</i></span>${s.is_native ? '' : '<span class="tag gold">Exótica</span>'}</a>`).join('')}</div>` : empty('Nenhuma espécie encontrada');
  };
  $('#q').oninput = (e) => { st.q = e.target.value; draw(); };
  $$('[data-f]').forEach((b) => (b.onclick = () => { st.f = b.dataset.f; $$('[data-f]').forEach((x) => x.setAttribute('aria-pressed', x === b)); draw(); }));
  draw();
}
async function viewSpeciesOne(id) {
  const s = (await api.species()).find((x) => x.id === id);
  if (!s) { main.innerHTML = page('Espécie', errBox('Espécie não encontrada.'), { back: '#/especies' }); return; }
  const sec = (t, v) => (v ? `<div class="h2"><h2>${t}</h2></div><p>${esc(v)}</p>` : '');
  main.innerHTML = page(s.common_name, `${s.photo_path ? `<img src="${esc(api.publicUrl('species', s.photo_path))}" alt="" style="width:100%;border-radius:16px">${s.photo_credit ? `<p class="note">Foto: ${esc(s.photo_credit)}</p>` : ''}` : ''}
    <p><i>${esc(s.scientific_name)}</i>${s.family ? ' · ' + esc(s.family) : ''}</p><p><span class="tag ${s.is_native ? 'sky' : 'gold'}">${s.is_native ? 'Nativa do Brasil' : 'Espécie exótica'}</span> ${(s.other_names || []).map((o) => `<span class="tag">${esc(o)}</span>`).join(' ')}</p>
    ${sec('Habitat', s.habitat)}${sec('Alimentação', s.diet)}${sec('Características', s.characteristics)}${sec('Comportamento', s.behavior)}${sec('Técnicas de pesca', s.fishing_techniques)}
    ${s.recommended_baits?.length ? `<div class="h2"><h2>Iscas recomendadas</h2></div><div class="row">${s.recommended_baits.map((b) => `<span class="tag sky">${esc(b)}</span>`).join('')}</div>` : ''}
    ${s.source_refs?.length ? `<div class="h2"><h2>Fontes</h2></div>${s.source_refs.map((r) => `<p class="muted sm">• ${esc(r)}</p>`).join('')}` : ''}`, { back: '#/especies' });
}

boot();
