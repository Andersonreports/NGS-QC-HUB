import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ROLES } from "../workflow";
import { Icon, timeAgo } from "./ui";
import { ORGS, currentOrgId } from "../orgs";
import { tidyRun } from "../text";

const SIDEBAR_W = "19.375rem"; // 248px on a laptop; grows with the screen like the rest of the UI
const RAIL_W = "4.5rem"; // the collapsed panel: icons only
const DOCK_GAP = "0px"; // attached to the screen edge (set e.g. "0.75rem" to float the panel)
// "Aurora": a near-black navy base with slowly drifting teal / violet / blue light behind it.
// Solid on purpose: when the drawer slides in over the page, a see-through panel let the page show through.
const PANEL_BG = "bg-[linear-gradient(180deg,#070D1F_0%,#0A1229_55%,#0B1430_100%)] border-r border-white/[0.06] shadow-[6px_0_32px_-10px_rgb(2_8_23/0.8)] text-white";

/** Nav items are transparent; the active look is drawn by one sliding pill (SlidingPill) behind them:
 *  a teal-to-violet gradient border with a soft glow. */
const NAV_ACTIVE = "text-white";
const NAV_IDLE = "text-slate-300/70 hover:bg-white/[0.05] hover:text-white";
const PILL = "border border-transparent [background:linear-gradient(90deg,rgb(20_45_60/0.92),rgb(18_28_70/0.92))_padding-box,linear-gradient(90deg,#2DD4BF,#3B82F6,#8B5CF6)_border-box] shadow-[0_0_18px_-4px_rgb(45_212_191/0.45),0_0_28px_-8px_rgb(59_130_246/0.5)]";
const AURORA_FILL = "bg-gradient-to-br from-[#2DD4BF] via-[#3B82F6] to-[#8B5CF6]";
const BADGE = "bg-[#2DD4BF] text-[#042F2E] shadow-[0_0_12px_rgb(45_212_191/0.8)]";

/** One highlight that glides to whichever item in `navRef` has aria-current="page". */
function SlidingPill({ navRef, activeKey, className = "" }) {
  const [box, setBox] = useState(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    const place = () => {
      const el = nav.querySelector('[aria-current="page"]');
      setBox(el ? { top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight } : null);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [navRef, activeKey]);
  if (!box) return null;
  return (
    <span aria-hidden="true" className={`absolute left-0 top-0 rounded-xl ${PILL} transition-[transform,width,height] duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${className}`}
      style={{ transform: `translate(${box.left}px, ${box.top}px)`, width: box.width, height: box.height }} />
  );
}

// Fine film-grain noise, so the flat navy doesn't band and feels like frosted glass.
const NOISE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** Soft blue corner glow + grain behind the dark panel (decoration only). */
function PanelGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      <div className="absolute -top-20 -left-24 w-80 h-80 rounded-full bg-[#2DD4BF]/20 blur-[70px] motion-safe:animate-[aur1_18s_ease-in-out_infinite]" />
      <div className="absolute top-[35%] -right-28 w-72 h-72 rounded-full bg-[#8B5CF6]/20 blur-[70px] motion-safe:animate-[aur2_22s_ease-in-out_infinite]" />
      <div className="absolute -bottom-24 -left-10 w-80 h-80 rounded-full bg-[#3B82F6]/20 blur-[70px] motion-safe:animate-[aur3_26s_ease-in-out_infinite]" />
      <div className="absolute inset-0 opacity-[0.06] mix-blend-overlay" style={{ backgroundImage: NOISE }} />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#2DD4BF]/40 to-transparent" />
      <div className="absolute inset-y-0 right-0 w-px bg-gradient-to-b from-[#2DD4BF]/0 via-[#8B5CF6]/40 to-[#3B82F6]/0" />
      <style>{`
        @keyframes aur1{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(40px,60px) scale(1.15)}}
        @keyframes aur2{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-50px,-40px) scale(1.2)}}
        @keyframes aur3{0%,100%{transform:translate(0,0) scale(1.1)}50%{transform:translate(50px,-50px) scale(.95)}}
      `}</style>
    </div>
  );
}

