// Tribo Pesca — camada de dados. Único arquivo que conversa com o Supabase.
// Toda autorização real acontece no banco (RLS + funções), não aqui.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.98.0/+esm';
import { pressureTrend } from './astro.js';

const userErr = (m) => Object.assign(new Error(m), { user: true });
const cfg = window.TRIBO_CONFIG || {};
export const configured = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && !cfg.supabaseUrl.includes('SEU-PROJETO'));

export const sb = configured
  ? createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } })
  : null;

const unwrap = ({ data, error }) => { if (error) throw error; return data; };
const one = (d) => (Array.isArray(d) ? d[0] ?? null : d);
const baseUrl = () => location.origin + location.pathname;

// ---------- Imagens ----------
export async function compress(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * r); c.height = Math.round(bmp.height * r);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || file), 'image/jpeg', 0.8));
  } catch { return file; }
}
export const newName = () => `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;

/** Envia ao Storage. "Já existe" conta como sucesso (reenvio da fila offline). */
export async function upload(bucket, path, blob, { upsert = false } = {}) {
  const { error } = await sb.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg', upsert });
  if (error && !(!upsert && /exists|duplicate/i.test(error.message))) throw error;
  return path;
}
export async function removeFiles(bucket, paths) { if (paths?.length) await sb.storage.from(bucket).remove(paths); }

const PUBLIC = ['avatars', 'group-covers', 'species', 'highlights'];
const signed = new Map();
export function publicUrl(bucket, path) { return path ? sb.storage.from(bucket).getPublicUrl(path).data.publicUrl : null; }
/** URLs temporárias para arquivos privados (com cache de 1 hora). */
export async function urls(bucket, paths) {
  const out = {}; const missing = [];
  for (const p of paths.filter(Boolean)) {
    if (PUBLIC.includes(bucket)) { out[p] = publicUrl(bucket, p); continue; }
    const c = signed.get(bucket + '/' + p);
    if (c && c.exp > Date.now() + 60e3) out[p] = c.url; else missing.push(p);
  }
  if (missing.length) {
    const data = unwrap(await sb.storage.from(bucket).createSignedUrls(missing, 3600));
    for (const it of data || []) if (it.signedUrl) { out[it.path] = it.signedUrl; signed.set(bucket + '/' + it.path, { url: it.signedUrl, exp: Date.now() + 3600e3 }); }
  }
  return out;
}

// ---------- Conta ----------
export const getSession = async () => unwrap(await sb.auth.getSession()).session;
export const onAuth = (cb) => sb.auth.onAuthStateChange((ev, s) => cb(ev, s));
export async function signIn(email, password) { unwrap(await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })); }
export async function signUp({ email, password, username, fullName }) {
  const avail = await sb.rpc('username_available', { p_username: username });
  if (!avail.error && avail.data === false) throw userErr('Este nome de usuário já está em uso.');
  const d = unwrap(await sb.auth.signUp({ email: email.trim().toLowerCase(), password, options: { data: { username, full_name: fullName }, emailRedirectTo: baseUrl() } }));
  return { needsConfirmation: !d.session };
}
export async function resetPassword(email) { unwrap(await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: baseUrl() })); }
export async function updatePassword(password) { unwrap(await sb.auth.updateUser({ password })); }
export async function signOut() { await sb.auth.signOut(); }
export async function deleteAccount() {
  const { data, error } = await sb.functions.invoke('delete-account', { method: 'POST' });
  if (error) { const body = await error.context?.json?.().catch(() => null); throw new Error(body?.error || 'A exclusão de conta ainda não foi ativada no servidor (veja o LEIA-ME).'); }
  if (data?.error) throw new Error(data.error);
  await sb.auth.signOut();
}

// ---------- Perfis ----------
export const getProfile = async (id) => unwrap(await sb.from('profiles').select('*').eq('id', id).maybeSingle());
export async function updateProfile(id, patch) { unwrap(await sb.from('profiles').update(patch).eq('id', id)); }
export async function setAvatar(id, file, prev) {
  const path = await upload('avatars', `${id}/${newName()}`, await compress(file, 600));
  await updateProfile(id, { avatar_path: path });
  if (prev) removeFiles('avatars', [prev]).catch(() => {});
  return path;
}
export async function removeAvatar(id, prev) {
  await updateProfile(id, { avatar_path: null });
  if (prev) removeFiles('avatars', [prev]).catch(() => {});
}
export async function profilesByIds(ids) {
  const u = [...new Set(ids.filter(Boolean))]; if (!u.length) return {};
  const d = unwrap(await sb.from('profiles').select('id, username, full_name, avatar_path, bio, created_at').in('id', u));
  return Object.fromEntries(d.map((p) => [p.id, p]));
}

// ---------- Grupos ----------
export async function myGroups(uid) {
  const d = unwrap(await sb.from('group_members').select('role, status, group:groups(*)').eq('user_id', uid).order('joined_at'));
  return d.filter((r) => r.group).map((r) => ({ ...r.group, my_role: r.role, my_status: r.status }));
}
export const getGroup = async (id) => unwrap(await sb.from('groups').select('*').eq('id', id).maybeSingle());
export async function createGroup(uid, { name, description, requireApproval, cover }) {
  const g = unwrap(await sb.from('groups').insert({ name: name.trim(), description: description?.trim() || null, owner_id: uid, require_approval: requireApproval }).select().single());
  if (cover) { const path = await upload('group-covers', `${g.id}/${newName()}`, await compress(cover)); unwrap(await sb.from('groups').update({ cover_path: path }).eq('id', g.id)); g.cover_path = path; }
  return g;
}
export async function updateGroup(id, patch) { unwrap(await sb.from('groups').update(patch).eq('id', id)); }
export async function setGroupCover(g, file) {
  const path = await upload('group-covers', `${g.id}/${newName()}`, await compress(file));
  await updateGroup(g.id, { cover_path: path });
  if (g.cover_path) removeFiles('group-covers', [g.cover_path]).catch(() => {});
  return path;
}
export async function deleteGroup(id) { unwrap(await sb.from('groups').delete().eq('id', id)); }
export const userGroups = async (uid) => unwrap(await sb.from('group_members').select('role, group:groups(id, name)').eq('user_id', uid).eq('status', 'active'));
export const members = async (gid) => unwrap(await sb.from('group_members').select('*, profile:profiles(id, username, full_name, avatar_path, bio, created_at)').eq('group_id', gid).order('joined_at'));
const rpc = async (fn, args) => unwrap(await sb.rpc(fn, args));
export const approveMember = (g, u) => rpc('approve_member', { p_group: g, p_user: u });
export const removeMember = (g, u) => rpc('remove_member', { p_group: g, p_user: u });
export const setRole = (g, u, role) => rpc('set_member_role', { p_group: g, p_user: u, p_role: role });
export const transferOwnership = (g, u) => rpc('transfer_ownership', { p_group: g, p_new_owner: u });
export const leaveGroup = (g) => rpc('leave_group', { p_group: g });
export async function createInvite(gid, uid, days = 7) {
  return unwrap(await sb.from('group_invites').insert({ group_id: gid, created_by: uid, expires_at: days ? new Date(Date.now() + days * 864e5).toISOString() : null }).select().single());
}
export const invites = async (gid) => unwrap(await sb.from('group_invites').select('*').eq('group_id', gid).eq('revoked', false).order('created_at', { ascending: false }));
export async function revokeInvite(id) { unwrap(await sb.from('group_invites').update({ revoked: true }).eq('id', id)); }
export const previewInvite = async (code) => one(await rpc('preview_invite', { p_code: code }));
export const joinGroup = async (code) => one(await rpc('join_group', { p_code: code }));
export const inviteLink = (code) => `${baseUrl()}#/entrar/${code}`;
export const activity = async (gid) => unwrap(await sb.from('group_activity').select('*, actor:profiles(id, username, full_name, avatar_path)').eq('group_id', gid).order('created_at', { ascending: false }).limit(50));

