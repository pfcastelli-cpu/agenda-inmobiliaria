// En pruebas solo se admite un buzón. Si falta, no se usa el correo del cliente.
export function buzonPruebas(valor: unknown) {
  const correo = typeof valor === 'string' ? valor.trim() : '';
  return /^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(correo) ? correo : '';
}

export function destinoCita(pruebas: boolean, buzon: unknown, real: string, esPrueba: boolean) {
  if (pruebas) return buzonPruebas(buzon);
  return esPrueba ? '' : real;
}
