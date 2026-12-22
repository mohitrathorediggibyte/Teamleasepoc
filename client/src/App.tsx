import {
  createBrowserRouter,
  isRouteErrorResponse,
  RouterProvider,
  Link,
  NavLink,
  Outlet,
  useLocation,
  useRouteError,
} from "react-router";
import { useState } from "react";
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Skeleton,
  useAnalyticsQuery,
  useIsMobile,
} from "@databricks/appkit-ui/react";
import {
  BarChart3,
  Building2,
  FileQuestionMark,
  LayoutDashboard,
  MapPin,
  Menu,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { OverviewPage } from "./pages/OverviewPage";
import { OrganisationPage } from "./pages/OrganisationPage";
import { DistributionPage } from "./pages/DistributionPage";
import { DepartmentPage } from "./pages/DepartmentPage";
import { LocationPage } from "./pages/LocationPage";
import { DeductionsPage } from "./pages/DeductionsPage";
import { ValidationPage } from "./pages/ValidationPage";
import { ExplorerPage } from "./pages/ExplorerPage";
import { UploadPage } from "./pages/UploadPage";
import { EmptyState, ErrorState } from "./components/states";
import { AskGenie } from "./components/AskGenie";
import type { MonthContext } from "./lib/month";

const NAV = [
  {
    group: "Organisation",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/employees", label: "Employee explorer", icon: Users },
    ],
  },
  {
    group: "Payroll",
    items: [
      { to: "/payroll", label: "Payroll overview", icon: Wallet },
      { to: "/distribution", label: "Salary distribution", icon: BarChart3 },
      { to: "/departments", label: "Departments", icon: Building2 },
      { to: "/locations", label: "Locations", icon: MapPin },
      { to: "/deductions", label: "Deductions", icon: ReceiptText },
      { to: "/validation", label: "Validation", icon: ShieldCheck },
    ],
  },
  {
    group: "Data",
    items: [{ to: "/upload", label: "Upload Data", icon: Upload }],
  },
];

const APP_NAME = "Organisation Insights";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    isActive
      ? "bg-primary text-primary-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
  }`;

function NavLinks({ onClick }: { onClick?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-5">
      {NAV.map(({ group, items }) => (
        <div key={group} className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">{group}</p>
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={linkClass} onClick={onClick}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {label}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** TeamLease logo; shown in white on the dark theme so the black lettering stays readable. */
function Logo({ className }: { className: string }) {
  return (
    <img
      src="/teamlease-logo.png"
      alt="TeamLease"
      className={`w-auto select-none dark:brightness-0 dark:invert ${className}`}
    />
  );
}

function Brand() {
  return (
    <div className="space-y-3 px-3">
      <Logo className="h-16" />
      <p className="text-base font-semibold text-foreground">{APP_NAME}</p>
    </div>
  );
}

function Layout() {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { data, loading, error } = useAnalyticsQuery("months", {});
  const months = (data ?? []).map((r) => r.pay_month);
  const [picked, setMonth] = useState<string | null>(null);
  const month = picked && months.includes(picked) ? picked : (months[0] ?? "");
  const ctx: MonthContext = { month, setMonth, months };

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r bg-card px-3 py-5 lg:flex">
        <Brand />
        <NavLinks />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b bg-card px-4 py-3 lg:hidden">
          <Sheet open={open && isMobile} onOpenChange={setOpen}>
            <Button variant="ghost" size="icon" onClick={() => setOpen(true)}>
              <Menu className="h-5 w-5" />
              <span className="sr-only">Open navigation</span>
            </Button>
            <SheetContent side="left" className="px-3">
              <SheetHeader>
                <SheetTitle>{APP_NAME}</SheetTitle>
              </SheetHeader>
              <NavLinks onClick={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <Logo className="h-8" />
          <p className="font-semibold text-foreground">{APP_NAME}</p>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">
          {error ? (
            <ErrorState message={error} />
          ) : loading || !data ? (
            <div className="space-y-6">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-80 w-full" />
            </div>
          ) : !month && pathname !== "/upload" ? (
            <EmptyState title="No payroll data yet" description="Go to Upload Data, add files and run processing to see the dashboards." />
          ) : (
            <Outlet context={ctx} />
          )}
        </main>
      </div>
      <AskGenie />
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: "/", element: <OrganisationPage /> },
      { path: "/payroll", element: <OverviewPage /> },
      { path: "/distribution", element: <DistributionPage /> },
      { path: "/departments", element: <DepartmentPage /> },
      { path: "/locations", element: <LocationPage /> },
      { path: "/deductions", element: <DeductionsPage /> },
      { path: "/validation", element: <ValidationPage /> },
      { path: "/employees", element: <ExplorerPage /> },
      { path: "/upload", element: <UploadPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}

function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isNotFound(error);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{notFound ? <FileQuestionMark /> : <TriangleAlert />}</EmptyMedia>
        <EmptyTitle>{notFound ? "Page not found" : "Something went wrong"}</EmptyTitle>
        <EmptyDescription>
          {notFound ? "There is no page at this address." : "An unexpected error occurred. Reload the page, or go back to the overview."}
        </EmptyDescription>
      </EmptyHeader>
      {import.meta.env.DEV && (
        <pre className="max-h-80 w-full max-w-2xl overflow-auto rounded-md bg-muted p-3 text-left text-xs whitespace-pre-wrap text-muted-foreground">
          {errorDetails(error)}
        </pre>
      )}
      <EmptyContent className="flex-row justify-center">
        <Button variant={notFound ? "outline" : "default"} onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button variant={notFound ? "default" : "outline"} asChild>
          <Link to="/">Back to overview</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function isNotFound(error: unknown): boolean {
  try {
    return isRouteErrorResponse(error) && error.status === 404;
  } catch {
    return false;
  }
}

function errorDetails(error: unknown): string {
  try {
    if (isRouteErrorResponse(error)) {
      const data = typeof error.data === "string" ? `\n${error.data}` : "";
      return `${error.status} ${error.statusText}${data}`;
    }
    if (error instanceof Error) return error.stack ?? error.message;
    return String(error);
  } catch {
    return "The error can't be shown as text.";
  }
}

function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestionMark />
        </EmptyMedia>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>
          There is no page at <code className="break-all">{pathname}</code>
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/">Back to overview</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
