import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const sql = nombre => readFileSync(new URL('../sql/'+nombre,import.meta.url),'utf8').replaceAll('\r','');
export const cambio = sql('145-reunion-empresa.sql');
export const empresa = '11111111-1111-4111-8111-111111111111';
export const otra = '22222222-2222-4222-8222-222222222222';

// Base efímera. Sin clientes de Supabase, archivos .env ni llamadas a servicios externos.
export async function crearBase() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table agenda_empresas(id uuid primary key, slug text);
    insert into agenda_empresas values ('${empresa}','patrimonios'),('${otra}','ejemplo');
    create table agenda_configuracion(empresa_id uuid primary key,pais text,almuerzo_activo boolean,
      almuerzo_inicio time,almuerzo_fin time,horas_minimas_anticipacion_captacion integer,horas_minimas_anticipacion integer);
    insert into agenda_configuracion select id,'CO',false,null,null,0,0 from agenda_empresas;
    create table agenda_citas(empresa_id uuid,fecha date,hora_inicio time,hora_fin time,estado text);
    create table festivos(pais text,fecha date);
    create function agenda_es_festivo(text,date) returns boolean language sql stable as
      $$ select exists(select 1 from public.festivos where pais=$1 and fecha=$2) $$;
    create schema auth; create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table agenda_miembros(empresa_id uuid,usuario_id uuid,activo boolean);
    create table agenda_asesores(id uuid,empresa_id uuid,activo boolean,nombre text,prioridad integer,tipo_vinculacion text,
      atiende_domingo boolean,atiende_festivos boolean,atiende_sabado boolean,jornada_inicio time,jornada_fin time,
      jornada_fin_sabado time,almuerzo_activo boolean,almuerzo_inicio time,almuerzo_fin time,horas_minimas_anticipacion_captacion integer);
    insert into agenda_asesores values ('${otra}','${empresa}',true,'Asesor de ejemplo',1,'planta',false,true,false,'08:00','12:00','12:00',false,null,null,0);
    create table agenda_asesores_ciudades(asesor_id uuid,ciudad_id uuid);
    insert into agenda_asesores_ciudades values ('${otra}','${otra}');
    create table agenda_asesores_coberturas(asesor_id uuid,cobertura_id uuid);
    create table agenda_asesores_ausencias(asesor_id uuid,fecha_inicio date,fecha_fin date);
    create function agenda_slot_disponible_captacion(uuid,uuid,date,time,time) returns boolean language sql as $$ select true $$;
  `);
  for (const [archivo,nombre] of [['139-inmuebles-prioritarios.sql','agenda_slot_disponible'],['092-anticipacion-minima-captacion.sql','agenda_sugerir_horarios_captacion_ciudad']]) {
    const fuente=sql(archivo);
    const inicio=fuente.indexOf('create or replace function public.'+nombre+'(');
    const fin=fuente.indexOf('$function$;',inicio);
    if(inicio<0||fin<0) throw Error('Definición no encontrada '+nombre);
    await db.exec(fuente.slice(inicio,fin+11));
  }
  await db.exec(cambio);
  return db;
}
