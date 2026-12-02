// Simulador de las páginas /visita/ y /arrendatario/ para la vista previa de correos.
// Los enlaces demo-cliente y demo-arrendatario abren la página REAL con una cita ficticia que vive solo en esta pestaña (sessionStorage):
// los botones funcionan igual que los de verdad (confirmar, cambiar la hora, proponer otra, cancelar, reactivar) pero no tocan la base de datos
// ni envían correos. Así se puede probar el recorrido completo sin depender de una cita real que ya pasó o se canceló.
const CLAVE = 'simulacion-visita-v1:';
const HORA_FIN = (h) => `${String(Number(h.slice(0, 2)) + 1).padStart(2, '0')}:${h.slice(3, 5)}`;

export const esDemo = (token) => /^demo(-|$)/.test(String(token || ''));

function hoyBogota() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const g = (t) => p.find((x) => x.type === t).value;
  return { fecha: `${g('year')}-${g('month')}-${g('day')}`, hora: `${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}` };
}
function sumarDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d + n));
  return f.toISOString().slice(0, 10);
}
const diaSemana = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)).getUTCDay(); }; // 0 = domingo

function inicial(token) {
  const hoy = hoyBogota();
  let fecha = sumarDias(hoy.fecha, 3);
  while (diaSemana(fecha) === 0 || diaSemana(fecha) === 6) fecha = sumarDias(fecha, 1);
  return {
    rol: token.includes('arrendatario') ? 'arrendatario' : 'cliente',
    cita: { fecha, hora_inicio: '15:00', hora_fin: '16:00', estado: 'confirmada', vigente: true, cliente_confirmado_en: null, confirmado_en: null },
    propuesta: null,
  };
}

function leer(token) {
  try { const s = sessionStorage.getItem(CLAVE + token); if (s) return JSON.parse(s); } catch { /* sin almacenamiento: queda en memoria */ }
  return memoria[token] || (memoria[token] = inicial(token));
}
const memoria = {};
function guardar(token, estado) {
  memoria[token] = estado;
  try { sessionStorage.setItem(CLAVE + token, JSON.stringify(estado)); } catch { /* ignorar */ }
}
export function reiniciarDemo(token) {
  delete memoria[token];
  try { sessionStorage.removeItem(CLAVE + token); } catch { /* ignorar */ }
}

function horasDelDia(fecha, citaActual) {
  const hoy = hoyBogota();
  if (fecha < hoy.fecha || fecha > sumarDias(hoy.fecha, 60)) return [];
  if (diaSemana(fecha) === 0 || diaSemana(fecha) === 6) return [];
  const horas = [];
  for (let h = 8; h <= 17; h++) {
    const ini = `${String(h).padStart(2, '0')}:00`;
    if (ini === '12:00') continue; // almuerzo
    if (fecha === hoy.fecha && ini <= hoy.hora) continue;
    if (fecha === citaActual.fecha && ini === citaActual.hora_inicio) continue;
    horas.push({ hora_inicio: ini, hora_fin: HORA_FIN(ini) });
  }
  return horas;
}

function vigente(c) { return c.estado !== 'cancelada'; }

