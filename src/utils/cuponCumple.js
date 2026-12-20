// =============================================
// src/utils/cuponCumple.js
//
// Cupón del cumple de BüBa (parte 61). El 21/12, al abrir el menú, el
// celular recibe un cupón de la base: su número es el número del sorteo de
// las 19 h, con un código de 3 letras para verificar al ganador.
//
// Queda guardado en el celular: el mismo celular, el mismo número (una
// chance por persona). Participa si manda un pedido (viaja con el pedido) o
// si lo canjea mandándolo solo por WhatsApp (sin obligación de compra).
//
// REGLA DE ORO DEL MENÚ: si la base no contesta, no pasa nada. La promo del
// 50% anda igual (no depende del cupón); sólo falta el número, y ese se lo
// puede dar el equipo desde la tablet.
//
// En el modo prueba (?probar-cumple=1, nunca en producción) el cupón es de
// mentira (#23 · PRB) y no toca la base.
// =============================================

import { useEffect, useState } from 'react';
import { supabase, hayBase } from './supabase.js';
import { etapaCumple, esPruebaCumple, HORA_SORTEO } from './promoCumple.js';
import { abrirWhatsApp } from './whatsapp.js';

const CLAVE = 'buba-cumple-cupon';
const EVENTO = 'buba-cumple-cupon';
const CUPON_PRUEBA = { numero: 23, codigo: 'PRB', token: null, participa: false, abierto: true, prueba: true };

let actual = null;          // el cupón de este celular, una vez conseguido
let pidiendo = null;        // la promesa en curso (para no pedir dos veces)

function leerGuardado() {
    try {
        const c = JSON.parse(localStorage.getItem(CLAVE) || 'null');
        return c && c.token && c.numero ? c : null;
    } catch {
        return null;
    }
}

function guardar(c) {
    actual = c;
    try { localStorage.setItem(CLAVE, JSON.stringify(c)); } catch { /* sin storage: dura lo que dure la página */ }
    window.dispatchEvent(new Event(EVENTO));
}

/** Pide (o recupera) el cupón de este celular. Nunca tira error: devuelve null si no hay. */
export function conseguirCupon() {
    if (etapaCumple() !== 'cumple') return Promise.resolve(null);
    if (esPruebaCumple()) {
        if (!actual) { actual = { ...CUPON_PRUEBA }; window.dispatchEvent(new Event(EVENTO)); }
        return Promise.resolve(actual);
    }
    if (pidiendo) return pidiendo;
    const guardado = leerGuardado();
    if (guardado && !actual) actual = guardado;
    if (!hayBase) return Promise.resolve(actual);
    pidiendo = (async () => {
        try {
            const { data, error } = await supabase.rpc('cumple_cupon', { p_token: guardado?.token ?? null });
            if (error || !data?.ok) return actual;
            guardar({ numero: data.numero, codigo: data.codigo, token: data.token, participa: Boolean(data.participa), abierto: data.abierto !== false });
            return actual;
        } catch {
            return actual;
        } finally {
            pidiendo = null;
        }
    })();
    return pidiendo;
}

/** El cupón de este celular para los componentes (se actualiza solo). */
export function useCuponCumple() {
    const [cupon, setCupon] = useState(() => actual || (esPruebaCumple() ? null : leerGuardado()));
    useEffect(() => {
        const alCambiar = () => setCupon(actual ? { ...actual } : null);
        window.addEventListener(EVENTO, alCambiar);
        conseguirCupon().then(alCambiar);
        return () => window.removeEventListener(EVENTO, alCambiar);
    }, []);
    return cupon;
}

/** Después de mandar un pedido: el cupón ya participa (lo anotó la base junto con el pedido). */
export function marcarParticipa() {
    if (actual && !actual.participa) guardar({ ...actual, participa: true });
}

/** Texto del canje por WhatsApp (sin compra). */
export function mensajeCanje(c) {
    return `🎟️ ¡Hola BüBa! Quiero participar del sorteo de las ${HORA_SORTEO} por el cumple. Mi número es *#${c.numero} · ${c.codigo}*`;
}

/**
 * Canje sin compra: abre WhatsApp con el cupón (dentro del toque, para que el
 * celular no lo bloquee) y le avisa a la base en segundo plano.
 */
export function participarSinComprar(c) {
    if (!c) return;
    abrirWhatsApp(mensajeCanje(c));
    if (c.prueba || !hayBase || !c.token) { marcarParticipa(); return; }
    supabase.rpc('cumple_participar', { p_token: c.token })
        .then(({ data }) => { if (data?.ok) marcarParticipa(); })
        .catch(() => { /* sin señal: el mensaje de WhatsApp igual llega y el equipo lo ve */ });
}
