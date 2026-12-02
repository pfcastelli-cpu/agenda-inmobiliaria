// Edge Function: whatsapp-respaldo   (PÚBLICA, --no-verify-jwt; la credencial es el encabezado x-cron-secreto)
// La llama el reloj de la base (sql/137). Si un cliente pidió una persona y pasaron los minutos configurados sin que ningún
// asesor le escribiera, le envía el WhatsApp directo (una sola vez). Solo a quien la plataforma atiende según el interruptor.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { mensajeContacto, tocaRespaldo } from '../_shared/wa-atencion.ts';
import { ciudadDeInmueble, ultimoMensajeAsesor } from '../_shared/wa-equipo.ts';
import { destinoPermitido } from '../_shared/wa-plantilla.ts';
import { dentroDeVentana, enviarTexto, secretoIgual } from '../_shared/whatsapp.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } });
const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (!secretoIgual(req.headers.get('x-cron-secreto'), Deno.env.get('CRON_ENCUESTAS_SECRETO'))) return json({ ok: false, error: 'No autorizado.' }, 401);
  const { data: configs, error } = await admin.from('agenda_whatsapp_config').select('*').in('modo', ['pruebas', 'nuevo']).not('respaldo_minutos', 'is', null);
  if (error) return json({ ok: false, error: error.message }, 500);
  let enviados = 0;
  for (const cfg of configs || []) {
    const { data: convs } = await admin.from('agenda_wa_conversaciones').select('*').eq('empresa_id', cfg.empresa_id)
      .eq('requiere_atencion', true).neq('estado', 'cerrada').is('respaldo_enviado_en', null).not('pidio_persona_en', 'is', null)
      .lte('pidio_persona_en', new Date(Date.now() - cfg.respaldo_minutos * 60000).toISOString())
      .gte('pidio_persona_en', new Date(Date.now() - 24 * 3600 * 1000).toISOString()).limit(50);
    for (const conv of convs || []) {
      // En «pruebas» solo los números de prueba: a los demás los atiende el bot anterior.
      if (destinoPermitido(cfg, conv.telefono) !== true || !dentroDeVentana(conv.ultimo_cliente_en)) continue;
      if (!tocaRespaldo(conv, cfg.respaldo_minutos, await ultimoMensajeAsesor(admin, conv.id))) continue;
      const texto = mensajeContacto(cfg, await ciudadDeInmueble(admin, cfg.empresa_id, conv.inmueble_numero), 'sin_respuesta');
      if (!texto) continue;
      // Se reserva antes de enviar para que dos ejecuciones no manden el mensaje dos veces.
      const { data: mio } = await admin.from('agenda_wa_conversaciones').update({ respaldo_enviado_en: new Date().toISOString() })
        .eq('id', conv.id).is('respaldo_enviado_en', null).select('id');
      if (!mio?.length) continue;
      const r = await enviarTexto(cfg.phone_number_id, conv.telefono, texto);
      await admin.from('agenda_wa_mensajes').insert({
        conversacion_id: conv.id, empresa_id: cfg.empresa_id, wa_id: r.wa_id || null, direccion: 'salida', origen: 'sistema', tipo: 'text', texto,
        estado_envio: r.ok ? 'enviado' : 'fallido', error: r.ok ? null : r.error || 'No se pudo enviar',
      });
      if (r.ok) { enviados++; await admin.from('agenda_wa_conversaciones').update({ ultimo_texto: texto.slice(0, 200), ultimo_en: new Date().toISOString() }).eq('id', conv.id); }
    }
  }
  return json({ ok: true, enviados });
});
