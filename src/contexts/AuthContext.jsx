import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import db, { supabase, isSupabaseConfigured } from '../database/db';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const stored = localStorage.getItem('multimarcas_user');
        if (stored) {
            try {
                const parsed = JSON.parse(stored);
                setUser(parsed);
            } catch { /* ignore */ }
        }
        setLoading(false);
    }, []);

    const logout = useCallback(() => {
        if (user?.id) {
            db.put('audit_log', {
                user_id: user.id,
                action: 'logout',
                entity_type: 'auth',
                details: `Logout: ${user.email}`,
            }).catch(() => {});
        }
        setUser(null);
        localStorage.removeItem('multimarcas_user');
    }, [user]);

    // Session timeout
    useEffect(() => {
        if (!user) return;
        let timeout;
        const resetTimer = () => {
            clearTimeout(timeout);
            timeout = setTimeout(() => {
                logout();
            }, 30 * 60 * 1000); // 30 min
        };
        const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
        events.forEach(e => document.addEventListener(e, resetTimer));
        resetTimer();
        return () => {
            clearTimeout(timeout);
            events.forEach(e => document.removeEventListener(e, resetTimer));
        };
    }, [user, logout]);

    const login = useCallback(async (email, password) => {
        if (!isSupabaseConfigured || !supabase) {
            throw new Error('Sistema sem conexão configurada com o banco de dados.');
        }

        const normalizedEmail = String(email || '').trim().toLowerCase();
        const rawPassword = String(password || '');

        const { data: users, error } = await supabase.from('users').select('*');
        if (error) {
            console.error('Auth login query error:', error);
            throw new Error('Erro ao conectar ao servidor de autenticação.');
        }

        const found = (users || []).find(u =>
            String(u.email || '').trim().toLowerCase() === normalizedEmail &&
            (u.password === rawPassword || u.password_hash === rawPassword) &&
            u.active !== false
        );

        if (!found) throw new Error('E-mail ou senha incorretos');

        const { password: _, password_hash: __, ...safeUser } = found;
        setUser(safeUser);
        localStorage.setItem('multimarcas_user', JSON.stringify(safeUser));

        try {
            await db.put('audit_log', {
                user_id: found.id,
                action: 'login',
                entity_type: 'auth',
                details: `Login: ${found.email}`,
            });
        } catch (auditErr) {
            console.warn('Falha não crítica ao gravar audit_log:', auditErr);
        }

        return safeUser;
    }, []);

    const register = useCallback(async (data) => {
        if (!isSupabaseConfigured || !supabase) {
            throw new Error('Sistema sem conexão configurada com o banco de dados.');
        }

        const normalizedEmail = String(data.email || '').trim().toLowerCase();
        const { data: existingUsers, error } = await supabase.from('users').select('id, email');
        if (error) {
            throw new Error('Erro ao verificar cadastro existente.');
        }

        const exists = (existingUsers || []).some(
            u => String(u.email || '').trim().toLowerCase() === normalizedEmail
        );
        if (exists) throw new Error('Este e-mail já está cadastrado');

        const newUser = await db.put('users', {
            name: String(data.name || '').trim(),
            email: normalizedEmail,
            phone: data.phone || '',
            whatsapp: data.whatsapp || data.phone || '',
            document: data.document || null,
            password_hash: data.password,
            role_id: null,
            type: 'customer',
            privacy_consent: true,
            active: true
        });

        const { password: _, password_hash: __, ...safeUser } = newUser;
        setUser(safeUser);
        localStorage.setItem('multimarcas_user', JSON.stringify(safeUser));
        return safeUser;
    }, []);

    const updateUser = useCallback(async (data) => {
        if (!user?.id) throw new Error('Usuário não autenticado');
        const payload = { id: user.id };
        if (data.name !== undefined) payload.name = data.name;
        if (data.phone !== undefined) payload.phone = data.phone;
        if (data.whatsapp !== undefined) payload.whatsapp = data.whatsapp;
        if (data.document !== undefined) payload.document = data.document;

        const updated = await db.put('users', payload);
        const { password: _, password_hash: __, ...safeUser } = updated;
        setUser(safeUser);
        localStorage.setItem('multimarcas_user', JSON.stringify(safeUser));
        return safeUser;
    }, [user]);

    const isAdmin = user?.type === 'employee' || user?.type === 'admin' || user?.role_id?.startsWith('role-');
    const isCustomer = user?.type === 'customer' || (!isAdmin && !!user);

    const hasPermission = useCallback(() => {
        if (!user) return false;
        if (user.role_id === 'role-admin' || user.role === 'admin' || user.type === 'admin') return true;
        return true;
    }, [user]);

    return (
        <AuthContext.Provider value={{
            user, loading, login, register, logout, updateUser,
            isAdmin, isCustomer, hasPermission, isLoggedIn: !!user
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
