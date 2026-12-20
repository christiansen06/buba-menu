// =============================================
// src/components/CumplePopup.jsx
//
// Anuncio del cumple de BüBa (parte 61), el 21/12: aparece una vez por
// visita al abrir el menú (y de nuevo tocando el cartel de arriba). Cuenta
// la promo y muestra el cupón del celular como un ticket: su número es el
// del sorteo de las 19 h. Desde acá se puede participar sin comprar
// (manda el cupón por WhatsApp).
//
// Con prefers-reduced-motion no hay animaciones ni confeti.
// =============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { etapaCumple, HORA_SORTEO, HORA_TORTA } from '../utils/promoCumple.js';
import { useCuponCumple, participarSinComprar } from '../utils/cuponCumple.js';

const VISTO = 'buba-cumple-popup-visto';
export const ABRIR_CUMPLE = 'buba-cumple-abrir';
const COLORES = ['#23DFF1', '#EE7AE0', '#BBC1FF', '#FFC857', '#ffffff'];

function yaVisto() {
    try { return sessionStorage.getItem(VISTO) === '1'; } catch { return false; }
}

/** Confeti de una sola pasada: piezas fijas (no cambian en cada render). */
function Confeti() {
    const piezas = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
        left: (i * 37) % 100,
        delay: ((i * 53) % 60) / 100,
        dur: 1.8 + ((i * 29) % 12) / 10,
        rot: (i * 71) % 360,
        color: COLORES[i % COLORES.length],
        ancho: 6 + (i % 3) * 2,
    })), []);
    return (
        <div className="cumple-confeti" aria-hidden="true">
            {piezas.map((p, i) => (
                <span key={i} style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, background: p.color, width: p.ancho, transform: `rotate(${p.rot}deg)` }} />
            ))}
        </div>
    );
}

function CumplePopup() {
    const etapa = etapaCumple();
    const [abierto, setAbierto] = useState(() => etapa === 'cumple' && !yaVisto());
    const [canjeado, setCanjeado] = useState(false);
    const cupon = useCuponCumple();
    const botonRef = useRef(null);
    const cajaRef = useRef(null);
    const fondoRef = useRef(null);
    const cerrando = useRef(false);

    /**
     * Al cerrar, el anuncio se achica y vuela hasta el cartel de arriba: así
     * queda claro que ahí se vuelve a abrir. Sin movimiento si el celular lo pide.
     */
    const cerrar = useCallback(() => {
        const fin = () => {
            cerrando.current = false;
            setAbierto(false);
        };
        if (cerrando.current) return;
        try { sessionStorage.setItem(VISTO, '1'); } catch { /* sin storage */ }
        const caja = cajaRef.current;
        const cartel = document.querySelector('.cumple-banner');
        const quieto = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!caja || !cartel || quieto || typeof caja.animate !== 'function') { fin(); return; }
        cerrando.current = true;
        const a = caja.getBoundingClientRect();
        const b = cartel.getBoundingClientRect();
        const dx = (b.left + b.width / 2) - (a.left + a.width / 2);
        const dy = (Math.max(b.top, 0) + b.height / 2) - (a.top + a.height / 2);
        const sx = Math.max(0.1, b.width / a.width);
        const sy = Math.max(0.05, b.height / a.height);
        caja.animate(
            [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.15 }],
            { duration: 560, easing: 'cubic-bezier(.55,0,.8,.2)', fill: 'forwards' },
        );
        fondoRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 560, fill: 'forwards' });
        setTimeout(() => {
            fin();
            cartel.classList.add('cumple-banner-llega');
            setTimeout(() => cartel.classList.remove('cumple-banner-llega'), 900);
        }, 540);
    }, []);

    useEffect(() => {
        const abrir = () => setAbierto(true);
        window.addEventListener(ABRIR_CUMPLE, abrir);
        return () => window.removeEventListener(ABRIR_CUMPLE, abrir);
    }, []);

    useEffect(() => {
        if (!abierto) return undefined;
        botonRef.current?.focus();
        const alTecla = (e) => { if (e.key === 'Escape') cerrar(); };
        window.addEventListener('keydown', alTecla);
        return () => window.removeEventListener('keydown', alTecla);
    }, [abierto, cerrar]);

    if (etapa !== 'cumple' || !abierto) return null;

    const sorteoAbierto = cupon?.abierto !== false;
    const participa = canjeado || cupon?.participa;

    return (
        <div className="cumple-pop-fondo" onClick={cerrar} ref={fondoRef}>
            <div className="cumple-pop" ref={cajaRef} role="dialog" aria-modal="true" aria-labelledby="cumple-pop-titulo" onClick={(e) => e.stopPropagation()}>
                <Confeti />
                <button type="button" className="cumple-pop-x" onClick={cerrar} aria-label="Cerrar">✕</button>
                <div className="cumple-pop-cabeza">
                    <span className="cumple-pop-torta" aria-hidden="true">🎂</span>
                    <p className="cumple-pop-antetitulo">Hoy es el cumple de BüBa</p>
                    <h2 id="cumple-pop-titulo">¡Cumplimos 2 años!</h2>
                </div>
                <div className="cumple-pop-promo">
                    <p className="cumple-pop-50"><strong>50%</strong> <span>en la 2da unidad</span></p>
                    <p className="cumple-pop-letra">En toda la carta, pidiendo desde acá · de 9 a 21 h</p>
                </div>

                {sorteoAbierto && (
                    <div className="cumple-ticket">
                        <span className="cumple-ticket-icono" aria-hidden="true">🎟️</span>
                        <p className="cumple-ticket-etiqueta">Este es tu número</p>
                        {cupon ? (
                            <p className="cumple-ticket-numero">#{cupon.numero}<span> · {cupon.codigo}</span></p>
                        ) : (
                            <p className="cumple-ticket-numero cargando">#···</p>
                        )}
                        <p className="cumple-ticket-letra">para participar del sorteo de una merienda a las <strong>{HORA_SORTEO}</strong>. Ya está cargado en tu carrito: participás con tu pedido.</p>
                    </div>
                )}
                {sorteoAbierto && !cupon && <p className="cumple-pop-nota">Si tu número no aparece, pedíselo al equipo en el local.</p>}

                <p className="cumple-pop-torta-hora">🍰 A las {HORA_TORTA}, corte de torta: ¡gratis en el local!</p>

                <button type="button" ref={botonRef} className="cumple-pop-pedir" onClick={cerrar}>¡Quiero pedir!</button>
                {sorteoAbierto && cupon && (
                    participa
                        ? <p className="cumple-pop-ok">✓ Ya participás del sorteo con el #{cupon.numero}</p>
                        : <button type="button" className="cumple-pop-sin-compra" onClick={() => { participarSinComprar(cupon); setCanjeado(true); }}>
                            Participar del sorteo sin comprar (por WhatsApp)
                        </button>
                )}
            </div>
        </div>
    );
}

export default CumplePopup;
