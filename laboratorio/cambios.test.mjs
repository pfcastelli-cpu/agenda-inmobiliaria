import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Base efímera en memoria: prueba el SQL 149 (cambios de publicación) sin tocar Supabase.
const sql149 = readFileSync(new URL('../sql/149-cambios-publicacion.sql', import.meta.url), 'utf8').replaceAll('\r', '');
const sql150 = readFileSync(new URL('../sql/150-aviso-automatico-cambios.sql', import.meta.url), 'utf8').replaceAll('\r', '').split('select cron.schedule')[0];
const EMP = '11111111-1111-4111-8111-111111111111';

async function base() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.role() returns text language sql as $$ select current_setting('test.rol', true) $$;
    create function public.agenda_gestiona_casos(uuid) returns boolean language sql as $$ select coalesce(current_setting('test.gestiona', true), '') = '1' $$;
    create table agenda_inmuebles(id uuid primary key default gen_random_uuid(), empresa_id uuid, numero_inmueble int,
      codigo_fincaraiz text, codigo_metrocuadrado text, codigo_ciencuadras text, enlace_ciencuadras text);
    insert into agenda_inmuebles(empresa_id, numero_inmueble, codigo_fincaraiz, codigo_metrocuadrado, codigo_ciencuadras)
      values ('${EMP}', 691, '194331619', '507-M7100374', '155650-691');
  `);
  await db.exec(sql149);
  await db.exec(sql150);
  return db;
}
const como = (db, { rol = 'authenticated', gestiona = false } = {}) =>
  db.query(`select set_config('test.rol', $1, false), set_config('test.gestiona', $2, false)`, [rol, gestiona ? '1' : '0']);
const falla = async (promesa, texto) => {
  await assert.rejects(promesa, (e) => (texto.test(e.message) ? true : assert.fail('Mensaje inesperado: ' + e.message)));
};
const crear = (db, tipo = 'descripcion', contacto = 'luz@ejemplo.com') =>
  db.query(`select public.agenda_cambio_crear($1,691,'correo',$2,'{}'::jsonb,'Cerca de parques',null,'correo',$3,$3) as id`, [EMP, tipo, contacto]);

test('la huella no depende de mayúsculas, espacios ni prefijo 57', async () => {
  const db = await base();
  const h = async (t, v) => (await db.query(`select public.agenda_huella_contacto($1,$2,$3) as h`, [EMP, t, v])).rows[0].h;
  assert.equal(await h('correo', ' Luz@Ejemplo.COM '), await h('correo', 'luz@ejemplo.com'));
  assert.equal(await h('celular', '+57 300 123 4567'), await h('celular', '3001234567'));
  assert.equal(await h('celular', 'abc'), null);
});

test('contacto verificado + descripción: se aprueba sola y deja los 4 portales pendientes', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  await db.query(`select public.agenda_propietario_contacto_guardar($1,691,'correo','Luz@Ejemplo.com')`, [EMP]);
  const { id } = (await crear(db)).rows[0];
  const c = (await db.query(`select estado, auto_aprobada, verificado, requiere_validacion from agenda_cambios_publicacion where id=$1`, [id])).rows[0];
  assert.deepEqual(c, { estado: 'aprobada', auto_aprobada: true, verificado: true, requiere_validacion: false });
  const portales = (await db.query(`select portal, codigo, estado from agenda_cambios_publicacion_portales where cambio_id=$1 order by portal`, [id])).rows;
  assert.deepEqual(portales.map((p) => p.portal), ['ciencuadras', 'fincaraiz', 'metrocuadrado', 'patrimonios']);
  assert.ok(portales.every((p) => p.estado === 'pendiente'));
});

test('quien no es un contacto del propietario nunca se aprueba solo', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  const { id } = (await crear(db, 'descripcion', 'otra@persona.com')).rows[0];
  const c = (await db.query(`select estado, verificado from agenda_cambios_publicacion where id=$1`, [id])).rows[0];
  assert.deepEqual(c, { estado: 'recibida', verificado: false });
  await falla(db.query(`select public.agenda_cambio_decidir($1,true)`, [id]), /Primero verifica/);
  const ok = await db.query(`select public.agenda_cambio_decidir($1,true,'Llamé al propietario',true) as e`, [id]);
  assert.equal(ok.rows[0].e, 'aprobada');
});

test('precio, aunque venga del propietario verificado, lo valida una persona', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  await db.query(`select public.agenda_propietario_contacto_guardar($1,691,'correo','luz@ejemplo.com')`, [EMP]);
  const { id } = (await crear(db, 'precio')).rows[0];
  const c = (await db.query(`select estado, auto_aprobada from agenda_cambios_publicacion where id=$1`, [id])).rows[0];
  assert.deepEqual(c, { estado: 'por_validar', auto_aprobada: false });
});

test('sin permiso no se crea ni se decide; inmueble inexistente falla', async () => {
  const db = await base();
  await como(db, { gestiona: false });
  await falla(crear(db), /No tienes permiso/);
  await como(db, { gestiona: true });
  await falla(db.query(`select public.agenda_cambio_crear($1,9999,'correo','descripcion')`, [EMP]), /no existe/);
  const { id } = (await crear(db)).rows[0];
  await como(db, { gestiona: false });
  await falla(db.query(`select public.agenda_cambio_decidir($1,false)`, [id]), /No tienes permiso/);
});

test('el avance solo lo hace el servicio, con transiciones válidas y sin avisar con portales pendientes', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  await db.query(`select public.agenda_propietario_contacto_guardar($1,691,'correo','luz@ejemplo.com')`, [EMP]);
  const { id } = (await crear(db)).rows[0];
  const avanzar = (estado, detalle = null) => db.query(`select public.agenda_cambio_avanzar($1,$2,$3)`, [id, estado, detalle]);

  await falla(avanzar('en_proceso'), /Solo el servicio/);          // una persona no puede
  await como(db, { rol: 'service_role' });
  await falla(avanzar('verificada'), /Transición no permitida/);   // saltarse pasos
  await avanzar('en_proceso');
  await avanzar('guardada_en_sedi');
  await avanzar('esperando_portales');
  await falla(avanzar('verificada'), /portales sin verificar/);     // portales pendientes

  const portal = (p, estado) => db.query(`select public.agenda_cambio_portal($1,$2,$3)`, [id, p, estado]);
  await portal('patrimonios', 'verificado'); await portal('fincaraiz', 'verificado'); await portal('ciencuadras', 'verificado');
  await portal('metrocuadrado', 'desactualizado');
  await falla(avanzar('verificada'), /portales sin verificar/);     // uno desactualizado
  await portal('metrocuadrado', 'verificado');
  await avanzar('verificada');
  await avanzar('notificada');
  const c = (await db.query(`select estado, propietario_avisado_en, sedi_guardado_en from agenda_cambios_publicacion where id=$1`, [id])).rows[0];
  assert.equal(c.estado, 'notificada');
  assert.ok(c.propietario_avisado_en && c.sedi_guardado_en);
  const ev = (await db.query(`select evento from agenda_cambios_publicacion_eventos where cambio_id=$1 order by creado_en, evento`, [id])).rows.map((r) => r.evento);
  assert.ok(ev.includes('creada') && ev.includes('notificada'));
});

test('una persona solo puede marcar «no aplica» con motivo', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  const { id } = (await crear(db)).rows[0];
  await falla(db.query(`select public.agenda_cambio_portal($1,'metrocuadrado','verificado')`, [id]), /No tienes permiso/);
  await falla(db.query(`select public.agenda_cambio_portal($1,'metrocuadrado','no_aplica')`, [id]), /motivo/);
  const r = await db.query(`select public.agenda_cambio_portal($1,'metrocuadrado','no_aplica',null,null,'Portal sin edición')`, [id]);
  assert.equal(r.rows[0].agenda_cambio_portal, true);
});

test('150: no se confirma ni se avisa si ningún anuncio está verificado (todo «no aplica»)', async () => {
  const db = await base();
  await como(db, { gestiona: true });
  await db.query(`select public.agenda_propietario_contacto_guardar($1,691,'correo','luz@ejemplo.com')`, [EMP]);
  const { id } = (await crear(db)).rows[0];
  await como(db, { rol: 'service_role' });
  for (const e of ['en_proceso', 'guardada_en_sedi', 'esperando_portales']) await db.query(`select public.agenda_cambio_avanzar($1,$2)`, [id, e]);
  for (const p of ['patrimonios', 'fincaraiz', 'metrocuadrado', 'ciencuadras']) await db.query(`select public.agenda_cambio_portal($1,$2,'no_aplica',null,null,'sin publicar')`, [id, p]);
  await falla(db.query(`select public.agenda_cambio_avanzar($1,'verificada')`, [id]), /Ningún anuncio está verificado/);
  await db.query(`select public.agenda_cambio_portal($1,'fincaraiz','verificado','194331619','https://www.fincaraiz.com.co/x')`, [id]);
  const r = await db.query(`select public.agenda_cambio_avanzar($1,'verificada') as e`, [id]);
  assert.equal(r.rows[0].e, 'verificada');
});
