// ¿Un anuncio sigue publicado en el portal? Reglas comprobadas el 2026-12-02 con anuncios reales:
//   Metrocuadrado: responde 200 siempre; retirado → título «Error 404 - Detalle - <código>»; publicado → título con el código.
//   Fincaraíz: retirado → redirige a un listado con «addeletedid=<código>» (inexistente → portada); publicado → …/<código>.
//   Ciencuadras: solo cuenta el número del final del enlace. Publicado → título «Inmueble en …»; retirado o inexistente →
//   página genérica titulada «Ciencuadras» (se lee dos veces antes de darlo por retirado). No se arma desde nuestro código.
// Ante cualquier duda (bloqueo, error, página distinta) es «sin_comprobar»: nunca se afirma que se retiró sin señal clara.
// Solo se visitan los tres portales, por https, revisando cada redirección.

export type EstadoAnuncio = 'publicado' | 'retirado' | 'sin_comprobar';

const DOMINIOS: Record<string, string> = { 'metrocuadrado.com': 'metrocuadrado', 'fincaraiz.com.co': 'fincaraiz', 'ciencuadras.com': 'ciencuadras' };

/** Portal al que pertenece un enlace permitido, o '' si no es de uno de los tres portales. */
export function portalDe(url: unknown): string {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password || u.port) return '';
    return DOMINIOS[u.hostname.toLowerCase().replace(/^www\./, '')] || '';
  } catch { return ''; }
}

/** El enlace del anuncio: el que trajo el lead si es del portal; si no, el que se puede armar con el código. */
export function urlAnuncio(portal: string, codigo: unknown, url?: unknown): string {
  if (portalDe(url) === portal) return String(url).replace(/^http:/i, 'https:');
  const c = String(codigo ?? '').trim();
  if (portal === 'fincaraiz' && /^\d{6,12}$/.test(c)) return `https://www.fincaraiz.com.co/inmueble/apartamento-en-arriendo/${c}`;
  if (portal === 'metrocuadrado' && /^\d{1,6}-M\d{4,10}$/i.test(c)) return `https://www.metrocuadrado.com/inmueble/arriendo-apartamento/${c}`;
  return '';
}

const codigoEnUrl = (url: string) => (new URL(url).pathname.replace(/\/+$/, '').match(/(\d{1,6}-M\d{4,10}|\d{6,12})$/i) || [])[1] || '';

export function veredicto(portal: string, codigo: string, status: number, urlFinal: string, html: string): EstadoAnuncio {
  if (status === 404 || status === 410) return portal === 'ciencuadras' ? 'sin_comprobar' : 'retirado';
  if (status !== 200) return 'sin_comprobar';
  if (portal === 'metrocuadrado') {
    const titulo = (html.match(/<title[^>]*>([^<]*)/i)?.[1] || '').trim();
    if (/^error 404\b/i.test(titulo)) return 'retirado';
    return codigo && titulo.toLowerCase().includes(codigo.toLowerCase()) ? 'publicado' : 'sin_comprobar';
  }
  if (portal === 'fincaraiz') {
    const u = new URL(urlFinal);
    if (u.searchParams.has('addeletedid') || u.pathname === '/') return 'retirado';
    return codigo && u.pathname.replace(/\/+$/, '').endsWith('/' + codigo) ? 'publicado' : 'sin_comprobar';
  }
  if (portal === 'ciencuadras') {
    const titulo = (html.match(/<title[^>]*>([^<]*)/i)?.[1] || '').trim();
    if (!/\/inmueble\/[^/]*-\d{6,12}\/?$/.test(new URL(urlFinal).pathname)) return 'sin_comprobar';
    if (/^inmueble en /i.test(titulo)) return 'publicado';
    return /^ciencuadras$/i.test(titulo) ? 'retirado' : 'sin_comprobar';
  }
  return 'sin_comprobar';
}

async function leer(r: Response, tope = 600_000): Promise<string> {
  if (!r.body) return '';
  const lector = r.body.getReader();
  const deco = new TextDecoder();
  let texto = '', total = 0;
  while (total < tope) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.length;
    texto += deco.decode(value, { stream: true });
    if (/<\/title>/i.test(texto)) break; // el título es lo único que se mira
  }
  await lector.cancel().catch(() => {});
  return texto;
}

export async function revisarAnuncio(portal: string, codigo: unknown, url?: unknown, pedir: typeof fetch = fetch): Promise<EstadoAnuncio> {
  const estado = await mirar(portal, codigo, url, pedir);
  // La página genérica de Ciencuadras podría salir por una falla pasajera: se confirma con una segunda lectura.
  return portal === 'ciencuadras' && estado === 'retirado' ? await mirar(portal, codigo, url, pedir) : estado;
}

async function mirar(portal: string, codigo: unknown, url: unknown, pedir: typeof fetch): Promise<EstadoAnuncio> {
  let actual = urlAnuncio(portal, codigo, url);
  if (!actual) return 'sin_comprobar';
  try {
    const buscado = codigoEnUrl(actual) || String(codigo ?? '').trim();
    const senal = AbortSignal.timeout(12_000);
    for (let salto = 0; salto < 6; salto++) {
      const r = await pedir(actual, { redirect: 'manual', signal: senal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; verificador-de-anuncios)', Accept: 'text/html' } });
      if (r.status >= 300 && r.status < 400) {
        await r.body?.cancel().catch(() => {});
        const destino = new URL(r.headers.get('location') || '', actual).toString().replace(/^http:/i, 'https:');
        if (!r.headers.get('location') || portalDe(destino) !== portal) return 'sin_comprobar';
        actual = destino;
        continue;
      }
      return veredicto(portal, buscado, r.status, actual, r.status === 200 && portal !== 'fincaraiz' ? await leer(r) : '');
    }
  } catch { /* sin red, bloqueo o demora: no se sabe */ }
  return 'sin_comprobar';
}
