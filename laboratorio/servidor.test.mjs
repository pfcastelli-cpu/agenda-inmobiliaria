import {test} from 'node:test';
import assert from 'node:assert/strict';
import {laboratorio} from './servidor.mjs';
test('vista privada solo sirve el ensayo y cambia la regla en memoria',async t=>{
  const s=await laboratorio();
  await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
  t.after(()=>s.close());
  const origin='http://127.0.0.1:'+s.address().port;
  const bloqueos=async()=> (await (await fetch(origin+'/horarios')).json()).filter(h=>h.bloqueo).length;
  assert.equal(await bloqueos(),3);
  for(const ruta of ['/','/admin-reunion.js','/vista.js'])assert.equal((await fetch(origin+ruta)).status,200);
  assert.equal((await fetch(origin+'/.env')).status,404);
  assert.equal((await fetch(origin+'/pausar',{method:'POST'})).status,403);
  for(const ruta of ['/pausar','/activar']){
    assert.equal((await fetch(origin+ruta,{method:'POST',headers:{origin}})).status,200);
    assert.equal(await bloqueos(),ruta==='/activar'?3:0);
  }
});
