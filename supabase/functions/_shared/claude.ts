// Ajustes comunes de las llamadas a Claude. Módulo puro (sin red).
// Haiku 5.5 razona por defecto y ese razonamiento gasta el mismo max_tokens de la respuesta: con límites cortos el texto
// sale cortado o vacío. En estas tareas breves se apaga; los demás modelos no aceptan apagarlo y se dejan como vienen.
export const sinRazonar = (modelo: string) => (/haiku/i.test(modelo || '') ? { thinking: { type: 'disabled' } } : {});

// El texto puede no estar en el primer bloque (antes puede venir el de razonamiento).
// deno-lint-ignore no-explicit-any
export const textoClaude = (cuerpo: any): string =>
  // deno-lint-ignore no-explicit-any
  (cuerpo?.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
