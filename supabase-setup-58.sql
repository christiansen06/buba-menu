-- =============================================
-- Parte 58: la plata del fichaje (sólo el dueño, para Gestión).
--
--   · empleados_pago      — valor hora y horas semanales de cada empleado.
--   · fichaje_pagos       — liquidaciones pagadas (período, minutos, monto).
--   · bonos_dia           — días con bono (monto extra por hora).
--   · bonos_dia_empleados — quiénes cobran ese bono.
--
-- Está aparte de empleados/jornadas a propósito: ninguna función del
-- fichaje (las que usa la cuenta Equipo) lee estas tablas, y sólo la
-- cuenta del dueño puede leerlas o escribirlas.
-- La historia de la app vieja (Neon) se copió directo de base a base.
-- =============================================

create table if not exists public.empleados_pago (
    empleado_id bigint primary key references public.empleados (id),
    valor_hora numeric(10, 2),
    horas_semana integer,                  -- horas semanales pactadas (para horas extra)
    entrada_esperada time,
    actualizado_en timestamptz not null default now()
);

create table if not exists public.fichaje_pagos (
    id bigint generated always as identity primary key,
    empleado_id bigint not null references public.empleados (id),
    desde date not null,
    hasta date not null,
    minutos_trabajados integer not null,
    minutos_dobles integer not null default 0,     -- feriados (x2)
    minutos_pagables integer not null,
    valor_hora numeric(10, 2),
    monto numeric(12, 2),
    minutos_bono integer not null default 0,
    monto_bono numeric(12, 2) not null default 0,
    nota text,
    creado_por text,
    creado_en timestamptz not null default now(),
    neon_id bigint unique,
    constraint pago_periodo check (hasta >= desde)
);
create index if not exists fichaje_pagos_empleado on public.fichaje_pagos (empleado_id, desde);

create table if not exists public.bonos_dia (
    id bigint generated always as identity primary key,
    fecha date not null unique,
    monto_por_hora numeric(10, 2) not null,
    nota text,
    creado_en timestamptz not null default now(),
    neon_id bigint unique
);

create table if not exists public.bonos_dia_empleados (
    bono_id bigint not null references public.bonos_dia (id) on delete cascade,
    empleado_id bigint not null references public.empleados (id),
    primary key (bono_id, empleado_id)
);

do $$
declare t text;
begin
    foreach t in array array['empleados_pago', 'fichaje_pagos', 'bonos_dia', 'bonos_dia_empleados'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from anon', t);
        execute format('drop policy if exists "el dueño" on public.%I', t);
        execute format('create policy "el dueño" on public.%I for all to authenticated
            using (auth.uid() = ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid)
            with check (auth.uid() = ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid)', t);
    end loop;
end;
$$;

drop trigger if exists empleados_pago_tocar on public.empleados_pago;
create trigger empleados_pago_tocar before update on public.empleados_pago for each row execute function public.fichaje_tocar();
