-- =============================================
-- Parte 55: la cuenta Equipo LEE el recetario (app BüBa Equipo).
--
-- Sólo lectura y sólo las recetas activas. Editar, crear y archivar sigue
-- siendo del dueño (política "el dueño", parte 53). La tabla recetas no
-- tiene costos ni precios: eso vive en tablas que el equipo no ve.
-- =============================================

drop policy if exists "el equipo lee recetas" on public.recetas;
create policy "el equipo lee recetas" on public.recetas
    for select to authenticated
    using (activa and public.puede_operar_pedidos());
