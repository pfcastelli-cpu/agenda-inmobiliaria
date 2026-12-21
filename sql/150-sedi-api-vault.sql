-- 150 · Datos de conexión a la API de SEDI ERP, guardados en Vault (uno por empresa).
-- NO APLICADA. Se aplica solo con permiso de Felipe.
-- Los guarda la función `sedi-consultar` (acción «guardar», solo administrador) y los lee solo service_role.
-- El JSON es {servidor, ClientID, IntegracionID, SucursalID, Usuario}. Nunca se devuelve al navegador.

create or replace function public.agenda_guardar_credenciales_sedi(p_empresa_id uuid, p_datos jsonb)
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_nombre text := 'sedi_api_' || p_empresa_id::text;
  v_id uuid;
begin
  if p_datos is null or not (p_datos ?& array['servidor','ClientID','IntegracionID','SucursalID','Usuario']) then
    raise exception 'Faltan datos de conexión de SEDI';
  end if;
  select id into v_id from vault.secrets where name = v_nombre;
  if v_id is null then
    perform vault.create_secret(p_datos::text, v_nombre, 'Conexión API SEDI ERP');
  else
    perform vault.update_secret(v_id, p_datos::text, v_nombre, 'Conexión API SEDI ERP');
  end if;
end;
$$;

create or replace function public.agenda_obtener_credenciales_sedi(p_empresa_id uuid)
returns jsonb
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'sedi_api_' || p_empresa_id::text;
$$;

revoke all on function public.agenda_guardar_credenciales_sedi(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.agenda_obtener_credenciales_sedi(uuid) from public, anon, authenticated;
grant execute on function public.agenda_guardar_credenciales_sedi(uuid, jsonb) to service_role;
grant execute on function public.agenda_obtener_credenciales_sedi(uuid) to service_role;
