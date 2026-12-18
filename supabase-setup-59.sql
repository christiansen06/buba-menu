-- =============================================
-- Parte 59: el fichaje en Gestión (sólo el dueño).
--
--   · empleados.puesto.
--   · horarios: varios turnos por día (turno cortado: 9 a 13 y 17 a 21).
--   · jornadas_cambios: registro de cada corrección que hace el dueño.
--   · Período pagado = congelado: sus jornadas y pausas no se tocan hasta
--     anular el pago.
--   · liquidacion(desde, hasta): el cálculo de la app vieja, igual:
--       minutos netos (sin pausas, sin redondear); feriado (doble) x2;
--       bono = monto por hora del día x minutos netos de ese día, sólo para
--       los elegidos y sin duplicar en feriado; cada parte a centavos.
--   · dueno_registrar_pago: guarda la liquidación y crea el egreso de
--     Sueldos en Movimientos. dueno_anular_pago: deshace las dos cosas.
-- =============================================

alter table public.empleados add column if not exists puesto text;

-- Turno cortado: más de un horario por día y persona.
alter table public.horarios drop constraint if exists horario_un_dia;
create index if not exists horarios_empleado_fecha on public.horarios (empleado_id, fecha);

-- Pagos: el detalle que se pagó y el movimiento que generó.
alter table public.fichaje_pagos add column if not exists pagado_el date;
alter table public.fichaje_pagos add column if not exists detalle jsonb;
alter table public.fichaje_pagos add column if not exists movimiento_id bigint;

-- ---------- registro de correcciones ----------

create table if not exists public.jornadas_cambios (
    id bigint generated always as identity primary key,
    tabla text not null check (tabla in ('jornadas', 'pausas')),
    fila_id bigint not null,
    jornada_id bigint,
    empleado_id bigint,
    accion text not null check (accion in ('alta', 'cambio', 'baja')),
    antes jsonb,
    despues jsonb,
    hecho_en timestamptz not null default now()
);
create index if not exists jornadas_cambios_jornada on public.jornadas_cambios (jornada_id);
alter table public.jornadas_cambios enable row level security;
revoke all on public.jornadas_cambios from anon;
drop policy if exists "el dueño lee" on public.jornadas_cambios;
create policy "el dueño lee" on public.jornadas_cambios for select to authenticated
    using (auth.uid() = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid);

-- Sólo se registra lo que hace el dueño (lo que ficha el equipo no es "corrección").
create or replace function public.jornadas_registrar_cambio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    fila jsonb := to_jsonb(coalesce(new, old));
    jor bigint;
    emp bigint;
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return coalesce(new, old);
    end if;
    if tg_table_name = 'jornadas' then
        jor := (fila ->> 'id')::bigint;
        emp := (fila ->> 'empleado_id')::bigint;
    else
        jor := (fila ->> 'jornada_id')::bigint;
        select empleado_id into emp from public.jornadas where id = jor;
    end if;
    insert into public.jornadas_cambios (tabla, fila_id, jornada_id, empleado_id, accion, antes, despues)
    values (tg_table_name, (fila ->> 'id')::bigint, jor, emp,
            case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
            case when tg_op <> 'INSERT' then to_jsonb(old) end,
            case when tg_op <> 'DELETE' then to_jsonb(new) end);
    return coalesce(new, old);
end;
$$;

-- ---------- período pagado = congelado ----------

create or replace function public.fichaje_periodo_pagado(p_empleado_id bigint, p_entrada timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.fichaje_pagos p
        where p.empleado_id = p_empleado_id
          and (p_entrada at time zone 'America/Argentina/Buenos_Aires')::date between p.desde and p.hasta);
$$;

create or replace function public.jornadas_congeladas() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    emp bigint;
    ent timestamptz;
