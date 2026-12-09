/**
 * Curated Prescription Templates Catalog & Mock Clinical Scenarios
 * Inspired by rxresu.me architectural patterns.
 *
 * Provides medical stationery layouts measured to their paper size:
 * 1. Apollo Standard: A4 hospital letterhead with margins and columns that stay inside 210 × 297 mm.
 * 2. Mayo Clinical: A4 serif consult sheet. Generic names stay in the table without spilling past the margins.
 * 3. Pre-Printed Letterhead: A4 with a single 40 mm top clearance for physical stationery.
 * 4. A5 Express Clinic: 148 × 210 mm slip, 9 pt type, and a short medication table.
 * 5. Pediatric Care: A4 child sheet with allergy and weight lines inside the page.
 * 6. Letter Consult: US Letter (8.5 × 11 in) with half-inch margins and a shorter page budget.
 */

export const PRESCRIPTION_TEMPLATES = [
  {
    id: 'apollo-standard',
    name: 'Apollo Standard',
    badge: 'Hospital Standard',
    description: 'Balanced full-width hospital letterhead, digital logo, accreditation, complete Rx table, and verified doctor seal.',
    category: 'multi-specialty',
    arrangement: 'Stacked down the page',
    spacing: { sectionGap: '5.5mm' },
    recommendedFor: 'Tertiary hospitals, multispecialty clinics, and standard laser printers on plain A4 paper.',
    paper: {
      size: 'A4',
      orientation: 'portrait',
      margins: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' },
    },
    header: {
      mode: 'digital',
      preprintedTopOffset: '45mm',
      showLogo: true,
      logoPosition: 'left',
      logoSize: 'medium',
      showTagline: true,
      showAccreditation: true,
      showContactInfo: true,
      customTagline: 'Center for Diagnostic Medicine & Clinical AI',
      customAccreditation: 'NABH & ISO-9001 Accredited Healthcare Facility',
      customHelpline: '+1 (555) 019-2000',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'full', title: 'Patient Information', showVitals: true, showAllergies: true },
      { id: 'physician', visible: true, align: 'full', title: 'Attending Physician', showLicense: true, showDegree: true },
      { id: 'impression', visible: true, align: 'full', title: 'Clinical Impression & Diagnosis' },
      { id: 'medications', visible: true, align: 'full', title: 'Medications (℞)' },
      { id: 'investigations', visible: false, align: 'full', title: 'Recommended Diagnostic Tests' },
      { id: 'advice', visible: true, align: 'full', title: 'General Advice & Dietary Precautions' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Sign-Off & Attestation' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: true,
      showGenericName: false,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: true,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '10.5pt',
      accentColor: '#1D3463',
      customCss: '',
    },
  },
  {
    id: 'mayo-clinical',
    name: 'Mayo Clinical',
    badge: 'Minimalist Academic',
    description: 'Quiet, distraction-free clinical layout with editorial typography, narrative diagnostic emphasis, and clean divider rules.',
    category: 'academic-inpatient',
    arrangement: 'Patient and doctor share the top row',
    spacing: { sectionGap: '6mm' },
    recommendedFor: 'Consultants, academic medical centers, and complex internal medicine follow-ups.',
    paper: {
      size: 'A4',
      orientation: 'portrait',
      margins: { top: '14mm', bottom: '12mm', left: '14mm', right: '14mm' },
    },
    header: {
      mode: 'digital',
      preprintedTopOffset: '45mm',
      showLogo: true,
      logoPosition: 'left',
      logoSize: 'small',
      showTagline: true,
      showAccreditation: false,
      showContactInfo: true,
      customTagline: 'Academic Health Sciences Center • Clinical Outpatient Service',
      customAccreditation: 'JCI Accredited',
      customHelpline: '+1 (555) 018-4400',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'left', title: 'Patient Profile', showVitals: true, showAllergies: true },
      { id: 'physician', visible: true, align: 'right', title: 'Consultant Clinician', showLicense: true, showDegree: true },
      { id: 'impression', visible: true, align: 'full', title: 'Diagnostic Assessment' },
      { id: 'medications', visible: true, align: 'full', title: 'Prescribed Regimen (℞)' },
      { id: 'investigations', visible: false, align: 'full', title: 'Laboratory & Diagnostic Orders' },
      { id: 'advice', visible: true, align: 'full', title: 'Clinical Instructions & Lifestyle' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Physician Signature' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: true,
      showGenericName: true,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: false,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Merriweather, Georgia, serif',
      fontSize: '10.5pt',
      accentColor: '#1E40AF',
      customCss: '',
    },
  },
  {
    id: 'preprinted-letterhead',
    name: 'Pre-Printed Letterhead',
    badge: 'Stationery Friendly',
    description: 'Suppresses digital header and footer with a calibrated millimeter top margin, aligning text perfectly with pre-printed physical paper.',
    category: 'preprinted',
    arrangement: 'Diagnosis sits beside the doctor',
    spacing: { sectionGap: '5mm' },
    recommendedFor: 'Clinics feeding embossed, physical hospital stationery or colored header pads into clinic printers.',
    paper: {
      size: 'A4',
      orientation: 'portrait',
      margins: { top: '40mm', bottom: '12mm', left: '14mm', right: '14mm' },
    },
    header: {
      mode: 'preprinted',
      preprintedTopOffset: '40mm',
      showLogo: false,
      logoPosition: 'left',
      logoSize: 'medium',
      showTagline: false,
      showAccreditation: false,
      showContactInfo: false,
      customTagline: '',
      customAccreditation: '',
      customHelpline: '',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'full', title: 'Patient Details', showVitals: true, showAllergies: true },
      { id: 'impression', visible: true, align: 'left', title: 'Impression' },
      { id: 'physician', visible: true, align: 'right', title: 'Consulting Physician', showLicense: true, showDegree: true },
      { id: 'medications', visible: true, align: 'full', title: 'Rx' },
      { id: 'investigations', visible: false, align: 'full', title: 'Investigations' },
      { id: 'advice', visible: true, align: 'full', title: 'Advice' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Signature' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: true,
      showGenericName: false,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: true,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '10.5pt',
      accentColor: '#0F766E',
      customCss: '',
    },
  },
  {
    id: 'a5-express',
    name: 'A5 Express Clinic',
    badge: 'High Density (A5)',
    description: 'Ultra-compact half-page slip engineered for high-volume outpatient departments, walk-in clinics, and quick dispensary fulfillment.',
    category: 'compact',
    arrangement: 'Single column, kept short for A5',
    spacing: { sectionGap: '2.5mm' },
    recommendedFor: 'OPD consults, urgent walk-ins, minor ailments, and A5 thermal or compact laser tray printers.',
    paper: {
      size: 'A5',
      orientation: 'portrait',
      margins: { top: '6mm', bottom: '6mm', left: '6mm', right: '6mm' },
    },
    header: {
      mode: 'digital',
      preprintedTopOffset: '30mm',
      showLogo: true,
      logoPosition: 'left',
      logoSize: 'small',
      showTagline: false,
      showAccreditation: false,
      showContactInfo: true,
      customTagline: 'Express Outpatient Clinic',
      customAccreditation: 'NABH Daycare Certified',
      customHelpline: '+1 (555) 019-3322',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'full', title: 'Patient', showVitals: true, showAllergies: true },
      { id: 'physician', visible: true, align: 'full', title: 'Doctor', showLicense: true, showDegree: false },
      { id: 'impression', visible: true, align: 'full', title: 'Diagnosis' },
      { id: 'medications', visible: true, align: 'full', title: '℞ Medications' },
      { id: 'investigations', visible: false, align: 'full', title: 'Tests' },
      { id: 'advice', visible: true, align: 'full', title: 'Advice & Follow-Up' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Doctor Sign' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: false,
      showGenericName: false,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: false,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '9pt',
      accentColor: '#334155',
      customCss: '',
    },
  },
  {
    id: 'pediatric-care',
    name: 'Pediatric Care',
    badge: 'Child & Vitals Focus',
    description: 'Features a dedicated child weight and growth tracker bar, high-visibility allergy warning banner, and weight-adjusted dosage notes.',
    category: 'specialty',
    arrangement: 'Pediatrician sits beside the impression',
    spacing: { sectionGap: '5.5mm' },
    recommendedFor: 'Pediatric clinics, neonatal care units, and family medicine facilities.',
    paper: {
      size: 'A4',
      orientation: 'portrait',
      margins: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' },
    },
    header: {
      mode: 'digital',
      preprintedTopOffset: '40mm',
      showLogo: true,
      logoPosition: 'left',
      logoSize: 'medium',
      showTagline: true,
      showAccreditation: true,
      showContactInfo: true,
      customTagline: 'Center for Child Health, Growth & Pediatric Care',
      customAccreditation: 'IAP & NABH Accredited Pediatric Center',
      customHelpline: '+1 (555) 019-KIDS',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'full', title: 'Patient & Growth Vitals', showVitals: true, showAllergies: true },
      { id: 'physician', visible: true, align: 'left', title: 'Pediatrician', showLicense: true, showDegree: true },
      { id: 'impression', visible: true, align: 'right', title: 'Pediatric Clinical Impression' },
      { id: 'medications', visible: true, align: 'full', title: 'Child Dosages & Syrups (℞)' },
      { id: 'investigations', visible: false, align: 'full', title: 'Diagnostic Tests' },
      { id: 'advice', visible: true, align: 'full', title: 'Parental Guidance & Red Flags' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Pediatrician Sign-Off' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: true,
      showGenericName: true,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: true,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '10.5pt',
      accentColor: '#059669',
      customCss: '',
    },
  },
  {
    id: 'letter-consult',
    name: 'Letter Consult',
    badge: 'US Letter',
    description: 'Half-inch margins on US Letter. Header, medicines, advice, and signature stay inside 8.5 × 11 in.',
    category: 'consult',
    arrangement: 'Advice and tests share the lower row',
    spacing: { sectionGap: '5mm' },
    recommendedFor: 'Clinics that print on US Letter paper instead of A4.',
    paper: {
      size: 'Letter',
      orientation: 'portrait',
      margins: { top: '12.7mm', bottom: '12.7mm', left: '12.7mm', right: '12.7mm' },
    },
    header: {
      mode: 'digital',
      preprintedTopOffset: '40mm',
      showLogo: true,
      logoPosition: 'left',
      logoSize: 'small',
      showTagline: true,
      showAccreditation: false,
      showContactInfo: true,
      customTagline: 'Outpatient consult on plain Letter paper',
      customAccreditation: '',
      customHelpline: '+1 (555) 014-1100',
    },
    sections: [
      { id: 'demographics', visible: true, align: 'left', title: 'Patient', showVitals: true, showAllergies: true },
      { id: 'physician', visible: true, align: 'right', title: 'Physician', showLicense: true, showDegree: true },
      { id: 'impression', visible: true, align: 'full', title: 'Assessment' },
      { id: 'medications', visible: true, align: 'full', title: 'Medications (℞)' },
      { id: 'advice', visible: true, align: 'left', title: 'Advice and follow-up' },
      { id: 'investigations', visible: true, align: 'right', title: 'Tests' },
      { id: 'footer_signatures', visible: true, align: 'full', title: 'Signature' },
    ],
    medicationTable: {
      showIndex: true,
      showDosage: true,
      showFrequency: true,
      showDuration: true,
      showMealTiming: false,
      showInstructions: true,
      showGenericName: false,
      density: 'compact',
    },
    footer: {
      showCdsDisclaimer: false,
      customCdsText: '',
      showPharmacyNote: false,
      showDigitalSignature: true,
      showDoctorStampBox: false,
      showQrVerification: false,
    },
    styling: {
      fontFamily: 'Inter, sans-serif',
      fontSize: '10.5pt',
      accentColor: '#1D3463',
      customCss: '',
    },
  },
];

