// =============================================
// src/components/CumpleBanner.jsx
//
// Cartel del cumple de BüBa, arriba de todo (parte 61).
//   · 20/12 (víspera): "Mañana BüBa cumple 2 años" — los anuncios ya corren.
//   · 21/12: "¡BüBa cumple 2 años!" con la promo, el sorteo y la torta.
//     Tocándolo se vuelve a abrir el anuncio con el cupón.
// Entra deslizando y tiene un brillo que lo recorre (sin movimiento si el
// celular pide menos animaciones). Se prende y se apaga solo por fecha
// (utils/promoCumple.js). El mostrador y el truck no lo ven.
// =============================================

import { etapaCumple, HORA_SORTEO, HORA_TORTA } from '../utils/promoCumple.js';
import { ABRIR_CUMPLE } from './CumplePopup.jsx';

function CumpleBanner() {
    const etapa = etapaCumple();
    if (!etapa) return null;
    if (etapa === 'vispera') {
        return (
            <aside className="cumple-banner cumple-banner-vispera" aria-label="Cumple de BüBa">
                <span className="cumple-banner-icono" aria-hidden="true">🎉</span>
                <p>
                    <strong>Mañana BüBa cumple 2 años</strong>
                    <span className="cumple-banner-largo"> · Lunes 21 · 50% en la segunda unidad pidiendo desde acá, de 9 a 21 h</span>
                    <span className="cumple-banner-corto">Lunes 21: 2da unidad al 50% desde acá</span>
                </p>
            </aside>
        );
    }
    return (
        <button type="button" className="cumple-banner cumple-banner-cumple" onClick={() => window.dispatchEvent(new Event(ABRIR_CUMPLE))}
            aria-label="¡BüBa cumple 2 años! Ver la promo y tu número para el sorteo">
            <span className="cumple-banner-icono" aria-hidden="true">🎉</span>
            <p>
                <strong>¡BüBa cumple 2 años!</strong>
                <span className="cumple-banner-largo"> · 50% en la segunda unidad pidiendo desde acá · Sorteo {HORA_SORTEO} · Torta gratis {HORA_TORTA}</span>
                <span className="cumple-banner-corto">2da al 50% · Sorteo {HORA_SORTEO} · Torta gratis {HORA_TORTA}</span>
            </p>
            <span className="cumple-banner-ver" aria-hidden="true">Ver mi número ›</span>
        </button>
    );
}

export default CumpleBanner;
