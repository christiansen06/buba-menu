-- =============================================
-- Parte 65: costos, etapa 2 — del insumo al producto
--
-- Las cantidades salen de `recetas` (el Recetario): acá sólo va cómo se
-- conecta cada cosa. El cálculo lo hace Gestión (src/dominio/costeo.js).
--
--   · costo_ingredientes (bases): de qué receta sale (receta_id + columna) y
--     cuánto rinde; o composicion [{nombre, cantidad}] si no está en el
--     Recetario (premezcla).
--   · costo_alias: el nombre que usa la receta → el ingrediente ("Foam
--     (base)" → Foam). factor multiplica la cantidad. no_cuenta: no suma.
--   · costo_combos / costo_combo_items: el packaging de cada tipo de producto.
--   · costo_productos: producto de la carta (ids del menú) → receta, columna,
--     prefijo de las líneas (tarjetas con varios cafés), rinde y combo.
--
-- Sólo el dueño. Sólo estructura: las conexiones no van en este repositorio.
-- =============================================

alter table public.costo_ingredientes
    add column receta_id bigint references public.recetas(id) on delete set null,
    add column columna smallint not null default 0 check (columna between 0 and 9),
    add column rinde numeric(12,3) check (rinde > 0),
    add column composicion jsonb check (composicion is null or jsonb_typeof(composicion) = 'array');
create index costo_ingredientes_receta on public.costo_ingredientes (receta_id);

create table public.costo_alias (
    id             bigint generated always as identity primary key,
    nombre         text not null check (char_length(btrim(nombre)) between 1 and 120),
    ingrediente_id bigint references public.costo_ingredientes(id) on delete cascade,
    factor         numeric(10,4) not null default 1 check (factor > 0),
    no_cuenta      boolean not null default false,
    check (no_cuenta = (ingrediente_id is null))
);
create unique index costo_alias_nombre on public.costo_alias (lower(btrim(nombre)));
create index costo_alias_ingrediente on public.costo_alias (ingrediente_id);

create table public.costo_combos (
    id     bigint generated always as identity primary key,
    nombre text not null unique check (char_length(btrim(nombre)) between 1 and 80)
);
create table public.costo_combo_items (
    id        bigint generated always as identity primary key,
    combo_id  bigint not null references public.costo_combos(id) on delete cascade,
    insumo_id bigint not null references public.costo_insumos(id) on delete restrict,
    cantidad  numeric(10,3) not null check (cantidad > 0),
    unique (combo_id, insumo_id)
);
create index costo_combo_items_insumo on public.costo_combo_items (insumo_id);

create table public.costo_productos (
    id           bigint generated always as identity primary key,
    grupo        text not null,
    nombre       text not null,
    categoria_id text not null,
    producto_id  text not null,
    variante     text,
    presentacion text check (presentacion in ('frio', 'caliente')),
    receta_id    bigint references public.recetas(id) on delete set null,
    columna      smallint not null default 0 check (columna between 0 and 9),
    prefijo      text,
    rinde        numeric(12,3) not null default 1 check (rinde > 0),
    combo_id     bigint references public.costo_combos(id) on delete set null,
    orden        integer not null default 0,
    unique nulls not distinct (categoria_id, producto_id, variante, presentacion)
);
create index costo_productos_receta on public.costo_productos (receta_id);
create index costo_productos_combo on public.costo_productos (combo_id);

do $$
declare t text;
begin
    foreach t in array array['costo_alias', 'costo_combos', 'costo_combo_items', 'costo_productos'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('create policy "solo el dueño" on public.%I for all to authenticated using ((select auth.uid()) = %L::uuid) with check ((select auth.uid()) = %L::uuid)',
                       t, 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11', 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11');
        execute format('revoke all on public.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    end loop;
end $$;
