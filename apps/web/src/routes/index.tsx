import { createFileRoute } from '@tanstack/react-router';
import { getDemoDefinition } from '../demos/registry';
import { SandboxFrame } from '../sandbox/SandboxFrame';
import { SANDBOX_DIAGNOSTICS_HTML } from '../sandbox/diagnostics-lab';
import { useWorkbench } from '../state/workbench-context';

interface LabRouteSearch {
  demo?: string;
}

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): LabRouteSearch => ({
    demo: typeof search.demo === 'string' ? search.demo : undefined,
  }),
  component: InteractiveLabStage,
});

function InteractiveLabStage() {
  const { demo } = Route.useSearch();
  const { activeDemo, theme, recordSyncState, recordMilestone } = useWorkbench();

  const isDiagnostics = demo === 'diagnostics';
  const currentDemo = getDemoDefinition(activeDemo);
  const labHtml = isDiagnostics ? SANDBOX_DIAGNOSTICS_HTML : currentDemo.html;
  const labTitle = isDiagnostics ? 'CodeTutor 安全交互课件沙箱' : currentDemo.title;

  return (
    <div data-testid="stage-view-lab" className="flex h-full min-h-0 flex-col">
      <SandboxFrame
        key={isDiagnostics ? 'diagnostics' : activeDemo}
        html={labHtml}
        title={labTitle}
        theme={theme}
        onSyncState={recordSyncState}
        onMilestone={recordMilestone}
      />
    </div>
  );
}
