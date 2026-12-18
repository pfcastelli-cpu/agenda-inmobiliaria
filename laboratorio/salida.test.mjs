import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cambioEntrega, motivoEntrega } from '../supabase/functions/_shared/wa-entrega.ts';
import { enviarPlantilla } from '../supabase/functions/_shared/whatsapp.ts';
import { estadoEntrega } from '../aplicacion/js/whatsapp-entrega.js';
import { destinoCita } from '../supabase/functions/_shared/destino-cita.ts';
import { crearApiSoporte } from '../aplicacion/js/soporte-comun/api.js';
import { crearBase,empresa } from './base.mjs';

test('plantilla real del código con transporte simulado, sin envíos externos',async t=>{
  const previo = globalThis.fetch;
  t.after(()=>{globalThis.fetch=previo;delete globalThis.Deno;});
  globalThis.Deno = {env:{get:()=> 'local'}};
  let respuesta={messages:[{id:'ejemplo'}]}, llamadas=0;
  globalThis.fetch=async (_,op)=>{
    llamadas++;
    const cuerpo=JSON.parse(op.body);
    assert.equal(cuerpo.type,'template');
    assert.deepEqual(cuerpo.template,{name:'consulta',language:{code:'es_CO'},components:[]});
    return Response.json(respuesta,{status:respuesta.error?400:200});
  };
  const enviar=()=>enviarPlantilla('ejemplo','573000000000','consulta','es_CO',[]);
  assert.equal((await enviar()).wa_id,'ejemplo');
  respuesta={error:{code:131049}};
  assert.match((await enviar()).error,/131049.*marketing/);
  respuesta={};
  assert.equal((await enviar()).ok,false);
  assert.equal(llamadas,3);
});
test('distingue plazo, límites y errores antiguos sin adjudicar una causa falsa',()=>{
  const fallo=cambioEntrega('enviado','failed',{code:'131049'},true);
  assert.match(fallo.error,/131049.*marketing/);
  assert.doesNotMatch(fallo.error,/24 horas/);
  assert.match(motivoEntrega({code:131047},true),/aunque se usó/);
  assert.match(motivoEntrega({code:131047}),/Usa una plantilla/);
  assert.match(motivoEntrega({code:132000,message:'faltan valores'}),/132000.*faltan valores/);
  assert.match(estadoEntrega({tipo:'template',estado_envio:'fallido',error:'No se entregó: pasaron más de 24 horas'}).error,/no conservó/);
});
test('aceptación, entrega, lectura y avisos repetidos o desordenados',()=>{
  assert.match(estadoEntrega({estado_envio:'enviado'}).etiqueta,/sin confirmar/);
  assert.equal(estadoEntrega(cambioEntrega('enviado','delivered')).etiqueta,'Entregado');
  assert.equal(estadoEntrega(cambioEntrega('entregado','read')).etiqueta,'Leído');
  for (const estado of ['delivered','failed','sent']) assert.equal(cambioEntrega('leido',estado),null);
  assert.equal(cambioEntrega('fallido','failed'),null);
  assert.equal(cambioEntrega('entregado','failed'),null);
});
test('correo de prueba sin buzón válido nunca usa el correo del cliente',()=>{
  const real='cliente@example.test',buzon='prueba@example.test';
  for (const valor of ['',null,undefined,'   ',buzon+','+real,'mal']) assert.equal(destinoCita(true,valor,real,false),'');
  assert.equal(destinoCita(true,buzon,real,false),buzon);
  assert.equal(destinoCita(false,buzon,real,true),'');
  assert.equal(destinoCita(false,buzon,real,false),real);
});
test('la red se recupera en consultas, las escrituras no se duplican',async t=>{
  const previo=globalThis.fetch;
  t.after(()=>{globalThis.fetch=previo;});
  let n=0;
  globalThis.fetch=async()=>{ if (++n%2) throw new TypeError('red');return Response.json([]); };
  const {fetchVigilado}=await import('../aplicacion/js/fallos-cliente.js?red');
  for(const path of ['rest/v1/rpc/agenda_sugerir_horarios','functions/v1/vista-previa-correos']){
    assert.equal((await fetchVigilado('https://ejemplo.test/'+path)).ok,true);
  }
  await assert.rejects(fetchVigilado('https://ejemplo.test/rest/v1/rpc/agenda_reagendar_cita_publica'));
  assert.equal(n,5);
  const api=crearApiSoporte({rpc:async()=>{throw Error('privado')}});
  assert.match((await api.mantenimiento()).error,/conexión/);
});
test('ensayo de alta, cambio, cancelación y reversión en una base efímera',async t=>{
  const db=await crearBase();
  t.after(()=>db.close());
  await db.exec('begin');
  const lunes="(date_trunc('week',current_date)+interval '14 days')::date";
  await db.query("insert into agenda_citas values($1,"+lunes+",'10:00','11:00','confirmada')",[empresa]);
  await db.exec("update agenda_citas set hora_inicio='11:00',hora_fin='12:00'");
  await db.exec("update agenda_citas set estado='cancelada'");
  assert.deepEqual((await db.query('select estado,hora_inicio from agenda_citas')).rows,[{estado:'cancelada',hora_inicio:'11:00:00'}]);
  await db.exec('rollback');
  assert.equal((await db.query('select 1 from agenda_citas')).rows.length,0);
});
