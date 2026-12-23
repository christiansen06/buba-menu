// =============================================
// src/utils/horarios.js
//
// Horarios del local + estado abierto/cerrado.
//
// IMPORTANTE: el estado se calcula SIEMPRE en hora de Argentina,
// no en la hora del celular. Si alguien abre el menú desde otro
// huso (o tiene el teléfono mal configurado) igual ve el estado real.
//
// Para cambiar horarios, tocar solo HORARIOS de acá abajo.
// =============================================

const TZ = 'America/Argentina/Buenos_Aires';

// dias: 0 = domingo, 1 = lunes ... 6 = sábado
// Horario de verano, desde el 23/12/2026. (Antes: lun a vie 9 a 19, sáb y dom 10 a 20.)
export const HORARIOS = [
    { dias: [1, 2, 3], abre: '10:00', cierra: '20:00', label: 'Lunes a miércoles' },
    { dias: [4, 5, 6, 0], abre: '10:00', cierra: '21:00', label: 'Jueves a domingo' },
];

// Días con otro horario (fecha de Argentina → horario de ese día). Pisan a HORARIOS.
// El cumple de BüBa (21/12/2026) abre de 9 a 21: el sorteo es a las 19 y la promo
// sigue hasta las 21 (un lunes normal cierra a las 19).
export const DIAS_ESPECIALES = {
    '2026-12-21': { abre: '09:00', cierra: '21:00', label: 'Cumple de BüBa' },
    '2026-12-24': { abre: '09:00', cierra: '18:00', label: 'Nochebuena' },
    '2026-12-25': { abre: '10:00', cierra: '20:00', label: 'Navidad' },
};

/** Fecha 'AAAA-MM-DD' en Argentina. */
function fechaEnArgentina(date) {
    try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    } catch {
        return null;
    }
}

/** Los días especiales de hoy a 7 días: [{ fecha, label: 'Nochebuena 24/12', abre, cierra }]. */
export function getProximosEspeciales(date = new Date()) {
    const hoy = fechaEnArgentina(date);
    const hasta = fechaEnArgentina(new Date(date.getTime() + 7 * 86400000));
    if (!hoy || !hasta) return [];
    return Object.entries(DIAS_ESPECIALES)
        .filter(([fecha]) => fecha >= hoy && fecha <= hasta)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([fecha, h]) => ({ ...h, fecha, label: `${h.label} ${fecha.slice(8)}/${fecha.slice(5, 7)}` }));
}

const DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const aMinutos = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
};

/** Devuelve { dia, minutos } en hora de Argentina. */
function ahoraEnArgentina(date = new Date()) {
    try {
        const partes = new Intl.DateTimeFormat('en-US', {
            timeZone: TZ,
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).formatToParts(date);

        const get = (t) => partes.find((p) => p.type === t)?.value;
        const dia = WEEKDAY_INDEX[get('weekday')];
        const hora = Number(get('hour')) % 24;
        const min = Number(get('minute'));

        if (dia == null || Number.isNaN(hora) || Number.isNaN(min)) throw new Error('bad parts');
        return { dia, minutos: hora * 60 + min };
    } catch {
        // Si el navegador no soporta timeZone, caemos a la hora local.
        return { dia: date.getDay(), minutos: date.getHours() * 60 + date.getMinutes() };
    }
}

const tramoDe = (dia, fecha) => (fecha && DIAS_ESPECIALES[fecha]) || HORARIOS.find((h) => h.dias.includes(dia)) || null;

/**
 * Estado del local ahora mismo.
 * { abierto, cierraA, abreA, diaApertura, minutosParaCerrar }
 */
export function getEstadoLocal(date = new Date()) {
    const { dia, minutos } = ahoraEnArgentina(date);
    const hoy = tramoDe(dia, fechaEnArgentina(date));

    if (hoy) {
        const abre = aMinutos(hoy.abre);
        const cierra = aMinutos(hoy.cierra);

        if (minutos >= abre && minutos < cierra) {
            return {
                abierto: true,
                cierraA: hoy.cierra,
                minutosParaCerrar: cierra - minutos,
                abreA: null,
                diaApertura: null,
            };
        }
        // Todavía no abrió hoy
        if (minutos < abre) {
            return { abierto: false, abreA: hoy.abre, diaApertura: 'hoy', cierraA: null };
        }
    }

    // Ya cerró (o hoy no abre): buscamos el próximo día con horario
    for (let i = 1; i <= 7; i++) {
        const d = (dia + i) % 7;
        const tramo = tramoDe(d, fechaEnArgentina(new Date(date.getTime() + i * 86400000)));
        if (tramo) {
            return {
                abierto: false,
                abreA: tramo.abre,
                diaApertura: i === 1 ? 'mañana' : DIAS_ES[d],
                cierraA: null,
            };
        }
    }

    return { abierto: false, abreA: null, diaApertura: null, cierraA: null };
}

/** Texto corto para mostrar al lado del indicador. */
export function getTextoEstado(estado) {
    if (estado.abierto) {
        if (estado.minutosParaCerrar <= 30) return `Cierra ${estado.cierraA}`;
        return `Abierto hasta ${estado.cierraA}`;
    }
    if (estado.abreA) {
        return estado.diaApertura === 'hoy'
            ? `Abre hoy ${estado.abreA}`
            : `Abre ${estado.diaApertura} ${estado.abreA}`;
    }
    return 'Cerrado';
}
