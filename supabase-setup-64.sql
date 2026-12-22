-- =============================================
-- Parte 64: costos, etapa 1 — materia prima y packaging
--
-- Reemplaza las hojas Materia_Prima, Packaging (catálogo) y
-- Mercaderia_Actual del Excel BuBa 2.0.
--
--   · costo_insumos: lo que se compra (marca y presentación). El precio
--     vigente (cant_compra, precio_compra, precio_fecha) lo pone solo el
--     trigger con el último precio cargado; no se edita a mano.
--   · costo_precios: historial. Cada compra o cambio de precio es una fila:
--     nunca se pisa el anterior.
--   · costo_ingredientes: el nombre genérico que usan las recetas ("Leche")
--     → el insumo en uso hoy. es_base = lo prepara BüBa (foam, salsas): su
--     costo sale de la receta (etapa 2).
--
-- unidad: g, cc o u. Precio por unidad = precio_compra / cant_compra.
-- Sólo el dueño (la cuenta Equipo no ve costos). Sólo estructura: los datos
-- no van en este repositorio, que es público.
-- =============================================

create table public.costo_insumos (
    id            bigint generated always as identity primary key,
    tipo          text not null check (tipo in ('materia', 'packaging')),
    nombre        text not null check (char_length(btrim(nombre)) between 1 and 120),
    categoria     text not null check (char_length(btrim(categoria)) between 1 and 60),
    unidad        text not null check (unidad in ('g', 'cc', 'u')),
    proveedor     text not null default '' check (char_length(proveedor) <= 80),
    nota          text not null default '' check (char_length(nota) <= 300),
    activo        boolean not null default true,
    cant_compra   numeric(12,3),
    precio_compra numeric(14,2),
    precio_fecha  date,
    creado_en     timestamptz not null default now()
);
create unique index costo_insumos_nombre on public.costo_insumos (lower(btrim(nombre)));

create table public.costo_precios (
    id            bigint generated always as identity primary key,
    insumo_id     bigint not null references public.costo_insumos(id) on delete cascade,
    fecha         date not null,
    cant_compra   numeric(12,3) not null check (cant_compra > 0),
    precio_compra numeric(14,2) not null check (precio_compra >= 0),
    origen        text not null default 'gestion' check (origen in ('gestion', 'excel')),
    nota          text not null default '' check (char_length(nota) <= 200),
    creado_en     timestamptz not null default now()
);
create index costo_precios_insumo on public.costo_precios (insumo_id, fecha desc, id desc);

create table public.costo_ingredientes (
    id        bigint generated always as identity primary key,
    nombre    text not null check (char_length(btrim(nombre)) between 1 and 80),
    unidad    text not null check (unidad in ('g', 'cc', 'u')),
    insumo_id bigint references public.costo_insumos(id) on delete restrict,
    es_base   boolean not null default false,
    nota      text not null default '' check (char_length(nota) <= 200),
    check (not (es_base and insumo_id is not null))
);
create unique index costo_ingredientes_nombre on public.costo_ingredientes (lower(btrim(nombre)));
create index costo_ingredientes_insumo on public.costo_ingredientes (insumo_id);

-- El precio vigente es siempre el de la fecha más nueva del historial.
create function public.costo_precio_vigente() returns trigger
language plpgsql set search_path = ''
as $$
declare
    v_id bigint := case when tg_op = 'DELETE' then old.insumo_id else new.insumo_id end;
    v public.costo_precios;
begin
    select * into v from public.costo_precios where insumo_id = v_id order by fecha desc, id desc limit 1;
    update public.costo_insumos
       set cant_compra = v.cant_compra, precio_compra = v.precio_compra, precio_fecha = v.fecha
     where id = v_id;
    return null;
end;
$$;
create trigger costo_precio_vigente after insert or update or delete on public.costo_precios
    for each row execute function public.costo_precio_vigente();
revoke all on function public.costo_precio_vigente() from public, anon, authenticated;

alter table public.costo_insumos enable row level security;
alter table public.costo_precios enable row level security;
alter table public.costo_ingredientes enable row level security;
create policy "solo el dueño" on public.costo_insumos for all to authenticated
    using ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid)
    with check ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid);
create policy "solo el dueño" on public.costo_precios for all to authenticated
    using ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid)
    with check ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid);
create policy "solo el dueño" on public.costo_ingredientes for all to authenticated
    using ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid)
    with check ((select auth.uid()) = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid);
revoke all on public.costo_insumos, public.costo_precios, public.costo_ingredientes from anon, authenticated;
grant select, insert, update, delete on public.costo_insumos, public.costo_precios, public.costo_ingredientes to authenticated;
