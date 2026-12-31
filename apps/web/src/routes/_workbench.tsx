import { Outlet, createFileRoute } from '@tanstack/react-router';
import { AuthProvider } from '../auth/auth-context';
import { AuthModal } from '../components/AuthModal';
import { WorkbenchLayout } from '../components/WorkbenchLayout';
import { WorkbenchProvider } from '../state/workbench-provider';

export const Route = createFileRoute('/_workbench')({
  component: WorkbenchShell,
});

function WorkbenchShell() {
  return (
    <AuthProvider>
      <WorkbenchProvider>
        <WorkbenchLayout>
          <Outlet />
        </WorkbenchLayout>
        <AuthModal />
      </WorkbenchProvider>
    </AuthProvider>
  );
}
