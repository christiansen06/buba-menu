-- =====================================================================
-- PARTE 52 — El conteo cuenta el "pagado con caja" junto con su cierre
--
-- Correr en el editor SQL de Supabase, como las partes anteriores.
--
-- saldo_conteo deja afuera lo de un cierre de caja que se cargó después de
-- contar la plata. Miraba cuándo se creó cada movimiento del cierre por
-- separado: si se corregía el cierre al otro día y aparecía un "pagado con
-- caja" nuevo, el gasto quedaba afuera pero el cierre (que ya lo sumaba)
-- quedaba adentro, y el conteo mostraba una diferencia que no existía
-- (−4.000 en el conteo del 20/10 por Danfre).
--
-- Ahora se mira cuándo se creó el cierre del día (cierre:fecha:unidad), y
-- todas sus partes (envíos, Uber, PeYa, pagado con caja) van con él.
-- Para volver atrás: correr de nuevo saldo_conteo de la parte 47.
-- =====================================================================

create or replace function public.saldo_conteo(p_id bigint)
 returns numeric
 language sql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
  -- Lo que Gestión esperaba al momento de contar. Si el conteo se hizo el mismo
  -- día que dice su fecha, se deja afuera lo de ese día que se cargó después:
  --   · lo de un cierre de caja (venta, envíos, Uber, PeYa, pagado con caja)
  --     cuando ese cierre se hizo después del conteo. Se mira cuándo se creó
  --     el cierre del día, no cada parte: si se corrige el cierre y aparece un
  --     "pagado con caja" nuevo, va junto con el cierre.
  --   · lo que pagó otra persona y se le devolvió ese día, después de contar.
  select public.saldo_al(c.fecha) - coalesce((
           select sum(case mv.tipo when 'ingreso' then mv.monto else -mv.monto end)
             from public.fin_movimientos mv
             join public.fin_categorias cat on cat.id = mv.categoria_id
            where cat.grupo <> 'saldo'
              and (c.creado_en at time zone 'America/Argentina/Buenos_Aires')::date = c.fecha
              and (   (mv.origen = 'cierre' and mv.pagado_por is null and mv.fecha = c.fecha
                       and coalesce((select m2.creado_en from public.fin_movimientos m2
                                      where m2.origen_ref = 'cierre:' || mv.fecha || ':' || coalesce(mv.unidad, 'local')),
                                    mv.creado_en) > c.creado_en)
                   or (mv.pagado_por is not null and mv.devuelto_el = c.fecha and mv.devuelto_en > c.creado_en))), 0)
    from public.fin_conteos c
   where c.id = p_id;
$function$;
