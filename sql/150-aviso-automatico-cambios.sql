-- 150 · Cambios de publicación: el aviso al propietario sale solo, y solo si hay al menos un anuncio verificado.
-- NO APLICADO (borrador local, 18-dic-2026). Orden: desplegar avisar-cambio-publicacion con --no-verify-jwt ANTES del cron.
-- 1) agenda_cambio_avanzar: para pasar a «verificada» o «notificada» no basta con que nada esté pendiente; debe haber
--    al menos un portal «verificado» (antes se podía confirmar con todos en «no aplica», lo que dejó un correo sin anuncios).
-- 2) Cron cada 5 min: si hay solicitudes «verificada» sin avisar, llama a la función (secreto cron_encuestas_secreto, como los otros crons).
--    Pausar con: select cron.unschedule('avisar-cambios-publicacion');

create or replace function public.agenda_cambio_avanzar(p_id uuid, p_estado text, p_detalle text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare c record; v_ok boolean;
begin
  if not public.agenda_cambio_es_servicio() then raise exception 'Solo el servicio automático puede avanzar este estado.'; end if;
  select * into c from public.agenda_cambios_publicacion where id = p_id for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  v_ok := (c.estado, p_estado) in (
    ('aprobada', 'en_proceso'), ('en_proceso', 'guardada_en_sedi'), ('guardada_en_sedi', 'esperando_portales'),
    ('esperando_portales', 'verificada'), ('verificada', 'notificada'), ('error', 'aprobada'),
    ('en_proceso', 'error'), ('guardada_en_sedi', 'error'), ('esperando_portales', 'error'));
  if not v_ok then raise exception 'Transición no permitida: % -> %.', c.estado, p_estado; end if;
  if p_estado in ('verificada', 'notificada') then
    if exists (select 1 from public.agenda_cambios_publicacion_portales p
                where p.cambio_id = p_id and p.estado in ('pendiente', 'desactualizado', 'error')) then
      raise exception 'Hay portales sin verificar: no se confirma ni se avisa al propietario todavía.';
    end if;
    if not exists (select 1 from public.agenda_cambios_publicacion_portales p where p.cambio_id = p_id and p.estado = 'verificado') then
      raise exception 'Ningún anuncio está verificado: no se confirma ni se avisa al propietario todavía.';
    end if;
  end if;
  update public.agenda_cambios_publicacion
     set estado = p_estado, actualizado_en = now(),
         error = case when p_estado = 'error' then p_detalle else null end,
         intentos = intentos + case when p_estado = 'en_proceso' then 1 else 0 end,
         sedi_guardado_en = case when p_estado = 'guardada_en_sedi' then now() else sedi_guardado_en end,
         portales_verificados_en = case when p_estado = 'verificada' then now() else portales_verificados_en end,
         propietario_avisado_en = case when p_estado = 'notificada' then now() else propietario_avisado_en end
   where id = p_id;
  insert into public.agenda_cambios_publicacion_eventos (cambio_id, empresa_id, evento, detalle)
  values (p_id, c.empresa_id, p_estado, left(p_detalle, 500));
  return p_estado;
end $$;
revoke all on function public.agenda_cambio_avanzar(uuid, text, text) from public, anon, authenticated;
grant execute on function public.agenda_cambio_avanzar(uuid, text, text) to service_role;

select cron.schedule('avisar-cambios-publicacion', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/avisar-cambio-publicacion',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secreto',
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_encuestas_secreto')),
    body := '{}'::jsonb, timeout_milliseconds := 50000
  ) where exists (
    select 1 from public.agenda_cambios_publicacion
     where estado = 'verificada' and propietario_avisado_en is null and notificar_a is not null);
$job$);
