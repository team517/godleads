-- El vigilante del motor miraba hasta las 17:45 UTC; con campañas de 8 a 19 en hora de Londres quedaba la
-- última hora sin vigilar (30-12-2026). Sólo cambia el horario del cron, no su llamada.
select cron.alter_job(job_id := jobid, schedule := '*/15 6-18 * * 1-5') from cron.job where jobname = 'engine-watchdog';
