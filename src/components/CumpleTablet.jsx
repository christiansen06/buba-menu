// =============================================
// src/components/CumpleTablet.jsx
//
// El cumple de BüBa en la tablet (parte 61), sólo el 21/12:
//   · cuántos participan del sorteo de las 19 h (pedido / WhatsApp / a mano);
//   · "🎉 Sortear": números que giran y frenan en el ganador (lo elige la
//     base, al azar, entre los que participan). "Retiró el premio" o
//     "No está · sortear de nuevo";
//   · un enlace chiquito, a propósito poco visible, para dar un número a
//     mano a alguien que lo pide sin comprar.
//
// En el modo prueba (?probar-cumple=1, nunca en producción) todo es de
// mentira y no toca la base.
// =============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../utils/supabase.js';
import { esPruebaCumple, HORA_SORTEO } from '../utils/promoCumple.js';
import { formatPrice } from '../utils/format.js';
import { prepararSonido, tic, fanfarria } from '../utils/sonidoSorteo.js';

const COMO = { pedido: 'con pedido', whatsapp: 'por WhatsApp', tablet: 'a mano' };
const ERRORES = {
    sin_participantes: 'No hay nadie más para sortear.',
    hay_pendiente: 'Hay un sorteo sin cerrar: marcá si retiró el premio o no estaba.',
    cerrado: 'El sorteo ya se hizo: no se pueden dar más números.',
    no_es_hoy: 'El sorteo es sólo el día del cumple.',
    sin_permiso: 'Esta cuenta no puede sortear.',
    no_pendiente: 'Ese sorteo ya estaba cerrado.',
};

// ---------- datos (de verdad o de prueba) ----------

const prueba = {
    numeros: [1, 3, 4, 7, 9, 12, 15, 16, 21, 23, 30, 31, 38],
    sorteos: [],
    pedido: { 3: { hora: '11:42', total: 21000, items: '1× Waffle Nutella, 1× BüBa Taro (Grande)' } },
};

async function rpc(nombre, args) {
    const { data, error } = await supabase.rpc(nombre, args);
    if (error) throw new Error(error.message);
    if (!data?.ok) throw new Error(ERRORES[data?.error] || data?.error || 'Algo salió mal');
    return data;
}

const datos = {
    resumen: () => (esPruebaCumple()
        ? Promise.resolve({ participan: prueba.numeros.length, por_como: { pedido: 9, whatsapp: 3, tablet: 1 }, numeros: prueba.numeros, sorteos: prueba.sorteos, abierto: !prueba.sorteos.length })
        : rpc('cumple_resumen')),
    sortear: () => {
        if (!esPruebaCumple()) return rpc('cumple_sortear');
        if (prueba.sorteos.some((s) => s.resultado === 'pendiente')) return Promise.reject(new Error(ERRORES.hay_pendiente));
        const libres = prueba.numeros.filter((n) => !prueba.sorteos.some((s) => s.numero === n));
        if (!libres.length) return Promise.reject(new Error(ERRORES.sin_participantes));
        const numero = libres[Math.floor(Math.random() * libres.length)];
        const s = { id: prueba.sorteos.length + 1, numero, codigo: 'PRB', resultado: 'pendiente', hora: '19:00' };
        prueba.sorteos.push(s);
        return Promise.resolve({ ...s, como: prueba.pedido[numero] ? 'pedido' : 'whatsapp', pedido: prueba.pedido[numero] || null });
    },
    resultado: (id, resultado) => {
        if (!esPruebaCumple()) return rpc('cumple_resultado', { p_id: id, p_resultado: resultado });
        const s = prueba.sorteos.find((x) => x.id === id); if (s) s.resultado = resultado;
        return Promise.resolve({ ok: true });
    },
    anular: (id) => {
        if (!esPruebaCumple()) return rpc('cumple_anular_sorteo', { p_id: id });
        prueba.sorteos = prueba.sorteos.filter((x) => !(x.id === id && x.resultado === 'pendiente'));
        return Promise.resolve({ ok: true });
    },
    darNumero: () => {
        if (!esPruebaCumple()) return rpc('cumple_dar_numero');
        const numero = Math.max(...prueba.numeros) + 1; prueba.numeros.push(numero);
        return Promise.resolve({ numero, codigo: 'PRB' });
    },
};

// ---------- el sorteo en pantalla ----------

