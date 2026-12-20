// =============================================
// src/utils/sonidoSorteo.js
//
// Sonidos del sorteo del cumple (parte 61), para la tablet y los parlantes
// conectados (JBL por Bluetooth): un "tic" por cada número que pasa (como
// una ruleta que frena) y una fanfarria cuando sale el ganador.
//
// Hechos a mano con Web Audio: no hace falta ningún archivo.
//
// En iPad/iPhone el botón de silencio apaga el audio de las páginas. Con
// navigator.audioSession = 'playback' (Safari 16.4 o más nuevo) suena igual,
// como un video. Tiene que prepararse con el toque en "Sortear".
// =============================================

let ctx = null;
let salida = null;

/** Llamar dentro del toque en "Sortear": habilita el sonido. */
export function prepararSonido() {
    try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!ctx) {
            ctx = new AC();
            salida = ctx.createGain();
            salida.gain.value = 0.7;
            salida.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') void ctx.resume();
    } catch { /* sin sonido */ }
}

function nota(freq, inicio, dur, { tipo = 'triangle', vol = 0.5 } = {}) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = tipo;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.exponentialRampToValueAtTime(vol, inicio + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + dur);
    osc.connect(g).connect(salida);
    osc.start(inicio);
    osc.stop(inicio + dur + 0.05);
}

/** Tic de ruleta: corto y seco. */
export function tic() {
    try {
        if (!ctx || ctx.state !== 'running') return;
        nota(1400, ctx.currentTime, 0.05, { tipo: 'square', vol: 0.18 });
    } catch { /* sin sonido */ }
}

/** Fanfarria del ganador: arpegio que sube y un acorde con brillo. */
export function fanfarria() {
    try {
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime + 0.05;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => nota(f, t + i * 0.12, 0.25, { vol: 0.45 }));
        // Acorde final (do mayor) largo
        [523.25, 659.25, 783.99, 1046.5].forEach((f) => nota(f, t + 0.55, 1.4, { vol: 0.28 }));
        // Brillos arriba
        [2093, 2637, 3136, 2637, 3136].forEach((f, i) => nota(f, t + 0.6 + i * 0.09, 0.18, { tipo: 'sine', vol: 0.12 }));
    } catch { /* sin sonido */ }
}
