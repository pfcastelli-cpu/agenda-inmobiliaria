// Demostración de la pantalla de WhatsApp con datos inventados y un «supabase» falso en memoria (no toca la base ni WhatsApp).
// Solo se usa desde whatsapp-demo.html en el servidor local; no forma parte de la aplicación publicada.
import { renderWhatsapp } from './whatsapp-bandeja.js';

const min = (m) => new Date(Date.now() - m * 60000).toISOString();
const EMP = 'demo-empresa';
const cfg = { modo: 'pruebas', numeros_prueba: ['573000000000'], respaldo_minutos: 10, reparto_automatico: false, respuestas_rapidas: [{ titulo: 'Tenemos opciones en esa zona', texto: 'Hola {{nombre}}, soy {{asesor}}. Sí tenemos opciones en esa zona.' }], contactos: { por_ciudad: [{ ciudad_id: 'ci1', ciudad: 'Barranquilla', whatsapp: '573001230000' }] }, empresa_id: EMP, modo: 'pruebas', numeros_prueba: ['573001112233'], numeros_bloqueados: [], phone_number_id: '123456789012345', modelo: 'claude-haiku-5-5', compartir_whatsapp_asesor: true, reglas_adicionales: '', reactivar_ia_horas: 6, contactos: { wa_bogota_medellin: '573001234567', correo_asesores: 'asesores@ejemplo.co' },
  plantillas: [{ nombre: 'retomar_conversacion', idioma: 'es', texto: 'Hola {{1}}, soy {{2}} de Patrimonios. Quedé pendiente de tu consulta sobre {{3}}. ¿Sigues interesado?' }] };
const convs = [
  { id: 'c1', empresa_id: EMP, telefono: '573001112233', nombre: 'Carolina Rojas', ia_activa: true, estado: 'ia', es_prueba: true, requiere_atencion: false, sin_leer: 2, ultimo_texto: '¿Y se puede visitar el sábado?', ultimo_en: min(3), ultimo_cliente_en: min(3) },
  { id: 'c2', empresa_id: EMP, telefono: '573105554433', nombre: 'Andrés Palacio', ia_activa: false, estado: 'humano', motivo_pausa: 'Atiende Luis Jiménez', es_prueba: false, requiere_atencion: true, sin_leer: 0, ultimo_texto: 'Perfecto, quedo atento a tu llamada', ultimo_en: min(45), ultimo_cliente_en: min(50) },
  { id: 'c3', empresa_id: EMP, telefono: '573209998877', nombre: 'Marta Gutiérrez', ia_activa: true, estado: 'ia', es_prueba: false, requiere_atencion: false, sin_leer: 0, ultimo_texto: 'Listo, te dejo el enlace para consignar tu inmueble 🏡', ultimo_en: min(60 * 26), ultimo_cliente_en: min(60 * 26) },
  { id: 'c4', empresa_id: EMP, telefono: '573158887766', nombre: null, ia_activa: true, estado: 'ia', es_prueba: false, requiere_atencion: false, sin_leer: 0, ultimo_texto: 'Hola, ¿tienen apartamentos en arriendo en Chapinero?', ultimo_en: min(60 * 52), ultimo_cliente_en: min(60 * 52) },
];
const m = (conv, minutos, dir, origen, texto, extra = {}) => ({ id: `${conv}-${minutos}-${origen}`, conversacion_id: conv, direccion: dir, origen, tipo: 'text', texto, estado_envio: dir === 'salida' ? 'enviado' : null, creado_en: min(minutos), ...extra });
const mensajes = [
  m('c1', 14, 'entrada', 'cliente', 'Hola, vi el apartamento 645 en Victoria Norte y me interesa'),
  m('c1', 13, 'salida', 'ia', '¡Hola, Carolina! 👋 Con gusto. El apartamento 645 está en Victoria Norte, Bogotá: 3 alcobas, 2 baños y 1 parqueadero, con canon de $3.200.000.\n\nPuedes ver la ficha aquí: https://citas.patrimonios.co/inmuebles/645\nY reservar tu visita en el horario que prefieras desde el mismo enlace.'),
  m('c1', 6, 'entrada', 'cliente', 'Gracias. ¿Aceptan mascotas?'),
  m('c1', 5, 'salida', 'ia', 'Buena pregunta. Eso lo define el propietario, así que prefiero que lo confirme un asesor para no darte información equivocada.'),
  m('c1', 4, 'entrada', 'cliente', 'Ok'),
  m('c1', 3, 'entrada', 'cliente', '¿Y se puede visitar el sábado?'),
  m('c2', 120, 'entrada', 'cliente', 'Buenas, quiero arrendar mi apartamento en Usaquén'),
  m('c2', 119, 'salida', 'bot_anterior', '¡Hola! Para que un asesor visite tu inmueble, entra a este enlace y elige el horario: https://citas.patrimonios.co/consignar'),
  m('c2', 60, 'entrada', 'cliente', 'Ya lo llené, pero prefiero que me llamen'),
  m('c2', 59, 'salida', 'sistema', 'La IA quedó en pausa: atiende una persona.', { tipo: 'evento' }),
  m('c2', 55, 'salida', 'asesor', 'Hola Andrés, soy Luis, asesor de planta. Te llamo en unos minutos 📞', { autor_nombre: 'Luis Jiménez' }),
  m('c2', 45, 'entrada', 'cliente', 'Perfecto, quedo atento a tu llamada'),
  m('c1', 9, 'entrada', 'cliente', '', { tipo: 'audio', media_path: 'demo/nota.ogg', media_mime: 'audio/ogg' }),
  m('c1', 8, 'entrada', 'cliente', 'Esta es la fachada', { tipo: 'image', media_path: 'demo/foto.svg', media_mime: 'image/svg+xml' }),
  m('c3', 60 * 26 + 5, 'entrada', 'cliente', 'Quiero consignar mi casa en Medellín'),
  m('c3', 60 * 26, 'salida', 'ia', 'Listo, te dejo el enlace para consignar tu inmueble 🏡'),
  m('c4', 60 * 52, 'entrada', 'cliente', 'Hola, ¿tienen apartamentos en arriendo en Chapinero?'),
];

