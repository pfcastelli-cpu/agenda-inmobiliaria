import { supabase } from './cliente-supabase.js';
import { htmlLlegada, registrarLlegada } from './llegada-cita.js';
import { htmlBotonRadicar, enviarRadicacion } from './radicacion-cita.js';
import { htmlConfirmacionArrendatario } from './confirmacion-arrendatario.js';
import { abrirVisorEncuestaDesdeUrl } from './visor-encuesta.js';
import { claveHorario, revisarCruce, htmlAvisoCruce, puedeCruzar, estadoReunion, htmlCampoReunion, crearEnlaceReunion, htmlEnlaceReunion } from './citas-cruce-virtual.js';
import { ORIGENES_CAPTACION, cargarCiudadesYZonas, buscarHorariosCaptacion, seleccionarHorario, htmlCiudadYZona, htmlHorariosCaptacion } from './captacion-horarios.js';
import { renderPendientes, reiniciarPendientes, fijarTipoPendientes } from './pendientes.js';
import { renderEstudios } from './estudios-mercado.js';
import { enviarPrueba, reportarProblemaCorreo } from './correo-prueba.js';
import { renderCasos, abrirCasosEn } from './casos-inmuebles.js';
import { renderLeads } from './leads.js';
import { renderMiDisponibilidad } from './mi-disponibilidad.js';
import { renderWhatsapp } from './whatsapp-bandeja.js';
import { iniciarPresenciaWhatsapp, detenerPresenciaWhatsapp } from './whatsapp-presencia.js';
import { renderPropuestasCompra } from './propuestas-compra.js';
import { renderTickets, reiniciarTickets, abrirTicket } from './tickets.js';
import { montarInformeDemanda } from './informe-demanda.js';
import { puede } from './permisos.js';
import { mejorarTablas, subirGraficas } from './tablas-ordenables.js';
import { renderAuditoria } from './auditoria.js';
import { solicitudesTab, saludTab } from './admin-propietarios.js';
import { renderCambios } from './cambios-publicacion.js';
import { agregarBuscadorSelect, textoBusqueda } from './buscador-inmuebles.js';
import { crearApiSoporte } from './soporte-comun/api.js';
import { montarCampana } from './soporte-comun/campana.js';
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  createIcons,
  ExternalLink,
  Eye,
  FolderKanban,
  FolderOpen,
  History,
  House,
  Inbox,
  MapPin,
  Phone,
  LifeBuoy,
  ListChecks,
  Mail,
  MailCheck,
  MapPinOff,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Send,
  Star,
  Store,
  Upload,
  UserRound,
  Users,
} from 'lucide';

const icons = {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  ExternalLink,
  Eye,
  FolderKanban,
  FolderOpen,
  History,
  House,
  Inbox,
  MapPin,
  Phone,
  LifeBuoy,
  ListChecks,
  Mail,
  MailCheck,
  MapPinOff,
  MessageCircle,
  Plus,
  Search,
  ShieldCheck,
  Send,
  Star,
  Store,
  Upload,
  UserRound,
  Users,
};

let iniciada = false;
let contexto = null; // { empresaId, rol, nombreEmpresa }
let inmueblesCache = null;
let asesoresCache = null;
let coberturasCache = null;
let configPublicaCache = null;
let buscarInmueblesDebounce = null;
let buscarBitacoraDebounce = null;

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
// Botones junto a «Enviar informe»: la prueba llega solo a quien la pide; «Reportar» abre un ticket sobre ese correo.
const botonesPruebaInforme = (inm) => `<button type="button" class="v-link" data-prueba-informe="${inm.id}" style="display:inline" title="Te llega a ti el mismo correo, para ver cómo lo recibirá el propietario">${icon('mail-check')}Enviarme prueba</button> <button type="button" class="v-link" data-reportar-informe="${inm.numero_inmueble}" style="display:inline" title="Algo del correo se ve mal o no funciona">${icon('life-buoy')}Reportar</button>`;
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const hora = (t) => (t ? String(t).slice(0, 5) : '');
const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const addDiasISO = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dateLabel = (iso) => new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));
const DIAS_CORTOS_LUN = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const inicioSemanaISO = (iso) => {
  const d = new Date(iso + 'T12:00:00Z');
  const dow = d.getUTCDay(); // 0=domingo..6=sábado
  const offset = dow === 0 ? -6 : 1 - dow; // la semana empieza en lunes
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const addMesesISO = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const mesLabel = (iso) => new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));

// Campana de avisos de soporte (respuestas, ticket resuelto, recordatorios). Vive en el encabezado mientras haya sesión.
let campanaSoporte = null;
function montarCampanaSoporte(root) {
  const cabecera = root.querySelector('.v-header');
  if (!cabecera || campanaSoporte) return;
  campanaSoporte = montarCampana({
    contenedor: cabecera,
    api: crearApiSoporte(supabase),
    onAbrir: (aviso) => {
      if (!aviso.ticket_id) return;
      abrirTicket(aviso.ticket_id);
      setView('soporte');
    },
  });
}

export function detenerAgendaReal() {
  iniciada = false;
  reiniciarPendientes();
  reiniciarTickets();
  campanaSoporte?.destruir();
  campanaSoporte = null;
  contexto = null;
  inmueblesCache = null;
  todosInmueblesCache = null;
  asesoresCache = null;
  coberturasCache = null;
  configPublicaCache = null;
}

export function iniciarAgendaReal(acceso) {
  const membresia = acceso?.membresia;
  if (!membresia?.empresa?.id) return;
  contexto = { empresaId: membresia.empresa.id, rol: membresia.rol, nombreEmpresa: membresia.empresa.nombre };
  inmueblesCache = null;
  todosInmueblesCache = null;
  asesoresCache = null;
  coberturasCache = null;
  configPublicaCache = null;
  cargarDominioPublico();

  const root = document.getElementById('visita-app');
  const insignia = root.querySelector('.v-header .v-demo');
  if (insignia) insignia.textContent = 'Datos reales';
  const pie = root.querySelector('.v-footnote');
  if (pie) pie.textContent = 'Datos reales · las citas y cancelaciones quedan guardadas';
  const ETIQUETAS_NAV = { agenda: 'Agenda', properties: 'Inmuebles', team: 'Mi equipo', informes: 'Informes', bitacora: 'Historial de cambios', pendientes: 'Por atender', asambleas: 'Asambleas', casos: 'Trámites', leads: 'Leads', estudios: 'Estudios', soporte: 'Ayuda', disponibilidad: 'Mi disponibilidad', whatsapp: 'WhatsApp', propietarios: 'Propietarios', salud: 'Salud', auditoria: 'Seguridad' };
  root.querySelectorAll('[data-view]').forEach((b) => {
    // El icono puede ser aún <i data-lucide> o ya el <svg> en que Lucide lo convirtió (si esta función corre otra vez): se conserva en ambos casos.
    const textoIcono = b.querySelector('i, svg');
    const etiqueta = ETIQUETAS_NAV[b.dataset.view] || '';
    b.textContent = '';
    if (textoIcono) b.appendChild(textoIcono);
    b.appendChild(document.createTextNode(etiqueta));
    // Mientras se confirma la configuración real de la empresa, se asume el valor
    // por defecto (Equipo solo para administradores) para evitar que se vea un
    // instante y luego se oculte. Informes usa el mismo criterio que el botón
    // "No disponible" de la ficha del inmueble (administrador/coordinador).
    // El rol base manda para los datos; el permiso del rol solo afina qué pestañas se muestran.
    if (b.dataset.view === 'team') b.hidden = contexto.rol !== 'administrador' || !puede('equipo.ver');
    // Informes, Historial de cambios (bitácora) y Seguridad (registro) comparten un solo botón del menú; los otros dos son pestañas.
    if (b.dataset.view === 'informes') b.hidden = pestanasInformes().length === 0;
    if (b.dataset.view === 'bitacora' || b.dataset.view === 'auditoria') b.hidden = true;
    // Pendientes lo ve todo el equipo; la base de datos decide cuáles le salen a cada uno.
    if (b.dataset.view === 'pendientes') b.hidden = false;
    // Solicitudes de propietarios y salud de los inmuebles: administrador y coordinador.
    // Propietarios, Estudios y Salud ya no van en el menú: son pestañas dentro de Pendientes.
    if (['propietarios', 'cambios', 'salud', 'estudios', 'negociaciones'].includes(b.dataset.view)) b.hidden = true;
    // Asambleas ya no es un botón aparte: es una pestaña dentro de Casos (tenerlo dos veces confundía).
    if (b.dataset.view === 'asambleas') b.hidden = true;
    // Casos (terminaciones, mantenimientos, PQRs, asambleas): administración y coordinación.
    if (b.dataset.view === 'casos') b.hidden = contexto.rol !== 'administrador' && contexto.rol !== 'coordinador';
    // Leads de portales: administración y coordinación (la base aplica la misma regla).
    if (b.dataset.view === 'leads') b.hidden = contexto.rol !== 'administrador' && contexto.rol !== 'coordinador';
    // Soporte (tickets): lo ve todo el equipo.
    if (b.dataset.view === 'soporte') b.hidden = false;
    // Mi disponibilidad: quien tenga el permiso (el administrador lo da o quita por rol) edita su jornada y sus ausencias.
    if (b.dataset.view === 'disponibilidad') b.hidden = !puede('disponibilidad.editar_propia');
    // WhatsApp (bandeja del bot y ajustes del interruptor): según los permisos whatsapp.* del rol.
    if (b.dataset.view === 'whatsapp') b.hidden = !puede('whatsapp.ver');
  });

  // Presencia y alerta global de WhatsApp (solo si la persona puede ver WhatsApp).
  if (puede('whatsapp.ver')) iniciarPresenciaWhatsapp({ supabase, empresaId: contexto.empresaId, vistaActual: () => state.view, irAWhatsapp: () => setView('whatsapp') });
  else detenerPresenciaWhatsapp();

  { const bp = root.querySelector('.v-nav button[data-view=pendientes]'); if (bp) { const m = document.createElement('span'); m.className = 'v-contador'; m.setAttribute('data-contador-propietarios', ''); m.hidden = true; bp.appendChild(m); } }
  actualizarContadorPropietarios();
  state.view = 'agenda';
  // Enlace de un aviso por correo: ?vista=whatsapp&conv=<id> abre directo esa conversación.
  try { const q = new URLSearchParams(window.location.search); if (q.get('vista') === 'whatsapp' && puede('whatsapp.ver')) { const c = q.get('conv'); if (c && /^[0-9a-f-]{36}$/i.test(c)) sessionStorage.setItem('wa_abrir', c); state.view = 'whatsapp'; window.history.replaceState(null, '', window.location.pathname); } } catch { /* sin enlace directo */ }
  state.asesorFiltro = 'all';
  state.filtroInicialAsesorAplicado = false;
  state.fecha = hoyISO();
  state.inmueble = null;
  state.slot = null;
  state.cliente = '';
  state.telefono = '';
  state.correo = '';
  montarCampanaSoporte(root);

  if (iniciada) {
    render();
    abrirVisorEncuestaDesdeUrl();
    return;
  }
  iniciada = true;
  adjuntarEventos(root);
  render();
  abrirVisorEncuestaDesdeUrl();
}

const state = {
  view: 'agenda',
  vistaAgenda: 'dia', // dia | semana | mes
  fecha: hoyISO(),
  asesorFiltro: 'all',
  query: '',
  ciudadFiltro: 'all',
  modoFiltro: 'all',
  mostrarNoDisponibles: false,
  pagina: 0,
  limite: 6,
  inmueble: null,
  fechaVisita: null,
  slots: [],
  slot: null,
  cargandoSlots: false,
  cliente: '',
  telefono: '',
  correo: '',
  cancelId: null,
  successId: null,
  citasHoy: [],
  cargandoCitas: false,
  errorReserva: '',
  moveId: null,
  moveFecha: '',
  moveHora: '',
  moveError: '',
  moveForzable: false,
  completarId: null,
  interna: { tipo: 'inventario', asesorId: '', inmuebleId: '', direccionLibre: '', ciudadLibre: '', fecha: hoyISO(), hora: '09:00', duracion: '', titulo: '', notas: '', coberturaId: '', ciudadId: '', propietarioNombre: '', propietarioTelefono: '', tipoInmuebleCaptacion: '', valorEstimado: '', origenCaptacion: '', contactoNombre: '', contactoTelefono: '', contactoEmail: '', mandatoExclusivo: false, slotsCaptacion: [], slotSeleccionado: null, buscandoSlots: false, errorSlots: '', virtual: false, enlace: '', cruce: null, cruceClave: '', cruceOk: '' },
  errorInterna: '',
  restriccionId: null,
  errorRestriccion: '',
  noDisponibleId: null,
  noDisponibleEnviando: false,
  errorNoDisponible: '',
  reactivarId: null,
  errorReactivar: '',
  informesEditandoAlertas: false,
  informesArriendoInput: '',
  informesVentaInput: '',
  informesGuardandoAlertas: false,
  informesErrorAlertas: '',
  bitacoraSub: 'citas',
  bitacoraDesde: null,
  bitacoraHasta: null,
  bitacoraAsesorFiltro: 'all',
  bitacoraAccionFiltro: 'all',
  bitacoraCalifMin: 'all',
  bitacoraTexto: '',
  bitacoraPagina: 0,
  bitacoraLimite: 20,
  bitacoraFilas: [],
  bitacoraTotal: 0,
  bitacoraCargando: false,
  bitacoraError: '',
};

const TIPOS_CITA = {
  visita_cliente: 'Visita con cliente',
  inventario: 'Inventario',
  inspeccion: 'Inspección / revisión',
  captacion: 'Captación de inmueble nuevo',
  otro: 'Otra actividad',
  entrega_inmueble: 'Entrega o recibo de inmueble',
  llaves: 'Entrega / devolución de llaves',
  firma_contrato: 'Firma de contrato',
  fotografia: 'Fotografía / video',
  mantenimiento: 'Mantenimiento / proveedor',
  reunion_cliente: 'Reunión con propietario o arrendatario',
  tramite: 'Diligencia o trámite',
  reunion_interna: 'Capacitación / reunión interna',
};
// Tipos de actividad interna (sql/044). El inmueble es obligatorio solo donde la actividad ocurre en un inmueble del catálogo;
// en los demás se puede dar una dirección libre o solo un título. Los de contacto piden nombre, celular y correo de la persona.
const DURACION_POR_TIPO = { fotografia: 90, entrega_inmueble: 60, firma_contrato: 60, mantenimiento: 60, tramite: 60, reunion_interna: 60, reunion_cliente: 45, llaves: 30 };
const TIPOS_CON_INMUEBLE = ['visita_cliente', 'inventario', 'inspeccion', 'entrega_inmueble', 'fotografia', 'mantenimiento'];
const TIPOS_CON_CONTACTO = ['visita_cliente', 'entrega_inmueble', 'llaves', 'firma_contrato', 'reunion_cliente', 'mantenimiento', 'fotografia'];
const ETIQUETA_CONTACTO = { mantenimiento: 'Proveedor o quien da acceso', fotografia: 'Quién abre el inmueble', llaves: 'Quién entrega o recibe las llaves', firma_contrato: 'Firmante principal' };
const AYUDA_TIPO = {
  visita_cliente: 'Visita de un cliente a un inmueble con el asesor que tú elijas (cualquier asesor, administrador o coordinador activo), sin importar quién captó el inmueble ni en qué ciudad trabaja.',
  inventario: 'Se recorre el inmueble y se deja constancia de lo que hay (entrada o salida de un arrendatario).',
  entrega_inmueble: 'Entrega formal del inmueble al arrendatario o al propietario, o recibo de vuelta.',
  inspeccion: 'Revisión del estado de un inmueble ya arrendado, avalúo o visita técnica.',
  fotografia: 'Sesión de fotos o video del inmueble para publicarlo.',
  mantenimiento: 'Visita de un proveedor o reparación en el inmueble.',
  captacion: 'Visita a un propietario que quiere consignar su inmueble. Se buscan horarios libres de los asesores de la ciudad.',
  llaves: 'Solo pasar o recibir llaves, sin recorrer el inmueble.',
  firma_contrato: 'Firma de un contrato de arrendamiento, compraventa o administración.',
  reunion_cliente: 'Reunión con un propietario o arrendatario (cobro, negociación, seguimiento).',
  tramite: 'Diligencia fuera de la oficina: notaría, curaduría, banco, administración.',
  reunion_interna: 'Capacitación o reunión del equipo, sin clientes.',
  otro: 'Cualquier otra actividad que ocupe tiempo del asesor.',
};
// Muestra el error del formulario y lo lleva a la vista (en el celular quedaba fuera de pantalla, abajo).
function errorInterno(texto) {
  state.errorInterna = texto;
  render();
  if (texto) document.getElementById('v-interna-error')?.scrollIntoView({ block: 'center' });
}
const GRUPOS_TIPO = [
  ['En un inmueble', [['visita_cliente', 'Visita de un cliente (elijo el asesor)'], ['inventario', 'Inventario (entrada o salida del inmueble)'], ['entrega_inmueble', 'Entrega o recibo de inmueble'], ['inspeccion', 'Inspección, avalúo o visita técnica'], ['fotografia', 'Fotografía / video'], ['mantenimiento', 'Mantenimiento / visita de proveedor']]],
  ['Captar un inmueble nuevo', [['captacion', 'Captación de un inmueble nuevo (cambia el formulario)']]],
  ['Con propietarios y clientes', [['llaves', 'Entrega / devolución de llaves'], ['firma_contrato', 'Firma de contrato'], ['reunion_cliente', 'Reunión con propietario o arrendatario']]],
  ['Otras', [['tramite', 'Diligencia o trámite (notaría, curaduría, banco…)'], ['reunion_interna', 'Capacitación / reunión interna'], ['otro', 'Otra actividad']]],
];

const minutosHora = (valor) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(valor || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const horaDesdeMinutos = (valor) => `${String(Math.floor(valor / 60)).padStart(2, '0')}:${String(valor % 60).padStart(2, '0')}`;
const duracionInterna = (it) => Number(it.duracion) || DURACION_POR_TIPO[it.tipo] || Number(configPublicaCache?.duracionVisitaMinutos) || 60;

function conflictosLocalesAgenda(it, citas) {
  const inicio = minutosHora(it.hora);
  if (!it.asesorId || inicio == null) return [];
  const fin = inicio + duracionInterna(it);
  return citas.filter((c) => {
    const cInicio = minutosHora(c.hora_inicio);
    const cFin = minutosHora(c.hora_fin);
    return c.asesor_id === it.asesorId && cInicio != null && cFin != null && cInicio < fin && cFin > inicio;
  });
}

function htmlAgendaMiniatura(it, citas, asesores) {
  const asesor = asesores.find((a) => a.id === it.asesorId);
  const delDia = citas.filter((c) => c.asesor_id === it.asesorId);
  const conflictos = conflictosLocalesAgenda(it, citas);
  const inicioVista = 7 * 60;
  const finVista = 20 * 60;
  const posicion = (inicio, fin) => {
    const left = Math.max(0, Math.min(100, ((inicio - inicioVista) / (finVista - inicioVista)) * 100));
    const right = Math.max(left + 3, Math.min(100, ((fin - inicioVista) / (finVista - inicioVista)) * 100));
    return `left:${left}%;width:${right - left}%`;
  };
  const bloque = (c, clase = '') => {
    const inicio = minutosHora(c.hora_inicio) ?? inicioVista;
    const fin = minutosHora(c.hora_fin) ?? inicio + 60;
    const titulo = c.titulo || (c.agenda_inmuebles?.numero_inmueble ? `Inmueble #${c.agenda_inmuebles.numero_inmueble}` : TIPOS_CITA[c.tipo_cita] || 'Actividad');
    return `<div class="v-agenda-minibar ${clase}" style="${posicion(inicio, fin)}" title="${escape(`${horaFmt(c.hora_inicio)}–${horaFmt(c.hora_fin)} · ${titulo}`)}"><span>${escape(horaFmt(c.hora_inicio))}</span><b>${escape(titulo)}</b></div>`;
  };
  const propuesta = it.asesorId && it.hora ? { hora_inicio: it.hora, hora_fin: horaDesdeMinutos((minutosHora(it.hora) ?? inicioVista) + duracionInterna(it)), titulo: 'Esta actividad', tipo_cita: 'otro' } : null;
  return `<section class="v-agenda-mini ${conflictos.length ? 'v-agenda-mini-cruce' : ''}" aria-label="Agenda del asesor para el día">
    <div class="v-agenda-minihead"><div><strong>Agenda de ${asesor ? escape(asesor.nombre) : 'ese día'}</strong><span>${escape(dateLabel(it.fecha))}</span></div><span class="v-agenda-minirange">07:00 · 20:00</span></div>
    ${!it.asesorId ? '<p class="v-note">Elige un asesor para ver su agenda.</p>' : `<div class="v-agenda-minitrack"><span class="v-agenda-gridline" style="left:0%"></span><span class="v-agenda-gridline" style="left:23.08%"></span><span class="v-agenda-gridline" style="left:46.15%"></span><span class="v-agenda-gridline" style="left:69.23%"></span><span class="v-agenda-gridline" style="left:92.31%"></span>${delDia.map((c) => bloque(c)).join('')}${propuesta ? bloque(propuesta, conflictos.length ? 'v-agenda-minibar-cruce' : 'v-agenda-minibar-propuesta') : ''}</div>
      <div class="v-agenda-minilegend"><span><i class="v-agenda-swatch"></i>Citas existentes: ${delDia.length}</span>${propuesta ? `<span><i class="v-agenda-swatch v-agenda-swatch-propuesta"></i>Esta actividad · ${duracionInterna(it)} min</span>` : ''}</div>
      ${conflictos.length ? `<p class="v-agenda-miniwarning" role="alert">Hay ${conflictos.length === 1 ? 'una cita' : `${conflictos.length} citas`} que se cruza${conflictos.length === 1 ? '' : 'n'} con este horario. El sistema lo volverá a validar al guardar.</p>` : '<p class="v-agenda-minifree">No se ve un cruce con las citas cargadas para ese día.</p>'}`}
  </section>`;
}

async function cargarDominioPublico() {
  if (configPublicaCache !== null) return configPublicaCache;
  const { data } = await supabase
    .from('agenda_configuracion')
    .select('dominio_publico, plantilla_enlace_inmueble, formato_hora, duracion_visita_minutos, equipo_visible_roles, dias_alerta_sin_citas_arriendo, dias_alerta_sin_citas_venta, logo_url, correo_modo_pruebas, correo_pruebas_destino')
    .eq('empresa_id', contexto.empresaId)
    .maybeSingle();
  const { data: dBoton } = await supabase.from('agenda_configuracion').select('mostrar_boton_llegada').eq('empresa_id', contexto.empresaId).maybeSingle();
  configPublicaCache = {
    botonLlegada: dBoton?.mostrar_boton_llegada === true,
    dominioPublico: data?.dominio_publico || 'citas.patrimonios.co',
    plantillaEnlaceInmueble: data?.plantilla_enlace_inmueble || '',
    formatoHora: data?.formato_hora === '24h' ? '24h' : '12h',
    duracionVisitaMinutos: Number(data?.duracion_visita_minutos) || 60,
    logoUrl: data?.logo_url || '',
    modoPruebas: data?.correo_modo_pruebas !== false,
    destinoPruebas: data?.correo_pruebas_destino || '',
    // Umbral (en días sin citas de cliente) que el panel de Informes usa para marcar
    // un inmueble como "requiere atención". Mientras no se configure, 30 días para
    // arriendo y 45 para venta son un punto de partida razonable, no una regla fija.
    diasAlertaArriendo: data?.dias_alerta_sin_citas_arriendo ?? 30,
    diasAlertaVenta: data?.dias_alerta_sin_citas_venta ?? 45,
    diasAlertaArriendoConfigurado: data?.dias_alerta_sin_citas_arriendo ?? null,
    diasAlertaVentaConfigurado: data?.dias_alerta_sin_citas_venta ?? null,
    equipoVisibleRoles: Array.isArray(data?.equipo_visible_roles) && data.equipo_visible_roles.length
      ? data.equipo_visible_roles
      : ['administrador'],
  };
  aplicarVisibilidadEquipo();
  aplicarLogoEncabezado();
  aplicarAvisoModoPruebas();
  return configPublicaCache;
}

// Franja fija y visible mientras el correo está en modo de pruebas: nadie debe creer que el cliente o el
// propietario reciben los correos cuando en realidad todos llegan a un solo buzón de pruebas.
// Se pide aparte (y con try/catch) para que, si esas columnas no se pueden leer, la agenda siga igual.
async function aplicarAvisoModoPruebas() {
  const app = root();
  if (!app || !contexto) return;
  app.querySelector('#v-aviso-pruebas')?.remove();
  app.classList.remove('v-con-pruebas');
  try {
    const { data } = await supabase
      .from('agenda_configuracion')
      .select('correo_modo_pruebas, correo_pruebas_destino')
      .eq('empresa_id', contexto.empresaId)
      .maybeSingle();
    if (!data || data.correo_modo_pruebas === false) return;
    const aviso = document.createElement('div');
    aviso.id = 'v-aviso-pruebas';
    aviso.setAttribute('role', 'status');
    aviso.textContent = `Modo de pruebas: los correos NO llegan a clientes ni propietarios; todos van a ${data.correo_pruebas_destino || 'el correo de pruebas'}.`;
    app.prepend(aviso);
    app.classList.add('v-con-pruebas');
  } catch {
    // sin aviso
  }
}

function aplicarLogoEncabezado() {
  const url = configPublicaCache?.logoUrl;
  const caja = document.querySelector('#visita-app .v-logo');
  if (!caja || !url) return;
  const img = document.createElement('img');
  img.src = url;
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => caja.classList.remove('v-logo-img'));
  img.addEventListener('load', () => caja.classList.add('v-logo-img'));
  caja.replaceChildren(img);
}

