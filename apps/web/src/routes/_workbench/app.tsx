import { createFileRoute } from '@tanstack/react-router';
import { WorkbenchEntry, validateWorkbenchSearch } from '../../components/WorkbenchEntry';

export const Route = createFileRoute('/_workbench/app')({
  validateSearch: validateWorkbenchSearch,
  component: AppStageRoute,
});

function AppStageRoute() {
  const { demo } = Route.useSearch();
  return <WorkbenchEntry demo={demo} />;
}
