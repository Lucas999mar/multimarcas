import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import db from '../../database/db';

export default function PageView({ slug: propSlug }) {
    const params = useParams();
    const slug = propSlug || params.slug;
    const [page, setPage] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        db.query('pages', p => p.slug === slug && p.active).then(pages => {
            setPage(pages[0] || null);
            setLoading(false);
        });
    }, [slug]);

    if (loading) return <div className="page-loader"><div className="loader"></div></div>;

    // Hardcoded Fallbacks for professional pages to ensure they are never blank
    const fallbackPages = {
        'garantia': {
            title: 'Política de Garantia',
            content: `A RPM Multimarca valoriza a qualidade de todas as peças vendidas, assegurando garantia conforme o Código de Defesa do Consumidor (CDC).\n\n1. PRAZOS DE GARANTIA\n- Roupas e Acessórios: Garantia de 30 (trinta) dias contra defeitos de fabricação em confecções e calçados.\n\n2. CONDIÇÕES DE PERDA DE GARANTIA\nA garantia não se aplica caso seja constatado:\n- Mau uso, lavagem incorreta (fora das especificações da etiqueta), rasgos, manchas causadas por produtos químicos ou acidentes;\n- Ajustes ou modificações feitas por terceiros (costureiras não homologadas);\n- Desgaste natural decorrente do uso.\n\n3. ACIONAMENTO\nPara acionar a garantia, é indispensável a apresentação da Nota Fiscal ou Recibo de Compra original.\n\nA RPM Multimarca compromete-se a avaliar a peça rapidamente e, em caso de defeito constatado, realizar a troca por peça idêntica ou repará-la se possível.`
        },
        'trocas': {
            title: 'Política de Troca e Devoluções',
            content: `Nosso objetivo é garantir que você fique totalmente satisfeito com as suas peças de roupa.\n\n1. DEVOLUÇÃO POR ARREPENDIMENTO\nPara compras realizadas online, o cliente tem até 7 (sete) dias corridos, contados a partir do recebimento, para exercer o direito de arrependimento. A peça deve ser devolvida na embalagem original, com etiqueta afixada, sem sinais de uso ou lavagem.\n\n2. TROCA DE TAMANHO OU MODELO\nA primeira troca de tamanho do pedido é grátis. Você tem até 30 dias para realizar a troca na loja física ou via Correios (conforme nossa política logística), sendo imprescindível que a roupa não tenha marcas de uso.\n\n3. COMO SOLICITAR\nEntre em contato conosco através do WhatsApp da loja informando o número do pedido. Nossa equipe passará as diretrizes para postagem reversa ou orientará para a troca física no balcão da nossa unidade.`
        },
        'privacidade': {
            title: 'Política de Privacidade',
            content: `A RPM Multimarca valoriza a privacidade dos seus dados e está comprometida com a Lei Geral de Proteção de Dados (LGPD - Lei 13.709/2018).\n\n1. COLETA DE DADOS\nColetamos apenas os dados necessários para o envio do seu pedido e faturamento: nome completo, CPF, telefone (WhatsApp), e-mail e endereço de entrega.\n\n2. PROTEÇÃO DE DADOS BANCÁRIOS\nNão armazenamos dados de cartão de crédito. Todo o processo de pagamento é processado e criptografado pelos nossos gateways de pagamento parceiros.\n\n3. USO DOS DADOS\nSeus dados de contato são utilizados apenas para comunicação sobre os seus pedidos de roupas. Não vendemos ou cedemos listas de clientes para terceiros.\n\n4. DIREITOS DO TITULAR\nVocê tem o direito de solicitar a exclusão da sua conta e dos seus dados do nosso e-commerce através da aba "Minha Conta" ou entrando em contato com nosso atendimento.`
        },
        'termos-atendimento': {
            title: 'Termos Gerais de Atendimento',
            content: `Ao comprar na RPM Multimarca, informamos nossos padrões de trabalho:\n\n1. DISPONIBILIDADE DO ESTOQUE\nEmbora nosso sistema tenha controle automatizado, em dias de alto fluxo pode ocorrer a venda simultânea da mesma peça física e online. Caso isso aconteça, garantimos o estorno integral ou troca por um modelo alternativo do agrado do cliente.\n\n2. CUIDADO COM AS PEÇAS\nNão nos responsabilizamos por peças danificadas devido à não observância das instruções de lavagem presentes em cada etiqueta.\n\n3. ATENDIMENTO E SUPORTE\nNosso suporte por WhatsApp funciona em horário comercial (descrito no rodapé da página). Responderemos todas as solicitações no menor tempo possível.`
        },
        'termos-compra': {
            title: 'Termos de Compra e E-commerce',
            content: `1. PREÇOS E DISPONIBILIDADE\nOs preços e estoques exibidos no site podem sofrer oscilações. A compra só é garantida após a aprovação do pagamento.\n\n2. FORMAS DE PAGAMENTO\nAceitamos Pix, cartões de crédito e débito. A opção de parcelamento em até 12x pode, a depender da bandeira escolhida, conter juros da operadora exibidos na tela de checkout.\n\n3. RETIRADA EM LOJA OU DELIVERY\nPedidos marcados para "Retirada em Loja" deverão ser retirados informando o nome e número do pedido. Entregas (delivery) serão despachadas apenas após a confirmação de pagamento sistêmica.\n\n4. COMUNICAÇÃO OFICIAL\nAs atualizações sobre envio das suas peças ou rastreio serão enviadas para o seu WhatsApp e e-mail informados no momento do cadastro.`
        },
        'sobre': {
            title: 'Sobre a RPM Multimarca',
            content: `A RPM Multimarca nasceu do desejo de oferecer moda masculina de alta qualidade com peças selecionadas que alinham estilo, conforto e exclusividade em um só lugar.\n\nNossa curadoria busca as melhores grifes e tecidos do Brasil e mundo para garantir a você um visual autêntico e de presença marcante.\n\nCom a comodidade da nossa plataforma online, agora você pode explorar nossas coleções de camisas, calças e calçados sem sair de casa, com entregas rápidas na região e total segurança no pagamento.\n\nNosso propósito é vestir bem com atendimento rápido e de excelência.`
        }
    };

    const displayPage = page || fallbackPages[slug];

    if (!displayPage) return <div className="container section"><div className="empty-state"><div className="empty-state-icon">📄</div><p className="empty-state-title">Página não encontrada</p></div></div>;

    return (
        <div className="container" style={{ maxWidth: 800, padding: '40px 20px 60px' }}>
            <h1 style={{ fontSize: '2.5rem', fontWeight: 800, marginBottom: 32 }}>{displayPage.title}</h1>
            <div style={{ color: 'var(--gray-300)', lineHeight: '2.2', whiteSpace: 'pre-line', fontSize: '1.05rem', letterSpacing: '0.01em' }}>{displayPage.content}</div>
        </div>
    );
}
