// Qué se ha escrito ya, según los correos de solicitudes@, info@ y contabilidad@ (no solo las cartas enviadas desde la plataforma).
// Solo calcula y pinta: no cambia estados ni guarda nada. Si no hay correo, se dice «no encontramos», nunca «no se hizo».

const corta = (iso) => (iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }) : '');
const dia = (iso) => String(iso || '').slice(0, 10);
const restar = (iso, n) => { const d = new Date(dia(iso) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const direcciones = (t) => (String(t || '').toLowerCase().match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []);

/** Correos de propietarios y arrendatarios de varios inmuebles: Map(numero -> {propietario:[], arrendatario:[]}). */
export async function cargarContactos(supabase, empresaId, numeros = []) {
  const m = new Map();
  const ns = [...new Set(numeros.map(Number).filter(Boolean))];
  if (!ns.length) return m;
  const poner = (filas, rol) => (filas || []).forEach((r) => {
    const k = String(r.numero_inmueble); const o = m.get(k) || { propietario: [], arrendatario: [] };
    o[rol].push(...direcciones(r.email)); m.set(k, o);
  });
  try {
    const [p, a] = await Promise.all([
      supabase.from('agenda_propietarios').select('numero_inmueble, email').eq('empresa_id', empresaId).in('numero_inmueble', ns),
      supabase.from('agenda_arrendatarios').select('numero_inmueble, email').eq('empresa_id', empresaId).in('numero_inmueble', ns),
    ]);
    poner(p.data, 'propietario'); poner(a.data, 'arrendatario');
  } catch { /* sin contactos se usa lo que leyó el lector (parte) */ }
  return m;
}

/** Correos de una terminación: mismo inmueble y contrato, desde 3 días antes del aviso. */
export function evidenciaTerminacion(caso, correos = [], contactos = new Map()) {
  const cod = String(caso.datos?.n_inmueble || '');
  if (!cod) return null;
  const desde = caso.datos?.fecha_aviso ? restar(caso.datos.fecha_aviso, 3) : '';
  const cs = correos.filter((x) => String(x.inmueble_cod || '') === cod && (x.categoria === 'TERMINACION' || x.categoria === 'ENTREGA')
    && (!caso.contrato_ref || !x.contrato_ref || x.contrato_ref === caso.contrato_ref) && (!desde || dia(x.fecha) >= desde))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const c = contactos.get(String(Number(cod))) || { propietario: [], arrendatario: [] };
  const para = (x, rol) => {
    const d = direcciones(x.para);
    if (d.some((e) => c[rol].includes(e))) return true;
    const otro = rol === 'propietario' ? 'arrendatario' : 'propietario';
    return x.parte === rol && !d.some((e) => c[otro].includes(e));
  };
  const salientes = cs.filter((x) => x.direccion === 'saliente');
  const ultimoSaliente = salientes[salientes.length - 1] || null;
  const entrantes = cs.filter((x) => x.direccion === 'entrante');
  const ultimoEntrante = entrantes[entrantes.length - 1] || null;
  return {
    total: cs.length,
    propietario: salientes.find((x) => para(x, 'propietario')) || null,
    arrendatario: salientes.find((x) => para(x, 'arrendatario')) || null,
    ultimoSaliente,
    sinResponder: ultimoEntrante && (!ultimoSaliente || ultimoEntrante.fecha > ultimoSaliente.fecha) ? ultimoEntrante : null,
  };
}

/** Frases cortas y verificables. */
export function resumenEvidencia(e) {
  if (!e || !e.total) return 'No encontramos correos de esta terminación desde el aviso.';
  const p = e.propietario ? `Propietario: le escribimos el ${corta(e.propietario.fecha)}` : 'Propietario: no encontramos correo nuestro';
  const a = e.arrendatario ? `Arrendatario: le escribimos el ${corta(e.arrendatario.fecha)}` : 'Arrendatario: no encontramos correo nuestro';
  return `${p} · ${a}.`;
}

/** Ajusta el «quién debe actuar» de una terminación para que no pida algo que ya salió por correo. */
export function balonConEvidencia(base, caso, e) {
  if (!base || !e || !e.total || base.quien === 'nadie' || !['inicial', 'aviso_recibido'].includes(caso.estado)) return base;
  if (e.sinResponder) return { quien: 'nosotros', titulo: 'Pendiente de nuestra parte', resumen: `Llegó un correo el ${corta(e.sinResponder.fecha)} y no vemos respuesta después. ${resumenEvidencia(e)}` };
  if (e.propietario && e.arrendatario) return { quien: 'nosotros', titulo: 'Falta actualizar el caso', resumen: `Según los correos ya les escribimos. ${resumenEvidencia(e)} Revise la respuesta y cambie el estado.` };
  if (e.propietario || e.arrendatario) return { quien: 'nosotros', titulo: 'Pendiente de nuestra parte', resumen: `${resumenEvidencia(e)} Verifique el que falta.` };
  return base;
}

export function htmlEvidencia(e, escape) {
  if (!e) return '';
  const fila = (rotulo, x) => `<li style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><span aria-hidden="true">${x ? '✅' : '⬜'}</span><strong>${rotulo}:</strong>
    <span>${x ? `le escribimos el ${escape(corta(x.fecha))} · «${escape(String(x.asunto || '').slice(0, 90))}»` : 'no encontramos correo nuestro desde el aviso'}</span>
    ${x?.enlace_drive ? `<a href="${escape(x.enlace_drive)}" target="_blank" rel="noopener noreferrer">Abrir correo</a>` : ''}</li>`;
  return `<section class="v-card" aria-label="Lo que ya se escribió" style="margin-top:10px;padding:12px 16px;border:1px solid var(--v-line);border-radius:12px">
    <strong>Lo que ya se escribió desde el correo de la empresa</strong>
    <ul style="list-style:none;padding:0;margin:8px 0 0;display:grid;gap:6px">${fila('Propietario', e.propietario)}${fila('Arrendatario', e.arrendatario)}</ul>
    ${e.sinResponder ? `<p style="margin:8px 0 0;color:#9B1C1C;font-weight:600">Llegó un correo el ${escape(corta(e.sinResponder.fecha))} y no vemos respuesta nuestra después.</p>` : ''}
  </section>`;
}
