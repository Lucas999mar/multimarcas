-- =====================================================================================
-- DADOS INICIAIS (SEED) PARA O SUPABASE - RPM MULTIMARCA
-- Execute este arquivo no SQL Editor do Supabase logo após criar as tabelas
-- =====================================================================================

-- 1. CONFIGURAÇÕES DA EMPRESA
INSERT INTO site_settings (id, name, tagline, phone, whatsapp, whatsapp_display, email, instagram, instagram_url, address, neighborhood, city, state, zip, hours, allow_guest_checkout, delivery_enabled, max_installments)
VALUES (
    'company', 'RPM Multimarca', 'Moda Masculina', '(22) 99999-9999', '5522999999999', '(22) 99999-9999', 'multimarcas@gmail.com', '@rpmmultimarca', 'https://instagram.com/rpmmultimarca', 'Endereço a definir', 'Bairro', 'Cidade', 'Estado', '00000-000', 'Seg a Sex: 9h às 18h | Sáb: 9h às 13h', true, true, 12
) ON CONFLICT (id) DO NOTHING;

-- 2. CARGOS E PERMISSÕES (ROLES)
INSERT INTO roles (id, name, level, permissions) VALUES 
('role-admin', 'Administrador', 100, '["all"]'),
('role-manager', 'Gerente', 80, '["products", "orders", "customers", "inventory", "financial", "reports", "site", "employees"]'),
('role-seller', 'Vendedor', 40, '["products.view", "orders", "customers", "pos", "inventory.view"]'),
('role-stock', 'Estoquista', 30, '["inventory", "products.view", "suppliers"]'),
('role-financial', 'Financeiro', 50, '["financial", "reports", "orders.view", "payments"]')
ON CONFLICT (id) DO NOTHING;

-- 3. USUÁRIO ADMINISTRATIVO (LOGIN PADRÃO)
INSERT INTO users (id, name, email, password_hash, role_id, type, active)
VALUES (
    -- ID fixo para facilidade de relacionamento
    '00000000-0000-0000-0000-000000000001', 
    'Administrador RPM Multimarca', 
    'multimarcas@gmail.com', 
    'admin123', 
    'role-admin', 
    'admin', 
    true
) ON CONFLICT (id) DO NOTHING;

-- 4. CATEGORIAS DE PRODUTOS PADRÃO (MODA MASCULINA)
INSERT INTO categories (id, name, slug, icon, "order", featured, active) VALUES
('11111111-1111-1111-1111-111111111111', 'Camisas', 'camisas', '👔', 1, true, true),
('22222222-2222-2222-2222-222222222222', 'Calças & Bermudas', 'calcas', '👖', 2, true, true),
('33333333-3333-3333-3333-333333333333', 'Calçados', 'calcados', '👟', 3, true, true),
('44444444-4444-4444-4444-444444444444', 'Acessórios', 'acessorios', '🧢', 4, true, true)
ON CONFLICT (id) DO NOTHING;

-- 5. BANNERS DA HOME
INSERT INTO banners (title, subtitle, cta_text, cta_link, bg_color, text_color, "order", active, type) VALUES
('Nova Coleção', 'Estilo e conforto para todas as ocasiões.', 'Ver Coleção', '/loja', '#1a1a1a', '#ffffff', 1, true, 'hero'),
('Moda Masculina com até 30% OFF', 'As melhores marcas com descontos exclusivos', 'Ver Ofertas', '/loja', '#2563eb', '#ffffff', 2, true, 'hero');

-- 6. CAIXA INICIAL DO FINANCEIRO
INSERT INTO cash_registers (id, opened_by, opening_balance, current_balance, status)
VALUES (
    '00000000-0000-0000-0000-000000000001', 
    '00000000-0000-0000-0000-000000000001', 
    0.00, 
    0.00, 
    'open'
) ON CONFLICT (id) DO NOTHING;

-- FIM. O sistema está agora 100% pronto para uso via Supabase Cloud!
