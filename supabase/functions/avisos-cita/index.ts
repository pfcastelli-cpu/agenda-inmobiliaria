// Edge Function: avisos-cita (verify_jwt = false; credencial: x-cron-secreto). La llama pg_cron cada 2 min (SQL 155).
// 1) Correo al asesor por cita nueva, cambio, cancelación o reasignación (cola agenda_correos_asesor_cola).
// 2) Recordatorio al asesor 1 h antes y resumen de la agenda de mañana al final del día.
// 3) Recordatorio a cliente y arrendatario 2 h y 1 h antes, y el día anterior si ya habían confirmado.
// Respeta correo_modo_pruebas (lo resuelve enviarCorreoEmpresa). Las citas de prueba nunca salen a correos reales.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enviarCorreoEmpresa, esc } from '../_shared/correo-empresa.ts';
import { formatearFecha, formatearHora, horaDeResumen, reloj, TITULOS, tocaAsesor, ventanaVisitante } from '../_shared/avisos-cita-logica.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } });
const SECRETO = Deno.env.get('CRON_ENCUESTAS_SECRETO') || '';
const SITIO = 'https://citas.patrimonios.co';
const MAXIMO = 40; // correos por corrida, para no pasar la cuota del SMTP

const correosDe = (v: unknown) => String(v || '').split(/[;,\s]+/).filter((c) => /^[^@<>]+@[^@<>]+\.[^@<>]+$/.test(c));
const p = (t: string) => `<p style="margin:0 0 10px">${t}</p>`;

// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;

