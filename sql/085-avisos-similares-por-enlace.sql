-- 085 · «Avisarme de inmuebles similares» ya NO se ofrece al pedir la cita: se ofrece DESPUÉS, de forma discreta, en el correo de confirmación
-- y en la página de la visita (/visita/<token>?accion=similares). La credencial es el token de la visita (token_cliente), igual que el resto de
-- esa página; guarda el texto exacto que la persona aceptó (mismo registro y misma baja que sql/080).
-- Idempotente. NO aplicado todavía (aplicar solo con orden de Felipe). Requiere sql/080.

create or replace function public.agenda_avisos_similares_aceptar(p_token_cliente uuid, p_frecuencia text, p_texto text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  c record;
  v_token uuid;
begin
  if p_frecuencia not in ('semanal', 'mensual') then raise exception 'Opción no válida'; end if;
  select empresa_id, inmueble_id, lower(trim(cliente_email)) as email into c
    from public.agenda_citas where token_cliente = p_token_cliente and tipo_cita = 'visita_cliente';
  if not found or coalesce(c.email, '') = '' then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.agenda_avisos_similares (empresa_id, email, inmueble_id, frecuencia, texto_aceptado, canal)
  values (c.empresa_id, c.email, c.inmueble_id, p_frecuencia, left(coalesce(p_texto, ''), 600), 'enlace_correo')
  on conflict (empresa_id, lower(email), inmueble_id)
  do update set frecuencia = excluded.frecuencia, texto_aceptado = excluded.texto_aceptado, aceptado_en = now(), baja_en = null, actualizado_en = now()
  returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token);
end;
$function$;

revoke all on function public.agenda_avisos_similares_aceptar(uuid, text, text) from public;
grant execute on function public.agenda_avisos_similares_aceptar(uuid, text, text) to anon, authenticated, service_role;
