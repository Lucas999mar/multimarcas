import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';
import { ToastProvider } from './contexts/ToastContext';
import ScrollToTop from './components/ScrollToTop';

import Header from './components/public/Header';
import Footer from './components/public/Footer';
import Home from './pages/public/Home';
import Shop from './pages/public/Shop';
import ProductPage from './pages/public/ProductPage';
import CartPage from './pages/public/CartPage';
import Checkout from './pages/public/Checkout';
import OrderConfirmed from './pages/public/OrderConfirmed';
import TrackOrder from './pages/public/TrackOrder';
import Categories from './pages/public/Categories';
import Contact from './pages/public/Contact';
import PageView from './pages/public/PageView';
import Login from './pages/public/Login';
import Register from './pages/public/Register';
import Account from './pages/customer/Account';

import AdminLayout from './pages/admin/AdminLayout';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminProducts from './pages/admin/AdminProducts';
import AdminCategories from './pages/admin/AdminCategories';
import AdminOrders from './pages/admin/AdminOrders';
import AdminPOS from './pages/admin/AdminPOS';
import AdminFinancial from './pages/admin/AdminFinancial';
import AdminStock from './pages/admin/AdminStock';
import AdminClients from './pages/admin/AdminClients';
import AdminSite from './pages/admin/AdminSite';
import AdminSettings from './pages/admin/AdminSettings';
import AdminPlaceholder from './pages/admin/AdminPlaceholder';
import AdminIntegrations from './pages/admin/AdminIntegrations';
import AdminLabels from './pages/admin/AdminLabels';
import AdminSuppliers from './pages/admin/AdminSuppliers';
import AdminEmployees from './pages/admin/AdminEmployees';
import AdminCrediario from './pages/admin/AdminCrediario';
import AdminExpenses from './pages/admin/AdminExpenses';

function PublicLayout({ children }) {
  return (
    <>
      <Header />
      <main style={{ minHeight: 'calc(100vh - 400px)' }}>
        {children}
      </main>
      <Footer />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <CartProvider>
            <ScrollToTop />
            <Routes>
              {/* ADMIN ROUTES */}
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<AdminDashboard />} />
                <Route path="produtos" element={<AdminProducts />} />
                <Route path="etiquetadora" element={<AdminLabels />} />
                <Route path="categorias" element={<AdminCategories />} />
                <Route path="pedidos" element={<AdminOrders />} />
                <Route path="pos" element={<AdminPOS />} />
                <Route path="crediario" element={<AdminCrediario />} />
                <Route path="financeiro" element={<AdminFinancial />} />
                <Route path="despesas" element={<AdminExpenses />} />
                <Route path="estoque" element={<AdminStock />} />
                <Route path="clientes" element={<AdminClients />} />
                <Route path="site" element={<AdminSite />} />
                <Route path="configuracoes" element={<AdminSettings />} />
                <Route path="fornecedores" element={<AdminSuppliers />} />
                <Route path="cupons" element={<AdminPlaceholder title="🏷️ Cupons" />} />
                <Route path="funcionarios" element={<AdminEmployees />} />
                <Route path="pagamentos" element={<AdminIntegrations />} />
              </Route>

              {/* PUBLIC ROUTES */}
              <Route path="/" element={<PublicLayout><Home /></PublicLayout>} />
              <Route path="/sobre" element={<PublicLayout><PageView slug="sobre" /></PublicLayout>} />
              <Route path="/loja" element={<PublicLayout><Shop /></PublicLayout>} />
              <Route path="/produto/:id" element={<PublicLayout><ProductPage /></PublicLayout>} />
              <Route path="/categorias" element={<PublicLayout><Categories /></PublicLayout>} />
              <Route path="/carrinho" element={<PublicLayout><CartPage /></PublicLayout>} />
              <Route path="/checkout" element={<PublicLayout><Checkout /></PublicLayout>} />
              <Route path="/pedido-confirmado/:id" element={<PublicLayout><OrderConfirmed /></PublicLayout>} />
              <Route path="/acompanhar-pedido" element={<PublicLayout><TrackOrder /></PublicLayout>} />
              <Route path="/contato" element={<PublicLayout><Contact /></PublicLayout>} />
              <Route path="/pagina/:slug" element={<PublicLayout><PageView /></PublicLayout>} />
              <Route path="/login" element={<PublicLayout><Login /></PublicLayout>} />
              <Route path="/registro" element={<PublicLayout><Register /></PublicLayout>} />
              <Route path="/conta" element={<PublicLayout><Account /></PublicLayout>} />
            </Routes>
          </CartProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
