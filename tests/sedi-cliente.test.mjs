import test from 'node:test';
import assert from 'node:assert/strict';
import { compararPortales, consultarSedi, MAX_FILAS, RUTAS } from '../supabase/functions/_shared/sedi.ts';

const cred = { servidor: 'sedi.prueba', ClientID: 'c', IntegracionID: 'i', SucursalID: 's', Usuario: 'u@x.co' };

function simular(respuestaConsulta) {
  const llamadas = [];
  let n = 0;
  globalThis.fetch = async (url, init) => {
    const cuerpo = JSON.parse(init.body);
    llamadas.push({ url: String(url), cuerpo, auth: init.headers?.Authorization });
    if (String(url).includes('/Login/')) { n += 1; return new Response(JSON.stringify({ AccessToken: `jwt${n}`, Token: `guid${n}` }), { status: 200 }); }
    return respuestaConsulta(url, cuerpo);
  };
  return llamadas;
}

test('pide un token nuevo en cada consulta y agrega Token solo a rutas CRM', async () => {
  const ll = simular(() => new Response(JSON.stringify({ total: 1, rows: [{ InmuebleID: 1, FincaRaiz: 'F1' }] }), { status: 200 }));
  await consultarSedi(cred, 'publicaciones');
  await consultarSedi(cred, 'publicaciones');
  const crm = ll.filter((x) => x.url.includes('API_CRM'));
  assert.equal(crm[0].auth, 'Bearer jwt1');
  assert.equal(crm[1].auth, 'Bearer jwt2');
  assert.equal(crm[0].cuerpo.Token, 'guid1');
  await consultarSedi(cred, 'inmuebles');
  const gbi = ll.find((x) => x.url.includes('api_gbi'));
  assert.equal('Token' in gbi.cuerpo, false);
});

test('devuelve solo columnas de la lista blanca (sin datos personales)', async () => {
  simular(() => new Response(JSON.stringify({ rows: [{ InmuebleID: 7, FincaRaiz: 'F9', NombreCompleto: 'Persona', Email: 'a@b.co', Celular: '300', TotalRows: 624 }] }), { status: 200 }));
  const r = await consultarSedi(cred, 'publicaciones');
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.filas[0]).sort(), ['FincaRaiz', 'InmuebleID', 'TotalRows']);
  assert.equal(r.total, 624);
});

test('limita las filas y solo deja pasar filtros conocidos', async () => {
  const ll = simular(() => new Response(JSON.stringify({ rows: [] }), { status: 200 }));
  await consultarSedi(cred, 'publicaciones', { Publicado: true, Hack: 'x' }, 1, 99999);
  const c = ll.find((x) => x.url.includes('API_CRM')).cuerpo;
  assert.equal(c.Rows, MAX_FILAS);
  assert.equal(c.Publicado, true);
  assert.equal('Hack' in c, false);
});

test('distingue falta de permiso (405) de sesión vencida y de error', async () => {
  simular(() => new Response('{}', { status: 405 }));
  assert.deepEqual(await consultarSedi(cred, 'publicaciones'), { ok: false, motivo: 'sin_permiso', http: 405 });
  simular(() => new Response('{}', { status: 401 }));
  assert.equal((await consultarSedi(cred, 'publicaciones')).motivo, 'sesion');
  simular(() => new Response('{}', { status: 500 }));
  assert.equal((await consultarSedi(cred, 'publicaciones')).motivo, 'error');
});

test('rechaza rutas fuera de la lista y no incluye rutas que escriben', async () => {
  await assert.rejects(() => consultarSedi(cred, 'ContactoGuardar'), /ruta_no_permitida/);
  for (const r of Object.values(RUTAS)) assert.match(r.ruta, /Consultar$/);
});

test('cruce de portales: distintos, faltantes, sobrantes y sin inmueble', () => {
  const sedi = [
    { Consecutivo: 1, FincaRaiz: '111', MetroCuadrado: '507-M1', CienCuadras: '' },
    { Consecutivo: 2, FincaRaiz: '222', MetroCuadrado: '', CienCuadras: '155650-2' },
    { Consecutivo: 3, FincaRaiz: '', MetroCuadrado: '', CienCuadras: '' },
    { Consecutivo: 9, FincaRaiz: '999', MetroCuadrado: '', CienCuadras: '' },
  ];
  const agenda = [
    { numero_inmueble: 1, codigo_fincaraiz: '111', codigo_metrocuadrado: '507-m1', codigo_ciencuadras: null },
    { numero_inmueble: 2, codigo_fincaraiz: '999', codigo_metrocuadrado: null, codigo_ciencuadras: null },
    { numero_inmueble: 3, codigo_fincaraiz: 'X3', codigo_metrocuadrado: null, codigo_ciencuadras: null },
    { numero_inmueble: 50, codigo_fincaraiz: null, codigo_metrocuadrado: 'M50', codigo_ciencuadras: null },
  ];
  const r = compararPortales(sedi, agenda);
  assert.deepEqual(r.distintos, [{ numero: 2, portal: 'fincaraiz', sedi: '222', agenda: '999' }]);
  assert.deepEqual(r.faltanEnAgenda, [{ numero: 2, portal: 'ciencuadras', sedi: '155650-2' }]);
  assert.deepEqual(r.soloEnAgenda, [{ numero: 3, portal: 'fincaraiz', agenda: 'X3' }, { numero: 50, portal: 'metrocuadrado', agenda: 'M50' }]);
  assert.deepEqual(r.sinInmuebleEnAgenda, [9]);
});
