-- =============================================
-- Parte 63: corregir un cobro de QR/tarjeta a efectivo o transferencia
--
-- registrar_cobro cambiaba medio_pago_cobro pero dejaba posnet_tipo
-- ('qr' / 'tarjeta'). Si el pedido había entrado como efectivo o
-- transferencia, el check pedidos_posnet_tipo_valido rechazaba el cambio.
--
--   · Si el cobro deja de ser con posnet, se borra posnet_tipo.
--   · Freno: si esa plata ya figura acreditada (acreditado_el), no deja
--     pasarlo a otro medio; primero se le saca la acreditación en Gestión.
--
-- Sólo estructura.
-- =============================================

create or replace function public.registrar_cobro(p_id uuid, p_medio text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_medio text := case when p_medio = 'debito' then 'posnet' else p_medio end;
  v_ped public.pedidos;
begin
  if not public.puede_operar_pedidos() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if v_medio is not null and v_medio not in ('efectivo', 'transferencia', 'posnet', 'uber') then raise exception 'Medio de pago inválido'; end if;

  select * into v_ped from public.pedidos where id = p_id for update;
  if not found then raise exception 'No existe ese pedido'; end if;

  if coalesce(v_medio, v_ped.medio_pago) is distinct from 'posnet' then
    if v_ped.acreditado_el is not null and coalesce(v_ped.medio_pago_cobro, v_ped.medio_pago) = 'posnet' then
      raise exception 'Esa plata ya figura acreditada el %. Sacale la acreditación en Gestión y volvé a intentar.', to_char(v_ped.acreditado_el, 'DD/MM');
    end if;
    update public.pedidos set medio_pago_cobro = v_medio, posnet_tipo = null where id = p_id;
  else
    update public.pedidos set medio_pago_cobro = v_medio where id = p_id;
  end if;
end;
$$;

revoke all on function public.registrar_cobro(uuid, text) from public, anon;
grant execute on function public.registrar_cobro(uuid, text) to authenticated;


-- =====================================================================
-- PARA VOLVER ATRÁS (la función anterior)
-- =====================================================================
/*
create or replace function public.registrar_cobro(p_id uuid, p_medio text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_medio text := case when p_medio = 'debito' then 'posnet' else p_medio end;
begin
  if not public.puede_operar_pedidos() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if v_medio is not null and v_medio not in ('efectivo', 'transferencia', 'posnet', 'uber') then raise exception 'Medio de pago inválido'; end if;
  update public.pedidos set medio_pago_cobro = v_medio where id = p_id;
  if not found then raise exception 'No existe ese pedido'; end if;
end; $$;
*/
