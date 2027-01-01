/**
 * Form mistakes are shown under the field, in the app's own style, instead of the browser's one-at-a-time
 * "Please fill out this field" bubble. Installed once; works for every form that uses the browser's own checks
 * (required, e-mail, number range, pattern). The first problem is focused and every problem is listed at once.
 */
const ATTR = "data-field-error";

function labelOf(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const raw = el.labels?.[0]?.textContent ?? el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? "";
  return raw.replace(/[*:]/g, "").replace(/\s+/g, " ").trim();
}

function messageFor(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  const v = el.validity;
  const label = labelOf(el);
  if (v.valueMissing) return label ? `${label} is required.` : "This is required.";
  if (v.typeMismatch) return el.type === "email" ? "Enter a valid e-mail address, like name@hospital.in." : "Enter a valid value.";
  if (v.patternMismatch) return el.title || "Check the format of this value.";
  if (v.tooShort) return `Use at least ${(el as HTMLInputElement).minLength} characters.`;
  const isDate = el.type === "date" || el.type === "datetime-local";
  const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); };
  if (v.rangeUnderflow) return isDate ? `${label || "The date"} cannot be before ${day((el as HTMLInputElement).min)}.` : `Must be ${(el as HTMLInputElement).min} or more.`;
  if (v.rangeOverflow) return isDate ? `${label || "The date"} cannot be after ${day((el as HTMLInputElement).max)}.` : `Must be ${(el as HTMLInputElement).max} or less.`;
  if (v.stepMismatch) return "Enter a whole number.";
  return el.validationMessage || "Check this value.";
}

function clear(el: Element) {
  el.removeAttribute("aria-invalid");
  const id = el.getAttribute("aria-describedby");
  if (id?.endsWith("-err")) {
    document.getElementById(id)?.remove();
    el.removeAttribute("aria-describedby");
  }
}

export function installInlineValidation() {
  let focusTimer: number | undefined;
  document.addEventListener(
    "invalid",
    (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (!(el instanceof HTMLElement) || !el.closest("form")) return;
      e.preventDefault(); // no browser bubble
      clear(el);
      const id = `${el.id || Math.random().toString(36).slice(2)}-err`;
      const p = document.createElement("p");
      p.id = id;
      p.setAttribute(ATTR, "");
      p.setAttribute("role", "alert");
      p.className = "mt-1 text-xs text-danger";
      p.textContent = messageFor(el);
      // after the control, or after its wrapper when the control sits in a bordered box with a suffix
      const host = el.parentElement && el.parentElement.classList.contains("relative") ? el.parentElement : el;
      host.after(p);
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", id);
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        // the first mistake in the form (in page order) gets the cursor
        const first = el.closest("form")?.querySelector<HTMLElement>("[aria-invalid=true]");
        first?.focus();
      }, 0);
    },
    true,
  );
  const fix = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLElement && el.getAttribute("aria-invalid") === "true" && "validity" in el && (el as HTMLInputElement).validity.valid) clear(el);
  };
  document.addEventListener("input", fix, true);
  document.addEventListener("change", fix, true);
}
