-- =============================================
-- Parte 67: checklist del día (pantalla "Hoy" de BüBa Equipo)
--
--   · checklist_tareas: tareas fijas. Las carga sólo el dueño, en Gestión.
--   · checklist_hechas: quién tildó cada tarea, una fila por tarea y día.
--   · checklist_pendientes: lo que deja anotado el equipo. Sin fecha: quedan
--     a la vista hasta que alguien los tilda.
--
-- La cuenta Equipo no toca las tablas: usa las cinco funciones de abajo, sin
-- PIN. La hora la pone la base. El día de trabajo corta a las 5:00.
-- No junta historia: lo tildado o borrado hace más de una semana se elimina
-- solo, cuando el equipo tilda o anota algo. Lo que nadie tildó, queda.
-- Sólo estructura: las tareas no van en este repositorio.
-- =============================================

create table public.checklist_tareas (
    id             bigint generated always as identity primary key,
    lugar          text not null default 'local' check (lugar in ('local', 'food_truck')),
    momento        text not null check (momento in ('apertura', 'durante', 'cierre')),
    texto          text not null check (texto = btrim(texto) and char_length(texto) between 1 and 200),
    dias           smallint[] check (dias is null or (cardinality(dias) between 1 and 7 and dias <@ '{1,2,3,4,5,6,7}'::smallint[])),
    orden          integer not null default 0,
    activa         boolean not null default true,
    receta_id      bigint references public.recetas(id) on delete set null,
    actualizado_en timestamptz not null default now()
);
create index checklist_tareas_receta on public.checklist_tareas (receta_id);
create trigger checklist_tareas_tocar before update on public.checklist_tareas
    for each row execute function public.fichaje_tocar();

create table public.checklist_hechas (
    id          bigint generated always as identity primary key,
    tarea_id    bigint not null references public.checklist_tareas(id),
    fecha       date not null,
    empleado_id bigint not null references public.empleados(id),
    hecha_en    timestamptz not null default now(),
    unique (tarea_id, fecha)
);
create index checklist_hechas_empleado on public.checklist_hechas (empleado_id);

create table public.checklist_pendientes (
    id          bigint generated always as identity primary key,
    lugar       text not null check (lugar in ('local', 'food_truck')),
    texto       text not null check (texto = btrim(texto) and char_length(texto) between 1 and 200),
    creado_por  bigint not null references public.empleados(id),
    creado_en   timestamptz not null default now(),
    hecho_por   bigint references public.empleados(id),
    hecho_en    timestamptz,
    borrado_por bigint references public.empleados(id),
    borrado_en  timestamptz,
    check ((hecho_por is null) = (hecho_en is null)),
    check ((borrado_por is null) = (borrado_en is null))
);
create index checklist_pendientes_lugar on public.checklist_pendientes (lugar, creado_en);

