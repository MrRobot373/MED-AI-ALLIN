import { Activity, BookOpenText, Building2, ClipboardList, HeartPulse, Home, Inbox, MessagesSquare, ScanLine, ScrollText, Settings, Users, type LucideIcon } from "lucide-react";
import { isAdmin } from "@/lib/roles";
import type { Role, Site, User } from "@/api/types";
import { hasModule, type ModuleKey } from "@/lib/modules";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles?: Role[];
  badge?: "inbox";
  shortcut?: string;
  /** Shown only when the person can use this module (any of several). */
  module?: ModuleKey | ModuleKey[];
  /** Any further condition on the person (e.g. works in a department). */
  when?: (me: NavPerson) => boolean;
}

type NavPerson = Pick<User, "role" | "modules" | "permissions" | "departments">;

/** Department staff work from their department's worklist; administrators can look at every department's (read-only).
 * A doctor who is in no department, or only in OPD, follows their orders from the chart and the Inbox instead. */
const worksInDepartment = (me: NavPerson) =>
  isAdmin(me) || (!!me.permissions?.includes("worklist.work") && !!me.departments?.some((d) => d.kind !== "opd"));

/** Imaging is a reading list for whoever reads, signs or uploads scans; others open studies from the chart. */
const readsImaging = (me: NavPerson) => ["imaging.report", "imaging.verify", "imaging.upload"].some((p) => me.permissions?.includes(p));

/** ECG is a reading list for the cardiology team and whoever uploads ECGs. */
const readsEcg = (me: NavPerson) => ["ecg.review", "ecg.sign", "ecg.upload"].some((p) => me.permissions?.includes(p)) && !!me.permissions?.includes("ecg.view");

/** Live Assist is a board for the people who watch the beds (or set them up). */
const watchesBeds = (me: NavPerson) => ["ecg.live.view", "ecg.live.manage"].some((p) => me.permissions?.includes(p));

/** Whoever reads charts (clinicians, doctor + administrators, read-only staff) — not by role name, so a custom role
 * and the "Doctor + administrator" role get the same menus as the permissions they hold (Round 1). */
const readsCharts = (me: NavPerson) => !!me.permissions?.includes("clinical.read") && me.role !== "admin";
const usesAI = (me: NavPerson) => !!me.permissions?.includes("ai.use");

/** Centre pill navigation — the clinical workspace. */
export const PRIMARY_NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: Home, shortcut: "G H" },
  { to: "/patients", label: "Patients", icon: Users, shortcut: "G P" },
  { to: "/worklist", label: "Worklist", icon: ClipboardList, module: "orders", when: worksInDepartment },
  { to: "/imaging", label: "Imaging", icon: ScanLine, module: "imaging", when: readsImaging },
  { to: "/ecg", label: "ECG", icon: Activity, module: "ecg", when: readsEcg },
  { to: "/ecg/live", label: "Live Assist", icon: HeartPulse, module: "ecg_live", when: watchesBeds },
  { to: "/assistant", label: "Assistant", icon: MessagesSquare, shortcut: "G A", module: "ai_assistant", when: usesAI },
  { to: "/inbox", label: "Inbox", icon: Inbox, badge: "inbox", shortcut: "G I", when: readsCharts },
];

/** Left icon rail — tools and administration. */
export const RAIL_NAV: NavItem[] = [
  // Clinical tools are opened from a patient's chart (More → Clinical tools); the rail no longer repeats them (Round 1)
  { to: "/library", label: "Knowledge library", icon: BookOpenText, shortcut: "G L", module: "knowledge", when: (me) => readsCharts(me) || !!me.permissions?.includes("admin.knowledge") },
  { to: "/admin", label: "Administration", icon: Building2, when: isAdmin, shortcut: "G M" },
  { to: "/audit", label: "Audit log", icon: ScrollText, when: isAdmin },
  { to: "/settings", label: "Settings", icon: Settings, shortcut: "G S" },
];

/** Items this person sees, with the hospital's own names and without the items it hid (Settings → Customization). */
export const visibleFor = (items: NavItem[], me?: NavPerson | null, site?: Pick<Site, "labels" | "hidden"> | null) =>
  items
    .filter((i) => (!i.roles || (me && i.roles.includes(me.role))) && (!i.module || hasModule(me, i.module)) && (!i.when || (!!me && i.when(me))) && !site?.hidden.includes(i.to))
    .map((i) => (site?.labels[i.to] ? { ...i, label: site.labels[i.to] } : i));

export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Workspace", items: PRIMARY_NAV },
  { group: "Tools & administration", items: RAIL_NAV },
];

/** A menu item whose address is the start of another item's (ECG and Live Assist) is not lit on that other page. */
export const coveredByLonger = (to: string, pathname: string) =>
  to !== "/" && [...PRIMARY_NAV, ...RAIL_NAV].some((i) => i.to !== to && i.to.startsWith(`${to}/`) && pathname.startsWith(i.to));
