-- =============================================
-- Parte 56: fichaje (app BüBa Equipo + Gestión).
--
-- Reemplaza a la app vieja de control horario (Java en Render + Neon).
-- El empleado ficha desde el celular o el iPad con la cuenta Equipo
-- (compartida): se identifica con SU PIN, que se verifica acá, en la base.
--
--   · empleados  — nombre, PIN (sólo el hash bcrypt), bloqueo.
--   · jornadas   — entrada/salida, lugar (local o food_truck), aparato.
--   · pausas     — dentro de una jornada.
--   · horarios   — el horario de la semana que arma el dueño (franco y nota).
--
-- Reglas:
--   · Nada de plata acá (ni valor hora ni sueldos).
--   · La hora la pone la base (now()); los días se cuentan en hora argentina.
--   · El hash del PIN nunca sale de la base.
--   · 4 PIN fallidos seguidos → el empleado queda BLOQUEADO hasta que el
--     dueño lo desbloquee (no se desbloquea solo).
--   · La cuenta Equipo no toca las tablas: sólo llama a las funciones.
--     El dueño lee y corrige todo (Gestión).
-- =============================================

create table if not exists public.empleados (
    id bigint generated always as identity primary key,
    nombre text not null,
    apellido text,
    activo boolean not null default true,
    pin_hash text,
    intentos_fallidos integer not null default 0,
    bloqueado boolean not null default false,
    bloqueado_en timestamptz,
    orden integer not null default 0,
    neon_id bigint unique,                 -- id en la app vieja (para traer la historia)
    creado_en timestamptz not null default now(),
    actualizado_en timestamptz not null default now()
);

create table if not exists public.jornadas (
    id bigint generated always as identity primary key,
    empleado_id bigint not null references public.empleados (id),
    lugar text not null check (lugar in ('local', 'food_truck')),
    entrada timestamptz not null,
    salida timestamptz,
    corregida boolean not null default false,
    nota text,
    origen text not null default 'app' check (origen in ('app', 'dueno', 'neon')),
    dispositivo text,                      -- desde qué aparato se fichó la entrada
    creado_en timestamptz not null default now(),
    constraint jornada_salida_despues check (salida is null or salida >= entrada)
);
create unique index if not exists jornadas_una_abierta on public.jornadas (empleado_id) where salida is null;
create index if not exists jornadas_empleado_entrada on public.jornadas (empleado_id, entrada);

create table if not exists public.pausas (
    id bigint generated always as identity primary key,
    jornada_id bigint not null references public.jornadas (id) on delete cascade,
    inicio timestamptz not null,
    fin timestamptz,
    constraint pausa_fin_despues check (fin is null or fin >= inicio)
);
create unique index if not exists pausas_una_abierta on public.pausas (jornada_id) where fin is null;
create index if not exists pausas_jornada on public.pausas (jornada_id);

create table if not exists public.horarios (
    id bigint generated always as identity primary key,
    empleado_id bigint not null references public.empleados (id),
    fecha date not null,
    desde time,
    hasta time,                            -- si hasta < desde, termina al día siguiente
    franco boolean not null default false,
    lugar text check (lugar in ('local', 'food_truck')),
    nota text,
    creado_en timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    constraint horario_un_dia unique (empleado_id, fecha),
    constraint horario_completo check (franco or (desde is not null and hasta is not null))
);