/**
 * Curated Mock Clinical Scenarios for Live Studio Artboard Testing
 */
export const MOCK_CLINICAL_SCENARIOS = {
  internal_medicine: {
    id: 'internal_medicine',
    name: 'Adult Internal Medicine (Respiratory & Fever)',
    patient: {
      patient_id: 'PT-ADULT-8921',
      full_name: 'Sarah Connor',
      age: 38,
      gender: 'Female',
      blood_group: 'B+',
      contact_phone: '+1 (555) 019-4821',
      allergies: ['Penicillin (Severe Angioedema)', 'Sulfa Drugs'],
      vitals: {
        blood_pressure: '122/82 mmHg',
        pulse: '76 bpm',
        temperature: '99.1 °F',
        spo2: '98%',
        weight: '62 kg',
      },
    },
    visit: {
      rx_number: 'RX-2026-94821',
      date: new Date().toISOString().split('T')[0],
      diagnosis: 'Acute Upper Respiratory Tract Infection with Mild Bronchospasm. Seasonal viral prodrome.',
      next_visit: '5 days (or sooner if shortness of breath worsens)',
      advice: [
        'Warm saline gargles 3 times daily for throat discomfort.',
        'Steam inhalation twice daily before sleep.',
        'Maintain oral hydration with warm broths and electrolytes (2.5L/day).',
        'Avoid cold drinks, direct air conditioner draft, and dust exposure.',
      ],
      medications: [
        {
          name: 'Azithromycin (Zithromax 500mg)',
          generic_name: 'Azithromycin Dihydrate',
          dosage: '500 mg',
          frequency: 'Once daily (1-0-0)',
          duration: '3 Days',
          meal_timing: '1 hour before food',
          instructions: 'Take at the same time each morning. Avoid antacids within 2 hours.',
        },
        {
          name: 'Levocetirizine + Montelukast',
          generic_name: 'Levocetirizine (5mg) + Montelukast (10mg)',
          dosage: '1 Tablet',
          frequency: 'Once daily (0-0-1)',
          duration: '5 Days',
          meal_timing: 'At bedtime after meals',
          instructions: 'May cause mild drowsiness. Avoid alcohol and night driving.',
        },
        {
          name: 'Paracetamol (Dolo 650mg)',
          generic_name: 'Acetaminophen / Paracetamol',
          dosage: '650 mg',
          frequency: 'As needed (SOS, Max 3/day)',
          duration: '3 Days',
          meal_timing: 'After meals',
          instructions: 'Take only if oral temperature > 100°F or body ache.',
        },
      ],
      investigations: [
        'Complete Blood Count (CBC) with Differential',
        'Chest X-Ray PA View (if persistent productive cough > 5 days)',
      ],
    },
  },
  pediatrics: {
    id: 'pediatrics',
    name: 'Pediatric Clinic (Child Bronchitis & Wheeze)',
    patient: {
      patient_id: 'PT-PED-4412',
      full_name: 'Leo Matthews',
      age: 4,
      gender: 'Male',
      blood_group: 'O+',
      contact_phone: '+1 (555) 019-3382',
      allergies: ['Peanuts (Severe)', 'Amoxicillin (Skin Rash)'],
      vitals: {
        blood_pressure: '98/64 mmHg',
        pulse: '104 bpm',
        temperature: '100.4 °F',
        spo2: '96%',
        weight: '16.5 kg',
      },
    },
    visit: {
      rx_number: 'RX-PED-11029',
      date: new Date().toISOString().split('T')[0],
      diagnosis: 'Acute Viral Bronchiolitis with Reactive Airway Wheeze (Weight: 16.5 kg).',
      next_visit: '3 days for chest auscultation review',
      advice: [
        'Use pediatric spacer mask device for MDI inhaler puff delivery.',
        'Encourage small, frequent sips of warm fluids and clear soups.',
        'Monitor for signs of respiratory distress: chest indrawing, nasal flaring, grunting.',
        'Keep child in an upright posture during coughing episodes.',
      ],
      medications: [
        {
          name: 'Levolin Inhaler (Levosalbutamol 50mcg)',
          generic_name: 'Levosalbutamol Inhalation Aerosol',
          dosage: '2 Puffs via Spacer',
          frequency: 'Three times daily (TID)',
          duration: '5 Days',
          meal_timing: 'Independent of meals',
          instructions: 'Use baby mask spacer. Rinse mouth with water after inhalation.',
        },
        {
          name: 'Syrup Cefpodoxime Proxetil (50mg/5mL)',
          generic_name: 'Cefpodoxime Oral Suspension',
          dosage: '5 mL (8mg/kg/day)',
          frequency: 'Twice daily (1-0-1)',
          duration: '5 Days',
          meal_timing: 'With or after food',
          instructions: 'Reconstitute with boiled and cooled water. Shake bottle well.',
        },
        {
          name: 'Syrup Paracetamol (250mg/5mL)',
          generic_name: 'Acetaminophen Pediatric Suspension',
          dosage: '5 mL (15mg/kg/dose)',
          frequency: 'Every 6 hours if fever > 100°F',
          duration: '3 Days',
          meal_timing: 'After food',
          instructions: 'Use accurate measuring syringe. Do not exceed 4 doses in 24 hours.',
        },
      ],
      investigations: [],
    },
  },
  cardiology: {
    id: 'cardiology',
    name: 'Cardiology & Hypertension Follow-Up',
    patient: {
      patient_id: 'PT-CARDIO-7701',
      full_name: 'Arthur Pendelton',
      age: 62,
      gender: 'Male',
      blood_group: 'A+',
      contact_phone: '+1 (555) 018-9920',
      allergies: ['Aspirin (GI intolerance)'],
      vitals: {
        blood_pressure: '142/88 mmHg',
        pulse: '68 bpm',
        temperature: '98.4 °F',
        spo2: '98%',
        weight: '78 kg',
      },
    },
    visit: {
      rx_number: 'RX-CARD-38491',
      date: new Date().toISOString().split('T')[0],
      diagnosis: 'Essential Hypertension (Stage 1), Stable Post-PCI (2024), Dyslipidemia.',
      next_visit: '30 days for BP log review and lipid panel',
      advice: [
        'Strict dietary sodium restriction (< 2g dietary salt per day).',
        'Daily 30-minute moderate aerobic walking; avoid heavy isometric strain.',
        'Maintain daily morning home BP log before taking medication.',
        'Avoid OTC NSAID painkillers (e.g. Ibuprofen); use Paracetamol if needed.',
      ],
      medications: [
        {
          name: 'Telmisartan (Micardis 40mg)',
          generic_name: 'Telmisartan Angiotensin II Receptor Blocker',
          dosage: '40 mg',
          frequency: 'Once daily (1-0-0)',
          duration: '30 Days',
          meal_timing: 'Morning after breakfast',
          instructions: 'Take regularly at the same time. Do not skip doses.',
        },
        {
          name: 'Rosuvastatin (Crestor 10mg)',
          generic_name: 'Rosuvastatin Calcium',
          dosage: '10 mg',
          frequency: 'Once daily (0-0-1)',
          duration: '30 Days',
          meal_timing: 'Bedtime',
          instructions: 'Report any unexplained muscle pain or weakness promptly.',
        },
        {
          name: 'Clopidogrel (Plavix 75mg)',
          generic_name: 'Clopidogrel Bisulfate',
          dosage: '75 mg',
          frequency: 'Once daily (1-0-0)',
          duration: '30 Days',
          meal_timing: 'After breakfast',
          instructions: 'Antiplatelet therapy. Consult cardiologist before any dental procedure.',
        },
      ],
      investigations: [
        'Serum Electrolytes (Na+, K+, Cl-)',
        'Serum Creatinine & eGFR',
        'Fasting Lipid Profile',
      ],
    },
  },
};

