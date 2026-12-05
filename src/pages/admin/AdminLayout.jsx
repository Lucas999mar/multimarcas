import { useState, useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ADMIN_MODULES, getModuleKeyForPath } from '../../utils/permissions';
import './AdminLayout.css';

export default function AdminLayout() {
    const {
        user,
        isAdmin,
        roleName,
        hasPermission,
        getFirstAllowedAdminPath,
        logout,
        loading
    } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [mobileSidebar, setMobileSidebar] = useState(false);

    useEffect(() => {
        if (!loading && !isAdmin) navigate('/login');
    }, [loading, isAdmin, navigate]);

    useEffect(() => { setMobileSidebar(false); }, [location]);

    if (loading) return <div className="page-loader"><div className="loader"></div></div>;
    if (!isAdmin) return null;

    const visibleMenuItems = ADMIN_MODULES.filter(item => hasPermission(item.key));
    const currentModuleKey = getModuleKeyForPath(location.pathname);
    const canAccessCurrentRoute = hasPermission(currentModuleKey);
    const fallbackPath = getFirstAllowedAdminPath();

    return (
        <div className="admin-layout">
            {/* Sidebar */}
            <aside className={`admin-sidebar ${sidebarOpen ? '' : 'collapsed'} ${mobileSidebar ? 'mobile-open' : ''}`}>
                <div className="admin-sidebar-header">
                    <Link to="/" className="admin-sidebar-logo" style={{ textDecoration: 'none' }}>
                        <img src="/images/logo-rpm.png" alt="RPM Multimarca" className="admin-sidebar-logo-img" />
                        {sidebarOpen && <div><span className="logo-hit">RPM</span><span className="logo-cell"> Multimarca</span></div>}
                    </Link>
                    <button className="btn btn-ghost btn-icon-sm hide-mobile" onClick={() => setSidebarOpen(!sidebarOpen)}>
                        {sidebarOpen ? '◀' : '▶'}
                    </button>
                </div>

                <nav className="admin-sidebar-nav">
                    {visibleMenuItems.map(item => {
                        const isActive = item.exact
                            ? location.pathname === item.path
                            : location.pathname.startsWith(item.path) && item.path !== '/admin';
                        return (
                            <Link key={item.path} to={item.path} className={`admin-nav-item ${isActive ? 'active' : ''}`}>
                                <span className="admin-nav-icon">{item.icon}</span>
                                {sidebarOpen && <span className="admin-nav-label">{item.label}</span>}
                            </Link>
                        );
                    })}
                </nav>

                <div className="admin-sidebar-footer">
                    <div className="admin-user-info">
                        <span>👤</span>
                        {sidebarOpen && (
                            <div>
                                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{user?.name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--gray-500)' }}>{roleName || 'Equipe'}</div>
                            </div>
                        )}
                    </div>
                    <button className="btn btn-ghost btn-sm btn-full" onClick={logout} style={{ marginTop: 8 }}>
                        {sidebarOpen ? '🚪 Sair' : '🚪'}
                    </button>
                </div>
            </aside>

            {/* Mobile Overlay */}
            {mobileSidebar && <div className="admin-overlay" onClick={() => setMobileSidebar(false)} />}

            {/* Main Content */}
            <div className={`admin-main ${sidebarOpen ? '' : 'expanded'}`}>
                <header className="admin-topbar">
                    <button className="btn btn-ghost btn-icon-sm hide-desktop" onClick={() => setMobileSidebar(true)}>☰</button>
                    <h2 className="admin-page-title">Painel Administrativo</h2>
                    <div className="admin-topbar-actions">
                        <Link to="/" className="btn btn-ghost btn-sm">🌐 Ver Site</Link>
                    </div>
                </header>
                <div className="admin-content">
                    {canAccessCurrentRoute ? (
                        <Outlet />
                    ) : (
                        <div className="card" style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center', padding: 36 }}>
                            <div style={{ fontSize: '3rem', marginBottom: 12 }}>🔒</div>
                            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: 8 }}>Acesso Restrito</h2>
                            <p style={{ color: 'var(--gray-400)', fontSize: '0.9rem', marginBottom: 20 }}>
                                Seu usuário ({roleName || 'Funcionário'}) não possui permissão para acessar esta área do painel.
                            </p>
                            {fallbackPath !== location.pathname && (
                                <Link to={fallbackPath} className="btn btn-primary">Ir para minha área liberada →</Link>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