do $$
declare t text;
begin
    foreach t in array array['checklist_tareas', 'checklist_hechas', 'checklist_pendientes'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('create policy "solo el dueño" on public.%I for all to authenticated using ((select auth.uid()) = %L::uuid) with check ((select auth.uid()) = %L::uuid)',
                       t, 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11', 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11');
        execute format('revoke all on public.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end loop;
end $$;

-- ---------- internas (nadie las llama desde afuera) ----------

/* Día de trabajo de un instante: hora argentina con corte a las 5:00. */
create function public.checklist_fecha(p_momento timestamptz) returns date
language sql stable set search_path to '' as $$
    select ((p_momento at time zone 'America/Argentina/Buenos_Aires') - interval '5 hours')::date;
$$;

/* La lista de un lugar en un día de trabajo. */
create function public.checklist_lista(p_lugar text, p_fecha date) returns jsonb
language sql stable set search_path to '' as $$
    select jsonb_build_object('ok', true, 'fecha', p_fecha, 'lugar', p_lugar,
        'tareas', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', t.id, 'momento', t.momento, 'texto', t.texto, 'orden', t.orden, 'receta_id', t.receta_id,
                       'hecha', case when h.id is null then null else jsonb_build_object('empleado_id', e.id, 'nombre', e.nombre, 'en', h.hecha_en) end)
                   order by array_position(array['apertura', 'durante', 'cierre'], t.momento), t.orden, t.id)
              from public.checklist_tareas t
              left join public.checklist_hechas h on h.tarea_id = t.id and h.fecha = p_fecha
              left join public.empleados e on e.id = h.empleado_id
             where t.activa and t.lugar = p_lugar
               and (t.dias is null or extract(isodow from p_fecha)::smallint = any (t.dias))), '[]'::jsonb),
        'pendientes', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', p.id, 'texto', p.texto,
                       'creado', jsonb_build_object('empleado_id', c.id, 'nombre', c.nombre, 'en', p.creado_en),
                       'hecho', case when p.hecho_en is null then null else jsonb_build_object('empleado_id', q.id, 'nombre', q.nombre, 'en', p.hecho_en) end)
                   order by p.creado_en, p.id)
              from public.checklist_pendientes p
              join public.empleados c on c.id = p.creado_por
              left join public.empleados q on q.id = p.hecho_por
             where p.lugar = p_lugar and p.borrado_en is null
               and (p.hecho_en is null or public.checklist_fecha(p.hecho_en) = p_fecha)), '[]'::jsonb));
$$;

/* Lo que se controla siempre. null = todo bien. Los parámetros que no aplican se pasan válidos. */
create function public.checklist_validar(p_lugar text, p_tipo text, p_empleado_id bigint) returns jsonb
language plpgsql stable set search_path to '' as $$
begin
    if not public.puede_operar_pedidos() then return jsonb_build_object('ok', false, 'error', 'sin_permiso'); end if;
    if p_lugar is null or p_lugar not in ('local', 'food_truck') then return jsonb_build_object('ok', false, 'error', 'lugar_invalido'); end if;
    if p_tipo is null or p_tipo not in ('tarea', 'pendiente') then return jsonb_build_object('ok', false, 'error', 'tipo_invalido'); end if;
    if not exists (select 1 from public.empleados where id = p_empleado_id and activo) then return jsonb_build_object('ok', false, 'error', 'empleado_inactivo'); end if;
    return null;
end;
$$;

/* Borra lo tildado o borrado hace más de 7 días. Los pendientes sin tildar no se tocan. */
create function public.checklist_limpiar() returns void
language sql set search_path to '' as $$
    delete from public.checklist_hechas where fecha < public.checklist_fecha(now()) - 7;
    delete from public.checklist_pendientes where public.checklist_fecha(coalesce(borrado_en, hecho_en)) < public.checklist_fecha(now()) - 7;
$$;

-- ---------- las que usa BüBa Equipo ----------

