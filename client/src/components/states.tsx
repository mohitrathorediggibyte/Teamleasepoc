import { Card, Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, KpiCard, Skeleton } from "@databricks/appkit-ui/react";
import { Inbox, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}

export function KpiSkeletons({ count = 4 }: { count?: number }) {
  return (
    <KpiRow>
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="space-y-3 p-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-3 w-40" />
        </Card>
      ))}
    </KpiRow>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <TriangleAlert />
        </EmptyMedia>
        <EmptyTitle>Couldn&apos;t load this data</EmptyTitle>
        <EmptyDescription className="break-words">{message}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Inbox />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export { KpiCard };