begin
    if tg_table_name = 'jornadas' then
        if tg_op <> 'INSERT' and public.fichaje_periodo_pagado(old.empleado_id, old.entrada) then
            raise exception 'periodo_pagado' using hint = 'Esa jornada está en un período ya pagado: anulá el pago para corregirla.';
        end if;
        if tg_op <> 'DELETE' and public.fichaje_periodo_pagado(new.empleado_id, new.entrada) then
            raise exception 'periodo_pagado' using hint = 'Ese día está en un período ya pagado: anulá el pago para corregirlo.';
        end if;
    else
        select j.empleado_id, j.entrada into emp, ent from public.jornadas j where j.id = coalesce(new.jornada_id, old.jornada_id);
        if emp is not null and public.fichaje_periodo_pagado(emp, ent) then
            raise exception 'periodo_pagado' using hint = 'Esa pausa está en un período ya pagado: anulá el pago para corregirla.';
        end if;
    end if;
    return coalesce(new, old);
end;
$$;

drop trigger if exists jornadas_congeladas on public.jornadas;
create trigger jornadas_congeladas before insert or update or delete on public.jornadas
    for each row execute function public.jornadas_congeladas();
drop trigger if exists pausas_congeladas on public.pausas;
create trigger pausas_congeladas before insert or update or delete on public.pausas
    for each row execute function public.jornadas_congeladas();
drop trigger if exists jornadas_cambios on public.jornadas;
create trigger jornadas_cambios after insert or update or delete on public.jornadas
    for each row execute function public.jornadas_registrar_cambio();
drop trigger if exists pausas_cambios on public.pausas;
create trigger pausas_cambios after insert or update or delete on public.pausas
    for each row execute function public.jornadas_registrar_cambio();

-- ---------- liquidación ----------