// Muestra u oculta el botón "Equipo" de la navegación interna según el rol del
// usuario actual y la lista de roles configurada por la empresa. Se llama con el
// valor por defecto (solo administradores) apenas se conoce el rol, y de nuevo
// cuando termina de cargar (o se invalida) la configuración real de la empresa.
function aplicarVisibilidadEquipo() {
  if (!contexto) return;
  const root = document.getElementById('visita-app');
  const botonEquipo = root?.querySelector('[data-view="team"]');
  if (!botonEquipo) return;
  const roles = configPublicaCache?.equipoVisibleRoles || ['administrador'];
  const visible = roles.includes(contexto.rol) && puede('equipo.ver');
  botonEquipo.hidden = !visible;
  if (!visible && state.view === 'team') {
    state.view = 'agenda';
    render();
  }
}

// Permite que otros módulos (p. ej. Configuración) avisen que el dominio público,
// el enlace del inmueble, el formato de hora o los roles con acceso a Equipo
// cambiaron, para que la vista no quede con el valor viejo hasta cerrar sesión.
export function invalidarDominioPublico() {
  configPublicaCache = null;
  if (contexto) cargarDominioPublico();
}

function linkPublico(numeroInmueble) {
  const plantilla = configPublicaCache?.plantillaEnlaceInmueble;
  if (plantilla && plantilla.includes('{numero}')) {
    return plantilla.replace(/\{numero\}/g, numeroInmueble);
  }
  const dominio = configPublicaCache?.dominioPublico || 'citas.patrimonios.co';
  return `https://${dominio}/inmuebles/${numeroInmueble}`;
}

// Lo que ve el propietario: la misma página pública que le llega por correo (/propietario/<token>).
function linkInformePropietario(inm) {
  if (!inm?.token_informe_propietario) return '';
  const dominio = configPublicaCache?.dominioPublico || 'citas.patrimonios.co';
  return `https://${dominio}/propietario/${inm.token_informe_propietario}`;
}
function enlaceVerInforme(inm, clase = 'v-link') {
  const url = linkInformePropietario(inm);
  return url ? `<a class="${clase}" href="${url}" target="_blank" rel="noopener" title="Ver el informe tal como lo ve el propietario">${icon('eye')}Ver informe</a>` : '';
}

function esMensajeTecnico(msg) {
  return /function|candidate|relation|column|syntax|operator|schema|constraint|duplicate key|null value|permission denied|violates|uuid|pg_|does not exist/i.test(msg || '');
}

function mensajeAmigable(error, generico) {
  const msg = error?.message || '';
  if (!msg || esMensajeTecnico(msg)) return generico;
  return msg;
}

function horaFmt(t) {
  const h24 = hora(t);
  if (!h24) return '';
  if ((configPublicaCache?.formatoHora || '12h') === '24h') return h24;
  const [hh, mm] = h24.split(':').map(Number);
  const ampm = hh >= 12 ? 'p. m.' : 'a. m.';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
}

async function cargarInmuebles() {
  if (inmueblesCache) return inmueblesCache;
  const { data, error } = await supabase
    .from('agenda_inmuebles')
    .select('*')
    .eq('empresa_id', contexto.empresaId)
    .eq('disponible', true)
    .eq('no_disponible_manual', false)
    .order('numero_inmueble');
  if (error) throw new Error('No se pudo cargar el inventario: ' + error.message);
  inmueblesCache = data || [];
  return inmueblesCache;
}

let todosInmueblesCache = null;
async function cargarTodosInmuebles() {
  if (todosInmueblesCache) return todosInmueblesCache;
  const { data, error } = await supabase
    .from('agenda_inmuebles')
    .select('*')
    .eq('empresa_id', contexto.empresaId)
    .order('numero_inmueble');
  if (error) throw new Error('No se pudo cargar el inventario: ' + error.message);
  todosInmueblesCache = data || [];
  return todosInmueblesCache;
}

// Inmuebles cuya coordenada no coincide con su dirección (función agenda_ubicaciones_dudosas, sql/014). Es solo
// una alerta: si la función no existe o falla, la lista sigue igual.
let ubicacionesDudosasCache = null;
async function cargarUbicacionesDudosas() {
  if (ubicacionesDudosasCache) return ubicacionesDudosasCache;
  const mapa = new Map();
  try {
    const { data } = await supabase.rpc('agenda_ubicaciones_dudosas', { p_empresa_id: contexto.empresaId });
    for (const f of data || []) mapa.set(f.inmueble_id, f);
  } catch {
    // sin alerta
  }
  ubicacionesDudosasCache = mapa;
  return mapa;
}
function avisoUbicacion(inm) {
  const f = ubicacionesDudosasCache?.get(inm.id);
  if (!f) return '';
  const km = Number(f.km) >= 10 ? Math.round(Number(f.km)) : Number(f.km).toFixed(1).replace('.', ',');
  return `<div class="v-geo-alerta" role="note">${icon('map-pin-off')}<span><strong>Ubicación dudosa:</strong> el punto del mapa queda a unos ${km} km de donde indica la dirección. Pídele a Sedi que lo corrija; mientras tanto, las rutas del correo pueden llevar a otro lugar.</span></div>`;
}

async function cargarAsesores() {
  if (asesoresCache) return asesoresCache;
  if (contexto.rol !== 'administrador') {
    // Fuera de administración la tabla de asesores no es legible (RLS, tiene datos sensibles): se usa la función con lo básico (sql/089).
    const { data: basico, error: errBasico } = await supabase.rpc('agenda_equipo_basico', { p_empresa: contexto.empresaId });
    if (errBasico) throw new Error('No se pudo cargar el equipo: ' + errBasico.message);
    asesoresCache = (basico || []).map((a) => ({ ...a, ciudadesTexto: '' }));
    if (contexto.rol === 'asesor' && !state.filtroInicialAsesorAplicado) {
      const yo = asesoresCache.find((a) => a.es_yo);
      if (yo) state.asesorFiltro = yo.id; // el asesor arranca viendo SU agenda; puede cambiar a «Todo el equipo»
      state.filtroInicialAsesorAplicado = true;
    }
    return asesoresCache;
  }
  const { data, error } = await supabase
    .from('agenda_asesores')
    .select('*, agenda_asesores_ciudades(agenda_ciudades(nombre))')
    .eq('empresa_id', contexto.empresaId)
    .order('nombre');
  if (error) throw new Error('No se pudo cargar el equipo: ' + error.message);
  asesoresCache = (data || []).map((a) => ({
    ...a,
    ciudadesTexto: (a.agenda_asesores_ciudades || []).map((x) => x.agenda_ciudades?.nombre).filter(Boolean).join(', ') || 'Sin ciudad asignada',
  }));
  return asesoresCache;
}

async function cargarCoberturas() {
  if (coberturasCache) return coberturasCache;
  const { data, error } = await supabase
    .from('agenda_coberturas')
    .select('*, agenda_ciudades(nombre)')
    .eq('empresa_id', contexto.empresaId)
    .order('nombre');
  if (error) throw new Error('No se pudieron cargar las coberturas: ' + error.message);
  coberturasCache = (data || []).map((cb) => ({ ...cb, ciudadNombre: cb.agenda_ciudades?.nombre || '' }));
  return coberturasCache;
}

// Para quien no es administrador la unión agenda_asesores(*) llega vacía (RLS): se completa con la lista básica del equipo.
async function conAsesorBasico(citas) {
  if (contexto.rol === 'administrador') return citas;
  const equipo = await cargarAsesores();
  return citas.map((c) => (c.agenda_asesores || !c.asesor_id ? c : { ...c, agenda_asesores: equipo.find((a) => a.id === c.asesor_id) || null }));
}

const CITA_COLUMNAS = 'id, empresa_id, inmueble_id, asesor_id, fecha, hora_inicio, hora_fin, cliente_nombre, cliente_telefono, cliente_email, estado, evento_calendar_id, notas, creado_por, creado_en, actualizado_en, tipo_cita, titulo, direccion_libre, ciudad_libre, motivo_cancelacion, cancelado_por, feedback_cliente, cobertura_id, tipo_inmueble_captacion, valor_estimado_captacion, mandato_exclusivo, origen_captacion, actualizado_por, arrendatario_avisado_en, arrendatario_avisado_por, reubicacion_pendiente_desde, es_prueba, reubicacion_vence_en, reubicacion_motivo, reubicacion_recordada_en, reubicacion_recordada2_en, cruce_autorizado, cruce_autorizado_por, modalidad, enlace_virtual, proveedor_virtual, virtual_evento_id, llegada_en, llegada_lat, llegada_lon, llegada_distancia_m, llegada_valida, radicacion_enviada_en, arrendatario_confirmado_en, arrendatario_recordado_en';

async function cargarCitas(fecha) {
  const { data, error } = await supabase
    .from('agenda_citas')
    // sin token_cliente/token_arrendatario: no se pueden leer desde el navegador (sql/055)
    .select(CITA_COLUMNAS + ', agenda_inmuebles(*), agenda_asesores(*)')
    .eq('empresa_id', contexto.empresaId)
    .eq('fecha', fecha)
    .neq('estado', 'cancelada')
    .order('hora_inicio');
  if (error) throw new Error('No se pudieron cargar las citas: ' + error.message);
  return await conAsesorBasico(data || []);
}

async function cargarCitasRango(fechaInicio, fechaFin) {
  const { data, error } = await supabase
    .from('agenda_citas')
    // sin token_cliente/token_arrendatario: no se pueden leer desde el navegador (sql/055)
    .select(CITA_COLUMNAS + ', agenda_inmuebles(*), agenda_asesores(*)')
    .eq('empresa_id', contexto.empresaId)
    .gte('fecha', fechaInicio)
    .lte('fecha', fechaFin)
    .neq('estado', 'cancelada')
    .order('fecha')
    .order('hora_inicio');
  if (error) throw new Error('No se pudieron cargar las citas: ' + error.message);
  return await conAsesorBasico(data || []);
}

function root() {
  return document.getElementById('visita-app');
}
function main() {
  return root().querySelector('#v-main');
}
// Acompañantes de cada visita (otros asesores o personas de la empresa). Se piden aparte para no frenar la agenda;
// si la tabla aún no existe (sql/065) simplemente no se muestran.
async function cargarConfirmacionesCliente() {
  const marcas = [...(root()?.querySelectorAll('[data-confirmacion-cliente]') || [])];
  if (!marcas.length) return;
  const { data, error } = await supabase.from('agenda_citas').select('id, cliente_confirmado_en').in('id', marcas.map((m) => m.dataset.confirmacionCliente));
  if (error) { marcas.forEach((m) => m.remove()); return; } // aún no se aplicó el SQL 062: no se muestra nada
  const confirmadas = new Set((data || []).filter((x) => x.cliente_confirmado_en).map((x) => x.id));
  marcas.forEach((m) => { m.textContent = confirmadas.has(m.dataset.confirmacionCliente) ? '✅ Confirmada por el cliente' : '⏳ Sin confirmar por el cliente'; });
}

// Verificación de las inspecciones con código de llegada y de salida (sql/076). Los códigos nunca llegan al navegador de quien inspecciona:
// solo se pueden probar con la función agenda_inspeccion_registrar_codigo. Si el SQL aún no está aplicado, el bloque desaparece.
// Código de identificación del asesor (sql/084): lo ve el asesor de la cita o quien tenga el permiso «agenda.ver_codigos» (con registro).
// En captaciones el propietario puede recibirlo por correo si lo pide: nunca se envía solo.
function htmlCodigoAsesor(id, conEnvio, conCobertura = false) {
  return `<div class="v-actions" style="margin-top:6px"><button type="button" data-codigo-asesor="${id}" title="Es el código que le dices a quien te recibe, para que sepa que eres de la empresa">${icon('shield-check')}Ver código de identificación</button>${conEnvio ? `<button type="button" data-codigo-enviar="${id}" title="Solo si el propietario lo pide: le llega por correo con tu nombre y la hora de la cita">${icon('mail')}Enviar el código al propietario</button>` : ''}${conCobertura ? `<button type="button" data-fuera-cobertura="${id}" title="Si el inmueble queda fuera de la zona donde trabajamos: se cancela la cita y se le avisa amablemente al propietario">${icon('map-pin-off')}Fuera de zona de cobertura</button>` : ''}</div><p class="v-note" data-codigo-caja="${id}" style="margin:6px 0 0"></p>`;
}
function cargarCaptaciones() {
  [...(root()?.querySelectorAll('[data-captacion-codigo]') || [])].forEach((h) => {
    h.innerHTML = htmlCodigoAsesor(h.dataset.captacionCodigo, h.dataset.conCorreo === '1', true);
  });
  refreshIcons();
}

async function cargarInspecciones() {
  cargarCaptaciones();
  const huecos = [...(root()?.querySelectorAll('[data-inspeccion]') || [])];
  if (!huecos.length) return;
  const ids = huecos.map((h) => h.dataset.inspeccion);
  let { data, error } = await supabase.from('agenda_citas').select('id, entrada_verificada_en, salida_verificada_en, entrada_manual_motivo, salida_manual_motivo').in('id', ids);
  // Si el SQL 084 aún no está aplicado, faltan las columnas del motivo: se reintenta sin ellas.
  if (error) ({ data, error } = await supabase.from('agenda_citas').select('id, entrada_verificada_en, salida_verificada_en').in('id', ids));
  if (error) { huecos.forEach((h) => h.remove()); return; }
  const hoy = hoyISO();
  const hora = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  huecos.forEach((h) => {
    const fila = (data || []).find((x) => x.id === h.dataset.inspeccion) || {};
    const id = h.dataset.inspeccion;
    const avisar = h.dataset.conInmueble ? `<div class="v-actions" style="margin-top:6px"><button type="button" data-insp-avisar="${id}" title="Le llega un correo con la fecha y el enlace donde verá sus códigos de seguridad">${icon('mail')}Avisar al arrendatario</button></div>` : '';
    const entrada = (momento, texto) => `<label class="v-field" style="margin-top:6px">${texto}<input type="text" inputmode="numeric" maxlength="4" pattern="[0-9]*" class="v-input" data-insp-codigo="${id}" placeholder="0000" style="max-width:120px;letter-spacing:6px;font-size:20px;text-align:center"></label><div class="v-actions"><button type="button" class="v-primary" data-insp-registrar="${id}" data-momento="${momento}">${momento === 'entrada' ? 'Registrar llegada' : 'Registrar salida'}</button></div>`;
    let cuerpo;
    if (fila.salida_verificada_en) {
      const min = Math.max(0, Math.round((new Date(fila.salida_verificada_en) - new Date(fila.entrada_verificada_en)) / 60000));
      cuerpo = `<p class="v-note" style="margin:6px 0 0">✅ Inspección verificada: llegada ${hora(fila.entrada_verificada_en)}, salida ${hora(fila.salida_verificada_en)} · duró ${min} min.</p>`;
    } else if (fila.entrada_verificada_en) {
      cuerpo = `<p class="v-note" style="margin:6px 0 0">✅ Llegada registrada a las ${hora(fila.entrada_verificada_en)}.</p>${entrada('salida', 'Al terminar, escribe el código de SALIDA que te dicta el arrendatario')}`;
    } else if (h.dataset.fecha === hoy) {
      cuerpo = `<p class="v-note" style="margin:6px 0 0">🔐 Al llegar, el arrendatario te dicta un código de 4 números.</p>${entrada('entrada', 'Código de LLEGADA')}`;
    } else {
      cuerpo = `<p class="v-note" style="margin:6px 0 0">🔐 El día de la inspección, el arrendatario te dictará un código de llegada y otro de salida, y tú los registras aquí.</p>`;
    }
    // Si algo falló (arrendatario ausente, sin correo, código perdido), la coordinación puede registrar sin código dejando el motivo escrito.
    const puedeManual = contexto.rol === 'administrador' || contexto.rol === 'coordinador';
    const manual = !fila.salida_verificada_en && puedeManual ? `<div class="v-actions" style="margin-top:6px"><button type="button" data-insp-manual="${id}" data-momento="${fila.entrada_verificada_en ? 'salida' : 'entrada'}" title="Solo si algo falló: queda guardado quién lo hizo y el motivo">Registrar ${fila.entrada_verificada_en ? 'la salida' : 'la llegada'} sin código…</button></div>` : '';
    const motivos = [fila.entrada_manual_motivo ? `Llegada sin código: ${escape(fila.entrada_manual_motivo)}` : '', fila.salida_manual_motivo ? `Salida sin código: ${escape(fila.salida_manual_motivo)}` : ''].filter(Boolean).join(' · ');
    h.innerHTML = cuerpo + (motivos ? `<p class="v-note" style="margin:6px 0 0">${motivos}</p>` : '') + (fila.salida_verificada_en ? '' : htmlCodigoAsesor(id, false) + manual + avisar);
  });
  refreshIcons();
}

async function cargarParticipantes() {
  const huecos = [...(root()?.querySelectorAll('[data-participantes]') || [])];
  if (!huecos.length) return;
  const ids = huecos.map((h) => h.dataset.participantes);
  const { data, error } = await supabase.from('agenda_cita_participantes').select('id, cita_id, asesor_id, nombre_libre, es_asesor').in('cita_id', ids);
  if (error) return;
  const asesoresLista = await cargarAsesores().catch(() => []);
  const puedeQuitar = contexto.rol === 'administrador' || contexto.rol === 'coordinador';
  huecos.forEach((h) => {
    const filas = (data || []).filter((p) => p.cita_id === h.dataset.participantes);
    h.innerHTML = filas.length ? `<p class="v-note" style="margin:6px 0 0">${icon('users')} Con: ${filas.map((p) => {
      const a = asesoresLista.find((x) => x.id === p.asesor_id);
      return `${escape(a ? a.nombre : p.nombre_libre || 'Persona')}${puedeQuitar ? ` <button type="button" class="v-btn v-quiet" data-quitar-participante="${p.id}" aria-label="Quitar" style="padding:0 6px;min-height:0">✕</button>` : ''}`;
    }).join(', ')}</p>` : '';
  });
}

