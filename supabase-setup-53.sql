-- =============================================
-- Parte 53: Recetario (Gestión).
--
-- Las recetas (bases y productos) con sus ingredientes, pasos, cómo se
-- entrega y el "OJO". Es dato sensible del negocio: SÓLO la cuenta del
-- dueño la lee y la edita. El contenido NO va en este repo (es público):
-- se carga directo en la base.
--
-- Más adelante la cuenta del equipo va a poder LEER (nunca editar) con una
-- política aparte. Los costos no viven acá.
-- =============================================

create table if not exists public.recetas (
    id bigint generated always as identity primary key,
    nombre text not null,
    tipo text not null check (tipo in ('base', 'producto')),
    categoria text not null,
    subtitulo text not null default '',
    -- Columnas de cantidades (ej. {Mediano, Grande}); vacío = una sola cantidad.
    columnas text[] not null default '{}',
    -- [{ nombre, cantidades: [número|texto|null, …], unidad }]
    ingredientes jsonb not null default '[]'::jsonb,
    pasos text not null default '',
    entrega text not null default '',
    ojo text not null default '',
    orden integer not null default 0,
    activa boolean not null default true,
    creado_en timestamptz not null default now(),
    actualizado_en timestamptz not null default now()
);

alter table public.recetas enable row level security;
revoke all on public.recetas from anon;

drop policy if exists "el dueño" on public.recetas;
create policy "el dueño" on public.recetas
    for all to authenticated
    using (auth.uid() = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid)
    with check (auth.uid() = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid);

create or replace function public.recetas_tocar() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.actualizado_en := now();
    return new;
end;
$$;

drop trigger if exists recetas_tocar on public.recetas;
create trigger recetas_tocar before update on public.recetas
    for each row execute function public.recetas_tocar();