// ---------- Capturas ----------
const CATCH = 'id, client_id, owner_id, group_id, visibility, species_id, species_custom, weight_kg, length_cm, caught_at, spot_id, location_name, bait, modality, notes, disqualified, disqualified_reason, created_at, species:species(id, common_name, scientific_name, slug), photos:catch_photos(id, storage_path, position), owner:profiles(id, username, full_name, avatar_path)';
export const myCatches = async (uid, limit = 200) => unwrap(await sb.from('catches').select(CATCH).eq('owner_id', uid).order('caught_at', { ascending: false }).limit(limit));
// ---------- Backup / cartão ----------
/** Baixa uma foto privada como arquivo (não depende de CORS, ao contrário de desenhar a URL assinada no canvas). */
export async function downloadFile(bucket, path) { const { data, error } = await sb.storage.from(bucket).download(path); if (error) throw error; return data; }
/** Tudo que é seu: capturas (com coordenadas e fotos), pontos, equipamentos, conquistas e grupos. */
export async function exportMine(uid) {
  const [profile, catches, spots, equipment, achievements, groups] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).maybeSingle(),
    sb.from('catches').select('*, species:species(common_name, scientific_name), location:catch_locations(latitude, longitude, share_with_group), photos:catch_photos(storage_path, position), equip:catch_equipment(equipment_id)').eq('owner_id', uid).order('caught_at', { ascending: false }).limit(5000),
    sb.from('fishing_spots').select('*').eq('owner_id', uid),
    sb.from('equipment').select('*').eq('owner_id', uid),
    sb.from('user_achievements').select('achievement_id, earned_at, achievement:achievements(title)').eq('user_id', uid),
    sb.from('group_members').select('role, status, joined_at, group:groups(id, name)').eq('user_id', uid),
  ]);
  const ok = (r) => unwrap(r);
  return { profile: ok(profile), catches: ok(catches), spots: ok(spots), equipment: ok(equipment), achievements: ok(achievements), groups: ok(groups) };
}
/** O que o grupo enxerga (para dono/admin). Convites e coordenadas privadas ficam de fora. */
export async function exportGroup(gid) {
  const [group, members, catches, posts, competitions] = await Promise.all([
    sb.from('groups').select('*').eq('id', gid).maybeSingle(),
    sb.from('group_members').select('role, status, joined_at, profile:profiles(username, full_name)').eq('group_id', gid),
    sb.from('catches').select('id, caught_at, species_custom, weight_kg, length_cm, bait, modality, location_name, disqualified, species:species(common_name), owner:profiles(username)').eq('group_id', gid).eq('visibility', 'group').order('caught_at', { ascending: false }).limit(5000),
    sb.from('post_feed').select('*').eq('group_id', gid).order('created_at', { ascending: false }).limit(5000),
    sb.from('competitions').select('*').eq('group_id', gid),
  ]);
  return { group: unwrap(group), members: unwrap(members), catches: unwrap(catches), posts: unwrap(posts), competitions: unwrap(competitions) };
}
export const groupCatches = async (gid, limit = 60) => unwrap(await sb.from('catches').select(CATCH).eq('group_id', gid).eq('visibility', 'group').order('caught_at', { ascending: false }).limit(limit));
export async function getCatch(id) {
  const r = unwrap(await sb.from('catches').select(`${CATCH}, location:catch_locations(*), catch_equipment(equipment:equipment(*))`).eq('id', id).maybeSingle());
  if (!r) return null;
  return { ...r, location: one(r.location), equipment: (r.catch_equipment || []).map((x) => x.equipment).filter(Boolean), photos: [...(r.photos || [])].sort((a, b) => a.position - b.position) };
}
/** Grava de forma idempotente: pode ser repetida após queda de conexão sem duplicar. */
export async function pushCatch(uid, input, extras, blobs) {
  unwrap(await sb.from('catches').upsert({ ...input, owner_id: uid }, { onConflict: 'owner_id,client_id', ignoreDuplicates: true }));
  const { id } = unwrap(await sb.from('catches').select('id').eq('owner_id', uid).eq('client_id', input.client_id).single());
  if (extras.location) unwrap(await sb.from('catch_locations').upsert({ catch_id: id, ...extras.location }));
  if (extras.equipment_ids?.length) unwrap(await sb.from('catch_equipment').upsert(extras.equipment_ids.map((e) => ({ catch_id: id, equipment_id: e })), { onConflict: 'catch_id,equipment_id', ignoreDuplicates: true }));
  for (let i = 0; i < blobs.length; i++) {
    const path = `${uid}/${input.client_id}/${i}.jpg`;
    await upload('catch-photos', path, blobs[i]);
    unwrap(await sb.from('catch_photos').upsert({ catch_id: id, owner_id: uid, storage_path: path, position: i }, { onConflict: 'storage_path', ignoreDuplicates: true }));
  }
  return id;
}
export const catchIdByClient = async (uid, cid) => unwrap(await sb.from('catches').select('id').eq('owner_id', uid).eq('client_id', cid).maybeSingle())?.id ?? null;
export async function updateCatch(c, uid, input, extras, newFiles) {
  unwrap(await sb.from('catches').update(input).eq('id', c.id));
  if (extras.location) unwrap(await sb.from('catch_locations').upsert({ catch_id: c.id, ...extras.location }));
  else await sb.from('catch_locations').delete().eq('catch_id', c.id);
  await sb.from('catch_equipment').delete().eq('catch_id', c.id);
  if (extras.equipment_ids.length) unwrap(await sb.from('catch_equipment').insert(extras.equipment_ids.map((e) => ({ catch_id: c.id, equipment_id: e }))));
  let pos = c.photos?.length || 0;
  for (const f of newFiles) {
    const path = `${uid}/${c.client_id}/${newName()}`;
    await upload('catch-photos', path, await compress(f));
    unwrap(await sb.from('catch_photos').insert({ catch_id: c.id, owner_id: uid, storage_path: path, position: pos++ }));
  }
}
export async function deleteCatchPhoto(p) { unwrap(await sb.from('catch_photos').delete().eq('id', p.id)); removeFiles('catch-photos', [p.storage_path]).catch(() => {}); }
export async function deleteCatch(c) { unwrap(await sb.from('catches').delete().eq('id', c.id)); removeFiles('catch-photos', (c.photos || []).map((p) => p.storage_path)).catch(() => {}); }
export const disqualify = (id, on, reason) => rpc('set_catch_disqualified', { p_catch: id, p_disqualified: on, p_reason: reason || null });
export const weekly = async () => one(await rpc('my_weekly_summary', {})) || {};

