import { createFileRoute } from '@tanstack/react-router';
import { SandboxFrame } from '../sandbox/SandboxFrame';
import { SANDBOX_DIAGNOSTICS_HTML } from '../sandbox/diagnostics-lab';
import { useWorkbench } from '../state/workbench-context';

export const Route = createFileRoute('/')({
  component: InteractiveLabStage,
});

function InteractiveLabStage() {
  const { theme, recordSyncState, recordMilestone } = useWorkbench();

  return (
    <div data-testid="stage-view-lab" className="flex h-full min-h-0 flex-col">
      <SandboxFrame
        html={SANDBOX_DIAGNOSTICS_HTML}
        title="CodeTutor 安全交互课件沙箱"
        theme={theme}
        onSyncState={recordSyncState}
        onMilestone={recordMilestone}
      />
    </div>
  );
}
