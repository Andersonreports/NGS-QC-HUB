import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ROLES } from "../workflow";
import { Icon, timeAgo } from "./ui";
import { ORGS, currentOrgId } from "../orgs";
import { tidyRun } from "../text";

const SIDEBAR_W = "19.375rem"; // 248px on a laptop; grows with the screen like the rest of the UI
const RAIL_W = "4.5rem"; // the collapsed panel: icons only
// Light side panel: white fading into a soft blue, a thin border on the right. The stops are
// solid on purpose: when the hidden panel slides in over the page, a see-through gradient let
// the page's text and buttons show behind the menu.
const PANEL_BG = "bg-gradient-to-b from-brand-950 via-brand-900 to-brand-800 border-r border-white/10 shadow-[4px_0_24px_-8px_rgb(var(--brand-950)/0.45)] text-white";

/** Shared nav-item looks for the dark panel: a glowing gradient pill when active. */
const NAV_ACTIVE = "bg-gradient-to-br from-brand-400 to-brand-600 text-white shadow-lg shadow-brand-400/40 ring-1 ring-white/25";
const NAV_IDLE = "text-brand-100/75 hover:bg-white/10 hover:text-white";

/** Soft glows + dot texture behind the dark panel (decoration only). */
function PanelGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -top-16 -left-16 w-48 h-48 rounded-full bg-brand-400/25 blur-3xl" />
      <div className="absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-accent-500/20 blur-3xl" />
      <div className="absolute inset-0 opacity-[0.07] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:14px_14px]" />
      <div className="absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-accent-400/50 to-transparent" />
    </div>
  );
}

/** Faint DNA helix drawn at the bottom of the side panel (decoration only). */
function PanelHelix() {
  const pts = (phase) => Array.from({ length: 41 }, (_, i) => {
    const y = i * 12;
    return `${i ? "L" : "M"}${(60 + 42 * Math.sin(i / 3 + phase)).toFixed(1)} ${y}`;
  }).join(" ");
  // The helix hangs past the panel's corner on purpose; this clipping layer keeps that overhang
  // from counting as panel content, which used to give the panel a pointless scrollbar.
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
    <svg viewBox="0 0 120 480" className="absolute -bottom-6 -right-6 h-[26rem] w-auto rotate-[24deg] text-brand-300 opacity-[0.12]">
      <path d={pts(0)} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      <path d={pts(Math.PI)} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      {Array.from({ length: 20 }, (_, i) => {
        const k = i * 2 + 1, y = k * 12;
        const a = 60 + 42 * Math.sin(k / 3), b = 60 + 42 * Math.sin(k / 3 + Math.PI);
        return <line key={i} x1={a} y1={y} x2={b} y2={y} stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.7" />;
      })}
    </svg>
    </div>
  );
}

/** The app's mark: a deep-blue gradient tile with a bold "QC" monogram and an orange status dot
 *  (the app's accent colour). Drawn as SVG so it stays crisp at any size. */
function BrandMark({ size = 40 }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="shrink-0 drop-shadow-sm">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="rgb(var(--brand-500))" />
          <stop offset="1" stopColor="rgb(var(--brand-900))" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="11" fill={`url(#${id}g)`} />
      <rect x="1.5" y="1.5" width="37" height="37" rx="10.5" fill="none" stroke="white" strokeOpacity="0.18" />
      <text x="19" y="26.5" textAnchor="middle" fontFamily="inherit" fontSize="15" fontWeight="900" letterSpacing="-0.5" fill="white">QC</text>
      <circle cx="31" cy="9" r="4" fill="rgb(var(--accent-500))" stroke="white" strokeWidth="1.5" />
    </svg>
  );
}

/** Org name for the panel header: just the place ("Chennai"), the full name on hover. */
function orgShort() {
  const name = ORGS[currentOrgId()]?.name || "";
  return { name, short: name.split(" - ").pop() };
}

/** Light side panel: app name, the admin's "Viewing as" role picker and the tabs. Fixed on the left
 *  on laptops and up (App leaves --sidebar-w of room for it); a slide-in drawer on smaller screens. */
