import { useState } from 'react';
import { menuCategories, getFeaturedProducts, parsePrice, edicionEspecial } from '../data/menu';
import { etapaCumple, HORA_SORTEO, HORA_TORTA } from '../utils/promoCumple.js';
import { useCuponCumple } from '../utils/cuponCumple.js';
import { ABRIR_CUMPLE } from './CumplePopup.jsx';
import { useCart } from '../context/CartContext';
import IceCreamBuilder from './IceCreamBuilder';
import MedialunasSelector from './MedialunasSelector';
import LicuadoBuilder from './LicuadoBuilder';
import MilkshakeBuilder from './MilkshakeBuilder';
import WaffleBuilder from './WaffleBuilder';
import ProductosDeCategoria from './ProductosDeCategoria';
import PromoSection from './PromoSection';
import { getProductImage } from '../utils/productImages.js';
import { useDisponibilidad } from '../context/DisponibilidadContext.jsx';
import { computePresetPrice, buildPresetCartItem } from '../utils/waffle.js';
import ExtrasPicker from './ExtrasPicker.jsx';
import { resumenExtras, precioConExtras } from '../utils/extras.js';

const formatPrice = (n) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);

function FeaturedCard({ item }) {
    const { addItem } = useCart();
    const { estaAgotado } = useDisponibilidad();
    const [justAdded, setJustAdded] = useState(false);

    // Un destacado puede ser un producto común o un waffle ya armado (preset).
    // El waffle no tiene tamaños ni precio fijo: sale de su combinación.
    const esPreset = !!item.isPreset;
    // La categoría hace falta para dos cosas: calcular el precio de un preset
    // y saber si admite adicionales (perlas extra en los bubble teas).
    const categoria = menuCategories.find((c) => c.id === item.categoryId);
    const categoriaPreset = esPreset ? categoria : null;

    const sizes = [
        { key: 'medium', label: 'Mediano', raw: item.sizes?.medium },
        { key: 'large', label: 'Grande', raw: item.sizes?.large },
    ]
        .filter((s) => s.raw && s.raw !== 'N/A')
        .map((s) => ({ ...s, price: parsePrice(s.raw) }));

    const multiSize = sizes.length > 1;
    const [selectedKey, setSelectedKey] = useState(sizes[0]?.key || 'medium');
    const selected = sizes.find((s) => s.key === selectedKey) || sizes[0];

    const precioPreset = categoriaPreset ? computePresetPrice(categoriaPreset, item) : null;

    // Los presets de waffle no llevan adicionales: la categoría waffles no
    // declara "extras" y su combinación ya se arma en el propio armable.
    const [extrasElegidos, setExtrasElegidos] = useState([]);
    const extrasCategoria = esPreset ? null : categoria?.extras;
    const extras = resumenExtras(extrasCategoria, extrasElegidos);


    const handleAdd = () => {
        if (estaAgotado(item.categoryId, item.id, item)) return;

        if (esPreset) {
            if (!categoriaPreset) return;
            // Misma función que usa el armable: el waffle entra idéntico
            // venga de acá o de la sección de Waffles.
            addItem(buildPresetCartItem(categoriaPreset, item));
        } else {
            if (!selected) return;
            const sizeLabel = multiSize ? ` (${selected.label})` : '';
            addItem({
                categoryId: item.categoryId,
                categoryName: item.categoryName,
                builderType: null,
                productId: item.id,
                variante: selected.key,
                label: `${item.name}${sizeLabel}${extras.sufijoLabel}`,
                unitPrice: precioConExtras(selected.price, extras.precioExtra),
                mergeKey: `${item.categoryId}:${item.id}:${selected.key}${extras.sufijoMerge}`,
                config: extras.config,
            });
        }
        setJustAdded(true);
        setTimeout(() => setJustAdded(false), 1400);
    };

    // Los presets se buscan SÓLO por nombre completo: sus ids ("frutilla",
    // "oreo") se repiten con los del Bubble Tea y traerían la foto equivocada.
    const photo = esPreset
        ? getProductImage({ name: item.name }, item.categoryId)
        : getProductImage(item, item.categoryId);
    const agotado = estaAgotado(item.categoryId, item.id, item);

    return (
        <article className={`featured-card ${agotado ? 'agotado' : ''}`}>
            {photo ? (
                <img className="featured-image product-photo" src={photo} alt={item.name} loading="lazy" />
            ) : (
                <div className={`featured-image product-image-${item.accent || 'cyan'}`} />
            )}
            {agotado && <span className="agotado-tag">Sin stock</span>}

            <div className="featured-content">
                <div>
                    <h4>{item.name}</h4>
                    <p className="featured-category">{item.categoryName}</p>
                    <p>{item.description}</p>
                </div>

                {(sizes.length > 0 || esPreset) && (
                    <>
                        {!esPreset && multiSize && (
                            <div className="size-options">
                                {sizes.map((s) => (
                                    <button
                                        key={s.key}
                                        className={`size-option ${selectedKey === s.key ? 'selected' : ''}`}
                                        onClick={() => setSelectedKey(s.key)}
                                        type="button"
                                    >
                                        <span>{s.label}</span>
                                        <strong>{s.price == null ? 'Consultar' : formatPrice(s.price)}</strong>
                                    </button>
                                ))}
                            </div>
                        )}
                        {(esPreset || !multiSize) && (
                            <div className="featured-sizes">
                                <span>
                                    {esPreset
                                        ? formatPrice(precioPreset)
                                        : selected.price == null ? 'Consultar' : formatPrice(selected.price)}
                                </span>
                            </div>
                        )}
                        {!agotado && !esPreset && (
                            <ExtrasPicker
                                extras={extrasCategoria}
                                seleccionados={extrasElegidos}
                                onChange={setExtrasElegidos}
                            />
                        )}

                        <button
                            className={`product-add-btn ${justAdded ? 'added' : ''}`}
                            onClick={handleAdd}
                            type="button"
                            disabled={agotado}
                        >
                            {agotado ? 'Sin stock' : justAdded ? 'Agregado ✓' : 'Agregar 🛒'}
                        </button>
                    </>
                )}
            </div>
        </article>
    );
}

