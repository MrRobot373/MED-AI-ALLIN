// Central Prescription & Medication Store for GMS Clinical AI

export const DEPARTMENT_MEDICATION_PRESETS = {
  radiology: [
    {
      name: 'Amoxicillin-Clavulanate',
      dosage: '625 mg',
      frequency: 'Oral • Twice daily (BID)',
      duration: '7 days',
      instructions: 'Take after meals. Complete full antibiotic course.',
    },
    {
      name: 'Salbutamol Inhaler',
      dosage: '100 mcg (2 puffs)',
      frequency: 'Inhalation • As needed (PRN)',
      duration: '14 days',
      instructions: 'Inhale 2 puffs every 4-6 hours for acute dyspnea or wheezing.',
    },
    {
      name: 'Paracetamol',
      dosage: '650 mg',
      frequency: 'Oral • Three times daily (TID)',
      duration: '5 days',
      instructions: 'Take as needed for chest wall discomfort or fever.',
    },
    {
      name: 'Prednisolone',
      dosage: '20 mg',
      frequency: 'Oral • Once daily (OD - Morning)',
      duration: '5 days',
      instructions: 'Take in the morning with food. Taper as directed.',
    },
    {
      name: 'Azithromycin',
      dosage: '500 mg',
      frequency: 'Oral • Once daily (OD)',
      duration: '3 days',
      instructions: 'Take 1 hour before or 2 hours after meals.',
    },
  ],
  dermatology: [
    {
      name: 'Hydrocortisone 1% Cream',
      dosage: 'Topical application',
      frequency: 'Topical • Twice daily (BID)',
      duration: '10 days',
      instructions: 'Apply thin layer to affected lesion area after gentle cleansing.',
    },
    {
      name: 'Cetirizine',
      dosage: '10 mg',
      frequency: 'Oral • Once daily (OD - Night)',
      duration: '14 days',
      instructions: 'Take at bedtime for pruritus management.',
    },
    {
      name: 'Fusidic Acid 2% Ointment',
      dosage: 'Topical application',
      frequency: 'Topical • Three times daily (TID)',
      duration: '7 days',
      instructions: 'Apply topically to lesion margin.',
    },
    {
      name: 'Doxycycline',
      dosage: '100 mg',
      frequency: 'Oral • Once daily (OD)',
      duration: '30 days',
      instructions: 'Take with full glass of water. Do not lie down for 30 minutes.',
    },
  ],
  ophthalmology: [
    {
      name: 'Moxifloxacin 0.5% Eye Drops',
      dosage: '1 drop in affected eye',
      frequency: 'Ophthalmic • Four times daily (QID)',
      duration: '7 days',
      instructions: 'Instill into conjunctival sac. Avoid touching dropper tip to eye.',
    },
    {
      name: 'Carboxymethylcellulose 0.5%',
      dosage: '1-2 drops',
      frequency: 'Ophthalmic • Four times daily (QID)',
      duration: '30 days',
      instructions: 'Lubricating artificial tears for retinal and corneal hydration.',
    },
    {
      name: 'Timolol 0.5% Drops',
      dosage: '1 drop',
      frequency: 'Ophthalmic • Twice daily (BID)',
      duration: 'Ongoing review',
      instructions: 'For intraocular pressure maintenance in diabetic retinopathy screening.',
    },
  ],
  histopathology: [
    {
      name: 'Cefuroxime Axetil',
      dosage: '500 mg',
      frequency: 'Oral • Twice daily (BID)',
      duration: '7 days',
      instructions: 'Post-biopsy prophylactic antibiotic coverage. Take with meals.',
    },
    {
      name: 'Ibuprofen',
      dosage: '400 mg',
      frequency: 'Oral • Three times daily (TID)',
      duration: '3 days',
      instructions: 'Take strictly with food for post-procedural pain relief.',
    },
    {
      name: 'Povidone-Iodine 10% Solution',
      dosage: 'Topical application',
      frequency: 'Topical • Twice daily (BID)',
      duration: '5 days',
      instructions: 'Clean suture margin gently twice daily before sterile redressing.',
    },
  ],
};

const API_BASE = 'http://127.0.0.1:8001';

