/**
 * Centralized Prescription Layout Store & Multi-Tenant Synchronization
 * Inspired by rxresu.me architectural store patterns.
 *
 * Manages:
 * 1. Multi-tenant API synchronization with backend endpoints.
 * 2. High-performance localStorage cache and offline fallbacks.
 * 3. Reactive layout broadcast events (medai_prescription_layout_updated).
 * 4. JSON export and import for layout portability across clinics.
 * 5. Hydrated test print payload generation.
 */

import { getTemplateById, MOCK_CLINICAL_SCENARIOS } from './templates/prescriptionTemplatesCatalog.js';

const API_BASE = 'http://127.0.0.1:8001';
export const LAYOUT_STORAGE_KEY_PREFIX = 'medai_rx_layout_';
export const LAYOUT_UPDATED_EVENT = 'medai_prescription_layout_updated';

/**
 * Builds the scoped storage key for a facility.
 */
function getStorageKey(hospitalId) {
  return `${LAYOUT_STORAGE_KEY_PREFIX}${hospitalId || 'default'}`;
}

/**
 * Retrieves the cached layout from localStorage, falling back to 'apollo-standard'.
 */
export function getStoredLayout(hospitalId) {
  try {
    const key = getStorageKey(hospitalId);
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Guard against nested wrapper object in localStorage
      const candidate = parsed?.layout && parsed.layout.paper ? parsed.layout : parsed;
      if (candidate && typeof candidate === 'object' && candidate.paper) {
        return candidate;
      }
    }
  } catch (err) {
    console.warn('[PrescriptionLayoutStore] Error reading local storage:', err);
  }
  return getTemplateById('apollo-standard');
}

/**
 * Stores layout into localStorage and broadcasts synchronization event.
 */
export function setStoredLayout(hospitalId, layout) {
  try {
    const cleanLayout = layout?.layout && layout.layout.paper ? layout.layout : layout;
    const key = getStorageKey(hospitalId);
    localStorage.setItem(key, JSON.stringify(cleanLayout));
    broadcastLayoutUpdate(hospitalId, cleanLayout);
  } catch (err) {
    console.error('[PrescriptionLayoutStore] Error saving to local storage:', err);
  }
}

/**
 * Dispatches a window custom event to notify all active print modals and preview components.
 */
export function broadcastLayoutUpdate(hospitalId, layout) {
  if (typeof window !== 'undefined') {
    const cleanLayout = layout?.layout && layout.layout.paper ? layout.layout : layout;
    window.dispatchEvent(
      new CustomEvent(LAYOUT_UPDATED_EVENT, {
        detail: { hospitalId, layout: cleanLayout, timestamp: Date.now() },
      })
    );
  }
}

/**
 * Same as fetchHospitalLayout, plus whether the object came from the server.
 */
export async function fetchHospitalLayoutMeta(hospitalId, token, isSuperadmin = false) {
  const cached = getStoredLayout(hospitalId);

  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const targetUrl = isSuperadmin && hospitalId
      ? `${API_BASE}/api/v1/superadmin/hospitals/${encodeURIComponent(hospitalId)}/prescription-layout`
      : `${API_BASE}/api/v1/hospital/prescription-layout${hospitalId ? `?hospital_id=${encodeURIComponent(hospitalId)}` : ''}`;

    let res = await fetch(targetUrl, { headers });

    // Fallback to admin route if general route returns 404
    if (!res.ok && res.status === 404 && !isSuperadmin) {
      res = await fetch(`${API_BASE}/api/v1/admin/hospital/prescription-layout`, { headers });
    }

    if (res.ok) {
      const data = await res.json();
      if (data && data.layout) {
        const cleanLayout = data.layout?.paper ? data.layout : (data.layout?.layout || data.layout);
        setStoredLayout(hospitalId, cleanLayout);
        return { layout: cleanLayout, remote: true };
      }
    }
  } catch (err) {
    console.warn('[PrescriptionLayoutStore] Remote fetch failed, using local fallback:', err);
  }

  return { layout: cached, remote: false };
}

/**
 * Fetches the active prescription layout from backend API with local cache fallback.
 * Returns the layout object directly to guarantee callers never receive an unboxed wrapper.
 */
