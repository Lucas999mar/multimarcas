import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured =
    typeof supabaseUrl === 'string' &&
    supabaseUrl.startsWith('http') &&
    typeof supabaseAnonKey === 'string' &&
    supabaseAnonKey.length > 20;

export const supabase = isSupabaseConfigured
    ? createClient(supabaseUrl, supabaseAnonKey)
    : null;

function requireClient() {
    if (!supabase) {
        throw new Error('Banco de dados Supabase não configurado neste ambiente (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
    }
    return supabase;
}

const db = {
    // Chamada inicial (Mock para manter compatibilidade com o código anterior)
    init: async () => {
        return isSupabaseConfigured;
    },

    getAll: async (table) => {
        if (!supabase) return [];
        const { data, error } = await supabase.from(table).select('*');
        if (error) {
            console.error(`DB Error [getAll ${table}]:`, error);
            return [];
        }
        return data || [];
    },

    get: async (table, id) => {
        return db.getById(table, id);
    },

    getById: async (table, id) => {
        if (!supabase || !id) return null;
        const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
        if (error) {
            console.error(`DB Error [getById ${table}]:`, error);
            return null;
        }
        return data;
    },

    put: async (table, payload) => {
        const client = requireClient();
        const safePayload = { ...payload };

        if (!safePayload.id) {
            delete safePayload.id;
            const { data, error } = await client.from(table).insert([safePayload]).select().single();
            if (error) throw error;
            return data;
        } else {
            const { data, error } = await client.from(table).upsert(safePayload).select().single();
            if (error) throw error;
            return data;
        }
    },

    delete: async (table, id) => {
        if (!supabase) return false;
        const { error } = await supabase.from(table).delete().eq('id', id);
        if (error) {
            console.error(`DB Error [delete ${table}]:`, error);
            return false;
        }
        return true;
    },

    query: async (table, filterFn) => {
        if (!supabase) return [];
        const { data, error } = await supabase.from(table).select('*');
        if (error) {
            console.error(`DB Error [query ${table}]:`, error);
            return [];
        }
        const allRecords = data || [];
        return allRecords.filter(filterFn);
    }
};

export default db;
