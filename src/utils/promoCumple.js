// =============================================
// src/utils/promoCumple.js
//
// Cumple de BüBa (2 años): 50% en la segunda unidad, sólo el lunes
// 21/12/2026 y sólo pidiendo desde la app (canal QR) en el local.
//
// LA REGLA
//
// Se juntan todas las unidades del carrito (un "2x Matcha" son dos), se
// ordenan por precio y la mitad más barata sale al 50%. Con un número impar
// la que sobra paga entero. Así el descuento siempre cae sobre el producto
// de menor o igual precio, como se anunció:
//   Bubble $10.000 + Waffle $11.000           → −$5.000 (el bubble)
//   3 bubbles de $10.000                       → −$5.000 (uno solo)
//   Waffle $11.000 + Bubble $10.000 + Café $3.000 + Café $3.000 → −$3.000
//
// Los combos de "Promociones" NO entran: ya tienen su precio armado.
// Los ítems "a consultar" (sin precio) tampoco.
//
// POR QUÉ SÓLO POR LA APP
//
// Los pedidos por la app entran en orden y no arman fila. Además, el día del
// cumple a cada pedido por la app se le da un número para el sorteo.
// En el mostrador (iPad del local) la promo no se aplica sola.
//
// CÓMO PROBARLO ANTES DEL 21
//
// En un deploy de prueba (no en buba-mdq.vercel.app) abrir el menú con
// ?probar-cumple=1. En ese modo el pedido NO se anota en la base, así no
// ensucia las ventas reales.
// =============================================

import { esMostrador, getCanal, getUnidad } from '../config/unidad.js';

export const FECHA_CUMPLE = '2026-12-21';
/** La víspera: el cartel de "mañana" (los anuncios ya están corriendo). */
export const FECHA_VISPERA = '2026-12-20';
export const NOTA_CUMPLE = 'Cumple BüBa 2 años · 2da unidad al 50%';
const DOMINIO_PRODUCCION = 'buba-mdq.vercel.app';
const TZ = 'America/Argentina/Buenos_Aires';

/** Fecha de hoy en Argentina, como 'YYYY-MM-DD'. */
export function hoyEnArgentina(date = new Date()) {
    // en-CA da justo el formato año-mes-día.
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Lo que pide la URL de prueba (?probar-cumple=1 o =vispera), nunca en producción. */
function modoPrueba() {
    try {
        if (window.location.hostname === DOMINIO_PRODUCCION) return null;
        return new URLSearchParams(window.location.search).get('probar-cumple');
    } catch {
        return null;
    }
}

/**
 * ¿Es el día del cumple? Sin mirar el aparato: lo usan la tablet (panel,
 * mostrador) para el sorteo y el botón 🎂 del cupón. En prueba, con =1.
 */
export function esDiaCumple(date = new Date()) {
    return hoyEnArgentina(date) === FECHA_CUMPLE || modoPrueba() === '1';
}

/** Modo prueba: sólo fuera de producción y con ?probar-cumple=1 en la URL. */
export function esPruebaCumple() {
    return modoPrueba() === '1';
}

/**
 * Qué mostrar del cumple en este aparato (parte 61): 'vispera' el 20/12
 * (cartel de "mañana"), 'cumple' el 21/12, o null. Sólo para el que pide
 * desde la app en el local: el mostrador y el truck no ven nada.
 * Banner, decoración y promo usan esta misma regla de fecha.
 */
export function etapaCumple(date = new Date()) {
    if (esMostrador() || getCanal() !== 'qr' || getUnidad() !== 'local') return null;
    const prueba = modoPrueba();
    if (prueba === '1') return 'cumple';
    if (prueba === 'vispera') return 'vispera';
    const dia = hoyEnArgentina(date);
    if (dia === FECHA_CUMPLE) return 'cumple';
    if (dia === FECHA_VISPERA) return 'vispera';
    return null;
}

/** Hora de Argentina como 'HH:MM'. */
export function horaEnArgentina(date = new Date()) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

/** Horario de la promo (parte 61): de 9 a 21 h. La base acepta hasta las 21:30 lo que quedó trabado sin señal. */
export const PROMO_DESDE = '09:00';
export const PROMO_HASTA = '21:00';
export const HORA_SORTEO = '19 h';
export const HORA_TORTA = '18 h';

/** ¿Corre la promo para este pedido? Día del cumple de 9 a 21, app (QR) y local. */
export function promoCumpleActiva(date = new Date()) {
    if (esMostrador() || getCanal() !== 'qr' || getUnidad() !== 'local') return false;
    if (esPruebaCumple()) return true;
    const hora = horaEnArgentina(date);
    return hoyEnArgentina(date) === FECHA_CUMPLE && hora >= PROMO_DESDE && hora < PROMO_HASTA;
}

/** Precios de cada unidad que entra en la promo (un 2x cuenta como dos). */
function unidadesElegibles(items) {
    const precios = [];
    (items || []).forEach((it) => {
        if (it.categoryId === 'promociones') return;
        if (!(it.unitPrice > 0)) return;
        const cantidad = Math.max(1, Math.floor(it.quantity || 1));
        for (let i = 0; i < cantidad; i += 1) precios.push(it.unitPrice);
    });
    return precios;
}

/** Pesos que descuenta la promo: 50% de la mitad más barata de las unidades. */
export function calcularDescuentoCumple(items) {
    const precios = unidadesElegibles(items).sort((a, b) => a - b);
    const conDescuento = Math.floor(precios.length / 2);
    let total = 0;
    for (let i = 0; i < conDescuento; i += 1) total += Math.round(precios[i] / 2);
    return total;
}

/** true si sumando un producto más se activa otro 50% (cantidad impar de unidades). */
export function faltaUnoParaElCumple(items) {
    return unidadesElegibles(items).length % 2 === 1;
}
