-- 129 · Cron diario de casos automáticos: corre agenda_casos_autogenerar() todos los días a las 6:30 a. m. Bogotá (11:30 UTC).
-- Llama directo a la función SQL (sin HTTP ni secretos). Re-ejecutable: reemplaza el trabajo si ya existe.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'casos-autogenerar';
select cron.schedule('casos-autogenerar', '30 11 * * *', $job$ select public.agenda_casos_autogenerar(); $job$);
