// Fechas de las terminaciones. El vencimiento del contrato ya llega de Sedi (agenda_arrendatarios): si el caso no lo trae,
// se completa al mostrarlo. Aquí también está el cuadro «Datos que llevan las cartas», donde se revisan y corrigen las fechas.

/** Devuelve los casos con datos.fecha_vencimiento completado (marca vencDeSedi). No escribe nada en la base. */
export async function completarVencimientos(supabase, empresaId, casos = []) {
  const faltan = casos.filter((c) => c.tipo === 'terminacion' && !c.datos?.fecha_vencimiento && Number(c.datos?.n_inmueble));
  if (!faltan.length) return casos;
  const mapa = new Map();
  try {
    const { data } = await supabase.from('agenda_arrendatarios').select('numero_inmueble, vencimiento_contrato')
      .eq('empresa_id', empresaId).in('numero_inmueble', [...new Set(faltan.map((c) => Number(c.datos.n_inmueble)))]);
    (data || []).forEach((r) => { if (r.vencimiento_contrato) mapa.set(String(r.numero_inmueble), String(r.vencimiento_contrato).slice(0, 10)); });
  } catch { /* sin el dato, la persona lo escribe */ }
  return casos.map((c) => {
    if (!faltan.includes(c)) return c;
    const v = mapa.get(String(Number(c.datos.n_inmueble)));
    // Un vencimiento anterior al aviso es de otro periodo o de otro contrato: no se usa.
    if (!v || (c.datos.fecha_aviso && v < c.datos.fecha_aviso)) return c;
    return { ...c, datos: { ...c.datos, fecha_vencimiento: v }, vencDeSedi: true };
  });
}

const REGISTRO = { correo: 'tomada del primer correo sobre la terminación', sedi: 'según el proceso en Sedi' };
const origenDe = (caso, campo) => {
  const d = caso.datos || {};
  if (campo === 'fecha_vencimiento') return caso.vencDeSedi ? 'según el contrato en Sedi' : 'registrada en el caso';
  if (campo === 'fecha_entrega' && d.origen_datos?.fecha_entrega === 'contrato') return 'se tomó el vencimiento del contrato';
  return REGISTRO[caso.origen] || 'registrada en el caso';
};

export function datosCartaHTML(caso, escape) {
  const d = caso.datos || {};
  const campo = (k, rotulo) => `<label class="v-field" style="margin:0">${rotulo}<input type="date" class="v-input" data-dc="${k}" value="${escape(d[k] || '')}">
    <span style="font-size:12px;font-weight:400;color:${d[k] ? '#4F5B6C' : '#9B1C1C'}">${d[k] ? escape(origenDe(caso, k)) : 'Falta este dato: escríbalo y guarde'}</span></label>`;
  return `<section aria-label="Datos que llevan las cartas" style="margin-top:12px;padding:12px;border:1px solid var(--v-line);border-radius:10px">
    <strong>Datos que llevan las cartas</strong> <span class="v-muted" style="font-size:13px">Revíselos. Si alguno está mal, corríjalo y guarde.</span>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:8px;align-items:start">
      ${campo('fecha_aviso', 'Llegó el aviso el')}${campo('fecha_entrega', 'Entrega del inmueble')}${campo('fecha_vencimiento', 'Vence el contrato')}
      <label class="v-field" style="margin:0">Quién avisó<select class="v-input" data-dc="solicitante">${['Arrendatario', 'Propietario'].map((x) => `<option ${(d.solicitante || 'Arrendatario') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:8px"><button type="button" class="v-btn" data-dc-guardar>Guardar datos</button><span data-dc-msg role="status" class="v-note"></span></div>
  </section>`;
}

/** Guarda lo escrito en el cuadro. Relee el caso para no pisar otros cambios. alGuardar(): repinta el caso. */
export function enlazarDatosCarta(host, ctx, caso, clasificar, alGuardar) {
  const boton = host.querySelector('[data-dc-guardar]');
  if (!boton) return;
  boton.onclick = async () => {
    const msg = host.querySelector('[data-dc-msg]');
    const nuevo = {};
    host.querySelectorAll('[data-dc]').forEach((i) => { nuevo[i.dataset.dc] = i.value; });
    boton.disabled = true; msg.textContent = 'Guardando…';
    const actual = await ctx.supabase.from('agenda_casos').select('datos, fecha_limite').eq('id', caso.id).maybeSingle();
    if (actual.error || !actual.data) { boton.disabled = false; msg.textContent = 'No se pudo guardar. Intente de nuevo.'; return; }
    const datos = { ...(actual.data.datos || {}) };
    const origen = { ...(datos.origen_datos || {}) };
    for (const [k, v] of Object.entries(nuevo)) {
      if (v !== String((caso.datos || {})[k] || '')) delete origen[k]; // corregida a mano: ya no viene de donde decía
      if (v) datos[k] = v; else delete datos[k];
    }
    if (datos.origen_datos) datos.origen_datos = origen;
    datos.clasificacion = clasificar(datos).clave;
    const cambios = { datos };
    if (!actual.data.fecha_limite && datos.fecha_entrega) cambios.fecha_limite = datos.fecha_entrega;
    const { error } = await ctx.supabase.from('agenda_casos').update(cambios).eq('id', caso.id);
    if (error) { boton.disabled = false; msg.textContent = 'No se pudo guardar: ' + error.message; return; }
    alGuardar();
  };
}
