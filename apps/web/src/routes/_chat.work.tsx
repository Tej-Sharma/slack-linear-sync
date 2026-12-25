import { createFileRoute } from "@tanstack/react-router";

import { WorkPage } from "../components/work/WorkPage";
import { workSearchFromUrl } from "../components/work/work.logic";

export const Route = createFileRoute("/_chat/work")({
  validateSearch: workSearchFromUrl,
  component: WorkPage,
});
