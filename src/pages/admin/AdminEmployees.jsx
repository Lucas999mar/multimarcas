import { useState, useEffect } from 'react';
import db from '../../database/db';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
    ADMIN_MODULES,
    EMPLOYEE_PERMISSIONS_CONTENT_ID,
    expandPermissionList
} from '../../utils/permissions';

export default function AdminEmployees() {
    const [tab, setTab] = useState('employees');
    const [employees, setEmployees] = useState([]);
    const [roles, setRoles] = useState([]);
    const [customPermsMap, setCustomPermsMap] = useState(new Map());
    const [showUserForm, setShowUserForm] = useState(false);
    const [editingUser, setEditingUser] = useState(null);
    const [showRoleForm, setShowRoleForm] = useState(false);
    const [editingRole, setEditingRole] = useState(null);
    const [saving, setSaving] = useState(false);
    const { user: currentUser, refreshAccessProfile } = useAuth();
    const toast = useToast();

    useEffect(() => { loadAll(); }, []);

    async function loadAll() {
        const [allUsers, allRoles, customDoc] = await Promise.all([
            db.getAll('users'),
            db.getAll('roles'),
            db.getById('site_content', EMPLOYEE_PERMISSIONS_CONTENT_ID)
        ]);

        const staff = (allUsers || []).filter(
            u => u.type === 'admin' || u.type === 'employee' || u.role_id?.startsWith('role-')
        );
        setEmployees(staff);
        setRoles((allRoles || []).sort((a, b) => (b.level || 0) - (a.level || 0)));

        const map = new Map();
        for (const entry of (Array.isArray(customDoc?.items) ? customDoc.items : [])) {
            if (entry?.user_id) map.set(String(entry.user_id), entry);
        }
        setCustomPermsMap(map);
    }

    function openNewEmployee() {
        const defaultRole = roles.find(r => r.id === 'role-seller') || roles[0] || { id: 'role-seller', permissions: ['pos'] };
        setEditingUser({
            name: '',
            email: '',
            password: '',
            phone: '',
            document: '',
            role_id: defaultRole.id,
            active: true,
            use_custom: false,
            permissions: expandPermissionList(defaultRole.permissions || ['pos'])
        });
        setShowUserForm(true);
    }

    function openEditEmployee(emp) {
        const customEntry = customPermsMap.get(String(emp.id));
        const roleObj = roles.find(r => r.id === emp.role_id);
        const basePerms = customEntry?.use_custom
            ? expandPermissionList(customEntry.permissions || [])
            : expandPermissionList(roleObj?.permissions || []);

        setEditingUser({
            ...emp,
            password: '',
            use_custom: Boolean(customEntry?.use_custom),
            permissions: basePerms
        });
        setShowUserForm(true);
    }

    function handleUserRoleChange(newRoleId) {
        const roleObj = roles.find(r => r.id === newRoleId);
        const rolePerms = expandPermissionList(roleObj?.permissions || []);
        setEditingUser(prev => ({
            ...prev,
            role_id: newRoleId,
            permissions: prev.use_custom ? prev.permissions : rolePerms
        }));
    }

    function toggleUserModule(key) {
        setEditingUser(prev => {
            const set = new Set(prev.permissions || []);
            if (set.has('all')) {
                set.delete('all');
                ADMIN_MODULES.forEach(m => set.add(m.key));
            }
            if (set.has(key)) set.delete(key);
            else set.add(key);
            return { ...prev, permissions: Array.from(set) };
        });
    }

    async function saveEmployee() {
        if (!editingUser?.name?.trim()) { toast.error('Informe o nome do funcionário'); return; }
        const normalizedEmail = String(editingUser.email || '').trim().toLowerCase();
        if (!normalizedEmail || !normalizedEmail.includes('@')) { toast.error('Informe um e-mail de login válido'); return; }
        if (!editingUser.id && !String(editingUser.password || '').trim()) {
            toast.error('Defina uma senha inicial de acesso');
            return;
        }
        if (!editingUser.role_id) { toast.error('Selecione o cargo'); return; }

        setSaving(true);
        try {
            const existingAll = await db.getAll('users');
            const duplicate = existingAll.find(
                u => String(u.email || '').trim().toLowerCase() === normalizedEmail && String(u.id) !== String(editingUser.id || '')
            );
            if (duplicate) {
                toast.error('Já existe um usuário cadastrado com este e-mail.');
                setSaving(false);
                return;
            }

            const isRootAdmin = editingUser.id === '00000000-0000-0000-0000-000000000001';
            const userType = (editingUser.role_id === 'role-admin' || isRootAdmin) ? 'admin' : 'employee';

            const payload = {
                name: editingUser.name.trim(),
                email: normalizedEmail,
                phone: (editingUser.phone || '').trim(),
                whatsapp: (editingUser.phone || '').trim(),
                document: (editingUser.document || '').trim() || null,
                role_id: editingUser.role_id,
                type: userType,
                active: isRootAdmin ? true : editingUser.active !== false
            };

            if (editingUser.id) {
                payload.id = editingUser.id;
            }
            if (String(editingUser.password || '').trim()) {
                payload.password_hash = String(editingUser.password).trim();
            }

            const savedUser = await db.put('users', payload);

            // Persiste permissões personalizadas se habilitado
            const customDoc = await db.getById('site_content', EMPLOYEE_PERMISSIONS_CONTENT_ID);
            const prevItems = Array.isArray(customDoc?.items) ? customDoc.items : [];
            const nextItems = prevItems.filter(it => String(it.user_id) !== String(savedUser.id));
            if (editingUser.use_custom && userType !== 'admin') {
                nextItems.push({
                    user_id: String(savedUser.id),
                    use_custom: true,
                    permissions: editingUser.permissions || []
                });
            }
            await db.put('site_content', {
                id: EMPLOYEE_PERMISSIONS_CONTENT_ID,
                type: EMPLOYEE_PERMISSIONS_CONTENT_ID,
                items: nextItems
            });

            if (String(savedUser.id) === String(currentUser?.id)) {
                await refreshAccessProfile();
            }

            toast.success(editingUser.id ? 'Funcionário atualizado!' : 'Funcionário cadastrado com sucesso!');
            setShowUserForm(false);
            loadAll();
        } catch (err) {
            toast.error('Erro ao salvar funcionário: ' + (err.message || ''));
        } finally {
            setSaving(false);
        }
    }

    async function toggleEmployeeActive(emp) {
        if (emp.id === '00000000-0000-0000-0000-000000000001' || emp.id === currentUser?.id) {
            toast.error('Não é possível desativar o administrador principal em uso.');
            return;
        }
        await db.put('users', { id: emp.id, active: !emp.active });
        toast.success(emp.active ? 'Acesso suspenso' : 'Acesso reativado');
        loadAll();
    }

    function openNewRole() {
        setEditingRole({
            id: '',
            name: '',
            level: 40,
            permissions: ['pos', 'orders', 'products']
        });
        setShowRoleForm(true);
    }

    function openEditRole(role) {
        setEditingRole({
            ...role,
            permissions: expandPermissionList(role.permissions || [])
        });
        setShowRoleForm(true);
    }

    function toggleRoleModule(key) {
        setEditingRole(prev => {
            if (prev.id === 'role-admin') return prev;
            const set = new Set(prev.permissions || []);
            if (set.has('all')) {
                set.delete('all');
                ADMIN_MODULES.forEach(m => set.add(m.key));
            }
            if (set.has(key)) set.delete(key);
            else set.add(key);
            return { ...prev, permissions: Array.from(set) };
        });
    }

    async function saveRole() {
        if (!editingRole?.name?.trim()) { toast.error('Informe o nome do cargo'); return; }
        setSaving(true);
        try {
            const slug = editingRole.name
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '') || Date.now().toString(36);
            const roleId = editingRole.id || `role-${slug}`;
            const perms = roleId === 'role-admin'
                ? ['all']
                : (editingRole.permissions || []).filter(p => p !== 'all');

            await db.put('roles', {
                id: roleId,
                name: editingRole.name.trim(),
                level: parseInt(editingRole.level, 10) || 30,
                permissions: perms
            });
            await refreshAccessProfile();
            toast.success('Cargo salvo com sucesso!');
            setShowRoleForm(false);
            loadAll();
        } catch (err) {
            toast.error('Erro ao salvar cargo: ' + (err.message || ''));
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="animate-fade">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
                <div>
                    <h1 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: 4 }}>👔 Funcionários, Cargos & Permissões</h1>
                    <p style={{ fontSize: '0.85rem', color: 'var(--gray-400)', margin: 0 }}>
                        Crie acessos individuais para sua equipe com e-mail, senha, cargo e telas permitidas.
                    </p>
                </div>
                {tab === 'employees' ? (
                    <button className="btn btn-primary" onClick={openNewEmployee}>+ Novo Funcionário</button>
                ) : (
                    <button className="btn btn-primary" onClick={openNewRole}>+ Novo Cargo</button>
                )}
            </div>

            <div className="tabs" style={{ marginBottom: 24 }}>
                <button className={`tab ${tab === 'employees' ? 'active' : ''}`} onClick={() => setTab('employees')}>👔 Funcionários ({employees.length})</button>
                <button className={`tab ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>🛡️ Cargos & Permissões ({roles.length})</button>
            </div>

            {tab === 'employees' && (
                <div className="table-wrapper">
                    <table className="table">
                        <thead>
                            <tr>
                                <th>Funcionário</th>
                                <th>E-mail (Login)</th>
                                <th>Cargo</th>
                                <th>Acesso Liberado</th>
                                <th>Status</th>
                                <th>Ações</th>
                            </tr>
                        </thead>
                        <tbody>
                            {employees.map(emp => {
                                const role = roles.find(r => r.id === emp.role_id);
                                const custom = customPermsMap.get(String(emp.id));
                                const effectivePerms = emp.type === 'admin' || emp.role_id === 'role-admin'
                                    ? ['all']
                                    : (custom?.use_custom ? expandPermissionList(custom.permissions) : expandPermissionList(role?.permissions || []));
                                const isFull = effectivePerms.includes('all');

                                return (
                                    <tr key={emp.id}>
                                        <td>
                                            <div style={{ fontWeight: 700 }}>{emp.name}</div>
                                            {emp.phone && <div style={{ fontSize: '0.76rem', color: 'var(--gray-500)' }}>{emp.phone}</div>}
                                        </td>
                                        <td style={{ fontFamily: 'monospace', fontSize: '0.84rem' }}>{emp.email}</td>
                                        <td>
                                            <span className="badge badge-blue">{role?.name || (emp.type === 'admin' ? 'Administrador' : 'Funcionário')}</span>
                                            {custom?.use_custom && <span className="badge badge-yellow" style={{ marginLeft: 6 }}>Personalizado</span>}
                                        </td>
                                        <td style={{ fontSize: '0.8rem', color: 'var(--gray-300)', maxWidth: 280 }}>
                                            {isFull
                                                ? 'Acesso Total'
                                                : effectivePerms.map(k => ADMIN_MODULES.find(m => m.key === k)?.label || k).join(', ') || 'Sem módulos'}
                                        </td>
                                        <td>
                                            <span className={`badge ${emp.active !== false ? 'badge-green' : 'badge-gray'}`}>
                                                {emp.active !== false ? 'Ativo' : 'Bloqueado'}
                                            </span>
                                        </td>
                                        <td>
                                            <div style={{ display: 'flex', gap: 4 }}>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => openEditEmployee(emp)} title="Editar Login / Permissões">✏️</button>
                                                <button className="btn btn-ghost btn-icon-sm" onClick={() => toggleEmployeeActive(emp)} title={emp.active !== false ? 'Suspender acesso' : 'Reativar acesso'}>
                                                    {emp.active !== false ? '🚫' : '✅'}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {tab === 'roles' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
                    {roles.map(role => {
                        const expanded = expandPermissionList(role.permissions || []);
                        const isTotal = expanded.includes('all') || role.id === 'role-admin';
                        return (
                            <div key={role.id} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
                                <div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                        <h3 style={{ fontWeight: 800, margin: 0 }}>{role.name}</h3>
                                        <span className="badge badge-gray">Nível {role.level}</span>
                                    </div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                        {isTotal ? (
                                            <span className="badge badge-green">🔓 Acesso Total ao Sistema</span>
                                        ) : (
                                            expanded.map(k => {
                                                const mod = ADMIN_MODULES.find(m => m.key === k);
                                                return (
                                                    <span key={k} className="badge badge-blue">
                                                        {mod ? `${mod.icon} ${mod.label}` : k}
                                                    </span>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditRole(role)}>
                                    ✏️ Editar Cargo & Permissões
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal Funcionário */}
            {showUserForm && editingUser && (
                <div className="modal-overlay" onClick={() => setShowUserForm(false)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editingUser.id ? 'Editar Funcionário' : 'Novo Funcionário'}</h3>
                            <button className="modal-close" onClick={() => setShowUserForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">Nome Completo *</label>
                                    <input type="text" className="form-input" value={editingUser.name} onChange={e => setEditingUser({ ...editingUser, name: e.target.value })} />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Telefone / WhatsApp</label>
                                    <input type="tel" className="form-input" value={editingUser.phone || ''} onChange={e => setEditingUser({ ...editingUser, phone: e.target.value })} />
                                </div>
                            </div>

                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">E-mail de Acesso (Login) *</label>
                                    <input type="email" className="form-input" value={editingUser.email} onChange={e => setEditingUser({ ...editingUser, email: e.target.value })} placeholder="vendedor@rpmultimarca.com.br" />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">{editingUser.id ? 'Nova Senha (deixe vazio p/ manter)' : 'Senha de Acesso *'}</label>
                                    <input type="password" className="form-input" value={editingUser.password} onChange={e => setEditingUser({ ...editingUser, password: e.target.value })} placeholder="••••••••" />
                                </div>
                            </div>

                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">Cargo *</label>
                                    <select className="form-select" value={editingUser.role_id || ''} onChange={e => handleUserRoleChange(e.target.value)}>
                                        {roles.map(r => (
                                            <option key={r.id} value={r.id}>{r.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">CPF (opcional)</label>
                                    <input type="text" className="form-input" value={editingUser.document || ''} onChange={e => setEditingUser({ ...editingUser, document: e.target.value })} />
                                </div>
                            </div>

                            {editingUser.role_id !== 'role-admin' && (
                                <div style={{ border: '1px solid var(--gray-800)', background: 'rgba(255,255,255,0.02)', borderRadius: 12, padding: 14, marginBottom: 14 }}>
                                    <label className="form-check" style={{ marginBottom: 10 }}>
                                        <input
                                            type="checkbox"
                                            checked={editingUser.use_custom}
                                            onChange={e => setEditingUser({ ...editingUser, use_custom: e.target.checked })}
                                        />
                                        <span style={{ fontWeight: 700 }}>Selecionar manualmente o que este funcionário pode acessar</span>
                                    </label>

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8, opacity: editingUser.use_custom ? 1 : 0.65 }}>
                                        {ADMIN_MODULES.map(mod => {
                                            const checked = editingUser.permissions?.includes('all') || editingUser.permissions?.includes(mod.key);
                                            return (
                                                <label
                                                    key={mod.key}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: 8,
                                                        padding: '8px 10px',
                                                        borderRadius: 8,
                                                        border: checked ? '1px solid rgba(59,130,246,0.5)' : '1px solid var(--gray-800)',
                                                        background: checked ? 'rgba(37,99,235,0.1)' : 'var(--black-card)',
                                                        cursor: editingUser.use_custom ? 'pointer' : 'default',
                                                        fontSize: '0.82rem'
                                                    }}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        disabled={!editingUser.use_custom}
                                                        onChange={() => toggleUserModule(mod.key)}
                                                    />
                                                    <span>{mod.icon} {mod.label}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                    {!editingUser.use_custom && (
                                        <p style={{ fontSize: '0.75rem', color: 'var(--gray-500)', marginTop: 8, marginBottom: 0 }}>
                                            Usando as permissões padrão do cargo selecionado. Marque a caixa acima para customizar individualmente.
                                        </p>
                                    )}
                                </div>
                            )}

                            <label className="form-check">
                                <input type="checkbox" checked={editingUser.active !== false} onChange={e => setEditingUser({ ...editingUser, active: e.target.checked })} />
                                <span>Cadastro Ativo (pode fazer login)</span>
                            </label>
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowUserForm(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={saveEmployee} disabled={saving}>{saving ? 'Salvando...' : 'Salvar Funcionário'}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Cargo */}
            {showRoleForm && editingRole && (
                <div className="modal-overlay" onClick={() => setShowRoleForm(false)}>
                    <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3 className="modal-title">{editingRole.id ? `Editar Cargo: ${editingRole.name}` : 'Novo Cargo'}</h3>
                            <button className="modal-close" onClick={() => setShowRoleForm(false)}>✕</button>
                        </div>
                        <div className="modal-body">
                            <div className="form-row">
                                <div className="form-group">
                                    <label className="form-label">Nome do Cargo *</label>
                                    <input type="text" className="form-input" value={editingRole.name} onChange={e => setEditingRole({ ...editingRole, name: e.target.value })} placeholder="Ex: Caixa, Supervisor..." />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Nível Hierárquico</label>
                                    <input type="number" className="form-input" value={editingRole.level} onChange={e => setEditingRole({ ...editingRole, level: e.target.value })} />
                                </div>
                            </div>

                            {editingRole.id === 'role-admin' ? (
                                <p style={{ color: 'var(--green)', fontSize: '0.88rem' }}>
                                    O cargo Administrador principal possui acesso total irrestrito ao sistema.
                                </p>
                            ) : (
                                <>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                        <strong style={{ fontSize: '0.88rem' }}>Módulos Permitidos para este Cargo:</strong>
                                        <div style={{ display: 'flex', gap: 6 }}>
                                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingRole(prev => ({ ...prev, permissions: ADMIN_MODULES.map(m => m.key) }))}>Marcar Todos</button>
                                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingRole(prev => ({ ...prev, permissions: [] }))}>Limpar</button>
                                        </div>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8 }}>
                                        {ADMIN_MODULES.map(mod => {
                                            const checked = editingRole.permissions?.includes('all') || editingRole.permissions?.includes(mod.key);
                                            return (
                                                <label
                                                    key={mod.key}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: 8,
                                                        padding: '8px 10px',
                                                        borderRadius: 8,
                                                        border: checked ? '1px solid rgba(59,130,246,0.5)' : '1px solid var(--gray-800)',
                                                        background: checked ? 'rgba(37,99,235,0.1)' : 'var(--black-card)',
                                                        cursor: 'pointer',
                                                        fontSize: '0.82rem'
                                                    }}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleRoleModule(mod.key)}
                                                    />
                                                    <span>{mod.icon} {mod.label}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </>
                            )}
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-ghost" onClick={() => setShowRoleForm(false)}>Cancelar</button>
                            <button className="btn btn-primary" onClick={saveRole} disabled={saving}>{saving ? 'Salvando...' : 'Salvar Cargo'}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
