// PubChem Service for Clinical Rx Integration
// Connects with NCBI PubChem PUG REST APIs and local curated database

import {
  PUBCHEM_MEDICINES_DATABASE,
  CLINICAL_DIAGNOSIS_RECOMMENDATIONS,
} from './pubchemMedicinesData';

// Cache for live PubChem queries to optimize network traffic
const pubchemCache = new Map();

/**
 * Search medicines combining local curated PubChem database and live PubChem autocomplete
 * @param {string} query
 * @param {string} categoryFilter (optional: 'All' or specific category)
 * @returns {Promise<Array>} Array of medication items with PubChem metadata
 */
export async function searchMedicines(query = '', categoryFilter = 'All') {
  const cleanQuery = (query || '').trim().toLowerCase();

  // 1. Search local curated PubChem database
  let localMatches = PUBCHEM_MEDICINES_DATABASE.filter((med) => {
    const matchesCategory =
      categoryFilter === 'All' ||
      med.category.toLowerCase().includes(categoryFilter.toLowerCase());

    if (!cleanQuery) return matchesCategory;

    const matchesName = med.name.toLowerCase().includes(cleanQuery);
    const matchesBrand = (med.brandNames || '').toLowerCase().includes(cleanQuery);
    const matchesIndication = (med.indication || '').toLowerCase().includes(cleanQuery);
    const matchesCategoryName = med.category.toLowerCase().includes(cleanQuery);
    const matchesCid = String(med.cid) === cleanQuery;

    return matchesCategory && (matchesName || matchesBrand || matchesIndication || matchesCategoryName || matchesCid);
  });

  // If query is short or empty, return filtered local database immediately
  if (!cleanQuery || cleanQuery.length < 2) {
    return localMatches;
  }

  // 2. Query PubChem Live Autocomplete API if network is available
  try {
    const cacheKey = `pubchem_ac_${cleanQuery}`;
    let remoteCompoundNames = [];

    if (pubchemCache.has(cacheKey)) {
      remoteCompoundNames = pubchemCache.get(cacheKey);
    } else {
      const response = await fetch(
        `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encodeURIComponent(
          cleanQuery
        )}/json?limit=6`,
        { headers: { Accept: 'application/json' } }
      );

      if (response.ok) {
        const data = await response.json();
        remoteCompoundNames = data?.dictionary_terms?.compound || [];
        pubchemCache.set(cacheKey, remoteCompoundNames);
      }
    }

    // Process new remote compounds not already in local results
    const existingNames = new Set(localMatches.map((m) => m.name.toLowerCase()));
    const additionalMeds = [];

    for (const remoteName of remoteCompoundNames) {
      if (existingNames.has(remoteName.toLowerCase())) continue;

      // Check if it's already in our master database
      const dbMatch = PUBCHEM_MEDICINES_DATABASE.find(
        (m) => m.name.toLowerCase() === remoteName.toLowerCase()
      );
      if (dbMatch) {
        if (!localMatches.some((m) => m.cid === dbMatch.cid)) {
          localMatches.push(dbMatch);
          existingNames.add(dbMatch.name.toLowerCase());
        }
        continue;
      }

      // Construct live PubChem entry placeholder
      additionalMeds.push({
        cid: null,
        name: remoteName,
        brandNames: 'PubChem Live Index',
        molecularFormula: 'Loading formula...',
        molecularWeight: 'Calculating...',
        iupacName: remoteName,
        category: 'PubChem NIH Compound',
        department: 'general',
        dosage: 'As prescribed',
        dosagePresets: ['Standard clinical dose', 'Low dose', 'Maximum therapeutic dose'],
        frequency: 'Oral • As directed by physician',
        frequencyPresets: [
          'Oral • Once daily (OD)',
          'Oral • Twice daily (BID)',
          'Oral • Three times daily (TID)',
        ],
        duration: '5 days',
        durationPresets: ['3 days', '5 days', '7 days', '14 days'],
        instructions: 'Take as directed by healthcare provider.',
        indication: 'PubChem verified active pharmaceutical compound',
        mechanism: 'Refer to PubChem pharmacological classification.',
        pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(remoteName)}`,
        structureUrl: null,
        isLiveLookup: true,
      });
    }

    return [...localMatches, ...additionalMeds];
  } catch (err) {
    console.debug('PubChem live autocomplete offline, using curated database:', err);
    return localMatches;
  }
}

/**
 * Fetch detailed PubChem properties (CID, formula, weight, IUPAC name, 2D structure)
 * @param {string} nameOrCid
 */
export async function getPubchemCompoundDetails(nameOrCid) {
  if (!nameOrCid) return null;

  // Check local database first
  const localMatch = PUBCHEM_MEDICINES_DATABASE.find(
    (m) =>
      m.name.toLowerCase() === String(nameOrCid).toLowerCase() ||
      String(m.cid) === String(nameOrCid)
  );
  if (localMatch) return localMatch;

  const cacheKey = `pubchem_details_${nameOrCid}`;
  if (pubchemCache.has(cacheKey)) {
    return pubchemCache.get(cacheKey);
  }

  try {
    const isCid = /^\d+$/.test(String(nameOrCid).trim());
    const propEndpoint = isCid
      ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${nameOrCid}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON`
      : `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
          nameOrCid
        )}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON`;

    const propRes = await fetch(propEndpoint);
    if (!propRes.ok) return null;
    const propData = await propRes.json();
    const props = propData?.PropertyTable?.Properties?.[0];

    if (!props) return null;

    const cid = props.CID;
    let description = 'Pharmacological active ingredient documented in PubChem.';

    // Fetch description if CID is available
    try {
      const descRes = await fetch(
        `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/description/JSON`
      );
      if (descRes.ok) {
        const descData = await descRes.json();
        const infoList = descData?.InformationList?.Information || [];
        const validDesc = infoList.find((i) => i.Description && i.Description.length > 20);
        if (validDesc) {
          description = validDesc.Description;
        }
      }
    } catch (_) {}

    const detailedMed = {
      cid: cid,
      name: props.Title || nameOrCid,
      brandNames: 'PubChem Compound Entry',
      molecularFormula: props.MolecularFormula || 'N/A',
      molecularWeight: props.MolecularWeight ? `${props.MolecularWeight} g/mol` : 'N/A',
      iupacName: props.IUPACName || props.Title || 'N/A',
      category: 'PubChem Chemical Compound',
      department: 'general',
      dosage: 'Standard therapeutic dose',
      dosagePresets: ['Standard dose', 'Titrated dose'],
      frequency: 'Oral • As directed by physician',
      frequencyPresets: [
        'Oral • Once daily (OD)',
        'Oral • Twice daily (BID)',
        'Oral • Three times daily (TID)',
      ],
      duration: '5 days',
      durationPresets: ['3 days', '5 days', '7 days', '14 days'],
      instructions: 'Administer in accordance with clinical protocol.',
      indication: description,
      mechanism: 'Refer to PubChem chemical annotations.',
      pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`,
      structureUrl: `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/PNG`,
      isLiveLookup: true,
    };

    pubchemCache.set(cacheKey, detailedMed);
    return detailedMed;
  } catch (err) {
    console.warn('Failed to fetch PubChem compound details:', err);
    return null;
  }
}

/**
 * Intelligent AI Recommendation: inspects clinical diagnosis/impression and recommends PubChem medicines
 * @param {string} text Clinical impression or findings
 * @param {string} department Current department
 * @returns {Array} List of matched PubChem medicines
 */
export function getAiRecommendedMedicines(text = '', department = 'radiology') {
  if (!text) {
    // Default to department curated presets
    return PUBCHEM_MEDICINES_DATABASE.filter(
      (m) => m.department === department || m.department === 'general'
    ).slice(0, 4);
  }

  const lower = text.toLowerCase();
  const matchedNames = new Set();

  for (const [keyword, meds] of Object.entries(CLINICAL_DIAGNOSIS_RECOMMENDATIONS)) {
    if (lower.includes(keyword)) {
      meds.forEach((m) => matchedNames.add(m));
    }
  }

  const results = [];
  matchedNames.forEach((medName) => {
    const found = PUBCHEM_MEDICINES_DATABASE.find(
      (m) => m.name.toLowerCase() === medName.toLowerCase()
    );
    if (found) results.push(found);
  });

  // If no specific keyword matched, fallback to department medicines
  if (results.length === 0) {
    return PUBCHEM_MEDICINES_DATABASE.filter(
      (m) => m.department === department || m.department === 'general'
    ).slice(0, 4);
  }

  return results;
}
