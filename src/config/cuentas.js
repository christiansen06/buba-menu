// =============================================
// src/config/cuentas.js
//
// Las cuentas que entran al panel de pedidos:
//   · el dueño: ve todo, incluido "Para el cierre" y el cambio de PIN;
//   · la cuenta Equipo (tablets del local y del truck): sólo pedidos y stock.
//
// Esto sólo decide qué se MUESTRA. Lo que cada cuenta puede leer o hacer lo
// decide la base (RLS y funciones, partes 17 y 54): aunque alguien cambie
// este archivo, la cuenta Equipo no puede ver plata ni cierres.
// =============================================

export const DUENO_ID = 'ed9986b4-4135-4da3-9fc2-0eb46a7e1e11';

/** ¿La sesión es la del dueño? */
export const esDueno = (sesion) => sesion?.user?.id === DUENO_ID;