function Sorteo({ numeros, primero, onCerrar, onCambio }) {
    // Primero se confirma: hasta tocar "Sí, sortear" no se registra nada.
    const [fase, setFase] = useState('confirmar');   // confirmar | girando | ganador | error
    const [visible, setVisible] = useState(numeros[0] ?? 0);
    const [ganador, setGanador] = useState(null);
    const [error, setError] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const vivo = useRef(true);

    const girar = useCallback(async () => {
        setFase('girando'); setError(''); setGanador(null);
        const pool = numeros.length ? numeros : [0];
        const sinMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        // La base elige; mientras tanto, los números giran cada vez más lento.
        const resultado = datos.sortear();
        let espera = 50;
        const inicio = Date.now();
        while (!sinMovimiento && vivo.current && Date.now() - inicio < 3200) {
            setVisible(pool[Math.floor(Math.random() * pool.length)]);
            tic();
            await new Promise((r) => setTimeout(r, espera));
            espera = Math.min(320, espera * 1.12);
        }
        try {
            const g = await resultado;
            if (!vivo.current) return;
            setVisible(g.numero); setGanador(g); setFase('ganador');
            fanfarria();
        } catch (e) {
            if (!vivo.current) return;
            setError(e.message); setFase('error');
        }
        onCambio();
    }, [numeros, onCambio]);

    useEffect(() => {
        vivo.current = true;
        return () => { vivo.current = false; };
    }, []);

    // Se tocó "Sortear" sin querer: se borra este sorteo (si era el primero,
    // la participación vuelve a abrirse).
    const anular = async () => {
        setOcupado(true);
        try { await datos.anular(ganador.id); onCambio(); onCerrar(); } catch (e) { setError(e.message); setOcupado(false); }
    };

    const marcar = async (r) => {
        setOcupado(true);
        try {
            await datos.resultado(ganador.id, r);
            onCambio();
            if (r === 'no_estaba') { setOcupado(false); prepararSonido(); girar(); } else onCerrar();
        } catch (e) { setError(e.message); setOcupado(false); }
    };

    return (
        <div className="sorteo-fondo" role="dialog" aria-modal="true" aria-label="Sorteo del cumple">
            {fase === 'ganador' && <div className="sorteo-confeti" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <span key={i} style={{ left: `${(i * 23) % 100}%`, animationDelay: `${((i * 37) % 80) / 100}s`, background: ['#23DFF1', '#EE7AE0', '#BBC1FF', '#FFC857', '#fff'][i % 5] }} />)}</div>}
            <div className="sorteo-caja">
                {(fase === 'confirmar' || fase === 'error') && <button type="button" className="sorteo-cerrar" onClick={onCerrar} aria-label="Cerrar sin sortear">✕</button>}
                <p className="sorteo-titulo">🎂 Sorteo del cumple · {HORA_SORTEO}</p>
                {fase === 'confirmar' ? (
                    <>
                        <p className="sorteo-pregunta">¿Sortear ahora?</p>
                        <p className="sorteo-sub">Participan {numeros.length} {numeros.length === 1 ? 'número' : 'números'}.{primero ? ' Cuando salga el primero, ya no se suman más participantes.' : ''}</p>
                        <div className="sorteo-acciones">
                            <button type="button" className="sorteo-btn sorteo-btn-si" onClick={() => { prepararSonido(); girar(); }}>🎉 Sí, sortear</button>
                            <button type="button" className="sorteo-btn" onClick={onCerrar}>Cancelar</button>
                        </div>
                    </>
                ) : <p className={`sorteo-numero ${fase}`} aria-live="polite">#{visible}</p>}
                {fase === 'girando' && <p className="sorteo-sub">Sorteando…</p>}
                {fase === 'ganador' && ganador && (
                    <>
                        <p className="sorteo-codigo">Código <strong>{ganador.codigo}</strong></p>
                        <p className="sorteo-sub">
                            {ganador.como === 'pedido' && ganador.pedido
                                ? `Pidió a las ${ganador.pedido.hora} · ${formatPrice(ganador.pedido.total)} · ${ganador.pedido.items}`
                                : ganador.como === 'whatsapp' ? 'Participó por WhatsApp: buscalo en el chat por su número.'
                                    : ganador.como === 'tablet' ? 'Número dado en el local.' : ''}
                        </p>
                        <p className="sorteo-ayuda">Que muestre en su celular el número y el código.</p>
                        <div className="sorteo-acciones">
                            <button type="button" className="sorteo-btn sorteo-btn-si" onClick={() => marcar('retiro')} disabled={ocupado}>🎉 Retiró el premio</button>
                            <button type="button" className="sorteo-btn" onClick={() => marcar('no_estaba')} disabled={ocupado}>No está · sortear de nuevo</button>
                        </div>
                        <button type="button" className="sorteo-anular" onClick={anular} disabled={ocupado}>Lo toqué sin querer · anular este sorteo</button>
                    </>
                )}
                {fase === 'error' && (
                    <>
                        <p className="sorteo-error">{error}</p>
                        <button type="button" className="sorteo-btn" onClick={onCerrar}>Volver</button>
                    </>
                )}
                {fase === 'ganador' && error && <p className="sorteo-error">{error}</p>}
            </div>
        </div>
    );
}

