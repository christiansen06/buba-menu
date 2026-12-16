-- =============================================
-- Parte 54: Cumple de BüBa (21/12/2026) — 2da unidad al 50% por la app.
--
-- Hasta ahora el descuento de un pedido sólo se anotaba si venía del
-- mostrador. El día del cumple la promo la calcula el menú para los pedidos
-- por la app (canal QR) en el local: p_total ya llega con el descuento y
-- esto anota cuánto fue, igual que con los cupones del mostrador.
--
-- Sólo se acepta para el canal QR si es ESA promo (la nota exacta), del
-- local, y el pedido es del 21/12/2026 en hora de Argentina. Cualquier otro
-- día o canal se comporta exactamente igual que antes.
-- =============================================

create or replace function public.registrar_pedido_completo(
  p_total integer, p_items jsonb, p_medio_pago text, p_unidad text, p_canal text, p_id uuid,
  p_creado_en timestamp with time zone, p_envio integer default 0, p_posnet_tipo text default null::text,
  p_descuento jsonb default null::jsonb, p_aclaracion text default null::text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id    uuid;
  v_tipo  text;
  v_valor numeric;
  v_nota  text;
  v_sub   integer;
  v_desc  integer;
  v_acl   text;
  v_dia   date;
  v_peya  boolean := p_medio_pago = 'pedidosya_efectivo' and p_canal = 'mostrador' and coalesce(p_unidad, 'local') = 'local';
begin
  if p_envio is null or p_envio < 0 or p_envio > 100000 then
    raise exception 'Envío inválido';
  end if;
  -- PeYa en efectivo (parte 45): para la caja es efectivo; queda marcado
  -- para que el informe de PedidosYa lo reemplace por el pedido real.
  v_id := public.registrar_pedido(p_total, p_items, case when v_peya then 'efectivo' else p_medio_pago end, p_unidad, p_canal, p_id, p_creado_en);
  -- Aclaración del cliente (parte 50), de cualquier canal. Un reintento no la pisa.
  v_acl := left(nullif(btrim(coalesce(p_aclaracion, '')), ''), 300);
  if v_acl is not null then
    update public.pedidos set aclaracion = v_acl where id = v_id and aclaracion is null;
  end if;
  if v_peya then
    update public.pedidos set peya_efectivo = true where id = v_id and not peya_efectivo;
    return v_id;
  end if;
  if p_canal = 'mostrador' then
    if p_envio > 0 and coalesce(p_unidad, 'local') = 'local' then
      update public.pedidos set envio = least(p_envio, total) where id = v_id and envio = 0;
    end if;
    if p_medio_pago = 'posnet' and p_posnet_tipo in ('tarjeta', 'qr') then
      update public.pedidos set posnet_tipo = p_posnet_tipo where id = v_id and posnet_tipo is null and medio_pago = 'posnet';
    end if;
    if p_descuento is not null and jsonb_typeof(p_descuento) = 'object' and (p_descuento->>'tipo') is not null then
      v_tipo := p_descuento->>'tipo';
      v_valor := (p_descuento->>'valor')::numeric;
      v_nota := left(nullif(btrim(coalesce(p_descuento->>'nota', '')), ''), 120);
      if v_tipo in ('monto', 'porcentaje', 'tarjeta') and v_valor > 0 then
        select coalesce(sum(cantidad * coalesce(precio_unitario, 0)), 0) into v_sub from public.pedido_items where pedido_id = v_id;
        v_desc := case when v_tipo = 'porcentaje' then round(v_sub * least(v_valor, 100) / 100.0) else round(v_valor) end;
        v_desc := greatest(0, least(v_desc, v_sub));
        update public.pedidos
           set descuento = v_desc, descuento_tipo = v_tipo, descuento_valor = v_valor, descuento_nota = v_nota
         where id = v_id and descuento = 0;
      end if;
    end if;
  elsif p_canal = 'qr' and coalesce(p_unidad, 'local') = 'local'
        and p_descuento is not null and jsonb_typeof(p_descuento) = 'object'
        and p_descuento->>'tipo' = 'monto'
        and p_descuento->>'nota' = 'Cumple BüBa 2 años · 2da unidad al 50%' then
    -- Cumple de BüBa (parte 54): sólo pedidos del 21/12/2026 en hora de Argentina.
    select (creado_en at time zone 'America/Argentina/Buenos_Aires')::date into v_dia from public.pedidos where id = v_id;
    v_valor := (p_descuento->>'valor')::numeric;
    if v_dia = date '2026-12-21' and v_valor > 0 then
      select coalesce(sum(cantidad * coalesce(precio_unitario, 0)), 0) into v_sub from public.pedido_items where pedido_id = v_id;
      -- Nunca más de la mitad de los productos: es lo máximo que puede dar la promo.
      v_desc := greatest(0, least(round(v_valor)::integer, v_sub / 2));
      update public.pedidos
         set descuento = v_desc, descuento_tipo = 'monto', descuento_valor = v_valor,
             descuento_nota = left(p_descuento->>'nota', 120)
       where id = v_id and descuento = 0;
    end if;
  end if;
  return v_id;
end;
$function$;
