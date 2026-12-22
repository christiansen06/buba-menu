-- =============================================
-- Parte 66: stock de los insumos principales
--
--   hay = último conteo + compras − mermas − lo vendido desde ese conteo
--
-- Lo vendido NO se guarda: Gestión lo calcula con los pedidos y las recetas
-- (src/dominio/stock.js). Así un pedido cancelado se corrige solo y la base
-- no crece con cada venta.
--
--   · stock_insumos: qué insumos se siguen y con cuántos días avisar.
--   · stock_movimientos: conteos, compras y mermas, en la unidad del insumo.
--
-- Sólo el dueño. Sólo estructura: los datos no van en este repositorio.
-- =============================================

create table public.stock_insumos (
    insumo_id   bigint primary key references public.costo_insumos(id) on delete cascade,
    avisar_dias smallint not null default 7 check (avisar_dias between 1 and 60)
);

create table public.stock_movimientos (
    id        bigint generated always as identity primary key,
    insumo_id bigint not null references public.costo_insumos(id) on delete cascade,
    tipo      text not null check (tipo in ('conteo', 'compra', 'merma')),
    cantidad  numeric(12,3) not null check (cantidad >= 0 and (tipo = 'conteo' or cantidad > 0)),
    momento   timestamptz not null default now(),
    nota      text not null default '' check (char_length(nota) <= 200)
);
create index stock_movimientos_insumo on public.stock_movimientos (insumo_id, momento desc);

do $$
declare t text;
begin
    foreach t in array array['stock_insumos', 'stock_movimientos'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('create policy "solo el dueño" on public.%I for all to authenticated using ((select auth.uid()) = %L::uuid) with check ((select auth.uid()) = %L::uuid)',
                       t, 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11', 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11');
        execute format('revoke all on public.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end loop;
end $$;
