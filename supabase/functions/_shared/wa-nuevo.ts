// Escribirle con una plantilla a un número que aún no ha chateado. La usa whatsapp-enviar (con sesión).
// SEGURO DE PRUEBAS: mientras el interruptor no esté en «nuevo», solo se puede escribir a los números de prueba.
import { enviarPlantilla } from './whatsapp.ts';
import { destinoPermitido, normalizarCelular, textoDePlantilla } from './wa-plantilla.ts';

// deno-lint-ignore no-explicit-any
type Cli = any;
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;

export async function escribirANumeroNuevo(p: { admin: Cli; yo: Cli; usuario: Fila; nuevo: Fila; plantilla: Fila }): Promise<{ status: number; cuerpo: Fila }> {
  const mal = (error: string, status = 400) => ({ status, cuerpo: { ok: false, error } });
  const empresaId = String(p.nuevo.empresa_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(empresaId)) return mal('Falta la empresa.');
  const { data: puede } = await p.yo.rpc('agenda_tiene_permiso', { p_empresa_id: empresaId, p_permiso: 'whatsapp.responder' });
  if (puede !== true) return mal('No tienes permiso para escribir en WhatsApp.', 403);
  const telefono = normalizarCelular(p.nuevo.telefono);
  if (!telefono) return mal('Escribe un celular válido (10 dígitos, o con el indicativo del país).');
  if (p.nuevo.autorizo !== true) return mal('Confirma que la persona autorizó que le escriban.');
  const { data: cfg } = await p.admin.from('agenda_whatsapp_config').select('phone_number_id, modo, plantillas, numeros_prueba, numeros_bloqueados').eq('empresa_id', empresaId).maybeSingle();
  if (!cfg?.phone_number_id) return mal('Falta configurar el número de WhatsApp.');
  const permitido = destinoPermitido(cfg, telefono);
  if (permitido !== true) return mal(permitido, 409);
  const def = (Array.isArray(cfg.plantillas) ? cfg.plantillas : []).find((x: Fila) => x?.nombre === p.plantilla?.nombre);
  if (!def) return mal('Esa plantilla no está registrada en los ajustes de WhatsApp.');
  const params: string[] = Array.isArray(p.plantilla.parametros) ? p.plantilla.parametros.map((x: unknown) => String(x)) : [];

  const { data: previa } = await p.admin.from('agenda_wa_conversaciones').select('*').eq('empresa_id', empresaId).eq('telefono', telefono).maybeSingle();
  if (previa) {
    const { data: visible } = await p.yo.rpc('agenda_wa_puede_ver_conv', { p_conv: previa.id });
    if (visible !== true) return mal('Ese número ya tiene una conversación asignada a otra persona.', 403);
  }
  const envio = await enviarPlantilla(cfg.phone_number_id, telefono, def.nombre, def.idioma || 'es_CO', params);
  if (!envio.ok) return mal(envio.error || 'WhatsApp no aceptó el mensaje.', 502);

  const { data: asesor } = await p.admin.from('agenda_asesores').select('id, nombre').eq('empresa_id', empresaId).eq('usuario_id', p.usuario.id).eq('activo', true).limit(1).maybeSingle();
  const autor = asesor?.nombre || p.usuario.email || 'Asesor';
  const texto = textoDePlantilla(def, params);
  const ahora = new Date().toISOString();
  const sigueIA = def.despues === 'ia';
  const cambios: Fila = {
    ultimo_texto: texto.slice(0, 200), ultimo_en: ahora, sin_leer: 0, requiere_atencion: false,
    ia_activa: sigueIA, estado: sigueIA ? 'ia' : 'humano', motivo_pausa: sigueIA ? null : `Atiende ${autor}`, pausada_en: sigueIA ? null : ahora,
  };
  if (asesor?.id && !previa?.asesor_id && !sigueIA) Object.assign(cambios, { asesor_id: asesor.id, asignada_en: ahora, asignada_por: p.usuario.id });
  let convId = previa?.id;
  if (previa) await p.admin.from('agenda_wa_conversaciones').update(cambios).eq('id', previa.id);
  else {
    const { data, error } = await p.admin.from('agenda_wa_conversaciones').insert({
      empresa_id: empresaId, telefono, nombre: String(p.nuevo.nombre || '').trim().slice(0, 80) || null,
      es_prueba: (cfg.numeros_prueba || []).includes(telefono), ...cambios,
    }).select('id').single();
    if (error || !data) return mal('El mensaje salió, pero no se pudo guardar la conversación. No lo envíes de nuevo; avisa a soporte.', 500);
    convId = data.id;
  }
  const base = { conversacion_id: convId, empresa_id: empresaId, direccion: 'salida', autor_id: p.usuario.id, autor_nombre: autor };
  const { error: registro } = await p.admin.from('agenda_wa_mensajes').insert({ ...base, wa_id: envio.wa_id || null, origen: 'asesor', tipo: 'template', texto, estado_envio: 'enviado' });
  if (registro) return mal('Meta aceptó la plantilla, pero no se guardó en el chat. No la reenvíes. Avisa a soporte.', 500);
  await p.admin.from('agenda_wa_mensajes').insert({ ...base, origen: 'sistema', tipo: 'evento', texto: `${autor} escribió primero con la plantilla «${def.nombre}» y confirmó que la persona autorizó el contacto.` });
  return { status: 200, cuerpo: { ok: true, conversacion_id: convId } };
}
