// Solo metadatos técnicos. No se copian mensajes, formularios, cabeceras ni URLs con credenciales.
let cliente = null;
const recientes = new Map(), pendientes = [];
const fetchOriginal = globalThis.fetch?.bind(globalThis);
export function contextoPublico(pathname = '') {
  const visita = pathname.match(/^\/(visita|arrendatario)\/([0-9a-f-]{36})(?:\/|$)/i);
  if (visita) return {modulo:visita[1],token:visita[2]};
  const inmueble = pathname.match(/^\/inmuebles\/(\d+)\/?$/);
  if (inmueble) return {modulo:'reserva',inmueble:Number(inmueble[1])};
  return {modulo:pathname==='/soporte'?'soporte':'agenda'};
}
export function operacionDeUrl(valor) {
  try {
    const u=new URL(valor,'https://local.invalid');
    const m=u.pathname.match(/^\/(?:rest\/v1\/rpc|functions\/v1)\/([a-z0-9_-]+)$/);
    if(m && m[1]!=='registrar-fallo') return m[1];
  } catch { /* no enviar la URL */ }
  return null;
}
function enviar(evento) {
  if (!cliente) return;
  try { Promise.resolve(cliente.functions.invoke('registrar-fallo',{body:evento})).catch(()=>{}); } catch { /* Evitar un fallo recursivo. */ }
}
export function reportarFalloCliente(codigo,operacion='',httpStatus=null) {
  if(typeof window==='undefined') return;
  const contexto=contextoPublico(window.location.pathname);
  if(contexto.inmueble) contexto.host=window.location.hostname;
  const evento={...contexto,codigo,operacion,http_status:httpStatus};
  const firma=JSON.stringify([contexto.modulo,codigo,operacion,httpStatus]);
  if(Date.now()-(recientes.get(firma)||0)<60_000) return;
  recientes.set(firma,Date.now());
  if(recientes.size>100) recientes.delete(recientes.keys().next().value);
  if(window.navigator.onLine===false) { if(pendientes.length<10) pendientes.push(evento);return; }
  enviar(evento);
}
export async function fetchVigilado(input,init) {
  const operacion=operacionDeUrl(typeof input==='string'?input:input?.url);
  try {
    let r;
    try {
      r = await fetchOriginal(input,init);
    } catch (error) {
      // Repetir una sola vez únicamente consultas sin efectos.
      const consulta = ['agenda_sugerir_horarios','agenda_sugerir_horarios_portal','vista-previa-correos'].includes(operacion);
      if (!consulta || error?.name !== 'TypeError' || globalThis.window?.navigator?.onLine === false ||
          init?.signal?.aborted || typeof input !== 'string' || (init?.body && typeof init.body !== 'string')) throw error;
      await new Promise(resolve => setTimeout(resolve, 350));
      if (init?.signal?.aborted) throw new DOMException('Cancelada','AbortError');
      r = await fetchOriginal(input,init);
    }
    // Los rechazos del portal se registran en el servidor con su contexto de empresa y prueba.
    if(operacion && operacion!=='portal-visita' && (r.status>=500||r.status===429)) reportarFalloCliente('HTTP_ERROR',operacion,r.status);
    return r;
  } catch(e) {
    if(operacion) {
      const causa = e?.name==='AbortError' ? 'cancelada' : e?.name==='TimeoutError' ? 'tiempo' :
        globalThis.window?.navigator?.onLine===false ? 'sin_red' : 'sin_respuesta';
      reportarFalloCliente('RED_NO_DISPONIBLE',operacion.slice(0,60)+'-'+causa);
    }
    throw e;
  }
}
// Solo categorías permitidas. Nunca se copian mensajes, rutas, argumentos ni la pila.
export function diagnosticoPantalla(error, linea) {
  const vista = globalThis.document?.querySelector('.v-nav [aria-current="page"]')?.dataset.view;
  const pantalla = /^(agenda|asambleas|auditoria|bitacora|casos|disponibilidad|estudios|informes|leads|pendientes|properties|propietarios|salud|soporte|team|whatsapp)$/.test(vista) ? vista : 'pantalla';
  const tipo = ['TypeError','ReferenceError','SyntaxError','RangeError','AbortError','NetworkError'].includes(error?.name)
    ? error.name.toLowerCase() : 'error';
  const posicion = typeof error?.stack === 'string' && error.stack.split('\n').slice(1)
    .find(f => f.includes(window.location.origin + '/assets/'))?.match(/:(\d{1,7}):(\d{1,8})\)?$/);
  const lugar = posicion ? '-l'+posicion[1]+'-c'+posicion[2] : Number.isSafeInteger(linea) && linea>0 ? '-l'+linea : '';
  return pantalla + '-' + tipo + lugar;
}

export function iniciarRegistroFallos(supabase) {
  cliente=supabase;
  if(!cliente||typeof window==='undefined') return;
  window.addEventListener('error',e=>{
    if(e.filename && !e.filename.startsWith(window.location.origin)) return;
    reportarFalloCliente('JS_ERROR', e.error?.name || e.lineno ? diagnosticoPantalla(e.error,e.lineno) : '');
  });
  window.addEventListener('unhandledrejection',e=>reportarFalloCliente('JS_PROMESA_RECHAZADA',diagnosticoPantalla(e.reason)));
  window.addEventListener('online',()=>pendientes.splice(0).forEach(enviar));
}