-- Una fila por empleado con jornadas cerradas en el período (más los activos sin horas).
create or replace function public.liquidacion(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    r jsonb;
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        raise exception 'sin_permiso';
    end if;
    with jor as (
        select j.id, j.empleado_id, j.lugar, j.entrada, j.salida, j.doble,
               (j.entrada at time zone 'America/Argentina/Buenos_Aires')::date as dia,
               public.fichaje_minutos(j.id) as neto,
               public.fichaje_minutos_pausa(j.id) as pausa
        from public.jornadas j
        where j.salida is not null
          and (j.entrada at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta
    ), con_bono as (
        select jor.*, b.monto_por_hora as bono_hora
        from jor
        left join public.bonos_dia b on b.fecha = jor.dia
            and exists (select 1 from public.bonos_dia_empleados be where be.bono_id = b.id and be.empleado_id = jor.empleado_id)
    ), por_emp as (
        select e.id as empleado_id, e.nombre, e.apellido, e.activo, ep.valor_hora,
               coalesce(sum(c.neto), 0)::integer as minutos,
               coalesce(sum(c.neto) filter (where c.doble), 0)::integer as minutos_dobles,
               coalesce(sum(c.neto) filter (where c.bono_hora is not null), 0)::integer as minutos_bono,
               -- Como la app vieja: se suman los minutos de cada monto por hora y se redondea una vez.
               coalesce((select sum(round(bm.minutos * bm.bono_hora / 60.0, 2))
                         from (select c2.bono_hora, sum(c2.neto) as minutos from con_bono c2
                               where c2.empleado_id = e.id and c2.bono_hora is not null group by c2.bono_hora) bm), 0) as monto_bono,
               coalesce(jsonb_agg(jsonb_build_object(
                   'id', c.id, 'dia', c.dia, 'lugar', c.lugar, 'entrada', c.entrada, 'salida', c.salida,
                   'minutos', c.neto, 'pausa', c.pausa, 'doble', c.doble, 'bono_hora', c.bono_hora)
                   order by c.entrada) filter (where c.id is not null), '[]'::jsonb) as jornadas,
               count(*) filter (where c.id is not null) as n
        from public.empleados e
        left join con_bono c on c.empleado_id = e.id
        left join public.empleados_pago ep on ep.empleado_id = e.id
        group by e.id, e.nombre, e.apellido, e.activo, ep.valor_hora
    )
    select coalesce(jsonb_agg(jsonb_build_object(
               'empleado_id', p.empleado_id, 'nombre', p.nombre, 'apellido', p.apellido, 'activo', p.activo,
               'valor_hora', p.valor_hora,
               'minutos', p.minutos, 'minutos_dobles', p.minutos_dobles, 'minutos_pagables', p.minutos + p.minutos_dobles,
               'monto_horas', case when p.valor_hora is null then null else round(p.minutos * p.valor_hora / 60.0, 2) end,
               'monto_dobles', case when p.valor_hora is null then null else round(p.minutos_dobles * p.valor_hora / 60.0, 2) end,
               'minutos_bono', p.minutos_bono, 'monto_bono', p.monto_bono,
               'total', case when p.valor_hora is null then null else
                   round(p.minutos * p.valor_hora / 60.0, 2) + round(p.minutos_dobles * p.valor_hora / 60.0, 2) + p.monto_bono end,
               'jornadas', p.jornadas,
               'abiertas', (select count(*) from public.jornadas j2 where j2.empleado_id = p.empleado_id and j2.salida is null
                            and (j2.entrada at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta),
               'pago', (select jsonb_build_object('id', fp.id, 'desde', fp.desde, 'hasta', fp.hasta, 'monto', fp.monto,
                                                  'monto_bono', fp.monto_bono, 'pagado_el', coalesce(fp.pagado_el, (fp.creado_en at time zone 'America/Argentina/Buenos_Aires')::date),
                                                  'movimiento_id', fp.movimiento_id)
                        from public.fichaje_pagos fp
                        where fp.empleado_id = p.empleado_id and fp.desde <= p_hasta and fp.hasta >= p_desde
                        order by fp.desde limit 1))
               order by p.minutos desc, p.nombre), '[]'::jsonb)
      into r
      from por_emp p
     where p.n > 0 or p.activo;
    return r;
end;
$$;

-- Marcar pagado: guarda la liquidación tal cual y crea el egreso de Sueldos.
create or replace function public.dueno_registrar_pago(p_empleado_id bigint, p_desde date, p_hasta date, p_fecha_pago date default null, p_nota text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    fila jsonb;
    hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
    fecha_pago date := coalesce(p_fecha_pago, hoy);
    pago_id bigint;
    mov_id bigint;
    nombre text;
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    if p_desde is null or p_hasta is null or p_hasta < p_desde then
        return jsonb_build_object('ok', false, 'error', 'periodo_invalido');
    end if;
    if exists (select 1 from public.fichaje_pagos where empleado_id = p_empleado_id and desde <= p_hasta and hasta >= p_desde) then
        return jsonb_build_object('ok', false, 'error', 'ya_pagado');
    end if;
    if exists (select 1 from public.jornadas where empleado_id = p_empleado_id and salida is null
               and (entrada at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta) then
        return jsonb_build_object('ok', false, 'error', 'jornada_abierta');
    end if;
    select x into fila from jsonb_array_elements(public.liquidacion(p_desde, p_hasta)) x
     where (x ->> 'empleado_id')::bigint = p_empleado_id;
    if fila is null or (fila ->> 'minutos')::integer = 0 then
        return jsonb_build_object('ok', false, 'error', 'sin_horas');
    end if;
    if fila ->> 'valor_hora' is null then
        return jsonb_build_object('ok', false, 'error', 'sin_valor_hora');
    end if;

    nombre := fila ->> 'nombre';
    insert into public.fichaje_pagos (empleado_id, desde, hasta, minutos_trabajados, minutos_dobles, minutos_pagables,
                                      valor_hora, monto, minutos_bono, monto_bono, nota, creado_por, pagado_el, detalle)
    values (p_empleado_id, p_desde, p_hasta, (fila ->> 'minutos')::integer, (fila ->> 'minutos_dobles')::integer,
            (fila ->> 'minutos_pagables')::integer, (fila ->> 'valor_hora')::numeric, (fila ->> 'total')::numeric,
            (fila ->> 'minutos_bono')::integer, (fila ->> 'monto_bono')::numeric, p_nota, 'Gestión', fecha_pago, fila)
    returning id into pago_id;

    insert into public.fin_movimientos (fecha, tipo, categoria_id, descripcion, contraparte, monto, origen, origen_ref, notas)
    values (fecha_pago, 'egreso', 'sueldos', nombre, nombre, (fila ->> 'total')::numeric, 'manual', 'pago_empleado:' || pago_id,
            format('Sueldo del %s al %s (%s h %s min%s). Generado al marcar pagado en Equipo.',
                   to_char(p_desde, 'DD/MM'), to_char(p_hasta, 'DD/MM'),
                   (fila ->> 'minutos')::integer / 60, (fila ->> 'minutos')::integer % 60,
                   case when (fila ->> 'monto_bono')::numeric > 0 then ', con bono' else '' end))
    returning id into mov_id;

    update public.fichaje_pagos set movimiento_id = mov_id where id = pago_id;
    return jsonb_build_object('ok', true, 'pago_id', pago_id, 'movimiento_id', mov_id, 'total', (fila ->> 'total')::numeric);
end;
$$;

-- Anular un pago: borra el egreso que generó y descongela el período.
create or replace function public.dueno_anular_pago(p_pago_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    p public.fichaje_pagos;
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    select * into p from public.fichaje_pagos where id = p_pago_id;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
    delete from public.fin_movimientos where origen_ref = 'pago_empleado:' || p.id;
    delete from public.fichaje_pagos where id = p.id;
    return jsonb_build_object('ok', true, 'movimiento_borrado', p.movimiento_id is not null);
end;
$$;

do $$
declare f text;
begin
    foreach f in array array['jornadas_registrar_cambio()', 'jornadas_congeladas()', 'fichaje_periodo_pagado(bigint, timestamptz)'] loop
        execute format('revoke all on function public.%s from public, anon, authenticated', f);
    end loop;
    foreach f in array array['liquidacion(date, date)', 'dueno_registrar_pago(bigint, date, date, date, text)', 'dueno_anular_pago(bigint)'] loop
        execute format('revoke all on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end;
$$;

-- Minutos como la app vieja: se descartan los segundos de la jornada y de
-- cada pausa por separado (así la liquidación da igual a los pagos viejos).
create or replace function public.fichaje_minutos_pausa(p_jornada_id bigint) returns integer
language sql stable set search_path = '' as $$
    select coalesce(sum(floor(extract(epoch from (coalesce(p.fin, j.salida, now()) - p.inicio)) / 60)), 0)::integer
    from public.pausas p join public.jornadas j on j.id = p.jornada_id
    where p.jornada_id = p_jornada_id;
$$;
create or replace function public.fichaje_minutos(p_jornada_id bigint) returns integer
language sql stable set search_path = '' as $$
    select greatest(0, floor(extract(epoch from (coalesce(j.salida, now()) - j.entrada)) / 60)::integer
                       - public.fichaje_minutos_pausa(j.id))
    from public.jornadas j where j.id = p_jornada_id;
$$;
revoke all on function public.fichaje_minutos(bigint) from public, anon, authenticated;
revoke all on function public.fichaje_minutos_pausa(bigint) from public, anon, authenticated;

-- Gestión sólo necesita saber SI tiene PIN (el hash nunca sale de la base):
-- campo calculado que se pide como `tiene_pin` en el select.
create or replace function public.tiene_pin(e public.empleados) returns boolean
language sql stable set search_path = '' as $$ select e.pin_hash is not null $$;
revoke all on function public.tiene_pin(public.empleados) from public, anon;
grant execute on function public.tiene_pin(public.empleados) to authenticated;
