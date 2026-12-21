-- =============================================
-- Parte 62: cumple de BüBa, anular un sorteo y no contar pedidos cancelados
--
--   · cumple_anular_sorteo(p_id): borra un sorteo que quedó sin cerrar
--     (se tocó "Sortear" sin querer). Si era el único, la participación
--     vuelve a abrirse (cumple_abierto mira si hay sorteos).
--   · cumple_resumen(): los números cuyo pedido se canceló (y no tienen otro
--     pedido vivo) ya no cuentan como participantes ni giran en la tablet.
--     cumple_sortear ya no los elegía desde la parte 61.
--
-- Sólo estructura. Sólo cuentas que operan pedidos.
-- =============================================

-- ¿Este número entra al sorteo? Participa y, si entró por un pedido, ese
-- pedido (u otro con el mismo número) no está cancelado.
create or replace function public.cumple_vale(p_numero integer) returns boolean
language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.cumple_cupones k
         where k.numero = p_numero
           and k.participa_en is not null
           and (k.como is distinct from 'pedido'
                or exists (select 1 from public.pedidos p where p.cumple_cupon = k.numero and p.estado is distinct from 'cancelado'))
    );
$$;

create or replace function public.cumple_anular_sorteo(p_id bigint) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    if not public.puede_operar_pedidos() then return jsonb_build_object('ok', false, 'error', 'sin_permiso'); end if;
    delete from public.cumple_sorteo where id = p_id and resultado = 'pendiente';
    if not found then return jsonb_build_object('ok', false, 'error', 'no_pendiente'); end if;
    return jsonb_build_object('ok', true, 'abierto', public.cumple_abierto());
end;
$$;

create or replace function public.cumple_resumen() returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    if not public.puede_operar_pedidos() then return jsonb_build_object('ok', false, 'error', 'sin_permiso'); end if;
    return jsonb_build_object(
        'ok', true,
        'es_hoy', public.cumple_es_hoy(),
        'abierto', public.cumple_abierto(),
        'cupones', (select count(*) from public.cumple_cupones),
        'participan', (select count(*) from public.cumple_cupones k where public.cumple_vale(k.numero)),
        'cancelados', (select count(*) from public.cumple_cupones k where k.participa_en is not null and not public.cumple_vale(k.numero)),
        'por_como', (select coalesce(jsonb_object_agg(como, n), '{}'::jsonb)
                       from (select k.como, count(*) n from public.cumple_cupones k where public.cumple_vale(k.numero) group by k.como) x),
        'numeros', (select coalesce(jsonb_agg(k.numero order by k.numero), '[]'::jsonb) from public.cumple_cupones k where public.cumple_vale(k.numero)),
        'sorteos', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'numero', s.numero, 'codigo', k.codigo, 'resultado', s.resultado,
                                                                 'hora', to_char(s.sorteado_en at time zone 'America/Argentina/Buenos_Aires', 'HH24:MI')) order by s.id), '[]'::jsonb)
                      from public.cumple_sorteo s join public.cumple_cupones k on k.numero = s.numero)
    );
end;
$$;

revoke all on function public.cumple_vale(integer), public.cumple_anular_sorteo(bigint) from public, anon;
grant execute on function public.cumple_anular_sorteo(bigint) to authenticated;