// Clear all local prescription cache for a patient
export function clearPatientPrescriptions(patientId) {
  if (!patientId) return;
  try {
    localStorage.removeItem(`medai_prescriptions_${patientId}`);
  } catch (_) {}
}

// Retrieve prescriptions for patient (Synchronous cached read)
export function getPatientPrescriptions(patientId) {
  if (!patientId) return [];
  try {
    const raw = localStorage.getItem(`medai_prescriptions_${patientId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Fetch prescriptions from SQLite database with local cache synchronization
export async function fetchPatientPrescriptions(patientId, token = null) {
  if (!patientId) return [];
  try {
    const res = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patientId)}/prescriptions`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        localStorage.setItem(`medai_prescriptions_${patientId}`, JSON.stringify(data));
        return data;
      }
    }
  } catch (err) {
    console.warn(`Could not fetch prescriptions from SQLite backend for ${patientId}:`, err);
  }
  return getPatientPrescriptions(patientId);
}

// Add a medication directly to patient's SQLite database record
export async function apiAddPatientMedication(patientId, medicationData, token = null) {
  if (!patientId || !medicationData) return null;
  try {
    const res = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patientId)}/medications`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        name: medicationData.name,
        dosage: medicationData.dosage || 'Standard',
        frequency: medicationData.frequency || 'Oral • Twice daily (BID)',
        duration: medicationData.duration || '5 days',
        instructions: medicationData.instructions || 'Take after meals',
        timesPerDay: medicationData.timesPerDay || '2 times a day',
        mealTiming: medicationData.mealTiming || 'After eating',
        route: medicationData.route || 'Oral',
        specialty: medicationData.specialty || null,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.prescription) {
        savePatientPrescription(patientId, data.prescription);
        return data;
      }
    }
  } catch (err) {
    console.warn('Backend SQLite add medication error:', err);
  }

  // Fallback for offline mode: append locally
  const current = getPatientPrescriptions(patientId);
  const medItem = {
    id: `med-${Date.now()}`,
    ...medicationData,
  };
  let updatedRx;
  if (current.length > 0) {
    const first = current[0];
    updatedRx = {
      ...first,
      medications: [...(first.medications || []), medItem],
    };
  } else {
    updatedRx = {
      id: `RX-${Date.now().toString().slice(-6)}`,
      patientId,
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      doctorName: 'Attending Clinician',
      medications: [medItem],
      status: 'COMPLETED',
    };
  }
  savePatientPrescription(patientId, updatedRx);
  return { status: 'success', medication: medItem, prescription: updatedRx };
}

// Delete a medication from patient's SQLite database record
export async function apiDeletePatientMedication(patientId, medId, token = null) {
  if (!patientId || !medId) return false;
  try {
    const res = await fetch(`${API_BASE}/api/v1/patients/${encodeURIComponent(patientId)}/medications/${encodeURIComponent(medId)}`, {
      method: 'DELETE',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (res.ok) {
      // Also update local cache
      const current = getPatientPrescriptions(patientId);
      const updated = current.map((rx) => ({
        ...rx,
        medications: (rx.medications || []).filter(
          (m) => String(m.id) !== String(medId) && String(m.name) !== String(medId)
        ),
      }));
      localStorage.setItem(`medai_prescriptions_${patientId}`, JSON.stringify(updated));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('medai_prescription_updated', {
            detail: { patientId, prescription: updated[0] },
          })
        );
      }
      return true;
    }
  } catch (err) {
    console.warn('Backend SQLite delete medication error:', err);
  }

  // Fallback local update
  const current = getPatientPrescriptions(patientId);
  const updated = current.map((rx) => ({
    ...rx,
    medications: (rx.medications || []).filter(
      (m) => String(m.id) !== String(medId) && String(m.name) !== String(medId)
    ),
  }));
  localStorage.setItem(`medai_prescriptions_${patientId}`, JSON.stringify(updated));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('medai_prescription_updated', {
        detail: { patientId, prescription: updated[0] },
      })
    );
  }
  return true;
}

export function getActiveHospitalQueueKey(explicitHospitalId) {
  if (explicitHospitalId) {
    return `medai_today_scheduled_queue_${explicitHospitalId}`;
  }
  try {
    const raw = localStorage.getItem('medai_current_doctor');
    if (raw) {
      const doc = JSON.parse(raw);
      if (doc?.hospital_id) {
        return `medai_today_scheduled_queue_${doc.hospital_id}`;
      }
    }
  } catch (_) {}
  return 'medai_today_scheduled_queue';
}

// Save or append prescription for patient
export function savePatientPrescription(patientId, prescriptionData) {
  const resolvedPatientId = patientId || prescriptionData?.patientId;
  if (!resolvedPatientId || !prescriptionData) return null;
  try {
    const existing = getPatientPrescriptions(resolvedPatientId);
    const updated = [prescriptionData, ...existing.filter((p) => p.id !== prescriptionData.id)];
    localStorage.setItem(`medai_prescriptions_${resolvedPatientId}`, JSON.stringify(updated));

    // Also update today's scheduled dashboard queue strictly by patient ID (NO fuzzy name matching)
    try {
      const queueKey = getActiveHospitalQueueKey(prescriptionData?.hospital_id);
      const queueRaw = localStorage.getItem(queueKey);
      const queue = queueRaw ? JSON.parse(queueRaw) : [];
      const cleanTargetId = (resolvedPatientId || '').toLowerCase().trim();

      let matched = false;
      const updatedQueue = queue.map((p) => {
        const pId = (p.id || p.patientId || p.patient_id || '').toLowerCase().trim();
        const isMatch = cleanTargetId && pId && cleanTargetId === pId;

        if (isMatch) {
          matched = true;
          return {
            ...p,
            status: 'Completed',
            prescriptionReady: true,
            prescription: prescriptionData,
            findings: [
              'Prescription ready',
              'Diagnosis completed by doctor',
              ...(p.findings || []).filter(
                (f) => !f.includes('queue scheduled') && !f.includes('Awaiting doctor')
              ),
            ],
          };
        }
        return p;
      });

      // If not in today's queue yet and has valid prescription, add as completed diagnosed patient
      if (!matched && prescriptionData && prescriptionData.medications && prescriptionData.medications.length > 0) {
        let activeHospitalId = prescriptionData?.hospital_id;
        if (!activeHospitalId) {
          try {
            const rawDoc = localStorage.getItem('medai_current_doctor');
            if (rawDoc) activeHospitalId = JSON.parse(rawDoc)?.hospital_id;
          } catch (_) {}
        }

        updatedQueue.push({
          id: resolvedPatientId,
          patientId: resolvedPatientId,
          hospital_id: activeHospitalId,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          patientName: prescriptionData.patientName || 'Patient',
          age: prescriptionData.age ?? null,
          gender: prescriptionData.gender || '',
          department: prescriptionData.department || 'radiology',
          modality: prescriptionData.modality || 'Diagnostic Imaging',
          status: 'Completed',
          prescriptionReady: true,
          prescription: prescriptionData,
          doctorName: prescriptionData.doctorName || 'Attending Physician',
          findings: ['Prescription ready', 'Diagnosis completed by doctor'],
          avatarTone: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          reason: prescriptionData.clinicalIndication || 'Diagnostic clinical evaluation',
        });
      }

      localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
    } catch (_) {}

    // Dispatch global event for reactive UI updates across screens
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('medai_prescription_updated', {
          detail: { patientId: resolvedPatientId, prescription: prescriptionData },
        })
      );
    }

    return prescriptionData;
  } catch (err) {
    console.warn('Failed to save prescription locally:', err);
    return prescriptionData;
  }
}

// Mark prescription as printed by receptionist
export function markPrescriptionPrinted(prescriptionId) {
  if (!prescriptionId) return;
  try {
    const queueKey = getActiveHospitalQueueKey();
    const queueRaw = localStorage.getItem(queueKey);
    if (queueRaw) {
      const queue = JSON.parse(queueRaw);
      const updatedQueue = queue.map((p) => {
        if (p.prescription?.id === prescriptionId) {
          return {
            ...p,
            prescription: {
              ...p.prescription,
              printedAt: new Date().toISOString(),
              isPrinted: true,
            },
            findings: [
              'Prescription printed & handed to patient',
              ...(p.findings || []).filter((f) => !f.includes('Prescription ready')),
            ],
          };
        }
        return p;
      });
      localStorage.setItem(queueKey, JSON.stringify(updatedQueue));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('medai_prescription_printed', { detail: { prescriptionId } }));
      }
    }
  } catch (_) {}
}