// Asesores, temas y etiquetas (sql/096): c1 sin asignar en «Arriendos», c2 con Luis, c3 con Ana, c4 con alerta de inmueble sin identificar.
const temas = [
  { id: 't1', empresa_id: EMP, clave: 'arriendos', nombre: 'Arriendos y ventas', activo: true, orden: 10 },
  { id: 't2', empresa_id: EMP, clave: 'contabilidad', nombre: 'Contabilidad', activo: true, orden: 20 },
  { id: 't3', empresa_id: EMP, clave: 'locativas', nombre: 'Reparaciones locativas', activo: true, orden: 30 },
];
const asesoresDemo = [
  { id: 'a-yo', nombre: 'Tú (demo)', rol: 'coordinador', permitido: true, yo: true },
  { id: 'a-luis', nombre: 'Luis Jiménez', rol: 'asesor', permitido: true, yo: false },
  { id: 'a-ana', nombre: 'Ana Torres', rol: 'asesor', permitido: true, yo: false },
  { id: 'a-pat', nombre: 'Patricia Gómez', rol: 'administrador', permitido: true, yo: false },
];
Object.assign(convs[0], { tema_id: 't1', asesor_id: null, perfiles: ['interesado_arriendo'], inmueble_numero: 645 });
Object.assign(convs[1], { tema_id: 't1', asesor_id: 'a-luis', perfiles: ['consignacion', 'propietario'], inmueble_numero: null });
Object.assign(convs[2], { tema_id: 't2', asesor_id: 'a-ana', perfiles: ['propietario', 'arrendatario'], inmueble_numero: 312 });
Object.assign(convs[3], { tema_id: 't1', asesor_id: null, perfiles: [], inmueble_numero: null, alerta: 'inmueble_no_identificado', requiere_atencion: true });
const conectadosDemo = [{ usuario_id: 'u1', nombre: 'Tú (demo)', disponible: true, puede_responder: true, soy_yo: true }, { usuario_id: 'u2', nombre: 'Ana Torres', disponible: false, puede_responder: true, soy_yo: false }];
convs.push({ id: 'c5', empresa_id: EMP, telefono: '573000009999', nombre: 'Cliente molesto (demo)', ia_activa: true, estado: 'ia', es_prueba: false, requiere_atencion: true, sin_leer: 3, motivo_pausa: 'Cliente molesto (dice que nadie le responde): «Le he escrito al asesor varias veces y no me responde»', ultimo_texto: 'Le he escrito al asesor varias veces y no me responde', ultimo_en: min(2), ultimo_cliente_en: min(2), tema_id: null, asesor_id: null, perfiles: ['interesado_compra'], inmueble_numero: 403 });
mensajes.push(m('c5', 3, 'salida', 'bot_anterior', 'Escríbale al asesor para confirmar ese dato.'), m('c5', 2, 'entrada', 'cliente', 'Le he escrito al asesor varias veces y no me responde'));
const tablas = { agenda_whatsapp_config: [cfg], agenda_wa_conversaciones: convs, agenda_wa_mensajes: mensajes, agenda_wa_temas: temas, agenda_wa_tema_asesores: [], agenda_ciudades: [{ id: 'ci1', nombre: 'Barranquilla' }, { id: 'ci2', nombre: 'Bogotá' }, { id: 'ci3', nombre: 'Medellín' }] };
function consulta(tabla) {
  const q = { filtros: [], orden: null, lim: 999 };
  const api = {
    select: () => api,
    eq: (k, v) => { if (!(tabla === 'agenda_wa_conversaciones' && k === 'empresa_id')) q.filtros.push([k, v]); return api; },
    order: (k, o) => { q.orden = [k, o?.ascending !== false]; return api; },
    limit: (n) => { q.lim = n; return api; },
    maybeSingle: () => Promise.resolve({ data: ejecutar()[0] || null, error: null }),
    then: (ok, ko) => Promise.resolve({ data: ejecutar(), error: null }).then(ok, ko),
  };
  const ejecutar = () => {
    let f = tablas[tabla].filter((r) => q.filtros.every(([k, v]) => r[k] === v || k === 'empresa_id'));
    if (q.orden) f = [...f].sort((a, b) => (String(a[q.orden[0]]) < String(b[q.orden[0]]) ? -1 : 1) * (q.orden[1] ? 1 : -1));
    return f.slice(0, q.lim);
  };
  return api;
}
const FOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#cfe8e4"/><rect x="60" y="70" width="200" height="110" fill="#fff" stroke="#008069" stroke-width="4"/><polygon points="50,70 160,20 270,70" fill="#008069"/><rect x="140" y="120" width="40" height="60" fill="#075e54"/></svg>');
const supabase = {
  storage: { from: () => ({ createSignedUrl: async (ruta) => ({ data: { signedUrl: ruta.endsWith('.svg') ? FOTO : '' } }) }) },
  from: consulta,
  rpc: async (nombre, p) => {
    if (nombre === 'agenda_wa_set_ia') {
      const c = convs.find((x) => x.id === p.p_conv);
      c.ia_activa = p.p_activa; c.estado = p.p_activa ? 'ia' : 'humano'; c.motivo_pausa = p.p_activa ? null : 'Pausada por un asesor';
      mensajes.push(m(c.id, 0, 'salida', 'sistema', p.p_activa ? 'La IA volvió a responder esta conversación.' : 'La IA quedó en pausa: atiende una persona.', { tipo: 'evento', id: 'e' + Date.now() }));
    }
    if (nombre === 'agenda_wa_resolver') {
      const c = convs.find((x) => x.id === p.p_conv);
      c.estado = p.p_resuelta ? 'cerrada' : (c.ia_activa ? 'ia' : 'humano'); c.nota_cierre = p.p_resuelta ? p.p_nota : null; c.sin_leer = 0;
      mensajes.push(m(c.id, 0, 'salida', 'sistema', p.p_resuelta ? 'Conversación marcada como resuelta.' : 'Conversación reabierta.', { tipo: 'evento', id: 'r' + Date.now() }));
    }
    if (nombre === 'agenda_wa_conectados') return { data: conectadosDemo, error: null };
    if (nombre === 'agenda_wa_set_disponible') conectadosDemo[0].disponible = p.p_disponible;
    if (nombre === 'agenda_wa_mi_asesor') return { data: 'a-yo', error: null };
    if (nombre === 'agenda_wa_destinos_transferencia') return { data: asesoresDemo, error: null };
    if (nombre === 'agenda_wa_tomar') {
      const c = convs.find((x) => x.id === p.p_conv);
      Object.assign(c, { asesor_id: 'a-yo', ia_activa: false, estado: 'humano', motivo_pausa: 'Atiende Tú (demo)', requiere_atencion: false, sin_leer: 0 });
      mensajes.push(m(c.id, 0, 'salida', 'sistema', 'Tú (demo) tomó la conversación.', { tipo: 'evento', id: 'tm' + Date.now() }));
    }
    if (nombre === 'agenda_wa_transferir') {
      const c = convs.find((x) => x.id === p.p_conv); const a = asesoresDemo.find((x) => x.id === p.p_asesor);
      Object.assign(c, { asesor_id: a.id, ia_activa: false, estado: 'humano', motivo_pausa: 'Atiende ' + a.nombre, requiere_atencion: true });
      mensajes.push(m(c.id, 0, 'salida', 'sistema', `Tú (demo) transfirió la conversación a ${a.nombre}${p.p_nota ? ': ' + p.p_nota : '.'}`, { tipo: 'evento', id: 'tr' + Date.now() }));
    }
    if (nombre === 'agenda_wa_cambiar_tema') convs.find((x) => x.id === p.p_conv).tema_id = p.p_tema;
    if (nombre === 'agenda_wa_etiquetar') Object.assign(convs.find((x) => x.id === p.p_conv), { perfiles: p.p_perfiles, inmueble_numero: p.p_inmueble });
    if (nombre === 'agenda_wa_guardar_temas') { /* demo: no guarda */ }
    if (nombre === 'agenda_wa_guardar_respuestas') cfg.respuestas_rapidas = p.p_respuestas;
    if (nombre === 'agenda_wa_ficha_inmueble') return { data: { existe: true, numero: p.p_numero || 645, tipo: 'Apartamento', tipo_oferta: 'Arriendo', zona: 'Victoria Norte', ciudad: 'Bogotá', habitaciones: 3, banos: 2, parqueaderos: 1, valor: 3200000, disponible: true, estado: 'Disponible', propietarios: ['Jorge Ramírez'], proximas_citas: [{ fecha: '2026-11-27', hora: '10:00' }] }, error: null };
    if (nombre === 'agenda_wa_marcar_leida') convs.find((x) => x.id === p.p_conv).sin_leer = 0;
    if (nombre === 'agenda_wa_guardar_config') Object.assign(cfg, p.p_datos);
    return { data: null, error: null };
  },
  functions: {
    invoke: async (_n, { body }) => {
      if (_n === 'whatsapp-redactar') {
        // Simulación de la revisión con IA (la real usa Claude y las reglas de la empresa).
        await new Promise((r) => setTimeout(r, 900));
        if (body.accion === 'prompt_base') return { data: { ok: true, reglas: 'REGLAS ORIGINALES (demo)…', info: 'INFORMACIÓN ORIGINAL (demo)…' }, error: null };
        const riesgo = /garantiz|seguro te aprueban|sin falta/i.test(body.texto);
        return { data: { ok: true, veredicto: riesgo ? 'no_enviar' : 'mejorar',
          texto_sugerido: riesgo ? 'Hola Carolina 👋 Con gusto te ayudo. La aprobación del estudio depende del análisis de la aseguradora, así que no puedo asegurártela, pero sí acompañarte en todo el proceso. ¿Te parece si empezamos con los documentos?' : 'Hola Carolina 👋 Claro que sí, podemos visitarlo el sábado. ¿Qué hora te queda mejor: 10:00 a. m. o 2:00 p. m.? Te dejo el enlace para reservar: https://citas.patrimonios.co/inmuebles/645',
          cambios: riesgo ? ['Quité la garantía de aprobación: no se puede prometer.', 'Pasé a un siguiente paso concreto para que el cliente avance.'] : ['Corregí tildes y puntuación.', 'Agregué dos opciones de hora: es más fácil responder y decidir.', 'Incluí el enlace de reserva del inmueble.'],
          alertas: riesgo ? ['Prometer la aprobación del estudio de arrendamiento va contra las normas de la empresa y puede inducir al error al cliente.'] : [],
          lo_que_espera_el_cliente: 'Confirmar que sí puede ir el sábado y saber cómo reservar sin complicaciones.' }, error: null };
      }
      const c = convs.find((x) => x.id === body.conversacion_id);
      if (body.enlace?.tipo === 'ficha') {
        const nums = String(body.enlace.inmuebles).split(/[^0-9]+/).filter(Boolean);
        nums.forEach((n) => mensajes.push(m(c.id, 0, 'salida', 'asesor', '🏠 Inmueble ' + n + '\n📍 Chapinero, Bogotá\n🛏 3 alcobas\nhttps://citas.patrimonios.co/inmuebles/' + n, { autor_nombre: 'Tú (demo)', id: 'f' + n + Date.now() })));
        Object.assign(c, { alerta: null, asesor_id: c.asesor_id || 'a-yo', inmueble_numero: Number(nums[0]), inmuebles_ofrecidos: nums.map(Number), ultimo_en: new Date().toISOString() });
        return { data: { ok: true }, error: null };
      }
      if (body.enlace) {
        const t = body.enlace.tipo === 'cita' ? `Aquí puedes ver el inmueble Nº ${body.enlace.inmueble} y reservar tu visita en el horario que prefieras:\nhttps://citas.patrimonios.co/inmuebles/${body.enlace.inmueble}` : 'Con gusto. Para ofrecernos tu inmueble, llena este formulario:\nhttps://citas.patrimonios.co/consignar?empresa=patrimonios';
        mensajes.push(m(c.id, 0, 'salida', 'asesor', t, { autor_nombre: 'Tú (demo)', id: 'l' + Date.now() }));
        if (c.alerta) mensajes.push(m(c.id, 0, 'salida', 'sistema', 'Tú (demo) envió el enlace (la IA no había identificado el inmueble; queda como caso para corregir).', { tipo: 'evento', id: 'le' + Date.now() }));
        Object.assign(c, { alerta: null, asesor_id: c.asesor_id || 'a-yo', ultimo_texto: t.split('\n')[0], ultimo_en: new Date().toISOString(), inmueble_numero: body.enlace.tipo === 'cita' ? Number(body.enlace.inmueble) : c.inmueble_numero });
        return { data: { ok: true }, error: null };
      }
      const texto = body.texto || 'Plantilla enviada';
      mensajes.push(m(c.id, 0, 'salida', 'asesor', texto, { autor_nombre: 'Tú (demo)', id: 'a' + Date.now() }));
      c.ultimo_texto = texto; c.ultimo_en = new Date().toISOString(); c.ia_activa = false; c.estado = 'humano'; c.motivo_pausa = 'Atiende Tú (demo)';
      return { data: { ok: true }, error: null };
    },
  },
};
const toastEl = document.getElementById('v-toast');
const toast = (t) => { toastEl.textContent = t; toastEl.style.display = 'block'; setTimeout(() => { toastEl.style.display = 'none'; }, 2600); };
const permisos = new Set(['whatsapp.ver', 'whatsapp.responder', 'whatsapp.configurar', 'whatsapp.ver_todas', 'whatsapp.tomar', 'whatsapp.transferir', 'whatsapp.transferir_todos']);
renderWhatsapp({ el: document.getElementById('v-main'), supabase, empresaId: EMP, toast, puedeFn: (k) => permisos.has(k) });
