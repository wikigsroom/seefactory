import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, Menu, Search, X } from "lucide-react";
import logoUrl from "../assets/logo.png";
import { navigationGroups } from "../data/navigation";
import { logoutRemote } from "../lib/api";
import { useAuthStore } from "../lib/authStore";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function AdminShell() {
  const admin = useAuthStore((state) => state.admin);
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen || typeof document === "undefined") return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [drawerOpen]);

  const handleLogout = async () => {
    await logoutRemote().catch(() => {});
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen factory-grid">
      <div className="flex min-h-screen">
        <Sidebar className="hidden lg:flex" />

        <main className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-admin-line bg-admin-bg/82 backdrop-blur-xl">
            <div className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between lg:px-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Button className="lg:hidden" variant="secondary" size="icon" aria-label="打开导航" onClick={() => setDrawerOpen(true)}>
                    <Menu size={18} />
                  </Button>
                  <div className="lg:hidden">
                    <BrandLockup compact />
                  </div>
                  <div className="hidden lg:block">
                    <div className="text-xs text-admin-muted">当前管理员</div>
                    <div className="text-sm font-medium text-admin-text">{admin?.nickname || "超级管理员"}</div>
                  </div>
                </div>
                <Button className="md:hidden" variant="secondary" size="sm" onClick={handleLogout}>
                  <LogOut size={15} />
                  退出
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative hidden w-72 md:block">
                  <Search className="absolute left-3 top-2.5 text-admin-muted" size={16} />
                  <Input className="pl-9" placeholder="全局搜索用户、订单、作品或任务 ID" />
                </div>
                <div className="hidden md:block lg:hidden">
                  <div className="text-xs text-admin-muted">当前管理员</div>
                  <div className="text-sm font-medium text-admin-text">{admin?.nickname || "超级管理员"}</div>
                </div>
                <Button className="hidden md:inline-flex" variant="secondary" size="sm" onClick={handleLogout}>
                  <LogOut size={15} />
                  退出
                </Button>
              </div>
            </div>
          </header>
          <div className="p-4 lg:p-6">
            <Outlet />
          </div>
        </main>
      </div>

      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="后台导航">
          <button
            type="button"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            aria-label="关闭导航"
            onClick={() => setDrawerOpen(false)}
          />
          <Sidebar className="absolute left-0 top-0 flex h-full w-[86vw] max-w-80" mobile onNavigate={() => setDrawerOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}

function Sidebar({
  className,
  mobile,
  onNavigate
}: {
  className?: string;
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const location = useLocation();
  const activeGroupLabels = useMemo(() => (
    navigationGroups
      .filter((group) => group.items.some((item) => location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)))
      .map((group) => group.label)
  ), [location.pathname]);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(["工作台", ...activeGroupLabels]));

  useEffect(() => {
    if (!activeGroupLabels.length) return;
    setOpenGroups((current) => {
      const next = new Set(current);
      activeGroupLabels.forEach((label) => next.add(label));
      return next;
    });
  }, [activeGroupLabels]);

  const toggleGroup = (label: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  };

  return (
    <aside
      className={cn(
        "flex-col border-r border-admin-line bg-admin-bg/94 p-3 shadow-glow backdrop-blur-xl",
        mobile ? "animate-[drawer-in_180ms_ease-out]" : "sticky top-0 h-screen w-64",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 px-2 py-2">
        <BrandLockup />
        {mobile ? (
          <Button variant="ghost" size="icon" aria-label="关闭导航" onClick={onNavigate}>
            <X size={18} />
          </Button>
        ) : null}
      </div>

      <nav className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" aria-label="后台功能导航">
        {navigationGroups.map((group) => (
          <section key={group.label} className="rounded-md border border-admin-line/60 bg-white/[0.025] p-1.5">
            <button
              type="button"
              className="focus-ring flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left transition hover:bg-white/5"
              aria-label={`${openGroups.has(group.label) ? "折叠" : "展开"}${group.label}导航分组`}
              aria-expanded={openGroups.has(group.label)}
              aria-controls={`nav-group-${group.label}`}
              onClick={() => toggleGroup(group.label)}
            >
              <span className="min-w-0 truncate text-[11px] font-medium text-admin-muted">{group.label}</span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded border border-admin-line bg-black/20 px-1.5 py-0.5 text-[10px] leading-none text-admin-muted">
                  {group.items.length}
                </span>
                <ChevronDown
                  size={14}
                  className={cn("text-admin-muted transition-transform", !openGroups.has(group.label) && "-rotate-90")}
                />
              </span>
            </button>
            <div
              id={`nav-group-${group.label}`}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-200",
                openGroups.has(group.label) ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              )}
            >
              <div className="overflow-hidden">
                <div className="space-y-1 pt-1">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "relative flex items-center gap-2 rounded-md px-3 py-2 text-sm text-admin-muted transition hover:bg-white/10 hover:text-admin-text",
                          isActive && "bg-admin-cyan/12 text-admin-cyan before:absolute before:left-0 before:top-2 before:h-5 before:w-0.5 before:rounded-full before:bg-admin-cyan"
                        )
                      }
                    >
                      <item.icon size={17} />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>
          </section>
        ))}
      </nav>
    </aside>
  );
}

function BrandLockup({ compact }: { compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className={cn("grid shrink-0 place-items-center overflow-hidden rounded-md border border-admin-cyan/30 bg-admin-cyan/10 p-1", compact ? "h-9 w-9" : "h-10 w-10")}>
        <img src={logoUrl} alt="seeFactory" className="h-full w-full object-contain" />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-admin-text">seeFactory</div>
        {!compact ? <div className="truncate text-xs text-admin-muted">Admin Dashboard</div> : null}
      </div>
    </div>
  );
}
