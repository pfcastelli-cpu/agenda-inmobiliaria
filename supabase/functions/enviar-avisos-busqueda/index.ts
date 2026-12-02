// Edge Function: enviar-avisos-busqueda   (PÚBLICA, --no-verify-jwt; la credencial es el encabezado x-cron-secreto)
// La llama la tarea programada de sql/135. Envía a quien dejó su búsqueda y autorizó (sql/134) los inmuebles que
// coinciden y que aún no se le han mandado. Como máximo un correo al día por persona. Respeta correo_modo_pruebas.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo } from '../_shared/marca-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';
import { correoNuevos } from '../_shared/lead-opciones-correo.ts';
import { paraEnviar, resumenBusqueda, tocaEnviar } from '../_shared/busqueda.ts';
import { registrarFallo } from '../_shared/fallos.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CRON_SECRETO = Deno.env.get('CRON_ENCUESTAS_SECRETO') || '';
const MAX_POR_CORRIDA = 25;
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  const dado = req.headers.get('x-cron-secreto') || '';
  if (!CRON_SECRETO || dado !== CRON_SECRETO) return json({ ok: false, error: 'No autorizado.' }, 401);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  const { data: avisos, error } = await admin.from('agenda_avisos_similares')
    .select('id, empresa_id, email, nombre, token, busqueda, frecuencia, aceptado_en, baja_en, ultimo_envio_en, enviados, enviados_prueba')
    .not('busqueda', 'is', null).is('baja_en', null).order('ultimo_envio_en', { ascending: true, nullsFirst: true }).limit(500);
  if (error) return json({ ok: false, error: 'No se pudieron leer las búsquedas.' }, 500);

  let enviados = 0, fallidos = 0;
  const porEmpresa = new Map<string, typeof avisos>();
  for (const a of (avisos || []).filter((x) => tocaEnviar(x))) porEmpresa.set(a.empresa_id, [...(porEmpresa.get(a.empresa_id) || []), a]);

  for (const [empresaId, lista] of porEmpresa) {
    if (enviados + fallidos >= MAX_POR_CORRIDA) break;
    try {
      const { data: inmuebles, error: eInm } = await admin.from('agenda_inmuebles')
        .select('numero_inmueble, ciudad, barrio, localidad, tipo_inmueble, tipo_oferta, habitaciones, banos, parqueaderos, valor_canon, valor_venta, disponible')
        .eq('empresa_id', empresaId).eq('disponible', true).limit(1000);
      if (eInm) throw eInm;
      const { data: config } = await admin.from('agenda_configuracion')
        .select('correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, plantilla_enlace_inmueble, consignar_url, empresa:agenda_empresas(slug)')
        .eq('empresa_id', empresaId).maybeSingle();
      const modoPruebas = config?.correo_modo_pruebas !== false;
      let transporte: ReturnType<typeof crearTransporte> | null = null;

      for (const a of lista!) {
        if (enviados + fallidos >= MAX_POR_CORRIDA) break;
        const vistos = [...(a.enviados || []), ...(modoPruebas ? a.enviados_prueba || [] : [])];
        const opciones = paraEnviar(a.busqueda, inmuebles || [], vistos).map((i) => ({ ...i, numero: i.numero_inmueble }));
        if (!opciones.length) continue;
        const destino = modoPruebas ? String(config?.correo_pruebas_destino || '').trim() : a.email;
        if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id || !destino) break;
        if (!transporte) {
          const { data: pw, error: ePw } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresaId });
          if (ePw || !pw) throw new Error('No se pudo leer la contraseña de correo.');
          transporte = crearTransporte({
            host: config.correo_smtp_host, port: config.correo_smtp_puerto || 587, secure: config.correo_smtp_seguridad === 'ssl',
            auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: pw as string },
          });
        }
        const { asunto, html } = correoNuevos({
          config, marca: marcaCorreo(config), nombre: a.nombre, opciones, tokenAviso: a.token, resumen: resumenBusqueda(a.busqueda),
          modoPruebas, destinatarioReal: modoPruebas ? a.email : undefined,
        });
        const numeros = opciones.map((o) => o.numero);
        const columna = modoPruebas ? 'enviados_prueba' : 'enviados';
        const antes = (modoPruebas ? a.enviados_prueba : a.enviados) || [];
        // Se reserva antes de mandar: dos corridas a la vez no producen dos correos.
        let reserva = admin.from('agenda_avisos_similares').update({ ultimo_envio_en: new Date().toISOString(), [columna]: [...antes, ...numeros] }).eq('id', a.id).is('baja_en', null);
        reserva = a.ultimo_envio_en ? reserva.eq('ultimo_envio_en', a.ultimo_envio_en) : reserva.is('ultimo_envio_en', null);
        const { data: reservado } = await reserva.select('id');
        if (!reservado?.length) continue;
        const registrar = (estado: 'enviado' | 'fallido', detalle: string | null) =>
          admin.from('agenda_correos_log').insert({ empresa_id: empresaId, cita_id: null, destinatario_tipo: 'cliente', destinatario_email: destino, asunto, estado, detalle_error: detalle, modo_pruebas: modoPruebas });
        try {
          const remitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
          await transporte.sendMail({ from: `${remitente} <${config.correo_remitente_email}>`, to: destino, subject: modoPruebas ? `[PRUEBA] ${asunto}` : asunto, html });
          await registrar('enviado', null);
          enviados++;
        } catch (e) {
          await admin.from('agenda_avisos_similares').update({ ultimo_envio_en: a.ultimo_envio_en, [columna]: antes }).eq('id', a.id);
          await registrar('fallido', e instanceof Error ? e.message : String(e));
          fallidos++;
        }
      }
    } catch (_e) {
      fallidos++;
      await registrarFallo(admin, { empresaId, modulo: 'leads', codigo: 'aviso_busqueda', operacion: 'enviar_avisos_busqueda', nivel: 'error' });
    }
  }
  return json({ ok: true, enviados, fallidos });
});
