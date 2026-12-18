// Solo el reloj de la base. Sin intercambio con la bandeja de clientes.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { enviarPlantilla, secretoIgual } from '../_shared/whatsapp.ts';
import { celularAsesor, parametrosAviso } from '../_shared/agenda-asesor.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {auth:{persistSession:false,autoRefreshToken:false}});
const cola = () => db.from('agenda_avisos_asesor');

Deno.serve(async req => {
  if(req.method!=='POST'||!secretoIgual(req.headers.get('x-cron-secreto'),Deno.env.get('CRON_ENCUESTAS_SECRETO')))
    return new Response(null,{status:401});
  const limite = new Date(Date.now()-30*60000).toISOString();
  const {error:caducidad}=await cola().update({estado:'omitido',resultado:'vencido'}).eq('estado','pendiente').lt('creado_en',limite);
  if(caducidad) return new Response(null,{status:500});
  const {data,error}=await cola().select('*').eq('estado','pendiente').order('creado_en').limit(25);
  if(error) return new Response(null,{status:500});
  let fallos=0;
  for(const a of data || []){
    const {data:reserva,error:conflicto}=await cola().update({estado:'procesando'}).eq('id',a.id)
      .eq('empresa_id',a.empresa_id).eq('estado','pendiente').select('id').maybeSingle();
    if(conflicto){fallos++;continue;}
    if(!reserva)continue;
    let estado='omitido',resultado='inactivo';
    try {
      const empresa=a.empresa_id;
      const [wa,cfg,asesor,cita]=await Promise.all([
        db.from('agenda_whatsapp_config').select('modo,numeros_bloqueados,phone_number_id,plantilla_avisos_asesor,idioma_avisos_asesor').eq('empresa_id',empresa).maybeSingle(),
        db.from('agenda_configuracion').select('correo_modo_pruebas').eq('empresa_id',empresa).maybeSingle(),
        db.from('agenda_asesores').select('celular,activo').eq('empresa_id',empresa).eq('id',a.asesor_id).maybeSingle(),
        db.from('agenda_citas').select('estado,es_prueba,fecha,hora_inicio,asesor_id').eq('empresa_id',empresa).eq('id',a.cita_id).maybeSingle(),
      ]);
      if(wa.error||cfg.error||asesor.error||cita.error)throw Error('lectura');
      const w=wa.data,c=cita.data,telefono=celularAsesor(asesor.data?.celular);
      const vigente=c && c.es_prueba===false && (a.tipo==='retirada' ? c.asesor_id!==a.asesor_id :
        c.asesor_id===a.asesor_id && c.fecha===a.fecha && c.hora_inicio===a.hora &&
        c.estado===(a.tipo==='cancelada'?'cancelada':'confirmada'));
      if(!vigente) resultado='sustituido';
      else if(w?.modo==='nuevo' && cfg.data?.correo_modo_pruebas===false && asesor.data?.activo && w.plantilla_avisos_asesor){
        if(telefono && (w.numeros_bloqueados||[]).some((n:string)=>celularAsesor(n)===telefono))resultado='bloqueado';
        else if(!telefono||!w.phone_number_id||!w.idioma_avisos_asesor){estado='fallido';resultado='revisar_configuracion';}
        else {
          const r=await enviarPlantilla(w.phone_number_id,telefono,w.plantilla_avisos_asesor,w.idioma_avisos_asesor,
            parametrosAviso(a.tipo,a.fecha,a.hora,a.anterior));
          estado=r.ok && r.wa_id?'aceptado':'fallido';
          resultado=r.wa_id || ('meta_'+(r.status || 'sin_confirmacion'));
        }
      }
    } catch {estado='fallido';resultado='revisar_envio';}
    const {error:registro}=await cola().update({estado,resultado}).eq('empresa_id',a.empresa_id).eq('id',a.id).eq('estado','procesando');
    if(registro||estado==='fallido')fallos++;
  }
  return Response.json({fallos},{status:fallos?502:200});
});