// Alerta en el menú: cuántas solicitudes de propietarios siguen pendientes.
async function actualizarContadorPropietarios() {
  if (!contexto?.empresaId || (contexto.rol !== 'administrador' && contexto.rol !== 'coordinador')) return;
  const { count } = await supabase.from('agenda_solicitudes_propietario').select('id', { count: 'exact', head: true }).eq('empresa_id', contexto.empresaId).eq('estado', 'pendiente');
  root()?.querySelectorAll('[data-contador-propietarios]').forEach((marca) => {
    marca.textContent = count ? String(count) : '';
    marca.hidden = !count;
    marca.title = count ? `${count} solicitudes de propietarios pendientes` : '';
  });
}
let toastTimer = null;
function toast(texto) {
  const t = root().querySelector('#v-toast');
  if (t) t.textContent = texto || '';
  // El aviso se borra solo (antes se quedaba pegado hasta cambiar de pestaña).
  clearTimeout(toastTimer);
  if (texto) toastTimer = setTimeout(() => { const el = root()?.querySelector('#v-toast'); if (el) el.textContent = ''; }, 9000);
}
function refreshIcons() {
  createIcons({ icons, attrs: { 'stroke-width': 1.8 } });
}
function nav() {
  root()
    .querySelectorAll('[data-view]')
    .forEach((b) => {
      if (!b.closest('.v-nav')) return; // las pestañas de Pendientes no son del menú lateral
      const activo = b.dataset.view === state.view || (state.view === 'reserva' && b.dataset.view === 'properties')
        || (b.dataset.view === 'pendientes' && ['propietarios', 'cambios', 'estudios', 'salud', 'negociaciones'].includes(state.view))
        || (b.dataset.view === 'informes' && ['bitacora', 'auditoria'].includes(state.view));
      if (activo) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
}
function setView(view) {
  state.view = view;
  state.cancelId = null;
  state.pagina = 0;
  toast('');
  render();
}

const GRUPO_PENDIENTES = [['pendientes', 'Por atender'], ['propietarios', 'Solicitudes de propietarios'], ['cambios', 'Cambios de publicación'], ['estudios', 'Estudios de mercado'], ['negociaciones', 'Propuestas de compra'], ['salud', 'Estado de inmuebles']];
// Pestañas del grupo «Informes»: cada una se muestra solo a quien tiene su permiso (misma regla que antes tenía cada botón del menú).
const GRUPO_INFORMES = ['informes', 'bitacora', 'auditoria'];
function pestanasInformes() {
  const gestiona = contexto.rol === 'administrador' || contexto.rol === 'coordinador';
  const lista = [];
  if (gestiona && puede('informes.ver')) lista.push(['informes', 'Informes']);
  if (gestiona && puede('bitacora.ver')) lista.push(['bitacora', 'Historial de cambios']);
  if (puede('auditoria.ver')) lista.push(['auditoria', 'Seguridad']);
  return lista;
}
// Barra de pestañas fuera del contenido (no se borra cuando la pantalla se vuelve a pintar).
function barraGrupoInformes() {
  const m = main();
  if (!m) return;
  let barra = root().querySelector('#v-subnav-informes');
  if (!barra) { barra = document.createElement('div'); barra.id = 'v-subnav-informes'; m.parentNode.insertBefore(barra, m); }
  const lista = GRUPO_INFORMES.includes(state.view) ? pestanasInformes() : [];
  barra.innerHTML = lista.length > 1 ? `<div class="v-pesta" role="tablist" aria-label="Informes y seguimiento">${lista.map(([v, t]) => `<button type="button" role="tab" data-view="${v}" class="v-btn ${state.view === v ? 'v-primary' : 'v-quiet'}" aria-selected="${state.view === v}">${t}</button>`).join('')}</div>` : '';
}
function pestanasPendientes() {
  return `<div class="v-pesta" role="tablist" aria-label="Pendientes">${GRUPO_PENDIENTES.map(([v, t]) => `<button type="button" role="tab" data-view="${v}" class="v-btn ${state.view === v ? 'v-primary' : 'v-quiet'}" aria-selected="${state.view === v}">${t}${v === 'propietarios' ? '<span class="v-contador" data-contador-propietarios hidden></span>' : ''}</button>`).join('')}</div>`;
}
let renderSeq = 0;
const NOMBRES_VISTA = { negociaciones: 'Propuestas de compra', auditoria: 'Seguridad', propietarios: 'Solicitudes de propietarios', salud: 'Estado de inmuebles', agenda: 'Agenda', interna: 'Agenda', properties: 'Inmuebles', team: 'Mi equipo', informes: 'Informes', bitacora: 'Historial de cambios', pendientes: 'Por atender', asambleas: 'Asambleas', casos: 'Trámites', leads: 'Leads', reserva: 'Reservar cita', exito: 'Reservar cita' };
let vistaAnteriorSoporte = 'agenda';

async function render() {
  if (state.view !== 'soporte') vistaAnteriorSoporte = state.view;
  nav();
  barraGrupoInformes();
  const mi = ++renderSeq;
  // Cada pintado trabaja sobre un contenedor nuevo: si el usuario cambia de pestaña mientras otra todavía carga
  // (p. ej. Pendientes → Inmuebles), la que llega tarde escribe en el contenedor viejo, que ya no se ve,
  // en vez de pisar la pestaña actual.
  const viejo = main();
  if (viejo) viejo.replaceWith(viejo.cloneNode(false));
  try {
    if (state.view === 'agenda') await renderAgenda();
    else if (state.view === 'interna') await renderInterna();
    else if (state.view === 'properties') await renderInmuebles();
    else if (state.view === 'team') await renderEquipo();
    else if (state.view === 'informes') await renderInformes();
    else if (state.view === 'bitacora') await renderBitacora();
    else if (state.view === 'asambleas') { abrirCasosEn('asamblea'); await renderCasos({ el: main(), supabase, empresaId: contexto.empresaId, rol: contexto.rol, escape, icon, refreshIcons }); }   // Asambleas y Casos son ahora un solo módulo
    else if (state.view === 'leads') await renderLeads({ el: main(), supabase, empresaId: contexto.empresaId, escape, icon, refreshIcons });
    else if (state.view === 'casos') await renderCasos({ el: main(), supabase, empresaId: contexto.empresaId, rol: contexto.rol, escape, icon, refreshIcons });
    else if (GRUPO_PENDIENTES.some(([v]) => v === state.view)) {
      // Pendientes agrupa Publicidad, Propietarios, Estudios y Salud en pestañas (solo administración/coordinación ven las 4).
      const gestiona = contexto.rol === 'administrador' || contexto.rol === 'coordinador';
      main().innerHTML = `${gestiona ? pestanasPendientes() : ''}<div id="v-pend-cont"></div>`;
      const cont = main().querySelector('#v-pend-cont');
      if (state.view === 'pendientes') { fijarTipoPendientes('all'); await renderPendientes({ el: cont, supabase, empresaId: contexto.empresaId, rol: contexto.rol, escape, icon, refreshIcons }); }
      else if (state.view === 'estudios') await renderEstudios({ el: cont, supabase, empresaId: contexto.empresaId, escape, icon, refreshIcons });
      else if (state.view === 'cambios') { cont.innerHTML = '<section class="ad" id="v-cp-wrap"></section>'; await renderCambios({ el: cont.querySelector('#v-cp-wrap'), empresaId: contexto.empresaId, aviso: (t, malo) => toast(t), vigente: () => state.view === 'cambios' }); }
      else if (state.view === 'negociaciones') await renderPropuestasCompra({ el: cont, supabase, empresaId: contexto.empresaId, escape, icon, refreshIcons });
      else {
        cont.innerHTML = '<section class="ad" id="v-ad-wrap"></section>';
        const ctxAd = { el: cont.querySelector('#v-ad-wrap'), empresaId: contexto.empresaId, aviso: (t) => toast(t), vigente: () => state.view === 'propietarios' || state.view === 'salud' };
        if (state.view === 'propietarios') await solicitudesTab(ctxAd); else await saludTab(ctxAd);
      }
      actualizarContadorPropietarios();
    } else if (state.view === 'auditoria') await renderAuditoria({ el: main(), supabase, empresaId: contexto.empresaId, escape });
    else if (state.view === 'soporte') await renderTickets({ el: main(), supabase, empresaId: contexto.empresaId, rol: contexto.rol, escape, vistaAnterior: NOMBRES_VISTA[vistaAnteriorSoporte] || '' });
    else if (state.view === 'disponibilidad') await renderMiDisponibilidad({ el: main(), supabase, empresaId: contexto.empresaId, escape, toast });
    else if (state.view === 'whatsapp') await renderWhatsapp({ el: main(), supabase, empresaId: contexto.empresaId, escape, toast });
    else if (state.view === 'reserva') await renderReserva();
    else if (state.view === 'exito') renderExito();
    if (mi === renderSeq) { cargarParticipantes(); cargarConfirmacionesCliente(); cargarInspecciones(); agregarBuscadorSelect(document.getElementById('v-interna-inmueble')); }
  } catch (error) {
    if (mi !== renderSeq) return;
    main().innerHTML = `<div class="v-empty">${icon('calendar-days')}<h3>No se pudo cargar</h3><p style="margin-top:8px">${escape(error.message)}</p></div>`;
  }
  refreshIcons();
}

function citaCard(c) {
  const inmueble = c.agenda_inmuebles;
  const asesor = c.agenda_asesores;
  const esInterna = c.tipo_cita && c.tipo_cita !== 'visita_cliente';
  const esCaptacion = c.tipo_cita === 'captacion';
  const direccion = inmueble ? inmueble.direccion : (c.direccion_libre || 'Sin dirección');
  const etiquetaTipo = TIPOS_CITA[c.tipo_cita] || TIPOS_CITA.visita_cliente;
  return `<article class="v-appt${esCaptacion ? ' v-appt-captacion' : ''}" style="--advisor-color:${asesor?.color || '#64748b'}"><div class="v-time">${horaFmt(c.hora_inicio)}<small>${horaFmt(c.hora_fin)}</small></div><div class="v-apptbody">
    <div class="v-between"><span class="v-muted" style="font-size:13px">${inmueble ? '#' + inmueble.numero_inmueble + ' · ' + inmueble.tipo_oferta : (esInterna ? escape(c.ciudad_libre || '') : 'Inmueble no disponible')}</span><span class="v-tag ${c.estado === 'completada' ? 'v-tag-neutral' : ''}">${c.estado === 'completada' ? 'Realizada' : 'Agendada'}</span></div>
    ${esCaptacion ? `<span class="v-tag v-tag-captacion" style="margin-top:6px">${icon('key-round')}CAPTACIÓN · PRIORIDAD TOTAL</span>` : esInterna ? `<span class="v-tag v-tag-neutral" style="margin-top:6px">${escape(etiquetaTipo)}</span>` : ''}
    <h3 style="margin-top:6px">${escape(esInterna && c.titulo ? c.titulo : direccion)}</h3>
    <div class="v-apptmeta"><span>${esInterna ? escape(direccion) : escape(c.cliente_nombre)}</span>${c.es_prueba ? ' <span class="v-badge" style="background:#FEF3C7;color:#92400E;border-radius:6px;padding:1px 7px;font-size:11px;font-weight:700">PRUEBA</span>' : ''}</div>
    ${c.reubicacion_pendiente_desde && c.estado !== 'cancelada' ? `<p class="v-note" style="margin:6px 0 0">🔓 Horario liberado: el arrendatario no puede recibir esta visita y ese turno ya está disponible para otros clientes. El cliente elige una nueva hora (o la visita se cancela sola al vencer su plazo). No tienes que hacer nada.</p>` : ''}
    <div class="v-row"><span class="v-avatar">${asesor ? escape(asesor.nombre.slice(0, 1)) : '?'}</span><span class="v-advisorname">${asesor ? escape(asesor.nombre) : 'Sin asesor'}${asesor && asesor.tipo_vinculacion === 'freelance' ? ' · freelance' : ''}</span></div>
    ${htmlEnlaceReunion(c)}
    ${c.estado !== 'cancelada' && c.id ? `<div class="v-participantes" data-participantes="${c.id}"></div>${contexto.rol === 'administrador' || contexto.rol === 'coordinador' ? `<div class="v-actions" style="margin-top:6px"><button type="button" data-agregar-persona="${c.id}">${icon('user-plus')}Agregar asesor o persona</button></div>` : ''}` : ''}
    ${c.tipo_cita === 'visita_cliente' && c.estado !== 'cancelada' && c.fecha >= hoyISO() ? `<p class="v-note" style="margin:6px 0 0" data-confirmacion-cliente="${c.id}"></p>` : ''}
    ${htmlLlegada(c, hoyISO(), configPublicaCache?.botonLlegada === true)}
    ${c.tipo_cita === 'inspeccion' && c.estado !== 'cancelada' && c.id ? `<div class="v-inspeccion" data-inspeccion="${c.id}" data-fecha="${c.fecha}" data-con-inmueble="${inmueble ? '1' : ''}"></div>` : ''}
    ${c.tipo_cita === 'captacion' && c.estado !== 'cancelada' && c.id ? `<div class="v-inspeccion" data-captacion-codigo="${c.id}" data-con-correo="${/\S+@\S+\.\S+/.test(c.cliente_email || '') ? '1' : ''}"></div>` : ''}
    ${htmlBotonRadicar(c)}
    ${c.cruce_autorizado ? '<span class="v-tag v-tag-neutral" style="margin-top:6px">Cruce autorizado</span>' : ''}
    ${inmueble ? `<a class="v-link" href="${linkPublico(inmueble.numero_inmueble)}" target="_blank" rel="noopener">${icon('external-link')}Ver inmueble</a>` : ''}
    ${c.estado === 'completada' ? (c.feedback_cliente ? `<p class="v-muted" style="margin-top:8px;font-size:12.5px">Comentario del cliente: ${escape(c.feedback_cliente)}</p>` : '') : `<div class="v-actions"><button data-completar="${c.id}">Realizada</button><button data-mover="${c.id}">Mover</button><button class="v-danger" data-cancelar="${c.id}">Cancelar</button></div>`}
    ${inmueble && avisaArrendatario(inmueble) && c.estado !== 'cancelada' && c.tipo_cita === 'visita_cliente' ? `${c.arrendatario_avisado_en
      ? `<p class="v-note" style="margin:8px 0 0">${icon('mail-check')} El sistema ya avisó al arrendatario por correo el ${new Date(c.arrendatario_avisado_en).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}. <button type="button" class="v-link" data-avisar-arrendatario="${c.id}" title="Solo si el arrendatario dice que no le llegó">Volver a enviar</button></p>`
      : `<div class="v-actions" style="margin-top:8px"><button data-avisar-arrendatario="${c.id}" title="Este inmueble está arrendado. El aviso sale solo al agendar; si aquí aún no aparece como enviado, envíalo con este botón.">${icon('mail')}Avisar al arrendatario</button></div><p class="v-muted" style="font-size:12.5px;margin-top:4px">Aún no se le ha avisado al arrendatario de esta visita (el inmueble está arrendado).</p>`}${htmlConfirmacionArrendatario(c)}` : ''}
    ${state.moveId === c.id ? `<div class="v-cancelbox">${esCaptacion ? '<p style="margin:0 0 8px;font-weight:600">Esta es una cita de captación con prioridad total.</p>' : ''}<label class="v-field">Nueva fecha<input type="date" id="v-mover-fecha" class="v-input" value="${state.moveFecha}"></label><label class="v-field">Nueva hora<input type="time" id="v-mover-hora" class="v-input" value="${state.moveHora}"></label>${state.moveError ? `<p class="v-error">${escape(state.moveError)}</p>` : ''}${state.moveForzable ? `<p class="v-note">Puedes moverla de todos modos; quedará registrado que autorizaste el cruce.</p><div class="v-actions"><button data-forzarmover="${c.id}">Mover de todos modos</button></div>` : ''}<div class="v-actions"><button class="v-primary" data-confirmarmover="${c.id}">Guardar nuevo horario</button><button data-mantener="${c.id}">Cancelar</button></div></div>` : ''}
    ${state.cancelId === c.id ? `<div class="v-cancelbox">${esCaptacion ? 'Esta es una cita de captación con prioridad total. ' : ''}¿Cancelar esta ${esInterna ? 'actividad' : 'visita'}? Se libera el horario.<div class="v-actions"><button class="v-danger" data-confirmarcancelar="${c.id}">Sí, cancelar ${esInterna ? 'la actividad' : 'la visita'}</button><button data-mantener="${c.id}">No, mantener ${esInterna ? 'la actividad' : 'la visita'}</button></div></div>` : ''}
    ${state.completarId === c.id ? `<div class="v-cancelbox"><p class="v-note" style="margin:0 0 6px">Toca lo que aplique (opcional) y, si quieres, escribe algo más. Va en el informe al propietario.</p><div class="v-opciones" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${['Le gustó mucho', 'Va a pensarlo', 'Precio alto', 'No le convino la zona', 'Muy pequeño', 'Necesita arreglos', 'No le interesó'].map((t) => `<button type="button" class="v-opcion" data-chip-feedback="${escape(t)}" aria-pressed="false">${escape(t)}</button>`).join('')}</div><label class="v-field">¿Algo más que dijo el cliente?<textarea id="v-feedback-texto" class="v-input" rows="3" placeholder="Ej: le gustó mucho, va a decidir con su familia…"></textarea></label><div class="v-actions"><button class="v-primary" data-guardarrealizada="${c.id}">Guardar y marcar como realizada</button><button data-mantener="${c.id}">Cancelar</button></div></div>` : ''}
  </div></article>`;
}

// Avisa por correo al cliente, al propietario y (si el inmueble está rentando) al arrendatario de que la visita
// se movió o se canceló desde la agenda. Devuelve el texto para el aviso en pantalla; nunca lanza error: la
// cita ya cambió, y si el correo falla el asesor lo ve y puede avisar a mano.
async function avisarCambioCita(citaId, accion) {
  try {
    const { data, error } = await supabase.functions.invoke('notificar-cambio-cita', { body: { cita_id: citaId, accion, origen: 'asesor' } });
    if (error || !data?.ok) return 'No se pudo avisar por correo; avisa al cliente directamente.';
    const n = data.notificados || {};
    const quienes = [n.cliente ? 'al cliente' : '', n.propietario ? 'al propietario' : '', n.arrendatario ? 'al arrendatario' : ''].filter(Boolean);
    if (!quienes.length) return data.motivo || 'No había a quién avisar por correo.';
    return 'Se avisó por correo ' + quienes.join(', ').replace(/, ([^,]*)$/, ' y $1') + '.';
  } catch {
    return 'No se pudo avisar por correo; avisa al cliente directamente.';
  }
}

function citaChip(c) {
  const inmueble = c.agenda_inmuebles;
  const asesor = c.agenda_asesores;
  const esInterna = c.tipo_cita && c.tipo_cita !== 'visita_cliente';
  const esCaptacion = c.tipo_cita === 'captacion';
  const etiqueta = esCaptacion ? 'Captación' : inmueble ? '#' + inmueble.numero_inmueble : escape(c.titulo || (TIPOS_CITA[c.tipo_cita] || 'Actividad'));
  const titulo = `${esCaptacion ? 'Captación (prioridad total) · ' : ''}${asesor ? asesor.nombre : 'Sin asesor'} · ${horaFmt(c.hora_inicio)}${inmueble ? ' · #' + inmueble.numero_inmueble : ''}`;
  return `<button type="button" class="v-chip${esCaptacion ? ' v-chip-captacion' : ''}" data-verdia="${c.fecha}" title="${escape(titulo)}" style="--advisor-color:${asesor?.color || '#64748b'}"><span class="v-chipdot"></span><span class="v-chiptime">${horaFmt(c.hora_inicio)}</span><span class="v-chiptxt">${etiqueta}</span></button>`;
}

function leyendaAsesores(asesores) {
  if (!asesores.length) return '';
  return `<div class="v-legend">${asesores.map((a) => `<span class="v-legenditem"><span class="v-dot" style="background:${a.color || '#94a3b8'}"></span>${escape(a.nombre)}</span>`).join('')}</div>`;
}

function selectorAsesor(asesores) {
  return `<label class="v-field" for="v-asesor">Ver agenda de<select id="v-asesor" class="v-input"><option value="all">Todo el equipo</option>${asesores.map((a) => `<option value="${a.id}" ${state.asesorFiltro === a.id ? 'selected' : ''}>${escape(a.nombre)}${a.tipo_vinculacion === 'freelance' ? ' · freelance' : ''}</option>`).join('')}</select></label>`;
}

async function renderAgenda() {
  const barraAcciones = `<div class="v-top"><div><div class="v-eyebrow">Tu operación, al día</div><h2>Agenda de visitas</h2></div><div class="v-row" style="gap:8px"><button class="v-btn" data-new-interna>${icon('clipboard-list')}Actividad interna</button><button class="v-btn v-primary" data-new>${icon('plus')}Nueva cita</button></div></div>`;
  const selectorVista = `<div class="v-viewtoggle" role="tablist" aria-label="Vista de la agenda"><button data-vista="dia" aria-pressed="${state.vistaAgenda === 'dia'}">Día</button><button data-vista="semana" aria-pressed="${state.vistaAgenda === 'semana'}">Semana</button><button data-vista="mes" aria-pressed="${state.vistaAgenda === 'mes'}">Mes</button></div>`;
  main().innerHTML = barraAcciones + selectorVista + '<p class="v-muted">Cargando…</p>';
  if (state.vistaAgenda === 'semana') await renderAgendaSemana(barraAcciones, selectorVista);
  else if (state.vistaAgenda === 'mes') await renderAgendaMes(barraAcciones, selectorVista);
  else await renderAgendaDia(barraAcciones, selectorVista);
}

async function renderAgendaDia(barraAcciones, selectorVista) {
  const citas = await cargarCitas(state.fecha);
  state.citasHoy = citas;
  const filtradas = state.asesorFiltro === 'all' ? citas : citas.filter((c) => c.asesor_id === state.asesorFiltro);
  const asesores = await cargarAsesores();
  main().innerHTML = barraAcciones + selectorVista + `
    <div class="v-statbar"><div class="v-stat"><strong>${filtradas.length}</strong><span>Citas del día</span></div><div class="v-stat"><strong>${new Set(filtradas.map((c) => c.asesor_id)).size}</strong><span>Asesores con citas</span></div><div class="v-stat"><strong>${filtradas.filter((c) => c.estado === 'completada').length}</strong><span>Realizadas</span></div></div>
    <div class="v-between"><button class="v-iconbtn" data-dia="-1" aria-label="Día anterior">${icon('chevron-left')}</button><h3 style="text-transform:capitalize;margin:0">${dateLabel(state.fecha)}</h3><button class="v-iconbtn" data-dia="1" aria-label="Día siguiente">${icon('chevron-right')}</button></div>
    ${selectorAsesor(asesores)}
    ${state.asesorFiltro === 'all' ? leyendaAsesores(asesores.filter((a) => a.activo)) : ''}
    <div class="v-list">${filtradas.length ? filtradas.map(citaCard).join('') : `<div class="v-empty">${icon('calendar-check')}<h3>Agenda despejada</h3><p style="margin-top:8px">No hay visitas para este día${state.asesorFiltro === 'all' ? '' : ' con este asesor'}.</p><button class="v-btn v-primary" data-new style="margin-top:16px">Agendar una visita</button></div>`}</div>`;
}

async function renderAgendaSemana(barraAcciones, selectorVista) {
  const inicio = inicioSemanaISO(state.fecha);
  const dias = Array.from({ length: 7 }, (_, i) => addDiasISO(inicio, i));
  const fin = dias[6];
  const [citas, asesores] = await Promise.all([cargarCitasRango(inicio, fin), cargarAsesores()]);
  const filtradas = state.asesorFiltro === 'all' ? citas : citas.filter((c) => c.asesor_id === state.asesorFiltro);
  const porDia = {};
  dias.forEach((d) => { porDia[d] = []; });
  filtradas.forEach((c) => { (porDia[c.fecha] ||= []).push(c); });
  const hoy = hoyISO();
  main().innerHTML = barraAcciones + selectorVista + `
    <div class="v-between"><button class="v-iconbtn" data-dia="-1" aria-label="Semana anterior">${icon('chevron-left')}</button><h3 style="margin:0;text-transform:capitalize">${dateLabel(inicio)} – ${dateLabel(fin)}</h3><button class="v-iconbtn" data-dia="1" aria-label="Semana siguiente">${icon('chevron-right')}</button></div>
    ${selectorAsesor(asesores)}
    ${state.asesorFiltro === 'all' ? leyendaAsesores(asesores.filter((a) => a.activo)) : ''}
    <div class="v-week">${dias.map((d) => `<div class="v-weekday ${d === hoy ? 'v-hoy' : ''}"><button type="button" class="v-weekdayhead" data-verdia="${d}">${DIAS_CORTOS_LUN[new Date(d + 'T12:00:00Z').getUTCDay() === 0 ? 6 : new Date(d + 'T12:00:00Z').getUTCDay() - 1]}<strong>${Number(d.slice(8, 10))}</strong></button><div class="v-weeklist">${(porDia[d] || []).length ? porDia[d].map(citaChip).join('') : ''}</div></div>`).join('')}</div>`;
}

async function renderAgendaMes(barraAcciones, selectorVista) {
  const inicioMes = state.fecha.slice(0, 8) + '01';
  const inicioGrid = inicioSemanaISO(inicioMes);
  const dias = Array.from({ length: 42 }, (_, i) => addDiasISO(inicioGrid, i));
  const finGrid = dias[41];
  const [citas, asesores] = await Promise.all([cargarCitasRango(inicioGrid, finGrid), cargarAsesores()]);
  const filtradas = state.asesorFiltro === 'all' ? citas : citas.filter((c) => c.asesor_id === state.asesorFiltro);
  const porDia = {};
  filtradas.forEach((c) => { (porDia[c.fecha] ||= []).push(c); });
  const hoy = hoyISO();
  const mesActual = inicioMes.slice(0, 7);
  main().innerHTML = barraAcciones + selectorVista + `
    <div class="v-between"><button class="v-iconbtn" data-dia="-1" aria-label="Mes anterior">${icon('chevron-left')}</button><h3 style="margin:0;text-transform:capitalize">${mesLabel(inicioMes)}</h3><button class="v-iconbtn" data-dia="1" aria-label="Mes siguiente">${icon('chevron-right')}</button></div>
    ${selectorAsesor(asesores)}
    ${state.asesorFiltro === 'all' ? leyendaAsesores(asesores.filter((a) => a.activo)) : ''}
    <div class="v-monthhead">${DIAS_CORTOS_LUN.map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="v-monthgrid">${dias.map((d) => {
      const citasDia = porDia[d] || [];
      const fueraDeMes = d.slice(0, 7) !== mesActual;
      const puntos = citasDia.slice(0, 5).map((c) => `<span class="v-dot" style="background:${c.agenda_asesores?.color || '#94a3b8'}"></span>`).join('');
      const extra = citasDia.length > 5 ? `<span class="v-muted" style="font-size:12px">+${citasDia.length - 5}</span>` : '';
      return `<button type="button" class="v-monthday ${fueraDeMes ? 'v-otromes' : ''} ${d === hoy ? 'v-hoy' : ''}" data-verdia="${d}"><span class="v-monthdaynum">${Number(d.slice(8, 10))}</span><span class="v-monthdots">${puntos}${extra}</span></button>`;
    }).join('')}</div>`;
}

// Inmueble con arrendatario adentro que se está ofreciendo (Estado CRM "Rentando"): por defecto se ofrece todo el
// horario de la empresa (así nunca queda sin citas por un horario olvidado); el horario especial es opcional y,
// si existe, se respeta. Al agendar se le avisa al arrendatario por correo.
const esRentando = (inm) => String(inm?.estado_crm || '').trim().toLowerCase() === 'rentando';
// Si el propietario maneja la venta en reserva (sin_aviso_arrendatario) no se avisa ni se negocia con el arrendatario.
const avisaArrendatario = (inm) => esRentando(inm) && inm?.sin_aviso_arrendatario !== true;
const tieneRestriccionHorario = (inm) => Boolean((inm.dias_visita_permitidos && inm.dias_visita_permitidos.length) || inm.hora_visita_desde || inm.hora_visita_hasta || citasDesdeFutura(inm));

// Todo lo que el botón "Restablecer horarios" borra: días, horas, duración, horario por día y fecha de inicio.
const tieneConfigVisita = (inm) => Boolean((inm.dias_visita_permitidos && inm.dias_visita_permitidos.length) || inm.hora_visita_desde || inm.hora_visita_hasta || inm.duracion_visita_minutos || inm.horario_por_dia || inm.citas_desde);

// "Citas desde": inmueble que aún no se entrega; las visitas solo se agendan a partir de esa fecha (null = ya).
const fechaDia = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
const citasDesdeFutura = (inm) => Boolean(inm.citas_desde && inm.citas_desde > hoyISO());

function restriccionResumen(inm) {
  const desde = citasDesdeFutura(inm) ? `citas desde el ${fechaDia(inm.citas_desde)}` : null;
  const dias = inm.dias_visita_permitidos && inm.dias_visita_permitidos.length ? inm.dias_visita_permitidos.slice().sort((a, b) => a - b).map((d) => DIAS_CORTOS_LUN[d - 1]).join(', ') : null;
  const horas = inm.hora_visita_desde || inm.hora_visita_hasta ? `${inm.hora_visita_desde ? horaFmt(inm.hora_visita_desde) : 'inicio'}–${inm.hora_visita_hasta ? horaFmt(inm.hora_visita_hasta) : 'cierre'}` : null;
  const duracion = inm.duracion_visita_minutos ? `visitas de ${inm.duracion_visita_minutos} min` : null;
  if (!desde && !dias && !horas && !duracion) return 'Sin restricción de horario';
  return [desde, dias, horas, duracion].filter(Boolean).join(' · ');
}

function restriccionEditor(inm) {
  const dias = inm.dias_visita_permitidos || [];
  return `<form id="v-restriccion-form" data-inmueble="${inm.id}" style="margin:10px 0 16px;padding:14px;border:1px solid var(--v-line);border-radius:12px;background:var(--v-tint)">
    <div class="v-sectiontitle" style="margin-bottom:8px">${icon('clock-3')}Restricción de horario para #${inm.numero_inmueble}</div>
    ${esRentando(inm) ? `<p class="v-note" style="margin-bottom:10px"><strong>Inmueble rentando:</strong> si no pones ningún horario aquí, se ofrece todo el horario de la empresa y se le avisa al arrendatario de cada visita. Pon un horario solo si el arrendatario lo pidió.</p>
    <label class="v-check" style="margin-bottom:12px;align-items:flex-start"><input type="checkbox" name="sin_aviso" ${inm.sin_aviso_arrendatario ? 'checked' : ''}> <span><strong>No avisar al arrendatario</strong> (el propietario maneja la venta en reserva). No recibirá correos de las visitas ni podrá proponer horas; el cliente cambia su visita directamente. Tú coordinas el ingreso con el propietario.</span></label>` : ''}<p class="v-muted" style="font-size:14px;margin-bottom:10px">Limita en qué días y en qué franja horaria se puede agendar una visita a este inmueble. Deja los días sin marcar y las horas vacías para no aplicar ninguna restricción.</p>
    <label class="v-field" style="margin-bottom:12px;max-width:260px">Se puede mostrar desde (fecha, opcional)<input type="date" class="v-input" name="citas_desde" value="${inm.citas_desde || ''}"></label>
    <p class="v-muted" style="font-size:14px;margin:-6px 0 12px">Para un inmueble que todavía no han entregado: no se podrán agendar visitas antes de esta fecha, y quien quiera reservar verá directamente la primera fecha disponible. Vacío = se agenda desde ya, como siempre.</p>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">${DIAS_CORTOS_LUN.map((d, i) => `<label class="v-check" style="text-transform:capitalize"><input type="checkbox" name="dia" value="${i + 1}" ${dias.includes(i + 1) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <label class="v-field" style="flex:1;min-width:140px">Desde<input type="time" class="v-input" name="hora_desde" value="${inm.hora_visita_desde ? hora(inm.hora_visita_desde) : ''}"></label>
      <label class="v-field" style="flex:1;min-width:140px">Hasta<input type="time" class="v-input" name="hora_hasta" value="${inm.hora_visita_hasta ? hora(inm.hora_visita_hasta) : ''}"></label>
    </div>
    <label class="v-field" style="margin-top:10px;max-width:220px">Duración de la visita (min)<input type="number" min="1" step="1" class="v-input" name="duracion_minutos" placeholder="Por defecto de la empresa" value="${inm.duracion_visita_minutos || ''}"></label>
    <p class="v-muted" style="font-size:14px;margin:6px 0 0">Úsalo para inmuebles de visita rápida (p. ej. oficinas). Si es menor a la duración por defecto, al cliente se le muestra un aviso para que sea puntual, porque el asesor puede tener otra cita cerca.</p>
    <div id="v-restriccion-error" class="v-error" role="alert">${escape(state.errorRestriccion)}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="v-btn v-primary" type="submit">${icon('check')}Guardar</button><button class="v-btn v-quiet" type="button" data-cerrar-restriccion>Cancelar</button>${!esRentando(inm) && (inm.citas_desde || inm.dias_visita_permitidos?.length || inm.hora_visita_desde || inm.hora_visita_hasta || inm.duracion_visita_minutos) ? `<button class="v-btn v-quiet" type="button" data-borrar-restriccion="${inm.id}" style="margin-left:auto;color:#B3261E">${icon('trash-2')}Borrar restricciones</button>` : ''}</div>
  </form>`;
}

const MOTIVOS_NO_DISPONIBLE = {
  arrendado: 'Se arrendó',
  vendido: 'Se vendió',
  papeles_radicados: 'Papeles radicados por otra persona',
  otro: 'Otro motivo',
};

function noDisponibleEditor(inm) {
  return `<form id="v-nodisponible-form" data-inmueble="${inm.id}" style="margin:10px 0 16px;padding:14px;border:1px solid #F3B4AE;border-radius:12px;background:#FEF2F2">
    <div class="v-sectiontitle" style="margin-bottom:8px;color:#B3261E">${icon('ban')}Marcar #${inm.numero_inmueble} como no disponible</div>
    <p class="v-muted" style="font-size:14px;margin-bottom:10px">Esto cancela automáticamente todas las citas futuras de clientes para este inmueble y les envía un correo explicando la situación (con disculpas y, si hay, opciones de inmuebles similares). No se puede deshacer desde aquí.</p>
    <label class="v-field">Motivo<select class="v-input" name="motivo">${Object.entries(MOTIVOS_NO_DISPONIBLE).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
    <label class="v-field" style="margin-top:8px">Detalle (opcional, se puede mencionar en el correo)<textarea class="v-input" name="detalle" rows="2" placeholder="Ej: el propietario firmó contrato el 28 de septiembre"></textarea></label>
    <div id="v-nodisponible-error" class="v-error" role="alert">${escape(state.errorNoDisponible)}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><button class="v-btn v-danger" type="submit" ${state.noDisponibleEnviando ? 'disabled' : ''}>${icon('ban')}${state.noDisponibleEnviando ? 'Procesando…' : 'Confirmar, ya no está disponible'}</button><button class="v-btn v-quiet" type="button" data-cerrar-nodisponible ${state.noDisponibleEnviando ? 'disabled' : ''}>Cancelar</button></div>
  </form>`;
}

function inmuebleCard(inm) {
  const precio = inm.tipo_oferta === 'Arriendo'
    ? (inm.valor_canon ? money.format(inm.valor_canon) + ' / mes' : 'Sin valor de canon')
    : (inm.valor_venta ? money.format(inm.valor_venta) : 'Sin valor de venta');
  return `<article class="v-property v-prow">
    <div class="v-prow-icon">${icon(inm.tipo_inmueble === 'Casa' ? 'house' : inm.tipo_inmueble === 'Local' ? 'store' : 'building-2')}</div>
    <div class="v-prow-info">
      <div class="v-prow-top">#${inm.numero_inmueble} · ${escape(inm.tipo_oferta)} · <strong>${escape(inm.direccion)}</strong></div>
      <div class="v-prow-sub">${escape(inm.ciudad)}${inm.barrio ? ' · ' + escape(inm.barrio) : ''}${inm.habitaciones ? ' · ' + inm.habitaciones + ' hab.' : ''} · ${precio}</div>
      ${avisoUbicacion(inm)}
    </div>
    <div class="v-prow-horario">${icon('clock-3')} ${esRentando(inm) ? '<strong>Rentando</strong> · ' : ''}${esRentando(inm) && inm.sin_aviso_arrendatario ? '<strong>Sin aviso al arrendatario</strong> · ' : ''}${esRentando(inm) && !tieneRestriccionHorario(inm) ? 'Horario completo de la empresa (sin restricción)' : escape(restriccionResumen(inm))} <button type="button" class="v-link" data-restriccion="${inm.id}">Editar</button>${tieneConfigVisita(inm) ? ` <button type="button" class="v-link" data-borrar-restriccion="${inm.id}" title="Quita días, horas, duración, horario por día y fecha de inicio de este inmueble">Restablecer horarios</button>` : ''}</div>
    <div class="v-prow-horario">${icon('calendar-days')} ${citasDesdeFutura(inm) ? `<strong>Se puede mostrar desde el ${escape(fechaDia(inm.citas_desde))}</strong> (antes no se agendan visitas)` : 'Se puede mostrar desde hoy'} <button type="button" class="v-link" data-restriccion="${inm.id}">${citasDesdeFutura(inm) ? 'Cambiar fecha' : 'Poner fecha de inicio'}</button></div>
    <div class="v-prow-asesor" title="${inm.asesor_comercializacion ? escape(inm.asesor_comercializacion) : 'Sin asesor asignado en Sedi'}">${inm.asesor_comercializacion ? escape(inm.asesor_comercializacion) : 'Sin asesor en Sedi'}</div>
    <div class="v-prow-actions">
      <a class="v-link" href="${linkPublico(inm.numero_inmueble)}" target="_blank" rel="noopener">${icon('external-link')}Ver ficha</a>
      ${contexto.rol === 'administrador' || contexto.rol === 'coordinador' ? enlaceVerInforme(inm) : ''}
      ${contexto.rol === 'administrador' || contexto.rol === 'coordinador' ? `<button type="button" class="v-link" data-nodisponible="${inm.id}" style="color:#B3261E">${icon('ban')}No disponible</button>` : ''}
      <button class="v-btn v-primary" data-reservar="${inm.id}">Ver horarios ${icon('arrow-up-right')}</button>
    </div>
    ${state.restriccionId === inm.id ? restriccionEditor(inm) : ''}
    ${state.noDisponibleId === inm.id ? noDisponibleEditor(inm) : ''}
  </article>`;
}

function fechaHoraCorta(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' }).format(new Date(iso));
  } catch {
    return '';
  }
}

// Tarjeta para un inmueble que alguien marcó manualmente como no disponible
// (arrendado, vendido, etc.) — pensada para que un administrador/coordinador
// pueda revisar el motivo y, si fue una prueba o un error, reactivarlo.
function inmuebleCardNoDisponible(inm) {
  const etiquetaMotivo = MOTIVOS_NO_DISPONIBLE[inm.no_disponible_motivo] || 'Motivo no especificado';
  return `<article class="v-property" style="opacity:.9">
    <div class="v-propertyhead"><div class="v-building">${icon(inm.tipo_inmueble === 'Casa' ? 'house' : inm.tipo_inmueble === 'Local' ? 'store' : 'building-2')}</div><div style="min-width:0"><div class="v-muted" style="font-size:13px;margin-bottom:3px">#${inm.numero_inmueble} · ${escape(inm.tipo_oferta)}</div><h3>${escape(inm.direccion)}</h3><div class="v-details">${escape(inm.ciudad)}${inm.barrio ? ' · ' + escape(inm.barrio) : ''}</div></div></div>
    <div class="v-cancelbox" style="margin:10px 0"><strong style="color:#B3261E">${icon('ban')} ${escape(etiquetaMotivo)}</strong>${inm.no_disponible_detalle ? `<p class="v-muted" style="margin-top:6px;font-size:14px">${escape(inm.no_disponible_detalle)}</p>` : ''}<p class="v-muted" style="margin-top:6px;font-size:13px">Marcado el ${fechaHoraCorta(inm.no_disponible_en)}</p></div>
    ${state.errorReactivar && state.reactivarId === inm.id ? `<p class="v-error">${escape(state.errorReactivar)}</p>` : ''}
    <div class="v-cardfoot"><a class="v-btn v-quiet" href="${linkPublico(inm.numero_inmueble)}" target="_blank" rel="noopener">${icon('external-link')}Ver ficha completa</a><button type="button" class="v-btn v-primary" data-reactivar="${inm.id}" ${state.reactivarId === inm.id ? 'disabled' : ''}>${icon('check')}${state.reactivarId === inm.id ? 'Reactivando…' : 'Reactivar'}</button></div></article>`;
}

async function renderInmuebles() {
  main().innerHTML = '<p class="v-muted">Cargando inventario…</p>';
  const puedeVerNoDisponibles = contexto.rol === 'administrador' || contexto.rol === 'coordinador';
  if (state.mostrarNoDisponibles && !puedeVerNoDisponibles) state.mostrarNoDisponibles = false;

  const todosParaFiltros = await cargarTodosInmuebles();
  await cargarUbicacionesDudosas();
  const ciudades = [...new Set(todosParaFiltros.map((inm) => inm.ciudad).filter(Boolean))].sort();
  const q = state.query
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

  const todos = state.mostrarNoDisponibles ? todosParaFiltros.filter((inm) => inm.no_disponible_manual) : await cargarInmuebles();
  const lista = todos
    .filter(
      (inm) =>
        (state.ciudadFiltro === 'all' || inm.ciudad === state.ciudadFiltro) &&
        (state.modoFiltro === 'all' || inm.tipo_oferta === state.modoFiltro) &&
        `${inm.numero_inmueble} ${inm.direccion} ${inm.ciudad} ${inm.barrio}`
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .toLowerCase()
          .includes(q),
    )
    .slice()
    .sort((a, b) => a.numero_inmueble - b.numero_inmueble);

  const toggleNoDisponibles = puedeVerNoDisponibles
    ? `<button type="button" class="v-btn v-quiet" data-toggle-no-disponibles aria-pressed="${state.mostrarNoDisponibles}">${icon('ban')}${state.mostrarNoDisponibles ? 'Ver inventario disponible' : 'Ver marcados no disponibles'}</button>`
    : '';

  const encabezado = state.mostrarNoDisponibles
    ? `<div class="v-top"><div><div class="v-eyebrow">Marcados manualmente</div><h2>${todos.length} inmuebles no disponibles</h2></div>${toggleNoDisponibles}</div>`
    : `<div class="v-top"><div><div class="v-eyebrow">Inventario real (Sedi)</div><h2>${todos.length} inmuebles disponibles</h2></div>${toggleNoDisponibles}</div>`;

  const vacio = state.mostrarNoDisponibles
    ? `<div class="v-empty">${icon('check')}<h3>No hay inmuebles marcados como no disponibles</h3><p style="margin-top:8px">Cuando alguien marque uno (arrendado, vendido, etc.) aparecerá aquí para poder revisarlo o reactivarlo.</p></div>`
    : `<div class="v-empty">${icon('building-2')}<h3>Todavía no hay inventario</h3><p style="margin-top:8px">Falta ejecutar la sincronización diaria desde la hoja de Sedi hacia la agenda (sincronizacion/sincronizar-inmuebles.gs).</p></div>`;

  const tarjeta = state.mostrarNoDisponibles ? inmuebleCardNoDisponible : inmuebleCard;

  // Lista completa ordenada por número de inmueble, sin paginación: con ~300+
  // inmuebles no tiene sentido obligar a dar clic en "Siguiente" una y otra vez;
  // la búsqueda y los filtros de ciudad/operación ya acotan el resultado.
  main().innerHTML = `${encabezado}
    <label class="v-field" for="v-search"><div class="v-search"><input id="v-search" class="v-input" value="${escape(state.query)}" placeholder="Número, dirección o barrio…" type="search">${icon('search')}</div></label>
    <div class="v-filters"><select class="v-input" id="v-ciudad" aria-label="Filtrar por ciudad"><option value="all">Todas las ciudades</option>${ciudades.map((c) => `<option ${c === state.ciudadFiltro ? 'selected' : ''}>${escape(c)}</option>`).join('')}</select><select class="v-input" id="v-modo" aria-label="Filtrar por operación"><option value="all">Venta y arriendo</option><option ${state.modoFiltro === 'Arriendo' ? 'selected' : ''}>Arriendo</option><option ${state.modoFiltro === 'Venta' ? 'selected' : ''}>Venta</option></select></div>
    ${todos.length === 0 ? vacio : `<div class="v-between" style="margin:12px 0"><span class="v-muted">${lista.length} resultados · ordenados por número</span></div><div class="v-proplist">${lista.map(tarjeta).join('')}</div>`}`;
}

async function renderEquipo() {
  main().innerHTML = '<p class="v-muted">Cargando equipo…</p>';
  const asesores = await cargarAsesores();
  main().innerHTML = `<div class="v-top"><div><div class="v-eyebrow">Personas detrás de cada visita</div><h2>Tu equipo</h2><p class="v-muted" style="margin-top:6px">${asesores.filter((a) => a.activo).length} activos de ${asesores.length}</p></div></div>
    ${asesores.length === 0 ? `<div class="v-empty">${icon('users')}<h3>Todavía no hay asesores</h3><p style="margin-top:8px">Se crean desde el panel de Equipo (solo administradores).</p></div>` : `<div class="v-grid">${asesores
      .map(
        (a) =>
          `<article class="v-teamcard"><div class="v-row"><span class="v-avatar" style="background:${a.color || 'var(--v-tint)'};color:#fff">${escape(a.nombre.slice(0, 1))}</span><div><h3>${escape(a.nombre)}</h3><p class="v-muted">${escape(a.ciudadesTexto)}</p></div></div><div class="v-teammeta"><span>${a.tipo_vinculacion === 'planta' ? 'De planta' : 'Freelance'}</span><span>Prioridad ${a.prioridad}</span></div><p class="v-muted" style="font-size:14px;margin:10px 0 0">${horaFmt(a.jornada_inicio)}–${horaFmt(a.jornada_fin)}${a.atiende_sabado ? ' · sábados hasta ' + horaFmt(a.jornada_fin_sabado) : ' · no atiende sábados'}</p><p class="v-muted" style="font-size:14px;margin-top:4px">${a.activo ? 'Activo' : 'Inactivo'}</p></article>`,
      )
      .join('')}</div>`}`;
}

function startReserva(inmuebleId) {
  state.inmueble = inmuebleId;
  state.fechaVisita = hoyISO();
  state.slots = [];
  state.slot = null;
  state.cliente = '';
  state.telefono = '';
  state.correo = '';
  state.errorReserva = '';
  state.buscarPrimerDia = true;
  setView('reserva');
}

function ordenarSlots(data) {
  return (data || []).slice().sort((a, b) => {
    const da = a.distancia_km_mas_cercana ?? 999;
    const db = b.distancia_km_mas_cercana ?? 999;
    if (da !== db) return da - db;
    return a.hora_inicio.localeCompare(b.hora_inicio);
  });
}

async function slotsDelDia(fecha) {
  // sql/140: versión para la agenda interna; a un asesor le devuelve solo su propia agenda (si el administrador lo permitió).
  const { data, error } = await supabase.rpc('agenda_sugerir_horarios_asesor', {
    p_empresa_id: contexto.empresaId,
    p_inmueble_id: state.inmueble,
    p_fecha: fecha,
  });
  if (error) return { error };
  return { slots: ordenarSlots(data) };
}

async function cargarSlots() {
  state.cargandoSlots = true;
  state.slots = [];
  state.slot = null;
  // La primera vez que se abre un inmueble, en vez de mostrar "nada disponible" si justo
  // la fecha de hoy no tiene horarios, buscamos hacia adelante el primer día que sí tenga.
  if (state.buscarPrimerDia) {
    state.buscarPrimerDia = false;
    for (let i = 0; i < 14; i++) {
      const fecha = i === 0 ? state.fechaVisita : addDiasISO(state.fechaVisita, i);
      const resultado = await slotsDelDia(fecha);
      if (resultado.error) {
        state.cargandoSlots = false;
        state.errorReserva = mensajeAmigable(resultado.error, 'No se pudieron calcular los horarios. Intenta de nuevo.');
        return;
      }
      if (resultado.slots.length) {
        state.fechaVisita = fecha;
        state.slots = resultado.slots;
        state.cargandoSlots = false;
        return;
      }
    }
    state.cargandoSlots = false;
    return;
  }
  const { error, slots } = await slotsDelDia(state.fechaVisita);
  state.cargandoSlots = false;
  if (error) {
    state.errorReserva = mensajeAmigable(error, 'No se pudieron calcular los horarios. Intenta de nuevo.');
    return;
  }
  state.slots = slots;
}

async function renderReserva() {
  const todos = await cargarInmuebles();
  const inm = todos.find((i) => i.id === state.inmueble);
  if (!inm) {
    main().innerHTML = `<div class="v-empty">${icon('building-2')}<h3>Inmueble no encontrado</h3></div>`;
    return;
  }
  if (!state.slots.length && !state.cargandoSlots && !state.errorReserva) {
    await cargarSlots();
  }
  main().innerHTML = `<div class="v-top"><button class="v-btn v-quiet" data-volver>${icon('arrow-left')}Volver</button><span class="v-demo">Nueva visita</span></div>
    <div class="v-bookinghero"><div class="v-muted">#${inm.numero_inmueble} · ${escape(inm.tipo_oferta)}</div><h3 style="font-size:20px;margin:4px 0">${escape(inm.direccion)}</h3><div class="v-muted">${escape(inm.ciudad)}${inm.barrio ? ' · ' + escape(inm.barrio) : ''}</div></div>
    <div class="v-bookinggrid"><section aria-label="Fecha y disponibilidad">
      <label class="v-field" for="v-fecha-visita">Fecha de la visita<input type="date" id="v-fecha-visita" class="v-input" value="${state.fechaVisita}" min="${hoyISO()}"></label>
      <div class="v-between"><div class="v-sectiontitle" style="margin:0">${icon('clock-3')}Horarios sugeridos</div><span class="v-muted">${state.cargandoSlots ? 'calculando…' : state.slots.length + ' disponibles'}</span></div>
      ${state.errorReserva ? `<div class="v-empty">${escape(state.errorReserva)}</div>` : state.cargandoSlots ? '<p class="v-muted">Calculando el mejor orden según cercanía y prioridad…</p>' : !state.slots.length ? `<div class="v-empty">Ningún asesor tiene un horario disponible ese día para esta ciudad. Prueba otra fecha.</div>` : `<div class="v-slots">${state.slots
        .map(
          (s, idx) =>
            `<button type="button" class="v-slot" data-slot="${idx}" aria-pressed="${state.slot === idx}">${horaFmt(s.hora_inicio)}–${horaFmt(s.hora_fin)}<br><small>${escape(s.asesor_nombre)}${s.distancia_km_mas_cercana !== null ? ' · ' + Number(s.distancia_km_mas_cercana).toFixed(1) + ' km' : ' · primera del día'}</small></button>`,
        )
        .join('')}</div>`}
      <p class="v-note">Los horarios ya descartan choques y dejan un colchón de traslado según la distancia real entre inmuebles. Ordenados de menor a mayor traslado para el asesor.</p>
      <p style="margin:8px 0 0"><button type="button" class="v-btn v-quiet" data-cambiar-asesor>${icon('user-round')}Cambiar de asesor</button> <span class="v-muted">Solo si el sugerido no puede: eliges otro asesor y ves su agenda libre.</span></p>
    </section>
    <section aria-label="Datos de la visita"><form id="v-reserva-form"><div class="v-sectiontitle">${icon('user-round')}¿Quién visitará el inmueble?</div>
      <label class="v-field" for="v-cliente">Nombre del cliente<input class="v-input" id="v-cliente" value="${escape(state.cliente)}" maxlength="120" required></label>
      <label class="v-field" for="v-telefono">Celular<input class="v-input" id="v-telefono" value="${escape(state.telefono)}" maxlength="20"></label>
      <label class="v-field" for="v-correo">Correo electrónico<input class="v-input" id="v-correo" type="email" value="${escape(state.correo)}" required></label>
      <div id="v-reserva-error" class="v-error" role="alert"></div>
      <button class="v-btn v-primary v-full" type="submit" ${state.slot === null ? 'disabled' : ''}>${icon('calendar-check')}Confirmar visita</button>
      <p class="v-note" style="margin-top:12px">Esto crea la cita real en la agenda y le envía al cliente el correo de confirmación con la dirección y los datos del asesor. El correo al propietario y el evento en Google Calendar siguen siendo un paso aparte por ahora.</p>
    </form></section></div>`;
}

async function renderInterna() {
  main().innerHTML = '<p class="v-muted">Cargando…</p>';
  const asesores = await cargarAsesores();
  const inmuebles = await cargarTodosInmuebles();
  const it = state.interna;
  const esCaptacion = it.tipo === 'captacion';
  const citasDia = it.tipo === 'otro' ? await cargarCitas(it.fecha) : [];
  const { ciudades: ciudadesCap, zonas: zonasCap } = esCaptacion ? await cargarCiudadesZonasCaptacion() : { ciudades: [], zonas: [] };
  const slotElegido = it.slotSeleccionado;
  const estadoReu = await estadoReunion(contexto.empresaId);
  const nuevo_contacto = TIPOS_CON_CONTACTO.includes(it.tipo)
    ? `<fieldset class="v-fieldset"><legend>${escape(ETIQUETA_CONTACTO[it.tipo] || 'Persona relacionada')}</legend>
        <label class="v-field" for="v-interna-contacto-nombre">Nombre<input class="v-input" id="v-interna-contacto-nombre" type="text" maxlength="120" value="${escape(it.contactoNombre)}" required></label>
        <label class="v-field" for="v-interna-contacto-telefono">Celular<input class="v-input" id="v-interna-contacto-telefono" type="tel" maxlength="20" value="${escape(it.contactoTelefono)}" placeholder="+573001234567" required></label>
        <label class="v-field" for="v-interna-contacto-email">Correo electrónico<input class="v-input" id="v-interna-contacto-email" type="email" maxlength="160" value="${escape(it.contactoEmail)}" required></label>
      </fieldset>`
    : '';
  if (it.cruce && it.cruceClave !== claveHorario({ asesorId: it.asesorId, inmuebleId: it.inmuebleId, fecha: it.fecha, hora: it.hora, duracion: it.duracion })) it.cruce = null;
  main().innerHTML = `<div class="v-top"><button class="v-btn v-quiet" data-volver-agenda>${icon('arrow-left')}Volver</button><span class="v-demo">Actividad interna</span></div>
    <form id="v-interna-form">
      <div class="v-sectiontitle">${icon('clipboard-list')}¿Qué actividad es?</div>
      <label class="v-field" for="v-interna-tipo">Tipo de actividad<select class="v-input" id="v-interna-tipo">
        ${GRUPOS_TIPO.map(([grupo, opciones]) => `<optgroup label="${grupo}">${opciones.map(([v, t]) => `<option value="${v}" ${it.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</optgroup>`).join('')}
      </select></label>
      <p class="v-note" id="v-interna-ayuda" style="margin-top:-4px">${escape(AYUDA_TIPO[it.tipo] || '')}</p>
      ${
        esCaptacion
          ? `<p class="v-note">Las citas de captación tienen prioridad total: se ofrecen los horarios reales libres de los asesores de la ciudad (mezclados, el de mayor prioridad primero), sin mover ni cancelar ninguna cita ya confirmada. Duran 90 minutos.</p>
      ${htmlCiudadYZona(it, ciudadesCap, zonasCap)}
      ${!ciudadesCap.length ? `<p class="v-note">Todavía no hay ciudades creadas. Ve a Configuración → Ciudades y festivos.</p>` : ''}
      <label class="v-field" for="v-interna-direccion">Dirección del propietario<input class="v-input" id="v-interna-direccion" type="text" value="${escape(it.direccionLibre)}" placeholder="Dirección del inmueble a captar"></label>
      <label class="v-field" for="v-interna-propietario-nombre">Nombre del propietario<input class="v-input" id="v-interna-propietario-nombre" type="text" value="${escape(it.propietarioNombre)}" placeholder="Nombre completo"></label>
      <label class="v-field" for="v-interna-propietario-telefono">Celular del propietario<input class="v-input" id="v-interna-propietario-telefono" type="tel" value="${escape(it.propietarioTelefono)}" placeholder="+573001234567"></label>
      <label class="v-field" for="v-interna-tipo-inmueble">Tipo de inmueble<select class="v-input" id="v-interna-tipo-inmueble"><option value="">Selecciona</option>${['Apartamento', 'Casa', 'Local', 'Oficina', 'Lote', 'Otro']
        .map((t) => `<option value="${t}" ${it.tipoInmuebleCaptacion === t ? 'selected' : ''}>${t}</option>`)
        .join('')}</select></label>
      <label class="v-field" for="v-interna-valor-estimado">Valor esperado por el propietario<input class="v-input" id="v-interna-valor-estimado" type="number" min="0" step="10000" value="${escape(it.valorEstimado)}" placeholder="$"></label>
      <label class="v-field" for="v-interna-origen">Origen del prospecto<select class="v-input" id="v-interna-origen"><option value="">Selecciona</option>${ORIGENES_CAPTACION
        .map((o) => `<option value="${o}" ${it.origenCaptacion === o ? 'selected' : ''}>${o}</option>`)
        .join('')}</select></label>
      <label class="v-check"><input type="checkbox" id="v-interna-mandato-exclusivo" ${it.mandatoExclusivo ? 'checked' : ''}> El propietario ofrece el inmueble en mandato exclusivo</label>
      <label class="v-field" for="v-interna-fecha">Buscar horarios desde<input class="v-input" id="v-interna-fecha" type="date" min="${hoyISO()}" value="${it.fecha}"></label>
      <p class="v-muted" style="margin:0 0 6px">Se muestran los próximos 7 días a partir de esa fecha.</p>
      ${htmlHorariosCaptacion(it)}`
          : `<label class="v-field" for="v-interna-asesor">Asesor<select class="v-input" id="v-interna-asesor" required><option value="">Selecciona un asesor</option>${asesores
              .filter((a) => a.activo)
              .map((a) => `<option value="${a.id}" ${it.asesorId === a.id ? 'selected' : ''}>${escape(a.nombre)}</option>`)
              .join('')}</select></label>
      <label class="v-field" for="v-interna-inmueble">Inmueble${TIPOS_CON_INMUEBLE.includes(it.tipo) ? '' : ' (opcional)'}<select class="v-input" id="v-interna-inmueble" ${TIPOS_CON_INMUEBLE.includes(it.tipo) ? 'required' : ''}><option value="">${TIPOS_CON_INMUEBLE.includes(it.tipo) ? 'Selecciona un inmueble' : 'Sin inmueble del catálogo'}</option>${inmuebles
        .map((i) => `<option value="${i.id}" data-q="${escape(textoBusqueda(i))}" ${it.inmuebleId === i.id ? 'selected' : ''}>#${i.numero_inmueble} · ${escape(i.direccion)}${i.barrio ? ' · ' + escape(i.barrio) : ''}</option>`)
        .join('')}</select></label>
      ${`<label class="v-field" for="v-interna-direccion">${it.inmuebleId ? 'Dirección (precargada del inmueble, puedes editarla)' : 'Lugar o dirección'}<input class="v-input" id="v-interna-direccion" type="text" maxlength="200" value="${escape(it.direccionLibre)}" placeholder="Ej. Notaría 12, oficina, calle 80 # 10-20"></label>`}
      <label class="v-field" for="v-interna-titulo">Título corto (opcional si eliges inmueble o lugar)<input class="v-input" id="v-interna-titulo" type="text" maxlength="120" value="${escape(it.titulo)}" placeholder="Ej. Inventario de salida"></label>
      <label class="v-field" for="v-interna-fecha">Fecha<input class="v-input" id="v-interna-fecha" type="date" value="${it.fecha}"></label>
      <label class="v-field" for="v-interna-hora">Hora<input class="v-input" id="v-interna-hora" type="time" value="${it.hora}"></label>
      <label class="v-field" for="v-interna-hora-fin">Hora de fin (por defecto una hora después, o lo habitual del tipo de actividad)<input class="v-input" id="v-interna-hora-fin" type="time" value="${horaDesdeMinutos((minutosHora(it.hora) ?? 540) + duracionInterna(it))}"></label>
${it.tipo === 'otro' ? htmlAgendaMiniatura(it, citasDia, asesores) : ''}
${nuevo_contacto}`
      }
      <label class="v-field" for="v-interna-notas">Notas (opcional)<textarea class="v-input" id="v-interna-notas">${escape(it.notas)}</textarea></label>
      ${htmlCampoReunion(it, estadoReu)}
      ${it.cruce ? htmlAvisoCruce(it.cruce, horaFmt) : ''}
      <div id="v-interna-error" class="v-error" role="alert">${escape(state.errorInterna)}</div>
      <button class="v-btn v-primary v-full" type="submit"${esCaptacion && !slotElegido ? ' disabled' : ''}>${icon('check')}Guardar actividad</button>
      ${esCaptacion && !slotElegido ? '<p class="v-note" style="margin-top:8px">Elige un horario para poder guardar.</p>' : ''}
      <p class="v-note" style="margin-top:12px">Puedes moverla o cancelarla después; queda el registro de quién la hizo.</p>
    </form>`;
}

let ciudadesZonasCache = null;
async function cargarCiudadesZonasCaptacion() {
  if (!ciudadesZonasCache) ciudadesZonasCache = await cargarCiudadesYZonas(supabase, contexto.empresaId);
  return ciudadesZonasCache;
}

let busquedaCaptacion = 0;
async function buscarSlotsCaptacion() {
  const it = state.interna;
  it.slotsCaptacion = [];
  it.slotSeleccionado = null;
  it.errorSlots = '';
  if (!it.ciudadId) {
    render();
    return;
  }
  const turno = ++busquedaCaptacion;
  it.buscandoSlots = true;
  render();
  try {
    const slots = await buscarHorariosCaptacion(supabase, {
      empresaId: contexto.empresaId,
      ciudadId: it.ciudadId,
      coberturaId: it.coberturaId,
      desde: it.fecha < hoyISO() ? hoyISO() : it.fecha,
    });
    if (turno !== busquedaCaptacion) return;
    it.slotsCaptacion = slots;
    if (!slots.length) it.errorSlots = 'Ningún asesor de esta ciudad tiene horario libre en los próximos 7 días. Prueba una fecha posterior.';
  } catch (err) {
    if (turno !== busquedaCaptacion) return;
    it.errorSlots = 'No se pudieron buscar horarios: ' + err.message;
  }
  it.buscandoSlots = false;
  render();
}

function renderExito() {
  const c = state.ultimaCitaCreada;
  main().innerHTML = `<section class="v-success"><div class="v-successicon">${icon('check')}</div><div class="v-eyebrow">Todo listo</div><h2>Visita confirmada</h2><p class="v-muted" style="margin-top:10px">Quedó guardada correctamente para ${escape(c.cliente_nombre)}.</p>
    <div class="v-ticket"><div class="v-row">${icon('building-2')}<div><h3>${escape(c.direccion)}</h3></div></div><div class="v-row">${icon('calendar-days')}<div><div style="text-transform:capitalize">${dateLabel(c.fecha)}</div><strong>${horaFmt(c.hora_inicio)} – ${horaFmt(c.hora_fin)}</strong></div></div><div class="v-row">${icon('user-round')}<div><div>${escape(c.asesor_nombre)}</div><div class="v-muted">Asesor asignado</div></div></div></div>
    <button class="v-btn v-primary v-full" data-iragenda>Ver en la agenda ${icon('arrow-right')}</button></section>`;
}

// ---------------------------------------------------------------------------
// Gráficos del panel de Informes, dibujados a mano en SVG (el proyecto no usa
// ninguna librería de gráficos). Los colores reutilizan las variables de
// estado que ya existen en agenda.css (--v-blue/--v-green/--v-red/--v-amber),
// así que el significado es el mismo en toda la aplicación y funciona igual
// en modo claro y oscuro. Cada barra/segmento lleva su etiqueta y su valor en
// texto — la identidad nunca depende solo del color.
// ---------------------------------------------------------------------------
function graficoBarras(datos, titulo) {
  const max = Math.max(1, ...datos.map((d) => d.valor));
  const filaAlto = 34;
  const totalAlto = datos.length * filaAlto;
  const filas = datos
    .map((d, i) => {
      const y = i * filaAlto;
      const ancho = Math.max(1.5, (d.valor / max) * 100);
      return `<g>
          <text x="0" y="${y + 13}" font-size="12.5" fill="var(--v-muted)">${escape(d.etiqueta)}</text>
          <text x="320" y="${y + 13}" font-size="12.5" font-weight="700" fill="var(--v-text)" text-anchor="end">${d.valor}</text>
          <rect x="0" y="${y + 18}" width="320" height="10" rx="5" fill="var(--v-line)"></rect>
          <rect x="0" y="${y + 18}" width="${(ancho * 3.2).toFixed(1)}" height="10" rx="5" fill="${d.color}"></rect>
        </g>`;
    })
    .join('');
  return `<svg viewBox="0 0 320 ${totalAlto}" width="100%" height="${totalAlto}" role="img" aria-label="${escape(titulo || 'Gráfico de barras')}">${filas}</svg>`;
}

function graficoDona(segmentos, titulo) {
  const total = segmentos.reduce((s, d) => s + d.valor, 0) || 1;
  const r = 54;
  const c = 2 * Math.PI * r;
  let acumulado = 0;
  const circulos = segmentos
    .filter((s) => s.valor > 0)
    .map((s) => {
      const largo = (s.valor / total) * c;
      const offset = c - acumulado;
      acumulado += largo;
      return `<circle cx="80" cy="80" r="${r}" fill="none" stroke="${s.color}" stroke-width="24" stroke-dasharray="${largo.toFixed(1)} ${(c - largo).toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" transform="rotate(-90 80 80)"></circle>`;
    })
    .join('');
  const leyenda = segmentos
    .map(
      (s) =>
        `<span style="display:flex;align-items:center;gap:7px;font-size:13px;color:var(--v-muted)"><span style="width:10px;height:10px;border-radius:50%;background:${s.color};display:inline-block;flex:none"></span>${escape(s.etiqueta)}: <strong style="color:var(--v-text)">${s.valor}</strong> <span>(${Math.round((s.valor / total) * 100)}%)</span></span>`,
    )
    .join('');
  return `<div style="display:flex;align-items:center;gap:22px;flex-wrap:wrap"><svg viewBox="0 0 160 160" width="140" height="140" role="img" aria-label="${escape(titulo || 'Gráfico circular')}" style="flex:none">
      <circle cx="80" cy="80" r="${r}" fill="none" stroke="var(--v-line)" stroke-width="24"></circle>
      ${circulos}
      <text x="80" y="76" text-anchor="middle" font-size="20" font-weight="700" fill="var(--v-text)">${total}</text>
      <text x="80" y="94" text-anchor="middle" font-size="10.5" fill="var(--v-muted)">total</text>
    </svg><div style="display:flex;flex-direction:column;gap:8px">${leyenda}</div></div>`;
}

function diasDesdeISO(fechaISO) {
  const hoy = hoyISO();
  return Math.round((new Date(hoy + 'T00:00:00Z') - new Date(fechaISO + 'T00:00:00Z')) / 86400000);
}

function filaAtencion(x) {
  const inm = x.inmueble;
  const ultima = x.ultimaFecha ? `hace ${x.dias} día${x.dias === 1 ? '' : 's'} (${dateLabel(x.ultimaFecha)})` : 'nunca ha tenido una cita';
  return `<tr>
    <td style="padding:9px 10px;font-size:14px;white-space:nowrap">#${inm.numero_inmueble}</td>
    <td style="padding:9px 10px;font-size:14px">${escape(inm.direccion)}<div class="v-muted" style="font-size:12.5px">${escape(inm.ciudad)}${inm.barrio ? ' · ' + escape(inm.barrio) : ''}</div></td>
    <td style="padding:9px 10px;font-size:14px;white-space:nowrap">${escape(inm.tipo_oferta)}</td>
    <td style="padding:9px 10px;font-size:14px;white-space:nowrap">${x.citas}</td>
    <td style="padding:9px 10px;font-size:13.5px;color:#B3261E">${ultima}</td>
    <td style="padding:9px 10px;white-space:nowrap"><a class="v-link" href="${linkPublico(inm.numero_inmueble)}" target="_blank" rel="noopener">${icon('external-link')}Ver</a> ${enlaceVerInforme(inm)} <button type="button" class="v-link" data-enviar-informe="${inm.id}" style="display:inline">${icon('send')}Enviar informe</button> ${botonesPruebaInforme(inm)}</td>
  </tr>`;
}

function filaTablaInmueble(x) {
  const inm = x.inmueble;
  return `<tr>
    <td style="padding:8px 10px;font-size:13.5px;white-space:nowrap">#${inm.numero_inmueble}</td>
    <td style="padding:8px 10px;font-size:13.5px">${escape(inm.direccion)}<div class="v-muted" style="font-size:12px">${escape(inm.ciudad)}${inm.barrio ? ' · ' + escape(inm.barrio) : ''}</div></td>
    <td style="padding:8px 10px;font-size:13.5px;white-space:nowrap">${escape(inm.tipo_oferta)}</td>
    <td style="padding:8px 10px;font-size:13.5px;text-align:center">${x.citas}</td>
    <td style="padding:8px 10px;font-size:13.5px;text-align:center">${x.citas}</td>
    <td style="padding:8px 10px;font-size:13px;white-space:nowrap">${x.ultimaFecha ? dateLabel(x.ultimaFecha) : '—'}</td>
    <td style="padding:8px 10px;white-space:nowrap">${enlaceVerInforme(inm)} <button type="button" class="v-link" data-enviar-informe="${inm.id}" style="display:inline">${icon('send')}Enviar informe</button> ${botonesPruebaInforme(inm)}</td>
  </tr>`;
}

// ---- Envío masivo de informes a propietarios --------------------------------------------------------------
// Corre en el navegador, de a dos inmuebles a la vez, llamando a la misma función que el botón "Enviar informe"
// de cada fila (enviar-informe-propietario, que valida el permiso y manda un correo por propietario). El
// avance vive en `masivo` (no en el HTML) para que no se pierda si la pantalla se vuelve a pintar.
const masivo = {
  fase: 'config', // config | confirmar | enviando | fin
  alcance: 'atencion', // atencion | conCitas | todos
  limite: '',
  grupos: null, // { atencion, conCitas, todos: [inmueble], conCorreo: Set<numero> | null }
  cola: [],
  total: 0,
  hechos: 0,
  propietariosAvisados: 0,
  sinCorreo: 0,
  fallidos: [],
  detener: false,
};

function inmueblesDelAlcance() {
  const g = masivo.grupos;
  if (!g) return { lista: [], sinCorreo: 0 };
  let lista = g[masivo.alcance] || [];
  let sinCorreo = 0;
  if (g.conCorreo) {
    const antes = lista.length;
    lista = lista.filter((i) => g.conCorreo.has(i.numero_inmueble));
    sinCorreo = antes - lista.length;
  }
  const tope = parseInt(masivo.limite, 10);
  if (Number.isInteger(tope) && tope > 0) lista = lista.slice(0, tope);
  return { lista, sinCorreo };
}

function pintarMasivo() {
  const el = document.getElementById('v-masivo');
  if (!el || !masivo.grupos) return;
  const g = masivo.grupos;
  const { lista, sinCorreo } = inmueblesDelAlcance();
  const destinoPruebas = configPublicaCache?.destinoPruebas;
  const avisoPruebas = configPublicaCache?.modoPruebas
    ? `<p class="v-masivo-aviso">${icon('mail')}<span><strong>Modo de pruebas:</strong> los informes NO llegan a los propietarios; todos van a ${escape(destinoPruebas || 'el correo de pruebas')} (un correo por cada propietario de cada inmueble).</span></p>`
    : '';
  let cuerpo = '';
  if (masivo.fase === 'config') {
    cuerpo = `<div class="v-masivo-campos">
        <label class="v-field">¿A cuáles inmuebles?
          <select class="v-input" id="v-masivo-alcance">
            <option value="atencion" ${masivo.alcance === 'atencion' ? 'selected' : ''}>Los que requieren atención (${g.atencion.length})</option>
            <option value="conCitas" ${masivo.alcance === 'conCitas' ? 'selected' : ''}>Los que ya tuvieron visitas (${g.conCitas.length})</option>
            <option value="todos" ${masivo.alcance === 'todos' ? 'selected' : ''}>Todos los disponibles (${g.todos.length})</option>
          </select></label>
        <label class="v-field">Enviar solo a los primeros (opcional)
          <input class="v-input" id="v-masivo-limite" type="number" min="1" step="1" inputmode="numeric" placeholder="Todos" value="${escape(masivo.limite)}"></label>
      </div>
      <p class="v-muted" style="margin:10px 0 0;font-size:13.5px">Se enviarán informes de <strong>${lista.length}</strong> inmueble${lista.length === 1 ? '' : 's'}${sinCorreo ? ` (otros ${sinCorreo} se omiten porque no tienen correo de propietario)` : ''}. Cada propietario recibe el enlace a su informe en vivo, con las visitas y las opiniones de los clientes.</p>
      <div class="v-masivo-botones"><button type="button" class="v-btn v-primary" data-masivo-revisar ${lista.length ? '' : 'disabled'}>${icon('send')}Revisar y enviar…</button></div>`;
  } else if (masivo.fase === 'confirmar') {
    cuerpo = `<p style="margin:0 0 8px"><strong>Vas a enviar los informes de ${lista.length} inmueble${lista.length === 1 ? '' : 's'}.</strong> Esto no se puede deshacer, pero puedes detenerlo mientras avanza.</p>
      ${avisoPruebas}
      <div class="v-masivo-botones"><button type="button" class="v-btn v-primary" data-masivo-enviar>${icon('send')}Sí, enviar ${lista.length}</button><button type="button" class="v-btn v-quiet" data-masivo-volver>Volver</button></div>`;
  } else if (masivo.fase === 'enviando') {
    const pct = masivo.total ? Math.round((masivo.hechos / masivo.total) * 100) : 0;
    cuerpo = `<p style="margin:0 0 8px"><strong>Enviando… ${masivo.hechos} de ${masivo.total}</strong> <span class="v-muted">(deja esta pestaña abierta)</span></p>
      <div class="v-masivo-barra" role="progressbar" aria-valuemin="0" aria-valuemax="${masivo.total}" aria-valuenow="${masivo.hechos}"><span style="width:${pct}%"></span></div>
      <p class="v-muted" style="margin:8px 0 0;font-size:13px">${masivo.propietariosAvisados} correo${masivo.propietariosAvisados === 1 ? '' : 's'} enviado${masivo.propietariosAvisados === 1 ? '' : 's'} · ${masivo.sinCorreo} sin correo de propietario · ${masivo.fallidos.length} con problema</p>
      <div class="v-masivo-botones"><button type="button" class="v-btn v-quiet" data-masivo-detener ${masivo.detener ? 'disabled' : ''}>${masivo.detener ? 'Deteniendo…' : 'Detener'}</button></div>`;
  } else {
    cuerpo = `<p style="margin:0 0 6px"><strong>${masivo.detener ? 'Envío detenido' : 'Envío terminado'}.</strong> Se revisaron ${masivo.hechos} de ${masivo.total} inmuebles.</p>
      <ul class="v-masivo-resumen"><li>✅ ${masivo.propietariosAvisados} correo${masivo.propietariosAvisados === 1 ? '' : 's'} a propietarios</li><li>⏭️ ${masivo.sinCorreo} inmueble${masivo.sinCorreo === 1 ? '' : 's'} sin correo de propietario</li><li>❌ ${masivo.fallidos.length} con problema</li></ul>
      ${masivo.fallidos.length ? `<details style="margin-top:6px"><summary>Ver los que fallaron</summary><ul style="margin:6px 0 0;padding-left:18px">${masivo.fallidos.map((f) => `<li>#${escape(f.numero)}: ${escape(f.motivo)}</li>`).join('')}</ul></details>` : ''}
      ${avisoPruebas}
      <div class="v-masivo-botones"><button type="button" class="v-btn v-quiet" data-masivo-cerrar>Cerrar</button></div>`;
  }
  el.innerHTML = `<h3 style="margin:0 0 4px">Enviar informes a los propietarios</h3>
    <p class="v-muted" style="margin:0 0 12px;font-size:13.5px">Manda a varios propietarios, de una vez, el enlace a su informe en vivo. Para ver cómo lo recibe uno solo, usa «Ver informe» en cualquier inmueble.</p>
    ${cuerpo}`;
  refreshIcons();
}

async function enviarInformesMasivo() {
  const { lista } = inmueblesDelAlcance();
  masivo.cola = lista.slice();
  masivo.total = lista.length;
  masivo.hechos = 0;
  masivo.propietariosAvisados = 0;
  masivo.sinCorreo = 0;
  masivo.fallidos = [];
  masivo.detener = false;
  masivo.fase = 'enviando';
  pintarMasivo();
  const trabajar = async () => {
    while (!masivo.detener) {
      const inm = masivo.cola.shift();
      if (!inm) return;
      try {
        const { data, error } = await supabase.functions.invoke('enviar-informe-propietario', { body: { inmueble_id: inm.id } });
        if (error || !data?.ok) throw new Error(data?.error || 'no se pudo enviar');
        if (!data.total_propietarios && data.motivo && !/propietarios con correo/.test(data.motivo)) masivo.fallidos.push({ numero: inm.numero_inmueble, motivo: data.motivo });
        else if (!data.total_propietarios) masivo.sinCorreo += 1;
        else if (data.enviados > 0) masivo.propietariosAvisados += data.enviados;
        else masivo.fallidos.push({ numero: inm.numero_inmueble, motivo: data.motivo || 'no salió ningún correo (revisa la bitácora de correos)' });
      } catch (e) {
        masivo.fallidos.push({ numero: inm.numero_inmueble, motivo: e?.message || 'error desconocido' });
      }
      masivo.hechos += 1;
      pintarMasivo();
    }
  };
  await Promise.all([trabajar(), trabajar()]);
  masivo.fase = 'fin';
  pintarMasivo();
}

async function renderInformes() {
  main().innerHTML = '<p class="v-muted">Cargando informes…</p>';
  const puedeEditarAlertas = contexto.rol === 'administrador';

  const [citasR, correosR, propietariosR, inmuebles, asesores] = await Promise.all([
    // Se pagina de 1000 en 1000: PostgREST corta en 1000 filas y los totales saldrían bajos sin avisar.
    (async () => {
      const filas = [];
      for (let desde = 0; desde < 50000; desde += 1000) {
        const { data, error } = await supabase.from('agenda_citas').select('estado, motivo_cancelacion, tipo_cita, inmueble_id, fecha').eq('empresa_id', contexto.empresaId).eq('es_prueba', false).order('fecha').order('id').range(desde, desde + 999);
        if (error) return { data: null, error };
        filas.push(...data);
        if (data.length < 1000) break;
      }
      return { data: filas, error: null };
    })(),
    supabase.from('agenda_correos_log').select('destinatario_tipo, estado').eq('empresa_id', contexto.empresaId),
    supabase.from('agenda_propietarios').select('numero_inmueble, email', { count: 'exact' }).eq('empresa_id', contexto.empresaId).limit(5000),
    cargarTodosInmuebles(),
    cargarAsesores(),
  ]);
  await cargarDominioPublico();

  const citas = citasR.data || [];
  const correos = correosR.data || [];
  const totalPropietarios = propietariosR.count || 0;
  // Números de inmueble que tienen al menos un correo de propietario válido (null = no se pudo saber).
  const conCorreoPropietario = propietariosR.error
    ? null
    : new Set((propietariosR.data || []).filter((p) => /\S+@\S+\.\S+/.test(p.email || '')).map((p) => p.numero_inmueble));

  const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);

  const citasPorEstado = {};
  for (const c of citas) citasPorEstado[c.estado] = (citasPorEstado[c.estado] || 0) + 1;
  const citasCanceladas = citas.filter((c) => c.estado === 'cancelada').length;
  const citasSinMotivo = citas.filter((c) => c.estado === 'cancelada' && !c.motivo_cancelacion).length;

  const totalInmuebles = inmuebles.length;
  const disponibles = inmuebles.filter((i) => i.disponible && !i.no_disponible_manual).length;
  const noDisponiblesManual = inmuebles.filter((i) => i.no_disponible_manual).length;
  const noDisponiblesSync = inmuebles.filter((i) => !i.disponible && !i.no_disponible_manual).length;
  const motivosManual = {};
  for (const i of inmuebles) {
    if (i.no_disponible_manual) {
      const m = i.no_disponible_motivo || 'otro';
      motivosManual[m] = (motivosManual[m] || 0) + 1;
    }
  }

  // Inconsistencias con Sedi: inmuebles que alguien marcó manualmente como no
  // disponibles mientras la sincronización con Sedi los sigue mostrando
  // disponibles (Estado Inmueble/Estado CRM sin cambiar todavía). Esto es lo
  // que hay que revisar: o fue una prueba/error que quedó activa, o Sedi
  // todavía no se actualizó con la novedad real. Se muestra desde el primer
  // momento, sin esperar ningún número de días.
  const inconsistentesManual = inmuebles
    .filter((i) => i.no_disponible_manual && i.disponible)
    .slice()
    .sort((a, b) => a.numero_inmueble - b.numero_inmueble);

  const bloqueInconsistencias = inconsistentesManual.length
    ? `<div class="v-proplist" style="margin-top:12px">${inconsistentesManual.map(inmuebleCardNoDisponible).join('')}</div>`
    : `<div class="v-empty" style="margin-top:12px">${icon('check')}<h3>Todo coincide con Sedi</h3><p style="margin-top:8px">Ningún inmueble marcado manualmente como no disponible contradice lo que Sedi sigue mostrando.</p></div>`;

  const conHabitaciones = inmuebles.filter((i) => i.habitaciones != null).length;
  const conCoordenadas = inmuebles.filter((i) => i.latitud != null && i.longitud != null).length;
  const conPrecio = inmuebles.filter((i) => (i.valor_canon != null && i.valor_canon > 0) || (i.valor_venta != null && i.valor_venta > 0)).length;

  const porCiudadTipo = {};
  for (const i of inmuebles) {
    const clave = `${i.ciudad || 'Sin ciudad'} · ${i.tipo_oferta || 'Sin tipo'}`;
    porCiudadTipo[clave] = (porCiudadTipo[clave] || 0) + 1;
  }
  const filasCiudadTipo = Object.entries(porCiudadTipo)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  const correosPorTipoEstado = {};
  for (const c of correos) {
    const clave = c.destinatario_tipo || 'desconocido';
    correosPorTipoEstado[clave] = correosPorTipoEstado[clave] || { enviado: 0, fallido: 0, omitido: 0 };
    correosPorTipoEstado[clave][c.estado] = (correosPorTipoEstado[clave][c.estado] || 0) + 1;
  }

  const asesoresActivos = asesores.filter((a) => a.activo).length;
  const asesoresPlanta = asesores.filter((a) => a.activo && a.tipo_vinculacion === 'planta').length;
  const asesoresFreelance = asesores.filter((a) => a.activo && a.tipo_vinculacion === 'freelance').length;

  // --- Citas de cliente por inmueble: base para "atención", "sin citas" y la
  // tabla inmueble por inmueble. Solo cuentan visitas de cliente (no
  // inventarios/inspecciones/captaciones internas).
  const citasCliente = citas.filter((c) => c.tipo_cita === 'visita_cliente' && c.inmueble_id && c.estado !== 'cancelada');
  const porInmueble = new Map();
  for (const c of citasCliente) {
    const fila = porInmueble.get(c.inmueble_id) || { total: 0, ultimaFecha: null };
    fila.total += 1;
    if (!fila.ultimaFecha || c.fecha > fila.ultimaFecha) fila.ultimaFecha = c.fecha;
    porInmueble.set(c.inmueble_id, fila);
  }

  const diasAlertaArriendo = configPublicaCache?.diasAlertaArriendo ?? 30;
  const diasAlertaVenta = configPublicaCache?.diasAlertaVenta ?? 45;

  // Solo entran en "requiere atención" los inmuebles que hoy siguen en
  // inventario activo y reservable — ni marcados manualmente no disponibles
  // ni ya no disponibles según la sincronización con Sedi (arrendado/vendido
  // por fuera de este sistema). Antes solo se excluía no_disponible_manual,
  // así que un inmueble ya no disponible por sincronización seguía apareciendo
  // como si necesitara atención.
  const inmueblesActivos = inmuebles.filter((i) => i.disponible && !i.no_disponible_manual);
  const conAtencion = inmueblesActivos
    .map((i) => {
      const info = porInmueble.get(i.id);
      const umbral = i.tipo_oferta === 'Venta' ? diasAlertaVenta : diasAlertaArriendo;
      const dias = info?.ultimaFecha ? diasDesdeISO(info.ultimaFecha) : null;
      const requiereAtencion = !info || dias === null || dias >= umbral;
      return { inmueble: i, citas: info?.total || 0, ultimaFecha: info?.ultimaFecha || null, dias, umbral, requiereAtencion };
    })
    .filter((x) => x.requiereAtencion)
    .sort((a, b) => (b.dias ?? 999999) - (a.dias ?? 999999));

  const sinCitasNunca = conAtencion.filter((x) => x.citas === 0);
  const LIMITE_ATENCION = 40;

  const tablaInmuebles = inmueblesActivos
    .map((i) => ({ inmueble: i, citas: porInmueble.get(i.id)?.total || 0, ultimaFecha: porInmueble.get(i.id)?.ultimaFecha || null }))
    .filter((x) => x.citas > 0)
    .sort((a, b) => b.citas - a.citas);
  const LIMITE_TABLA = 50;

  masivo.grupos = {
    atencion: conAtencion.map((x) => x.inmueble),
    conCitas: inmueblesActivos.filter((i) => porInmueble.get(i.id)?.total > 0),
    todos: inmueblesActivos,
    conCorreo: conCorreoPropietario,
  };
  if (masivo.fase === 'enviando' && !masivo.cola.length && masivo.hechos >= masivo.total) masivo.fase = 'fin';

  const graficoEstados = graficoBarras(
    [
      { etiqueta: 'Confirmadas', valor: citasPorEstado.confirmada || 0, color: 'var(--v-blue)' },
      { etiqueta: 'Completadas', valor: citasPorEstado.completada || 0, color: 'var(--v-green)' },
      { etiqueta: 'Canceladas', valor: citasCanceladas, color: 'var(--v-red)' },
    ],
    'Citas por estado',
  );

  const donaInventario = graficoDona(
    [
      { etiqueta: 'Disponibles', valor: disponibles, color: 'var(--v-green)' },
      { etiqueta: 'No disponibles (sincronización)', valor: noDisponiblesSync, color: 'var(--v-amber)' },
      { etiqueta: 'Marcados manualmente', valor: noDisponiblesManual, color: 'var(--v-red)' },
    ],
    'Disponibilidad del inventario',
  );

  const graficoCiudades = filasCiudadTipo.length
    ? graficoBarras(
        filasCiudadTipo.map(([clave, n]) => ({ etiqueta: clave, valor: n, color: 'var(--v-blue)' })),
        'Inventario por ciudad y tipo de oferta',
      )
    : '';

  const formAlertas = state.informesEditandoAlertas
    ? `<form id="v-alertas-form" style="margin-top:10px;padding:14px;border:1px solid var(--v-line);border-radius:12px;background:var(--v-tint)">
        <div style="display:flex;gap:14px;flex-wrap:wrap">
          <label class="v-field" style="flex:1;min-width:200px">Días sin citas para alertar (Arriendo)<input type="number" min="1" step="1" class="v-input" id="v-alerta-arriendo" value="${diasAlertaArriendo}"></label>
          <label class="v-field" style="flex:1;min-width:200px">Días sin citas para alertar (Venta)<input type="number" min="1" step="1" class="v-input" id="v-alerta-venta" value="${diasAlertaVenta}"></label>
        </div>
        <div id="v-alertas-error" class="v-error" role="alert">${escape(state.informesErrorAlertas)}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="v-btn v-primary" type="submit" ${state.informesGuardandoAlertas ? 'disabled' : ''}>${icon('check')}${state.informesGuardandoAlertas ? 'Guardando…' : 'Guardar'}</button>
          <button class="v-btn v-quiet" type="button" data-cerrar-alertas ${state.informesGuardandoAlertas ? 'disabled' : ''}>Cancelar</button>
        </div>
      </form>`
    : `<p class="v-muted" style="margin-top:6px">Un inmueble disponible sin citas de cliente en los últimos <strong>${diasAlertaArriendo} días (Arriendo)</strong> o <strong>${diasAlertaVenta} días (Venta)</strong> aparece abajo como "requiere atención".${puedeEditarAlertas ? ` <button type="button" class="v-link" data-editar-alertas style="display:inline">Cambiar</button>` : ''}</p>`;

  main().innerHTML = `<div class="v-top"><div><div class="v-eyebrow">Monitoreo operativo</div><h2>Informes</h2></div></div>
    <p class="v-note">Estado actual de los datos capturados por Agenda de citas. Con el volumen de hoy esto es monitoreo operativo — todavía no hay suficiente historia para tendencias o comparativos sólidos por asesor o por zona.</p>

    <section class="v-masivo" id="v-masivo" aria-live="polite"></section>

    <h3 style="margin-top:8px">Inconsistencias con Sedi</h3>
    <p class="v-muted" style="font-size:13.5px">Inmuebles marcados manualmente como no disponibles mientras Sedi los sigue mostrando disponibles. Pasa si alguien los marcó por error o de prueba, o si la novedad real (arrendado, vendido, papeles en trámite) todavía no se actualiza en Sedi.</p>
    ${bloqueInconsistencias}

    ${puedeEditarAlertas ? '<section id="v-demanda-informe" aria-live="polite"></section>' : ''}

    <h3 style="margin-top:28px">Inmuebles que requieren atención</h3>
    ${formAlertas}
    ${
      conAtencion.length === 0
        ? `<div class="v-empty" style="margin-top:12px">${icon('check')}<h3>Todo al día</h3><p style="margin-top:8px">Ningún inmueble disponible supera el umbral configurado sin citas.</p></div>`
        : `<div style="overflow-x:auto;margin-top:12px"><table class="v-tabla-res" style="width:100%;border-collapse:collapse;min-width:640px">
            <thead><tr style="text-align:left;border-bottom:1px solid var(--v-line)"><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">#</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Inmueble</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Oferta</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Citas</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Última cita</th><th></th></tr></thead>
            <tbody>${conAtencion.slice(0, LIMITE_ATENCION).map(filaAtencion).join('')}</tbody>
          </table></div>
          ${conAtencion.length > LIMITE_ATENCION ? `<p class="v-muted" style="font-size:13px;margin-top:6px">Mostrando los ${LIMITE_ATENCION} más urgentes de ${conAtencion.length}.</p>` : ''}
          <p class="v-muted" style="font-size:13.5px;margin-top:10px">${sinCitasNunca.length} de esos ${conAtencion.length} nunca han tenido una cita de cliente.</p>`
    }

    <h3 style="margin-top:28px">Citas</h3>
    <div class="v-statbar"><div class="v-stat"><strong>${citas.length}</strong><span>Citas totales registradas</span></div><div class="v-stat"><strong>${citasPorEstado.confirmada || 0}</strong><span>Confirmadas</span></div><div class="v-stat"><strong>${citasCanceladas}</strong><span>Canceladas${citasCanceladas ? ` · ${citasSinMotivo} sin motivo` : ''}</span></div><div class="v-stat"><strong>${citasPorEstado.completada || 0}</strong><span>Completadas</span></div></div>
    <div style="margin-top:14px;max-width:420px">${graficoEstados}</div>

    <h3 style="margin-top:28px">Inventario de inmuebles</h3>
    <div class="v-statbar"><div class="v-stat"><strong>${totalInmuebles}</strong><span>Inmuebles totales</span></div><div class="v-stat"><strong>${disponibles}</strong><span>Disponibles</span></div><div class="v-stat"><strong>${totalInmuebles - disponibles}</strong><span>No disponibles</span></div><div class="v-stat"><strong>${noDisponiblesManual}</strong><span>Marcados manualmente</span></div></div>
    <div style="margin-top:14px">${donaInventario}</div>
    ${noDisponiblesManual ? `<ul style="list-style:none;padding:0;margin-top:14px;display:flex;flex-direction:column;gap:6px">${Object.entries(motivosManual).map(([m, n]) => `<li style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid var(--v-line)"><span>${escape(MOTIVOS_NO_DISPONIBLE[m] || m)}</span><span>${n}</span></li>`).join('')}</ul>` : ''}

    <h3 style="margin-top:28px">Inmueble por inmueble (con alguna cita)</h3>
    <p class="v-muted" style="font-size:13.5px">"Interesados" hoy se aproxima con el número de citas agendadas — es la única señal de interés que vive en Agenda de citas. El bot de WhatsApp ya registra más de 4.000 mensajes de clientes con pistas de qué buscan y en qué zonas, y los correos a propietarios podrían registrar más adelante quién respondió como interesado; conectar esas fuentes es un proyecto de integración aparte, no algo que esta vista pueda sumar todavía con una sola consulta.</p>
    ${
      tablaInmuebles.length === 0
        ? `<p class="v-muted">Todavía no hay citas de cliente registradas.</p>`
        : `<div style="overflow-x:auto"><table class="v-tabla-res" style="width:100%;border-collapse:collapse;min-width:560px">
            <thead><tr style="text-align:left;border-bottom:1px solid var(--v-line)"><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">#</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Inmueble</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Oferta</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted);text-align:center">Citas</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted);text-align:center">Interesados (aprox.)</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Última cita</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)"></th></tr></thead>
            <tbody>${tablaInmuebles.slice(0, LIMITE_TABLA).map(filaTablaInmueble).join('')}</tbody>
          </table></div>
          ${tablaInmuebles.length > LIMITE_TABLA ? `<p class="v-muted" style="font-size:13px;margin-top:6px">Mostrando los ${LIMITE_TABLA} con más citas, de ${tablaInmuebles.length} inmuebles con al menos una.</p>` : ''}`
    }

    <h3 style="margin-top:28px">Completitud de la ficha</h3>
    <ul style="list-style:none;padding:0;display:flex;flex-direction:column;gap:6px">
      <li style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid var(--v-line)"><span>Con precio cargado</span><span>${conPrecio} de ${totalInmuebles} (${pct(conPrecio, totalInmuebles)}%)</span></li>
      <li style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid var(--v-line)"><span>Con coordenadas</span><span>${conCoordenadas} de ${totalInmuebles} (${pct(conCoordenadas, totalInmuebles)}%)</span></li>
      <li style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid var(--v-line)"><span>Con número de habitaciones</span><span>${conHabitaciones} de ${totalInmuebles} (${pct(conHabitaciones, totalInmuebles)}%)</span></li>
    </ul>

    <h3 style="margin-top:28px">Inventario por ciudad y tipo de oferta</h3>
    ${graficoCiudades || '<p class="v-muted">Sin datos.</p>'}

    <h3 style="margin-top:28px">Bitácora de correos</h3>
    <ul style="list-style:none;padding:0;display:flex;flex-direction:column;gap:6px">${
      Object.keys(correosPorTipoEstado).length
        ? Object.entries(correosPorTipoEstado).map(([tipo, e]) => `<li style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid var(--v-line)"><span>${escape(tipo === 'cliente' ? 'Cliente' : tipo === 'propietario' ? 'Propietario' : tipo)}</span><span>✅ ${e.enviado || 0} · ❌ ${e.fallido || 0} · ⏭️ ${e.omitido || 0}</span></li>`).join('')
        : '<li class="v-muted">Todavía no se ha registrado ningún correo.</li>'
    }</ul>

    <h3 style="margin-top:28px">Equipo y propietarios</h3>
    <div class="v-statbar"><div class="v-stat"><strong>${asesoresActivos}</strong><span>Asesores activos (${asesoresPlanta} planta, ${asesoresFreelance} freelance)</span></div><div class="v-stat"><strong>${totalPropietarios}</strong><span>Propietarios registrados</span></div></div>
    `;
  pintarMasivo();
  subirGraficas(main());
  mejorarTablas(main());
  if (puedeEditarAlertas) montarInformeDemanda(document.getElementById('v-demanda-informe'), contexto.empresaId);
}

const ETIQUETAS_ACCION_BITACORA = {
  creada: 'Creada',
  cancelada: 'Cancelada',
  movida: 'Movida',
  cambio_estado: 'Cambio de estado',
  editada: 'Editada',
};
const ICONOS_ACCION_BITACORA = {
  creada: 'calendar-check',
  cancelada: 'ban',
  movida: 'arrow-up-right',
  cambio_estado: 'check',
  editada: 'clipboard-list',
};
const COLORES_ACCION_BITACORA = {
  creada: 'var(--v-green)',
  cancelada: 'var(--v-red)',
  movida: 'var(--v-blue)',
  cambio_estado: 'var(--v-blue)',
  editada: 'var(--v-muted)',
};
const ETIQUETAS_IMPRESION_BITACORA = {
  me_gusto_mucho: '😍 Le gustó mucho',
  me_gusto: '🙂 Le gustó',
  no_seguro: '😐 No estaba seguro',
  no_me_gusto: '🙁 No le gustó',
};
const ETIQUETAS_INTENCION_BITACORA = {
  avanzar: '✅ Quiere avanzar',
  segunda_visita: '🏡 Segunda visita',
  resolver_dudas: '📲 Resolver dudas',
  ver_otras: '🔎 Ver otras opciones',
  no_interesa: '❌ No le interesa',
};
const ETIQUETAS_MOTIVO_BITACORA = {
  precio: '💰 Precio alto',
  ubicacion: '📍 Ubicación',
  estado: '🛠️ Estado del inmueble',
  tamano: '📐 Tamaño o distribución',
  ruido: '🔊 Ruido o sector',
};

function fechaHoraBitacora(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fechaCortaBitacora(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: 'short', year: 'numeric' });
}

function detalleAccionBitacora(f) {
  if (f.accion === 'cancelada') {
    return f.motivo ? `Motivo: ${escape(f.motivo)}` : 'Sin motivo registrado';
  }
  if (f.accion === 'movida') {
    const antes = `${f.fecha_anterior || ''} ${hora(f.hora_inicio_anterior || '')}`.trim();
    const despues = `${f.fecha_nueva || ''} ${hora(f.hora_inicio_nueva || '')}`.trim();
    return `De ${escape(antes)} a ${escape(despues)}`;
  }
  if (f.accion === 'cambio_estado') {
    return `${escape(f.estado_anterior || '—')} → ${escape(f.estado_nuevo || '—')}`;
  }
  if (f.accion === 'creada') {
    return f.cliente_nombre ? `Cliente: ${escape(f.cliente_nombre)}` : '';
  }
  return '';
}

function filaCitaBitacora(f) {
  const icono = ICONOS_ACCION_BITACORA[f.accion] || 'clipboard-list';
  const color = COLORES_ACCION_BITACORA[f.accion] || 'var(--v-muted)';
  const direccion = f.numero_inmueble ? `#${f.numero_inmueble} · ${f.direccion || ''}` : (f.direccion || 'Sin inmueble');
  return `<tr style="border-bottom:1px solid var(--v-line)">
    <td style="padding:8px 10px;font-size:13px;white-space:nowrap">${fechaHoraBitacora(f.creado_en)}</td>
    <td style="padding:8px 10px;font-size:13px"><span style="display:inline-flex;align-items:center;gap:6px;color:${color}">${icon(icono)}${ETIQUETAS_ACCION_BITACORA[f.accion] || escape(f.accion)}</span></td>
    <td style="padding:8px 10px;font-size:13px">${escape(direccion)}${f.cita_fecha ? `<div class="v-muted" style="font-size:12px">${fechaCortaBitacora(f.cita_fecha)} ${hora(f.cita_hora || '')}</div>` : ''}</td>
    <td style="padding:8px 10px;font-size:13px">${escape(f.asesor_nombre || '—')}</td>
    <td style="padding:8px 10px;font-size:13px">${escape(f.realizado_por_nombre || '—')}</td>
    <td style="padding:8px 10px;font-size:13px">${detalleAccionBitacora(f)}</td>
  </tr>`;
}

function filaEncuestaBitacora(f) {
  const estrellasHtml = f.calificacion
    ? `<span style="color:#E6A817;letter-spacing:1px">${'★'.repeat(f.calificacion)}${'☆'.repeat(5 - f.calificacion)}</span>`
    : '<span class="v-muted">—</span>';
  const badges = [];
  if (f.impresion) badges.push(ETIQUETAS_IMPRESION_BITACORA[f.impresion] || f.impresion);
  if (f.intencion) badges.push(ETIQUETAS_INTENCION_BITACORA[f.intencion] || f.intencion);
  if (f.motivo && f.motivo !== 'no_aplica') badges.push(ETIQUETAS_MOTIVO_BITACORA[f.motivo] || f.motivo);
  const direccion = f.numero_inmueble ? `#${f.numero_inmueble} · ${f.direccion || ''}` : (f.direccion || 'Sin inmueble');
  const chip = (t) => `<span style="display:inline-block;margin:0 4px 4px 0;font-size:12px;padding:2px 8px;border-radius:999px;background:var(--v-tint);border:1px solid var(--v-line)">${escape(t)}</span>`;
  return `<tr style="border-bottom:1px solid var(--v-line)">
    <td style="padding:8px 10px;font-size:13px;white-space:nowrap">${fechaHoraBitacora(f.respondido_en || f.creado_en)}</td>
    <td style="padding:8px 10px;font-size:13px">${escape(direccion)}</td>
    <td style="padding:8px 10px;font-size:13px">${escape(f.asesor_nombre || '—')}</td>
    <td style="padding:8px 10px;font-size:13px">${escape(f.cliente_nombre || '—')}</td>
    <td style="padding:8px 10px;font-size:13px;text-align:center">${estrellasHtml}</td>
    <td style="padding:8px 10px;font-size:13px">${badges.length ? badges.map(chip).join('') : '<span class="v-muted">—</span>'}</td>
    <td style="padding:8px 10px;font-size:13px;max-width:240px">${escape(f.comentario || '')}</td>
    <td style="padding:8px 10px;font-size:13px">${f.respondido ? '<span style="color:var(--v-green)">✓ Respondida</span>' : '<span class="v-muted">Pendiente</span>'}</td>
  </tr>`;
}

async function cargarBitacora() {
  state.bitacoraCargando = true;
  state.bitacoraError = '';
  try {
    const params = {
      p_empresa_id: contexto.empresaId,
      p_desde: state.bitacoraDesde || null,
      p_hasta: state.bitacoraHasta || null,
      p_asesor_id: state.bitacoraAsesorFiltro === 'all' ? null : state.bitacoraAsesorFiltro,
      p_texto: state.bitacoraTexto.trim() || null,
      p_limite: state.bitacoraLimite,
      p_offset: state.bitacoraPagina * state.bitacoraLimite,
    };
    if (state.bitacoraSub === 'citas') {
      params.p_accion = state.bitacoraAccionFiltro === 'all' ? null : state.bitacoraAccionFiltro;
      const { data, error } = await supabase.rpc('agenda_bitacora_citas', params);
      if (error) throw new Error(error.message);
      state.bitacoraFilas = data?.filas || [];
      state.bitacoraTotal = data?.total || 0;
    } else {
      params.p_calificacion_min = state.bitacoraCalifMin === 'all' ? null : Number(state.bitacoraCalifMin);
      const { data, error } = await supabase.rpc('agenda_bitacora_encuestas', params);
      if (error) throw new Error(error.message);
      state.bitacoraFilas = data?.filas || [];
      state.bitacoraTotal = data?.total || 0;
    }
  } catch (error) {
    state.bitacoraError = error.message || 'No se pudo cargar la bitácora.';
    state.bitacoraFilas = [];
    state.bitacoraTotal = 0;
  }
  state.bitacoraCargando = false;
}

async function renderBitacora() {
  if (!state.bitacoraDesde) state.bitacoraDesde = addDiasISO(hoyISO(), -30);
  if (!state.bitacoraHasta) state.bitacoraHasta = hoyISO();
  main().innerHTML = '<p class="v-muted">Cargando bitácora…</p>';
  const asesores = await cargarAsesores();
  await cargarBitacora();

  const desdeN = state.bitacoraPagina * state.bitacoraLimite + 1;
  const hastaN = Math.min(state.bitacoraTotal, desdeN + state.bitacoraLimite - 1);

  const filtroAccion = state.bitacoraSub === 'citas'
    ? `<label class="v-field" for="v-bitacora-accion">Acción<select id="v-bitacora-accion" class="v-input"><option value="all">Todas</option>${Object.entries(ETIQUETAS_ACCION_BITACORA).map(([v, t]) => `<option value="${v}" ${state.bitacoraAccionFiltro === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`
    : `<label class="v-field" for="v-bitacora-calif">Calificación mínima<select id="v-bitacora-calif" class="v-input"><option value="all">Todas</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${state.bitacoraCalifMin === String(n) ? 'selected' : ''}>${n}+ estrellas</option>`).join('')}</select></label>`;

  main().innerHTML = `<div class="v-top"><div><div class="v-eyebrow">Monitoreo operativo</div><h2>Bitácora</h2></div></div>
    <p class="v-note">Historial de lo que pasa con las citas (quién creó, canceló, movió o cambió cada una) y las encuestas de satisfacción que responden los clientes después de cada visita.</p>

    <div style="margin-top:14px;display:inline-flex;border:1px solid var(--v-line);border-radius:10px;overflow:hidden">
      <button type="button" class="v-btn ${state.bitacoraSub === 'citas' ? 'v-primary' : 'v-quiet'}" style="border-radius:0" data-bitacora-sub="citas">${icon('clipboard-list')}Actividad de citas</button>
      <button type="button" class="v-btn ${state.bitacoraSub === 'encuestas' ? 'v-primary' : 'v-quiet'}" style="border-radius:0" data-bitacora-sub="encuestas">${icon('star')}Encuestas de clientes</button>
    </div>

    <div class="v-filters" style="margin-top:14px;display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
      <label class="v-field">Desde<input type="date" class="v-input" id="v-bitacora-desde" value="${state.bitacoraDesde}"></label>
      <label class="v-field">Hasta<input type="date" class="v-input" id="v-bitacora-hasta" value="${state.bitacoraHasta}"></label>
      <label class="v-field" for="v-bitacora-asesor">Asesor<select id="v-bitacora-asesor" class="v-input"><option value="all">Todo el equipo</option>${asesores.map((a) => `<option value="${a.id}" ${state.bitacoraAsesorFiltro === a.id ? 'selected' : ''}>${escape(a.nombre)}</option>`).join('')}</select></label>
      ${filtroAccion}
      <label class="v-field">Buscar<input type="text" class="v-input" id="v-bitacora-texto" placeholder="Cliente, dirección, # inmueble…" value="${escape(state.bitacoraTexto)}"></label>
    </div>

    ${state.bitacoraError ? `<div class="v-error" role="alert" style="margin-top:12px">${escape(state.bitacoraError)}</div>` : ''}

    ${state.bitacoraFilas.length === 0
      ? `<div class="v-empty" style="margin-top:16px">${icon('clipboard-list')}<h3>Sin resultados</h3><p style="margin-top:8px">No hay registros para estos filtros.</p></div>`
      : state.bitacoraSub === 'citas'
        ? `<div style="overflow-x:auto;margin-top:16px"><table class="v-tabla-res" style="width:100%;border-collapse:collapse;min-width:720px">
            <thead><tr style="text-align:left;border-bottom:1px solid var(--v-line)"><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Cuándo</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Acción</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Inmueble / cita</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Asesor</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Quién lo hizo</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Detalle</th></tr></thead>
            <tbody>${state.bitacoraFilas.map(filaCitaBitacora).join('')}</tbody>
          </table></div>`
        : `<div style="overflow-x:auto;margin-top:16px"><table class="v-tabla-res" style="width:100%;border-collapse:collapse;min-width:820px">
            <thead><tr style="text-align:left;border-bottom:1px solid var(--v-line)"><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Cuándo</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Inmueble</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Asesor</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Cliente</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted);text-align:center">Calificación</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Impresión / intención / motivo</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Comentario</th><th style="padding:8px 10px;font-size:12.5px;color:var(--v-muted)">Estado</th></tr></thead>
            <tbody>${state.bitacoraFilas.map(filaEncuestaBitacora).join('')}</tbody>
          </table></div>`
    }

    ${state.bitacoraTotal > 0 ? `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;flex-wrap:wrap;gap:8px">
      <p class="v-muted" style="font-size:13px">Mostrando ${desdeN}–${hastaN} de ${state.bitacoraTotal}</p>
      <div style="display:flex;gap:8px">
        <button type="button" class="v-btn v-quiet" data-bitacora-anterior ${state.bitacoraPagina === 0 ? 'disabled' : ''}>${icon('chevron-left')}Anterior</button>
        <button type="button" class="v-btn v-quiet" data-bitacora-siguiente ${hastaN >= state.bitacoraTotal ? 'disabled' : ''}>Siguiente${icon('chevron-right')}</button>
      </div>
    </div>` : ''}
  `;
}

function adjuntarEventos(rootEl) {
  rootEl.addEventListener('input', (e) => {
    if (e.target.id === 'v-search') {
      const valor = e.target.value;
      clearTimeout(buscarInmueblesDebounce);
      buscarInmueblesDebounce = setTimeout(() => {
        state.query = valor;
        state.pagina = 0;
        renderInmuebles();
      }, 2500);
    }
    if (e.target.id === 'v-bitacora-texto') {
      const valor = e.target.value;
      clearTimeout(buscarBitacoraDebounce);
      buscarBitacoraDebounce = setTimeout(() => {
        state.bitacoraTexto = valor;
        state.bitacoraPagina = 0;
        render();
      }, 900);
    }
    if (e.target.id === 'v-cliente') state.cliente = e.target.value;
    if (e.target.id === 'v-telefono') state.telefono = e.target.value;
    if (e.target.id === 'v-correo') state.correo = e.target.value;
    if (e.target.id === 'v-interna-titulo') state.interna.titulo = e.target.value;
    if (e.target.id === 'v-interna-enlace') state.interna.enlace = e.target.value;
    if (e.target.id === 'v-interna-hora') state.interna.hora = e.target.value;
    if (e.target.id === 'v-interna-direccion') state.interna.direccionLibre = e.target.value;
    if (e.target.id === 'v-interna-notas') state.interna.notas = e.target.value;
    if (e.target.id === 'v-interna-contacto-nombre') state.interna.contactoNombre = e.target.value;
    if (e.target.id === 'v-interna-contacto-telefono') state.interna.contactoTelefono = e.target.value;
    if (e.target.id === 'v-interna-contacto-email') state.interna.contactoEmail = e.target.value;
    if (e.target.id === 'v-interna-propietario-nombre') state.interna.propietarioNombre = e.target.value;
    if (e.target.id === 'v-interna-propietario-telefono') state.interna.propietarioTelefono = e.target.value;
    if (e.target.id === 'v-interna-valor-estimado') state.interna.valorEstimado = e.target.value;
  });

  rootEl.addEventListener('change', async (e) => {
    if (e.target.id === 'v-masivo-alcance') {
      masivo.alcance = e.target.value;
      pintarMasivo();
      return;
    }
    if (e.target.id === 'v-masivo-limite') {
      masivo.limite = e.target.value;
      pintarMasivo();
      return;
    }
    if (e.target.id === 'v-asesor') {
      state.asesorFiltro = e.target.value;
      render();
    }
    if (e.target.id === 'v-bitacora-asesor') {
      state.bitacoraAsesorFiltro = e.target.value;
      state.bitacoraPagina = 0;
      render();
    }
    if (e.target.id === 'v-bitacora-accion') {
      state.bitacoraAccionFiltro = e.target.value;
      state.bitacoraPagina = 0;
      render();
    }
    if (e.target.id === 'v-bitacora-calif') {
      state.bitacoraCalifMin = e.target.value;
      state.bitacoraPagina = 0;
      render();
    }
    if (e.target.id === 'v-bitacora-desde') {
      state.bitacoraDesde = e.target.value;
      state.bitacoraPagina = 0;
      render();
    }
    if (e.target.id === 'v-bitacora-hasta') {
      state.bitacoraHasta = e.target.value;
      state.bitacoraPagina = 0;
      render();
    }
    if (e.target.id === 'v-ciudad') {
      state.ciudadFiltro = e.target.value;
      state.pagina = 0;
      renderInmuebles();
    }
    if (e.target.id === 'v-modo') {
      state.modoFiltro = e.target.value;
      state.pagina = 0;
      renderInmuebles();
    }
    if (e.target.id === 'v-fecha-visita') {
      state.fechaVisita = e.target.value;
      state.slots = [];
      state.errorReserva = '';
      render();
    }
    if (e.target.id === 'v-interna-tipo') {
      state.interna.tipo = e.target.value;
      state.interna.slotsCaptacion = [];
      state.interna.slotSeleccionado = null;
      state.interna.errorSlots = '';
      render();
    }
    if (e.target.id === 'v-interna-virtual') {
      state.interna.virtual = e.target.checked;
      render();
    }
    if (e.target.id === 'v-interna-asesor') { state.interna.asesorId = e.target.value; if (state.interna.tipo === 'otro') render(); }
    if (e.target.id === 'v-interna-inmueble') {
      state.interna.inmuebleId = e.target.value;
      const elegido = (inmueblesCache || []).find((x) => x.id === e.target.value);
      state.interna.direccionLibre = elegido ? [elegido.direccion, elegido.ciudad].filter(Boolean).join(', ') : '';
      state.interna.direccionDeInmueble = state.interna.direccionLibre;
      render();
    }
    if (e.target.id === 'v-interna-fecha') {
      state.interna.fecha = e.target.value;
      if (state.interna.tipo === 'captacion') buscarSlotsCaptacion();
      else render();
    }
    if (e.target.id === 'v-interna-hora') { state.interna.hora = e.target.value; if (state.interna.tipo === 'otro') render(); }
    if (e.target.id === 'v-interna-hora-fin') {
      const ini = minutosHora(state.interna.hora);
      const fin = minutosHora(e.target.value);
      if (ini != null && fin != null && fin > ini) state.interna.duracion = String(fin - ini);
      render();
    }
    if (e.target.id === 'v-interna-ciudad-captacion') {
      const ciudad = (await cargarCiudadesZonasCaptacion()).ciudades.find((c) => c.id === e.target.value);
      state.interna.ciudadId = e.target.value;
      state.interna.ciudadLibre = ciudad ? ciudad.nombre : '';
      state.interna.coberturaId = '';
      buscarSlotsCaptacion();
    }
    if (e.target.id === 'v-interna-cobertura') {
      state.interna.coberturaId = e.target.value;
      buscarSlotsCaptacion();
    }
    if (e.target.id === 'v-interna-asesor-captacion' && state.interna.slotSeleccionado) {
      state.interna.slotSeleccionado = seleccionarHorario(state.interna.slotSeleccionado, e.target.value);
      state.interna.asesorId = state.interna.slotSeleccionado.asesorId;
      render();
    }
    if (e.target.id === 'v-interna-tipo-inmueble') state.interna.tipoInmuebleCaptacion = e.target.value;
    if (e.target.id === 'v-interna-origen') state.interna.origenCaptacion = e.target.value;
    if (e.target.id === 'v-interna-mandato-exclusivo') state.interna.mandatoExclusivo = e.target.checked;
  });

  rootEl.addEventListener('click', async (e) => {
    // El menú lateral debe responder desde cualquier vista (también desde Pendientes, que maneja sus propios botones).
    const botonMenu = e.target.closest('button[data-view]');
    if (botonMenu && !botonMenu.disabled && rootEl.contains(botonMenu)) {
      setView(botonMenu.dataset.view);
      return;
    }
    if (state.view !== 'agenda' && state.view !== 'interna' && state.view !== 'properties' && state.view !== 'team' && state.view !== 'informes' && state.view !== 'bitacora' && state.view !== 'reserva' && state.view !== 'exito') return;
    const b = e.target.closest('button');
    if (!b || b.disabled || !rootEl.contains(b)) return;

    if (b.dataset.view) {
      setView(b.dataset.view);
      return;
    }
    if (b.dataset.bitacoraSub) {
      state.bitacoraSub = b.dataset.bitacoraSub;
      state.bitacoraPagina = 0;
      render();
      return;
    }
    if (b.hasAttribute('data-bitacora-anterior')) {
      state.bitacoraPagina = Math.max(0, state.bitacoraPagina - 1);
      render();
      return;
    }
    if (b.hasAttribute('data-bitacora-siguiente')) {
      state.bitacoraPagina += 1;
      render();
      return;
    }
    if (b.hasAttribute('data-new')) {
      state.query = '';
      state.ciudadFiltro = 'all';
      state.modoFiltro = 'all';
      state.mostrarNoDisponibles = false;
      state.pagina = 0;
      setView('properties');
      return;
    }
    if (b.dataset.quitarParticipante) {
      const { error } = await supabase.rpc('agenda_quitar_participante', { p_id: b.dataset.quitarParticipante });
      if (error) toast(error.message);
      render();
      return;
    }
    if (b.dataset.agregarPersona) {
      const citaId = b.dataset.agregarPersona;
      const hueco = b.closest('article').querySelector('[data-participantes]');
      const lista = (await cargarAsesores()).filter((a) => a.activo);
      hueco.innerHTML = `<form class="v-cancelbox" data-form-participante="${citaId}"><label class="v-field">Asesor o persona de la empresa<select class="v-input" name="quien"><option value="">Selecciona…</option>${lista.map((a) => `<option value="${a.id}">${escape(a.nombre)}${a.rol && a.rol !== 'asesor' ? ' · ' + (a.rol === 'admin' || a.rol === 'super_admin' ? 'administración' : escape(a.rol)) : ''}</option>`).join('')}<option value="__otra">Otra persona (escribir nombre)</option></select></label><label class="v-field" name-wrap hidden>Nombre<input class="v-input" name="nombre" maxlength="120"></label><div style="display:flex;gap:8px;margin-top:8px"><button type="submit" class="v-btn v-primary">Agregar a la visita</button><button type="button" class="v-btn v-quiet" data-cancelar-participante>Cancelar</button></div></form>`;
      const f = hueco.querySelector('form');
      f.quien.onchange = () => { f.querySelector('[name-wrap]').hidden = f.quien.value !== '__otra'; };
      f.querySelector('[data-cancelar-participante]').onclick = () => cargarParticipantes();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const valor = f.quien.value;
        if (!valor) return;
        const a = lista.find((x) => x.id === valor);
        const nombreLibre = f.nombre.value.trim();
        if (valor === '__otra' && !nombreLibre) { toast('Escribe el nombre de la persona.'); return; }
        // Quien no es asesor (administrador, coordinador u otra persona) exige confirmación explícita.
        const noEsAsesor = valor === '__otra' || (a && a.rol && a.rol !== 'asesor');
        if (noEsAsesor && !confirm(`${valor === '__otra' ? nombreLibre : a.nombre} no es asesor. ¿Confirmas que quieres agregarle a esta visita?`)) return;
        // La función de la base crea además la cita "espejo" en la agenda del acompañante, así que su horario queda ocupado.
        const llamar = (forzar) => supabase.rpc('agenda_agregar_participante', { p_cita_id: citaId, p_asesor_id: valor === '__otra' ? null : valor, p_nombre_libre: valor === '__otra' ? nombreLibre : null, p_forzar: forzar });
        let { error } = await llamar(false);
        if (error && /ya tiene otra cita/.test(error.message || '') && confirm(`${error.message}.\n\n¿Agregarlo de todos modos? Quedará con dos citas a la vez.`)) ({ error } = await llamar(true));
        if (error) toast(/Could not find the function/.test(error.message || '') ? 'Falta aplicar el SQL 069 para poder agregar personas.' : error.message);
        else toast('Persona agregada a la visita. Su horario queda ocupado en su agenda.');
        cargarParticipantes();
        if (!error) render();
      };
      return;
    }
    if (b.hasAttribute('data-cambiar-asesor')) {
      state.interna = { tipo: 'inventario', asesorId: '', inmuebleId: '', direccionLibre: '', ciudadLibre: '', fecha: state.fecha, hora: '09:00', duracion: '', titulo: '', notas: '', coberturaId: '', ciudadId: '', propietarioNombre: '', propietarioTelefono: '', tipoInmuebleCaptacion: '', valorEstimado: '', origenCaptacion: '', contactoNombre: '', contactoTelefono: '', contactoEmail: '', mandatoExclusivo: false, slotsCaptacion: [], slotSeleccionado: null, buscandoSlots: false, errorSlots: '', virtual: false, enlace: '', cruce: null, cruceClave: '', cruceOk: '' };
      const elegido = (inmueblesCache || []).find((x) => x.id === state.inmueble);
      Object.assign(state.interna, { tipo: 'visita_cliente', inmuebleId: state.inmueble || '', fecha: state.fechaVisita || state.fecha, direccionLibre: elegido ? [elegido.direccion, elegido.ciudad].filter(Boolean).join(', ') : '' });
      state.interna.direccionDeInmueble = state.interna.direccionLibre;
      state.errorInterna = '';
      setView('interna');
      return;
    }
    if (b.hasAttribute('data-new-interna')) {
      state.interna = { tipo: 'inventario', asesorId: '', inmuebleId: '', direccionLibre: '', ciudadLibre: '', fecha: state.fecha, hora: '09:00', duracion: '', titulo: '', notas: '', coberturaId: '', ciudadId: '', propietarioNombre: '', propietarioTelefono: '', tipoInmuebleCaptacion: '', valorEstimado: '', origenCaptacion: '', contactoNombre: '', contactoTelefono: '', contactoEmail: '', mandatoExclusivo: false, slotsCaptacion: [], slotSeleccionado: null, buscandoSlots: false, errorSlots: '', virtual: false, enlace: '', cruce: null, cruceClave: '', cruceOk: '' };
      state.errorInterna = '';
      setView('interna');
      return;
    }
    if (b.hasAttribute('data-volver-agenda')) {
      setView('agenda');
      return;
    }
    if (b.dataset.slotCaptacion) {
      const idx = Number(b.dataset.slotCaptacion);
      const slot = state.interna.slotsCaptacion[idx];
      if (slot) {
        const elegido = seleccionarHorario(slot);
        state.interna.slotSeleccionado = elegido;
        state.interna.asesorId = elegido.asesorId;
        state.interna.fecha = elegido.fecha;
        state.interna.hora = elegido.horaInicio.slice(0, 5);
      }
      render();
      return;
    }
    if (b.dataset.mover) {
      const c = state.citasHoy.find((x) => x.id === b.dataset.mover);
      state.moveId = b.dataset.mover;
      state.moveFecha = c ? c.fecha : state.fecha;
      state.moveHora = c ? c.hora_inicio.slice(0, 5) : '';
      state.moveError = '';
      render();
      return;
    }
    if (b.dataset.vista) {
      state.vistaAgenda = b.dataset.vista;
      render();
      return;
    }
    if (b.dataset.verdia) {
      state.fecha = b.dataset.verdia;
      state.vistaAgenda = 'dia';
      render();
      return;
    }
    if (b.dataset.dia) {
      const n = Number(b.dataset.dia);
      if (state.vistaAgenda === 'semana') state.fecha = addDiasISO(state.fecha, n * 7);
      else if (state.vistaAgenda === 'mes') state.fecha = addMesesISO(state.fecha, n);
      else state.fecha = addDiasISO(state.fecha, n);
      render();
      return;
    }
    if (b.hasAttribute('data-toggle-no-disponibles')) {
      state.mostrarNoDisponibles = !state.mostrarNoDisponibles;
      state.pagina = 0;
      state.errorReactivar = '';
      renderInmuebles();
      return;
    }
    if (b.dataset.reactivar) {
      const id = b.dataset.reactivar;
      state.reactivarId = id;
      state.errorReactivar = '';
      render();
      (async () => {
        const { error } = await supabase.rpc('agenda_reactivar_inmueble', { p_inmueble_id: id });
        state.reactivarId = null;
        if (error) {
          state.errorReactivar = 'No se pudo reactivar: ' + error.message;
          render();
          return;
        }
        [inmueblesCache, todosInmueblesCache].forEach((cache) => {
          const fila = cache?.find((i) => i.id === id);
          if (fila) {
            fila.no_disponible_manual = false;
            fila.no_disponible_motivo = null;
            fila.no_disponible_detalle = '';
            fila.no_disponible_en = null;
          }
        });
        inmueblesCache = null;
        toast('Inmueble reactivado. Vuelve a aparecer en el inventario disponible.');
        render();
      })();
      return;
    }
    if (b.hasAttribute('data-editar-alertas')) {
      state.informesEditandoAlertas = true;
      state.informesErrorAlertas = '';
      renderInformes();
      return;
    }
    if (b.hasAttribute('data-cerrar-alertas')) {
      state.informesEditandoAlertas = false;
      state.informesErrorAlertas = '';
      renderInformes();
      return;
    }
    if (b.hasAttribute('data-masivo-revisar')) { masivo.fase = 'confirmar'; pintarMasivo(); return; }
    if (b.hasAttribute('data-masivo-volver')) { masivo.fase = 'config'; pintarMasivo(); return; }
    if (b.hasAttribute('data-masivo-enviar')) { enviarInformesMasivo(); return; }
    if (b.hasAttribute('data-masivo-detener')) { masivo.detener = true; pintarMasivo(); return; }
    if (b.hasAttribute('data-masivo-cerrar')) { masivo.fase = 'config'; pintarMasivo(); return; }
    if (b.dataset.pruebaInforme) {
      b.disabled = true;
      const textoOriginal = b.innerHTML;
      b.innerHTML = 'Enviando…';
      const r = await enviarPrueba({ supabase, funcion: 'enviar-informe-propietario', cuerpo: { inmueble_id: b.dataset.pruebaInforme } });
      toast(r.ok ? `Prueba enviada a ${r.enviadoA}. Revisa tu bandeja; si algo se ve mal, pulsa «Reportar».` : r.error);
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.reportarInforme) {
      const msg = await reportarProblemaCorreo({ supabase, empresaId: contexto.empresaId, que: `Informe al propietario · inmueble ${b.dataset.reportarInforme}` });
      if (msg) toast(msg);
      return;
    }
    if (b.dataset.enviarInforme) {
      const inmuebleId = b.dataset.enviarInforme;
      b.disabled = true;
      const textoOriginal = b.innerHTML;
      b.innerHTML = 'Enviando…';
      try {
        const { data, error } = await supabase.functions.invoke('enviar-informe-propietario', { body: { inmueble_id: inmuebleId } });
        if (error) throw error;
        if (data?.total_propietarios === 0) {
          toast('Este inmueble no tiene propietarios con correo registrado.');
        } else if (data?.enviados > 0) {
          toast(`Informe enviado a ${data.enviados} de ${data.total_propietarios} propietario${data.total_propietarios === 1 ? '' : 's'}.`);
        } else {
          toast('No se pudo enviar el informe a ningún propietario. Revisa la bitácora de correos.');
        }
      } catch (err) {
        toast('No se pudo enviar el informe: ' + (err?.message || 'error desconocido'));
      }
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.restriccion) {
      state.restriccionId = state.restriccionId === b.dataset.restriccion ? null : b.dataset.restriccion;
      state.errorRestriccion = '';
      renderInmuebles();
      return;
    }
    if (b.dataset.inspRegistrar) {
      const id = b.dataset.inspRegistrar;
      const campo = root().querySelector(`[data-insp-codigo="${id}"]`);
      const codigo = (campo?.value || '').trim();
      if (!/^\d{4}$/.test(codigo)) { toast('El código tiene 4 números.'); return; }
      b.disabled = true;
      const { data, error } = await supabase.rpc('agenda_inspeccion_registrar_codigo', { p_cita_id: id, p_momento: b.dataset.momento, p_codigo: codigo });
      if (error) { b.disabled = false; toast('No se pudo registrar: ' + error.message); return; }
      toast(data?.mensaje || (data?.ok ? 'Listo.' : 'No se pudo registrar el código.'));
      // Registrada la llegada, el arrendatario recibe por correo su código de salida; registrada la salida, la encuesta (no bloquea nada si falla).
      if (data?.ok) supabase.functions.invoke('avisar-inspeccion', { body: { cita_id: id, momento: b.dataset.momento === 'entrada' ? 'salida' : 'encuesta' } }).catch(() => {});
      if (data?.ok) await cargarInspecciones(); else { b.disabled = false; if (campo) { campo.value = ''; campo.focus(); } }
      return;
    }
    if (b.dataset.codigoAsesor) {
      const id = b.dataset.codigoAsesor;
      const caja = root().querySelector(`[data-codigo-caja="${id}"]`);
      b.disabled = true;
      const { data, error } = await supabase.rpc('agenda_cita_codigo_asesor', { p_cita_id: id });
      b.disabled = false;
      if (error || !data?.ok) { toast(error ? 'No se pudo leer el código: ' + error.message : data?.mensaje || 'No se pudo leer el código.'); return; }
      if (caja) caja.innerHTML = `Tu código de identificación: <strong style="font-size:26px;letter-spacing:6px;color:var(--empresa-principal,#1a2c45)">${escape(data.codigo)}</strong><br>Díselo a quien te recibe al llegar. Si no lo pide, no pasa nada: sigue con la visita.`;
      return;
    }
    if (b.dataset.codigoEnviar) {
      const textoOriginal = b.innerHTML;
      b.disabled = true;
      b.textContent = 'Enviando…';
      try {
        const { data, error } = await supabase.functions.invoke('avisar-codigo-captacion', { body: { cita_id: b.dataset.codigoEnviar } });
        if (error) throw error;
        toast(data?.enviado ? 'Se envió el código al propietario.' : (data?.motivo || 'No se pudo enviar el código.'));
      } catch (err) {
        toast('No se pudo enviar el código: ' + (err?.message || 'error desconocido'));
      }
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.fueraCobertura) {
      const nota = window.prompt('Vas a cancelar esta captación porque el inmueble queda FUERA de la zona de cobertura y se le avisará al propietario por correo (y por WhatsApp si nos escribió por ahí). Si quieres, escribe una nota interna; déjala vacía si no:', '');
      if (nota === null) return;
      const textoOriginal = b.innerHTML;
      b.disabled = true;
      b.textContent = 'Cancelando…';
      try {
        const { data, error } = await supabase.functions.invoke('avisar-fuera-cobertura', { body: { cita_id: b.dataset.fueraCobertura, nota } });
        if (error || data?.ok === false) { let m = data?.error; if (!m && error?.context?.json) { try { m = (await error.context.json())?.error; } catch { /* sin detalle */ } } throw new Error(m || error?.message || 'error desconocido'); }
        toast('Captación cancelada. ' + (data.correo ? 'Se le avisó al propietario por correo.' : 'El propietario no tiene correo registrado: avísale tú.') + (data.whatsapp ? ' También por WhatsApp.' : ''));
        render();
        return;
      } catch (err) {
        toast('No se pudo marcar fuera de cobertura: ' + (err?.message || 'error desconocido'));
      }
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.inspManual) {
      const id = b.dataset.inspManual;
      const momento = b.dataset.momento;
      const motivo = window.prompt(`Vas a registrar ${momento === 'entrada' ? 'la llegada' : 'la salida'} SIN código. Escribe el motivo (queda guardado con tu nombre):`, '');
      if (!motivo) return;
      b.disabled = true;
      const { data, error } = await supabase.rpc('agenda_inspeccion_registrar_manual', { p_cita_id: id, p_momento: momento, p_motivo: motivo });
      if (error) { b.disabled = false; toast('No se pudo registrar: ' + error.message); return; }
      toast(data?.mensaje || (data?.ok ? 'Listo.' : 'No se pudo registrar.'));
      if (data?.ok) supabase.functions.invoke('avisar-inspeccion', { body: { cita_id: id, momento: momento === 'entrada' ? 'salida' : 'encuesta' } }).catch(() => {});
      if (data?.ok) await cargarInspecciones(); else b.disabled = false;
      return;
    }
    if (b.dataset.inspAvisar) {
      const textoOriginal = b.innerHTML;
      b.disabled = true;
      b.textContent = 'Enviando…';
      try {
        const { data, error } = await supabase.functions.invoke('avisar-inspeccion', { body: { cita_id: b.dataset.inspAvisar } });
        if (error) throw error;
        toast(data?.enviado ? 'Se informó al arrendatario.' : (data?.motivo || 'No se pudo informar al arrendatario.'));
      } catch (err) {
        toast('No se pudo informar al arrendatario: ' + (err?.message || 'error desconocido'));
      }
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.avisarArrendatario) {
      const textoOriginal = b.innerHTML;
      b.disabled = true;
      b.textContent = 'Enviando…';
      try {
        const { data, error } = await supabase.functions.invoke('avisar-arrendatario', { body: { cita_id: b.dataset.avisarArrendatario } });
        if (error) throw error;
        if (data?.enviado) {
          toast('Se informó al arrendatario.');
          await render();
          return;
        }
        toast(data?.motivo || 'No se pudo informar al arrendatario.');
      } catch (err) {
        toast('No se pudo informar al arrendatario: ' + (err?.message || 'error desconocido'));
      }
      b.disabled = false;
      b.innerHTML = textoOriginal;
      return;
    }
    if (b.dataset.borrarRestriccion) {
      const inmuebleId = b.dataset.borrarRestriccion;
      if (!window.confirm('¿Restablecer los horarios de visita de este inmueble? Se borran los días, las horas, la duración, el horario por día y la fecha de inicio; volverá a regir el horario normal de la empresa. Las franjas puntuales que haya abierto o bloqueado el arrendatario no se tocan.')) return;
      b.disabled = true;
      const { error } = await supabase.rpc('agenda_actualizar_restriccion_inmueble', {
        p_inmueble_id: inmuebleId,
        p_dias_permitidos: null,
        p_hora_desde: null,
        p_hora_hasta: null,
        p_duracion_minutos: null,
        p_citas_desde: null,
      });
      if (error) {
        b.disabled = false;
        state.errorRestriccion = 'No se pudo borrar: ' + error.message;
        renderInmuebles();
        return;
      }
      [inmueblesCache, todosInmueblesCache].forEach((cache) => {
        const fila = cache?.find((i) => i.id === inmuebleId);
        if (fila) {
          fila.dias_visita_permitidos = null;
          fila.hora_visita_desde = null;
          fila.hora_visita_hasta = null;
          fila.duracion_visita_minutos = null;
          fila.citas_desde = null;
          fila.horario_por_dia = null;
        }
      });
      state.restriccionId = null;
      state.errorRestriccion = '';
      toast('Horarios de visita restablecidos.');
      renderInmuebles();
      return;
    }
    if (b.hasAttribute('data-cerrar-restriccion')) {
      state.restriccionId = null;
      state.errorRestriccion = '';
      renderInmuebles();
      return;
    }
    if (b.dataset.nodisponible) {
      state.noDisponibleId = state.noDisponibleId === b.dataset.nodisponible ? null : b.dataset.nodisponible;
      state.errorNoDisponible = '';
      renderInmuebles();
      return;
    }
    if (b.hasAttribute('data-cerrar-nodisponible')) {
      state.noDisponibleId = null;
      state.errorNoDisponible = '';
      renderInmuebles();
      return;
    }
    if (b.dataset.reservar) {
      startReserva(b.dataset.reservar);
      return;
    }
    if (b.hasAttribute('data-volver')) {
      setView('properties');
      return;
    }
    if (b.dataset.slot !== undefined) {
      state.slot = Number(b.dataset.slot);
      rootEl.querySelectorAll('[data-slot]').forEach((el) => el.setAttribute('aria-pressed', String(Number(el.dataset.slot) === state.slot)));
      const boton = rootEl.querySelector('#v-reserva-form button[type=submit]');
      if (boton) boton.disabled = false;
      return;
    }
    if (b.dataset.chipFeedback) {
      const area = rootEl.querySelector('#v-feedback-texto');
      if (area) {
        const frase = b.dataset.chipFeedback;
        const trozos = area.value.split(/\.\s*/).map((x) => x.trim()).filter(Boolean);
        const i = trozos.indexOf(frase);
        if (i >= 0) trozos.splice(i, 1); else trozos.unshift(frase);
        area.value = trozos.length ? trozos.join('. ') + '.' : '';
        b.setAttribute('aria-pressed', String(i < 0));
        b.classList.toggle("v-opcion-on", i < 0);
      }
      return;
    }
    if (b.dataset.completar) {
      state.completarId = b.dataset.completar;
      render();
      return;
    }
    if (b.dataset.guardarrealizada) {
      const textarea = rootEl.querySelector('#v-feedback-texto');
      const comentario = textarea ? textarea.value.trim() : '';
      const citaIdRealizada = b.dataset.guardarrealizada;
      b.disabled = true;
      const { error } = await supabase.from('agenda_citas').update({ estado: 'completada', feedback_cliente: comentario || null }).eq('id', citaIdRealizada);
      b.disabled = false;
      state.completarId = null;
      toast(error ? 'No se pudo guardar: ' + error.message : 'Marcada como realizada. El comentario queda guardado para el informe al propietario.');
      if (!error) {
        // La encuesta sale sola N minutos después de la visita (Configuración). Solo se manda aquí, al marcar «Realizada»,
        // si la empresa la desactivó o si el envío automático aún no está habilitado en la base de datos.
        const { data: cfgEncuesta, error: errCfgEncuesta } = await supabase.from('agenda_configuracion').select('encuesta_automatica').eq('empresa_id', contexto.empresaId).maybeSingle();
        if (errCfgEncuesta || cfgEncuesta?.encuesta_automatica === false) {
          supabase.functions.invoke('enviar-encuesta-cliente', { body: { cita_id: citaIdRealizada } }).catch(() => {});
        }
      }
      render();
      return;
    }
    if (b.dataset.cancelar) {
      state.cancelId = b.dataset.cancelar;
      render();
      return;
    }
    if (b.dataset.mantener) {
      state.cancelId = null;
      state.moveId = null;
      state.completarId = null;
      render();
      return;
    }
    if (b.dataset.radicar) {
      b.disabled = true;
      toast('Enviando…');
      const texto = await enviarRadicacion(b.dataset.radicar);
      b.disabled = false;
      toast(texto);
      render();
      return;
    }
    if (b.dataset.llegada) {
      b.disabled = true;
      const r = await registrarLlegada(b.dataset.llegada);
      b.disabled = false;
      if (r.cancelado) return;
      toast(r.texto);
      if (r.ok) render();
      return;
    }
    if (b.hasAttribute('data-cruce-confirmar')) {
      state.interna.cruceOk = state.interna.cruceClave;
      state.interna.cruce = null;
      rootEl.querySelector('#v-interna-form')?.requestSubmit();
      return;
    }
    if (b.hasAttribute('data-cruce-cambiar')) {
      state.interna.cruce = null;
      state.errorInterna = '';
      render();
      return;
    }
    if (b.dataset.forzarmover) {
      if (!confirm('Ese horario está ocupado. ¿Mover la cita de todos modos? Quedará registrado que tú autorizaste el cruce.')) return;
      b.disabled = true;
      const { error } = await supabase.rpc('agenda_mover_cita', {
        p_cita_id: b.dataset.forzarmover,
        p_solicitante_asesor_id: null,
        p_nueva_fecha: state.moveFecha,
        p_nueva_hora_inicio: state.moveHora,
        p_forzar: true,
      });
      b.disabled = false;
      if (error) {
        state.moveError = 'No se pudo mover: ' + error.message;
        render();
        return;
      }
      state.moveId = null;
      state.moveError = '';
      state.moveForzable = false;
      render();
      toast('Cita movida sobre un horario ocupado. ' + (await avisarCambioCita(b.dataset.forzarmover, 'movida')));
      return;
    }
    if (b.dataset.confirmarmover) {
      const fechaInput = rootEl.querySelector('#v-mover-fecha');
      const horaInput = rootEl.querySelector('#v-mover-hora');
      const nuevaFecha = fechaInput ? fechaInput.value : state.moveFecha;
      const nuevaHora = horaInput ? horaInput.value : state.moveHora;
      if (!nuevaFecha || !nuevaHora) {
        state.moveError = 'Escoge fecha y hora.';
        render();
        return;
      }
      b.disabled = true;
      const { error } = await supabase.rpc('agenda_mover_cita', {
        p_cita_id: b.dataset.confirmarmover,
        p_solicitante_asesor_id: null,
        p_nueva_fecha: nuevaFecha,
        p_nueva_hora_inicio: nuevaHora,
      });
      b.disabled = false;
      if (error) {
        const ocupado = error.message.includes('ya no está disponible') || error.message.includes('ya tiene una cita');
        state.moveError = ocupado ? 'Ese horario ya no está disponible para este asesor.' : 'No se pudo mover: ' + error.message;
        state.moveFecha = nuevaFecha;
        state.moveHora = nuevaHora;
        state.moveForzable = ocupado && (await puedeCruzar(contexto.empresaId));
        render();
        return;
      }
      state.moveId = null;
      state.moveError = '';
      toast('Cita movida. Avisando por correo…');
      render();
      toast('Cita movida al nuevo horario. ' + (await avisarCambioCita(b.dataset.confirmarmover, 'movida')));
      return;
    }
    if (b.dataset.confirmarcancelar) {
      b.disabled = true;
      const { error } = await supabase.rpc('agenda_cancelar_cita', { p_cita_id: b.dataset.confirmarcancelar, p_solicitante_asesor_id: null, p_motivo: '' });
      state.cancelId = null;
      toast(error ? 'No se pudo cancelar: ' + error.message : 'Cancelada. Avisando por correo…');
      render();
      if (!error) toast('Cancelada. El horario vuelve a estar disponible. ' + (await avisarCambioCita(b.dataset.confirmarcancelar, 'cancelada')));
      return;
    }
    if (b.hasAttribute('data-iragenda')) {
      state.fecha = state.ultimaCitaCreada.fecha;
      setView('agenda');
      return;
    }
  });

  rootEl.addEventListener('submit', async (e) => {
    if (e.target.id === 'v-interna-form') {
      e.preventDefault();
      const it = state.interna;
      const esCaptacion = it.tipo === 'captacion';
      if (esCaptacion) {
        if (!it.ciudadId) {
          errorInterno('Selecciona la ciudad.');
          return;
        }
        if (!it.direccionLibre.trim()) {
          errorInterno('Escribe la dirección del inmueble a captar.');
          return;
        }
        if (!it.slotSeleccionado) {
          errorInterno('Busca horarios disponibles y elige uno.');
          return;
        }
      } else {
        if (!it.asesorId) {
          errorInterno('Selecciona un asesor.');
          return;
        }
        if (TIPOS_CON_INMUEBLE.includes(it.tipo) && !it.inmuebleId) {
          errorInterno('Selecciona un inmueble.');
          return;
        }
        if (!it.inmuebleId && !it.direccionLibre.trim() && !it.titulo.trim()) {
          errorInterno('Falta el lugar. Elige un inmueble o escribe una dirección o un título.');
          return;
        }
      }
      if (it.fecha && it.hora && `${it.fecha}T${it.hora.slice(0, 5)}` < new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 16)) {
        errorInterno('Esa hora ya pasó. Elige una fecha y hora posteriores a la actual.');
        return;
      }
      const boton = e.target.querySelector('button[type=submit]');
      boton.disabled = true;
      boton.textContent = 'Guardando…';
      const claveActual =claveHorario({ asesorId: it.asesorId, inmuebleId: it.inmuebleId, fecha: it.fecha, hora: it.hora, duracion: it.duracion });
      if (!esCaptacion && it.cruceOk !== claveActual) {
        const cruce = await revisarCruce({ empresaId: contexto.empresaId, asesorId: it.asesorId, inmuebleId: it.inmuebleId, fecha: it.fecha, hora: it.hora, duracion: it.duracion });
        if (!cruce.libre) {
          boton.disabled = false;
          it.cruce = cruce;
          it.cruceClave = claveActual;
          state.errorInterna = '';
          render();
          return;
        }
      }
      const { data: citaNuevaId, error } = await supabase.rpc('agenda_crear_cita_interna', {
        p_empresa_id: contexto.empresaId,
        p_asesor_id: it.asesorId,
        p_fecha: it.fecha,
        p_hora_inicio: it.hora,
        p_inmueble_id: esCaptacion ? null : it.inmuebleId || null,
        p_tipo_cita: it.tipo,
        p_titulo: it.titulo.trim(),
        p_direccion_libre: esCaptacion || !it.inmuebleId || (it.direccionLibre.trim() && it.direccionLibre.trim() !== (it.direccionDeInmueble || '').trim()) ? it.direccionLibre.trim() : '',
        p_ciudad_libre: esCaptacion ? it.ciudadLibre.trim() : '',
        p_notas: it.notas.trim(),
        p_duracion_minutos: esCaptacion ? null : it.duracion ? Number(it.duracion) : null,
        p_cobertura_id: esCaptacion ? it.coberturaId || null : null,
        p_cliente_nombre: esCaptacion ? it.propietarioNombre.trim() : TIPOS_CON_CONTACTO.includes(it.tipo) ? it.contactoNombre.trim() : '',
        p_cliente_email: !esCaptacion && TIPOS_CON_CONTACTO.includes(it.tipo) ? it.contactoEmail.trim() : '',
        p_cliente_telefono: esCaptacion ? it.propietarioTelefono.trim() : TIPOS_CON_CONTACTO.includes(it.tipo) ? it.contactoTelefono.trim() : '',
        p_tipo_inmueble_captacion: esCaptacion ? it.tipoInmuebleCaptacion || null : null,
        p_valor_estimado_captacion: esCaptacion && it.valorEstimado ? Number(it.valorEstimado) : null,
        p_mandato_exclusivo: esCaptacion ? it.mandatoExclusivo : null,
        p_origen_captacion: esCaptacion ? it.origenCaptacion || null : null,
        p_forzar: !esCaptacion && it.cruceOk === claveActual,
        p_modalidad: it.virtual ? 'virtual' : 'presencial',
        p_enlace_virtual: it.virtual ? (it.enlace || '').trim() : '',
      });
      boton.disabled = false;
      if (error) {
        state.errorInterna = error.message.includes('ya no está disponible') || error.message.includes('ya tiene una cita') || error.message.includes('anticipación') || error.message.includes('almuerzo') ? 'Ese horario ya no está disponible; vuelve a buscar horarios.' : mensajeAmigable(error, 'No se pudo guardar la actividad. Intenta de nuevo.');
        if (esCaptacion) {
          it.slotsCaptacion = [];
          it.slotSeleccionado = null;
        }
        render();
        return;
      }
      state.fecha = it.fecha;
      let textoToast = esCaptacion ? 'Listo, la captación quedó guardada en la agenda.' : `Listo, quedó guardada: ${TIPOS_CITA[it.tipo] || 'actividad'} · ${dateLabel(it.fecha)} · ${horaFmt(it.hora)}.`;
      if (it.virtual && !(it.enlace || '').trim() && citaNuevaId) {
        const r = await crearEnlaceReunion(citaNuevaId);
        textoToast += r.ok ? ' Enlace de la reunión creado.' : ` Pero no se pudo crear el enlace de la reunión (${r.error}). Pégalo a mano o reintenta.`;
      }
      // Inspección sobre un inmueble: al programarla se avisa al arrendatario con su código del asesor (si no tiene correo, la cita ya muestra el botón para avisar a mano).
      if (it.tipo === 'inspeccion' && it.inmuebleId && citaNuevaId) {
        try {
          const { data: av } = await supabase.functions.invoke('avisar-inspeccion', { body: { cita_id: citaNuevaId } });
          textoToast += av?.enviado ? ' Se avisó al arrendatario.' : ` ${av?.motivo || 'No se pudo avisar al arrendatario.'}`;
        } catch { textoToast += ' No se pudo avisar al arrendatario; usa el botón de la cita.'; }
      }
      it.virtual = false;
      it.enlace = '';
      it.cruceOk = '';
      toast(textoToast);
      setView('agenda');
      return;
    }
    if (e.target.id === 'v-alertas-form') {
      e.preventDefault();
      const arriendoInput = e.target.querySelector('#v-alerta-arriendo');
      const ventaInput = e.target.querySelector('#v-alerta-venta');
      const diasArriendo = Number(arriendoInput.value);
      const diasVenta = Number(ventaInput.value);
      if (!Number.isInteger(diasArriendo) || diasArriendo < 1 || !Number.isInteger(diasVenta) || diasVenta < 1) {
        state.informesErrorAlertas = 'Escribe números enteros mayores a 0 en ambos campos.';
        renderInformes();
        return;
      }
      state.informesGuardandoAlertas = true;
      state.informesErrorAlertas = '';
      renderInformes();
      const { error } = await supabase
        .from('agenda_configuracion')
        .update({ dias_alerta_sin_citas_arriendo: diasArriendo, dias_alerta_sin_citas_venta: diasVenta })
        .eq('empresa_id', contexto.empresaId);
      state.informesGuardandoAlertas = false;
      if (error) {
        state.informesErrorAlertas = mensajeAmigable(error, 'No se pudo guardar la configuración de alertas.');
        renderInformes();
        return;
      }
      invalidarDominioPublico();
      state.informesEditandoAlertas = false;
      toast('Umbrales de alerta actualizados.');
      renderInformes();
      return;
    }
    if (e.target.id === 'v-nodisponible-form') {
      e.preventDefault();
      const inmuebleId = e.target.dataset.inmueble;
      const motivo = e.target.querySelector('[name=motivo]').value;
      const detalle = e.target.querySelector('[name=detalle]').value.trim();
      state.noDisponibleEnviando = true;
      state.errorNoDisponible = '';
      renderInmuebles();
      const { data, error } = await supabase.functions.invoke('marcar-inmueble-no-disponible', {
        body: { inmueble_id: inmuebleId, motivo, detalle },
      });
      state.noDisponibleEnviando = false;
      if (error) {
        state.errorNoDisponible = 'No se pudo marcar el inmueble. Intenta de nuevo.' + (error.message ? ' (' + error.message + ')' : '');
        renderInmuebles();
        return;
      }
      if (!data || data.ok !== true) {
        state.errorNoDisponible = (data && data.error) || 'No se pudo marcar el inmueble.';
        renderInmuebles();
        return;
      }
      state.noDisponibleId = null;
      [inmueblesCache, todosInmueblesCache].forEach((cache) => {
        const fila = cache?.find((i) => i.id === inmuebleId);
        if (fila) {
          fila.disponible = false;
          fila.no_disponible_manual = true;
        }
      });
      if (inmueblesCache) inmueblesCache = inmueblesCache.filter((i) => i.id !== inmuebleId);
      const n = data.citas_canceladas || 0;
      toast(
        n > 0
          ? `Inmueble marcado como no disponible. Se cancelaron ${n} cita${n === 1 ? '' : 's'} y se avisó a ${n === 1 ? 'ese cliente' : 'esos clientes'} por correo.`
          : 'Inmueble marcado como no disponible.',
      );
      renderInmuebles();
      return;
    }
    if (e.target.id === 'v-restriccion-form') {
      e.preventDefault();
      const inmuebleId = e.target.dataset.inmueble;
      const dias = Array.from(e.target.querySelectorAll('input[name=dia]:checked')).map((c) => Number(c.value));
      const horaDesde = e.target.querySelector('[name=hora_desde]').value || null;
      const horaHasta = e.target.querySelector('[name=hora_hasta]').value || null;
      const duracionRaw = e.target.querySelector('[name=duracion_minutos]').value;
      const duracionMinutos = duracionRaw ? Number(duracionRaw) : null;
      const citasDesde = e.target.querySelector('[name=citas_desde]').value || null;
      if (horaDesde && horaHasta && horaDesde >= horaHasta) {
        state.errorRestriccion = 'La hora "desde" debe ser anterior a la hora "hasta".';
        renderInmuebles();
        return;
      }
      if (duracionMinutos !== null && (!Number.isFinite(duracionMinutos) || duracionMinutos <= 0)) {
        state.errorRestriccion = 'La duración debe ser mayor a cero minutos.';
        renderInmuebles();
        return;
      }
      const boton = e.target.querySelector('button[type=submit]');
      boton.disabled = true;
      const { error } = await supabase.rpc('agenda_actualizar_restriccion_inmueble', {
        p_inmueble_id: inmuebleId,
        p_dias_permitidos: dias.length ? dias : null,
        p_hora_desde: horaDesde,
        p_hora_hasta: horaHasta,
        p_duracion_minutos: duracionMinutos,
        p_citas_desde: citasDesde,
      });
      // La casilla solo existe en inmuebles rentando; si no está en el formulario no se toca la marca.
      const casillaAviso = e.target.querySelector('[name=sin_aviso]');
      const sinAviso = casillaAviso ? casillaAviso.checked : null;
      const { error: errorAviso } = !error && sinAviso !== null
        ? await supabase.rpc('agenda_inmueble_aviso_arrendatario', { p_inmueble_id: inmuebleId, p_sin_aviso: sinAviso })
        : { error: null };
      boton.disabled = false;
      if (error || errorAviso) {
        state.errorRestriccion = 'No se pudo guardar: ' + (error || errorAviso).message;
        renderInmuebles();
        return;
      }
      [inmueblesCache, todosInmueblesCache].forEach((cache) => {
        const fila = cache?.find((i) => i.id === inmuebleId);
        if (fila) {
          if (sinAviso !== null) fila.sin_aviso_arrendatario = sinAviso;
          fila.dias_visita_permitidos = dias.length ? dias : null;
          fila.hora_visita_desde = horaDesde;
          fila.hora_visita_hasta = horaHasta;
          fila.duracion_visita_minutos = duracionMinutos;
          fila.citas_desde = citasDesde;
        }
      });
      state.restriccionId = null;
      state.errorRestriccion = '';
      toast('Restricción de horario guardada.');
      renderInmuebles();
      return;
    }
    if (e.target.id !== 'v-reserva-form') return;
    e.preventDefault();
    const err = rootEl.querySelector('#v-reserva-error');
    const nombre = state.cliente.trim();
    if (nombre.length < 2) {
      err.textContent = 'Escribe un nombre de al menos dos caracteres.';
      return;
    }
    if (!state.correo.trim() || !/\S+@\S+\.\S+/.test(state.correo.trim())) {
      err.textContent = 'Escribe un correo electrónico válido. Allí le llegará al cliente la confirmación de la visita.';
      return;
    }
    if (state.slot === null || !state.slots[state.slot]) {
      err.textContent = 'Selecciona un horario.';
      return;
    }
    const elegido = state.slots[state.slot];
    const boton = e.target.querySelector('button[type=submit]');
    boton.disabled = true;
    err.textContent = '';
    const { data, error } = await supabase.rpc('agenda_crear_cita', {
      p_empresa_id: contexto.empresaId,
      p_inmueble_id: state.inmueble,
      p_asesor_id: elegido.asesor_id,
      p_fecha: state.fechaVisita,
      p_hora_inicio: elegido.hora_inicio,
      p_cliente_nombre: nombre,
      p_cliente_telefono: state.telefono.trim(),
      p_cliente_email: state.correo.trim(),
    });
    boton.disabled = false;
    if (error) {
      err.textContent = error.message.includes('ya no está disponible') ? 'Ese horario ya no está disponible: alguien lo tomó primero. Elige otro.' : mensajeAmigable(error, 'No se pudo crear la cita. Intenta de nuevo o elige otro horario.');
      if (error.message.includes('ya no está disponible')) {
        await cargarSlots();
        render();
      }
      return;
    }
    // Se dispara sin esperar la respuesta: si el correo falla no debe bloquear
    // la confirmación visual de la cita; el intento (o la falla) queda
    // registrado en agenda_correos_log para revisión en el panel de administración.
    supabase.functions.invoke('enviar-correo-cita', { body: { cita_id: data } }).catch(() => {});
    supabase.functions.invoke('enviar-correo-propietario', { body: { cita_id: data } }).catch(() => {});
    const todos = await cargarInmuebles();
    const inm = todos.find((i) => i.id === state.inmueble);
    state.ultimaCitaCreada = {
      id: data,
      direccion: inm ? inm.direccion : '',
      fecha: state.fechaVisita,
      hora_inicio: elegido.hora_inicio,
      hora_fin: elegido.hora_fin,
      cliente_nombre: nombre,
      asesor_nombre: elegido.asesor_nombre,
    };
    setView('exito');
  });
}
