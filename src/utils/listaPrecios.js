// =============================================
// src/utils/listaPrecios.js
//
// Los precios de la carta en una lista plana, por unidad. Al publicar el menú
// se escribe en /precios.json (ver vite.config.js) y BüBa Gestión la lee para
// comparar con los costos: el precio que vale es siempre el del menú y no hay
// que copiarlo en otro lado. Son los mismos precios que ve cualquier cliente.
//
// Clave: categoria|producto|variante|presentacion (los ids de pedido_items).
// =============================================

import { menuDeUnidad, parsePrice } from '../data/menu.js';
import { computePresetPrice, computeTier } from './waffle.js';

function preciosDe(unidad) {
    const out = {};
    const poner = (precio, ...clave) => { if (precio) out[[0, 1, 2, 3].map((i) => clave[i] ?? '').join('|')] = precio; };
    for (const cat of menuDeUnidad(unidad)) {
        if (cat.id === 'waffles') {
            for (const [tier, precio] of Object.entries(cat.price)) poner(precio, 'waffles', 'armado', tier);
            poner(cat.nutellaSaucePrice, 'waffles', 'extra-nutella');   // relleno + salsa de Nutella
            for (const p of cat.presets) poner(computePresetPrice(cat, p), 'waffles', p.id, computeTier(p.config.rellenos, p.config.toppings, p.config.salsas));
        } else if (cat.id === 'helados') {
            for (const s of cat.sizes) poner(s.price, 'helados', 'armado', `${s.id} bochas`);
        }
        for (const it of cat.items || []) {
            for (const [variante, texto] of Object.entries(it.sizes || {})) {
                const precio = parsePrice(texto);
                if (!precio) continue;   // "N/A"
                if (cat.presentaciones) for (const pr of cat.presentaciones) poner(precio + (pr.priceDelta || 0), cat.id, it.id, variante, pr.id);
                else poner(precio, cat.id, it.id, variante);
            }
        }
    }
    return out;
}

export const listaPrecios = () => ({ local: preciosDe('local'), food_truck: preciosDe('food_truck') });