// ---------- Mural ----------
export async function posts(gid, before) {
  let q = sb.from('post_feed').select('*').eq('group_id', gid).order('created_at', { ascending: false }).limit(20);
  if (before) q = q.lt('created_at', before);
  return unwrap(await q);
}
export const getPost = async (id) => unwrap(await sb.from('post_feed').select('*').eq('id', id).maybeSingle());
export async function createPost(gid, uid, caption, files, catchId) {
  const paths = [];
  try {
    for (const f of files) paths.push(await upload('post-photos', `${gid}/${uid}/${newName()}`, await compress(f)));
    unwrap(await sb.from('posts').insert({ group_id: gid, author_id: uid, caption: caption || null, image_paths: paths, catch_id: catchId || null }));
  } catch (e) { removeFiles('post-photos', paths).catch(() => {}); throw e; }
}
export async function deletePost(p) { unwrap(await sb.from('posts').delete().eq('id', p.id)); removeFiles('post-photos', p.image_paths).catch(() => {}); }
export async function toggleLike(pid, uid, liked) {
  const r = liked ? await sb.from('likes').delete().eq('post_id', pid).eq('user_id', uid) : await sb.from('likes').insert({ post_id: pid, user_id: uid });
  if (r.error && !/duplicate/i.test(r.error.message)) throw r.error;
}
export const comments = async (pid) => unwrap(await sb.from('comments').select('*').eq('post_id', pid).order('created_at'));
export async function addComment(pid, uid, body) { unwrap(await sb.from('comments').insert({ post_id: pid, author_id: uid, body })); }
export async function deleteComment(id) { unwrap(await sb.from('comments').delete().eq('id', id)); }

