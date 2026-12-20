import { useState, useEffect, useRef } from 'react';
import { useCart } from '../context/CartContext';
import { sendOrderToWhatsApp, buildOrderMessage } from '../utils/whatsapp.js';
import { registrarPedido, firmaPedido } from '../utils/pedidos.js';
import { copyToClipboard } from '../utils/clipboard.js';
import { formatPrice } from '../utils/format.js';
import { getEstadoLocal, getTextoEstado } from '../utils/horarios.js';
import { getUnidad, esMostrador } from '../config/unidad.js';
import { TIPOS_DESCUENTO, calcularDescuento } from '../utils/descuento.js';
import { promoCumpleActiva, calcularDescuentoCumple, faltaUnoParaElCumple, esPruebaCumple, NOTA_CUMPLE, etapaCumple, HORA_SORTEO, esDiaCumple } from '../utils/promoCumple.js';
import { useCuponCumple, marcarParticipa } from '../utils/cuponCumple.js';
import PaymentInfo from './PaymentInfo.jsx';

// Última venta anotada, para no anotarla de nuevo si se reintenta el envío.
// Media hora alcanza de sobra: un reintento pasa en segundos.
const ULTIMO_KEY = 'buba-ultimo-pedido';
const ULTIMO_TTL_MS = 30 * 60 * 1000;

function yaAnotado(firma) {
    try {
        const raw = localStorage.getItem(ULTIMO_KEY);
        if (!raw) return false;
        const ultimo = JSON.parse(raw);
        return ultimo.firma === firma && Date.now() - ultimo.ts < ULTIMO_TTL_MS;
    } catch {
        return false;
    }
}

function anotar(firma) {
    try {
        localStorage.setItem(ULTIMO_KEY, JSON.stringify({ firma, ts: Date.now() }));
    } catch {
        // ignore
    }
}

function olvidarUltimo() {
    try {
        localStorage.removeItem(ULTIMO_KEY);
    } catch {
        // ignore
    }
}

/**
 * Medios de pago que se ofrecen.
 *
 * El cliente (QR) elige sólo transferencia o efectivo: con el posnet la
 * comisión la paga el negocio, así que esa opción no se le ofrece. En el
 * mostrador (iPad del local, tablet del truck) el personal además puede
 * cobrar con el posnet: tarjeta de débito o crédito, o QR. La plata del
 * posnet llega días después; por eso importa distinguirla (el cierre de caja
 * la muestra aparte).
 */
function mediosDePago() {
    const truck = getUnidad() === 'food_truck';
    const medios = [
        { id: 'transferencia', icono: '🏦', label: 'Transferencia', sub: 'al alias' },
        { id: 'efectivo', icono: '💵', label: 'Efectivo', sub: truck ? 'en el truck' : 'en el local' },
    ];
    if (esMostrador()) {
        // Tarjeta y QR se cobran con el mismo posnet pero se anotan por separado (parte 29).
        medios.push({ id: 'tarjeta', icono: '💳', label: 'Tarjeta', sub: 'débito o crédito' });
        medios.push({ id: 'qr', icono: '📱', label: 'QR', sub: truck ? 'Mercado Pago' : 'código QR' });
        // Uber Eats ya no se carga acá (09/10): los pedidos de Uber entran solos
        // con el reporte semanal que se sube en BüBa Gestión, con su precio real.
    }
    return medios;
}

/**
 * Aviso que aparece al elegir el medio de pago: qué hay que hacer. Con
 * transferencia no hace falta, ya aparece el recuadro con el alias.
 */
function avisoDePago(medio) {
    const staff = esMostrador();
    const truck = getUnidad() === 'food_truck';
    if (medio === 'efectivo') {
        return staff
            ? { icono: '💵', texto: 'Cobrá en efectivo antes de entregar.' }
            : { icono: '💵', texto: truck ? 'Pagás en efectivo cuando retirás en el truck.' : 'Pagás en efectivo cuando retirás en el local.' };
    }
    if (medio === 'tarjeta') {
        return { icono: '💳', texto: truck ? 'Cobrá con el posnet de Mercado Pago.' : 'Cobrá con el posnet.' };
    }
    if (medio === 'qr') {
        return { icono: '📱', texto: 'Que el cliente escanee el QR y te muestre el pago aprobado.' };
    }
    return null;
}

