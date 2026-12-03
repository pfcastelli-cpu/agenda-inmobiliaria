-- 138 · Casos: lo que se hace en la plataforma queda en la cola de Sedi.
-- APLICADO en producción el 3-dic-2026.
--  * Al marcar un caso existente «Pasar a Sedi» (nacido de un correo) se encola «crear».
--  * En reparaciones, cambiar fechas de obra, quién paga o a quién corresponde también se encola, aunque el estado no cambie.
create or replace function public.agenda_casos_a_cola() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'agenda_casos' then
    if tg_op = 'UPDATE' then new.actualizado_en := now(); end if;
    if not new.sincroniza_sedi or new.tipo = 'asamblea' then return new; end if;
    if (tg_op = 'INSERT' and new.sedi_numero is null)
       or (tg_op = 'UPDATE' and not old.sincroniza_sedi and new.sedi_numero is null) then
      insert into public.agenda_sedi_cola (empresa_id, caso_id, accion, payload)
      values (new.empresa_id, new.id, 'crear', jsonb_build_object('tipo', new.tipo, 'titulo', new.titulo, 'contrato_ref', new.contrato_ref, 'estado', new.estado, 'datos', new.datos));
    elsif tg_op = 'UPDATE' and (new.estado is distinct from old.estado
       or (new.tipo = 'mantenimiento' and (
             coalesce(new.datos->>'inicio_obra', '') <> coalesce(old.datos->>'inicio_obra', '')
          or coalesce(new.datos->>'fin_obra', '') <> coalesce(old.datos->>'fin_obra', '')
          or coalesce(new.datos->>'paga', '') <> coalesce(old.datos->>'paga', '')
          or coalesce(new.datos->>'corresponde_a', '') <> coalesce(old.datos->>'corresponde_a', '')))) then
      insert into public.agenda_sedi_cola (empresa_id, caso_id, accion, payload)
      values (new.empresa_id, new.id, case when new.cerrado_en is not null and old.cerrado_en is null then 'cerrar' else 'cambiar_estado' end, jsonb_build_object('estado', new.estado, 'datos', new.datos));
    end if;
  elsif tg_table_name = 'agenda_casos_seguimientos' then
    if exists (select 1 from public.agenda_casos c where c.id = new.caso_id and c.sincroniza_sedi and c.tipo <> 'asamblea') then
      insert into public.agenda_sedi_cola (empresa_id, caso_id, accion, payload) values (new.empresa_id, new.caso_id, 'seguimiento', jsonb_build_object('texto', new.texto));
    end if;
  elsif tg_table_name = 'agenda_casos_archivos' then
    if new.tipo in ('acta', 'carta', 'documento') and exists (select 1 from public.agenda_casos c where c.id = new.caso_id and c.sincroniza_sedi and c.tipo <> 'asamblea') then
      insert into public.agenda_sedi_cola (empresa_id, caso_id, accion, payload) values (new.empresa_id, new.caso_id, 'adjuntar', jsonb_build_object('nombre', new.nombre, 'drive_url', new.drive_url));
    end if;
  end if;
  return new;
end $$;
revoke all on function public.agenda_casos_a_cola() from public, anon, authenticated;
