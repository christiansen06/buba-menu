-- =============================================
-- Parte 60: aparatos con la sesión de Equipo abierta
--
-- La cuenta Equipo es compartida (celulares de los empleados, iPad,
-- tablet del panel de pedidos) y su sesión no vence sola. Desde Gestión
-- el dueño ve en qué aparatos está abierta y la puede cerrar en uno o
-- en todos (celular perdido, alguien que deja de trabajar).
--
--   · dueno_sesiones_equipo(): la lista (aparato, desde cuándo, último uso).
--     No devuelve IP ni tokens.
--   · dueno_cerrar_sesiones_equipo(p_sesion_id): cierra esa sesión, o todas
--     si va null. Borrar la sesión borra sus refresh tokens (cascade): el
--     aparato vuelve al login en la próxima renovación (a más tardar 1 h).
--
-- Sólo el dueño. No toca la sesión del dueño.
-- =============================================

create or replace function public.dueno_sesiones_equipo() returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    return jsonb_build_object('ok', true, 'sesiones', coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', s.id,
                   'aparato', s.user_agent,
                   'creada', s.created_at,
                   'ultimo_uso', greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC'))
               order by greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC') desc)
          from auth.sessions s
         where s.user_id = '0a57b234-eaef-4aa3-8283-763cc36b61b1'::uuid
    ), '[]'::jsonb));
end;
$$;

create or replace function public.dueno_cerrar_sesiones_equipo(p_sesion_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
    n integer;
begin
    if auth.uid() is distinct from 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11'::uuid then
        return jsonb_build_object('ok', false, 'error', 'sin_permiso');
    end if;
    delete from auth.sessions
     where user_id = '0a57b234-eaef-4aa3-8283-763cc36b61b1'::uuid
       and (p_sesion_id is null or id = p_sesion_id);
    get diagnostics n = row_count;
    return jsonb_build_object('ok', true, 'cerradas', n);
end;
$$;

revoke all on function public.dueno_sesiones_equipo() from public, anon;
revoke all on function public.dueno_cerrar_sesiones_equipo(uuid) from public, anon;
grant execute on function public.dueno_sesiones_equipo() to authenticated;
grant execute on function public.dueno_cerrar_sesiones_equipo(uuid) to authenticated;
