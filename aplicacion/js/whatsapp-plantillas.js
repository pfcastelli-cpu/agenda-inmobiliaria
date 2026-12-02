// Las plantillas propias aprobadas en Meta (revisadas el 2-dic). El nombre, el idioma y el texto deben coincidir con Meta.
// «despues»: qué pasa cuando se envía → 'ia' (la IA sigue atendiendo la respuesta) o 'persona' (la atiende quien la envió).
export const PLANTILLAS_META = [
  { nombre: 'actualizacion_consulta_inmueble', idioma: 'es_CO', despues: 'ia', texto: 'Hola, te escribimos de Patrimonios Inmobiliarios para responder a tu consulta. Ya encontramos en nuestro sistema el inmueble por el que nos preguntaste. Si todavía quieres recibir la información de ese inmueble, responde a este mensaje y te la compartimos.' },
  { nombre: 'coordinar_reparacion_locativa', idioma: 'es_CO', despues: 'persona', texto: 'Hola, te escribimos de Patrimonios Inmobiliarios por la reparación locativa que reportaste. ¿Qué días y en qué horario podrías recibir al técnico? Con tu respuesta podremos coordinar la visita.' },
  { nombre: 'verificar_reparacion_locativa', idioma: 'es_CO', despues: 'persona', texto: 'Hola, te escribimos de Patrimonios Inmobiliarios para hacer seguimiento a la reparación locativa que reportaste. ¿El problema quedó resuelto o sigue pendiente algún detalle? Cuéntanos por este medio.' },
  { nombre: 'confirmar_entrega_inmueble', idioma: 'es_CO', despues: 'persona', texto: 'Hola, te escribimos de Patrimonios Inmobiliarios para dar seguimiento al trámite de terminación de tu contrato de arrendamiento. ¿Puedes confirmarnos si realizarás la entrega del inmueble y qué fecha tienes prevista? Así podemos coordinar la entrega de llaves.' },
  { nombre: 'bienvenida_propietario_inmueble', idioma: 'es_CO', despues: 'ia', texto: 'Hola, te saluda el equipo de Patrimonios Inmobiliarios. Nos gustaría conocer tu inmueble y contarte cómo podemos ayudarte a arrendarlo o venderlo. ¿Te interesa que un asesor te contacte por este medio?' },
];

// Agrega las que falten y corrige idioma y texto de las que ya estén con el mismo nombre.
export function conPlantillasMeta(actuales) {
  const resto = (actuales || []).filter((p) => !PLANTILLAS_META.some((m) => m.nombre === p.nombre));
  return [...resto, ...PLANTILLAS_META.map((m) => ({ ...m, despues: (actuales || []).find((p) => p.nombre === m.nombre)?.despues || m.despues }))];
}
