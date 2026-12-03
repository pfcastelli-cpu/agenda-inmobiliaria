// Asambleas: fechas de citación (primera y segunda convocatoria), correos del edificio y alertas. El cuadro de citación guarda en agenda_casos.datos.

const hoyBogota = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const iso = (a, m, d) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Segunda convocatoria: la guardada en el caso; si no, la que esté escrita en la nota («2.ª convocatoria 2/12 18:00»). */
export function segundaConvocatoria(c) {
  const d = c.datos || {};
  if (d.segunda_fecha) return { fecha: d.segunda_fecha, hora: d.segunda_hora || '' };
  if (d.segunda_fecha === '') return null; // borrada a propósito
  const m = String(d.nota || '').match(/(?:2\.?\s*[ªaº]\.?|segunda)\s*convocatoria\D{0,12}?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\D{0,8}?(\d{1,2}:\d{2}))?/i);
  if (!m) return null;
  const base = String(d.fecha_asamblea || hoyBogota());
  let f = iso(m[3] || base.slice(0, 4), +m[2], +m[1]);
  if (!m[3] && f < base) f = iso(+base.slice(0, 4) + 1, +m[2], +m[1]);
  return { fecha: f, hora: m[4] || '' };
}

export const citaciones = (c) => {
  const d = c.datos || {}; const s = segundaConvocatoria(c);
  return [d.fecha_asamblea ? { n: 1, fecha: d.fecha_asamblea, hora: d.hora || '' } : null, s ? { n: 2, ...s } : null].filter(Boolean);
};
/** La citación que viene (hoy incluido); si ya pasaron todas, la última. */
export const proximaCitacion = (c, hoy = hoyBogota()) => { const l = citaciones(c); return l.find((x) => x.fecha >= hoy) || l[l.length - 1] || null; };
export const ultimaFechaAsamblea = (c) => citaciones(c).reduce((m, x) => (x.fecha > m ? x.fecha : m), '');

const horaTexto = (h) => { const m = String(h || '').match(/^(\d{1,2}):(\d{2})/); if (!m) return h || ''; const n = +m[1]; return `${n % 12 || 12}:${m[2]} ${n < 12 ? 'a. m.' : 'p. m.'}`; };
const fechaTexto = (f) => new Date(f + 'T12:00:00').toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
export const textoCita = (x) => `${fechaTexto(x.fecha)}${x.hora ? ', ' + horaTexto(x.hora) : ''}`;

/** Encabezado grande con las fechas a las que está citada la asamblea. */
export function htmlCitacion(c, escape, hoy = hoyBogota()) {
  const l = citaciones(c);
  const prox = proximaCitacion(c, hoy);
  const d = c.datos || {};
  const cerradoConPendiente = (c.cerrado_en || c.estado === 'realizada') && l.some((x) => x.n === 2 && x.fecha >= hoy);
  const filas = l.length ? l.map((x) => {
    const estado = x.fecha < hoy ? 'ya pasó' : x.fecha === hoy ? 'ES HOY' : x.n === prox.n ? 'la que sigue' : '';
    return `<div style="font-size:${x.n === prox.n ? '20px' : '15px'};font-weight:${x.n === prox.n ? '700' : '500'};margin-top:4px;color:${x.fecha === hoy ? '#9B1C1C' : '#1A2C45'}">${x.n === 2 ? '2.ª convocatoria' : '1.ª convocatoria'}: ${escape(textoCita(x))}${estado ? ` <span style="font-size:13px;font-weight:700">· ${estado}</span>` : ''}</div>`;
  }).join('') : '<div style="font-size:18px;font-weight:700;color:#9B1C1C;margin-top:4px">Sin fecha de citación: escríbala abajo.</div>';
  return `<section aria-label="Fecha de citación" style="margin-top:10px;padding:14px 16px;border:2px solid #1A2C45;border-radius:12px;background:#fff">
    <div class="v-muted" style="font-size:12px;font-weight:700;text-transform:uppercase">Citación · ${escape(c.copropiedad || c.titulo)}</div>${filas}
    ${cerradoConPendiente ? '<div role="alert" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#FDECEA;color:#8A1C14;font-weight:600">Este caso figura cerrado, pero todavía tiene una convocatoria. <button type="button" class="v-btn v-primary" data-asm-reabrir style="min-height:40px;margin-left:6px">Reabrir el caso</button></div>' : ''}
    <details style="margin-top:8px"${l.length ? '' : ' open'}><summary style="cursor:pointer;font-weight:600;min-height:36px">Corregir las fechas de citación</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-top:6px">
        <label class="v-field">1.ª fecha<input type="date" class="v-input" data-asm="fecha_asamblea" value="${escape(d.fecha_asamblea || '')}"></label>
        <label class="v-field">Hora<input type="time" class="v-input" data-asm="hora" value="${escape(d.hora || '')}"></label>
        <label class="v-field">2.ª convocatoria<input type="date" class="v-input" data-asm="segunda_fecha" value="${escape(segundaConvocatoria(c)?.fecha || '')}"></label>
        <label class="v-field">Hora<input type="time" class="v-input" data-asm="segunda_hora" value="${escape(segundaConvocatoria(c)?.hora || '')}"></label>
      </div>
      <div style="margin-top:8px"><button type="button" class="v-btn" data-asm-guardar>Guardar fechas</button> <span data-asm-msg role="status" class="v-note"></span></div></details>
  </section>`;
}

