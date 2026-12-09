import type { CustomField } from "@/api/types";
import { Field, Input, KeyValue, Select } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

export type Answers = Record<string, string | number | boolean>;

/** How an answer reads on screen. */
export function answerText(f: CustomField, v: Answers[string] | undefined): string {
  if (v === undefined || v === null || v === "") return "—";
  if (f.type === "yes_no") return v ? "Yes" : "No";
  if (f.type === "date") return fmtDate(String(v));
  return String(v);
}

/** Inputs for the hospital's own fields (Settings → Customization). */
export function CustomFieldInputs({ fields, values, onChange, idPrefix = "cf" }: { fields: CustomField[]; values: Answers; onChange: (v: Answers) => void; idPrefix?: string }) {
  const set = (key: string, v: Answers[string] | null) => {
    const next = { ...values };
    if (v === null || v === "") delete next[key]; else next[key] = v;
    onChange(next);
  };
  return (
    <>
      {fields.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        const v = values[f.key];
        return (
          <Field key={f.key} label={f.label} required={f.required} htmlFor={id}>
            {f.type === "select" ? (
              <Select id={id} value={v === undefined ? undefined : String(v)} onValueChange={(x) => set(f.key, x)} options={f.options.map((o) => ({ value: o, label: o }))} placeholder="Choose…" />
            ) : f.type === "yes_no" ? (
              <Select id={id} value={v === undefined ? undefined : v ? "yes" : "no"} onValueChange={(x) => set(f.key, x === "yes")} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} placeholder="Choose…" />
            ) : (
              <Input id={id} required={f.required} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} step={f.type === "number" ? "any" : undefined}
                value={v === undefined ? "" : String(v)} maxLength={300} onChange={(e) => set(f.key, e.target.value)} />
            )}
          </Field>
        );
      })}
    </>
  );
}

/** The answers given, as label / value rows (only fields with an answer). */
export function CustomFieldValues({ fields, values }: { fields: CustomField[]; values?: Answers | null }) {
  const shown = fields.filter((f) => values && values[f.key] !== undefined && values[f.key] !== "");
  if (!shown.length) return null;
  return <>{shown.map((f) => <KeyValue key={f.key} label={f.label} value={answerText(f, values![f.key])} />)}</>;
}
