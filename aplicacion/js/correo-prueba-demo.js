// Demostración de los botones de correo de prueba con datos inventados (no toca la base ni envía correos). Solo para el servidor local.
import { renderEstudios } from './estudios-mercado.js';

const log = (t) => { document.getElementById('demo-log').textContent = t; };
const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const filas = [
  { id: 'e1', empresa_id: 'demo', numero_inmueble: 645, origen: 'propietario', estado: 'listo', creado_en: new Date().toISOString(), propietario_nombre: 'Marta Gutiérrez', propietario_email: 'marta@ejemplo.co', archivo_path: 'demo/e1.pdf', archivo_nombre: 'estudio-645.pdf' },
  { id: 'e2', empresa_id: 'demo', numero_inmueble: 712, origen: 'informe', estado: 'pendiente', creado_en: new Date().toISOString(), propietario_nombre: '', propietario_email: '' },
];
const consulta = () => {
  const api = { select: () => api, eq: () => api, in: () => api, order: () => api, limit: () => api, update: () => api, insert: () => api, then: (ok) => Promise.resolve({ data: filas, error: null }).then(ok) };
  return api;
};
const supabase = {
  from: consulta,
  functions: { invoke: async (nombre, { body }) => {
    log(`Se llamaría a la función «${nombre}» con ${JSON.stringify(body)}.\nCon prueba:true el correo llega SOLO al usuario que pulsó el botón, con asunto «[PRUEBA] …», y no cambia ningún estado.`);
    return { data: { ok: true, prueba: true, enviado_a: 'tu-correo@patrimonios.co' }, error: null };
  } },
  rpc: async (nombre, p) => { log(`Se crearía un ticket (${nombre}):\n  Título: ${p.p_titulo}\n  Descripción: ${p.p_descripcion}`); return { data: { numero: 128 }, error: null }; },
};
window.prompt = () => 'La imagen del encabezado se ve cortada en el celular.';
window.confirm = () => true;
renderEstudios({ el: document.getElementById('v-main'), supabase, empresaId: 'demo', escape, icon: () => '', refreshIcons: () => {} });
