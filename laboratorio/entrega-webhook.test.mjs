import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { cambioEntrega } from '../supabase/functions/_shared/wa-entrega.ts';

test('webhook firmado tras validar: aísla empresas, marca el fallo una vez y conserva el código',async()=>{
  const fuente=readFileSync(new URL('../supabase/functions/whatsapp-webhook/index.ts',import.meta.url),'utf8');
  const codigo=fuente.slice(fuente.indexOf('async function procesarEstados'),fuente.indexOf('Deno.serve'));
  const mensajes=['a','b'].map(empresa_id=>({id:empresa_id,empresa_id,conversacion_id:empresa_id,wa_id:'misma',direccion:'salida',estado_envio:'enviado',tipo:'template'}));
  const chats=mensajes.map(m=>({id:m.id,empresa_id:m.empresa_id}));
  const tablas={agenda_whatsapp_config:[{phone_number_id:'1',empresa_id:'a'},{phone_number_id:'2',empresa_id:'b'}],agenda_wa_mensajes:mensajes,agenda_wa_conversaciones:chats};
  let alertas=0;
  const admin={from(tabla){
    let filas=tablas[tabla],cambios;
    return {
      select(){return this;},update(v){cambios=v;return this;},
      eq(k,v){filas=filas.filter(f=>f[k]===v);return this;},
      in(k,v){filas=filas.filter(f=>v.includes(f[k]));return this;},
      maybeSingle(){assert.ok(filas.length<=1);return this;},
      then(ok){if(cambios)for(const f of filas){Object.assign(f,cambios);if(tabla==='agenda_wa_conversaciones')alertas++;}
        ok({data:filas[0]});}
    };
  }};
  const procesar=vm.runInNewContext(stripTypeScriptTypes(codigo)+';procesarEstados',{admin,cambioEntrega});
  const enviar=(id,status)=>procesar({entry:[{changes:[{value:{metadata:{phone_number_id:id},statuses:[{id:'misma',status,errors:[{code:131049}]}]}}]}]});
  await enviar('1','failed');
  await enviar('1','failed');
  await enviar('2','read');
  await enviar('2','delivered');
  assert.equal(alertas,1);
  assert.equal(chats[0].requiere_atencion,true);
  assert.match(chats[0].motivo_pausa,/131049/);
  assert.equal(chats[1].requiere_atencion,undefined);
  assert.equal(mensajes[1].estado_envio,'leido');
});
