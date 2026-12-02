// Correo al cliente que escribió por un portal (Ciencuadras, Metrocuadrado, Fincaraíz...).
// Objetivo único: que agende la visita con UN toque. Todo lo demás (WhatsApp, preguntas frecuentes, consignar) es secundario.
// Voz: tuteo claro y cercano, sin presión (manual de marca, jul-2026). Colores y logo salen de marcaCorreo().
import { correoBase, botonCorreo } from './plantilla-correo.ts';
import { enlaceInmueble, type MarcaCorreo } from './marca-correo.ts';
import { escaparContacto } from './contacto-correo.ts';

const esc = escaparContacto;

export interface InmuebleLead {
  numero: number; ciudad?: string | null; barrio?: string | null; localidad?: string | null;
  tipo_inmueble?: string | null; tipo_oferta?: string | null; habitaciones?: number | null; banos?: number | null;
  parqueaderos?: number | null; valor_canon?: number | null; valor_venta?: number | null;
}

const minusculas = new Set(['de', 'del', 'la', 'las', 'los', 'y']);
// «LAURA VELANDIA» → «Laura»: solo el primer nombre, bien escrito.
export function primerNombre(nombre: string | null | undefined): string {
  const p = String(nombre || '').trim().split(/\s+/)[0] || '';
  if (!p || minusculas.has(p.toLowerCase())) return '';
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

const pesos = (n: number) => '$' + Math.round(n).toLocaleString('es-CO');
const limpio = (v: unknown) => String(v ?? '').trim();
const titulo = (v: string) => v.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

export function resumenInmueble(i: InmuebleLead): { titulo: string; lugar: string; detalle: string; precio: string } {
  const venta = limpio(i.tipo_oferta).toLowerCase() === 'venta';
  const tipo = titulo(limpio(i.tipo_inmueble)) || 'Inmueble';
  const ciudad = limpio(i.ciudad).replace(/,?\s*D\.?C\.?$/i, '');
  const lugar = [limpio(i.barrio) && titulo(limpio(i.barrio)), ciudad && titulo(ciudad)].filter(Boolean).join(' · ');
  const det: string[] = [];
  if (i.habitaciones) det.push(`${i.habitaciones} ${i.habitaciones === 1 ? 'habitación' : 'habitaciones'}`);
  if (i.banos) det.push(`${i.banos} ${i.banos === 1 ? 'baño' : 'baños'}`);
  if (i.parqueaderos) det.push(`${i.parqueaderos} ${i.parqueaderos === 1 ? 'parqueadero' : 'parqueaderos'}`);
  const valor = venta ? i.valor_venta : i.valor_canon;
  return {
    titulo: `${tipo} en ${venta ? 'venta' : 'arriendo'}`,
    lugar,
    detalle: det.join(' · '),
    precio: valor ? `${pesos(Number(valor))}${venta ? '' : ' / mes'}` : '',
  };
}

export interface OpcionesCorreoLead {
  // deno-lint-ignore no-explicit-any
  config: any;
  marca: MarcaCorreo;
  nombre: string | null | undefined;
  inmueble: InmuebleLead;
  whatsapp?: string;            // solo dígitos con indicativo, ej. 573001234567
  modoPruebas?: boolean;
  destinatarioReal?: string;
}

export function correoLead(o: OpcionesCorreoLead): { asunto: string; html: string } {
  const { marca, inmueble } = o;
  const nombre = primerNombre(o.nombre);
  const r = resumenInmueble(inmueble);
  const dominio = String(o.config?.dominio_publico || 'citas.patrimonios.co').replace(/[^a-zA-Z0-9.-]/g, '');
  const urlAgendar = `https://${dominio}/inmuebles/${encodeURIComponent(String(inmueble.numero))}`;
  const sitio = marca.contacto.sitioWeb || 'https://patrimonios.co';
  const wa = /^\d{10,15}$/.test(o.whatsapp || '') ? `https://wa.me/${o.whatsapp}?text=${encodeURIComponent(`Hola, escribí por el inmueble ${inmueble.numero}.`)}` : '';
  const verInmueble = enlaceInmueble(o.config, inmueble.numero);

  const tarjeta = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 4px;border:1px solid #e7ebee;border-radius:16px;background:#f7fafa"><tr><td style="padding:16px 18px">
      <div style="font-size:12px;letter-spacing:.5px;text-transform:uppercase;color:#63707a;font-weight:700">Inmueble ${esc(String(inmueble.numero))}</div>
      <div style="font-family:Poppins,Arial,sans-serif;font-size:18px;font-weight:600;color:${marca.principal};margin:4px 0 2px">${esc(r.titulo)}</div>
      ${r.lugar ? `<div style="font-size:14px;color:#4d4d4d">${esc(r.lugar)}</div>` : ''}
      ${r.detalle ? `<div style="font-size:14px;color:#4d4d4d;margin-top:2px">${esc(r.detalle)}</div>` : ''}
      ${r.precio ? `<div style="font-size:17px;font-weight:700;color:${marca.principal};margin-top:8px">${esc(r.precio)}</div>` : ''}
      <div style="margin-top:8px"><a href="${esc(verInmueble)}" style="font-size:13px;color:${marca.principal};text-decoration:underline">Ver fotos y detalles</a></div>
    </td></tr></table>`;

  const pasos = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 0">
      ${['Elige el día y la hora que mejor te queden (toma 1 minuto).', 'Te llega la confirmación a este correo.', 'Un asesor te espera en el inmueble.'].map((t, k) =>
    `<tr><td width="34" valign="top" style="padding:5px 0"><div style="width:24px;height:24px;line-height:24px;border-radius:12px;background:${marca.principal};color:#ffffff;font-size:13px;font-weight:700;text-align:center">${k + 1}</div></td><td style="padding:5px 0;font-size:15px;line-height:1.5;color:#303b45">${t}</td></tr>`).join('')}
    </table>`;

  const cuerpo = `<p style="margin:0 0 6px">Gracias por escribirnos por este inmueble. Elige el día y la hora que te sirvan.</p>${tarjeta}`;

  const sedes = marca.contacto.sedes.map((s) => s.ciudad).filter(Boolean);
  const listaCiudades = sedes.length ? sedes : ['Bogotá', 'Barranquilla', 'Medellín'];
  const ciudades = listaCiudades.join(', ').replace(/, ([^,]*)$/, ' y $1');
  const urlConsignar = marca.consignarUrl + (marca.consignarUrl.includes('?') ? '&' : '?') + 'origen=lead-correo';
  // Pie discreto para propietarios: solo texto y un enlace, sin foto, banda ni botón, para que la cita sea lo único que llama la atención.
  // «Podrías»: el estudio es un estimado, no una tasación ni una promesa de precio.
  const consignar = `<div style="border-top:1px solid #e7ebee;padding-top:16px;text-align:center">
      <div style="font-size:14px;line-height:1.6;color:#4d4d4d">¿También tienes un inmueble para arrendar o vender? Te hacemos un estudio de mercado gratis y sin compromiso, para que sepas por cuánto podrías arrendarlo o venderlo. Atendemos en ${esc(ciudades)}.</div>
      <div style="margin-top:8px"><a href="${esc(urlConsignar)}" style="font-size:14px;font-weight:700;color:${marca.principal};text-decoration:underline">Pedir mi estudio de mercado →</a></div>
      <div style="font-size:12px;color:#63707a;margin-top:6px">Solo te contactamos si lo pides.</div>
    </div>`;

  const ayuda = wa ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;text-align:center;color:#4d4d4d">¿Prefieres hablar con alguien? <a href="${esc(wa)}" style="color:${marca.principal};font-weight:700">Escríbenos por WhatsApp</a>.</p>` : '';

  const html = correoBase(marca, {
    titulo: nombre ? `${nombre}, tú eliges cuándo verlo` : 'Elige cuándo conocerlo',
    preheader: `Elige día y hora para conocer el inmueble ${inmueble.numero}.`,
    cuerpo,
    tema: 'visita',
    etiqueta: `Inmueble ${inmueble.numero}`,
    botones: [{ texto: 'Agendar mi visita', url: urlAgendar, variante: 'principal' }],
    despues: `${pasos}${ayuda}<div style="margin-top:28px">${consignar}</div>`,
    motivo: 'Te escribimos porque pediste información de este inmueble en un portal inmobiliario.',
    modoPruebas: o.modoPruebas,
    destinatarioReal: o.destinatarioReal,
  });
  return { asunto: `${nombre ? nombre + ', agenda' : 'Agenda'} tu visita al inmueble ${inmueble.numero}`, html };
}