/**
 * Returns a template configuration by its ID, falling back to 'apollo-standard'.
 */
export function getTemplateById(id) {
  const found = PRESCRIPTION_TEMPLATES.find((t) => t.id === id) || PRESCRIPTION_TEMPLATES[0];
  const clone = JSON.parse(JSON.stringify(found));
  clone.templateId = found.id;
  clone.baseTemplateId = found.id;
  return clone;
}

/**
 * Name shown to admins for the draft or published layout.
 * A preset id stays named until the draft is edited, then it reads as customized from that preset.
 */
export function layoutSourceLabel(layout) {
  if (!layout) return 'Standard hospital layout';
  const match = PRESCRIPTION_TEMPLATES.find((t) => t.id === layout.templateId);
  if (match) return match.name;
  const base = PRESCRIPTION_TEMPLATES.find((t) => t.id === layout.baseTemplateId);
  if (base) return `Customized from ${base.name}`;
  return 'Custom layout';
}

/**
 * Returns all available templates with high-level badges for UI picker cards.
 */
export function listTemplates() {
  return PRESCRIPTION_TEMPLATES.map((t) => ({
    id: t.id,
    name: t.name,
    badge: t.badge,
    description: t.description,
    category: t.category,
    recommendedFor: t.recommendedFor,
    paperSize: t.paper.size,
    headerMode: t.header.mode,
  }));
}