// ---------- Pontos ----------
export const spots = async () => unwrap(await sb.from('fishing_spots').select('*').order('created_at', { ascending: false }));
export async function saveSpot(uid, input, files, existing) {
  const row = { ...input, group_id: input.visibility === 'group' ? input.group_id : null };
  const s = existing
    ? unwrap(await sb.from('fishing_spots').update(row).eq('id', existing.id).select().single())
    : unwrap(await sb.from('fishing_spots').insert({ ...row, owner_id: uid }).select().single());
  if (files.length) {
    const paths = [];
    for (const f of files) paths.push(await upload('spot-photos', `${uid}/${s.id}/${newName()}`, await compress(f)));
    unwrap(await sb.from('fishing_spots').update({ photo_paths: [...s.photo_paths, ...paths] }).eq('id', s.id));
  }
  return s;
}
export async function removeSpotPhoto(s, path) { unwrap(await sb.from('fishing_spots').update({ photo_paths: s.photo_paths.filter((p) => p !== path) }).eq('id', s.id)); removeFiles('spot-photos', [path]).catch(() => {}); }
export async function deleteSpot(s) { unwrap(await sb.from('fishing_spots').delete().eq('id', s.id)); removeFiles('spot-photos', s.photo_paths).catch(() => {}); }

// ---------- Catálogo, equipamentos, rankings, conquistas ----------
let speciesCache = null;
export const species = async () => (speciesCache ??= unwrap(await sb.from('species').select('*').order('common_name')));
export const equipment = async (uid) => unwrap(await sb.from('equipment').select('*').eq('owner_id', uid).order('category').order('name'));
export async function saveEquipment(uid, input, file, existing) {
  let photo_path = existing?.photo_path || null;
  if (file) { photo_path = await upload('catch-photos', `${uid}/equipment/${newName()}`, await compress(file, 1000)); if (existing?.photo_path) removeFiles('catch-photos', [existing.photo_path]).catch(() => {}); }
  const row = { ...input, photo_path };
  unwrap(existing ? await sb.from('equipment').update(row).eq('id', existing.id) : await sb.from('equipment').insert({ ...row, owner_id: uid }));
}
export async function deleteEquipment(e) { unwrap(await sb.from('equipment').delete().eq('id', e.id)); if (e.photo_path) removeFiles('catch-photos', [e.photo_path]).catch(() => {}); }
export const ranking = (gid, metric, from) => rpc('group_ranking', { p_group: gid, p_metric: metric, p_from: from ? from.toISOString() : null, p_to: null });
export const topSpecies = (gid, from) => rpc('group_top_species', { p_group: gid, p_from: from ? from.toISOString() : null, p_to: null });
export const competitions = async (gid) => unwrap(await sb.from('competitions').select('*').eq('group_id', gid).order('ends_at', { ascending: false }));
export async function createCompetition(row) { return unwrap(await sb.from('competitions').insert(row).select('id').single()).id; }
export const getCompetition = async (id) => unwrap(await sb.from('competitions').select('*, species:species(common_name)').eq('id', id).maybeSingle());
export async function deleteCompetition(id) { unwrap(await sb.from('competitions').delete().eq('id', id)); }
export const competitionRanking = (id) => rpc('competition_ranking', { p_competition: id });
// Conquistas ganhas cuja animação ainda não foi mostrada (concedidas pelo servidor).
export async function pendingAchievements(uid) {
  const r = await sb.from('user_achievements').select('achievement_id, earned_at, achievements(id, title, description, icon, tier, points, secret, category)').eq('user_id', uid).is('notified_at', null).order('earned_at');
  return unwrap(r).map((u) => u.achievements).filter(Boolean);
}
export async function markNotified(ids) { unwrap(await sb.rpc('mark_achievements_notified', { p_ids: ids })); }
export async function achievements(uid) {
  const [all, mine] = await Promise.all([sb.from('achievements').select('*').order('sort_order'), sb.from('user_achievements').select('achievement_id, earned_at').eq('user_id', uid)]);
  return { all: unwrap(all), earned: Object.fromEntries(unwrap(mine).map((u) => [u.achievement_id, u.earned_at])) };
}

