// Edge Function: enviar-solicitud-propietario
// La llama la página pública del informe en vivo (/propietario/:token), sin
// sesión — el token es el único requisito de acceso, igual que las demás
// funciones públicas de este proyecto. Guarda la solicitud del propietario
// (cambio de precio, cambio de fotos, o pedir asesoría) en
// agenda_solicitudes_propietario a través de la RPC agenda_crear_solicitud_propietario
// (ya valida el token y es la única que puede escribir en esa tabla desde
// afuera), y le avisa por correo al asesor a cargo del inmueble, con copia a
// su supervisor si tiene uno configurado.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { marcaCorreo, emojiTitulo, pieContacto } from '../_shared/marca-correo.ts';
import { correoBase, filaCorreo } from '../_shared/plantilla-correo.ts';
import { crearTransporte } from '../_shared/transporte-correo.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function escaparHtml(valor: string | null | undefined): string {
  if (!valor) return '';
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ETIQUETAS_TIPO: Record<string, string> = {
  cambio_precio: 'Solicitud de cambio de precio',
  cambio_fotos: 'Solicitud de cambio de fotos',
  asesoria: 'Pidió una asesoría',
};

async function registrarLog(
  admin: ReturnType<typeof createClient>,
  fila: {
    empresa_id: string;
    cita_id: string | null;
    destinatario_tipo: string;
    destinatario_email: string | null;
    asunto: string | null;
    estado: 'enviado' | 'fallido' | 'omitido';
    detalle_error?: string | null;
    modo_pruebas: boolean;
  },
) {
  try {
    await admin.from('agenda_correos_log').insert(fila);
  } catch {
    // Si ni el registro del intento se puede guardar, no hay nada más que hacer aquí.
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'Cuerpo de la solicitud inválido.' }, 400);
  }

  const token = String(body.token || '');
  const tipo = String(body.tipo || '');
  if (!token) return json({ ok: false, error: 'Falta el token del informe.' }, 400);
  if (!['cambio_precio', 'cambio_fotos', 'asesoria'].includes(tipo)) {
    return json({ ok: false, error: 'Tipo de solicitud no válido.' }, 400);
  }
  const valorPropuesto = body.valor_propuesto != null && body.valor_propuesto !== '' ? Number(body.valor_propuesto) : null;
  const detalle = body.detalle ? String(body.detalle).slice(0, 2000) : null;
  const propietarioNombre = body.propietario_nombre ? String(body.propietario_nombre).slice(0, 200) : null;
  const propietarioEmail = body.propietario_email ? String(body.propietario_email).slice(0, 200) : null;
  // Cambio de precio: venta, arriendo o ambos, y si pidió el estudio de mercado sin costo para arrendar.
  const modalidad = ['venta', 'arriendo', 'ambos'].includes(String(body.modalidad)) ? String(body.modalidad) : null;
  const numOpt = (v: unknown) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
  const valorVenta = numOpt(body.valor_venta);
  const valorArriendo = numOpt(body.valor_arriendo);
  const quiereEstudio = body.quiere_estudio === true;
  const dinero = (n: number | null) => (n != null ? `$${n.toLocaleString('es-CO')}` : 'sin valor');
  const resumenPrecio = tipo === 'cambio_precio' && modalidad
    ? [`Modalidad: ${modalidad === 'ambos' ? 'venta y arriendo' : modalidad}`, valorVenta != null ? `Precio de venta propuesto: ${dinero(valorVenta)}` : '', valorArriendo != null ? `Canon de arriendo propuesto: ${dinero(valorArriendo)}` : '', quiereEstudio ? 'Pidió el estudio de mercado sin costo para arrendar.' : ''].filter(Boolean).join('\n')
    : '';
  const detalleGuardado = [resumenPrecio, detalle].filter(Boolean).join('\n\n').slice(0, 2000) || null;

  const anonimo = createClient(SUPABASE_URL, ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: solicitud, error: errorRpc } = await anonimo.rpc('agenda_crear_solicitud_propietario', {
    p_token: token,
    p_tipo: tipo,
    p_valor_propuesto: valorPropuesto,
    p_detalle: detalleGuardado,
    p_propietario_nombre: propietarioNombre,
    p_propietario_email: propietarioEmail,
  });

  if (errorRpc || !solicitud) {
    return json({ ok: false, error: errorRpc?.message || 'No se pudo guardar la solicitud.' }, 400);
  }

  const empresaId = solicitud.empresa_id as string;
  const numeroInmueble = solicitud.numero_inmueble as number;
  const asesorComercializacion = solicitud.asesor_comercializacion as string | null;

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  // Si pidió el estudio de mercado (casilla del cambio de precio o botón «¿Y si también lo arriendas?»), queda en la lista de estudios.
  if (quiereEstudio || /estudio de mercado/i.test(detalle || '')) {
    try {
      await admin.from('agenda_estudios_mercado').insert({
        empresa_id: empresaId, numero_inmueble: numeroInmueble, propietario_nombre: propietarioNombre, propietario_email: propietarioEmail,
        origen: 'propietario', nota: (detalleGuardado || '').slice(0, 1000) || null,
      });
    } catch { /* la solicitud ya quedó guardada; la lista de estudios es un extra */ }
  }

  const { data: config } = await admin
    .from('agenda_configuracion')
    .select(
      'correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_smtp_password_secret_id, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, contacto_empresa, correo_contacto, telefono, nombre_comercial, dominio_publico, empresa:agenda_empresas(slug)',
    )
    .eq('empresa_id', empresaId)
    .maybeSingle();
  const marca = marcaCorreo(config);

  const modoPruebas = config?.correo_modo_pruebas !== false;
  const asunto = `${ETIQUETAS_TIPO[tipo]} — inmueble Nº ${numeroInmueble}`;

  if (!config?.correo_smtp_host || !config?.correo_smtp_password_secret_id) {
    await registrarLog(admin, {
      empresa_id: empresaId,
      cita_id: null,
      destinatario_tipo: 'solicitud_propietario',
      destinatario_email: null,
      asunto,
      estado: 'omitido',
      detalle_error: 'Todavía no se ha guardado la configuración de correo (host o contraseña faltante). La solicitud quedó guardada igual.',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, guardada: true, notificado: false, motivo: 'Correo no configurado todavía.' });
  }

  // Resolver el asesor a cargo por nombre (agenda_inmuebles no tiene un FK al
  // asesor, solo el texto asesor_comercializacion que viene de Sedi) y, si
  // tiene uno configurado, su supervisor — ver la pestaña Equipo.
  let correoAsesor: string | null = null;
  let nombreAsesor: string | null = null;
  const correosSupervisores = new Set<string>();
  if (asesorComercializacion) {
    const { data: asesor } = await admin
      .from('agenda_asesores')
      .select('id, nombre, correo, supervisor_id')
      .eq('empresa_id', empresaId)
      .ilike('nombre', asesorComercializacion.trim())
      .maybeSingle();
    if (asesor) {
      correoAsesor = asesor.correo || null;
      nombreAsesor = asesor.nombre;
      const { data: relaciones, error: errorRelaciones } = await admin
        .from('agenda_asesor_supervisores')
        .select('supervisor_usuario_id')
        .eq('asesor_id', asesor.id);
      if (!errorRelaciones) {
        for (const relacion of relaciones || []) {
          const { data: usuario } = await admin.auth.admin.getUserById(relacion.supervisor_usuario_id);
          if (usuario?.user?.email) correosSupervisores.add(usuario.user.email);
        }
      } else if (asesor.supervisor_id) {
        const { data: supervisor } = await admin.from('agenda_asesores').select('correo').eq('id', asesor.supervisor_id).maybeSingle();
        if (supervisor?.correo) correosSupervisores.add(supervisor.correo);
      }
    }
  }

  // Usuarios elegidos por la administración para recibir copia de TODAS las solicitudes (sql/064).
  {
    const { data: elegidos, error: errorElegidos } = await admin.from('agenda_solicitud_avisos_usuarios').select('usuario_id').eq('empresa_id', empresaId);
    if (!errorElegidos) {
      for (const e of elegidos || []) {
        const { data: usuario } = await admin.auth.admin.getUserById(e.usuario_id);
        if (usuario?.user?.email) correosSupervisores.add(usuario.user.email);
      }
    }
  }

  // Si no se pudo identificar al asesor (o no tiene correo), el aviso va al
  // menos al correo remitente configurado, para que nadie se quede sin saber
  // que un propietario pidió algo.
  const destinatarioPrincipal = correoAsesor || config.correo_remitente_email;
  if (!destinatarioPrincipal) {
    await registrarLog(admin, {
      empresa_id: empresaId,
      cita_id: null,
      destinatario_tipo: 'solicitud_propietario',
      destinatario_email: null,
      asunto,
      estado: 'omitido',
      detalle_error: `No se encontró correo para avisar de la solicitud del inmueble Nº ${numeroInmueble} (asesor: ${asesorComercializacion || 'sin asesor'}).`,
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, guardada: true, notificado: false, motivo: 'No se encontró a quién avisar.' });
  }

  let password: string | null = null;
  try {
    const { data: pw, error: errorPw } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresaId });
    if (errorPw) throw errorPw;
    password = pw as string;
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: empresaId,
      cita_id: null,
      destinatario_tipo: 'solicitud_propietario',
      destinatario_email: destinatarioPrincipal,
      asunto,
      estado: 'fallido',
      detalle_error: 'No se pudo leer la contraseña guardada: ' + (e instanceof Error ? e.message : String(e)),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, guardada: true, notificado: false, motivo: 'No se pudo leer la contraseña SMTP.' });
  }

  if (!password) {
    return json({ ok: true, guardada: true, notificado: false, motivo: 'Falta guardar la contraseña SMTP.' });
  }

  const transporte = crearTransporte({
    host: config.correo_smtp_host,
    port: config.correo_smtp_puerto || 587,
    secure: config.correo_smtp_seguridad === 'ssl',
    auth: {
      user: config.correo_smtp_usuario || config.correo_remitente_email,
      pass: password,
    },
  });

  const destinoReal = { to: destinatarioPrincipal, cc: correosSupervisores.size ? [...correosSupervisores].join(',') : undefined };
  const destino = modoPruebas
    ? { to: config.correo_pruebas_destino || destinatarioPrincipal, cc: undefined }
    : destinoReal;

  const filasDetalle: string[] = [
    filaCorreo(marca, 'Inmueble', `Nº ${numeroInmueble}`),
  ];
  if (tipo === 'cambio_precio') {
    if (modalidad) filasDetalle.push(filaCorreo(marca, 'Quiere ajustar', modalidad === 'ambos' ? '🏠 Venta y arriendo' : modalidad === 'venta' ? '🏷️ Venta' : '🔑 Arriendo'));
    if (valorVenta != null) filasDetalle.push(filaCorreo(marca, 'Nuevo precio de venta', dinero(valorVenta)));
    if (valorArriendo != null) filasDetalle.push(filaCorreo(marca, 'Nuevo canon de arriendo', dinero(valorArriendo)));
    if (!modalidad && valorPropuesto != null) filasDetalle.push(filaCorreo(marca, 'Precio propuesto por el propietario', dinero(valorPropuesto)));
    if (modalidad === 'venta') filasDetalle.push(filaCorreo(marca, 'Estudio de mercado para arrendar', quiereEstudio ? '✅ Lo pidió: sin costo' : 'No lo pidió'));
  }
  if (detalle) {
    filasDetalle.push(
      filaCorreo(marca, 'Mensaje del propietario', detalle),
    );
  }
  if (propietarioNombre || propietarioEmail) {
    filasDetalle.push(
      filaCorreo(marca, 'Quién escribió', `${propietarioNombre || ''}${propietarioEmail ? ` · ${propietarioEmail}` : ''}`),
    );
  }

  const bannerPruebas = modoPruebas
    ? `<div style="background:#FEF3C7;color:#92400E;padding:12px 16px;border-radius:8px;margin-bottom:16px;font-size:13px;font-weight:600">
        MODO DE PRUEBAS — este correo iba dirigido en realidad a: ${escaparHtml(destinoReal.to)}${destinoReal.cc ? ' (con copia a ' + escaparHtml(destinoReal.cc) + ')' : ''}
      </div>`
    : '';

  const html = correoBase(marca, { titulo: ETIQUETAS_TIPO[tipo], tema: 'sala', cuerpo: `<p>El propietario del inmueble Nº ${numeroInmueble}${nombreAsesor ? ` (tu inmueble, ${escaparHtml(nombreAsesor)})` : ''} escribió desde el informe en vivo:</p><table style="width:100%;border-collapse:collapse;margin-top:18px">${filasDetalle.join('')}</table>${tipo === 'cambio_precio' && modalidad === 'venta' ? `<div style="margin-top:18px;padding:14px 16px;border-radius:14px;background:#eef8f7;border:1px solid #bfe3e0;font-size:14px;line-height:1.55"><b>💡 Para tu llamada:</b> es solo venta. Sugiérele también <b>arrendar</b> y ofrécele el <b>estudio de mercado sin costo</b>.</div>` : ''}`, botones: propietarioEmail && solicitud.id ? [{ texto: '✉️ Responder al propietario', url: `https://citas.patrimonios.co/responder/${solicitud.id}`, variante: 'principal' }] : undefined, modoPruebas, destinatarioReal: `${destinoReal.to}${destinoReal.cc ? ` (con copia a ${destinoReal.cc})` : ''}` }); /*
  const htmlLegacy = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#ffffff;font-family:Poppins,Arial,Helvetica,sans-serif">
<div style="max-width:580px;margin:0 auto;padding:28px 16px">
  ${bannerPruebas}
  <div style="background:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #e5e7eb">
    ${encabezadoImagen(marca, 'Aviso')}
    <div style="padding:26px">
    <h1 style="color:${marca.principal};font-size:26px;line-height:1.25;font-family:Poppins,Arial,Helvetica,sans-serif;font-weight:600;letter-spacing:-.01em;margin:0 0 14px">${escaparHtml(ETIQUETAS_TIPO[tipo])} 📩</h1>
    <p style="color:#4d4d4d;text-align:justify;font-size:15px;line-height:1.65;margin:0 0 16px">El propietario del inmueble Nº ${numeroInmueble}${nombreAsesor ? ` (tu inmueble, ${escaparHtml(nombreAsesor)})` : ''} escribió desde el informe en vivo:</p>
    <table style="width:100%;border-collapse:collapse">${filasDetalle.join('')}</table>
    </div>
  </div>
  <p style="text-align:center;color:#6b6b6b;font-size:11.5px;margin-top:18px">${escaparHtml(config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas')} · aviso automático</p>
  ${pieContacto(marca)}
</div>
</body>
</html>`; */

  try {
    await transporte.sendMail({
      from: `${config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas'} <${config.correo_remitente_email}>`,
      to: destino.to,
      cc: destino.cc,
      subject: asunto,
      html,
    });
    await registrarLog(admin, {
      empresa_id: empresaId,
      cita_id: null,
      destinatario_tipo: 'solicitud_propietario',
      destinatario_email: destino.to + (destino.cc ? ` (cc ${destino.cc})` : ''),
      asunto,
      estado: 'enviado',
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, guardada: true, notificado: true });
  } catch (e) {
    await registrarLog(admin, {
      empresa_id: empresaId,
      cita_id: null,
      destinatario_tipo: 'solicitud_propietario',
      destinatario_email: destino.to,
      asunto,
      estado: 'fallido',
      detalle_error: e instanceof Error ? e.message : String(e),
      modo_pruebas: modoPruebas,
    });
    return json({ ok: true, guardada: true, notificado: false, motivo: 'La solicitud quedó guardada pero el correo falló.' });
  }
});
