-- Solo después de 146 y de desplegar avisos-asesor con --no-verify-jwt.
-- Pausar con select cron.unschedule('avisos-asesor');
select cron.schedule('avisos-asesor','* * * * *',$job$
  select net.http_post(
    url := 'https://ykiuuxludyonkhywtmgu.supabase.co/functions/v1/avisos-asesor',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secreto',
      (select decrypted_secret from vault.decrypted_secrets where name='cron_encuestas_secreto')),
    body := '{}'::jsonb, timeout_milliseconds := 50000
  ) where exists(select 1 from public.agenda_avisos_asesor where estado='pendiente');
$job$);
