// «Escribir desde el sistema»: envía una plantilla aprobada por Meta, desde el número de la empresa, a quien dejó un lead.
// La conversación queda en la bandeja de WhatsApp. Envío: función «lead-whatsapp».
import { saludoLead } from './leads-datos.js';

const huecos = (texto) => Math.max(0, ...(String(texto || '').match(/\{\{(\d+)\}\}/g) || []).map((x) => Number(x.replace(/\D/g, ''))));
const rellenar = (texto, valores) => String(texto || '').replace(/\{\{(\d+)\}\}/g, (m, n) => valores[Number(n) - 1] || m);

export async function abrirPlantillaLead({ dialogo, supabase, empresaId, escape, lead, aviso }) {
  const { data: cfg, error } = await supabase.from('agenda_whatsapp_config').select('plantillas, modo').eq('empresa_id', empresaId).maybeSingle();
  const plantillas = Array.isArray(cfg?.plantillas) ? cfg.plantillas.filter((p) => p?.nombre) : [];
  const motivo = error || !cfg ? 'No tienes acceso a los ajustes de WhatsApp.'
    : !plantillas.length ? 'Aún no hay plantillas registradas. Se agregan en los ajustes de WhatsApp, con el mismo nombre que tienen aprobado en Meta.'
      : cfg.modo === 'anterior' || cfg.modo === 'observador' ? 'El bot nuevo todavía no está encendido para enviar.' : '';
  dialogo.innerHTML = `<form method="dialog"><h2>Escribirle a ${escape(lead.nombre || lead.telefono)}</h2>
    <p class="v-muted">Sale desde el WhatsApp de la empresa y la conversación queda en la bandeja. Como la persona no ha escrito a ese número, Meta solo permite una plantilla aprobada.</p>
    ${motivo ? `<p class="ld-motivo" role="alert">${escape(motivo)}</p>` : `
    ${cfg.modo === 'pruebas' ? '<p class="v-note">WhatsApp está en modo de pruebas: solo envía a los números de prueba.</p>' : ''}
    <label>Plantilla<select name="p" class="v-input">${plantillas.map((p, i) => `<option value="${i}">${escape(p.titulo || p.nombre)}</option>`).join('')}</select></label>
    <div data-huecos></div><p data-previa class="v-note"></p>`}
    <p class="ld-motivo" data-error role="alert"></p>
    <div class="ld-acciones"><button type="button" class="v-btn" data-cerrar>Cerrar</button>${motivo ? '' : '<button type="submit" class="v-btn v-primary">Enviar</button>'}</div></form>`;
  dialogo.showModal();
  if (motivo) return;
  const form = dialogo.querySelector('form');
  const elegida = () => plantillas[Number(form.p.value)];
  const valores = () => [...form.querySelectorAll('[data-hueco]')].map((i) => i.value.trim());
  const previa = () => { form.querySelector('[data-previa]').textContent = rellenar(elegida().texto, valores()) || `Plantilla ${elegida().nombre}`; };
  const pintar = () => {
    // Lo más común: {{1}} es el nombre y {{2}} el número del inmueble. Se pueden corregir antes de enviar.
    const sugeridos = [saludoLead(lead).match(/^Hola ([^,]+)/)?.[1] || '', lead.numero_inmueble ? String(lead.numero_inmueble) : ''];
    form.querySelector('[data-huecos]').innerHTML = Array.from({ length: huecos(elegida().texto) }, (_, i) => `<label>Dato {{${i + 1}}}<input data-hueco class="v-input" value="${escape(sugeridos[i] || '')}" required></label>`).join('');
    previa();
  };
  form.p.onchange = pintar;
  form.querySelector('[data-huecos]').oninput = previa;
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const boton = form.querySelector('[type=submit]'); boton.disabled = true;
    const { data, error: e } = await supabase.functions.invoke('lead-whatsapp', { body: { lead_id: lead.id, plantilla: { nombre: elegida().nombre, parametros: valores() } } });
    if (e || !data?.ok) {
      let m = data?.error;
      try { m = m || (await e.context.json()).error; } catch { /* sin detalle */ }
      form.querySelector('[data-error]').textContent = m || 'La función de envío aún no está disponible.';
      boton.disabled = false;
      return;
    }
    dialogo.close();
    aviso('Mensaje enviado. La conversación quedó en la bandeja de WhatsApp.');
  };
  pintar();
}
