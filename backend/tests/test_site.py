"""Per-hospital site customization (M2.10): package gates, menu words, own fields, numbering, appearance locks."""

from __future__ import annotations

from app import db as app_db
from app.models import Hospital, Package, Prescription
from app.services import platform, printing
from tests.conftest import create_patient, hdb, login, main_hospital_id, make_user
from tests.test_platform import console  # noqa: F401  (fixture)


def _set_package(code: str | None) -> None:
    db = app_db.system_session()
    try:
        platform.ensure_default_packages(db)
        h = db.get(Hospital, main_hospital_id())
        h.package_id = db.query(Package).filter(Package.code == code).one().id if code else None
        db.commit()
    finally:
        db.close()


FIELDS = {
    "patient": [
        {"key": "abha", "label": "ABHA ID", "type": "text", "required": True, "print": True},
        {"key": "insurer", "label": "Insurer", "type": "select", "options": ["Star", "HDFC"]},
    ],
    "visit": [{"key": "bmi", "label": "BMI", "type": "number", "required": True, "print": True}],
}


def test_own_fields_are_checked_kept_and_printed(admin):
    assert admin.put("/api/settings/fields", json=FIELDS).status_code == 200
    site = admin.get("/api/site").json()
    assert [f["key"] for f in site["fields"]["patient"]] == ["abha", "insurer"]

    # Required on the registration form; a wrong choice is refused; unknown keys are dropped.
    r = admin.post("/api/patients", json={"first_name": "A", "last_name": "B", "extra": {}})
    assert r.status_code == 422 and r.json()["code"] == "field_required"
    r = admin.post("/api/patients", json={"first_name": "A", "last_name": "B", "extra": {"abha": "1", "insurer": "X"}})
    assert r.status_code == 422
    p = create_patient(admin, mrn="F-1", extra={"abha": " 91-2233 ", "insurer": "Star", "nope": 1})
    assert p["extra"] == {"abha": "91-2233", "insurer": "Star"}
    # Imports and partners send no answers: nothing is checked.
    create_patient(admin, mrn="F-2")

    # A field switched off is no longer asked for, but its answer stays.
    off = {**FIELDS, "patient": [{**FIELDS["patient"][0], "active": False}, FIELDS["patient"][1]]}
    admin.put("/api/settings/fields", json=off)
    r = admin.patch(f"/api/patients/{p['id']}", json={"extra": {"insurer": "HDFC"}})
    assert r.status_code == 200 and r.json()["extra"] == {"abha": "91-2233", "insurer": "HDFC"}
    admin.put("/api/settings/fields", json=FIELDS)

    # Visit fields: saved as typed, required when the visit is completed.
    enc = admin.post(f"/api/patients/{p['id']}/consultations", json={}).json()
    assert admin.patch(f"/api/consultations/{enc['id']}", json={"extra": {"bmi": "abc"}}).status_code == 422
    assert admin.patch(f"/api/consultations/{enc['id']}", json={"extra": {}}).status_code == 200
    r = admin.post(f"/api/consultations/{enc['id']}/complete", json={})
    assert r.status_code == 422 and "BMI" in r.json()["detail"]
    assert admin.patch(f"/api/consultations/{enc['id']}", json={"extra": {"bmi": "24.5"}}).json()["extra"] == {
        "bmi": 24.5
    }
    rx = admin.post(f"/api/consultations/{enc['id']}/prescription").json()
    db = hdb()
    try:
        view = printing.prescription_view(db, db.get(Prescription, rx["id"]))
    finally:
        db.close()
    assert view["fields"] == [("ABHA ID", "91-2233"), ("BMI", "24.5")]
    assert admin.post(f"/api/consultations/{enc['id']}/complete", json={}).status_code == 200


def test_bad_field_definitions_are_refused(admin):
    dup = {"patient": [{"key": "a", "label": "A"}, {"key": "a", "label": "B"}]}
    assert admin.put("/api/settings/fields", json=dup).status_code == 422
    empty = {"patient": [{"key": "a", "label": "A", "type": "select", "options": []}]}
    assert admin.put("/api/settings/fields", json=empty).status_code == 422
    assert admin.put("/api/settings/fields", json={"patient": [{"key": "Bad Key", "label": "A"}]}).status_code == 422


