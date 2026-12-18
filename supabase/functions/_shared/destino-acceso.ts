// Solo para invitación, recuperación y calendario del equipo. El destinatario
// se obtiene de la cuenta de acceso, nunca de un campo libre de reenvío.
export function destinoAcceso(config: {
  empresa?: {slug?:string} | {slug?:string}[] | null;
  correo_modo_pruebas?:boolean | null;
  correo_pruebas_destino?:string | null;
}, cuenta: string) {
  const empresa = Array.isArray(config.empresa) ? config.empresa[0] : config.empresa;
  const modoPruebas = empresa?.slug !== 'patrimonios' && config.correo_modo_pruebas !== false;
  const destino = (modoPruebas ? config.correo_pruebas_destino : cuenta)?.trim() || '';
  if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(destino)) return null;
  return { destino, modoPruebas };
}
