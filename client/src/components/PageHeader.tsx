import type { ReactNode } from "react";
import { Badge } from "@databricks/appkit-ui/react";

export function PageHeader({
  title,
  summary,
  actions,
  sample,
}: {
  title: string;
  summary: string;
  actions?: ReactNode;
  sample?: boolean;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 pb-2">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {sample && <Badge variant="secondary">Sample data</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{summary}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