-- RLS: sólo el dueño, directo. El equipo pasa por las funciones.
do $$
declare t text;
begin
    foreach t in array array['empleados', 'jornadas', 'pausas', 'horarios'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from anon', t);
        execute format('drop policy if exists "el dueño" on public.%I', t);
        execute format('create policy "el dueño" on public.%I for all to authenticated
            using (auth.uid() = ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid)
            with check (auth.uid() = ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid)', t);
    end loop;
end;
$$;

create or replace function public.fichaje_tocar() returns trigger
language plpgsql set search_path = '' as $$
begin new.actualizado_en := now(); return new; end;
$$;
drop trigger if exists empleados_tocar on public.empleados;
create trigger empleados_tocar before update on public.empleados for each row execute function public.fichaje_tocar();
drop trigger if exists horarios_tocar on public.horarios;
create trigger horarios_tocar before update on public.horarios for each row execute function public.fichaje_tocar();

-- ---------- ayudas internas (no se pueden llamar desde la app) ----------

-- Minutos trabajados de una jornada (sin pausas). Abierta: hasta ahora.
create or replace function public.fichaje_minutos(p_jornada_id bigint) returns integer
language sql stable set search_path = '' as $$
    select greatest(0, floor((
        extract(epoch from (coalesce(j.salida, now()) - j.entrada))
        - coalesce((select sum(extract(epoch from (coalesce(p.fin, j.salida, now()) - p.inicio)))
                    from public.pausas p where p.jornada_id = j.id), 0)
    ) / 60))::integer
    from public.jornadas j where j.id = p_jornada_id;
$$;

create or replace function public.fichaje_minutos_pausa(p_jornada_id bigint) returns integer
language sql stable set search_path = '' as $$
    select coalesce(floor(sum(extract(epoch from (coalesce(p.fin, j.salida, now()) - p.inicio))) / 60), 0)::integer
    from public.pausas p join public.jornadas j on j.id = p.jornada_id
    where p.jornada_id = p_jornada_id;
$$;

-- Valida el PIN (con el empleado bloqueado para escritura: dos toques a la
-- vez no se pisan). Devuelve null si está todo bien, o el error en jsonb.
create or replace function public.fichaje_validar(p_empleado_id bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    e public.empleados;
    maximo constant integer := 4;
begin
    if not public.puede_operar_pedidos() then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    select * into e from public.empleados where id = p_empleado_id for update;
    if not found or not e.activo then
        return jsonb_build_object('ok', false, 'error', 'empleado_inactivo');
    end if;
    if e.bloqueado then
        return jsonb_build_object('ok', false, 'error', 'bloqueado');
    end if;
    if e.pin_hash is null then
        return jsonb_build_object('ok', false, 'error', 'sin_pin');
    end if;
    if p_pin is null or extensions.crypt(p_pin, e.pin_hash) <> e.pin_hash then
        update public.empleados
           set intentos_fallidos = intentos_fallidos + 1,
               bloqueado = intentos_fallidos + 1 >= maximo,
               bloqueado_en = case when intentos_fallidos + 1 >= maximo then now() end
         where id = e.id;
        if e.intentos_fallidos + 1 >= maximo then
            return jsonb_build_object('ok', false, 'error', 'bloqueado');
        end if;
        return jsonb_build_object('ok', false, 'error', 'pin_incorrecto', 'intentos_restantes', maximo - e.intentos_fallidos - 1);
    end if;
    if e.intentos_fallidos > 0 then
        update public.empleados set intentos_fallidos = 0 where id = e.id;
    end if;
    return null;
end;
$$;

-- Cómo está el empleado ahora (sin validar: lo llaman las funciones de abajo).
create or replace function public.fichaje_estado_de(p_empleado_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
    j public.jornadas;
    en_pausa boolean;
    hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
    lunes date := hoy - (extract(isodow from hoy)::integer - 1);
    min_hoy integer;
    min_semana integer;
begin
    select * into j from public.jornadas where empleado_id = p_empleado_id and salida is null;
    en_pausa := found and exists (select 1 from public.pausas where jornada_id = j.id and fin is null);

    select coalesce(sum(public.fichaje_minutos(x.id)) filter (where (x.entrada at time zone 'America/Argentina/Buenos_Aires')::date = hoy), 0),
           coalesce(sum(public.fichaje_minutos(x.id)), 0)
      into min_hoy, min_semana
      from public.jornadas x
     where x.empleado_id = p_empleado_id
       and (x.entrada at time zone 'America/Argentina/Buenos_Aires')::date between lunes and hoy;

    return jsonb_build_object(
        'ok', true,
        'nombre', (select nombre from public.empleados where id = p_empleado_id),
        'estado', case when j.id is null then 'fuera' when en_pausa then 'en_pausa' else 'trabajando' end,
        'jornada', case when j.id is null then null else jsonb_build_object(
            'id', j.id, 'lugar', j.lugar, 'entrada', j.entrada,
            'pausas', coalesce((select jsonb_agg(jsonb_build_object('inicio', p.inicio, 'fin', p.fin) order by p.inicio)
                                from public.pausas p where p.jornada_id = j.id), '[]'::jsonb)) end,
        'minutos_hoy', min_hoy,
        'minutos_semana', min_semana
    );
end;
$$;

-- ---------- lo que llama la app BüBa Equipo ----------

-- 1. La lista para elegir el nombre (sin PIN).
create or replace function public.fichaje_empleados() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.puede_operar_pedidos() then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden, nombre)
                     from public.empleados where activo), '[]'::jsonb);
end;
$$;

-- 2. Estado (valida el PIN).
create or replace function public.fichaje_estado(p_empleado_id bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err jsonb;
begin
    err := public.fichaje_validar(p_empleado_id, p_pin);
    if err is not null then return err; end if;
    return public.fichaje_estado_de(p_empleado_id);
end;
$$;

-- 3. Fichar: entrada, salida, pausa_inicio, pausa_fin.
create or replace function public.fichar(p_empleado_id bigint, p_pin text, p_accion text, p_lugar text default null, p_dispositivo text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    err jsonb;
    j public.jornadas;
    ahora timestamptz := now();
    aviso text;
    r jsonb;
begin
    err := public.fichaje_validar(p_empleado_id, p_pin);
    if err is not null then return err; end if;

    select * into j from public.jornadas where empleado_id = p_empleado_id and salida is null for update;

    if p_accion = 'entrada' then
        if j.id is not null then return jsonb_build_object('ok', false, 'error', 'ya_trabajando'); end if;
        if p_lugar is null or p_lugar not in ('local', 'food_truck') then
            return jsonb_build_object('ok', false, 'error', 'lugar_invalido');
        end if;
        insert into public.jornadas (empleado_id, lugar, entrada, dispositivo)
        values (p_empleado_id, p_lugar, ahora, left(p_dispositivo, 80));

    elsif p_accion = 'salida' then
        if j.id is null then return jsonb_build_object('ok', false, 'error', 'sin_jornada'); end if;
        if ahora - j.entrada > interval '16 hours' then aviso := 'jornada_larga'; end if;
        update public.pausas set fin = ahora where jornada_id = j.id and fin is null;
        update public.jornadas set salida = ahora where id = j.id;

    elsif p_accion = 'pausa_inicio' then
        if j.id is null then return jsonb_build_object('ok', false, 'error', 'sin_jornada'); end if;
        if exists (select 1 from public.pausas where jornada_id = j.id and fin is null) then
            return jsonb_build_object('ok', false, 'error', 'ya_en_pausa');
        end if;
        insert into public.pausas (jornada_id, inicio) values (j.id, ahora);

    elsif p_accion = 'pausa_fin' then
        if j.id is null then return jsonb_build_object('ok', false, 'error', 'sin_jornada'); end if;
        update public.pausas set fin = ahora where jornada_id = j.id and fin is null;
        if not found then return jsonb_build_object('ok', false, 'error', 'sin_pausa'); end if;

    else
        return jsonb_build_object('ok', false, 'error', 'accion_invalida');
    end if;

    r := public.fichaje_estado_de(p_empleado_id) || jsonb_build_object('hora', ahora);
    if aviso is not null then r := r || jsonb_build_object('aviso', aviso); end if;
    return r;
end;
$$;

-- 4. Mis horas en un rango (hasta 93 días). Una jornada cuenta el día en que empezó.
create or replace function public.fichaje_mis_horas(p_empleado_id bigint, p_pin text, p_desde date, p_hasta date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    err jsonb;
    dias jsonb;
begin
    err := public.fichaje_validar(p_empleado_id, p_pin);
    if err is not null then return err; end if;
    if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 93 then
        return jsonb_build_object('ok', false, 'error', 'rango_invalido');
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
               'fecha', (j.entrada at time zone 'America/Argentina/Buenos_Aires')::date,
               'lugar', j.lugar, 'entrada', j.entrada, 'salida', j.salida,
               'minutos_pausa', public.fichaje_minutos_pausa(j.id),
               'minutos_trabajados', public.fichaje_minutos(j.id)) order by j.entrada), '[]'::jsonb)
      into dias
      from public.jornadas j
     where j.empleado_id = p_empleado_id
       and (j.entrada at time zone 'America/Argentina/Buenos_Aires')::date between p_desde and p_hasta;
    return jsonb_build_object('ok', true, 'dias', dias,
        'total_minutos', coalesce((select sum((d ->> 'minutos_trabajados')::integer) from jsonb_array_elements(dias) d), 0));
end;
$$;

-- 5. El horario de todo el equipo (sin PIN), hasta 62 días.
create or replace function public.fichaje_horario(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if not public.puede_operar_pedidos() then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 62 then
        return jsonb_build_object('ok', false, 'error', 'rango_invalido');
    end if;
    return coalesce((select jsonb_agg(jsonb_build_object(
               'fecha', h.fecha, 'empleado_id', h.empleado_id, 'nombre', e.nombre,
               'desde', h.desde, 'hasta', h.hasta, 'franco', h.franco, 'lugar', h.lugar, 'nota', h.nota)
               order by h.fecha, e.orden, e.nombre)
            from public.horarios h join public.empleados e on e.id = h.empleado_id
            where e.activo and h.fecha between p_desde and p_hasta), '[]'::jsonb);
end;
$$;

-- 6. Cambiar el propio PIN (el nuevo: 4 números).
create or replace function public.fichaje_cambiar_pin(p_empleado_id bigint, p_pin_actual text, p_pin_nuevo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err jsonb;
begin
    err := public.fichaje_validar(p_empleado_id, p_pin_actual);
    if err is not null then return err; end if;
    if p_pin_nuevo is null or p_pin_nuevo !~ '^[0-9]{4}$' then
        return jsonb_build_object('ok', false, 'error', 'pin_invalido');
    end if;
    update public.empleados set pin_hash = extensions.crypt(p_pin_nuevo, extensions.gen_salt('bf')) where id = p_empleado_id;
    return jsonb_build_object('ok', true);
end;
$$;

-- ---------- sólo el dueño (Gestión) ----------

-- Poner o resetear el PIN de un empleado (de 4 a 6 números). También lo desbloquea.
create or replace function public.dueno_poner_pin(p_empleado_id bigint, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'error', 'pin_invalido');
    end if;
    update public.empleados
       set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), intentos_fallidos = 0, bloqueado = false, bloqueado_en = null
     where id = p_empleado_id;
    if not found then return jsonb_build_object('ok', false, 'error', 'empleado_inactivo'); end if;
    return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.dueno_desbloquear(p_empleado_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    update public.empleados set intentos_fallidos = 0, bloqueado = false, bloqueado_en = null where id = p_empleado_id;
    return jsonb_build_object('ok', found);
end;
$$;

-- Permisos de ejecución: nadie sin sesión; las ayudas internas, nadie desde la app.
do $$
declare f text;
begin
    foreach f in array array[
        'fichaje_minutos(bigint)', 'fichaje_minutos_pausa(bigint)', 'fichaje_validar(bigint, text)', 'fichaje_estado_de(bigint)'] loop
        execute format('revoke all on function public.%s from public, anon, authenticated', f);
    end loop;
    foreach f in array array[
        'fichaje_empleados()', 'fichaje_estado(bigint, text)', 'fichar(bigint, text, text, text, text)',
        'fichaje_mis_horas(bigint, text, date, date)', 'fichaje_horario(date, date)',
        'fichaje_cambiar_pin(bigint, text, text)', 'dueno_poner_pin(bigint, text)', 'dueno_desbloquear(bigint)'] loop
        execute format('revoke all on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end;
$$;
