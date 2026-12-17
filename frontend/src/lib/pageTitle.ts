import { useEffect } from "react";

/** The browser tab says where you are ("Rohit Verma · Orders · MED-AI"), so several open tabs can be told apart. */
let base = "MED-AI";
let fallback: string | null = null; // from the address (the app shell)
let specific: string | null = null; // from the screen itself (a patient's name, a settings section)

function apply() {
  document.title = [specific ?? fallback, base].filter(Boolean).join(" · ");
}

export function setBaseTitle(name?: string | null) {
  base = name || "MED-AI";
  apply();
}

/** The generic title for an address; the screen's own title wins when it sets one. */
export function useDefaultTitle(title: string | null) {
  useEffect(() => {
    fallback = title;
    apply();
  }, [title]);
}

/** A screen's own title, e.g. the patient's name. Cleared when the screen goes away. */
export function usePageTitle(title?: string | null) {
  useEffect(() => {
    specific = title || null;
    apply();
    return () => {
      specific = null;
      apply();
    };
  }, [title]);
}
