-- 132: cada día, primero asigna inmueble a los correos nuevos sin él y luego genera los casos (reemplaza el job de sql/129).
select cron.unschedule(jobid) from cron.job where jobname = 'casos-autogenerar';
select cron.schedule('casos-autogenerar', '30 11 * * *', $job$ select public.agenda_correos_asignar_inmueble(); select public.agenda_casos_autogenerar(); $job$);