Deno.serve(async (req) => {
  const dado = req.headers.get('x-cron-secreto') || '';
  if (req.method !== 'POST' || !SECRETO || dado !== SECRETO) return new Response(null, { status: 401 });

  const ahora = Date.now();
  const r = reloj(ahora);
  let enviados = 0;

  const { data: configs } = await db.from('agenda_configuracion').select('empresa_id, correo_modo_pruebas');
  const pruebas = new Map((configs || []).map((c: Fila) => [c.empresa_id, c.correo_modo_pruebas !== false]));
  const permitida = (c: Fila) => pruebas.get(c.empresa_id) === true || c.es_prueba === false;

  const inmuebles = new Map<string, Fila | null>();
  async function inmuebleDe(id: string | null) {
    if (!id) return null;
    if (!inmuebles.has(id)) {
      const { data } = await db.from('agenda_inmuebles')
        .select('numero_inmueble, direccion, ciudad, estado_crm, sin_aviso_arrendatario').eq('id', id).maybeSingle();
      inmuebles.set(id, data);
    }
    return inmuebles.get(id) || null;
  }
  const lugar = (c: Fila, i: Fila | null) => i ? `Inmueble ${i.numero_inmueble} · ${[i.direccion, i.ciudad].filter(Boolean).join(', ')}` : (c.direccion_libre || c.titulo || 'Cita');
  const detalleAsesor = (c: Fila, i: Fila | null) =>
    p(`<b>${esc(formatearFecha(c.fecha))}, ${esc(formatearHora(c.hora_inicio))}</b><br>${esc(lugar(c, i))}`) +
    (c.cliente_nombre ? p(`Cliente: ${esc(c.cliente_nombre)}${c.cliente_telefono ? ' · ' + esc(c.cliente_telefono) : ''}`) : '');

  // Aparta la clave antes de enviar; si el envío falla se libera para reintentar.
  async function unaVez(clave: string, enviar: () => Promise<boolean>) {
    if (enviados >= MAXIMO) return;
    const { error } = await db.from('agenda_avisos_cita_enviados').insert({ clave });
    if (error) return;
    if (await enviar()) enviados++;
    else await db.from('agenda_avisos_cita_enviados').delete().eq('clave', clave);
  }

  // 1) Cola de novedades para el asesor.
  const { data: cola } = await db.from('agenda_correos_asesor_cola').select('*').eq('estado', 'pendiente').order('creado_en').limit(20);
  for (const a of cola || []) {
    const { data: tomada } = await db.from('agenda_correos_asesor_cola').update({ estado: 'procesando' }).eq('id', a.id).eq('estado', 'pendiente').select('id');
    if (!tomada?.length) continue;
    const { data: c } = await db.from('agenda_citas').select('*').eq('id', a.cita_id).maybeSingle();
    const { data: asesor } = await db.from('agenda_asesores').select('nombre, correo').eq('id', a.asesor_id).maybeSingle();
    let estado = 'omitido';
    const vigente = ahora - Date.parse(a.creado_en) < 12 * 3600_000;
    if (c && asesor && vigente && permitida(c) && correosDe(asesor.correo).length) {
      const i = await inmuebleDe(c.inmueble_id);
      const antes = a.tipo === 'cambio' && a.anterior ? p(`Antes: ${esc(formatearFecha(a.anterior.slice(0, 10)))}, ${esc(formatearHora(a.anterior.slice(11, 16)))}`) : '';
      const res = await enviarCorreoEmpresa(db, a.empresa_id, {
        destinos: correosDe(asesor.correo).slice(0, 1),
        asunto: `${TITULOS[a.tipo]} · ${formatearFecha(a.fecha)} ${formatearHora(a.hora)}`,
        titulo: TITULOS[a.tipo],
        tema: 'visita',
        cuerpo: p(`Hola ${esc(asesor.nombre)},`) + detalleAsesor({ ...c, fecha: a.fecha, hora_inicio: a.hora }, i) + antes,
        boton: { texto: 'Abrir mi agenda', url: SITIO },
      });
      estado = res.enviado ? 'enviado' : 'fallido';
      if (res.enviado) enviados++;
    }
    await db.from('agenda_correos_asesor_cola').update({ estado }).eq('id', a.id);
  }

  // 2) y 3) Citas confirmadas de hoy y mañana.
  const { data: citas } = await db.from('agenda_citas').select('*')
    .eq('estado', 'confirmada').gte('fecha', r.fecha).lte('fecha', r.manana)
    .is('reubicacion_pendiente_desde', null).order('fecha').order('hora_inicio');
  const vivas = (citas || []).filter(permitida);
  const { data: asesores } = await db.from('agenda_asesores').select('id, nombre, correo, celular').eq('activo', true);
  const asesorDe = new Map((asesores || []).map((a: Fila) => [a.id, a]));

  for (const c of vivas) {
    const base = `${c.id}:${c.fecha}:${c.hora_inicio}`;
    const asesor = asesorDe.get(c.asesor_id);

    if (asesor && correosDe(asesor.correo).length && tocaAsesor(c.fecha, c.hora_inicio, ahora)) {
      const i = await inmuebleDe(c.inmueble_id);
      await unaVez(`${base}:asesor:1h`, async () => (await enviarCorreoEmpresa(db, c.empresa_id, {
        destinos: correosDe(asesor.correo).slice(0, 1),
        asunto: `Tienes una cita a las ${formatearHora(c.hora_inicio)}`,
        titulo: 'Tu próxima cita',
        tema: 'visita',
        cuerpo: p(`Hola ${esc(asesor.nombre)},`) + detalleAsesor(c, i),
        boton: { texto: 'Abrir mi agenda', url: SITIO },
      })).enviado);
    }

    // Recién creada: ya le llegó la confirmación, no se le recuerda de inmediato.
    if (ahora - Date.parse(c.creado_en) < 20 * 60_000) continue;
    if (c.tipo_cita !== 'visita_cliente' && c.tipo_cita !== 'captacion') continue;
    const i = await inmuebleDe(c.inmueble_id);
    const cuando = `<b>${esc(formatearFecha(c.fecha))} a las ${esc(formatearHora(c.hora_inicio))}</b>`;

    const vc = ventanaVisitante({ fecha: c.fecha, hora_inicio: c.hora_inicio, confirmado: !!c.cliente_confirmado_en }, ahora);
    if (vc && correosDe(c.cliente_email).length) {
      await unaVez(`${base}:cliente:${vc}`, async () => (await enviarCorreoEmpresa(db, c.empresa_id, {
        destinos: correosDe(c.cliente_email).slice(0, 1),
        asunto: `Recordatorio de tu cita · ${formatearHora(c.hora_inicio)}`,
        titulo: 'Recordatorio de tu cita',
        tema: 'visita',
        tipoLog: 'cliente',
        cuerpo: p(`Le recordamos su cita del ${cuando}${i ? ` en ${esc([i.direccion, i.ciudad].filter(Boolean).join(', '))}` : ''}.`) +
          (asesor ? p(`Su asesor es ${esc(asesor.nombre)}${asesor.celular ? ' · ' + esc(asesor.celular) : ''}.`) : ''),
        boton: c.token_cliente && c.tipo_cita === 'visita_cliente' ? { texto: 'Ver, cambiar o cancelar', url: `${SITIO}/visita/${c.token_cliente}` } : undefined,
      })).enviado);
    }

    const rentando = c.tipo_cita === 'visita_cliente' && i && String(i.estado_crm || '').trim().toLowerCase() === 'rentando' && i.sin_aviso_arrendatario !== true;
    const va = rentando ? ventanaVisitante({ fecha: c.fecha, hora_inicio: c.hora_inicio, confirmado: !!c.arrendatario_confirmado_en }, ahora) : null;
    if (va) {
      const { data: arr } = await db.from('agenda_arrendatarios').select('email').eq('empresa_id', c.empresa_id).eq('numero_inmueble', i.numero_inmueble);
      const destinos = [...new Set((arr || []).flatMap((x: Fila) => correosDe(x.email)))];
      if (destinos.length) {
        await unaVez(`${base}:arrendatario:${va}`, async () => (await enviarCorreoEmpresa(db, c.empresa_id, {
          destinos,
          asunto: `Recordatorio de visita · Inmueble ${i.numero_inmueble}`,
          titulo: 'Recordatorio de visita',
          tema: 'visita',
          tipoLog: 'arrendatario',
          cuerpo: p(`Le recordamos la visita a su inmueble el ${cuando}.`),
          boton: c.token_arrendatario ? { texto: 'Ver la visita', url: `${SITIO}/arrendatario/${c.token_arrendatario}` } : undefined,
        })).enviado);
      }
    }
  }

  // Resumen de mañana para cada asesor con citas.
  if (horaDeResumen(ahora)) {
    for (const asesor of asesores || []) {
      const suyas = vivas.filter((c: Fila) => c.asesor_id === asesor.id && c.fecha === r.manana);
      if (!suyas.length || !correosDe(asesor.correo).length) continue;
      const filas: string[] = [];
      for (const c of suyas) filas.push(`<li style="margin:0 0 8px"><b>${esc(formatearHora(c.hora_inicio))}</b> · ${esc(lugar(c, await inmuebleDe(c.inmueble_id)))}${c.cliente_nombre ? ' · ' + esc(c.cliente_nombre) : ''}</li>`);
      await unaVez(`resumen:${asesor.id}:${r.manana}`, async () => (await enviarCorreoEmpresa(db, suyas[0].empresa_id, {
        destinos: correosDe(asesor.correo).slice(0, 1),
        asunto: `Tu agenda de mañana · ${formatearFecha(r.manana)}`,
        titulo: 'Tu agenda de mañana',
        tema: 'visita',
        cuerpo: p(`Hola ${esc(asesor.nombre)}, esto es lo que tienes para el ${esc(formatearFecha(r.manana))}:`) + `<ul style="padding-left:20px">${filas.join('')}</ul>`,
        boton: { texto: 'Abrir mi agenda', url: SITIO },
      })).enviado);
    }
  }

  return new Response(JSON.stringify({ ok: true, enviados }), { headers: { 'Content-Type': 'application/json' } });
});
