export function suscripcion(base: string, token: string) {
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(base) || !/^[a-f0-9]{16,64}$/.test(token)) return null;
  const url = base.replace(/\/$/, '') + '/functions/v1/calendario-ics?t=' + token;
  return { url, boton: { texto: 'Suscribirme a mi calendario', url: url.replace(/^https:/, 'webcal:') } };
}

export const alarmaAsesor = [
  'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', 'DESCRIPTION:Cita en 30 minutos', 'END:VALARM',
];

export function celularAsesor(valor: string | null) {
  const numero = String(valor || '').replace(/[\s().-]/g, '');
  const m = numero.match(/^(?:\+?57)?(3\d{9})$/);
  return m ? '57' + m[1] : null;
}

export function parametrosAviso(tipo: string, fecha: string, hora: string, anterior: string | null) {
  const etiqueta = ({ nueva:'Nueva cita para hoy', cambio:'Cambio de horario', cancelada:'Cita cancelada',
    retirada:'Cita retirada de tu agenda', asignada:'Cita asignada a tu agenda' } as Record<string,string>)[tipo];
  if (!etiqueta) throw new Error('Tipo de aviso desconocido');
  const mostrar = (s: string) => s.slice(0,10).split('-').reverse().join('/') + ' a las ' + s.slice(11,16);
  const actual = mostrar(fecha+' '+hora);
  return [etiqueta, tipo==='cambio' && anterior ? mostrar(anterior)+' → '+actual : actual];
}
