"use client";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BellRing,
  ClipboardList,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Table2,
  TrendingUp,
  Utensils,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { ReactNode, useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
const TABS = ["Overview", "Orders", "Operations", "Financials", "AI Insights"] as const;
type DashboardTab = (typeof TABS)[number];
type Accent = "blue" | "purple" | "green" | "amber" | "red";
const weeklyRevenue = [
  { day: "Mon", value: 0 },
  { day: "Tue", value: 0 },
  { day: "Wed", value: 0 },
  { day: "Thu", value: 0 },
  { day: "Fri", value: 0 },
  { day: "Sat", value: 0 },
  { day: "Sun", value: 0 },
];
const primaryStats: {
  title: string;
  value: string;
  subtitle: string;
  icon: typeof ReceiptText;
  accent: Accent;
}[] = [
  {
    title: "Today Sales",
    value: "Rs. 0.00",
    subtitle: "Reports API later",
    icon: ReceiptText,
    accent: "blue",
  },
  {
    title: "Open Orders",
    value: "0",
    subtitle: "Live orders later",
    icon: ClipboardList,
    accent: "purple",
  },
  {
    title: "Active Tables",
    value: "0",
    subtitle: "POS table screen next",
    icon: Table2,
    accent: "green",
  },
  {
    title: "Billing",
    value: "Ready",
    subtitle: "Invoice foundation done",
    icon: ShieldCheck,
    accent: "amber",
  },
];
const quickActions: {
  title: string;
  description: string;
  href: string;
  icon: typeof ShoppingCart;
  accent: Accent;
}[] = [
  {
    title: "Open POS",
    description: "Start table billing flow",
    href: "/pos",
    icon: ShoppingCart,
    accent: "blue",
  },
  {
    title: "Orders",
    description: "Track active orders",
    href: "/orders",
    icon: ClipboardList,
    accent: "purple",
  },
  {
    title: "Tables",
    description: "View table status",
    href: "/tables",
    icon: Table2,
    accent: "green",
  },
  {
    title: "Billing",
    description: "Invoices and bills",
    href: "/billing",
    icon: ReceiptText,
    accent: "amber",
  },
];
export default function DashboardPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<DashboardTab>("Overview");
  const chart = useMemo(() => {
    const pointsData = buildChartPoints(weeklyRevenue);
    const linePath = makeLine(pointsData.points);
    const areaPath = makeArea(pointsData.points, pointsData.height);
    return { ...pointsData, linePath, areaPath };
  }, []);
  return (
    <div className="space-y-4">
      <DashboardHeader />
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {primaryStats.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.title} className={`${accentHover(item.accent)} group`}>
              <div className="flex items-start justify-between gap-3">
                <IconBox accent={item.accent}>
                  <Icon className="h-4 w-4" />
                </IconBox>
                <span className="rounded-full border border-[var(--border)] bg-[var(--panel-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                  Ready
                </span>
              </div>
              <p className="mt-4 text-[12px] font-semibold text-[var(--muted)]">
                {item.title}
              </p>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-[var(--foreground)]">
                {item.value}
              </p>
              <p className="mt-1 text-[11px] font-medium text-[var(--muted-soft)]">
                {item.subtitle}
              </p>
            </Card>
          );
        })}
      </section>
      <Tabs activeTab={activeTab} setActiveTab={setActiveTab} />
      {activeTab === "Overview" ? <OverviewPanel chart={chart} /> : null}
      {activeTab === "Orders" ? <OrdersPanel /> : null}
      {activeTab === "Operations" ? <OperationsPanel /> : null}
      {activeTab === "Financials" ? <FinancialsPanel /> : null}
      {activeTab === "AI Insights" ? <AiInsightsPanel /> : null}
      <UserContext userEmail={user?.email} userRole={user?.role} />
    </div>
  );
}
function DashboardHeader() {
  return (
    <section className="sz-glass-strong rounded-2xl p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-purple-400/20 bg-purple-500/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-purple-600 dark:text-purple-300">
            <Activity className="h-3.5 w-3.5" />
            Dashboard
          </div>
          <h1 className="mt-4 text-[24px] font-bold tracking-tight text-[var(--foreground)]">
            Business Overview
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] font-medium leading-6 text-[var(--muted)]">
            Production frontend is connected to real backend auth. POS, billing,
            KOT/BOT, audit logs, and reports will be connected module by module.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-[12px] font-bold text-emerald-600 dark:text-emerald-300">
            ● Auth Active
          </span>
          <Link
            href="/pos"
            className="rounded-xl border border-purple-400/25 bg-gradient-to-r from-purple-600 to-blue-600 px-4 py-2 text-[12px] font-bold text-white shadow-lg shadow-purple-500/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-purple-500/30 active:scale-[0.985]"
          >
            Open POS ↗
          </Link>
        </div>
      </div>
    </section>
  );
}
function Tabs({
  activeTab,
  setActiveTab,
}: {
  activeTab: DashboardTab;
  setActiveTab: (tab: DashboardTab) => void;
}) {
  return (
    <div className="sz-glass-soft rounded-2xl p-1">
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">
        {TABS.map((tab) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={[
                "flex h-10 items-center justify-center rounded-xl px-3 text-[12px] font-semibold transition-all duration-200",
                isActive
                  ? "border border-purple-400/25 bg-purple-500/12 text-purple-700 shadow-lg shadow-purple-500/10 dark:text-purple-200"
                  : "text-[var(--muted)] hover:bg-[var(--panel-hover)] hover:text-[var(--foreground)]",
              ].join(" ")}
            >
              <span className="truncate">{tab}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function OverviewPanel({
  chart,
}: {
  chart: {
    points: Array<{ x: number; y: number; day: string; value: number }>;
    width: number;
    height: number;
    linePath: string;
    areaPath: string;
  };
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <SectionHeader
              title="Revenue Trend"
              subtitle="Weekly backend summary will appear here"
            />
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
              <TrendingUp className="h-3.5 w-3.5" />
              Ready
            </span>
          </div>
          <div className="relative h-[190px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-soft)]">
            {[0.25, 0.5, 0.75].map((line) => (
              <div
                key={line}
                className="absolute left-0 right-0 border-t border-dashed border-[var(--border)]"
                style={{ top: `${line * 100}%` }}
              />
            ))}
            <svg
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              className="absolute inset-0 h-full w-full"
              preserveAspectRatio="none"
            >
              <path d={chart.areaPath} fill="rgba(139,92,246,0.10)" />
              <path
                d={chart.linePath}
                fill="none"
                stroke="rgb(139,92,246)"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {chart.points.map((point) => (
                <circle
                  key={point.day}
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  fill="var(--background)"
                  stroke="rgb(139,92,246)"
                  strokeWidth="2"
                />
              ))}
            </svg>
            <div className="absolute inset-x-4 bottom-3 grid grid-cols-7 text-center text-[10px] font-semibold text-[var(--muted)]">
              {chart.points.map((point) => (
                <span key={point.day}>{point.day}</span>
              ))}
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <MiniMetric label="Best Day" value="No data yet" />
            <MiniMetric label="Slowest Day" value="No data yet" />
            <MiniMetric label="Weekly Total" value="Rs. 0.00" />
          </div>
        </Card>
        <div className="grid gap-4 lg:grid-cols-2">
          <TopProductsCard />
          <AlertsCard />
        </div>
      </div>
      <Card>
        <SectionHeader title="Today at a Glance" subtitle="Live business snapshot" />
        <div className="grid gap-3 sm:grid-cols-2">
          <MiniMetric label="Peak Hour" value="No data" />
          <MiniMetric label="Best Seller" value="No data" />
        </div>
        <div className="mt-4 space-y-2">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sz-hover group flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2.5 ${accentHover(
                  item.accent,
                )}`}
              >
                <IconBox small accent={item.accent}>
                  <Icon className="h-3.5 w-3.5" />
                </IconBox>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-[var(--foreground)]">
                    {item.title}
                  </span>
                  <span className="block text-[11px] text-[var(--muted)]">
                    {item.description}
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-purple-500" />
              </Link>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
function OrdersPanel() {
  return (
    <Card>
      <SectionHeader
        title="Orders"
        subtitle="Live order summaries will connect after POS flow"
        action={<ClipboardList className="h-4 w-4 text-[var(--muted)]" />}
      />
      <EmptyState
        title="No order metrics connected yet"
        description="Open, completed, cancelled, and kitchen-sent order metrics will appear here after the POS workflow is connected."
      />
    </Card>
  );
}
function OperationsPanel() {
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card>
        <SectionHeader title="Tables" subtitle="Floor status summary" />
        <div className="space-y-2">
          <StatusRow label="Free" value="0" className="status-free" />
          <StatusRow label="Occupied" value="0" className="status-occupied" />
          <StatusRow label="Reserved" value="0" className="status-reserved" />
        </div>
      </Card>
      <Card>
        <SectionHeader title="Kitchen" subtitle="KOT ticket status" />
        <EmptyState
          title="No KOT data yet"
          description="Kitchen tickets will appear here once connected."
        />
      </Card>
      <Card>
        <SectionHeader title="Bar" subtitle="BOT ticket status" />
        <EmptyState
          title="No BOT data yet"
          description="Bar tickets will appear here once connected."
        />
      </Card>
    </div>
  );
}
function FinancialsPanel() {
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card>
        <SectionHeader title="Collection" subtitle="Payment summary" />
        <MiniMetric label="Today Collected" value="Rs. 0.00" />
      </Card>
      <Card>
        <SectionHeader title="Invoices" subtitle="Tax invoice summary" />
        <MiniMetric label="Final Invoices" value="0" />
      </Card>
      <Card>
        <SectionHeader title="CBMS" subtitle="Sync foundation" />
        <MiniMetric label="Pending Sync" value="0" />
      </Card>
    </div>
  );
}
function AiInsightsPanel() {
  return (
    <Card>
      <SectionHeader
        title="AI Insights"
        subtitle="Assistant features will be enabled later"
        action={<Zap className="h-4 w-4 text-[var(--muted)]" />}
      />
      <EmptyState
        title="AI insights are not active yet"
        description="Smart reports, sales suggestions, stock alerts, and growth recommendations can be added after core POS modules are stable."
      />
    </Card>
  );
}
function TopProductsCard() {
  return (
    <Card>
      <SectionHeader
        title="Top Products"
        subtitle="Items driving revenue"
        action={<Utensils className="h-4 w-4 text-[var(--muted)]" />}
      />
      <EmptyState
        title="No product data yet"
        description="Top-selling menu items will appear here after orders and reports are connected."
      />
    </Card>
  );
}
function AlertsCard() {
  return (
    <Card>
      <SectionHeader
        title="Alerts"
        subtitle="Items needing attention"
        action={<BellRing className="h-4 w-4 text-[var(--muted)]" />}
      />
      <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-3">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500 dark:text-amber-300" />
          <div>
            <p className="text-[13px] font-semibold text-amber-700 dark:text-amber-200">
              No critical alerts
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-amber-700/70 dark:text-amber-100/55">
              Stock, ticket, invoice, and sync alerts will appear here later.
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
function UserContext({
  userEmail,
  userRole,
}: {
  userEmail?: string;
  userRole?: string;
}) {
  return (
    <Card>
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--muted)]">
        Logged in user
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <MiniMetric label="Role" value={userRole || "—"} />
        <MiniMetric label="Email" value={userEmail || "—"} />
        <MiniMetric label="Business Context" value="Loaded from JWT only" />
      </div>
    </Card>
  );
}
function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`sz-glass rounded-2xl p-4 ${className}`}>{children}</div>;
}
function IconBox({
  children,
  small = false,
  accent = "purple",
}: {
  children: ReactNode;
  small?: boolean;
  accent?: Accent;
}) {
  return (
    <span
      className={[
        "flex items-center justify-center rounded-lg border transition-all duration-200",
        small ? "h-8 w-8" : "h-10 w-10",
        accentIcon(accent),
      ].join(" ")}
    >
      {children}
    </span>
  );
}
function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight text-[var(--foreground)]">
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-0.5 text-[12px] font-medium text-[var(--muted)]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
function MiniMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] p-3">
      <p className="text-[11px] font-medium text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-[13px] font-semibold text-[var(--foreground)]">
        {value}
      </p>
    </div>
  );
}
function StatusRow({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className: string;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 py-2">
      <span className="text-[12px] font-medium text-[var(--muted)]">{label}</span>
      <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${className}`}>
        {value}
      </span>
    </div>
  );
}
function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-soft)] p-5 text-center">
      <p className="text-[13px] font-semibold text-[var(--foreground)]">
        {title}
      </p>
      <p className="mx-auto mt-1.5 max-w-md text-[12px] leading-5 text-[var(--muted)]">
        {description}
      </p>
    </div>
  );
}
function accentIcon(accent: Accent) {
  const map: Record<Accent, string> = {
    blue: "border-blue-400/25 bg-blue-500/10 text-blue-600 dark:text-blue-300",
    purple:
      "border-purple-400/25 bg-purple-500/10 text-purple-600 dark:text-purple-300",
    green:
      "border-emerald-400/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
    amber:
      "border-amber-400/25 bg-amber-500/10 text-amber-600 dark:text-amber-300",
    red: "border-red-400/25 bg-red-500/10 text-red-600 dark:text-red-300",
  };
  return map[accent];
}
function accentHover(accent: Accent) {
  const map: Record<Accent, string> = {
    blue: "hover:border-blue-400/35 hover:shadow-blue-500/10",
    purple: "hover:border-purple-400/35 hover:shadow-purple-500/10",
    green: "hover:border-emerald-400/35 hover:shadow-emerald-500/10",
    amber: "hover:border-amber-400/35 hover:shadow-amber-500/10",
    red: "hover:border-red-400/35 hover:shadow-red-500/10",
  };
  return map[accent];
}
function buildChartPoints(data: { day: string; value: number }[]) {
  const width = 700;
  const height = 200;
  const left = 12;
  const right = 12;
  const top = 30;
  const bottom = 40;
  const max = Math.max(...data.map((item) => item.value), 1);
  const min = Math.min(...data.map((item) => item.value), 0);
  const range = max - min || 1;
  const usableWidth = width - left - right;
  const usableHeight = height - top - bottom;
  const points = data.map((item, index) => ({
    x: left + (usableWidth / (data.length - 1)) * index,
    y: height - bottom - ((item.value - min) / range) * usableHeight,
    ...item,
  }));
  return { points, width, height };
}
function makeLine(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const centerX = (points[index].x + points[index + 1].x) / 2;
    path += ` C ${centerX} ${points[index].y}, ${centerX} ${
      points[index + 1].y
    }, ${points[index + 1].x} ${points[index + 1].y}`;
  }
  return path;
}
function makeArea(points: { x: number; y: number }[], height: number) {
  if (!points.length) return "";
  return `${makeLine(points)} L ${points[points.length - 1].x} ${height} L ${
    points[0].x
  } ${height} Z`;
}