/** "4.200", "$ 4200" → 4200. Sólo cuentan los dígitos. */
const aEntero = (t) => parseInt(String(t || '').replace(/\D/g, ''), 10) || 0;

// Sólo el mostrador del local manda pedidos con moto.
const aceptaDelivery = () => esMostrador() && getUnidad() === 'local';

function Cart() {
    const { items, total: totalProductos, count, hasConsultarItems, setQuantity, removeItem, clearCart, startEdit, theme, toggleTheme } = useCart();
    const [open, setOpen] = useState(false);
    const [checkout, setCheckout] = useState(false);
    const [sent, setSent] = useState(false);
    // El nombre queda guardado en el teléfono para no reescribirlo en cada
    // pedido. En el mostrador no: cada pedido es de otra persona, y proponer
    // el nombre del cliente anterior es invitar a mandar el pedido a su nombre.
    const [name, setName] = useState(() => {
        if (esMostrador()) return '';
        try {
            return localStorage.getItem('buba-name') || '';
        } catch {
            return '';
        }
    });
    const [note, setNote] = useState('');
    const [nameError, setNameError] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState(null); // 'transferencia' | 'efectivo' | 'tarjeta' | 'qr' (los dos últimos sólo mostrador)
    // La aclaración casi nunca se usa y ocupaba media pantalla del celular:
    // queda plegada detrás de un botón chico.
    const [conNota, setConNota] = useState(false);
    const [paymentError, setPaymentError] = useState(false);
    // Delivery con moto (mostrador): el cliente paga los productos MÁS el envío
    // que cotizó Uber. El envío viaja aparte para poder separarlo en la caja.
    const [salida, setSalida] = useState('local'); // 'local' | 'delivery'
    const [envioTexto, setEnvioTexto] = useState('');
    const [envioError, setEnvioError] = useState(false);
    const pagoRef = useRef(null);
    const [copiado, setCopiado] = useState(false);
    const copiadoRef = useRef(null);
    const [bump, setBump] = useState(false);
    const prevCount = useRef(count);

    // Descuento (sólo mostrador, escondido detrás del 🎟️): cupón en $, cupón de % o tarjeta completa.
    const [cuponAbierto, setCuponAbierto] = useState(false);
    const [desc, setDesc] = useState({ tipo: '', valor: '', linea: '', nota: '' });
    const lineaGratis = desc.tipo === 'tarjeta' ? items.find((it) => it.id === desc.linea) : null;
    // Cumple de BüBa (21/12): 2da unidad al 50% pidiendo desde la app. Ver utils/promoCumple.js.
    const cumple = promoCumpleActiva();
    // En el mostrador, el 21/12 el cupón tiene un botón 🎂 que calcula la promo
    // del cumple solo (para el que no puede pedir por la app).
    const descuento = esMostrador()
        ? desc.tipo === 'cumple'
            ? calcularDescuentoCumple(items)
            : calcularDescuento(totalProductos, { tipo: desc.tipo, valor: desc.tipo === 'tarjeta' ? lineaGratis?.unitPrice : desc.valor })
        : cumple ? calcularDescuentoCumple(items) : 0;
    // Cupón del cumple (parte 61): viaja con el pedido aunque no haya descuento
    // (un solo producto, o fuera de horario): con él el pedido participa del sorteo.
    const cuponCumple = useCuponCumple();
    const conCupon = !esMostrador() && etapaCumple() === 'cumple' && cuponCumple?.numero ? cuponCumple : null;
    const descuentoParaBase = esMostrador()
        ? descuento > 0
            ? desc.tipo === 'cumple'
                ? { tipo: 'monto', valor: descuento, nota: NOTA_CUMPLE }
                : { tipo: desc.tipo, valor: desc.tipo === 'tarjeta' ? lineaGratis.unitPrice : Number(desc.valor), nota: desc.nota.trim() }
            : null
        : descuento > 0 || conCupon?.token
            ? { tipo: 'monto', valor: descuento, nota: NOTA_CUMPLE, ...(conCupon?.token ? { cupon: conCupon.token } : {}) }
            : null;
    const etiquetaDescuento = (cumple && !esMostrador()) || (esMostrador() && desc.tipo === 'cumple') ? '🎂 Cumple BüBa · 2da al 50%' : '🏷️ Descuento';

    const delivery = aceptaDelivery() && salida === 'delivery';
    const envio = delivery ? aEntero(envioTexto) : 0;
    // Lo que se cobra: con delivery incluye el envío; con descuento, ya descontado.
    const total = totalProductos - descuento + envio;

    useEffect(() => () => clearTimeout(copiadoRef.current), []);

    // Al agregar algo, el carrito late y se expande mostrando "Agregado ✓".
    // Antes duraba 400 ms: medio parpadeo que nadie llegaba a ver, menos
    // alguien con las manos ocupadas. 1,5 s alcanza para registrarlo sin molestar.
    useEffect(() => {
        if (count > prevCount.current) {
            setBump(true);
            const t = setTimeout(() => setBump(false), 1500);
            prevCount.current = count;
            return () => clearTimeout(t);
        }
        prevCount.current = count;
    }, [count]);

    // El alias aparece más abajo del pliegue, y el botón de enviar está fijo
    // al pie: sin esto el cliente podía mandar el pedido sin haberlo visto.
    useEffect(() => {
        if (paymentMethod === 'transferencia' && pagoRef.current) {
            pagoRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }, [paymentMethod]);

    const handleEdit = (item) => {
        startEdit(item);
        setOpen(false);
        setTimeout(() => {
            const el = document.getElementById(item.categoryId);
            if (el) {
                const top = el.getBoundingClientRect().top + window.scrollY - 68;
                window.scrollTo({ top, behavior: 'smooth' });
            }
        }, 120);
    };

    const handleOpen = () => {
        setCheckout(false);
        setSent(false);
        setOpen(true);
    };

    const handleClose = () => {
        setOpen(false);
        setCheckout(false);
        setSent(false);
    };

    const goToCheckout = () => setCheckout(true);

    // Estado del local al momento de pagar. Si está cerrado no bloqueamos el
    // envío (el cliente puede querer dejarlo pedido igual), pero avisamos
    // para que no se quede esperando una respuesta que no va a llegar.
    const estado = getEstadoLocal();

    const handleSend = () => {
        // Los dos errores se marcan juntos: si no, el cliente corrige uno,
        // vuelve a tocar enviar y recién ahí se entera del otro.
        const faltaNombre = !name.trim();
        const faltaPago = !paymentMethod;
        const faltaEnvio = delivery && envio <= 0;
        setNameError(faltaNombre);
        setPaymentError(faltaPago);
        setEnvioError(faltaEnvio);
        if (faltaNombre || faltaPago || faltaEnvio) return;

        if (!esMostrador()) {
            try {
                localStorage.setItem('buba-name', name.trim());
            } catch {
                // ignore
            }
        }

        // Anotamos ANTES de saltar a WhatsApp, sin esperar la respuesta. No
        // hay await en el medio, así que el salto sigue estando dentro del
        // clic del usuario y el navegador no lo bloquea; pero el pedido a la
        // base arranca mientras la pestaña todavía está en primer plano, en
        // vez de justo cuando el sistema la congela para abrir WhatsApp.
        //
        // Si esta misma venta ya se anotó, se saltea: es un reintento porque
        // WhatsApp falló, no una venta nueva.
        // Ojo: el nombre no va. La aclaración sí (parte 50), para verla en el panel.
        // La firma NO incluye el medio de pago: cambiar de efectivo a
        // transferencia no hace que sea otro pedido.
        const firma = firmaPedido(items, total);
        // En modo prueba del cumple (deploy de prueba) no se anota nada.
        if (!esPruebaCumple() && !yaAnotado(firma)) {
            anotar(firma);
            void registrarPedido({ items, total, medioPago: paymentMethod, envio, descuento: descuentoParaBase, aclaracion: note });
        }
        if (conCupon) marcarParticipa();

        enviarWhatsApp();
        setSent(true);
    };

    // Reintento manual: abre WhatsApp de nuevo SIN volver a anotar la venta.
    const enviarWhatsApp = () => {
        sendOrderToWhatsApp({ items, total, name: name.trim(), note, hasConsultarItems, paymentMethod, envio, descuento, etiquetaDescuento, cuponCumple: conCupon });
    };

    // Respaldo para cuando WhatsApp no llega a mandarse (con señal floja no
    // puede resolver el número). Se copia el mensaje entero para pegarlo a mano.
    const handleCopyOrder = async () => {
        const texto = buildOrderMessage({
            items, total, name: name.trim(), note, hasConsultarItems, paymentMethod, envio, descuento, etiquetaDescuento, cuponCumple: conCupon,
        });
        if (await copyToClipboard(texto)) {
            setCopiado(true);
            clearTimeout(copiadoRef.current);
            copiadoRef.current = setTimeout(() => setCopiado(false), 2000);
        }
    };

    const handleNewOrder = () => {
        clearCart();
        olvidarUltimo();
        if (esMostrador()) setName('');
        setNote('');
        setConNota(false);
        setPaymentMethod(null);
        setPaymentError(false);
        setSalida('local');
        setEnvioTexto('');
        setEnvioError(false);
        setDesc({ tipo: '', valor: '', linea: '', nota: '' });
        setCuponAbierto(false);
        setCheckout(false);
        setSent(false);
        setOpen(false);
    };

    const handleClear = () => {
        clearCart();
        olvidarUltimo();
    };

    return (
        <>
            {/* Toggle de tema — flotante arriba del carrito */}
            <button className="theme-toggle theme-toggle-fab" onClick={toggleTheme} aria-label="Cambiar tema">
                {theme === 'light' ? '🌙' : '☀️'}
            </button>

            {/* Botón del carrito */}
            <button
                className={`cart-fab ${bump ? 'cart-fab-bump' : ''} ${items.length > 0 ? 'cart-fab-lleno' : ''}`}
                onClick={handleOpen}
                aria-label={
                    items.length > 0
                        ? `Ver mi pedido: ${count} ${count === 1 ? 'producto' : 'productos'}, ${formatPrice(totalProductos)}`
                        : 'Ver mi pedido'
                }
            >
                <span className="cart-fab-icono" aria-hidden="true">🛒</span>

                {items.length > 0 && (
                    bump ? (
                        <span className="cart-fab-aviso">Agregado ✓ · Ver pedido</span>
                    ) : (
                        <span className="cart-fab-info">
                            <span className="cart-fab-count">{count}</span>
                            <span className="cart-fab-total">{formatPrice(totalProductos)}</span>
                        </span>
                    )
                )}
            </button>

            {open && (
                <>
                    <div className="cart-overlay" onClick={handleClose} />
                    <div className="cart-panel">

                        {/* PEDIDO ENVIADO */}
                        {sent ? (
                            <div className="cart-confirm">
                                <div className="cart-confirm-icon">✅</div>
                                <h3>¡Pedido enviado!</h3>
                                <p>
                                    {delivery ? 'El delivery' : 'Tu pedido'} a nombre de <strong>{name}</strong> ya viaja por WhatsApp.
                                    {paymentMethod === 'efectivo'
                                        ? ' Lo pagás en el mostrador 💵'
                                        : paymentMethod === 'tarjeta'
                                            ? ' Se cobra con tarjeta 💳'
                                            : paymentMethod === 'qr'
                                                ? ' Se cobra con QR 📱'
                                            : ' Acá tenés de nuevo los datos para transferir 👇'}
                                </p>
                                {conCupon && conCupon.abierto !== false && (
                                    <div className="cumple-enviado" role="status">
                                        <p className="cumple-enviado-titulo">🎟️ Participás del sorteo de las {HORA_SORTEO}</p>
                                        <p className="cumple-enviado-numero">#{conCupon.numero}<span> · {conCupon.codigo}</span></p>
                                        <p className="cumple-enviado-letra">Guardá este número: si sale, mostrás esta pantalla en el local.</p>
                                    </div>
                                )}
                                {/* Respaldo para quien sí vuelve al menú: los datos ya los vio
                                    en el checkout y también le quedaron en el chat de WhatsApp. */}
                                {paymentMethod === 'transferencia' && (
                                    <PaymentInfo total={total} hasConsultarItems={hasConsultarItems} />
                                )}
                                <button className="builder-add-btn" onClick={handleNewOrder}>Hacer un nuevo pedido</button>

                                {/*
                                  Respaldo por si WhatsApp no llegó a mandarse. Con señal floja
                                  no puede resolver el número y muestra su propio cartel de error
                                  — pero eso pasa DENTRO de WhatsApp, así que desde acá no hay
                                  forma de distinguirlo de un envío exitoso. Por eso está siempre,
                                  chico y al pie: el que envió bien lo ignora, y el que no, lo tiene
                                  a mano sin tener que rearmar el pedido.

                                  "Reintentar" no vuelve a anotar la venta: para eso está la firma
                                  del carrito en localStorage.
                                */}
                                <div className="cart-confirm-fallback">
                                    <span className="cart-confirm-fallback-label">¿No se pudo enviar?</span>
                                    <div className="cart-confirm-fallback-acciones">
                                        <button type="button" onClick={enviarWhatsApp}>Reintentar</button>
                                        <button type="button" onClick={handleCopyOrder}>
                                            {copiado ? 'Copiado ✓' : 'Copiar pedido'}
                                        </button>
                                    </div>
                                </div>

                                <button className="cart-clear-btn" onClick={handleClose}>Cerrar</button>
                            </div>

                            /* CHECKOUT: nombre + nota */
                        ) : checkout ? (
                            <>
                                <div className="cart-panel-header">
                                    <h3>Últimos datos</h3>
                                    <button className="cart-close-btn" onClick={() => setCheckout(false)}>←</button>
                                </div>

                                <div className="cart-checkout-body">
                                    {!estado.abierto && getUnidad() === 'local' && !esMostrador() && (
                                        <div className="aviso-cerrado" role="status">
                                            <span className="aviso-cerrado-icono" aria-hidden="true">🌙</span>
                                            <div>
                                                <strong>Ahora estamos cerrados</strong>
                                                <p>{getTextoEstado(estado)}. Podés mandarlo igual, pero te vamos a responder cuando abramos.</p>
                                            </div>
                                        </div>
                                    )}

                                    <label className="checkout-field">
                                        <span>¿A nombre de quién? <em className="req">*</em></span>
                                        <input
                                            type="text"
                                            value={name}
                                            placeholder={esMostrador() ? 'Nombre del cliente' : 'Tu nombre'}
                                            maxLength={40}
                                            autoComplete="given-name"
                                            className={nameError ? 'input-error' : ''}
                                            onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) setNameError(false); }}
                                            // Con el nombre ya guardado no se abre el teclado: taparía los medios de pago.
                                            autoFocus={!name}
                                        />
                                        {nameError && <span className="field-error">Necesitamos tu nombre para preparar el pedido</span>}
                                    </label>

                                    {aceptaDelivery() && (
                                        <div className="checkout-field">
                                            <span>¿Cómo sale? <em className="req">*</em></span>
                                            <div className="payment-method-group salida-group" role="radiogroup" aria-label="Cómo sale el pedido">
                                                {[
                                                    { id: 'local', icono: '🏪', label: 'En el local', sub: 'retira' },
                                                    { id: 'delivery', icono: '🛵', label: 'Delivery', sub: 'moto de Uber' },
                                                ].map((o) => (
                                                    <button
                                                        key={o.id}
                                                        type="button"
                                                        role="radio"
                                                        className={`payment-method-option salida-${o.id} ${salida === o.id ? 'selected' : ''}`}
                                                        aria-checked={salida === o.id}
                                                        onClick={() => {
                                                            setSalida(o.id);
                                                            setEnvioError(false);
                                                            if (o.id === 'delivery') setConNota(true);
                                                        }}
                                                    >
                                                        <span className="payment-method-icon" aria-hidden="true">{o.icono}</span>
                                                        <span>{o.label}</span>
                                                        <small className="payment-method-sub">{o.sub}</small>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {delivery && (
                                        <div className="checkout-field envio-field">
                                            <span><label htmlFor="envio-monto">Envío que cotizó Uber</label> <em className="req">*</em></span>
                                            <div className={`envio-input ${envioError ? 'input-error' : ''}`}>
                                                <span aria-hidden="true">$</span>
                                                <input
                                                    id="envio-monto"
                                                    type="text"
                                                    inputMode="numeric"
                                                    placeholder="Ej: 4200"
                                                    value={envioTexto}
                                                    maxLength={7}
                                                    autoFocus
                                                    onChange={(e) => { setEnvioTexto(e.target.value.replace(/\D/g, '')); setEnvioError(false); }}
                                                />
                                            </div>
                                            {envioError && <span className="field-error">Poné lo que cotizó Uber para el envío</span>}
                                            <div className="envio-desglose" aria-live="polite">
                                                <div><span>Productos</span><span>{formatPrice(totalProductos)}</span></div>
                                                <div><span>🛵 Envío</span><span>{formatPrice(envio)}</span></div>
                                                <div className="envio-total"><span>Total a cobrar</span><span>{formatPrice(total)}</span></div>
                                            </div>
                                        </div>
                                    )}

                                    {/*
                                      El método de pago se elige ACÁ, antes de enviar. Al tocar
                                      "Enviar" se abre WhatsApp y el cliente sale del menú: si el
                                      alias apareciera recién después, no lo ve nunca.
                                    */}
                                    <div className="checkout-field">
                                        <span>¿Cómo {esMostrador() ? 'paga' : 'vas a pagar'}? <em className="req">*</em></span>
                                        <div className={`payment-method-group ${esMostrador() ? 'cuatro' : ''}`} role="radiogroup" aria-label="Medio de pago">
                                            {mediosDePago().map((m) => (
                                                <button
                                                    key={m.id}
                                                    type="button"
                                                    role="radio"
                                                    className={`payment-method-option ${m.id} ${paymentMethod === m.id ? 'selected' : ''}`}
                                                    aria-checked={paymentMethod === m.id}
                                                    onClick={() => { setPaymentMethod(m.id); setPaymentError(false); }}
                                                >
                                                    <span className="payment-method-icon" aria-hidden="true">{m.icono}</span>
                                                    <span>{m.label}</span>
                                                    <small className="payment-method-sub">{m.sub}</small>
                                                </button>
                                            ))}
                                        </div>
                                        {paymentError && <span className="field-error">Elegí cómo {esMostrador() ? 'paga' : 'vas a pagar'}</span>}
                                    </div>

                                    {avisoDePago(paymentMethod) && (
                                        // key: al cambiar de medio el aviso vuelve a entrar con su animación
                                        <p key={paymentMethod} className={`pago-aviso ${paymentMethod}`} role="status">
                                            <span className="pago-aviso-icono" aria-hidden="true">{avisoDePago(paymentMethod).icono}</span>
                                            {avisoDePago(paymentMethod).texto}
                                        </p>
                                    )}

                                    {paymentMethod === 'transferencia' && (
                                        <div ref={pagoRef}>
                                            <PaymentInfo
                                                total={total}
                                                hasConsultarItems={hasConsultarItems}
                                                variant="checkout"
                                            />
                                        </div>
                                    )}

                                    {conNota || note ? (
                                        <label className="checkout-field">
                                            <span>Aclaración <span className="opcional-tag">opcional</span></span>
                                            <textarea
                                                value={note}
                                                placeholder={delivery ? 'Dirección y datos para la moto' : 'Ej: sin azúcar, para llevar, sin maní…'}
                                                maxLength={200}
                                                rows={2}
                                                autoFocus={conNota && !note && !delivery}
                                                onChange={(e) => setNote(e.target.value)}
                                            />
                                        </label>
                                    ) : (
                                        <button type="button" className="checkout-agregar-nota" onClick={() => setConNota(true)}>
                                            + Agregar una aclaración <span>(sin azúcar, para llevar…)</span>
                                        </button>
                                    )}

                                    {hasConsultarItems && (
                                        <p className="cart-consultar-note">Algunos ítems se cotizan en el mostrador</p>
                                    )}
                                </div>

                                <div className="cart-panel-footer">
                                    {/* El total va en el botón: es lo último que se mira antes de enviar. */}
                                    <button className="builder-add-btn checkout-enviar" onClick={handleSend}>
                                        <span>Enviar por WhatsApp 📲</span>
                                        <span className="checkout-enviar-total">{formatPrice(total)}</span>
                                    </button>
                                    <p className="cart-hint">Se abrirá WhatsApp con tu pedido ya escrito — solo tenés que enviarlo</p>
                                </div>
                            </>

                            /* CARRITO VACÍO */
                        ) : items.length === 0 ? (
                            <div className="cart-empty">
                                <div className="cart-empty-icon">🧋</div>
                                <h3>Todavía no agregaste nada</h3>
                                <p>Explorá el menú y armá tu pedido — vas a poder revisarlo acá antes de enviarlo.</p>
                                <button className="builder-add-btn" onClick={handleClose}>Explorar el menú 👆</button>
                            </div>

                            /* LISTA NORMAL */
                        ) : (
                            <>
                                <div className="cart-panel-header">
                                    <h3>Tu pedido</h3>
                                    <span className="cart-header-acciones">
                                        {esMostrador() && (
                                            <button type="button" className={`cart-cupon-btn ${descuento > 0 ? 'activo' : ''}`} onClick={() => setCuponAbierto((v) => !v)}
                                                aria-label="Descuento" aria-expanded={cuponAbierto} title="Descuento">🎟️</button>
                                        )}
                                        <button className="cart-close-btn" onClick={handleClose}>✕</button>
                                    </span>
                                </div>

                                {esMostrador() && cuponAbierto && (
                                    <div className="cart-cupon">
                                        <div className="cart-cupon-tipos" role="group" aria-label="Tipo de descuento">
                                            <button type="button" className={`panel-chip ${desc.tipo === '' ? 'activo' : ''}`} onClick={() => setDesc({ ...desc, tipo: '' })}>Sin descuento</button>
                                            {esDiaCumple() && (
                                                <button type="button" className={`panel-chip panel-chip-cumple ${desc.tipo === 'cumple' ? 'activo' : ''}`} onClick={() => setDesc({ ...desc, tipo: 'cumple', valor: '' })}>🎂 Cumple · 2da al 50%</button>
                                            )}
                                            {TIPOS_DESCUENTO.map((t) => (
                                                <button key={t.id} type="button" className={`panel-chip ${desc.tipo === t.id ? 'activo' : ''}`}
                                                    onClick={() => setDesc({ ...desc, tipo: t.id, valor: t.id === desc.tipo ? desc.valor : '' })}>{t.etiqueta}</button>
                                            ))}
                                        </div>
                                        {desc.tipo === 'monto' && (
                                            <input type="text" inputMode="numeric" placeholder="Cuánto se descuenta ($)" aria-label="Cuánto se descuenta" value={desc.valor}
                                                onChange={(e) => setDesc({ ...desc, valor: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
                                        )}
                                        {desc.tipo === 'porcentaje' && (
                                            <input type="text" inputMode="numeric" placeholder="Porcentaje (%)" aria-label="Porcentaje" value={desc.valor}
                                                onChange={(e) => { const n = e.target.value.replace(/\D/g, '').slice(0, 3); setDesc({ ...desc, valor: n === '' ? '' : String(Math.min(100, Number(n))) }); }} />
                                        )}
                                        {desc.tipo === 'tarjeta' && (
                                            <select aria-label="Qué producto va gratis" value={desc.linea} onChange={(e) => setDesc({ ...desc, linea: e.target.value })}>
                                                <option value="">Qué producto va gratis…</option>
                                                {items.filter((it) => it.unitPrice > 0).map((it) => (
                                                    <option key={it.id} value={it.id}>{it.label} · {formatPrice(it.unitPrice)}</option>
                                                ))}
                                            </select>
                                        )}
                                        {desc.tipo === 'cumple' && (
                                            <p className="cart-cupon-cumple">La mitad más barata de los productos sale al 50% (los combos no entran){descuento > 0 ? `: −${formatPrice(descuento)}` : ': sumá al menos 2 productos'}.</p>
                                        )}
                                        {desc.tipo && desc.tipo !== 'cumple' && (
                                            <input type="text" maxLength={120} placeholder="Nota (opcional): cupón Instagram…" aria-label="Nota del descuento" value={desc.nota}
                                                onChange={(e) => setDesc({ ...desc, nota: e.target.value })} />
                                        )}
                                    </div>
                                )}

                                <div className="cart-items-list">
                                    {items.map((item) => {
                                        const lineTotal = (item.unitPrice || 0) * item.quantity;
                                        const isBuilder = !!item.builderType;
                                        return (
                                            <div className="cart-item" key={item.id}>
                                                <div className="cart-item-info">
                                                    <span className="cart-item-label">{item.label}</span>
                                                    <span className={`cart-item-price ${item.unitPrice == null ? 'consultar' : ''}`}>
                            {item.unitPrice == null ? 'A consultar' : formatPrice(lineTotal)}
                          </span>
                                                    <div className="cart-item-controls">
                                                        <div className="cart-qty">
                                                            <button onClick={() => setQuantity(item.id, item.quantity - 1)} aria-label="Restar">−</button>
                                                            <span>{item.quantity}</span>
                                                            <button onClick={() => setQuantity(item.id, item.quantity + 1)} aria-label="Sumar">+</button>
                                                        </div>
                                                        {isBuilder && (
                                                            <button className="cart-edit-btn" onClick={() => handleEdit(item)}>✏️ Editar</button>
                                                        )}
                                                    </div>
                                                </div>
                                                <button className="cart-item-remove" onClick={() => removeItem(item.id)} aria-label="Eliminar">✕</button>
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="cart-panel-footer">
                                    {descuento > 0 && (
                                        <div className={`cart-total-row cart-descuento-row${cumple && !esMostrador() ? ' cumple-brillo' : ''}`} key={descuento}>
                                            <span className="cart-total-label">{etiquetaDescuento}</span>
                                            <span>−{formatPrice(descuento)}</span>
                                        </div>
                                    )}
                                    {cumple && faltaUnoParaElCumple(items) && (
                                        <p className="cart-cumple-aviso">🎂 ¡Es el cumple de BüBa! Sumá otro producto y el de menor precio sale al 50%.</p>
                                    )}
                                    <div className="cart-total-row">
                                        <span className="cart-total-label">Total</span>
                                        <span className="cart-total-price">{formatPrice(totalProductos - descuento)}</span>
                                    </div>
                                    {hasConsultarItems && (
                                        <p className="cart-consultar-note">Algunos ítems se cotizan en el mostrador</p>
                                    )}
                                    <button className="builder-add-btn" onClick={goToCheckout}>Continuar →</button>
                                    <button className="cart-clear-btn" onClick={handleClear}>Limpiar pedido</button>
                                </div>
                            </>
                        )}
                    </div>
                </>
            )}
        </>
    );
}

export default Cart;