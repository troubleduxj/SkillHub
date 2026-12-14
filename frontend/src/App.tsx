import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider } from './context/AuthContext';
import { I18nProvider } from './i18n';
import { AdminPage } from './pages/AdminPage';
import { ApiKeysPage } from './pages/ApiKeysPage';
import { AuthPage } from './pages/AuthPage';
import { ExplorePage } from './pages/ExplorePage';
import { ReviewDetailPage } from './pages/ReviewDetailPage';
import { ReviewQueuePage } from './pages/ReviewQueuePage';
import { SkillDetailPage } from './pages/SkillDetailPage';
import { SubmitPage } from './pages/SubmitPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

const useHashRouter = import.meta.env.VITE_ROUTER_MODE === 'hash';

export function App() {
  const Router = useHashRouter ? HashRouter : BrowserRouter;

  return (
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Router>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<ExplorePage />} />
                <Route path="/skills/:slug" element={<SkillDetailPage />} />
                <Route path="/submit" element={<SubmitPage />} />
                <Route path="/reviews" element={<ReviewQueuePage />} />
                <Route path="/reviews/:versionId" element={<ReviewDetailPage />} />
                <Route path="/api-keys" element={<ApiKeysPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Router>
        </AuthProvider>
      </QueryClientProvider>
    </I18nProvider>
  );
}
