// =============================================
// src/components/CumpleBanner.jsx
//
// Cartel del cumple de BüBa, arriba de todo (parte 61).
//   · 20/12 (víspera): "Mañana BüBa cumple 2 años" — los anuncios ya corren.
//   · 21/12: "¡BüBa cumple 2 años!" con la promo, el sorteo y la torta.
// Se prende y se apaga solo por fecha (utils/promoCumple.js). El mostrador y
// el truck no lo ven.
// =============================================

import { etapaCumple } from '../utils/promoCumple.js';

function CumpleBanner() {
    const etapa = etapaCumple();
    if (!etapa) return null;
    return (
        <aside className={`cumple-banner cumple-banner-${etapa}`} aria-label="Cumple de BüBa">
            <span className="cumple-banner-icono" aria-hidden="true">🎉</span>
            {etapa === 'vispera' ? (
                <p>
                    <strong>Mañana BüBa cumple 2 años</strong>
                    <span className="cumple-banner-largo"> · Lunes 21 · 50% en la segunda unidad pidiendo desde acá, de 9 a 21 h</span>
                    <span className="cumple-banner-corto">Lunes 21: 2da unidad al 50% desde acá</span>
                </p>
            ) : (
                <p>
                    <strong>¡BüBa cumple 2 años!</strong>
                    <span className="cumple-banner-largo"> · 50% en la segunda unidad pidiendo desde acá · Sorteo 19 h · Torta 18 h</span>
                    <span className="cumple-banner-corto">2da al 50% desde acá · Sorteo 19 h · Torta 18 h</span>
                </p>
            )}
        </aside>
    );
}

export default CumpleBanner;
