import test from 'node:test';
import assert from 'node:assert/strict';
import { filaLista, filaDetalle, huella, porcentajeDeEtiqueta, sincronizar, SinPermisoSedi } from '../supabase/functions/_shared/sedi-sync.ts';

const EMP = '61485327-cee6-42b1-a7a5-12204175c307';
const cred = { servidor: 'sedi.prueba', ClientID: 'c', IntegracionID: 'i', SucursalID: 's', Usuario: 'u@x.co' };

test('porcentaje de la etiqueta con coma decimal', () => {
  assert.equal(porcentajeDeEtiqueta('COMISIÓN PLATINUM (10,9%)'), 10.9);
  assert.equal(porcentajeDeEtiqueta('COMISIÓN ESTANDAR (8%)'), 8);
  assert.equal(porcentajeDeEtiqueta(null), null);
});

test('la huella cambia solo cuando cambia el listado', () => {
  assert.equal(huella([1, 'a', null]), huella([1, 'a', null]));
  assert.notEqual(huella([1, 'a', null]), huella([1, 'b', null]));
});

test('filaLista une listado y publicaciones y no trae datos personales', () => {
  const g = { InmuebleID: 3886, Consecutivo: 254, EstadoInmueble: 'Libre', Activo: true, InmuebleEnCRM: true, CantidadFotos: 30, TipoOfertaNombre: 'Arriendo', Direccion: 'CL 1', ValorCanon: 1479500, PropietarioNombreCompleto: 'NO DEBE PASAR', CopropiedadNombreCompleto: 'NO DEBE PASAR' };
  const p = { InmuebleID: 3886, EstadoInmuebleNombre: 'Disponible', FincaRaiz: '194757869', MetroCuadrado: '507-M7292675', CienCuadras: '155650-254', FechaPublicacion: '2026-12-18T10:28:45.403', NombreCompleto: 'NO DEBE PASAR', Celular: '3000000000' };
  const f = filaLista(EMP, g, p, '2026-12-19T00:00:00.000Z');
  assert.equal(f.consecutivo, 254);
  assert.equal(f.estado_inmueble, 'Libre');
  assert.equal(f.estado_crm, 'Disponible');
  assert.equal(f.cod_fincaraiz, '194757869');
  assert.equal(f.en_publicaciones, true);
  assert.equal(f.fecha_publicacion, '2026-12-18T15:28:45.403Z'); // hora de Bogotá → UTC
  assert.ok(!JSON.stringify(f).includes('NO DEBE PASAR') && !JSON.stringify(f).includes('3000000000'));
  // Segundo código de Ciencuadras (número interno): se guarda pero no cambia la huella del listado.
  const conId = filaLista(EMP, g, { ...p, CienCuadrasPropertyID: 3197036 }, '2026-12-19T00:00:00.000Z');
  assert.equal(conId.cod_ciencuadras, '155650-254');
  assert.equal(conId.cod_ciencuadras_id, '3197036');
  assert.equal(f.cod_ciencuadras_id, null);
  assert.equal(conId.huella_lista, f.huella_lista);
  const sin = filaLista(EMP, g, undefined, 'x');
  assert.equal(sin.en_publicaciones, false);
  assert.equal(sin.estado_crm, null);
  assert.notEqual(f.huella_lista, sin.huella_lista);
});

test('filaDetalle traduce a texto y descarta propietarios, bancos y exarrendatarios', () => {
  const d = {
    InmuebleID: 3886, Consecutivo: 254, UsoInmuebleNombre: 'Residencial', PaisNombre: 'COLOMBIA', Latitud: 4.75, Longitud: -74.09,
    AsesorCaptacion: null, AsesorComercializacion: 'LUIS X', CanonTarifaComisionNombre: 'COMISIÓN ESTANDAR (8%)', CanonTarifaComisionPorcentaje: 8,
    AdministracionTarifaComisionNombre: 'COMISIÓN P.H (8%)', VentaTarifaComisionNombre: null,
    TieneAdministracion: true, AdmonIncluida: false, ValorAdministracionFecha1: 220500, ValorAdministracionFecha2: 245000, AdministracionFecha1: 10,
    InmueblesPropietarios: [{ NombreCompleto: 'NO DEBE PASAR' }], Copropiedad: { NumeroCuentaBancaria: '123' }, InmueblesExArrendatarios: [{ Email: 'a@b.c' }],
  };
  const f = filaDetalle(EMP, d, 'x');
  assert.equal(f.uso_inmueble, 'Residencial');
  assert.equal(f.asesor_captacion, null);
  assert.equal(f.asesor_comercializacion, 'LUIS X');
  assert.equal(f.canon_tarifa_pct, 8);
  assert.equal(f.valor_admin_1, 220500);
  assert.equal(f.dias_admin_1, 10);
  assert.equal(f.venta_tarifa_pct, null);
  const s = JSON.stringify(f);
  assert.ok(!s.includes('NO DEBE PASAR') && !s.includes('123') && !s.includes('a@b.c'));
});

