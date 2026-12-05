import db from '../database/db.js';

export const EMPLOYEE_PERMISSIONS_CONTENT_ID = 'employee_permissions';

export const ADMIN_MODULES = [
    { key: 'dashboard', path: '/admin', label: 'Visão Geral', icon: '📊', exact: true },
    { key: 'site', path: '/admin/site', label: 'Site & Banners', icon: '🌐' },
    { key: 'products', path: '/admin/produtos', label: 'Produtos', icon: '📦' },
    { key: 'labels', path: '/admin/etiquetadora', label: 'Etiquetadora', icon: '🏷️' },
    { key: 'categories', path: '/admin/categorias', label: 'Categorias', icon: '📂' },
    { key: 'inventory', path: '/admin/estoque', label: 'Estoque', icon: '📋' },
    { key: 'orders', path: '/admin/pedidos', label: 'Pedidos', icon: '🛒' },
    { key: 'pos', path: '/admin/pos', label: 'Venda Balcão', icon: '💰' },
    { key: 'crediario', path: '/admin/crediario', label: 'Crediário', icon: '📒' },
    { key: 'customers', path: '/admin/clientes', label: 'Clientes', icon: '👥' },
    { key: 'suppliers', path: '/admin/fornecedores', label: 'Fornecedores', icon: '🏭' },
    { key: 'financial', path: '/admin/financeiro', label: 'Financeiro', icon: '💵' },
    { key: 'expenses', path: '/admin/despesas', label: 'Despesas', icon: '💸' },
    { key: 'coupons', path: '/admin/cupons', label: 'Cupons', icon: '🎟️' },
    { key: 'employees', path: '/admin/funcionarios', label: 'Funcionários', icon: '👔' },
    { key: 'payments', path: '/admin/pagamentos', label: 'InfinitePay', icon: '💳' },
    { key: 'settings', path: '/admin/configuracoes', label: 'Configurações', icon: '⚙️' }
];

const PERMISSION_ALIASES = {
    'products.view': ['products', 'labels'],
    products: ['products', 'labels'],
    'inventory.view': ['inventory'],
    'orders.view': ['orders'],
    reports: ['financial']
};

export function expandPermissionList(rawList = []) {
    if (!Array.isArray(rawList)) return [];
    if (rawList.includes('all')) return ['all'];
    const set = new Set();
    for (const p of rawList) {
        const clean = String(p || '').trim();
        if (!clean) continue;
        set.add(clean);
        if (PERMISSION_ALIASES[clean]) {
            for (const alias of PERMISSION_ALIASES[clean]) set.add(alias);
        }
    }
    return Array.from(set);
}

export function resolveUserPermissions(user, rolesList = [], customDoc = null) {
    if (!user) return { permissions: [], roleName: '' };

    if (user.role_id === 'role-admin' || user.type === 'admin') {
        return { permissions: ['all'], roleName: 'Administrador' };
    }

    const roleObj = (rolesList || []).find(r => r.id === user.role_id);
    const roleName = roleObj?.name || (user.type === 'employee' ? 'Funcionário' : 'Cliente');
    const customItems = Array.isArray(customDoc?.items) ? customDoc.items : [];
    const customEntry = customItems.find(it => String(it.user_id) === String(user.id));

    if (customEntry && customEntry.use_custom && Array.isArray(customEntry.permissions)) {
        return {
            permissions: expandPermissionList(customEntry.permissions),
            roleName
        };
    }

    if (roleObj && Array.isArray(roleObj.permissions)) {
        return {
            permissions: expandPermissionList(roleObj.permissions),
            roleName
        };
    }

    return {
        permissions: user.type === 'employee' ? ['pos'] : [],
        roleName
    };
}

export async function fetchUserAccessProfile(user) {
    if (!user) return { permissions: [], roleName: '' };
    if (user.role_id === 'role-admin' || user.type === 'admin') {
        return { permissions: ['all'], roleName: 'Administrador' };
    }
    try {
        const [roles, customDoc] = await Promise.all([
            db.getAll('roles'),
            db.getById('site_content', EMPLOYEE_PERMISSIONS_CONTENT_ID)
        ]);
        return resolveUserPermissions(user, roles, customDoc);
    } catch {
        return { permissions: [], roleName: 'Funcionário' };
    }
}

export function checkHasPermission(permissions = [], moduleKey = '') {
    if (!Array.isArray(permissions)) return false;
    if (permissions.includes('all')) return true;
    return permissions.includes(moduleKey);
}

export function getModuleKeyForPath(pathname = '') {
    const clean = String(pathname || '').replace(/\/+$/, '') || '/admin';
    if (clean === '/admin') return 'dashboard';
    const found = ADMIN_MODULES.find(m => !m.exact && clean.startsWith(m.path));
    return found ? found.key : 'dashboard';
}

export function getFirstAllowedAdminRoute(permissions = []) {
    if (Array.isArray(permissions) && permissions.includes('all')) return '/admin';
    const match = ADMIN_MODULES.find(m => Array.isArray(permissions) && permissions.includes(m.key));
    return match ? match.path : '/admin';
}
