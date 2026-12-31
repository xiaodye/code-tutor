import { createFileRoute } from '@tanstack/react-router';
import { WorkbenchEntry, validateWorkbenchSearch } from '../components/WorkbenchEntry';

export const Route = createFileRoute('/')({
  validateSearch: validateWorkbenchSearch,
  component: IndexStageRoute,
});

function IndexStageRoute() {
  const { demo } = Route.useSearch();
  return <WorkbenchEntry demo={demo} />;
}
