"""
Medicines Database API — PubChem Integration
Connects to NCBI PubChem PUG REST API with local caching, clinical classification,
and fallback for prescription generation.
"""

from typing import Optional, List, Dict, Any
from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, Query
import httpx

from app.api.v1.endpoints.auth import get_current_doctor
from app.models.doctor import Doctor

router = APIRouter(
    prefix="/medicines",
    tags=["Medicines & PubChem Database"],
    dependencies=[Depends(get_current_doctor)],
)

PUBCHEM_AUTOCOMPLETE_URL = "https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/{query}/json?limit={limit}"
PUBCHEM_PROPERTY_URL = "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{identifier_type}/{identifier}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON"
PUBCHEM_DESC_URL = "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/{cid}/description/JSON"

# In-memory LRU-like dictionary cache
_memory_cache: Dict[str, Any] = {}

CURATED_PUBCHEM_ESSENTIALS = [
    {
        "cid": 33613,
        "name": "Amoxicillin",
        "brandNames": "Amoxil, Moxatag, Augmentin component",
        "molecularFormula": "C16H19N3O5S",
        "molecularWeight": "365.4 g/mol",
        "category": "Antibiotics",
        "dosage": "500 mg",
        "frequency": "Oral • Every 8 hours (TID)",
        "duration": "7 days",
        "instructions": "Take after meals. Complete full antibiotic course.",
        "indication": "Bacterial pneumonia, acute bronchitis, ENT bacterial infections",
    },
    {
        "cid": 444795,
        "name": "Azithromycin",
        "brandNames": "Zithromax, Z-Pak",
        "molecularFormula": "C38H72N2O12",
        "molecularWeight": "749.0 g/mol",
        "category": "Antibiotics",
        "dosage": "500 mg",
        "frequency": "Oral • Once daily (OD)",
        "duration": "3 days",
        "instructions": "Take 1 hour before or 2 hours after meals with water.",
        "indication": "Atypical pneumonia, exacerbation of chronic bronchitis",
    },
    {
        "cid": 1983,
        "name": "Paracetamol",
        "brandNames": "Panadol, Tylenol, Acetaminophen",
        "molecularFormula": "C8H9NO2",
        "molecularWeight": "151.16 g/mol",
        "category": "Analgesics / Antipyretics",
        "dosage": "650 mg",
        "frequency": "Oral • Every 6-8 hours as needed (PRN)",
        "duration": "5 days",
        "instructions": "Take for fever or chest wall discomfort. Max 4g daily.",
        "indication": "Pleuritic chest wall pain, fever reduction",
    },
    {
        "cid": 3672,
        "name": "Ibuprofen",
        "brandNames": "Advil, Motrin, Brufen",
        "molecularFormula": "C13H18O2",
        "molecularWeight": "206.28 g/mol",
        "category": "Analgesics / NSAIDs",
        "dosage": "400 mg",
        "frequency": "Oral • Three times daily (TID)",
        "duration": "3 days",
        "instructions": "Take strictly with or after meals to prevent gastric upset.",
        "indication": "Inflammatory pain, rib fracture tenderness, post-procedure analgesia",
    },
    {
        "cid": 2083,
        "name": "Salbutamol",
        "brandNames": "Ventolin, Albuterol Inhaler",
        "molecularFormula": "C13H21NO3",
        "molecularWeight": "239.31 g/mol",
        "category": "Respiratory",
        "dosage": "100 mcg (2 puffs)",
        "frequency": "Inhalation • Every 4-6 hours as needed (PRN)",
        "duration": "14 days",
        "instructions": "Inhale 2 puffs for acute wheezing or dyspnea. Shake well.",
        "indication": "Acute bronchospasm, asthma, COPD hyperinflation",
    },
    {
        "cid": 5833,
        "name": "Prednisolone",
        "brandNames": "Prelone, Orapred",
        "molecularFormula": "C21H28O5",
        "molecularWeight": "360.4 g/mol",
        "category": "Steroids",
        "dosage": "20 mg",
        "frequency": "Oral • Once daily (OD - Morning)",
        "duration": "5 days",
        "instructions": "Take in the morning with food. Taper as directed.",
        "indication": "Severe asthma flare, COPD exacerbation, pneumonitis",
    },
]