export function enlazarCitacion(el, ctx, caso, repintar) {
  const msg = (t) => { const e = el.querySelector('[data-asm-msg]'); if (e) e.textContent = t; };
  const g = el.querySelector('[data-asm-guardar]');
  if (g) g.onclick = async () => {
    const actual = await ctx.supabase.from('agenda_casos').select('datos').eq('id', caso.id).maybeSingle();
    if (actual.error || !actual.data) return msg('No se pudo guardar.');
    const datos = { ...(actual.data.datos || {}) };
    el.querySelectorAll('[data-asm]').forEach((i) => { datos[i.dataset.asm] = i.value; });
    const ultima = ultimaFechaAsamblea({ datos });
    const { error } = await ctx.supabase.from('agenda_casos').update({ datos, ...(ultima ? { fecha_limite: ultima } : {}) }).eq('id', caso.id);
    if (error) return msg('No se pudo guardar: ' + error.message);
    repintar();
  };
  const r = el.querySelector('[data-asm-reabrir]');
  if (r) r.onclick = async () => {
    const { error } = await ctx.supabase.from('agenda_casos').update({ estado: 'confirmada', cerrado_en: null, fecha_limite: ultimaFechaAsamblea(caso) || null }).eq('id', caso.id);
    if (error) return msg('No se pudo reabrir: ' + error.message);
    repintar();
  };
}

/* ------------------------------ Correos del edificio ------------------------------ */
const GENERICAS = new Set(['asamblea', 'edificio', 'conjunto', 'residencial', 'ph', 'p', 'h', 'centro', 'comercial', 'empresarial', 'agrupacion', 'de', 'del', 'la', 'las', 'los', 'el', 'vivienda', 'etapa', 'propiedad', 'horizontal', 'falta', 'nombre']);
/** Palabras propias del nombre del edificio («Edificio Cavipetrol P.H.» -> ['cavipetrol']). */
export function clavesEdificio(c) {
  const nombre = String(c.copropiedad || c.titulo || '').replace(/^asamblea\s*·\s*/i, '').replace(/\([^)]*\)/g, ' ');
  return norm(nombre).split(' ').filter((w) => w.length >= 4 && !GENERICAS.has(w));
}
const contiene = (texto, claves) => { const t = ` ${norm(texto)} `; return claves.length > 0 && claves.every((k) => t.includes(` ${k} `)); };

/** Correos de asamblea que nombran el edificio, entre 45 días antes y 20 después de la citación. `inmuebles` = [{cod, direccion}] */
export function correosDeAsamblea(c, correos = [], inmuebles = []) {
  const claves = clavesEdificio(c);
  const propios = new Set(inmuebles.filter((i) => contiene(i.direccion, claves)).map((i) => String(i.cod)));
  if (c.datos?.n_inmueble) propios.add(String(c.datos.n_inmueble));
  const base = c.datos?.fecha_asamblea; const fin = ultimaFechaAsamblea(c);
  const enRango = (x) => { if (!base) return true; const n = (Date.parse(String(x.fecha).slice(0, 10)) - Date.parse(base)) / 86400000; return n >= -45 && Date.parse(String(x.fecha).slice(0, 10)) <= Date.parse(fin || base) + 20 * 86400000; };
  const lista = correos.filter((x) => x.categoria === 'ASAMBLEA' && enRango(x) && (contiene(`${x.asunto} ${x.resumen}`, claves) || (c.datos?.n_inmueble && String(x.inmueble_cod) === String(c.datos.n_inmueble))))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  return { correos: lista, inmuebles: [...propios] };
}

export function evidenciaAsamblea(lista = []) {
  const poder = /poder|represent|delega/i;
  return {
    total: lista.length,
    enviado: lista.find((x) => x.direccion === 'saliente') || null,
    poder: lista.find((x) => x.direccion === 'entrante' && poder.test(`${x.asunto} ${x.resumen}`)) || null,
  };
}

const corta = (f) => new Date(f).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' });
export function htmlCorreosAsamblea(info, escape, rotulo = (n) => n) {
  const e = evidenciaAsamblea(info.correos);
  const fila = (t, x, no) => `<li><span aria-hidden="true">${x ? '✅' : '⬜'}</span> <strong>${t}:</strong> ${x ? `${escape(corta(x.fecha))} · «${escape(String(x.asunto || '').slice(0, 90))}» ${x.enlace_drive ? `<a href="${escape(x.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}` : no}</li>`;
  return `<section class="v-card" aria-label="Correos de la asamblea" style="margin-top:10px;padding:12px 16px;border:1px solid var(--v-line);border-radius:12px">
    <strong>Según los correos que nombran este edificio (${e.total})</strong>
    <ul style="list-style:none;padding:0;margin:8px 0 0;display:grid;gap:6px">${fila('Salió un correo nuestro', e.enviado, 'no lo encontramos')}${fila('Llegó un correo sobre el poder', e.poder, 'no lo encontramos')}</ul>
    ${info.inmuebles.length ? `<p class="v-muted" style="margin:8px 0 0;font-size:13px">Inmuebles nuestros en este edificio: ${info.inmuebles.map((n) => escape(rotulo(n))).join(' · ')}</p>` : ''}
    <p class="v-muted" style="margin:6px 0 0;font-size:13px">Confirme leyendo el correo: encontrarlo no prueba que el poder esté firmado.</p>
  </section>`;
}
