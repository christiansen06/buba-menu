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

function nota(freq, inicio, dur, { tipo = 'triangle', vol = 0.5, ac = ctx, destino = salida } = {}) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = tipo;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, inicio);
    g.gain.exponentialRampToValueAtTime(vol, inicio + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, inicio + dur);
    osc.connect(g).connect(destino);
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

/**
 * "¡Yaaay!" de chicos con aplausos, para cuando sale el ganador. Voces
 * agudas (sierra con vibrato) pasadas por dos filtros que hacen la vocal
 * "a" → "i" (formantes), y aplausos con ruido en ráfagas. Recibe el
 * contexto para poder escucharlo también grabado (pruebas).
 */
export function programarFestejo(ac, destino, t0) {
    const voces = [
        { f: 520, d: 0 }, { f: 600, d: 0.04 }, { f: 470, d: 0.09 }, { f: 680, d: 0.02 },
        { f: 560, d: 0.13 }, { f: 640, d: 0.07 }, { f: 500, d: 0.11 },
    ];
    for (const v of voces) {
        const t = t0 + v.d;
        const osc = ac.createOscillator();
        osc.type = 'sawtooth';
        // "yaaay": arranca abajo, sube y se queda arriba con vibrato
        osc.frequency.setValueAtTime(v.f * 0.8, t);
        osc.frequency.exponentialRampToValueAtTime(v.f * 1.25, t + 0.18);
        osc.frequency.exponentialRampToValueAtTime(v.f * 1.15, t + 1.1);
        osc.frequency.exponentialRampToValueAtTime(v.f * 0.95, t + 1.45);
        const vib = ac.createOscillator();
        const vibG = ac.createGain();
        vib.frequency.value = 5.5 + Math.random() * 2;
        vibG.gain.value = v.f * 0.03;
        vib.connect(vibG).connect(osc.frequency);
        // Formantes: "a" (F1 alto, F2 medio) → "i" (F1 bajo, F2 alto)
        const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
        const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 8;
        f1.frequency.setValueAtTime(950, t); f1.frequency.linearRampToValueAtTime(900, t + 0.7); f1.frequency.linearRampToValueAtTime(380, t + 1.4);
        f2.frequency.setValueAtTime(1500, t); f2.frequency.linearRampToValueAtTime(1600, t + 0.7); f2.frequency.linearRampToValueAtTime(2600, t + 1.4);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.32, t + 0.08);
        g.gain.setValueAtTime(0.3, t + 1.0);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
        osc.connect(f1).connect(g);
        osc.connect(f2).connect(g);
        g.connect(destino);
        osc.start(t); osc.stop(t + 1.6);
        vib.start(t); vib.stop(t + 1.6);
    }
    // Aplausos: muchas palmadas cortas de ruido filtrado, al azar.
    const largo = Math.floor(ac.sampleRate * 0.06);
    const ruido = ac.createBuffer(1, largo, ac.sampleRate);
    const datos = ruido.getChannelData(0);
    for (let i = 0; i < largo; i += 1) datos[i] = (Math.random() * 2 - 1) * Math.exp(-i / (largo / 6));
    for (let i = 0; i < 70; i += 1) {
        const t = t0 + 0.15 + Math.random() * 2.2;
        const src = ac.createBufferSource();
        src.buffer = ruido;
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 1600; bp.Q.value = 1.2;
        const g = ac.createGain();
        g.gain.value = 0.25 * (1 - (t - t0) / 3);
        src.connect(bp).connect(g).connect(destino);
        src.start(t);
    }
}

/** Fanfarria del ganador: arpegio que sube, un acorde con brillo y el "¡yaaay!" con aplausos. */
export function programarFanfarria(ac, destino, t) {
    const o = { ac, destino };
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => nota(f, t + i * 0.12, 0.25, { ...o, vol: 0.45 }));
    // Acorde final (do mayor) largo
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => nota(f, t + 0.55, 1.4, { ...o, vol: 0.22 }));
    // Brillos arriba
    [2093, 2637, 3136, 2637, 3136].forEach((f, i) => nota(f, t + 0.6 + i * 0.09, 0.18, { ...o, tipo: 'sine', vol: 0.1 }));
    programarFestejo(ac, destino, t + 0.45);
}

export function fanfarria() {
    try {
        if (!ctx || ctx.state !== 'running') return;
        programarFanfarria(ctx, salida, ctx.currentTime + 0.05);
    } catch { /* sin sonido */ }
}