// Base simulada mínima: solo lo que usa sincronizar().
function baseSimulada(existentes = []) {
  const subidas = []; const actualizaciones = [];
  const tabla = {
    select: () => ({ eq: () => ({ limit: async () => ({ data: existentes, error: null }) }) }),
    upsert: async (filas) => { subidas.push(...[].concat(filas)); return { error: null }; },
    update: (v) => ({ eq: () => ({ in: async (_c, ids) => { actualizaciones.push({ v, ids }); return { error: null }; } }) }),
  };
  return { admin: { from: () => tabla }, subidas, actualizaciones };
}

function sediSimulado({ generales, publicaciones, detalles = {}, permisoDetalle = true }) {
  const llamadas = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url); const cuerpo = JSON.parse(init.body); llamadas.push({ u, cuerpo });
    if (u.includes('/Login/')) return new Response(JSON.stringify({ AccessToken: 'jwt', Token: 'guid' }), { status: 200 });
    if (u.includes('InmueblesConsultar')) return new Response(JSON.stringify({ total: generales.length, rows: generales.map((g) => ({ ...g, TotalRows: generales.length })) }), { status: 200 });
    if (u.includes('Publicaciones')) return new Response(JSON.stringify({ total: publicaciones.length, rows: publicaciones.map((g) => ({ ...g, TotalRows: publicaciones.length })) }), { status: 200 });
    if (u.includes('Detallado')) {
      if (!permisoDetalle) return new Response('{}', { status: 405 });
      const d = detalles[cuerpo.InmuebleID]; return new Response(JSON.stringify({ data: d }), { status: d ? 200 : 404 });
    }
    return new Response('{}', { status: 404 });
  };
  return llamadas;
}

test('sincronizar: sube el listado, pide detalle de nuevos y cambiados y marca no vistos', async () => {
  const generales = [{ InmuebleID: 1, Consecutivo: 10, EstadoInmueble: 'Libre', Activo: true }, { InmuebleID: 2, Consecutivo: 11, EstadoInmueble: 'Arrendado', Activo: true }];
  const f1 = filaLista(EMP, generales[0], undefined, 'x'); // igual al previo → no cambia
  const existentes = [
    { inmueble_id: 1, huella_lista: f1.huella_lista, detalle_en: '2026-12-18T00:00:00Z' },
    { inmueble_id: 99, huella_lista: 'z', detalle_en: '2026-12-01T00:00:00Z' }, // ya no aparece en SEDI
  ];
  const { admin, subidas, actualizaciones } = baseSimulada(existentes);
  const ll = sediSimulado({ generales, publicaciones: [], detalles: { 2: { InmuebleID: 2, Consecutivo: 11, UsoInmuebleNombre: 'Comercial' } } });
  const r = await sincronizar(admin, EMP, cred, { limiteDetalle: 1 });
  assert.equal(r.listado, 2);
  assert.equal(r.nuevos, 1);
  assert.equal(r.cambiados, 0);
  assert.equal(r.no_vistos, 1);
  assert.deepEqual(actualizaciones[0].ids, [99]);
  assert.equal(r.detalle_pedidos, 1);
  assert.equal(r.detalle_ok, 1);
  assert.ok(subidas.some((s) => s.uso_inmueble === 'Comercial' && s.inmueble_id === 2)); // el nuevo va primero
  assert.equal(ll.filter((x) => x.u.includes('/Login/')).length, 1); // un token por corrida
});

test('sincronizar: un listado vacío no marca nada como no visto', async () => {
  const { admin, actualizaciones } = baseSimulada([{ inmueble_id: 5, huella_lista: 'a', detalle_en: null }]);
  sediSimulado({ generales: [], publicaciones: [] });
  await assert.rejects(() => sincronizar(admin, EMP, cred), /sedi_listado_vacio/);
  assert.equal(actualizaciones.length, 0);
});

test('sincronizar: si SEDI no autoriza el detalle, avisa con SinPermisoSedi', async () => {
  const { admin } = baseSimulada([]);
  sediSimulado({ generales: [{ InmuebleID: 1, Consecutivo: 1 }], publicaciones: [], permisoDetalle: false });
  await assert.rejects(() => sincronizar(admin, EMP, cred), (e) => e instanceof SinPermisoSedi);
});