function SidePanel({ isAdmin, roles, actingRole, onActingRole, tabs, activeTab, onTab, onClose, onHide }) {
  return (
    <>
      <PanelGlow />
      <PanelHelix />
      <div className="relative flex items-center gap-2.5 px-1">
        {/* The mark doubles as the open / close toggle: it collapses the panel here and expands the rail. */}
        <button type="button" onClick={onHide || onClose} aria-label={onHide ? "Collapse side panel" : "Close menu"}
          title={onHide ? "Collapse menu" : "Close menu"} className="rounded-xl transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <BrandMark />
        </button>
        <span className="min-w-0 flex-1 leading-tight" title={orgShort().name}>
          <span className="block text-[1.1719rem] font-black tracking-tight truncate bg-gradient-to-r from-white to-accent-200 bg-clip-text text-transparent">Germline QC Hub</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-brand-200/80 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-accent-400 shrink-0 shadow-[0_0_8px_rgb(232_113_47)]" />
            {orgShort().short}
          </span>
        </span>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="w-10 h-10 grid place-items-center rounded-lg text-brand-200 hover:bg-white/10 hover:text-white">
            <Icon name="x" size={20} />
          </button>
        )}
        {onHide && (
          <button type="button" onClick={onHide} aria-label="Collapse side panel" title="Collapse menu"
            className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-brand-200/70 hover:bg-white/10 hover:text-white">
            <Icon name="chevronsLeft" size={18} />
          </button>
        )}
      </div>

      {isAdmin && (
        <label className="relative block px-1">
          <span className="block pb-1.5 text-[0.75rem] font-bold tracking-[0.16em] text-brand-200/80">VIEWING AS</span>
          <select value={actingRole} onChange={(e) => onActingRole(e.target.value)}
            className="w-full h-10 rounded-xl border border-white/15 bg-white/10 backdrop-blur px-2.5 text-[1.0156rem] font-semibold text-white shadow-inner hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-accent-400/60 [&>option]:text-slate-900">
            {roles.map((rid) => <option key={rid} value={rid}>{ROLES[rid].label}</option>)}
          </select>
        </label>
      )}

      <nav aria-label="Main" className="relative flex flex-col gap-1">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button key={t.id} type="button" onClick={() => onTab(t.id)} aria-current={active ? "page" : undefined}
              className={`group relative flex items-center gap-3 h-11 px-3 rounded-xl text-sm font-semibold transition-all duration-200 ${
                active ? NAV_ACTIVE : `${NAV_IDLE} hover:translate-x-0.5`}`}>
              {active && <span className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-accent-400 shadow-[0_0_10px_rgb(232_113_47)]" />}
              {t.icon && (
                <span className={`w-7 h-7 shrink-0 grid place-items-center rounded-lg transition-colors ${active ? "bg-white/20" : "bg-white/5 group-hover:bg-white/10"}`}>
                  <Icon name={t.icon} size={17} />
                </span>
              )}
              <span className="flex-1 text-left truncate">{t.label}</span>
              {t.badge > 0 && (
                <span className="min-w-[1.25rem] h-5 px-1.5 rounded-full bg-gradient-to-br from-accent-400 to-accent-600 text-white text-[0.75rem] font-extrabold grid place-items-center shadow-md shadow-accent-600/40">{t.badge}</span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );
}

/** Collapsed side panel (laptop and up): a slim strip of the same tabs as icons, with their
 *  badges, so "My work" counts stay in view while the page gets almost the whole width.
 *  Labels appear as tooltips on hover; the top button expands the full panel again. */
function SideRail({ tabs, activeTab, onTab, onExpand, isAdmin, actingRole }) {
  const tip = "pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 whitespace-nowrap rounded-lg bg-brand-950 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100";
  const role = ROLES[actingRole];
  return (
    <>
      <PanelGlow />
      <button type="button" onClick={onExpand} aria-label="Expand side panel"
        className="group relative rounded-xl transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400">
        <span aria-hidden="true" className="absolute inset-0 rounded-xl bg-brand-400/40 blur-md opacity-70 group-hover:opacity-100 transition-opacity" />
        <span className="relative block"><BrandMark size={44} /></span>
        <span className={tip}>Expand menu</span>
      </button>

      {isAdmin && (
        <button type="button" onClick={onExpand} aria-label={`Viewing as ${role?.label}. Expand to switch role`}
          className="group relative w-11 h-7 rounded-full border border-white/20 bg-white/10 backdrop-blur text-[0.68rem] font-extrabold tracking-wider text-white shadow-inner hover:bg-white/20 transition-colors">
          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-brand-950" style={{ background: role?.onDark || "white" }} />
          {(role?.label || "?").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
          <span className={tip}>Viewing as {role?.label} · click to switch</span>
        </button>
      )}

      <span aria-hidden="true" className="relative w-8 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

      <nav aria-label="Main" className="relative flex flex-col items-center gap-2">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button key={t.id} type="button" onClick={() => onTab(t.id)} aria-label={t.label} aria-current={active ? "page" : undefined}
              className={`group relative w-11 h-11 grid place-items-center rounded-xl transition-all duration-200 ${
                active ? `${NAV_ACTIVE} scale-105` : `${NAV_IDLE} hover:scale-105`}`}>
              {active && <span className="absolute -left-[0.875rem] top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-accent-400 shadow-[0_0_10px_rgb(232_113_47)]" />}
              {t.icon ? <Icon name={t.icon} size={20} /> : <span className="text-xs font-bold">{t.label.slice(0, 2)}</span>}
              {t.badge > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-gradient-to-br from-accent-400 to-accent-600 text-white text-[0.65rem] font-extrabold grid place-items-center ring-2 ring-brand-950 shadow-md shadow-accent-600/50">
                  {t.badge}
                </span>
              )}
              <span className={tip}>{t.label}{t.badge > 0 ? ` · ${t.badge}` : ""}</span>
            </button>
          );
        })}
      </nav>

      <button type="button" onClick={onExpand} aria-label="Expand side panel"
        className="group relative mt-auto w-10 h-10 grid place-items-center rounded-full border border-white/15 bg-white/5 text-brand-200 hover:bg-white/15 hover:text-white hover:border-white/30 transition-colors">
        <Icon name="chevronsRight" size={17} className="transition-transform group-hover:translate-x-0.5" />
        <span className={tip}>Expand menu</span>
      </button>
    </>
  );
}

