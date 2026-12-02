// Correo al interesado cuando el inmueble por el que preguntó ya no está disponible: se le dice con claridad y se le
// ofrecen hasta 4 parecidos, cada uno con su botón para agendar. Colores y logo salen de marcaCorreo().
import { correoBase } from './plantilla-correo.ts';
import { enlaceInmueble, type MarcaCorreo } from './marca-correo.ts';
import { escaparContacto } from './contacto-correo.ts';
import { primerNombre, resumenInmueble, type InmuebleLead } from './lead-correo.ts';

const esc = escaparContacto;

export interface OpcionesCorreoAlternativas {
  // deno-lint-ignore no-explicit-any
  config: any;
  marca: MarcaCorreo;
  nombre: string | null | undefined;
  opciones: InmuebleLead[];
  numeroPedido?: number | null;   // solo si se identificó con seguridad
  whatsapp?: string;
  tokenBusqueda?: string | null;   // enlace al formulario «cuéntanos qué buscas» (sql/134)
  modoPruebas?: boolean;
  destinatarioReal?: string;
}

// deno-lint-ignore no-explicit-any
const dominioDe = (config: any) => String(config?.dominio_publico || 'citas.patrimonios.co').replace(/[^a-zA-Z0-9.-]/g, '');

// deno-lint-ignore no-explicit-any
function tarjetasInmuebles(config: any, marca: MarcaCorreo, opciones: InmuebleLead[]): string {
  const dominio = dominioDe(config);
  return opciones.map((i) => {
    const r = resumenInmueble(i);
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:14px 0 0;border:1px solid #e7ebee;border-radius:16px;background:#f7fafa"><tr><td style="padding:16px 18px">
      <div style="font-size:12px;letter-spacing:.5px;text-transform:uppercase;color:#63707a;font-weight:700">Inmueble ${esc(String(i.numero))}</div>
      <div style="font-family:Poppins,Arial,sans-serif;font-size:18px;font-weight:600;color:${marca.principal};margin:4px 0 2px">${esc(r.titulo)}</div>
      ${r.lugar ? `<div style="font-size:14px;color:#4d4d4d">${esc(r.lugar)}</div>` : ''}
      ${r.detalle ? `<div style="font-size:14px;color:#4d4d4d;margin-top:2px">${esc(r.detalle)}</div>` : ''}
      ${r.precio ? `<div style="font-size:17px;font-weight:700;color:${marca.principal};margin-top:8px">${esc(r.precio)}</div>` : ''}
      <div style="margin-top:14px"><a href="https://${dominio}/inmuebles/${encodeURIComponent(String(i.numero))}" style="display:inline-block;padding:11px 22px;background:${marca.accion};color:${marca.textoAccion};font-family:Poppins,Arial,sans-serif;font-size:14px;font-weight:600;text-decoration:none;border-radius:999px">Agendar visita</a>
      <a href="${esc(enlaceInmueble(config, i.numero))}" style="display:inline-block;margin-left:12px;font-size:13px;color:${marca.principal};text-decoration:underline">Ver fotos y detalles</a></div>
    </td></tr></table>`;
  }).join('');
}

export function correoAlternativas(o: OpcionesCorreoAlternativas): { asunto: string; html: string } {
  const { marca } = o;
  const nombre = primerNombre(o.nombre);
  const dominio = dominioDe(o.config);
  const pedido = o.numeroPedido ? `El inmueble ${o.numeroPedido}` : 'El inmueble por el que preguntaste';
  const varias = o.opciones.length > 1;

  const tarjetas = tarjetasInmuebles(o.config, marca, o.opciones);

  const wa = /^\d{10,15}$/.test(o.whatsapp || '')
    ? `https://wa.me/${o.whatsapp}?text=${encodeURIComponent('Hola, estoy buscando un inmueble parecido al que pregunté.')}` : '';
  const ayuda = `<p style="margin:20px 0 0;font-size:15px;line-height:1.6;text-align:center;color:#4d4d4d">¿Buscas algo distinto? Cuéntanos zona, presupuesto y lo que no puede faltar${wa ? `: <a href="${esc(wa)}" style="color:${marca.principal};font-weight:700">escríbenos por WhatsApp</a>` : ' respondiendo este correo'}.</p>`;

  const formulario = /^[0-9a-f-]{36}$/i.test(o.tokenBusqueda || '')
    ? `<p style="margin:20px 0 10px;font-size:15px;line-height:1.6;text-align:center;color:#4d4d4d">¿Buscas algo distinto? Cuéntanoslo en un minuto y, si nos autorizas, te avisamos apenas llegue algo así.</p><p style="margin:0;text-align:center"><a href="https://${dominio}/busco/${o.tokenBusqueda}" style="display:inline-block;padding:12px 26px;border:2px solid ${marca.principal};color:${marca.principal};font-family:Poppins,Arial,sans-serif;font-size:14px;font-weight:600;text-decoration:none;border-radius:999px">Cuéntanos qué buscas</a></p>${wa ? `<p style="margin:12px 0 0;font-size:13px;text-align:center"><a href="${esc(wa)}" style="color:${marca.principal}">o escríbenos por WhatsApp</a></p>` : ''}`
    : ayuda;

  const cuerpo = `<p style="margin:0 0 6px">Gracias por escribirnos. ${esc(pedido)} <strong>ya no está disponible</strong>, pero no queremos que te quedes buscando: ${varias ? 'estas opciones pueden gustarte' : 'esta opción puede gustarte'}.</p>${tarjetas}`;

  const html = correoBase(marca, {
    titulo: `${nombre ? nombre + ', mira' : 'Mira'} ${varias ? 'estas alternativas' : 'esta alternativa'}`,
    preheader: `Ya no está disponible, pero tenemos ${varias ? `${o.opciones.length} opciones` : 'una opción'} para ti.`,
    cuerpo,
    tema: 'hogar',
    etiqueta: 'Opciones para ti',
    botones: [],
    despues: formulario,
    motivo: 'Te escribimos una sola vez, porque pediste información de un inmueble en un portal inmobiliario.',
    modoPruebas: o.modoPruebas,
    destinatarioReal: o.destinatarioReal,
  });
  return { asunto: `${nombre ? nombre + ', ese' : 'Ese'} inmueble ya no está disponible: mira ${varias ? 'estas opciones' : 'esta opción'}`, html };
}

export interface OpcionesCorreoNuevos {
  // deno-lint-ignore no-explicit-any
  config: any;
  marca: MarcaCorreo;
  nombre: string | null | undefined;
  opciones: InmuebleLead[];
  tokenAviso: string;
  resumen: string;
  modoPruebas?: boolean;
  destinatarioReal?: string;
}

/** Aviso a quien dejó su búsqueda y autorizó: llegó algo que coincide. Siempre con enlace de baja. */
export function correoNuevos(o: OpcionesCorreoNuevos): { asunto: string; html: string } {
  const { marca } = o;
  const nombre = primerNombre(o.nombre);
  const varias = o.opciones.length > 1;
  const avisos = `https://${dominioDe(o.config)}/avisos/${encodeURIComponent(o.tokenAviso)}`;
  const titulo = `${nombre ? nombre + ', llegó' : 'Llegó'} algo de lo que buscas`;
  const html = correoBase(marca, {
    titulo,
    preheader: varias ? `${o.opciones.length} inmuebles coinciden con tu búsqueda.` : 'Un inmueble coincide con tu búsqueda.',
    cuerpo: `<p style="margin:0 0 6px">${varias ? 'Estos inmuebles coinciden' : 'Este inmueble coincide'} con lo que nos contaste: <strong>${esc(o.resumen)}</strong>.</p>${tarjetasInmuebles(o.config, marca, o.opciones)}`,
    tema: 'hogar',
    etiqueta: 'Tu búsqueda',
    botones: [],
    despues: `<p style="margin:0;text-align:center;font-size:13px"><a href="${esc(avisos)}" style="color:${marca.principal}">Cambiar cada cuánto te escribimos</a> · <a href="${esc(avisos)}?baja=1" style="color:${marca.principal}">No quiero más avisos</a></p>`,
    motivo: 'Te escribimos porque dejaste tu búsqueda y nos autorizaste a avisarte.',
    modoPruebas: o.modoPruebas,
    destinatarioReal: o.destinatarioReal,
  });
  return { asunto: titulo, html };
}
