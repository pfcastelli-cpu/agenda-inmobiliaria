import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { crearBase,empresa,otra } from './base.mjs';

test('informe separa visitas de personas, omite canceladas y evita sumar Calendar dos veces',async t=>{
  const db=await crearBase();
  t.after(()=>db.close());
  await db.exec(`
    create function agenda_tiene_permiso(uuid,text) returns boolean language sql as $$ select true $$;
    create table agenda_inmuebles(id uuid,empresa_id uuid,numero_inmueble int,ciudad text,tipo_oferta text,tipo_inmueble text,valor_canon int,valor_venta int,creado_en timestamptz default now(),disponible boolean default true);
    insert into agenda_inmuebles(id,empresa_id,numero_inmueble) values ('${otra}','${empresa}',1);
    alter table agenda_citas add column inmueble_id uuid default '${otra}',add column es_prueba boolean default false,add column cliente_email text,add column cliente_telefono text,add column token_cliente uuid default gen_random_uuid(),add column evento_calendar_id text;
    create table agenda_citas_calendar(empresa_id uuid,numero_inmueble int,inicio timestamptz,cliente_huella text,estado text,evento_id text);
    create table agenda_intereses_bot(empresa_id uuid,numero_inmueble int,fecha timestamptz,contacto_huella text);
    insert into agenda_citas(empresa_id,fecha,estado,cliente_email,cliente_telefono,evento_calendar_id)
      select '${empresa}',current_date,'confirmada',correo,tel,evento from (values
      (' A@example.test ','','1'),('a@example.test','','2'),('','+57 300 000 0000','3'),(null,'3000000000','4'),('','','5'),('','','6')) x(correo,tel,evento);
    insert into agenda_citas(empresa_id,fecha,estado,es_prueba) values ('${empresa}',current_date,'cancelada',false),('${empresa}',current_date,'confirmada',true),('${otra}',current_date,'confirmada',false);
    insert into agenda_citas_calendar values ('${empresa}',1,now(),'duplicada','activa','1'),('${empresa}',1,now(),'${createHash('sha256').update(empresa+'|a@example.test').digest('hex').slice(0,24)}','activa','7');
  `);
  await db.exec(readFileSync(new URL('../sql/148-personas-distintas-visitas.sql',import.meta.url),'utf8'));
  const {rows:[{informe:[fila]}]}=await db.query('select agenda_salud_inmuebles($1) informe',[empresa]);
  assert.equal(fila.visitas,7);
  assert.equal(fila.personas_visitas,4);
  assert.doesNotMatch(JSON.stringify(fila),/@|3000000000/);
});

test('un aviso de cruce se reintenta si faltaba destinatario o falló el envío',()=>{
  let entregas=0;
  const propiedades={};
  const ctx=vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>propiedades[k],setProperty:(k,v)=>propiedades[k]=v})},
    Logger:{log(){}},MailApp:{sendEmail:()=>{throw Error('cuota')}}
  });
  vm.runInContext(readFileSync(new URL('../sincronizacion/puente-calendar.gs',import.meta.url),'utf8'),ctx);
  ctx.avisarFallos_(['cruce']);
  propiedades.AVISO_CORREO='prueba@example.test';
  assert.throws(()=>ctx.avisarFallos_(['cruce']),/cuota/);
  ctx.MailApp.sendEmail=()=>entregas++;
  ctx.avisarFallos_(['cruce']);
  ctx.avisarFallos_(['cruce']);
  assert.equal(entregas,1);
});
