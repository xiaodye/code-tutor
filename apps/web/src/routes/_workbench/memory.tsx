import { createFileRoute } from '@tanstack/react-router';
import { MemoryGraphCanvas } from '../../memory/MemoryGraphCanvas';

export const Route = createFileRoute('/_workbench/memory')({
  component: MemoryGraphStage,
});

function MemoryGraphStage() {
  return (
    <div data-testid="stage-view-memory" className="h-full min-h-0">
      <MemoryGraphCanvas />
    </div>
  );
}
