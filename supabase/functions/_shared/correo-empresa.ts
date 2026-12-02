// Envío de un correo sencillo con la marca de la empresa (avisos internos del bot de WhatsApp y cancelación por «fuera de cobertura»).
// Respeta `correo_modo_pruebas` (todo va a `correo_pruebas_destino`) y deja registro en agenda_correos_log. Nunca lanza error.
import { marcaCorreo } from './marca-correo.ts';
import { correoBase } from './plantilla-correo.ts';
import { crearTransporte } from './transporte-correo.ts';

export function esc(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  return String(valor).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export type CorreoSimple = {
  destinos: string[];
  asunto: string;
  titulo: string;
  cuerpo: string; // HTML ya escapado por quien llama
  boton?: { texto: string; url: string };
  tipoLog?: string; // destinatario_tipo en agenda_correos_log
  tema?: import('./marca-correo.ts').TemaFoto;
};

// deno-lint-ignore no-explicit-any
export async function enviarCorreoEmpresa(admin: any, empresaId: string, correo: CorreoSimple): Promise<{ enviado: boolean; motivo?: string; enviados: number }> {
  try {
    const { data: config } = await admin.from('agenda_configuracion')
      .select('correo_remitente_nombre, correo_remitente_email, correo_smtp_host, correo_smtp_puerto, correo_smtp_seguridad, correo_smtp_usuario, correo_modo_pruebas, correo_pruebas_destino, imagen_correo_url, logo_url, color_principal, color_accion, dominio_publico, nombre_comercial, contacto_empresa, correo_contacto, telefono, empresa:agenda_empresas(slug)')
      .eq('empresa_id', empresaId).maybeSingle();
    if (!config?.correo_smtp_host || !config.correo_remitente_email) return { enviado: false, motivo: 'Correo no configurado.', enviados: 0 };
    const { data: password } = await admin.rpc('agenda_obtener_password_correo', { p_empresa_id: empresaId });
    if (!password) return { enviado: false, motivo: 'Falta la contraseña SMTP.', enviados: 0 };
    const marca = marcaCorreo(config);
    const modoPruebas = config.correo_modo_pruebas !== false;
    const remitente = config.correo_remitente_nombre || config.nombre_comercial || 'Agenda de citas';
    const transporte = crearTransporte({
      host: config.correo_smtp_host,
      port: config.correo_smtp_puerto || 587,
      secure: config.correo_smtp_seguridad === 'ssl',
      auth: { user: config.correo_smtp_usuario || config.correo_remitente_email, pass: password as string },
    });
    let enviados = 0;
    for (const real of [...new Set(correo.destinos.filter(Boolean))]) {
      const destino = modoPruebas ? config.correo_pruebas_destino || real : real;
      let estado: 'enviado' | 'fallido' = 'enviado';
      let detalle: string | null = null;
      try {
        await transporte.sendMail({
          from: `${remitente} <${config.correo_remitente_email}>`,
          to: destino,
          subject: correo.asunto,
          html: correoBase(marca, {
            titulo: correo.titulo,
            cuerpo: correo.cuerpo,
            tema: correo.tema || 'soporte',
            modoPruebas,
            destinatarioReal: real,
            botones: correo.boton ? [{ ...correo.boton, variante: 'principal' }] : undefined,
          }),
        });
        enviados++;
      } catch (e) {
        estado = 'fallido';
        detalle = e instanceof Error ? e.message : String(e);
      }
      try {
        await admin.from('agenda_correos_log').insert({ empresa_id: empresaId, cita_id: null, destinatario_tipo: correo.tipoLog || 'interno', destinatario_email: destino, asunto: correo.asunto, estado, detalle_error: detalle, modo_pruebas: modoPruebas });
      } catch { /* sin registro no hay nada más que hacer */ }
    }
    return { enviado: enviados > 0, enviados };
  } catch (e) {
    return { enviado: false, motivo: e instanceof Error ? e.message : String(e), enviados: 0 };
  }
}
