// Padrões de pesca: estatística descritiva das capturas do próprio usuário. Roda no aparelho, sem rede.
// Só descreve o que aconteceu (quando, com que isca, em que lua). Não prevê nada.
import { moonPhase } from './astro.js';

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const SLOTS = [['Madrugada', '0h–5h', 0, 5], ['Amanhecer', '5h–9h', 5, 9], ['Dia', '9h–16h', 9, 16], ['Entardecer', '16h–19h', 16, 19], ['Noite', '19h–24h', 19, 24]];
const MOON = ['Lua nova', 'Lua crescente', 'Lua cheia', 'Lua minguante'];

export const speciesKey = (c) => (c.species_id ? 'id:' + c.species_id : 'x:' + norm(c.species_custom));
export const speciesName = (c) => c.species?.common_name || c.species_custom || 'Sem nome';
const num = (v) => (v == null || v === '' ? null : Number(v));
const bump = (m, key, name, w) => {
  const r = m.get(key) || { name, count: 0, kg: 0, kgN: 0, best: null, vars: new Map() };
  r.count++; r.vars.set(name, (r.vars.get(name) || 0) + 1); // grafias diferentes do mesmo item: mostra a mais usada
  r.name = [...r.vars.entries()].sort((a, b) => b[1] - a[1] || (/^\p{Lu}/u.test(b[0]) - /^\p{Lu}/u.test(a[0])))[0][0];
  if (w != null && Number.isFinite(w)) { r.kg += w; r.kgN++; r.best = r.best == null ? w : Math.max(r.best, w); }
  m.set(key, r);
};
const top = (m, n) => [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')).slice(0, n)
  .map((r) => ({ name: r.name, count: r.count, avg: r.kgN ? r.kg / r.kgN : null, best: r.best }));

/** Quarto da lua (0 nova, 1 crescente, 2 cheia, 3 minguante) a partir da fase 0..1. */
export const moonQuarter = (phase) => Math.floor(((phase + 0.125) % 1) / 0.25);

/**
 * catches: lista de capturas (caught_at, species_id/species_custom/species, weight_kg, length_cm, bait, modality, spot_id, location_name)
 * opts: { speciesKey, sinceMs, spotsById }
 */
export function analyze(catches, opts = {}) {
  const spotsById = opts.spotsById || {};
  const list = (catches || []).filter((c) => {
    const t = Date.parse(c.caught_at);
    if (!Number.isFinite(t)) return false;
    if (opts.sinceMs && t < opts.sinceMs) return false;
    if (opts.speciesKey && speciesKey(c) !== opts.speciesKey) return false;
    return true;
  });
  const slots = SLOTS.map(([label, range]) => ({ label, range, count: 0 }));
  const weekdays = WD.map((label) => ({ label, count: 0 }));
  const months = MO.map((label) => ({ label, count: 0 }));
  const moon = MOON.map((label) => ({ label, count: 0 }));
  const sp = new Map(), bait = new Map(), spot = new Map(), mod = new Map();
  let totalKg = 0, first = null, last = null, rW = null, rL = null;
  for (const c of list) {
    const t = Date.parse(c.caught_at), d = new Date(t), h = d.getHours();
    slots[SLOTS.findIndex(([, , a, b]) => h >= a && h < b)].count++;
    weekdays[d.getDay()].count++; months[d.getMonth()].count++;
    moon[moonQuarter(moonPhase(t).phase)].count++;
    const w = num(c.weight_kg), l = num(c.length_cm);
    bump(sp, speciesKey(c), speciesName(c), w);
    if (c.bait && norm(c.bait)) bump(bait, norm(c.bait), String(c.bait).trim(), w);
    const sName = (c.spot_id && spotsById[c.spot_id]?.name) || (c.location_name && String(c.location_name).trim()) || null;
    if (sName) bump(spot, norm(sName), sName, w);
    if (c.modality && norm(c.modality)) bump(mod, norm(c.modality), String(c.modality).trim(), w);
    if (w != null && Number.isFinite(w)) { totalKg += w; if (!rW || w > rW.value) rW = { value: w, name: speciesName(c), at: c.caught_at, id: c.id }; }
    if (l != null && Number.isFinite(l) && (!rL || l > rL.value)) rL = { value: l, name: speciesName(c), at: c.caught_at, id: c.id };
    if (first == null || t < first) first = t; if (last == null || t > last) last = t;
  }
  const n = list.length;
  return { n, speciesCount: sp.size, totalKg, first, last, records: { weight: rW, length: rL },
    species: top(sp, 6), baits: top(bait, 6), spots: top(spot, 6), modalities: top(mod, 6), slots, weekdays, months, moon,
    confidence: n < 10 ? 'low' : n < 30 ? 'mid' : 'ok' };
}

/** Lista de espécies (para o filtro), da mais capturada à menos. */
export function speciesOptions(catches) {
  const m = new Map();
  for (const c of catches || []) bump(m, speciesKey(c), speciesName(c), null);
  return [...m.entries()].map(([key, r]) => ({ key, name: r.name, count: r.count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Maior item de uma série, só se houver amostra mínima. Devolve { label, count, pct } ou null. */
export function leader(items, n, min = 5) {
  if (n < min) return null;
  const best = [...items].sort((a, b) => b.count - a.count)[0];
  if (!best || !best.count) return null;
  const tie = items.filter((x) => x.count === best.count).length > 1;
  return { label: best.label ?? best.name, count: best.count, pct: Math.round((best.count / n) * 100), tie };
}
