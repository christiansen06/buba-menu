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
export const NOTA_CUMPLE = 'Cumple BüBa 2 años · 2da unidad al 50%';
const DOMINIO_PRODUCCION = 'buba-mdq.vercel.app';
const TZ = 'America/Argentina/Buenos_Aires';

/** Fecha de hoy en Argentina, como 'YYYY-MM-DD'. */
export function hoyEnArgentina(date = new Date()) {
    // en-CA da justo el formato año-mes-día.
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Modo prueba: sólo fuera de producción y con ?probar-cumple=1 en la URL. */
export function esPruebaCumple() {
    try {
        if (window.location.hostname === DOMINIO_PRODUCCION) return false;
        return new URLSearchParams(window.location.search).get('probar-cumple') === '1';
    } catch {
        return false;
    }
}

/** ¿Corre la promo para este pedido? Día del cumple, app (QR) y local. */
export function promoCumpleActiva(date = new Date()) {
    if (esMostrador() || getCanal() !== 'qr' || getUnidad() !== 'local') return false;
    return hoyEnArgentina(date) === FECHA_CUMPLE || esPruebaCumple();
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
