import { Navigate, Route, Routes } from "react-router-dom";
import { AdminShell } from "./components/AdminShell";
import { useAuthStore } from "./lib/authStore";
import { AppConfigPage } from "./pages/AppConfigPage";
import { DashboardPage } from "./pages/DashboardPage";
import { GalleryWorksPage } from "./pages/GalleryWorksPage";
import { LoginPage } from "./pages/LoginPage";
import { PaymentAcquiringPage } from "./pages/PaymentAcquiringPage";
import { ResourcePage } from "./pages/ResourcePage";
import { SettingsPage } from "./pages/SettingsPage";

function Protected() {
  const token = useAuthStore((state) => state.accessToken);
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <AdminShell />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/gallery-works" element={<GalleryWorksPage />} />
        <Route path="/app-configs" element={<AppConfigPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/payment/acquiring-setting" element={<PaymentAcquiringPage />} />
        <Route path="/payment/crypto-orders" element={<ResourcePage resourceOverride="payment/crypto-orders" />} />
        <Route path="/payment/telegram-stars-orders" element={<ResourcePage resourceOverride="payment/telegram-stars-orders" />} />
        <Route path="/:resource" element={<ResourcePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
