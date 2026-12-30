import { Button } from '@heroui/react';
import { createFileRoute } from '@tanstack/react-router';
import { FlaskConical } from 'lucide-react';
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
  const {
    workbenchMode,
    activeDemo,
    theme,
    sessionLabs,
    activeLab,
    selectLab,
    recordSyncState,
    recordMilestone,
  } = useWorkbench();

  const isDiagnostics = demo === 'diagnostics';
  const currentDemo = getDemoDefinition(activeDemo);

  const labHtml = isDiagnostics
    ? SANDBOX_DIAGNOSTICS_HTML
    : activeLab
      ? activeLab.html
      : currentDemo.html;
  const labTitle = isDiagnostics
    ? 'CodeTutor 安全交互课件沙箱'
    : activeLab
      ? activeLab.title
      : currentDemo.title;
  const frameKey = isDiagnostics ? 'diagnostics' : activeLab ? `lab-${activeLab.id}` : activeDemo;

  return (
    <div data-testid="stage-view-lab" className="flex h-full min-h-0 flex-col gap-2.5">
      {workbenchMode === 'live' && sessionLabs.length > 0 ? (
        <div
          data-testid="lab-history-bar"
          className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-xl border border-[var(--ct-border)] bg-[var(--ct-surface)] px-3 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-1 font-medium text-[var(--ct-text-2)]">
            <FlaskConical className="h-3.5 w-3.5 text-[var(--ct-accent)]" />
            <span>历史课件：</span>
          </span>
          {sessionLabs.map((lab) => {
            const selected = activeLab?.id === lab.id;
            return (
              <Button
                key={lab.id}
                size="sm"
                data-testid={`history-lab-btn-${lab.id}`}
                variant={selected ? 'primary' : 'outline'}
                onPress={() => selectLab(lab.id)}
                className="h-6 rounded-md px-2 text-[11px]"
              >
                {lab.title}
              </Button>
            );
          })}
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        <SandboxFrame
          key={frameKey}
          html={labHtml}
          title={labTitle}
          theme={theme}
          onSyncState={recordSyncState}
          onMilestone={recordMilestone}
        />
      </div>
    </div>
  );
}
