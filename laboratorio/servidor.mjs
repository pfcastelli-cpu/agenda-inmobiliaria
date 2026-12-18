import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {crearBase,empresa} from './base.mjs';

export async function laboratorio() {
  const db=await crearBase();
  const archivos=new Map([['/','index.html'],['/vista.js','vista.js'],['/admin-reunion.js','../aplicacion/js/admin-reunion.js']]);
  const servidor=createServer(async(req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    res.setHeader('Cache-Control','no-store');
    const host='127.0.0.1:'+servidor.address().port;
    const responder=(estado,datos)=>{res.writeHead(estado,{'Content-Type':'application/json'});res.end(JSON.stringify(datos));};
    if(req.headers.host!==host || ((req.method==='POST'||req.headers.origin) && req.headers.origin!=='http://'+host))return responder(403,{});
    try {
      if(req.method==='GET' && archivos.has(req.url)){
        res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8');
        return res.end(readFileSync(new URL(archivos.get(req.url),import.meta.url)));
      }
      if(req.method==='POST' && req.headers.origin==='http://'+host && ['/activar','/pausar'].includes(req.url)){
        const r=await db.query('update agenda_configuracion set reunion_lunes=$1 where empresa_id=$2 returning reunion_lunes',[req.url==='/activar',empresa]);
        return responder(200,r.rows[0]);
      }
      if(req.method==='GET' && req.url==='/horarios'){
        const r=await db.query(`select reunion_lunes,to_char(h,'HH24:MI') inicio,to_char(h+interval '1 hour','HH24:MI') fin,
          agenda_cruza_reunion(empresa_id,h::date,h::time,(h+interval '1 hour')::time) bloqueo
          from agenda_configuracion cross join generate_series(date_trunc('week',current_date)+interval '7 days 8 hours',
          date_trunc('week',current_date)+interval '7 days 11 hours',interval '30 minutes') h
          where empresa_id=$1 order by h`,[empresa]);
        return responder(200,r.rows);
      }
      responder(404,{});
    }catch{responder(500,{error:'No se pudo completar el ensayo local.'});}
  });
  servidor.on('close',()=>db.close());
  return servidor;
}
if(import.meta.main){
  const s=await laboratorio();
  s.listen(4179,'127.0.0.1',()=>console.log('Vista local en http://127.0.0.1:4179 · Ctrl+C para terminar el ensayo'));
}
