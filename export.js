// Exportação dos dados (backup). CSV em formato que o Excel e o Google Planilhas em português abrem direto.
const pad = (n) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dt = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? ['', ''] : [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`]; };
// número de verdade (não texto): a vírgula decimal é aplicada em csvCell, e negativos (coordenadas) não são tratados como fórmula
const dec = (v) => { if (v == null || v === '') return ''; const n = Number(v); return Number.isFinite(n) ? n : ''; };

/** Escapa uma célula. Texto que começa com = + - @ vira texto (evita fórmula executada na planilha). */
export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export const toCsv = (header, rows) => '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

// PostgREST devolve a relação 1:1 como objeto, mas por segurança aceitamos lista de um item também
const locOf = (c) => (Array.isArray(c.location) ? c.location[0] : c.location) || null;
const speciesOf = (c) => c.species?.common_name || c.species_custom || '';
export function catchesCsv(catches, { spotsById = {}, groupsById = {} } = {}) {
  const header = ['Data', 'Hora', 'Espécie', 'Peso (kg)', 'Comprimento (cm)', 'Isca', 'Modalidade', 'Ponto', 'Local', 'Latitude', 'Longitude', 'Visibilidade', 'Grupo', 'Observações', 'Fora do ranking'];
  const rows = (catches || []).map((c) => {
    const [d, h] = dt(c.caught_at);
    return [d, h, speciesOf(c), dec(c.weight_kg), dec(c.length_cm), c.bait || '', c.modality || '', spotsById[c.spot_id]?.name || '', c.location_name || '',
      dec(locOf(c)?.latitude), dec(locOf(c)?.longitude), c.visibility === 'group' ? 'Grupo' : 'Privada', groupsById[c.group_id]?.name || '', c.notes || '', c.disqualified ? 'Sim' : ''];
  });
  return toCsv(header, rows);
}

/** Baixa um arquivo gerado no aparelho. No iPhone, abre a folha de compartilhar quando o navegador suporta. */
export async function saveFile(name, text, mime) {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  try {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|iPod/.test(navigator.userAgent)) { await navigator.share({ files: [file] }); return 'shared'; }
  } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

/** Monta o JSON do backup pessoal a partir do que a API devolveu. */
export function buildBackup(raw, version = 1) {
  const { profile, catches, spots, equipment, achievements, groups } = raw;
  return JSON.stringify({
    app: 'Tribo Pesca', formato: version, exportado_em: new Date().toISOString(),
    aviso: 'Contém suas capturas, coordenadas e pontos. Guarde com cuidado. As fotos não estão no arquivo, só os nomes delas no armazenamento.',
    perfil: profile ? { usuario: profile.username, nome: profile.full_name, sobre: profile.bio } : null,
    capturas: (catches || []).map((c) => ({
      id: c.id, data: c.caught_at, especie: speciesOf(c), especie_cientifica: c.species?.scientific_name || null, peso_kg: c.weight_kg ?? null, comprimento_cm: c.length_cm ?? null,
      isca: c.bait || null, modalidade: c.modality || null, ponto_id: c.spot_id || null, local: c.location_name || null,
      coordenadas: locOf(c) ? { latitude: locOf(c).latitude, longitude: locOf(c).longitude, compartilhada_com_grupo: !!locOf(c).share_with_group } : null,
      visibilidade: c.visibility, grupo_id: c.group_id || null, observacoes: c.notes || null, fora_do_ranking: !!c.disqualified,
      fotos: (c.photos || []).sort((a, b) => a.position - b.position).map((p) => p.storage_path), equipamentos: (c.equip || []).map((e) => e.equipment_id),
    })),
    pontos: (spots || []).map((s) => ({ id: s.id, nome: s.name, latitude: s.latitude, longitude: s.longitude, observacoes: s.notes || null, visibilidade: s.visibility, grupo_id: s.group_id || null })),
    equipamentos: (equipment || []).map((e) => ({ id: e.id, categoria: e.category, nome: e.name, marca: e.brand || null, modelo: e.model || null, observacoes: e.notes || null })),
    conquistas: (achievements || []).map((a) => ({ id: a.achievement_id, titulo: a.achievement?.title || null, em: a.earned_at })),
    grupos: (groups || []).map((g) => ({ id: g.group?.id || null, nome: g.group?.name || null, papel: g.role, situacao: g.status, entrou_em: g.joined_at })),
  }, null, 2);
}

/** JSON do backup de um grupo (para dono/admin). Não inclui códigos de convite. */
export function buildGroupBackup(raw, version = 1) {
  const { group, members, catches, posts, competitions } = raw;
  return JSON.stringify({
    app: 'Tribo Pesca', formato: version, exportado_em: new Date().toISOString(),
    aviso: 'Contém só o que é visível ao grupo. Coordenadas privadas e fotos não estão no arquivo.',
    grupo: group ? { id: group.id, nome: group.name, descricao: group.description || null, criado_em: group.created_at } : null,
    integrantes: (members || []).map((m) => ({ usuario: m.profile?.username || null, nome: m.profile?.full_name || null, papel: m.role, situacao: m.status, entrou_em: m.joined_at })),
    capturas: (catches || []).map((c) => ({ id: c.id, usuario: c.owner?.username || null, data: c.caught_at, especie: speciesOf(c), peso_kg: c.weight_kg ?? null, comprimento_cm: c.length_cm ?? null, isca: c.bait || null, modalidade: c.modality || null, local: c.location_name || null, fora_do_ranking: !!c.disqualified })),
    publicacoes: (posts || []).map((p) => ({ id: p.id, usuario: p.author?.username || p.username || null, em: p.created_at, texto: p.caption || null, captura_id: p.catch_id || null })),
    desafios: (competitions || []).map((c) => ({ id: c.id, titulo: c.title, descricao: c.description || null, metrica: c.metric, inicio: c.starts_at, fim: c.ends_at })),
  }, null, 2);
}
export function groupCatchesCsv(catches) {
  const header = ['Data', 'Hora', 'Usuário', 'Espécie', 'Peso (kg)', 'Comprimento (cm)', 'Isca', 'Modalidade', 'Local', 'Fora do ranking'];
  return toCsv(header, (catches || []).map((c) => { const [d, h] = dt(c.caught_at); return [d, h, c.owner?.username || '', speciesOf(c), dec(c.weight_kg), dec(c.length_cm), c.bait || '', c.modality || '', c.location_name || '', c.disqualified ? 'Sim' : '']; }));
}
