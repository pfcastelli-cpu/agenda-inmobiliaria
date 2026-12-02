-- 136 · WhatsApp: interruptor «Disponible», respaldo cuando nadie contesta y reparto automático por tema.
-- Aditivo e idempotente. Aplicar con autorización de Felipe, ANTES de desplegar las funciones y publicar la pantalla.

-- 1) Disponibilidad. El latido solo actualiza la hora: la marca «disponible» que puso la persona se conserva.
alter table public.agenda_wa_presencia
  add column if not exists disponible boolean not null default true,
  add column if not exists puede_responder boolean not null default false;

create or replace function public.agenda_wa_latido(p_empresa_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agenda_tiene_permiso(p_empresa_id, 'whatsapp.ver') then return; end if;
  insert into public.agenda_wa_presencia (usuario_id, empresa_id, visto_en, puede_responder)
  values (auth.uid(), p_empresa_id, now(), public.agenda_tiene_permiso(p_empresa_id, 'whatsapp.responder'))
  on conflict (usuario_id) do update set empresa_id = excluded.empresa_id, visto_en = now(), puede_responder = excluded.puede_responder;
end $$;

create or replace function public.agenda_wa_set_disponible(p_empresa_id uuid, p_disponible boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agenda_tiene_permiso(p_empresa_id, 'whatsapp.responder') then raise exception 'No tienes permiso para responder WhatsApp'; end if;
  insert into public.agenda_wa_presencia (usuario_id, empresa_id, visto_en, disponible, puede_responder)
  values (auth.uid(), p_empresa_id, now(), p_disponible, true)
  on conflict (usuario_id) do update set empresa_id = excluded.empresa_id, visto_en = now(), disponible = excluded.disponible, puede_responder = true;
end $$;
revoke all on function public.agenda_wa_set_disponible(uuid, boolean) from public, anon;
grant execute on function public.agenda_wa_set_disponible(uuid, boolean) to authenticated, service_role;

-- Cambian las columnas que devuelve: hay que recrearla.
drop function if exists public.agenda_wa_conectados(uuid);
create function public.agenda_wa_conectados(p_empresa_id uuid)
returns table(usuario_id uuid, nombre text, visto_en timestamptz, disponible boolean, puede_responder boolean, soy_yo boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agenda_tiene_permiso(p_empresa_id, 'whatsapp.ver') then return; end if;
  return query
    select p.usuario_id,
           coalesce(nullif(a.nombre, ''), initcap(m.rol), 'Usuario')::text,
           p.visto_en, p.disponible, p.puede_responder, p.usuario_id = auth.uid()
      from public.agenda_wa_presencia p
      left join public.agenda_asesores a on a.usuario_id = p.usuario_id and a.empresa_id = p.empresa_id
      left join public.agenda_miembros m on m.usuario_id = p.usuario_id and m.empresa_id = p.empresa_id
     where p.empresa_id = p_empresa_id and p.visto_en > now() - interval '90 seconds'
     order by 2;
end;
$$;
revoke all on function public.agenda_wa_conectados(uuid) from public, anon;
grant execute on function public.agenda_wa_conectados(uuid) to authenticated, service_role;

-- 2) Respaldo y reparto.
alter table public.agenda_wa_conversaciones
  add column if not exists pidio_persona_en timestamptz,
  add column if not exists respaldo_enviado_en timestamptz;
alter table public.agenda_whatsapp_config
  add column if not exists respaldo_minutos integer default 10 check (respaldo_minutos is null or respaldo_minutos between 3 and 240),
  add column if not exists reparto_automatico boolean not null default false;

create or replace function public.agenda_wa_guardar_atencion(p_empresa_id uuid, p_respaldo_minutos integer, p_reparto boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.agenda_tiene_permiso(p_empresa_id, 'whatsapp.configurar') then raise exception 'No tienes permiso para configurar WhatsApp'; end if;
  if p_respaldo_minutos is not null and p_respaldo_minutos not between 3 and 240 then raise exception 'Los minutos deben estar entre 3 y 240'; end if;
  update public.agenda_whatsapp_config set respaldo_minutos = p_respaldo_minutos, reparto_automatico = coalesce(p_reparto, false),
         actualizado_en = now(), actualizado_por = auth.uid()
   where empresa_id = p_empresa_id;
end;
$$;
revoke all on function public.agenda_wa_guardar_atencion(uuid, integer, boolean) from public, anon;
grant execute on function public.agenda_wa_guardar_atencion(uuid, integer, boolean) to authenticated, service_role;
