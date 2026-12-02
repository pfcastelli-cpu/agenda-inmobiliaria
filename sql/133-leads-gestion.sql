-- 133 · Gestión de leads desde la plataforma: marcar atendido, asignar inmueble a mano (solo cuando el sistema no pudo)
-- dejar constancia del correo «ya no está disponible, mira estas opciones» y de si el anuncio sigue publicado.
-- Requiere sql/110. Solo aditivo. Aplicar con autorización de Felipe.

alter table public.agenda_leads
  add column if not exists atendido_en timestamptz,
  add column if not exists atendido_por uuid,
  add column if not exists nota text,
  add column if not exists opciones_enviadas_en timestamptz,
  add column if not exists opciones_inmuebles integer[],
  add column if not exists anuncio_estado text check (anuncio_estado in ('publicado', 'retirado', 'sin_comprobar')), -- función verificar-anuncios
  add column if not exists anuncio_revisado_en timestamptz;

-- Marca (o desmarca) un lead como atendido. Solo administrador o coordinador de la empresa del lead.
create or replace function public.agenda_lead_atender(p_id uuid, p_atendido boolean, p_nota text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empresa uuid;
begin
  select empresa_id into v_empresa from public.agenda_leads where id = p_id;
  if v_empresa is null or coalesce(public.agenda_rol_actual(v_empresa), '') not in ('administrador', 'coordinador') then
    raise exception 'Solo administrador o coordinador gestionan los leads';
  end if;
  update public.agenda_leads
     set atendido_en = case when p_atendido then now() end,
         atendido_por = case when p_atendido then auth.uid() end,
         nota = coalesce(left(nullif(btrim(coalesce(p_nota, '')), ''), 500), nota)
   where id = p_id;
end;
$$;

-- Asigna a mano el inmueble SOLO a leads que el sistema no pudo identificar con seguridad. Con p_mismo_codigo también
-- resuelve los demás leads pendientes del mismo portal y código. No envía correos.
create or replace function public.agenda_lead_asignar_inmueble(p_id uuid, p_numero integer, p_mismo_codigo boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.agenda_leads;
  v_inm public.agenda_inmuebles;
  v_total integer;
begin
  select * into v_lead from public.agenda_leads where id = p_id;
  if v_lead.id is null or coalesce(public.agenda_rol_actual(v_lead.empresa_id), '') not in ('administrador', 'coordinador') then
    raise exception 'Solo administrador o coordinador gestionan los leads';
  end if;
  if v_lead.estado not in ('sin_inmueble', 'ambiguo', 'revisar') then
    raise exception 'Este lead ya tiene inmueble identificado';
  end if;
  select * into v_inm from public.agenda_inmuebles where empresa_id = v_lead.empresa_id and numero_inmueble = p_numero;
  if v_inm.id is null then
    raise exception 'No existe el inmueble %', p_numero;
  end if;
  update public.agenda_leads l
     set inmueble_id = v_inm.id,
         numero_inmueble = v_inm.numero_inmueble,
         metodo = 'manual',
         estado = case when not coalesce(v_inm.disponible, false) then 'no_disponible'
                       when l.email_norm is null then 'sin_correo'
                       else 'nuevo' end,
         motivo = 'Inmueble ' || v_inm.numero_inmueble || ' asignado a mano.'
   where l.empresa_id = v_lead.empresa_id
     and l.estado in ('sin_inmueble', 'ambiguo', 'revisar')
     and (l.id = v_lead.id
          or (p_mismo_codigo and v_lead.codigo_portal is not null and l.portal = v_lead.portal and l.codigo_portal = v_lead.codigo_portal));
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

revoke all on function public.agenda_lead_atender(uuid, boolean, text) from public, anon;
revoke all on function public.agenda_lead_asignar_inmueble(uuid, integer, boolean) from public, anon;
grant execute on function public.agenda_lead_atender(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.agenda_lead_asignar_inmueble(uuid, integer, boolean) to authenticated, service_role;
