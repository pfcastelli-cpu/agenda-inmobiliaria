// Datos del cliente que vienen dentro de un evento de calendario (importador .ics). Lógica pura, sin DOM ni base.
// Formato de las reservas: «Booked by / nombre / correo / celular» y «Código inmueble / número». Si no está ese bloque,
// se usan los invitados del evento que no sean del equipo. Misma lectura que sincronizacion/importar-calendar-y-bot.gs.

const CORREO = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const DOMINIOS_PUBLICOS = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'live.com', 'yahoo.com', 'yahoo.es', 'icloud.com', 'me.com', 'msn.com']);

export function textoPlano(html) {
  return String(html ?? '')
    .replace(/<\s*(br|\/p|\/div|\/li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&amp;/gi, '&')
    .replace(/\r/g, '');
}

function celularDe(linea) {
  const candidato = (String(linea).match(/\+?\d[\d\s().-]{5,}\d/) || [])[0] || '';
  const digitos = candidato.replace(/\D/g, '');
  return digitos.length >= 7 && digitos.length <= 15 ? candidato.replace(/[^\d+]/g, '') : '';
}

/** Correos y dominios que son del equipo: nunca se toman como correo del cliente. */
export function equipoDe(correos) {
  const lista = correos.flatMap((c) => String(c ?? '').split(/[;,]/)).map((c) => c.trim().toLowerCase()).filter((c) => CORREO.test(c));
  return { correos: new Set(lista), dominios: new Set(lista.map((c) => c.split('@')[1]).filter((d) => !DOMINIOS_PUBLICOS.has(d))) };
}

const esDelEquipo = (correo, equipo) => equipo.correos.has(correo) || equipo.dominios.has(correo.split('@')[1]) || /(calendar\.google\.com|\.calendar\.google\.com)$/.test(correo);

export function contactoDeEvento({ descripcion = '', correos = [] } = {}, equipo = equipoDe([])) {
  const lineas = textoPlano(descripcion).split('\n').map((s) => s.trim()).filter(Boolean);
  const out = { nombre: '', email: '', telefono: '', inmueble: null, direccion: '' };

  const i = lineas.findIndex((l) => /^(booked by|reservad[oa] por)\s*:?$/i.test(l));
  if (i >= 0) {
    for (const l of lineas.slice(i + 1, i + 6)) {
      if (/^(c(ó|o)digo|n(ú|u)mero\s+de)\s+inmueble|^#/i.test(l)) break;
      const correo = (l.match(CORREO) || [])[0];
      if (correo) { out.email ||= correo.toLowerCase(); continue; }
      const cel = celularDe(l);
      if (cel && !/[a-záéíóúñ]{4,}/i.test(l)) { out.telefono ||= cel; continue; }
      if (!out.nombre && !out.email) out.nombre = l;
    }
  }

  if (!out.email) {
    const externos = [...new Set(correos.map((c) => String(c).toLowerCase()))].filter((c) => CORREO.test(c) && !esDelEquipo(c, equipo));
    if (externos.length === 1) out.email = externos[0]; // con varios no se adivina cuál es el cliente
  }

  // Sin bloque de reserva: solo un celular colombiano, y nunca el de la línea del asesor ni uno metido en un enlace.
  if (!out.telefono) {
    const cel = lineas.filter((l) => !/asesor|https?:|wa\.me/i.test(l))
      .map((l) => (l.match(/(?:^|[^\d])((?:\+?57[\s-]?)?3\d{2}[\s-]?\d{3}[\s-]?\d{4})(?!\d)/) || [])[1]).find(Boolean);
    if (cel) out.telefono = cel.replace(/[^\d+]/g, '');
  }

  const j = lineas.findIndex((l) => /^(c(ó|o)digo|n(ú|u)mero\s+de)\s+inmueble/i.test(l));
  if (j >= 0) {
    const resto = lineas[j].replace(/^(c(ó|o)digo|n(ú|u)mero\s+de)\s+inmueble(\s*\([^)]*\))?\s*:?/i, '');
    const n = [resto, lineas[j + 1] || ''].map((s) => (s.match(/(?:^|[^\d])(\d{1,5})(?!\d)/) || [])[1]).find(Boolean);
    if (n) out.inmueble = Number(n);
  }
  const d = lineas.map((l) => (l.match(/direcci(?:ó|o)n:\s*(.+)/i) || [])[1]).find(Boolean);
  if (d) out.direccion = d.trim();
  return out;
}

/** Los dos identificadores con los que una cita del calendario puede estar ya guardada (importador .ics o script). */
export const idsDeEvento = (uid) => ['ics:' + uid, String(uid)];
