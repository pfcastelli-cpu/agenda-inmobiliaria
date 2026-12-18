import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {suscripcion,alarmaAsesor,celularAsesor,parametrosAviso} from '../supabase/functions/_shared/agenda-asesor.ts';
import {botonCorreo} from '../supabase/functions/_shared/plantilla-correo.ts';

test('suscripción privada, botón aceptado por correo y aviso de 30 minutos',()=>{
  const token='a'.repeat(32);
  const cal=suscripcion('https://ejemplo.test',token);
  assert.match(botonCorreo({},cal.boton),/href="webcal:\/\/ejemplo.test\/functions\/v1\/calendario-ics/);
  assert.equal(suscripcion('https://ejemplo.test','invalido'),null);
  assert.ok(alarmaAsesor.includes('TRIGGER:-PT30M'));
  assert.equal(celularAsesor('+57 300 000 0000'),'573000000000');
  assert.equal(celularAsesor('casa 3000000000'),null);
  assert.deepEqual(parametrosAviso('cambio','2027-01-01','11:00:00','2026-12-31T13:00:00'),
    ['Cambio de horario','31/12/2026 a las 13:00 → 01/01/2027 a las 11:00']);
});

test('cola sin envíos reales, modos de prueba, alta, cambio, reasignación y cancelación',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const empresa="'10000000-0000-4000-8000-000000000000'";
  const asesor="'20000000-0000-4000-8000-000000000000'";
  const otro="'30000000-0000-4000-8000-000000000000'";
  // Reloj fijo solo en la copia de ensayo.
  const fuente=readFileSync(new URL('../sql/146-avisos-asesores.sql',import.meta.url),'utf8');
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create table agenda_empresas(id uuid primary key);insert into agenda_empresas values(${empresa});
    create table agenda_asesores(id uuid primary key);insert into agenda_asesores values(${asesor}),(${otro});
    create table agenda_configuracion(empresa_id uuid,correo_modo_pruebas boolean);
    insert into agenda_configuracion values(${empresa},true);
    create table agenda_whatsapp_config(empresa_id uuid,modo text);
    insert into agenda_whatsapp_config values(${empresa},'pruebas');
    create table agenda_citas(id uuid primary key default gen_random_uuid(),empresa_id uuid default ${empresa},
      asesor_id uuid default ${asesor},fecha date,hora_inicio time default '13:00',hora_fin time default '14:00',
      estado text default 'confirmada',es_prueba boolean default false);`);
  const sql=fuente.replaceAll("now() at time zone 'America/Bogota'","timestamp '2027-01-05 08:00'");
  await db.exec(sql);await db.exec(sql);
  const pendientes=async()=> (await db.query("select tipo from agenda_avisos_asesor where estado='pendiente' order by tipo")).rows.map(x=>x.tipo);
  const hoy="insert into agenda_citas(fecha) values('2027-01-05');";
  await db.exec("update agenda_whatsapp_config set plantilla_avisos_asesor='ejemplo';"+hoy);
  await db.exec("update agenda_whatsapp_config set modo='nuevo';"+hoy);
  await db.exec("update agenda_configuracion set correo_modo_pruebas=false;insert into agenda_citas(fecha,es_prueba) values('2027-01-05',true),('2027-01-06',false);");
  assert.deepEqual(await pendientes(),[]);
  await db.exec(hoy);
  assert.deepEqual(await pendientes(),['nueva']);
  await db.exec("update agenda_citas set hora_inicio='12:30' where fecha='2027-01-06'");
  assert.deepEqual(await pendientes(),['cambio','nueva']);
  await db.exec("update agenda_citas set hora_inicio=hora_inicio");
  assert.deepEqual(await pendientes(),['cambio','nueva']);
  await db.exec("update agenda_citas set asesor_id="+otro+" where fecha='2027-01-06'");
  assert.deepEqual(await pendientes(),['asignada','nueva','retirada']);
  await db.exec("update agenda_citas set estado='cancelada' where fecha='2027-01-06'");
  assert.deepEqual(await pendientes(),['cancelada','nueva','retirada']);
});
