// La base entrega máximo 1.000 filas por consulta, aunque se pida un límite mayor: hay que pedirlas por páginas.
/** `consulta` arma la consulta (con un orden estable) cada vez. Devuelve { data, error } como Supabase. */
export async function traerTodo(consulta, tope = 20000) {
  const filas = [];
  for (let desde = 0; desde < tope; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999);
    if (error) return { data: filas, error };
    filas.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return { data: filas, error: null };
}