// ---------- Clima (Open-Meteo, sem chave) ----------
const wcache = new Map();
export async function weather(lat, lng) {
  const k = `${lat.toFixed(2)},${lng.toFixed(2)}`; const hit = wcache.get(k);
  if (hit && Date.now() - hit.fetched < 15 * 60e3) return hit;
  const q = new URLSearchParams({ latitude: lat.toFixed(4), longitude: lng.toFixed(4), current: 'temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,weather_code,precipitation,cloud_cover,relative_humidity_2m', hourly: 'precipitation_probability,pressure_msl', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset', timezone: 'auto', forecast_days: '5', past_hours: '6', wind_speed_unit: 'kmh' });
  const res = await fetch('https://api.open-meteo.com/v1/forecast?' + q);
  if (!res.ok) throw userErr('Previsão indisponível no momento.');
  const j = await res.json();
  const hk = String(j.current.time).slice(0, 13);
  const idx = j.hourly.time.findIndex((t) => t.startsWith(hk));
  const r = { temp: j.current.temperature_2m, feels: j.current.apparent_temperature, wind: j.current.wind_speed_10m, windDir: j.current.wind_direction_10m, code: j.current.weather_code, precip: j.current.precipitation, cloud: j.current.cloud_cover, hum: j.current.relative_humidity_2m, rain: idx >= 0 ? j.hourly.precipitation_probability[idx] : null, time: j.current.time, sunrise: j.daily.sunrise?.[0] ?? null, sunset: j.daily.sunset?.[0] ?? null, press: pressureTrend(j.hourly.pressure_msl, idx),
    days: j.daily.time.map((d, i) => ({ date: d, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], rain: j.daily.precipitation_probability_max[i] })), fetched: Date.now() };
  wcache.set(k, r);
  return r;
}
