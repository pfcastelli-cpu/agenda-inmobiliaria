// Página de prueba de «Leads»: base falsa en memoria con datos inventados. Solo con `npm run dev` (/leads-demo.html).
import { createIcons, icons } from 'lucide';
import { renderLeads } from './leads.js';
import { correoAlternativas } from '../../supabase/functions/_shared/lead-opciones-correo.ts';
import { correoLead } from '../../supabase/functions/_shared/lead-correo.ts';
import { marcaCorreo } from '../../supabase/functions/_shared/marca-correo.ts';

const hace = (h) => new Date(Date.now() - h * 3600000).toISOString();
const inm = (n, o, t, ciudad, barrio, hab, canon, disponible = true) => ({ id: 'i' + n, numero_inmueble: n, tipo_oferta: o, tipo_inmueble: t, ciudad, barrio, habitaciones: hab, banos: 2, parqueaderos: 1, valor_canon: o === 'Arriendo' ? canon : 0, valor_venta: o === 'Venta' ? canon : 0, disponible });
const inmuebles = [
  inm(101, 'Arriendo', 'Apartamento', 'Bogotá', 'Cedritos', 3, 2500000), inm(102, 'Arriendo', 'Apartamento', 'Bogotá', 'Colina', 2, 2100000),
  inm(103, 'Arriendo', 'Apartamento', 'Bogotá', 'Cedritos', 2, 2300000), inm(104, 'Venta', 'Casa', 'Bogotá', 'Colina', 4, 850000000),
  inm(105, 'Arriendo', 'Apartamento', 'Barranquilla', 'Riomar', 3, 3200000), inm(106, 'Arriendo', 'Apartamento', 'Bogotá', 'Cedritos', 3, 2600000, false),
];
const lead = (id, portal, estado, h, extra) => ({ id: String(id), portal, estado, recibido_en: hace(h), nombre: 'Persona de ejemplo ' + id, telefono: '300 000 000' + id, email: `ejemplo${id}@example.com`, email_norm: `ejemplo${id}@example.com`, telefono_norm: '300000000' + id, mensaje: 'Estoy interesado en este inmueble.', codigo_portal: 'DEMO-' + id, url_portal: 'https://example.com/apartamento-en-arriendo-cedritos-bogota', operacion_portal: 'arriendo', anuncio_estado: null, anuncio_revisado_en: null, inmueble_id: null, numero_inmueble: null, motivo: '', atendido_en: null, atendido_por: null, opciones_enviadas_en: null, opciones_inmuebles: null, ...extra });
const leads = [
  lead(1, 'fincaraiz', 'nuevo', 2, { numero_inmueble: 101, inmueble_id: 'i101' }),
  lead(2, 'metrocuadrado', 'sin_inmueble', 5, { codigo_portal: '000-M0000001', motivo: 'No hay un inmueble con el código 000-M0000001 en metrocuadrado.' }),
  lead(3, 'metrocuadrado', 'sin_inmueble', 9, { codigo_portal: '000-M0000001', motivo: 'No hay un inmueble con el código 000-M0000001 en metrocuadrado.' }),
  lead(4, 'ciencuadras', 'no_disponible', 20, { numero_inmueble: 106, inmueble_id: 'i106', motivo: 'El inmueble 106 ya no está disponible.' }),
  lead(5, 'fincaraiz', 'revisar', 30, { numero_inmueble: 102, inmueble_id: 'i102', operacion_portal: 'venta', motivo: 'El anuncio es de venta pero el inmueble 102 está en arriendo.' }),
];
const tablas = {
  agenda_whatsapp_config: [{ modo: 'pruebas', plantillas: [{ nombre: 'saludo_ejemplo', titulo: 'Saludo de ejemplo', idioma: 'es_CO', texto: 'Hola {{1}}, recibimos tu consulta sobre el inmueble {{2}}.' }] }],
  agenda_leads: leads, agenda_inmuebles: inmuebles,
  agenda_wa_conversaciones: [{ id: 'c1', nombre: 'Cliente de ejemplo', telefono: '573000000000', ultimo_texto: 'Vi este apartamento y quiero saber si sigue disponible', ultimo_en: hace(3), alerta: 'inmueble_no_identificado' }],
  agenda_wa_mensajes: [{ conversacion_id: 'c1', direccion: 'entrada', texto: 'Mira https://example.com/anuncio-viejo', creado_en: hace(3) }],
};
function consulta(nombre) {
  let filas = tablas[nombre] || [];
  const q = {
    select: () => q, order: () => q, gte: () => q, limit: () => q, ilike: () => q,
    eq: (c, v) => { if (c !== 'empresa_id') filas = filas.filter((f) => f[c] === v); return q; },
    in: (c, vs) => { filas = filas.filter((f) => vs.includes(f[c])); return q; },
    range: (a, b) => Promise.resolve({ data: filas.slice(a, b + 1), error: null }),
    maybeSingle: () => Promise.resolve({ data: filas[0] || null, error: null }),
    then: (ok) => ok({ data: filas, error: null }),
  };
  return q;
}
const config = { nombre_comercial: 'Inmobiliaria de ejemplo', dominio_publico: 'example.com', color_principal: '#204b79', color_accion: '#00a89d' };
const supabase = {
  from: consulta,
  rpc: async (f, p) => {
    const l = leads.find((x) => x.id === p.p_id);
    if (f === 'agenda_lead_atender') { l.atendido_en = p.p_atendido ? hace(0) : null; return { error: null }; }
    const i = inmuebles.find((x) => x.numero_inmueble === p.p_numero);
    if (!i) return { error: { message: 'No existe ese inmueble' } };
    const grupo = leads.filter((x) => x.id === l.id || (p.p_mismo_codigo && x.codigo_portal === l.codigo_portal));
    grupo.forEach((x) => Object.assign(x, { numero_inmueble: i.numero_inmueble, inmueble_id: i.id, estado: i.disponible ? 'nuevo' : 'no_disponible', motivo: 'Asignado a mano.' }));
    return { data: grupo.length, error: null };
  },
  functions: { invoke: async (f, { body }) => {
    if (f === 'verificar-anuncios') {
      const vistos = new Map(leads.filter((x) => x.estado !== 'nuevo').map((x) => [x.portal + x.codigo_portal, x]));
      const anuncios = [...vistos.values()].map((x, i) => ({ portal: x.portal, codigo: x.codigo_portal, lead_id: x.id, estado: ['retirado', 'publicado', 'sin_comprobar'][i % 3], revisado_en: hace(0) }));
      return { data: { ok: true, anuncios, enlaces: body.enlaces.map((url) => ({ url, estado: 'sin_comprobar' })), pendientes: 0 }, error: null };
    }
    if (f === 'lead-whatsapp') return { data: { ok: true }, error: null };
    const l = leads.find((x) => x.id === body.lead_id);
    if (body.invitar) {
      const i = inmuebles.find((x) => x.numero_inmueble === l.numero_inmueble);
      const correo = correoLead({ config, marca: marcaCorreo(config), nombre: l.nombre, inmueble: { ...i, numero: i.numero_inmueble } });
      return { data: { ok: true, ...correo, destinatario: 'pruebas@example.com', modo_pruebas: true }, error: null };
    }
    const opciones = body.numeros.map((n) => inmuebles.find((x) => x.numero_inmueble === n)).map((i) => ({ ...i, numero: i.numero_inmueble }));
    const c = correoAlternativas({ config, marca: marcaCorreo(config), nombre: l.nombre, opciones, numeroPedido: l.estado === 'no_disponible' ? l.numero_inmueble : null });
    if (body.enviar) Object.assign(l, { opciones_enviadas_en: hace(0), opciones_inmuebles: body.numeros, atendido_en: hace(0) });
    return { data: { ok: true, ...c, destinatario: 'pruebas@example.com', modo_pruebas: true }, error: null };
  } },
};
const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
renderLeads({ el: document.getElementById('leads-demo'), supabase, empresaId: 'demo', escape, icon: (n) => `<i data-lucide="${n}" aria-hidden="true"></i>`, refreshIcons: () => createIcons({ icons }) });
