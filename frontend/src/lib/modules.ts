import type { User } from "@/api/types";

/** Module keys, as in backend/app/core/modules.py. */
export type ModuleKey =
  | "core" | "front_desk" | "tokens" | "consult" | "medicine_ai" | "ai_assistant" | "ai_consult"
  | "report_reading" | "orders" | "imaging" | "ecg" | "ecg_live" | "letters" | "knowledge" | "integrations";

/** Clinical tools page: any of the modules its tools belong to. */
export const TOOL_MODULES: ModuleKey[] = ["ai_consult", "medicine_ai", "knowledge", "imaging"];

/**
 * Whether the signed-in person can use a module (package → hospital switch → their own switch; worked out by the
 * server). Given several keys, any one is enough. An older server that sends no list allows everything.
 */
export function hasModule(me: Pick<User, "modules"> | null | undefined, key: ModuleKey | ModuleKey[]): boolean {
  if (!me?.modules) return true;
  const keys = Array.isArray(key) ? key : [key];
  return keys.some((k) => me.modules!.includes(k));
}
