// Edge Function: whatsapp-simular (verify_jwt = false; credencial: x-cron-secreto).
// Ensayo del bot nuevo: una IA hace de cliente y conversa con la misma función que atiende en producción.
// NO escribe en la base, NO envía WhatsApp ni correos. Solo lee inmuebles y devuelve la conversación.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { responderConIA, type MensajeHist } from '../_shared/bot-ia.ts';
import { instruccionEquipo, quitarEnlacesDeAsesor, TONO } from '../_shared/wa-atencion.ts';
import { textoClaude } from '../_shared/claude.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function clienteIA(persona: string, historial: MensajeHist[]) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 200,
      thinking: { type: 'disabled' },
      system: `Haces de CLIENTE colombiano que escribe por WhatsApp a una inmobiliaria. Personaje: ${persona}. Escribe mensajes cortos e informales, uno a la vez, sin salirte del papel y sin inventar datos reales de personas. Cuando ya consigas lo que querías o no tenga sentido seguir, responde solo FIN.`,
      messages: historial.map((m) => ({ role: m.rol === 'user' ? 'assistant' : 'user', content: m.texto })),
    }),
  });
  const j = await r.json();
  return textoClaude(j) || 'FIN';
}

Deno.serve(async (req) => {
  const secreto = Deno.env.get('CRON_ENCUESTAS_SECRETO');
  if (req.method !== 'POST' || !secreto || req.headers.get('x-cron-secreto') !== secreto) return new Response(null, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const { data: cfgWA } = await admin.from('agenda_whatsapp_config').select('*').limit(1).maybeSingle();
  const { data: cfgEmpresa } = await admin.from('agenda_configuracion')
    .select('dominio_publico, plantilla_enlace_inmueble, nombre_comercial, empresa:agenda_empresas(slug)').eq('empresa_id', cfgWA.empresa_id).maybeSingle();
  // deno-lint-ignore no-explicit-any
  const rel: any = cfgEmpresa?.empresa;
  const slug = (Array.isArray(rel) ? rel[0]?.slug : rel?.slug) || '';
  const historial: MensajeHist[] = [{ rol: 'user', texto: String(b.primer_mensaje || 'Hola').slice(0, 600) }];
  const etiquetas: string[] = [];
  const turnos = Math.min(Number(b.turnos) || 5, 7);
  for (let i = 0; i < turnos; i++) {
    const ia = await responderConIA({
      admin, empresaId: cfgWA.empresa_id, cfgWA, cfgEmpresa: cfgEmpresa || {}, slug, historial,
      cliente: { nombre: '[PRUEBA] Cliente', telefono: '573000000000' },
      extraVariable: `${TONO}\n${instruccionEquipo(true, false)}`,
    });
    if (!ia.ok) return Response.json({ ok: false, error: ia.error, historial });
    historial.push({ rol: 'assistant', texto: quitarEnlacesDeAsesor(ia.r.texto, cfgWA) || '(sin texto)' });
    etiquetas.push(...ia.r.etiquetas.map((e) => `${e.tipo}:${e.datos}`));
    if (i === turnos - 1) break;
    const siguiente = await clienteIA(String(b.persona || 'interesado en arrendar'), historial);
    if (/^FIN\b/i.test(siguiente)) break;
    historial.push({ rol: 'user', texto: siguiente });
  }
  return Response.json({ ok: true, historial, etiquetas });
});
