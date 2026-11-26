import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';

import { AppBootstrap } from './app/AppBootstrap';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { AppLayout } from './app/AppLayout';
import { HomePage } from './features/home/HomePage';
import { ReportPage } from './features/report/ReportPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { TermsPage } from './features/terms/TermsPage';
import { WorkspacePage } from './features/workspace/WorkspacePage';
import { UIHost } from './ui';

/**
 * 路由（R12）：`/`、`/settings`、`/terms`、`/character/:id/workspace`、`/character/:id/report`；未知路径回 `/`。
 * 用 HashRouter，保证打包后 `file://` 下也能直接刷新。
 * R7：Routes 外包应用级错误边界；顶栏与错误页都在 Router 内。
 */
function AppRoutes() {
  const navigate = useNavigate();
  return (
    <>
      <AppBootstrap />
      <AppErrorBoundary onGoHome={() => navigate('/')}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="terms" element={<TermsPage />} />
            <Route path="character/:characterId/workspace" element={<WorkspacePage />} />
            <Route path="character/:characterId/report" element={<ReportPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppErrorBoundary>
      <UIHost />
    </>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}
