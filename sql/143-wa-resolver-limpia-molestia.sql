-- 143: al marcar una conversación de WhatsApp como resuelta se borra también el aviso «Cliente molesto…» (motivo_pausa)
-- que venía de ese tema, para que el sistema no siga creyendo que el cliente está molesto cuando la charla ya se cerró.
-- Solo cambia la rama «resuelta»: lo demás de la función queda igual que en producción.
create or replace function public.agenda_wa_resolver(p_conv uuid, p_resuelta boolean, p_nota text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_c record; v_nombre text;
begin
  select * into v_c from public.agenda_wa_conversaciones where id = p_conv;
  if not found then raise exception 'Conversación no encontrada'; end if;
  if auth.uid() is null or not public.agenda_tiene_permiso(v_c.empresa_id, 'whatsapp.responder') or not public.agenda_wa_visible(v_c.empresa_id, v_c.asesor_id, v_c.tema_id) then
    raise exception 'No tienes permiso para cambiar esta conversación';
  end if;
  if p_nota is not null and length(p_nota) > 300 then raise exception 'La nota es demasiado larga (máximo 300 letras)'; end if;
  select a.nombre into v_nombre from public.agenda_asesores a where a.empresa_id = v_c.empresa_id and a.usuario_id = auth.uid() and a.activo limit 1;
  if p_resuelta then
    update public.agenda_wa_conversaciones set estado = 'cerrada', resuelta_en = now(), resuelta_por = auth.uid(), nota_cierre = nullif(btrim(coalesce(p_nota, '')), ''),
           requiere_atencion = false, sin_leer = 0, alerta = null,
           motivo_pausa = case when motivo_pausa like 'Cliente molesto%' then null else motivo_pausa end
     where id = p_conv;
  else
    update public.agenda_wa_conversaciones set estado = case when ia_activa then 'ia' else 'humano' end, resuelta_en = null, resuelta_por = null, nota_cierre = null where id = p_conv;
  end if;
  insert into public.agenda_wa_mensajes (conversacion_id, empresa_id, direccion, origen, tipo, texto, autor_id, autor_nombre)
  values (p_conv, v_c.empresa_id, 'salida', 'sistema', 'evento',
          case when p_resuelta then 'Conversación marcada como resuelta' || coalesce(' por ' || v_nombre, '') || case when nullif(btrim(coalesce(p_nota, '')), '') is not null then ': ' || btrim(p_nota) else '.' end
               else 'Conversación reabierta' || coalesce(' por ' || v_nombre, '') || '.' end,
          auth.uid(), v_nombre);
end;
$function$;
