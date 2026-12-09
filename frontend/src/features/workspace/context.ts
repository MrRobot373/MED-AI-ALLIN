import { useOutletContext } from "react-router";
import type { Patient } from "@/api/types";

export interface WorkspaceCtx {
  patient: Patient;
  /** Writes notes, problems, medicines, letters and documents (notes.write). */
  canWrite: boolean;
  /** A finer permission of the signed-in person (see lib/roles `can`). */
  can: (permission: string) => boolean;
}

export const useWorkspace = () => useOutletContext<WorkspaceCtx>();
