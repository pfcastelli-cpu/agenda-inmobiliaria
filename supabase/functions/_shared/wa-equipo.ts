// Equipo de WhatsApp: quién está disponible, registro de «el cliente necesita a una persona» y reparto por tema (sql/136).
// Si el SQL 136 todavía no está aplicado, nada de esto rompe la respuesta al cliente.
import { enviarCorreoEmpresa, esc } from './correo-empresa.ts';
import { elegirResponsable, esPeticionNueva } from './wa-atencion.ts';
import { destinosMolestia, detectarMolestia, motivoMolestia, SOLO_SI_NO_ESTABA_AVISADA } from './wa-molestia.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;
// deno-lint-ignore no-explicit-any
type Fila = Record<string, any>;

// Usuarios con la plataforma abierta (latido de los últimos 90 s), marcados «disponible» y con permiso de responder.
export async function usuariosDisponibles(admin: Admin, empresaId: string): Promise<string[]> {
  const desde = new Date(Date.now() - 90_000).toISOString();
  const base = () => admin.from('agenda_wa_presencia').select('usuario_id').eq('empresa_id', empresaId).gte('visto_en', desde);
  let r = await base().eq('disponible', true).eq('puede_responder', true);
  if (r.error) r = await base();
  return (r.data || []).map((x: Fila) => x.usuario_id);
}

export async function ultimoMensajeAsesor(admin: Admin, convId: string): Promise<string | null> {
  const { data } = await admin.from('agenda_wa_mensajes').select('creado_en').eq('conversacion_id', convId).eq('origen', 'asesor')
    .order('creado_en', { ascending: false }).limit(1).maybeSingle();
  return data?.creado_en || null;
}

export async function ciudadDeInmueble(admin: Admin, empresaId: string, numero: number | null | undefined): Promise<string | null> {
  if (!numero) return null;
  const { data } = await admin.from('agenda_inmuebles').select('ciudad').eq('empresa_id', empresaId).eq('numero_inmueble', numero).maybeSingle();
  return data?.ciudad || null;
}

// Anota que el cliente necesita a una persona. Devuelve true si el contacto directo aún no se le ha dado en esta petición.
export async function registrarPeticion(admin: Admin, conv: Fila): Promise<boolean> {
  const nueva = esPeticionNueva(conv.pidio_persona_en, await ultimoMensajeAsesor(admin, conv.id));
  if (!nueva) return !conv.respaldo_enviado_en;
  const cambios = { pidio_persona_en: new Date().toISOString(), respaldo_enviado_en: null };
  await admin.from('agenda_wa_conversaciones').update(cambios).eq('id', conv.id);
  Object.assign(conv, cambios);
  return true;
}

export async function marcarContactoEnviado(admin: Admin, convId: string) {
  await admin.from('agenda_wa_conversaciones').update({ respaldo_enviado_en: new Date().toISOString() }).eq('id', convId);
}