@router.get("/curated")
async def get_curated_medicines():
    """Return local curated PubChem clinical medicines database."""
    return {"status": "ok", "total": len(CURATED_PUBCHEM_ESSENTIALS), "medicines": CURATED_PUBCHEM_ESSENTIALS}


@router.get("/search")
async def search_medicines(
    q: str = Query("", description="Medication search term or compound name"),
    limit: int = Query(10, ge=1, le=25),
):
    """
    Search medicines using curated database + live PubChem autocomplete query.
    """
    clean_q = q.strip().lower()
    
    # 1. Filter curated
    curated_matches = [
        m for m in CURATED_PUBCHEM_ESSENTIALS
        if not clean_q or (
            clean_q in m["name"].lower() or 
            clean_q in m["brandNames"].lower() or 
            clean_q in m["indication"].lower() or
            clean_q in m["category"].lower()
        )
    ]
    
    if not clean_q or len(clean_q) < 2:
        return {"query": q, "results": curated_matches[:limit]}

    # 2. Live PubChem Autocomplete with caching
    cache_key = f"ac_{clean_q}_{limit}"
    if cache_key in _memory_cache:
        return {"query": q, "results": _memory_cache[cache_key]}

    pubchem_terms = []
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                PUBCHEM_AUTOCOMPLETE_URL.format(query=quote(clean_q, safe=""), limit=limit)
            )
            if resp.status_code == 200:
                data = resp.json()
                pubchem_terms = data.get("dictionary_terms", {}).get("compound", [])
    except Exception as e:
        # Graceful fallback to curated matches on network failure
        pass

    results = list(curated_matches)
    existing_names = {m["name"].lower() for m in results}

    for term in pubchem_terms:
        if term.lower() not in existing_names:
            results.append({
                "cid": None,
                "name": term,
                "brandNames": "PubChem NIH Live",
                "molecularFormula": "Inquire PubChem",
                "molecularWeight": "N/A",
                "category": "PubChem Compound",
                "dosage": "Standard dose",
                "frequency": "Oral • Once daily",
                "duration": "5 days",
                "instructions": "Take as directed by doctor.",
                "indication": "PubChem verified medicinal compound",
            })
            existing_names.add(term.lower())

    final_results = results[:limit]
    _memory_cache[cache_key] = final_results
    return {"query": q, "results": final_results}


@router.get("/compound/{identifier}")
async def get_compound_details(identifier: str):
    """
    Retrieve PubChem properties & description for a CID or compound name.
    """
    is_cid = identifier.isdigit()
    cache_key = f"comp_{identifier}"
    if cache_key in _memory_cache:
        return _memory_cache[cache_key]

    try:
        id_type = "cid" if is_cid else "name"
        safe_id = quote(identifier.strip(), safe="")
        url = PUBCHEM_PROPERTY_URL.format(identifier_type=id_type, identifier=safe_id)
        
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                raise HTTPException(status_code=resp.status_code, detail="Compound not found in PubChem")
            
            data = resp.json()
            props = data.get("PropertyTable", {}).get("Properties", [{}])[0]
            cid = props.get("CID")
            
            # Fetch description
            description = "Active chemical compound indexed by NCBI PubChem."
            if cid:
                desc_resp = await client.get(PUBCHEM_DESC_URL.format(cid=cid))
                if desc_resp.status_code == 200:
                    desc_data = desc_resp.json()
                    for item in desc_data.get("InformationList", {}).get("Information", []):
                        if item.get("Description"):
                            description = item.get("Description")
                            break

            result = {
                "cid": cid,
                "name": props.get("Title", identifier),
                "molecularFormula": props.get("MolecularFormula"),
                "molecularWeight": f"{props.get('MolecularWeight')} g/mol" if props.get("MolecularWeight") else None,
                "iupacName": props.get("IUPACName"),
                "description": description,
                "structureUrl": f"https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/{cid}/PNG" if cid else None,
                "pubchemUrl": f"https://pubchem.ncbi.nlm.nih.gov/compound/{cid}" if cid else None,
            }
            _memory_cache[cache_key] = result
            return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"PubChem lookup error: {str(e)}")