def test_menu_words_and_hidden_items(admin, client):
    r = admin.put("/api/settings/menus", json={"labels": {"/patients": "Registrations", "/inbox": "  "}})
    assert r.status_code == 200
    assert admin.put("/api/settings/menus", json={"hidden": ["/settings"]}).status_code == 422
    assert admin.put("/api/settings/menus", json={"labels": {"/nowhere": "X"}}).status_code == 422
    assert admin.put("/api/settings/menus", json={"hidden": ["/library"]}).status_code == 200
    make_user("doc@test.local", "clinician")
    admin.post("/api/auth/logout")
    login(client, "doc@test.local", "Password@123")
    site = client.get("/api/site").json()
    assert site["labels"] == {"/patients": "Registrations"} and site["hidden"] == ["/library"]


def test_numbering(admin):
    r = admin.put("/api/settings/numbering", json={"mrn_prefix": "ch", "mrn_separator": "/", "mrn_digits": 6})
    assert r.status_code == 200 and r.json()["next_mrn"] == "CH/000001"
    assert admin.post("/api/patients", json={"first_name": "A", "last_name": "B"}).json()["mrn"] == "CH/000001"
    assert admin.get("/api/settings").json()["customization"]["next_mrn"] == "CH/000002"
    assert admin.put("/api/settings/numbering", json={"mrn_prefix": "<b>"}).status_code == 422


def test_package_decides_what_may_be_customized(admin, client):
    _set_package("clinic_basic")
    try:
        r = admin.put("/api/settings/fields", json=FIELDS)
        assert r.status_code == 403 and r.json()["code"] == "customization_not_in_package"
        assert admin.put("/api/settings/menus", json={"labels": {"/patients": "OPD"}}).status_code == 403
        assert admin.put("/api/settings/branding", json={"product_name": "CityCare"}).status_code == 403
        # Everything else in branding stays the hospital's own.
        assert admin.put("/api/settings/branding", json={"organization": "City Clinic"}).status_code == 200
        b = client.get("/api/branding").json()
        assert b["product_name"] == "MED-AI" and b["powered_by"] == "MED-AI" and b["organization"] == "City Clinic"
        assert admin.get("/api/site").json()["customization"] == []
    finally:
        _set_package("hospital_cardiac")
    assert admin.put("/api/settings/branding", json={"product_name": "CityCare"}).status_code == 200
    b = client.get("/api/branding").json()
    assert b["product_name"] == "CityCare" and b["powered_by"] is None
    _set_package(None)


def test_locked_appearance_is_not_a_personal_choice(admin):
    r = admin.put(
        "/api/settings/branding",
        json={"locked_appearance": ["accent", "density"], "default_density": "compact", "default_font_scale": "lg"},
    )
    assert r.status_code == 200
    b = admin.get("/api/branding").json()
    assert b["locked_appearance"] == ["accent", "density"] and b["default_density"] == "compact"
    me = admin.put("/api/auth/me/preferences", json={"accent": "#ff0000", "density": "comfortable", "theme": "dark"})
    prefs = me.json()["preferences"]
    assert "accent" not in prefs and "density" not in prefs and prefs["theme"] == "dark"
    # Text size and contrast are accessibility settings and can never be locked.
    assert admin.put("/api/settings/branding", json={"locked_appearance": ["font_scale"]}).status_code == 422


def test_console_sets_package_customization(console):  # noqa: F811
    client = console
    cat = client.get("/api/platform/modules").json()
    assert [c["key"] for c in cat["customization"]] == ["white_label", "menus", "custom_fields"]
    pk = next(p for p in client.get("/api/platform/packages").json() if p["code"] == "clinic_basic")
    assert pk["customization"] == []
    r = client.patch(f"/api/platform/packages/{pk['id']}", json={"customization": ["menus", "white_label"]})
    assert r.status_code == 200 and r.json()["customization"] == ["white_label", "menus"]
    assert client.patch(f"/api/platform/packages/{pk['id']}", json={"customization": ["css"]}).status_code == 422