/**
 * La edición especial (Halloween, Navidad, el cumpleaños...): arriba de los
 * destacados, con los colores del tema. Sólo si está prendida desde el panel
 * de stock del mostrador.
 */
function EdicionEspecial() {
    const c = edicionEspecial;
    return (
        <section className={`edicion-especial edicion-${c.tema}`} id={c.id}>
            <div className="edicion-header">
                <span className="edicion-icono" aria-hidden="true">{c.icon}</span>
                <div>
                    <h3>{c.name}</h3>
                    <p>{c.subtitulo}</p>
                </div>
            </div>
            {c.description && <p className="edicion-descripcion">{c.description}</p>}
            <ProductosDeCategoria category={c} />
        </section>
    );
}

/**
 * Edición especial del cumple (parte 61), sólo el 21/12: misma sección y
 * mismas clases que las otras ediciones (.edicion-especial, tema "cumple"),
 * pero en vez de productos cuenta la promo, el sorteo y la torta. Se prende
 * por fecha, no desde el panel de stock.
 */
function EdicionCumple() {
    const cupon = useCuponCumple();
    return (
        <section className="edicion-especial edicion-cumple" id="cumple">
            <div className="edicion-header">
                <span className="edicion-icono" aria-hidden="true">🎂</span>
                <div>
                    <h3>BüBa cumple 2 años</h3>
                    <p>Hoy, pidiendo desde acá</p>
                </div>
            </div>
            <div className="cumple-tarjetas">
                <div className="cumple-tarjeta cumple-tarjeta-promo">
                    <strong>50%</strong>
                    <span>en la 2da unidad</span>
                    <small>Toda la carta · de 9 a 21 h</small>
                </div>
                <div className="cumple-tarjeta">
                    <span className="cumple-tarjeta-icono" aria-hidden="true">🎟️</span>
                    <span>Sorteo de una merienda</span>
                    <small>{HORA_SORTEO}{cupon?.numero && cupon.abierto !== false ? ` · tu número: #${cupon.numero} · ${cupon.codigo}` : ''}</small>
                </div>
                <div className="cumple-tarjeta">
                    <span className="cumple-tarjeta-icono" aria-hidden="true">🍰</span>
                    <span>Corte de torta gratis</span>
                    <small>{HORA_TORTA} en el local</small>
                </div>
            </div>
            <button type="button" className="cumple-ver-cupon" onClick={() => window.dispatchEvent(new Event(ABRIR_CUMPLE))}>Ver mi número</button>
        </section>
    );
}

function MenuSection() {
    const featuredProducts = getFeaturedProducts();
    const { edicionVisible } = useDisponibilidad();

    const renderCategoryContent = (category) => {
        if (category.builderType === 'icecream') return <IceCreamBuilder category={category} />;
        if (category.builderType === 'medialunas') return <MedialunasSelector category={category} />;
        if (category.builderType === 'licuado') return <LicuadoBuilder category={category} />;
        if (category.builderType === 'milkshake') return <MilkshakeBuilder category={category} />;
        if (category.builderType === 'waffle') return <WaffleBuilder category={category} />;

        if (category.items?.length > 0) {
            return <ProductosDeCategoria category={category} />;
        }

        return (
            <div className="category-empty">
                <p>Próximamente este menú ✨</p>
                <small>Sigue nuestro Instagram para novedades: @buba_mdq</small>
            </div>
        );
    };

    return (
        <main id="menu" className="menu-section">
            {/* Sin el "Menú digital" de arriba: el tigre del hero ya dice
                "Ver todo el menú", y repetirlo sólo comía pantalla. */}
            <div className="section-heading">
                <h2>Elegidos de la casa</h2>
            </div>

            {etapaCumple() === 'cumple' && <EdicionCumple />}
            {edicionVisible && <EdicionEspecial />}

            {featuredProducts.length > 0 && (
                <section className="featured-section" id="destacados">
                    <div className="featured-header">
                        <h3>✨ Destacados</h3>
                        <p>Los favoritos de nuestros clientes</p>
                    </div>

                    <div className="featured-grid">
                        {featuredProducts.map((item) => (
                            <FeaturedCard item={item} key={`${item.categoryId}-${item.id}`} />
                        ))}
                    </div>
                </section>
            )}

            <PromoSection />

            <div className="menu-category-list">
                {menuCategories.map((category) => (
                    <section className={`menu-category menu-category-${category.accent}`} id={category.id} key={category.id}>
                        <div className="category-header">
                            <div className="category-title">
                                <span className="category-icon">{category.icon}</span>
                                <div>
                                    <h3>{category.name}</h3>
                                    {!category.type && <p>{category.items?.length ?? 0} opciones</p>}
                                </div>
                            </div>
                            {category.description && <p className="category-description">{category.description}</p>}
                        </div>

                        {renderCategoryContent(category)}
                    </section>
                ))}
            </div>
        </main>
    );
}

export default MenuSection;