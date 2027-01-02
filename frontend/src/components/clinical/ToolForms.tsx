import type { ModuleKey } from "@/lib/modules";
import { ArrowLeftRight, Eye, FileSearch, FileSignature, GitCompare, ListChecks, Pill, Sparkles, Stethoscope, type LucideIcon } from "lucide-react";

export interface ToolMeta { id: string; name: string; description: string; icon: LucideIcon; needs: string; module: ModuleKey }

export const PATIENT_TOOLS: ToolMeta[] = [
  { id: "summary", name: "Case summary", description: "Longitudinal summary with gaps and follow-ups", icon: Sparkles, needs: "Chart + documents", module: "ai_consult" },
  { id: "soap", name: "SOAP note", description: "Draft a structured note for an encounter", icon: FileSignature, needs: "An encounter", module: "ai_consult" },
  { id: "differential", name: "Differential support", description: "Considerations with supporting and opposing evidence", icon: Stethoscope, needs: "A presentation", module: "ai_consult" },
  { id: "comparison", name: "Report comparison", description: "What changed between two reports", icon: GitCompare, needs: "Two documents", module: "ai_consult" },
  { id: "med_reconciliation", name: "Medication reconciliation", description: "Chart medications vs. a document", icon: Pill, needs: "A document", module: "medicine_ai" },
  { id: "entities", name: "Entity extraction", description: "Problems, drugs, allergies, labs with quotes", icon: ListChecks, needs: "A document", module: "ai_consult" },
  // the seventh tool, here too (Round 1, T-AI-04): answers from the knowledge library, not the chart
  { id: "guideline_qa", name: "Guideline Q&A", description: "Answers strictly from the knowledge library", icon: FileSearch, needs: "A question", module: "knowledge" },
  { id: "vision", name: "Image analysis", description: "Describe a clinical image or scan", icon: Eye, needs: "An image", module: "imaging" },
];

export const GLOBAL_TOOLS: ToolMeta[] = [
  { id: "guideline_qa", name: "Guideline Q&A", description: "Answers strictly from the knowledge library", icon: FileSearch, needs: "A question", module: "knowledge" },
  { id: "vision", name: "Image analysis", description: "Describe a clinical image or scan", icon: Eye, needs: "An image", module: "imaging" },
  { id: "patient", name: "Patient tools", description: "Summaries, SOAP notes, comparisons and more", icon: ArrowLeftRight, needs: "Choose a patient", module: "ai_consult" },
];
