-- =============================================
-- Parte 57: lo que hizo falta para traer la historia de la app vieja
-- (Java + Neon) al fichaje de la parte 56.
--
-- Los datos (empleados con sus PIN, jornadas, pausas y horarios) se
-- copiaron directo de base a base: NO están en este repo.
--   · Las horas de la app vieja estaban en hora argentina sin zona: se
--     cargaron como America/Argentina/Buenos_Aires.
--   · La app vieja no guardaba el lugar: esas jornadas quedaron 'local'.
--   · "Empleado Prueba" (de prueba) no se trajo.
-- =============================================

-- Feriado: las horas de esa jornada se pagan x2 (lo marca el dueño).
alter table public.jornadas add column if not exists doble boolean not null default false;
comment on column public.jornadas.doble is 'Feriado: las horas se pagan x2 (lo marca el dueño)';

-- id en la app vieja, para no traer dos veces la misma jornada.
alter table public.jornadas add column if not exists neon_id bigint unique;

-- En la app vieja un día del horario podía ser sólo una nota ("Mossa", "Parcial").
alter table public.horarios drop constraint if exists horario_completo;
alter table public.horarios add constraint horario_completo
    check (franco or (desde is not null and hasta is not null) or nota is not null);
