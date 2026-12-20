import { useState, useRef } from 'react';
import logo from '../assets/logo-buba.webp';
import { etapaCumple } from '../utils/promoCumple.js';
import tiger from '../assets/tigre-buba.webp';
import { menuCategories } from '../data/menu';
import EstadoLocal from './EstadoLocal';
import AdminPanel from './AdminPanel';

// Segundos que hay que mantener apretado el logo para abrir el panel del dueño.
// Es sólo para que ningún cliente lo encuentre de casualidad: la seguridad
// real es la contraseña, que valida Supabase.
const SEGUNDOS_PANEL = 5;

function Hero() {
    const [adminAbierto, setAdminAbierto] = useState(false);
    const timerRef = useRef(null);

    const empezarPulsacion = () => {
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setAdminAbierto(true), SEGUNDOS_PANEL * 1000);
    };

    const cancelarPulsacion = () => clearTimeout(timerRef.current);

    const handleCategoryClick = (e, id) => {
        e.preventDefault();
        const el = document.getElementById(id);
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.scrollY - 68;
        window.scrollTo({ top, behavior: 'smooth' });
    };

    const handleScrollClick = () => {
        const el = document.getElementById('destacados') || document.getElementById(menuCategories[0]?.id);
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.scrollY - 68;
        window.scrollTo({ top, behavior: 'smooth' });
    };

    return (
        <header className="hero">
            <div className="pearl pearl-1" />
            <div className="pearl pearl-2" />
            <div className="pearl pearl-3" />
            <div className="pearl pearl-4" />
            <div className="pearl pearl-5" />
            <div className="pearl pearl-6" />
            <div className="pearl pearl-7" />
            <div className="pearl pearl-8" />

            <div className="hero-shell">
                <div className="hero-logo-wrap">
                    <div
                        className="hero-logo-ring"
                        onPointerDown={empezarPulsacion}
                        onPointerUp={cancelarPulsacion}
                        onPointerLeave={cancelarPulsacion}
                        onPointerCancel={cancelarPulsacion}
                        onContextMenu={(e) => e.preventDefault()}
                    >
                        <img src={logo} alt="BüBa" className="hero-logo-img" draggable="false" />
                    </div>
                    {etapaCumple() === 'cumple' && <GorritoCumple />}
                </div>

                <div className="hero-content">
                    <p className="hero-slogan">
                        Viví la experiencia <em>BüBa</em>
                    </p>

                    <EstadoLocal variant="compacto" />
                </div>

                {/* La grilla va ANTES del tigre: es lo que la gente vino a buscar. */}
                <nav className="hero-nav" aria-label="Categorías del menú">
                    <p className="hero-nav-label">¿Qué vas a pedir hoy?</p>
                    <div className="hero-nav-grid">
                        {menuCategories.map((category) => (
                            <a
                                key={category.id}
                                href={`#${category.id}`}
                                className={`hero-nav-item ${category.grande ? 'hero-nav-item-grande' : ''}`}
                                onClick={(e) => handleCategoryClick(e, category.id)}
                            >
                                <span className="hero-nav-icon">{category.icon}</span>
                                <span className="hero-nav-name">{category.name}</span>
                                {category.grande && category.subtitulo && (
                                    <span className="hero-nav-sub">{category.subtitulo}</span>
                                )}
                            </a>
                        ))}
                    </div>
                </nav>

                <div className="hero-action-row">
                    <img src={tiger} alt="" className="hero-tiger" aria-hidden="true" />
                    <button className="hero-scroll-btn" onClick={handleScrollClick}>
                        <span className="hero-scroll-text">Ver todo el menú</span>
                        <span className="hero-scroll-arrow">↓</span>
                    </button>
                </div>
            </div>

            {adminAbierto && <AdminPanel onClose={() => setAdminAbierto(false)} />}
        </header>
    );
}

export default Hero;
/**
 * Cumple de BüBa (parte 61), sólo el 21/12: gorrito de fiesta sobre el logo
 * y una cinta "2 años". Dibujado acá (SVG), sin imágenes extra.
 */
function GorritoCumple() {
    return (
        <>
            <svg className="cumple-gorrito" viewBox="0 0 64 80" aria-hidden="true">
                <defs>
                    <clipPath id="gorrito-cono"><path d="M32 6 L58 72 L6 72 Z" /></clipPath>
                </defs>
                <path d="M32 6 L58 72 L6 72 Z" fill="#23DFF1" />
                <g clipPath="url(#gorrito-cono)" fill="#EE7AE0">
                    <rect x="-10" y="22" width="90" height="8" transform="rotate(-18 32 26)" />
                    <rect x="-10" y="42" width="90" height="8" transform="rotate(-18 32 46)" />
                    <rect x="-10" y="62" width="90" height="8" transform="rotate(-18 32 66)" />
                </g>
                <path d="M4 72 Q32 80 60 72 L60 76 Q32 84 4 76 Z" fill="#BBC1FF" />
                <circle cx="32" cy="6" r="6" fill="#FFC857" />
            </svg>
            <span className="cumple-cinta" aria-hidden="true">🎉 2 años</span>
        </>
    );
}