export async function fetchHospitalLayout(hospitalId, token, isSuperadmin = false) {
  const result = await fetchHospitalLayoutMeta(hospitalId, token, isSuperadmin);
  return result.layout;
}

/**
 * Saves and publishes the prescription layout to backend API & updates local cache.
 * Accepts arguments in either order: (layout, hospitalId) or (hospitalId, layout).
 */
export async function saveHospitalLayout(firstArg, secondArg, token, isSuperadmin = false) {
  let layout = firstArg;
  let hospitalId = secondArg;

  // Polymorphic argument order safeguard: handle (hospitalId, layout)
  if (typeof firstArg === 'string' && typeof secondArg === 'object') {
    hospitalId = firstArg;
    layout = secondArg;
  }

  // Unbox nested wrapper if passed
  if (layout && layout.layout && layout.layout.paper) {
    layout = layout.layout;
  }

  if (!layout || typeof layout !== 'object' || !layout.paper) {
    console.error('[PrescriptionLayoutStore] saveHospitalLayout received invalid schema:', layout);
    throw new Error('Invalid prescription layout schema.');
  }

  // 1. Immediately cache locally
  setStoredLayout(hospitalId, layout);

  // 2. Persist to backend
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const url = isSuperadmin && hospitalId
      ? `${API_BASE}/api/v1/superadmin/hospitals/${encodeURIComponent(hospitalId)}/prescription-layout`
      : `${API_BASE}/api/v1/admin/hospital/prescription-layout`;

    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ layout }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const detail = typeof errJson.detail === 'string' ? errJson.detail : '';
      const error = new Error(detail || `Server returned ${res.status} error.`);
      error.isServer = true;
      throw error;
    }

    const data = await res.json();
    const savedLayout = data.layout?.paper ? data.layout : (data.layout?.layout || layout);
    setStoredLayout(hospitalId, savedLayout);
    return {
      success: true,
      remote: true,
      layout: savedLayout,
      hospitalId: data.hospital_id || hospitalId,
    };
  } catch (err) {
    if (err?.isServer) throw err;
    console.warn('[PrescriptionLayoutStore] Remote save error, cached locally:', err);
    return {
      success: true,
      remote: false,
      layout,
      hospitalId: hospitalId || 'default',
      offlineNotice: 'Saved on this computer only. The hospital network did not receive this layout.',
    };
  }
}

const FONT_SIZE_PATTERN = /^\d+(\.\d+)?pt$/;

export function safeFontSize(value) {
  return FONT_SIZE_PATTERN.test(String(value || '').trim()) ? String(value).trim() : '11pt';
}

/**
 * Tailwind size utilities override an inherited font-size.
 * This keeps body copy on the sheet at the size the admin chose.
 */
export function rxBodyFontCss(scope, fontSize) {
  const size = safeFontSize(fontSize);
  return `
    ${scope} { font-size: ${size}; }
    ${scope} :where(.text-xs, .text-sm, .text-base, [class*="text-["]) {
      font-size: 1em !important;
    }
    ${scope} h3 { font-size: 0.95em !important; }
    ${scope} h1 { font-size: 1.25em !important; }
    ${scope} .font-black { font-size: 1.6em !important; }
  `;
}

/**
 * Resets the hospital's prescription layout back to Apollo Standard default.
 */
export async function resetHospitalLayout(hospitalId, token, isSuperadmin = false) {
  const defaultLayout = getTemplateById('apollo-standard');

  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const url = isSuperadmin && hospitalId
      ? `${API_BASE}/api/v1/superadmin/hospitals/${encodeURIComponent(hospitalId)}/prescription-layout/reset`
      : `${API_BASE}/api/v1/admin/hospital/prescription-layout/reset`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
    });

    if (res.ok) {
      const data = await res.json();
      const resolved = data.layout?.paper ? data.layout : (data.layout?.layout || defaultLayout);
      setStoredLayout(hospitalId, resolved);
      return { success: true, remote: true, layout: resolved };
    }
  } catch (err) {
    console.warn('[PrescriptionLayoutStore] Remote reset error, applying local reset:', err);
  }

  setStoredLayout(hospitalId, defaultLayout);
  return {
    success: true,
    remote: false,
    layout: defaultLayout,
    offlineNotice: 'Reset on this computer only. The hospital network still has the previous layout.',
  };
}