create function public.checklist_dia(p_lugar text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
    if not public.puede_operar_pedidos() then return jsonb_build_object('ok', false, 'error', 'sin_permiso'); end if;
    if p_lugar is null or p_lugar not in ('local', 'food_truck') then return jsonb_build_object('ok', false, 'error', 'lugar_invalido'); end if;
    return public.checklist_lista(p_lugar, public.checklist_fecha(now()));
end;
$$;

create function public.checklist_tildar(p_lugar text, p_tipo text, p_id bigint, p_empleado_id bigint) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare err jsonb; hoy date := public.checklist_fecha(now());
begin
    err := public.checklist_validar(p_lugar, p_tipo, p_empleado_id);
    if err is not null then return err; end if;
    perform public.checklist_limpiar();
    if p_tipo = 'tarea' then
        perform 1 from public.checklist_tareas
          where id = p_id and lugar = p_lugar and activa and (dias is null or extract(isodow from hoy)::smallint = any (dias));
        if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
        insert into public.checklist_hechas (tarea_id, fecha, empleado_id) values (p_id, hoy, p_empleado_id)
            on conflict (tarea_id, fecha) do nothing;
    else
        perform 1 from public.checklist_pendientes where id = p_id and lugar = p_lugar and borrado_en is null;
        if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
        update public.checklist_pendientes set hecho_por = p_empleado_id, hecho_en = now()
         where id = p_id and hecho_en is null and borrado_en is null;
    end if;
    -- Dos aparatos a la vez: gana el primero; el otro recibe quién la hizo.
    if not found then return jsonb_build_object('ok', false, 'error', 'ya_hecha', 'lista', public.checklist_lista(p_lugar, hoy)); end if;
    return public.checklist_lista(p_lugar, hoy);
end;
$$;

create function public.checklist_destildar(p_lugar text, p_tipo text, p_id bigint, p_empleado_id bigint) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare err jsonb; hoy date := public.checklist_fecha(now());
begin
    err := public.checklist_validar(p_lugar, p_tipo, p_empleado_id);
    if err is not null then return err; end if;
    if p_tipo = 'tarea' then
        perform 1 from public.checklist_tareas where id = p_id and lugar = p_lugar;
        if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
        delete from public.checklist_hechas where tarea_id = p_id and fecha = hoy;
    else
        perform 1 from public.checklist_pendientes where id = p_id and lugar = p_lugar and borrado_en is null;
        if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
        update public.checklist_pendientes set hecho_por = null, hecho_en = null
         where id = p_id and borrado_en is null and hecho_en is not null and public.checklist_fecha(hecho_en) = hoy;
    end if;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_se_puede'); end if;
    return public.checklist_lista(p_lugar, hoy);
end;
$$;

create function public.checklist_agregar_pendiente(p_lugar text, p_texto text, p_empleado_id bigint) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare err jsonb; limpio text := btrim(regexp_replace(coalesce(p_texto, ''), '\s+', ' ', 'g'));
begin
    err := public.checklist_validar(p_lugar, 'pendiente', p_empleado_id);
    if err is not null then return err; end if;
    if char_length(limpio) not between 1 and 200 then return jsonb_build_object('ok', false, 'error', 'texto_invalido'); end if;
    perform public.checklist_limpiar();
    insert into public.checklist_pendientes (lugar, texto, creado_por) values (p_lugar, limpio, p_empleado_id);
    return public.checklist_lista(p_lugar, public.checklist_fecha(now()));
end;
$$;

create function public.checklist_borrar_pendiente(p_lugar text, p_id bigint, p_empleado_id bigint) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare err jsonb;
begin
    err := public.checklist_validar(p_lugar, 'pendiente', p_empleado_id);
    if err is not null then return err; end if;
    perform 1 from public.checklist_pendientes where id = p_id and lugar = p_lugar and borrado_en is null;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_existe'); end if;
    update public.checklist_pendientes set borrado_por = p_empleado_id, borrado_en = now()
     where id = p_id and hecho_en is null and borrado_en is null;
    if not found then return jsonb_build_object('ok', false, 'error', 'no_se_puede'); end if;
    return public.checklist_lista(p_lugar, public.checklist_fecha(now()));
end;
$$;

revoke all on function public.checklist_fecha(timestamptz), public.checklist_lista(text, date), public.checklist_validar(text, text, bigint), public.checklist_limpiar()
    from public, anon, authenticated;
revoke all on function public.checklist_dia(text), public.checklist_tildar(text, text, bigint, bigint), public.checklist_destildar(text, text, bigint, bigint),
    public.checklist_agregar_pendiente(text, text, bigint), public.checklist_borrar_pendiente(text, bigint, bigint) from public, anon;
grant execute on function public.checklist_dia(text), public.checklist_tildar(text, text, bigint, bigint), public.checklist_destildar(text, text, bigint, bigint),
    public.checklist_agregar_pendiente(text, text, bigint), public.checklist_borrar_pendiente(text, bigint, bigint) to authenticated;

notify pgrst, 'reload schema';
