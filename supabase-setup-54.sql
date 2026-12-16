-- =============================================
-- Parte 54: cuenta Equipo (tablets del local y del truck).
--
-- Una cuenta compartida para el equipo que SÓLO puede:
--   · ver los pedidos (con sus productos) y operarlos desde el panel:
--     cobrar, editar, cancelar (con PIN), reactivar, cambiar de unidad u hora;
--   · marcar productos e insumos sin stock.
-- NO puede ver ni tocar plata, cierres, conteos, costos, recetas, Uber,
-- PedidosYa ni Gestión: todas esas tablas siguen siendo sólo del dueño.
-- El PIN del panel lo cambia sólo el dueño.
-- =============================================

-- ¿Quien llama puede operar pedidos? El dueño o la cuenta Equipo.
create or replace function public.puede_operar_pedidos() returns boolean
language sql stable set search_path = '' as $$
    select coalesce(auth.uid() in (
        'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid,   -- dueño
        '0a57b234-eaef-4aa3-8283-763cc36b61b1'::uuid    -- equipo
    ), false);
$$;
revoke all on function public.puede_operar_pedidos() from public, anon;
grant execute on function public.puede_operar_pedidos() to authenticated;

-- Pedidos y sus productos: el equipo los lee (el panel los lista).
drop policy if exists "el equipo lee pedidos" on public.pedidos;
create policy "el equipo lee pedidos" on public.pedidos
    for select to authenticated using (public.puede_operar_pedidos());

drop policy if exists "el equipo lee items" on public.pedido_items;
create policy "el equipo lee items" on public.pedido_items
    for select to authenticated using (public.puede_operar_pedidos());

-- Stock: el equipo marca productos e insumos agotados.
drop policy if exists "el equipo marca disponibilidad" on public.disponibilidad;
create policy "el equipo marca disponibilidad" on public.disponibilidad
    for all to authenticated using (public.puede_operar_pedidos()) with check (public.puede_operar_pedidos());

drop policy if exists "el equipo marca insumos" on public.insumos;
create policy "el equipo marca insumos" on public.insumos
    for all to authenticated using (public.puede_operar_pedidos()) with check (public.puede_operar_pedidos());

-- Las funciones del panel: donde decían "sólo el dueño", ahora dueño o equipo.
-- (establecer_pin_panel queda sólo para el dueño.)
do $$
declare
    f text;
    def text;
begin
    foreach f in array array['registrar_cobro', 'registrar_cobro_posnet', 'reactivar_pedido', 'cancelar_pedido',
                             'editar_pedido', 'mover_pedido_unidad', 'cambiar_fecha_pedido', 'hay_pin_panel'] loop
        select pg_get_functiondef(p.oid) into def
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = f;
        if def is null then raise exception 'No existe la función %', f; end if;
        if position('auth.uid() is distinct from ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid' in def) = 0 then
            raise notice '% ya estaba actualizada', f;
            continue;
        end if;
        execute replace(def, 'auth.uid() is distinct from ''ed9986b4-4135-4da3-9fc2-0eb46a7e1e11''::uuid',
                        'not public.puede_operar_pedidos()');
    end loop;
end;
$$;