/**
 * Fetches hydrated test print mock data from backend or local catalog scenario.
 */
export async function fetchTestPrintPayload(layout, token, scenarioKey = 'internal_medicine') {
  try {
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const res = await fetch(`${API_BASE}/api/v1/admin/hospital/prescription-layout/test-print`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ layout }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data && data.mock_data) {
        return {
          layout: data.layout || layout,
          mockData: data.mock_data,
        };
      }
    }
  } catch (_) {}

  // Local fallback mock payload
  const scenario = MOCK_CLINICAL_SCENARIOS[scenarioKey] || MOCK_CLINICAL_SCENARIOS.internal_medicine;
  return {
    layout,
    mockData: {
      hospital: {
        name: 'Life Care Medico Hospital',
        tagline: layout?.header?.customTagline || 'Center for Diagnostic Medicine & Clinical AI',
        accreditation: layout?.header?.customAccreditation || 'NABH & ISO-9001 Accredited Healthcare Facility',
        helpline: layout?.header?.customHelpline || '+1 (555) 019-2000',
        email: 'outpatient@lifecare.org',
        address: '742 Healthcare Boulevard, Medical District, Suite 400',
      },
      doctor: {
        full_name: 'Dr. Robert Chen, MD',
        specialty: 'Internal Medicine & Diagnostics',
        department: 'General OPD',
        license_number: 'SMC-2018-84920',
        room: 'Room 104 - OPD',
      },
      patient: scenario.patient,
      visit: scenario.visit,
    },
  };
}

/**
 * Exports a prescription layout schema to a formatted downloadable JSON file.
 */
export function exportLayoutToJson(layout, hospitalName = 'Hospital') {
  if (!layout) return;

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    system: 'MedicalAI Prescription Layout Studio',
    hospitalName,
    layout,
  };

  const jsonStr = JSON.stringify(exportPayload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const cleanName = (hospitalName || 'hospital')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const link = document.createElement('a');
  link.href = url;
  link.download = `prescription-layout-${cleanName}-${Date.now()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Validates and imports a layout schema from a client-uploaded JSON file.
 */
export function importLayoutFromJson(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      return reject(new Error('No file provided.'));
    }

    if (file.name && !file.name.endsWith('.json') && file.type && file.type !== 'application/json') {
      return reject(new Error('File must be a valid .json file.'));
    }

    // Node or modern browser file.text() fallback
    if (typeof FileReader === 'undefined' && typeof file.text === 'function') {
      file.text()
        .then((text) => {
          try {
            const parsed = JSON.parse(text);
            const candidate = parsed.layout ? parsed.layout : parsed;
            if (!candidate || typeof candidate !== 'object') {
              throw new Error('Invalid JSON structure: Root must be a layout object.');
            }
            if (!candidate.paper || !candidate.header || !Array.isArray(candidate.sections)) {
              throw new Error('Malformed prescription schema: Missing paper, header, or sections.');
            }
            resolve(candidate);
          } catch (err) {
            reject(new Error(`Failed to parse layout file: ${err.message}`));
          }
        })
        .catch(reject);
      return;
    }

    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const text = e.target?.result;
        if (!text) throw new Error('File content is empty.');

        const parsed = JSON.parse(text);

        // Support both direct layout schema or wrapper payload
        const candidate = parsed.layout ? parsed.layout : parsed;

        if (!candidate || typeof candidate !== 'object') {
          throw new Error('Invalid JSON structure: Root must be a layout object.');
        }

        if (!candidate.paper || !candidate.header || !Array.isArray(candidate.sections)) {
          throw new Error('Malformed prescription schema: Missing paper, header, or sections.');
        }

        resolve(candidate);
      } catch (err) {
        reject(new Error(`Failed to parse layout file: ${err.message}`));
      }
    };

    reader.onerror = () => reject(new Error('Failed to read the file.'));
    reader.readAsText(file);
  });
}