/** Section caption: tiny letter-spaced caps. */
function SectionLabel({ children }) {
  return <span className="px-3 pb-1 text-[0.65rem] font-bold uppercase tracking-[0.2em] text-white/35">{children}</span>;
}

/** The logo wrapped in a slowly turning teal-to-violet gradient ring. */
function GlowMark({ size = 40 }) {
  return (
    <span className="relative grid place-items-center rounded-[13px] p-[2px]">
      <span aria-hidden="true" className="absolute inset-0 rounded-[13px] overflow-hidden">
        <span className="absolute -inset-1/2 motion-safe:animate-[qcring_6s_linear_infinite]"
          style={{ background: "conic-gradient(from 0deg, transparent 0%, #2DD4BF 18%, transparent 38%, #8B5CF6 62%, transparent 82%)" }} />
      </span>
      <span aria-hidden="true" className="absolute inset-0 rounded-[13px] bg-[#2DD4BF]/25 blur-md" />
      <span className="relative block rounded-[11px] bg-[#0A1630]"><BrandMark size={size} /></span>
      <style>{`@keyframes qcring{to{transform:rotate(360deg)}}`}</style>
    </span>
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
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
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

const initials = (label) => label.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** Role-coloured initials badge used by the role picker. */
function RoleBadge({ rid, size = "w-7 h-7 text-[0.65rem]" }) {
  const r = ROLES[rid];
  return (
    <span className={`${size} shrink-0 grid place-items-center rounded-lg font-extrabold tracking-wide text-brand-950 shadow-sm ring-1 ring-white/30`}
      style={{ background: `linear-gradient(135deg, ${r.onDark}, ${r.color})` }}>
      {initials(r.label)}
    </span>
  );
}

/** "Viewing as" picker: a glassy button that opens a dark, glowing role list (replaces the
 *  native <select>, whose open list can't be styled). Arrow keys, Enter and Escape work. */
function RolePicker({ roles, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef(null);
  const listId = useId();
  const cur = ROLES[value];

  useEffect(() => {
    if (!open) return;
    setHi(Math.max(0, roles.indexOf(value)));
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, roles, value]);

  const pick = (rid) => { onChange(rid); setOpen(false); };
  const onKey = (e) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => (i + 1) % roles.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => (i - 1 + roles.length) % roles.length); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(roles[hi]); }
  };

  return (
    <div ref={ref} className="relative px-1 z-30">
      <span className="flex items-center gap-2 pb-2 px-2 text-[0.65rem] font-bold tracking-[0.2em] text-white/35">
        VIEWING AS
      </span>
      <button type="button" onClick={() => setOpen((o) => !o)} onKeyDown={onKey}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        className={`group w-full flex items-center gap-2.5 h-12 pl-2 pr-3 rounded-2xl border text-left backdrop-blur transition-all duration-200
          focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2DD4BF]/60 ${open
            ? "border-[#2DD4BF]/50 bg-white/10 shadow-[0_0_0_4px_rgb(45_212_191/0.12),0_8px_24px_-8px_rgb(0_0_0/0.5)]"
            : "border-white/10 bg-white/[0.05] hover:bg-white/[0.09] hover:border-white/20 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"}`}>
        {cur && <RoleBadge rid={value} />}
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[0.95rem] font-bold text-white">{cur?.label || "Choose role"}</span>
          <span className="block text-[0.65rem] font-semibold uppercase tracking-wider text-white/40">Switch role</span>
        </span>
        <span className={`grid place-items-center w-6 h-6 rounded-lg bg-white/10 text-slate-300 transition-transform duration-200 ${open ? "rotate-180 bg-[#2DD4BF]/25 text-white" : ""}`}>
          <Icon name="chevronDown" size={14} />
        </span>
      </button>

      {open && (
        <ul id={listId} role="listbox" aria-label="Viewing as"
          className="absolute left-1 right-1 top-full mt-2 p-1.5 rounded-2xl border border-white/10 bg-[#0A1229]/95 backdrop-blur-xl
            shadow-[0_20px_40px_-12px_rgb(0_0_0/0.6),0_0_24px_-8px_rgb(45_212_191/0.3)] origin-top animate-[rolepop_140ms_ease-out]">
          {roles.map((rid, i) => {
            const sel = rid === value;
            return (
              <li key={rid} role="option" aria-selected={sel} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(rid)}
                className={`relative flex items-center gap-2.5 px-2 py-2 rounded-xl cursor-pointer text-sm font-semibold transition-colors ${
                  sel ? `${PILL} text-white`
                    : i === hi ? "bg-white/10 text-white" : "text-slate-300/80"}`}>
                <RoleBadge rid={rid} size="w-7 h-7 text-[0.62rem]" />
                <span className="flex-1 truncate">{ROLES[rid].label}</span>
                {sel && <Icon name="check" size={15} className="text-[#2DD4BF]" strokeWidth={3} />}
              </li>
            );
          })}
        </ul>
      )}
      <style>{`@keyframes rolepop{from{opacity:0;transform:translateY(-4px) scale(.97)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}

/** Light side panel: app name, the admin's "Viewing as" role picker and the tabs. Fixed on the left
 *  on laptops and up (App leaves --sidebar-w of room for it); a slide-in drawer on smaller screens. */
function SidePanel({ isAdmin, roles, actingRole, onActingRole, tabs, activeTab, onTab, onClose, onHide }) {
  const navRef = useRef(null);
  return (
    <>
      <PanelGlow />
      <PanelHelix />
      <div className="relative flex items-center gap-2.5 px-1">
        {/* The mark doubles as the open / close toggle: it collapses the panel here and expands the rail. */}
        <button type="button" onClick={onHide || onClose} aria-label={onHide ? "Collapse side panel" : "Close menu"}
          title={onHide ? "Collapse menu" : "Close menu"} className="rounded-xl transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
          <GlowMark />
        </button>
        <span className="min-w-0 flex-1 leading-tight" title={orgShort().name}>
          <span className="block text-[1.1719rem] font-black tracking-tight truncate bg-gradient-to-r from-white via-[#CCFBF1] to-[#C4B5FD] bg-clip-text text-transparent">Germline QC Hub</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-slate-300/70 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] shrink-0 shadow-[0_0_8px_rgb(45_212_191)]" />
            {orgShort().short}
          </span>
        </span>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="w-10 h-10 grid place-items-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white">
            <Icon name="x" size={20} />
          </button>
        )}
        {onHide && (
          <button type="button" onClick={onHide} aria-label="Collapse side panel" title="Collapse menu"
            className="w-8 h-8 shrink-0 grid place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white">
            <Icon name="chevronsLeft" size={18} />
          </button>
        )}
      </div>

      {isAdmin && (
        <RolePicker roles={roles} value={actingRole} onChange={onActingRole} />
      )}

      <nav ref={navRef} aria-label="Main" className="relative flex flex-col gap-1">
        <SectionLabel>Menu</SectionLabel>
        <SlidingPill navRef={navRef} activeKey={activeTab} />
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button key={t.id} type="button" onClick={() => onTab(t.id)} aria-current={active ? "page" : undefined}
              className={`group relative flex items-center gap-3 h-11 px-3 rounded-xl text-sm font-semibold transition-colors duration-200 ${
                active ? NAV_ACTIVE : NAV_IDLE}`}>
              {t.icon && (
                <span className={`w-8 h-8 shrink-0 grid place-items-center rounded-[10px] transition-all duration-200 ease-out ${active
                  ? `${AURORA_FILL} text-white shadow-[0_4px_14px_-2px_rgb(45_212_191/0.6)]`
                  : "bg-white/[0.06] ring-1 ring-white/[0.08] text-slate-400 group-hover:translate-x-0.5 group-hover:text-white group-hover:bg-white/10"}`}>
                  <Icon name={t.icon} size={17} />
                </span>
              )}
              <span className={`flex-1 text-left truncate transition-transform duration-150 ease-out ${active ? "" : "group-hover:translate-x-0.5"}`}>{t.label}</span>
              {t.badge > 0 && (
                <span className={`min-w-[1.25rem] h-5 px-1.5 rounded-full text-[0.75rem] font-extrabold grid place-items-center ${BADGE}`}>{t.badge}</span>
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
  const tip = "pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-4 z-50 whitespace-nowrap rounded-lg bg-[#0A1229] ring-1 ring-[#2DD4BF]/30 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xl opacity-0 -translate-x-2 transition duration-200 ease-out group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0";
  const role = ROLES[actingRole];
  const navRef = useRef(null);
  return (
    <>
      <PanelGlow />
      <button type="button" onClick={onExpand} aria-label="Expand side panel"
        className="group relative rounded-xl transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400">
        <GlowMark size={42} />
        <span className={tip}>Expand menu</span>
      </button>

      {isAdmin && (
        <button type="button" onClick={onExpand} aria-label={`Viewing as ${role?.label}. Expand to switch role`}
          className="group relative w-11 h-7 rounded-full border border-white/20 bg-white/10 backdrop-blur text-[0.68rem] font-extrabold tracking-wider text-white shadow-inner hover:bg-white/20 transition-colors">
          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#070D1F]" style={{ background: role?.onDark || "white" }} />
          {(role?.label || "?").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
          <span className={tip}>Viewing as {role?.label} · click to switch</span>
        </button>
      )}

      <span aria-hidden="true" className="relative w-8 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

      <nav ref={navRef} aria-label="Main" className="relative flex flex-col items-center gap-2">
        <SlidingPill navRef={navRef} activeKey={activeTab} />
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button key={t.id} type="button" onClick={() => onTab(t.id)} aria-label={t.label} aria-current={active ? "page" : undefined}
              className={`group relative w-11 h-11 grid place-items-center rounded-xl transition-all duration-200 ${
                active ? NAV_ACTIVE : `${NAV_IDLE} hover:scale-105`}`}>
              {t.icon ? <Icon name={t.icon} size={20} /> : <span className="text-xs font-bold">{t.label.slice(0, 2)}</span>}
              {t.badge > 0 && (
                <span className={`absolute -top-1.5 -right-1.5 min-w-[1.15rem] h-[1.15rem] px-1 rounded-full text-[0.65rem] font-extrabold grid place-items-center ring-2 ring-[#070D1F] ${BADGE}`}>
                  {t.badge}
                </span>
              )}
              <span className={tip}>{t.label}{t.badge > 0 ? ` · ${t.badge}` : ""}</span>
            </button>
          );
        })}
      </nav>

      <button type="button" onClick={onExpand} aria-label="Expand side panel"
        className="group relative mt-auto w-10 h-10 grid place-items-center rounded-full border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white hover:border-white/30 transition-colors">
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
    // The dock floats DOCK_GAP from the left edge, so the page leaves that much more room.
    document.documentElement.style.setProperty("--sidebar-w", !hasPanel ? "0px" : `calc(${hidden ? RAIL_W : SIDEBAR_W} + ${DOCK_GAP})`);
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
      <aside className={`hidden lg:flex fixed z-40 flex-col gap-6 ${PANEL_BG} px-3 py-4 overflow-y-auto overflow-x-hidden scroll-quiet`}
        style={{ width: SIDEBAR_W, top: DOCK_GAP, bottom: DOCK_GAP, left: DOCK_GAP }}>
        <SidePanel {...panel} onTab={onTab} onHide={() => setHidden(true)} />
      </aside>
    )}
    {hasPanel && hidden && (
      <aside className={`hidden lg:flex fixed z-40 flex-col items-center gap-4 ${PANEL_BG} py-4`}
        style={{ width: RAIL_W, top: DOCK_GAP, bottom: DOCK_GAP, left: DOCK_GAP }}>
        <SideRail tabs={tabs} activeTab={activeTab} onTab={onTab} onExpand={() => setHidden(false)} isAdmin={isAdmin} actingRole={actingRole} />
      </aside>
    )}
    {hasPanel && drawer && (
      <div className="lg:hidden fixed inset-0 z-50">
        <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute inset-0 bg-slate-900/45" />
        <aside className={`absolute inset-y-0 left-0 w-72 max-w-[85vw] flex flex-col gap-6 ${PANEL_BG} px-3 py-4 overflow-y-auto overflow-x-hidden`}>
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