// Cliente molesto o que dice que nadie le responde: marca «requiere atención» (en cualquier modo) y avisa por correo una sola vez.
// No le escribe al cliente. Correo: al asesor asignado; si no hay, tema comercial -> comerciales de la ciudad; otro tema -> solicitudes.
export async function avisarMolestia(admin: Admin, empresaId: string, cfgWA: Fila, conv: Fila, mensaje: string | undefined, urlPlataforma: string) {
  const tipo = detectarMolestia(mensaje);
  if (!tipo) return;
  const cambios = { requiere_atencion: true, motivo_pausa: motivoMolestia(tipo, String(mensaje)) };
  const { data: primera } = await admin.from('agenda_wa_conversaciones').update(cambios).eq('id', conv.id).or(SOLO_SI_NO_ESTABA_AVISADA).select('id');
  if (!primera?.length) return;
  Object.assign(conv, cambios);
  let temaClave: string | null = null;
  if (conv.tema_id) temaClave = (await admin.from('agenda_wa_temas').select('clave').eq('id', conv.tema_id).maybeSingle().then((r: Fila) => r.data?.clave, () => null)) || null;
  let destinos = destinosMolestia({ contactos: cfgWA.contactos, perfiles: conv.perfiles, temaClave, mensaje, ciudad: await ciudadDeInmueble(admin, empresaId, conv.inmueble_numero) });
  if (conv.asesor_id) {
    const { data: a } = await admin.from('agenda_asesores').select('correo').eq('empresa_id', empresaId).eq('id', conv.asesor_id).maybeSingle();
    if (a?.correo) destinos = [a.correo];
  }
  if (!destinos.length) return;
  await enviarCorreoEmpresa(admin, empresaId, {
    destinos, asunto: `Cliente molesto en WhatsApp: ${conv.nombre || conv.telefono}`, titulo: 'Un cliente necesita atención ya',
    cuerpo: `<p style="margin:0 0 10px"><b>${esc(conv.nombre || 'Un cliente')}</b> (+${esc(conv.telefono)}) ${tipo === 'sin_respuesta' ? 'dice que nadie le responde' : 'expresa una molestia'}.</p><p style="margin:0">«${esc(String(mensaje).slice(0, 600))}»</p>`,
    boton: { texto: 'Abrir la conversación', url: urlPlataforma }, tipoLog: 'interno',
  });
}

// Asigna la conversación a un responsable del tema que esté disponible. La IA sigue activa hasta que esa persona escriba.
export async function repartirPorTema(admin: Admin, empresaId: string, cfgWA: Fila, conv: Fila, temaId: string | null, disponibles: string[], urlPlataforma: string) {
  if (!cfgWA.reparto_automatico || conv.asesor_id || !temaId || !disponibles.length) return;
  const { data: filas } = await admin.from('agenda_wa_tema_asesores').select('asesor_id').eq('empresa_id', empresaId).eq('tema_id', temaId);
  const ids = (filas || []).map((f: Fila) => f.asesor_id);
  if (!ids.length) return;
  const { data: asesores } = await admin.from('agenda_asesores').select('id, nombre, correo, usuario_id').eq('empresa_id', empresaId).eq('activo', true).in('id', ids);
  const aptos = (asesores || []).filter((a: Fila) => a.usuario_id && disponibles.includes(a.usuario_id));
  if (!aptos.length) return;
  const { data: abiertas } = await admin.from('agenda_wa_conversaciones').select('asesor_id').eq('empresa_id', empresaId).neq('estado', 'cerrada').in('asesor_id', aptos.map((a: Fila) => a.id));
  const cargas: Record<string, number> = {};
  for (const c of abiertas || []) cargas[c.asesor_id] = (cargas[c.asesor_id] || 0) + 1;
  const todos = aptos.map((a: Fila) => a.id);
  const elegido = aptos.find((a: Fila) => a.id === elegirResponsable(todos, todos, cargas));
  if (!elegido) return;
  // «is null»: si otra persona la tomó mientras tanto, no se pisa.
  const { data: hecho } = await admin.from('agenda_wa_conversaciones').update({ asesor_id: elegido.id, asignada_en: new Date().toISOString(), requiere_atencion: true })
    .eq('id', conv.id).is('asesor_id', null).select('id');
  if (!hecho?.length) return;
  await admin.from('agenda_wa_mensajes').insert({ conversacion_id: conv.id, empresa_id: empresaId, direccion: 'salida', origen: 'sistema', tipo: 'evento', texto: `La conversación se asignó sola a ${elegido.nombre} (responsable del tema).` });
  if (elegido.correo) {
    await enviarCorreoEmpresa(admin, empresaId, {
      destinos: [elegido.correo], asunto: `Le asignaron un chat de WhatsApp: ${conv.nombre || conv.telefono}`, titulo: 'Tiene un chat de WhatsApp por atender',
      cuerpo: `<p style="margin:0">El cliente <b>${esc(conv.nombre || 'sin nombre')}</b> necesita a una persona y la conversación quedó a su nombre.</p>`,
      boton: { texto: 'Abrir la conversación', url: urlPlataforma }, tipoLog: 'interno',
    });
  }
}