// ---------- el bloque en el panel ----------

export default function CumpleTablet() {
    const [r, setR] = useState(null);
    const [error, setError] = useState('');
    const [sorteando, setSorteando] = useState(false);
    const [darAbierto, setDarAbierto] = useState(false);
    const [dado, setDado] = useState(null);
    const [ocupado, setOcupado] = useState(false);

    const cargar = useCallback(() => {
        datos.resumen().then((x) => { setR(x); setError(''); }).catch((e) => setError(e.message));
    }, []);
    useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t); }, [cargar]);

    const pendiente = useMemo(() => (r?.sorteos || []).find((s) => s.resultado === 'pendiente'), [r]);

    const darNumero = async () => {
        setOcupado(true);
        try { setDado(await datos.darNumero()); cargar(); } catch (e) { setError(e.message); }
        setOcupado(false);
    };
    const marcarPendiente = async (resultado) => {
        try { await datos.resultado(pendiente.id, resultado); cargar(); } catch (e) { setError(e.message); }
    };
    const anularPendiente = async () => {
        try { await datos.anular(pendiente.id); cargar(); } catch (e) { setError(e.message); }
    };

    return (
        <section className="cumple-tablet" aria-label="Cumple de BüBa">
            <div className="cumple-tablet-cab">
                <div>
                    <p className="cumple-tablet-titulo">🎂 Cumple · sorteo {HORA_SORTEO}</p>
                    <p className="cumple-tablet-dato">
                        {r ? <><strong>{r.participan}</strong> {r.participan === 1 ? 'participa' : 'participan'}
                            {r.por_como && Object.keys(r.por_como).length > 0 && <span> · {Object.entries(r.por_como).map(([k, n]) => `${n} ${COMO[k] || k}`).join(' · ')}</span>}
                            {r.cancelados > 0 && <span> · {r.cancelados} con pedido cancelado no {r.cancelados === 1 ? 'cuenta' : 'cuentan'}</span>}</> : 'Cargando…'}
                    </p>
                </div>
                <button type="button" className="cumple-tablet-sortear" onClick={() => setSorteando(true)} disabled={!r || !r.participan || Boolean(pendiente)}>🎉 Sortear</button>
            </div>

            {pendiente && (
                <div className="cumple-tablet-pendiente">
                    <span>Salió el <strong>#{pendiente.numero} · {pendiente.codigo}</strong> ({pendiente.hora}). ¿Retiró el premio?</span>
                    <span className="cumple-tablet-botones">
                        <button type="button" className="panel-btn-sec" onClick={() => marcarPendiente('retiro')}>🎉 Sí, retiró</button>
                        <button type="button" className="panel-btn-sec" onClick={() => marcarPendiente('no_estaba')}>No estaba</button>
                        <button type="button" className="cumple-tablet-link" onClick={anularPendiente}>Anular (sin querer)</button>
                    </span>
                </div>
            )}
            {r?.sorteos?.length > 0 && (
                <p className="cumple-tablet-historia">
                    {r.sorteos.map((s) => `#${s.numero} ${s.resultado === 'retiro' ? '🎉 ganó' : s.resultado === 'no_estaba' ? '✗ no estaba' : '…'}`).join(' · ')}
                </p>
            )}
            {error && <p className="field-error">{error}</p>}

            {r?.abierto !== false && (
                <div className="cumple-tablet-mano">
                    {!darAbierto ? (
                        <button type="button" className="cumple-tablet-link" onClick={() => setDarAbierto(true)}>número a mano</button>
                    ) : dado ? (
                        <div className="cumple-tablet-dado" role="status">
                            <span>Anotale en un papel:</span>
                            <strong>#{dado.numero} · {dado.codigo}</strong>
                            <button type="button" className="panel-btn-sec" onClick={() => { setDado(null); setDarAbierto(false); }}>Listo</button>
                        </div>
                    ) : (
                        <span className="cumple-tablet-dado">
                            <span>¿Darle un número sin compra?</span>
                            <button type="button" className="panel-btn-sec" onClick={darNumero} disabled={ocupado}>{ocupado ? '…' : 'Sí, dar número'}</button>
                            <button type="button" className="cumple-tablet-link" onClick={() => setDarAbierto(false)}>No</button>
                        </span>
                    )}
                </div>
            )}

            {sorteando && <Sorteo numeros={r?.numeros || []} primero={!r?.sorteos?.length} onCerrar={() => { setSorteando(false); cargar(); }} onCambio={cargar} />}
        </section>
    );
}
