import {formularioReunion,conectarReunion} from './admin-reunion.js';
const el=document.querySelector('#control');
const aviso=m=>document.querySelector('[role=status]').textContent=m;
async function leer(ruta,method='GET'){
  const r=await fetch(ruta,{method});
  if(!r.ok)throw Error('No se pudo consultar la base temporal.');
  return r.json();
}
async function horarios(){
  const filas=await leer('/horarios');
  document.querySelector('ul').innerHTML=filas.map(f=>`<li>${f.inicio} a ${f.fin} ${f.bloqueo?'<b>Reunión</b>':'<strong>Libre</strong>'}</li>`).join('');
  return filas[0];
}
try {
  const config=await horarios();
  el.innerHTML=formularioReunion(config);
  conectarReunion(el,config,async(_,activa)=>{
    await leer(activa?'/activar':'/pausar','POST');
    return (await horarios()).reunion_lunes;
  },aviso);
} catch {aviso('No se pudo iniciar el ensayo.');}
