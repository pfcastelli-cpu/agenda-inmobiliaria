-- 131: asigna inmueble a los correos archivados que quedaron sin él (se ven como «Por clasificar» en Casos).
-- Reglas (solo se asigna cuando UNA regla da UN único inmueble y las demás reglas no lo contradicen):
--   referencia : número de solicitud/caso/reclamación/radicado/mandato que ya aparece en otro correo con inmueble
--   inmueble   : «inmueble 421» en el asunto o el resumen (número de inmueble que existe en agenda_inmuebles)
--   asunto     : el mismo asunto (sin Re:/Fwd:) ya tiene inmueble en otro buzón
--   edificio   : el asunto/resumen nombra el edificio (palabra distintiva de la dirección) y la unidad (apto 402)
--   email      : el único correo externo del mensaje es de un arrendatario/propietario con UN solo inmueble
-- Se puede deshacer: update agenda_inmueble_correos set inmueble_cod = null, asignacion = 'por_revisar', asignacion_regla = null where asignacion_regla is not null;
alter table public.agenda_inmueble_correos add column if not exists asignacion_regla text;

create or replace function public.agenda_correos_propuesta_inmueble(p_empresa uuid default null)
returns table(correo_id uuid, cod text, regla text)
language sql stable security definer set search_path = public as $fn$
with sin as (
  select c.id, c.empresa_id,
    regexp_replace(translate(lower(coalesce(c.asunto,'')),'áéíóúü','aeiouu'),'^((re|rv|fwd?|enc)\s*:\s*)+','') asn,
    translate(lower(coalesce(c.asunto,'')||' '||left(coalesce(c.resumen,''),500)),'áéíóúü','aeiouu') txt,
    lower(coalesce(c.de,'')||' '||coalesce(c.para,'')) dirs
  from agenda_inmueble_correos c
  where coalesce(c.inmueble_cod,'') = '' and c.estado = 'activo' and (p_empresa is null or c.empresa_id = p_empresa)
),
con as (
  select c.empresa_id, c.inmueble_cod cod,
    regexp_replace(translate(lower(coalesce(c.asunto,'')),'áéíóúü','aeiouu'),'^((re|rv|fwd?|enc)\s*:\s*)+','') asn
  from agenda_inmueble_correos c where coalesce(c.inmueble_cod,'') <> ''
),
refs_s as (select s.id, s.empresa_id, m[2] ref from sin s, regexp_matches(s.asn,'(solicitud|caso|reclamacion|radicado|siniestro|mandato|ticket)\D{0,4}(\d{4,12})','g') m),
refs_c as (select c.empresa_id, c.cod, m[2] ref from con c, regexp_matches(c.asn,'(solicitud|caso|reclamacion|radicado|siniestro|mandato|ticket)\D{0,4}(\d{4,12})','g') m),
r1 as (select rs.id, min(rc.cod) cod, 'referencia'::text regla from refs_s rs join refs_c rc on rc.empresa_id = rs.empresa_id and rc.ref = rs.ref group by rs.id having count(distinct rc.cod) = 1),
num_s as (select s.id, s.empresa_id, m[2] n from sin s, regexp_matches(s.txt,'\m(inmueble|inm)\.?\s*(?:n[o°º]\.?\s*)?(\d{2,4})\M','g') m),
r2 as (select ns.id, min(i.numero_inmueble::text) cod, 'inmueble'::text regla from num_s ns join agenda_inmuebles i on i.empresa_id = ns.empresa_id and i.numero_inmueble::text = ns.n group by ns.id having count(distinct i.numero_inmueble) = 1),
r3 as (select s.id, min(c.cod) cod, 'asunto'::text regla from sin s join con c on c.empresa_id = s.empresa_id and c.asn = s.asn and length(s.asn) > 12 group by s.id having count(distinct c.cod) = 1),
cat as (
  select i.empresa_id, i.numero_inmueble::text cod,
    (regexp_match(translate(lower(i.direccion),'áéíóúü','aeiouu'),'\m(?:apartamento|apto|apt|ap|casa|ca|local|lc|oficina|of|bodega|bg)\.?\s*#?\s*(\d{1,4})\M'))[1] unidad,
    array(select w from regexp_split_to_table(translate(lower(i.direccion),'áéíóúü','aeiouu'),'[^a-z]+') w
          where length(w) >= 4 and w <> all(array['calle','carrera','avenida','diagonal','transversal','conjunto','residencial','edificio','apartamento','torre','torres','agrupacion','unidad','centro','comercial','interior','etapa','manzana','apto','casa','local','oficina','bodega','bogota','parqueadero','deposito','garaje','norte','sur','oriente','occidente','para','con'])) toks
  from agenda_inmuebles i where coalesce(i.direccion,'') <> ''
),
r4 as (
  select s.id, min(k.cod) cod, 'edificio'::text regla
  from sin s join cat k on k.empresa_id = s.empresa_id and k.unidad is not null and cardinality(k.toks) > 0
   and s.txt ~ ('\m(apartamentos?|aptos?|apt|ap|casa|ca|local|oficina|inmueble|int|interior)\.?\s*(n[o°º]\.?\s*)?' || k.unidad || '\M')
   and exists (select 1 from unnest(k.toks) t where s.txt ~ ('\m' || t || '\M'))
  group by s.id having count(distinct k.cod) = 1
),
ext as (
  select s.id, s.empresa_id, array_agg(distinct m[1]) mails
  from sin s, regexp_matches(s.dirs,'[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]+','g') m
  where m[1] !~ '@patrimonios\.co$' group by s.id, s.empresa_id
),
pers as (
  select empresa_id, lower(email) mail, numero_inmueble::text cod from agenda_arrendatarios where coalesce(email,'') <> ''
  union select empresa_id, lower(email), numero_inmueble::text from agenda_propietarios where coalesce(email,'') <> ''
),
r5 as (select e.id, min(p.cod) cod, 'email'::text regla from ext e join pers p on p.empresa_id = e.empresa_id and p.mail = e.mails[1]
       where cardinality(e.mails) = 1 group by e.id having count(distinct p.cod) = 1),
todas as (select * from r1 union all select * from r2 union all select * from r3 union all select * from r4 union all select * from r5)
select t.id, min(t.cod), (array_agg(t.regla order by case t.regla when 'referencia' then 1 when 'inmueble' then 2 when 'asunto' then 3 when 'edificio' then 4 else 5 end))[1]
from todas t group by t.id having count(distinct t.cod) = 1;
$fn$;

create or replace function public.agenda_correos_asignar_inmueble(p_empresa uuid default null)
returns integer language plpgsql security definer set search_path = public as $fn$
declare n integer;
begin
  with p as (select * from public.agenda_correos_propuesta_inmueble(p_empresa))
  update agenda_inmueble_correos c set inmueble_cod = p.cod, asignacion = 'auto', asignacion_regla = p.regla
  from p where c.id = p.correo_id and coalesce(c.inmueble_cod,'') = '';
  get diagnostics n = row_count;
  return n;
end $fn$;

revoke all on function public.agenda_correos_propuesta_inmueble(uuid) from public, anon, authenticated;
revoke all on function public.agenda_correos_asignar_inmueble(uuid) from public, anon, authenticated;
grant execute on function public.agenda_correos_propuesta_inmueble(uuid) to service_role;
grant execute on function public.agenda_correos_asignar_inmueble(uuid) to service_role;