export function llamarDemo(token, accion, extra = {}) {
  const e = leer(token);
  const hoy = hoyBogota();
  const falla = (m) => { throw new Error(m); };
  switch (accion) {
    case 'obtener': {
      const arr = e.rol === 'arrendatario';
      return {
        ok: true, rol: e.rol, rentando: arr, tipo: 'apartamento', hoy: hoy.fecha,
        reubicacion: false, reubicacion_vence: null, reubicacion_motivo: null,
        inmueble_token: undefined,
        cita: { ...e.cita, vigente: vigente(e.cita) },
        inmueble: {
          numero: '1234', direccion: 'Calle 12 # 5-30', zona: 'Centro, Chía',
          ...(arr ? { dias_permitidos: [1, 2, 3, 4, 5], desde: '08:00', hasta: '18:00', por_dia: null } : {}),
        },
        asesor: { nombre: 'Andrés Gómez', celular: '3001112233' },
        propuesta: e.propuesta,
      };
    }
    case 'primera_fecha': {
      for (let d = 0; d <= 30; d++) { const f = sumarDias(hoy.fecha, d); if (horasDelDia(f, e.cita).length) return { ok: true, fecha: f }; }
      return { ok: true, fecha: null };
    }
    case 'horarios': return { ok: true, horas: horasDelDia(String(extra.fecha || ''), e.cita) };
    case 'reagendar': {
      if (e.rol !== 'cliente') falla('Esta acción no está disponible desde este enlace.');
      if (!vigente(e.cita)) falla('Esta visita ya no se puede cambiar (ya pasó o fue cancelada).');
      if (!horasDelDia(extra.fecha, e.cita).some((h) => h.hora_inicio === String(extra.hora).slice(0, 5))) falla('Ese horario ya no está disponible. Elige otro.');
      e.cita = { ...e.cita, fecha: extra.fecha, hora_inicio: String(extra.hora).slice(0, 5), hora_fin: HORA_FIN(String(extra.hora)), cliente_confirmado_en: null };
      guardar(token, e);
      return { ok: true, cita: { ...e.cita, vigente: true } };
    }
    case 'proponer': {
      if (!vigente(e.cita)) falla('Esta visita ya no se puede cambiar (ya pasó o fue cancelada).');
      if (!horasDelDia(extra.fecha, e.cita).some((h) => h.hora_inicio === String(extra.hora).slice(0, 5))) falla('Ese horario ya no está disponible. Elige otro.');
      e.propuesta = { id: 'demo', propuesta_por_mi: true, fecha: extra.fecha, hora_inicio: String(extra.hora).slice(0, 5), hora_fin: HORA_FIN(String(extra.hora)), vence_horas: 48 };
      guardar(token, e);
      return { ok: true };
    }
    case 'responder': {
      if (extra.aceptar && e.propuesta) e.cita = { ...e.cita, fecha: e.propuesta.fecha, hora_inicio: e.propuesta.hora_inicio, hora_fin: e.propuesta.hora_fin, cliente_confirmado_en: null, confirmado_en: null };
      e.propuesta = null;
      guardar(token, e);
      return { ok: true };
    }
    case 'motivo': return { ok: true };
    case 'cancelar': {
      if (!vigente(e.cita)) falla('Esta visita ya no se puede cancelar (ya pasó o ya estaba cancelada).');
      e.cita = { ...e.cita, estado: 'cancelada', vigente: false };
      e.propuesta = null;
      guardar(token, e);
      return { ok: true, cita: { ...e.cita } };
    }
    case 'reactivar': {
      if (extra.fecha && extra.hora) {
        if (!horasDelDia(extra.fecha, e.cita).some((h) => h.hora_inicio === String(extra.hora).slice(0, 5))) {
          return { ok: true, reactivada: false, opciones: opcionesDemo(e.cita) };
        }
        e.cita = { ...e.cita, fecha: extra.fecha, hora_inicio: String(extra.hora).slice(0, 5), hora_fin: HORA_FIN(String(extra.hora)), estado: 'confirmada', vigente: true };
        guardar(token, e);
        return { ok: true, reactivada: true, cita: { ...e.cita } };
      }
      return { ok: true, reactivada: false, opciones: opcionesDemo(e.cita) };
    }
    default: return { ok: true };
  }
}

function opcionesDemo(cita) {
  const hoy = hoyBogota();
  const ops = [];
  for (let d = 0; d <= 10 && ops.length < 12; d++) {
    const f = sumarDias(hoy.fecha, d);
    for (const h of horasDelDia(f, cita)) { ops.push({ fecha: f, ...h }); if (ops.length >= 12) break; }
  }
  return ops;
}

export function confirmarDemo(token) {
  const e = leer(token);
  if (!vigente(e.cita)) return { error: 'Esta visita ya no se puede confirmar (ya pasó o fue cancelada).' };
  const ya = e.rol === 'cliente' ? e.cita.cliente_confirmado_en : e.cita.confirmado_en;
  const ahora = new Date().toISOString();
  if (e.rol === 'cliente') e.cita.cliente_confirmado_en = ya || ahora; else e.cita.confirmado_en = ya || ahora;
  guardar(token, e);
  return { confirmado_en: ya || ahora, resultado: ya ? 'ya_confirmada' : 'confirmada' };
}

// Franja superior que avisa que es una simulación y deja reiniciarla o simular lo que haría la otra persona.
export function montarBannerDemo(token, alCambiar) {
  let b = document.getElementById('sim-banner');
  if (!b) {
    b = document.createElement('div');
    b.id = 'sim-banner';
    b.setAttribute('role', 'status');
    b.style.cssText = 'position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;justify-content:center;padding:8px 14px;background:#fef3c7;color:#7c4a03;border-bottom:1px solid #f2c46a;font:600 13px/1.35 system-ui,sans-serif;text-align:center';
    document.body.prepend(b);
  }
  const e = leer(token);
  const hayPropuesta = !!e.propuesta;
  b.innerHTML = `<span>SIMULACIÓN · Es una cita de ejemplo: nada se guarda ni se envía.</span>
    ${hayPropuesta ? '<button type="button" data-sim="aceptar" style="min-height:32px;padding:4px 12px;border-radius:8px;border:1px solid #7c4a03;background:#fff;color:#7c4a03;font-weight:600;cursor:pointer">Simular que la otra persona acepta</button>' : ''}
    <button type="button" data-sim="reiniciar" style="min-height:32px;padding:4px 12px;border-radius:8px;border:1px solid #7c4a03;background:#fff;color:#7c4a03;font-weight:600;cursor:pointer">Reiniciar simulación</button>`;
  b.querySelector('[data-sim=reiniciar]').onclick = () => { reiniciarDemo(token); alCambiar(); };
  const a = b.querySelector('[data-sim=aceptar]');
  if (a) a.onclick = () => { llamarDemo(token, 'responder', { aceptar: true }); alCambiar(); };
}
