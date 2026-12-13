import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { AppNav } from './components/AppNav';
import { PreviewBar, PreviewToasts } from './components/PreviewChrome';
import { isDevPreview } from './lib/env';
import { useShopifyNavigation } from './lib/useShopifyNavigation';
import { ActivityLog } from './pages/ActivityLog';
import { ClassSets } from './pages/ClassSets';
import { Dashboard } from './pages/Dashboard';
import { EditDrop, NewDrop } from './pages/DropForm';
import { DropsList } from './pages/DropsList';
import { ScreenPending } from './pages/ScreenPending';
import { PageLoading } from './components/PageStates';

// Drop detail carries Recharts (most of the bundle); load it only when a drop is opened.
const DropDetail = lazy(() =>
  import('./pages/DropDetail').then((module) => ({ default: module.DropDetail })),
);

export function App() {
  useShopifyNavigation();
  return (
    <>
      <AppNav />
      {isDevPreview ? <PreviewBar /> : null}
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/drops" element={<DropsList />} />
        <Route path="/drops/new" element={<NewDrop />} />
        <Route
          path="/drops/:id"
          element={
            <Suspense fallback={<PageLoading label="Loading drop" />}>
              <DropDetail />
            </Suspense>
          }
        />
        <Route path="/drops/:id/edit" element={<EditDrop />} />
        <Route path="/sets" element={<ClassSets />} />
        <Route path="/activity" element={<ActivityLog />} />
        <Route path="/settings" element={<ScreenPending title="Settings" />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {isDevPreview ? <PreviewToasts /> : null}
    </>
  );
}

function NotFound() {
  return (
    <s-page heading="Page not found">
      <s-section>
        <s-stack gap="base">
          <s-paragraph>This page doesn’t exist in Drop Planner.</s-paragraph>
          <s-button href="/">Go to the dashboard</s-button>
        </s-stack>
      </s-section>
    </s-page>
  );
}
