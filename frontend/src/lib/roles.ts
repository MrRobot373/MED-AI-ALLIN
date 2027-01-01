import type { Role } from "@/api/types";

/** Writes to the clinical record: notes, prescriptions, orders, problems. */
export const canChart = (me: { permissions?: string[] } | null | undefined) => can(me, "notes.write");
/** Runs the hospital: users, settings, audit. Administrators and doctors who are also administrators. */
export const isAdmin = (me: { permissions?: string[] } | null | undefined) => can(me, "admin.manage");
/** An account whose role is an administrator one (for lists of other people). */
export const isAdminRole = (role?: string) => role === "admin" || role === "doctor_admin";
/** Reads clinical content and AI output — everyone except the front desk. */
export const canSeeClinical = (role?: Role) => !!role && role !== "front_desk";
/** Registration, report uploads and the day list. */
export const isStaff = (role?: Role) => role === "admin" || role === "doctor_admin" || role === "clinician" || role === "front_desk";
export const isFrontDesk = (role?: Role) => role === "front_desk";

/** A permission of the signed-in person (M2.3: finer clinical writing — notes.write, vitals.write,
 * prescriptions.write, orders.create, results.review). The server expands clinical.write into all of them. */
export const can = (me: { permissions?: string[] } | null | undefined, permission: string) => !!me?.permissions?.includes(permission);
