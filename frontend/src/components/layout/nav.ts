import { BookOpenText, Building2, Home, Inbox, MessagesSquare, ScrollText, Settings, Stethoscope, Users, type LucideIcon } from "lucide-react";
import type { Role, Site, User } from "@/api/types";
import { hasModule, TOOL_MODULES, type ModuleKey } from "@/lib/modules";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  roles?: Role[];
  badge?: "inbox";
  shortcut?: string;
  /** Shown only when the person can use this module (any of several). */
  module?: ModuleKey | ModuleKey[];
}

const CLINICAL: Role[] = ["admin", "clinician", "viewer"];

/** Centre pill navigation — the clinical workspace. */
export const PRIMARY_NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: Home, shortcut: "G H" },
  { to: "/patients", label: "Patients", icon: Users, shortcut: "G P" },
  { to: "/assistant", label: "Assistant", icon: MessagesSquare, shortcut: "G A", roles: CLINICAL, module: "ai_assistant" },
  { to: "/inbox", label: "Inbox", icon: Inbox, badge: "inbox", shortcut: "G I", roles: CLINICAL },
];

/** Left icon rail — tools and administration. */
export const RAIL_NAV: NavItem[] = [
  { to: "/tools", label: "Clinical tools", icon: Stethoscope, roles: CLINICAL, module: TOOL_MODULES },
  { to: "/library", label: "Knowledge library", icon: BookOpenText, shortcut: "G L", roles: CLINICAL, module: "knowledge" },
  { to: "/admin", label: "Administration", icon: Building2, roles: ["admin"], shortcut: "G M" },
  { to: "/audit", label: "Audit log", icon: ScrollText, roles: ["admin"] },
  { to: "/settings", label: "Settings", icon: Settings, shortcut: "G S" },
];

/** Items this person sees, with the hospital's own names and without the items it hid (Settings → Customization). */
export const visibleFor = (items: NavItem[], me?: Pick<User, "role" | "modules"> | null, site?: Pick<Site, "labels" | "hidden"> | null) =>
  items
    .filter((i) => (!i.roles || (me && i.roles.includes(me.role))) && (!i.module || hasModule(me, i.module)) && !site?.hidden.includes(i.to))
    .map((i) => (site?.labels[i.to] ? { ...i, label: site.labels[i.to] } : i));

export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Workspace", items: PRIMARY_NAV },
  { group: "Tools & administration", items: RAIL_NAV },
];