/**
 * Dark brand bar on top (app name, who's signed in, notifications, sign out) and the navy side
 * panel on the left with the role picker and the tabs.
 */
export default function TopBar({
  user,
  isAdmin = false,
  switchRoles,
  actingRole,
  onActingRole,
  tabs,
  activeTab,
  onTab,
  notifications,
  onMarkAllRead,
  onOpenRun,
  onLogout,
}) {
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef(null);
  const unread = notifications.filter((n) => !n.read).length;
  const role = ROLES[user.role];
  const initials = (user.full_name || "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    function onClickOutside(e) {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  // Side panel: shown when there is something to pick (several tabs, or the admin role picker).
  const [drawer, setDrawer] = useState(false);
  // Collapsed on purpose (laptop and up): the panel shrinks to an icon rail (SideRail).
  const [hidden, setHidden] = useState(() => localStorage.getItem("qchub.sidePanelHidden") === "1");
  const hasPanel = tabs.length > 1 || isAdmin;

  // Publish this header's real height as --header-h for everything that sticks below it
  // (the run page header, preview panes). Measured from the header itself, on mount and on
  // every resize, so it can never be missing or stale; a missing value made sticky bars
  // fall back to a guessed offset and sit on top of the content below.
  const headerRef = useRef(null);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return undefined;
    const apply = () => document.documentElement.style.setProperty("--header-h", `${el.offsetHeight}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const roles = Object.keys(ROLES).filter((rid) => !switchRoles || switchRoles.includes(rid));
  useEffect(() => {
    localStorage.setItem("qchub.sidePanelHidden", hidden ? "1" : "0");
    document.documentElement.style.setProperty("--sidebar-w", !hasPanel ? "0px" : hidden ? RAIL_W : SIDEBAR_W);
  }, [hasPanel, hidden]);
  const openMenu = () => (window.matchMedia("(min-width: 1024px)").matches ? setHidden(false) : setDrawer(true));
  useEffect(() => {
    if (!drawer) return;
    const esc = (e) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [drawer]);
  const panel = { isAdmin, roles, actingRole, onActingRole, tabs, activeTab };

  return (
    <>
    {hasPanel && !hidden && (
      <aside className={`hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col gap-6 ${PANEL_BG} px-3 py-4 overflow-y-auto overflow-x-hidden scroll-quiet`} style={{ width: SIDEBAR_W }}>
        <SidePanel {...panel} onTab={onTab} onHide={() => setHidden(true)} />
      </aside>
    )}
    {hasPanel && hidden && (
      <aside className={`hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col items-center gap-4 ${PANEL_BG} py-4`} style={{ width: RAIL_W }}>
        <SideRail tabs={tabs} activeTab={activeTab} onTab={onTab} onExpand={() => setHidden(false)} isAdmin={isAdmin} actingRole={actingRole} />
      </aside>
    )}
    {hasPanel && drawer && (
      <div className="lg:hidden fixed inset-0 z-50">
        <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute inset-0 bg-slate-900/45" />
        <aside className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col gap-6 ${PANEL_BG} px-3 py-4 shadow-2xl overflow-y-auto overflow-x-hidden`}>
          <SidePanel {...panel} onTab={(id) => { onTab(id); setDrawer(false); }} onClose={() => setDrawer(false)} />
        </aside>
      </div>
    )}
    <header ref={headerRef} className="sticky top-0 z-30 shadow-lg shadow-brand-950/20">
      {/* ---------- brand bar ---------- */}
      <div className="relative z-20 text-white bg-gradient-to-r from-brand-950 via-brand-800 to-brand-600">
        {/* soft glows + accent hairline for depth */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="hdr-anim absolute -top-20 left-1/4 w-80 h-80 rounded-full bg-brand-300/25 blur-3xl" style={{ animation: "hdr-drift1 14s ease-in-out infinite" }} />
          <div className="hdr-anim absolute -bottom-24 right-10 w-72 h-72 rounded-full bg-accent-500/30 blur-3xl" style={{ animation: "hdr-drift2 17s ease-in-out infinite" }} />
          <div className="absolute inset-0 opacity-[0.10] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(to_right,transparent,black_30%,black_70%,transparent)]" />
          <div className="hdr-anim absolute inset-y-0 left-0 w-1/5 bg-gradient-to-r from-transparent via-white/10 to-transparent -skew-x-12" style={{ animation: "hdr-sheen 9s ease-in-out infinite" }} />
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-transparent via-accent-400 to-transparent" />
        <div className="relative w-full px-4 sm:px-6 lg:px-8">
          <div className="h-14 sm:h-[4.5rem] flex items-center gap-2 sm:gap-3">
            {/* balances the controls on the right so the title sits dead centre */}
            <div className="md:flex-1 shrink-0 flex items-center">
              {hasPanel && (
                <button type="button" onClick={openMenu} aria-label="Open menu"
                  className={`lg:hidden w-9 h-9 sm:w-10 sm:h-10 grid place-items-center rounded-lg text-brand-100 hover:bg-white/15 hover:text-white`}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
                </button>
              )}
              {user.role !== "wetlab" && <a
                href="/"
                title="Back to all modules"
                aria-label="Back to all modules"
                className="inline-flex items-center gap-1.5 h-9 sm:h-10 px-2 sm:px-3 rounded-lg text-sm font-semibold text-brand-100 hover:bg-white/15 hover:text-white transition-colors"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z" />
                </svg>
                <span className="hidden sm:inline">Modules</span>
              </a>}
            </div>

            {/* the open side panel already shows the name, so the header title only shows when it's hidden or on small screens */}
            <div className={`flex items-center gap-2 sm:gap-3 min-w-0 flex-1 md:flex-none ${hasPanel && !hidden ? "lg:invisible" : ""}`}>
              <div className="text-left min-w-0">
                <div className="text-[0.95rem] min-[420px]:text-base sm:text-xl lg:text-[1.35rem] font-black tracking-tight leading-tight sm:leading-none truncate bg-gradient-to-r from-white via-white to-accent-200 bg-clip-text text-transparent drop-shadow-sm">Germline QC Hub</div>
                <div className="hidden min-[420px]:flex items-center gap-1.5 mt-1 sm:mt-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-400 shrink-0 shadow-[0_0_8px_rgb(232_113_47)]" />
                  <span className="text-[0.7031rem] sm:text-[0.7812rem] font-bold uppercase tracking-[0.16em] text-brand-100/90 truncate">
                    {ORGS[currentOrgId()]?.name}
                  </span>
                </div>
              </div>
            </div>

            <div className="md:flex-1 shrink-0 flex items-center justify-end gap-1 sm:gap-2">
              {/* who's signed in — contained, so it reads as an identity, not stray text */}
              <div className="flex items-center gap-2 bg-white/10 backdrop-blur border border-white/15 rounded-full pl-1 pr-1 lg:pr-3.5 py-1 shadow-inner">
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[0.75rem] font-extrabold shrink-0"
                  style={{ background: role?.soft, color: role?.color }}
                >
                  {initials}
                </span>
                <span className="hidden lg:block leading-tight">
                  <span className="block text-sm font-semibold">{user.full_name}</span>
                  {/* The open side panel's "Viewing as" already names the role; don't say it twice. */}
                  {!(isAdmin && hasPanel && !hidden) && (
                    <span
                      className="block text-[0.68rem] font-bold uppercase tracking-wider"
                      style={{ color: role?.onDark }}
                    >
                      {role?.label}
                    </span>
                  )}
                </span>
              </div>

              <span className="hidden lg:block w-px h-8 bg-white/10 mx-1" />

              <div className="relative" ref={bellRef}>
                <button
                  onClick={() => setBellOpen((o) => !o)}
                  className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-brand-100 hover:bg-white/15 hover:text-white flex items-center justify-center transition-colors"
                  aria-label="Notifications"
                >
                  <Icon name="bell" size={19} />
                  {unread > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-accent-600 text-white text-[0.7rem] leading-none font-extrabold flex items-center justify-center ring-2 ring-brand-900 pointer-events-none">
                      {unread}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-[3.75rem] sm:top-12 sm:w-[23rem] bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xl overflow-hidden fade-up z-50">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
                      <span className="text-sm font-bold">Notifications</span>
                      {unread > 0 && (
                        <button
                          className="text-xs font-bold text-brand-700 hover:text-brand-900"
                          onClick={onMarkAllRead}
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            onClick={() => {
                              setBellOpen(false);
                              onOpenRun(n);
                            }}
                            className={`w-full text-left px-4 py-3 border-b border-slate-100 hover:bg-slate-50 ${
                              n.kind === "qc_fail" ? "bg-red-50" : n.read ? "" : "bg-brand-50/60"
                            }`}
                          >
                            <div className={`text-sm ${n.kind === "qc_fail" ? "font-semibold text-red-700" : "text-slate-800"}`}>
                              {tidyRun(n.text)}
                            </div>
                            <div className="text-[0.8594rem] text-slate-400 mt-0.5">{timeAgo(n.created_at)}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={onLogout}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-brand-100 hover:bg-white/15 hover:text-white flex items-center justify-center transition-colors"
                aria-label="Sign out"
                title="Sign out"
              >
                <Icon name="logout" size={18} />
              </button>
            </div>
          </div>
        </div>
      </div>

    </header>
    </>
  );
}
