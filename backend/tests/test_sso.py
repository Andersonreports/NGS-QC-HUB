"""Tracker -> QC Hub sign-in hand-off. Uses a throwaway data folder, never the real database.
Run from backend/:  .venv/Scripts/python -m unittest discover -s tests -v"""
import os
import tempfile
_tmp = tempfile.mkdtemp()
os.environ["NGS_DATA_DIR"] = os.path.join(_tmp, "ngs")
os.environ["CMC_DATA_DIR"] = os.path.join(_tmp, "cmc")
os.environ["NGS_EXPORT_DIR"] = ""
os.environ["QC_HUB_SSO_SECRET"] = "test-secret"
import base64, hashlib, hmac, json, time, unittest

from fastapi import HTTPException

import app.main  # creates the throwaway databases
from app.routers import sso
from app.security import decode_access_token
from app.database import SessionLocal
from app.tenancy import current_org
from app import models


def token(role="admin", sub="9000000001", name="Test Person", aud="qc-hub", exp=None, secret="test-secret", org=None, dest=None):
    payload = {"sub": sub, "name": name, "role": role, "aud": aud, "exp": exp or int(time.time()) + 60}
    if org: payload["org"] = org
    if dest: payload["dest"] = dest
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=")
    sig = hmac.new(secret.encode(), body, hashlib.sha256).digest()
    return f"{body.decode()}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode()}"


def session_of(html):
    return json.loads(html.split("var s=")[1].split(";sessionStorage")[0])


class SsoTest(unittest.TestCase):
    def go(self, t):
        """(status, body): the route either returns the sign-in page or raises."""
        try:
            return 200, sso.sso(t).body.decode()
        except HTTPException as e:
            return e.status_code, e.detail

    def test_role_mapping(self):
        for tracker, hub in [("admin", "bioinfo_head"), ("and-bioinfo-lead", "primary_head"),
                             ("and-bioinfo-primary", "primary_team"), ("qc-wetlab", "wetlab")]:
            self.assertEqual(sso.hub_role_for(tracker), hub)
        self.assertIsNone(sso.hub_role_for("and-bioinfo-member"))
        self.assertEqual(sso.hub_role_for("qc-wetlab,admin"), "bioinfo_head")

    def test_good_token_signs_in(self):
        code, html = self.go(token("and-bioinfo-primary", sub="9000000002"))
        self.assertEqual(code, 200)
        s = session_of(html)
        self.assertEqual(s["u"]["role"], "primary_team")
        self.assertEqual(s["u"]["username"], "sso.9000000002")
        self.assertEqual(s["d"], "/ngs")
        tok = current_org.set("ngs")
        try:
            self.assertEqual(decode_access_token(s["t"], "ngs"), s["u"]["id"])
            self.assertIsNone(decode_access_token(s["t"], "cmc"))  # not valid in the other org
            db = SessionLocal()
            self.assertEqual(db.get(models.User, s["u"]["id"]).role, "primary_team")
            db.close()
        finally:
            current_org.reset(tok)

    def test_role_is_refreshed_on_next_entry(self):
        self.go(token("qc-wetlab", sub="9000000003"))
        _, html = self.go(token("and-bioinfo-lead", sub="9000000003"))
        self.assertEqual(session_of(html)["u"]["role"], "primary_head")

    def test_replay_refused(self):
        t = token(sub="9000000004")
        self.assertEqual(self.go(t)[0], 200)
        self.assertEqual(self.go(t)[0], 401)

    def test_rejections(self):
        self.assertEqual(self.go(token(secret="other"))[0], 401)             # forged
        self.assertEqual(self.go(token(exp=int(time.time()) - 5))[0], 401)   # expired
        self.assertEqual(self.go(token(aud="something-else"))[0], 401)       # wrong audience
        self.assertEqual(self.go("garbage.garbage")[0], 401)
        self.assertEqual(self.go(token("and-bioinfo-member", sub="9000000005"))[0], 403)  # no Hub role
        self.assertEqual(self.go(token("cmc", sub="9000000006"))[0], 403)

    def test_ranipet_signs_into_the_cmc_site_only(self):
        for tracker, hub in [("cmc-lead", "primary_head"), ("cmc-primary", "primary_team"),
                             ("cmc-wetlab", "wetlab"), ("admin", "bioinfo_head")]:
            self.assertEqual(sso.hub_role_for(tracker, "cmc"), hub)
        code, html = self.go(token("cmc-primary", sub="9100000001", org="cmc"))
        self.assertEqual(code, 200)
        s = session_of(html)
        self.assertEqual(s["d"], "/cmc")
        self.assertEqual(s["s"], "_cmc")  # the keys the CMC site reads
        self.assertEqual(s["u"]["role"], "primary_team")
        tok = current_org.set("cmc")
        try:
            self.assertEqual(decode_access_token(s["t"], "cmc"), s["u"]["id"])
            self.assertIsNone(decode_access_token(s["t"], "ngs"))
            db = SessionLocal()
            self.assertIsNotNone(db.get(models.User, s["u"]["id"]))  # created in CMC's own database
            db.close()
        finally:
            current_org.reset(tok)
        tok = current_org.set("ngs")
        try:
            db = SessionLocal()
            self.assertIsNone(db.query(models.User).filter_by(username="sso.9100000001").first())
            db.close()
        finally:
            current_org.reset(tok)

    def test_a_role_cannot_cross_labs(self):
        self.assertEqual(self.go(token("cmc-lead", sub="9100000002", org="ngs"))[0], 403)
        self.assertEqual(self.go(token("and-bioinfo-lead", sub="9100000003", org="cmc"))[0], 403)
        self.assertEqual(self.go(token("admin", sub="9100000004", org="nowhere"))[0], 400)
        self.assertEqual(self.go(token("admin", sub="9100000005", org="cmc"))[0], 200)  # admin opens both

    def test_vswarehouse_destination(self):
        code, html = self.go(token("cmc-lead", sub="9100000006", org="cmc", dest="vsw"))
        self.assertEqual(code, 200)
        s = session_of(html)
        self.assertEqual((s["d"], s["v"]), ("/cmc/vswarehouse", True))
        self.assertEqual(self.go(token("cmc-wetlab", sub="9100000007", org="cmc", dest="vsw"))[0], 403)  # wet lab: no VSW
        _, html = self.go(token("and-bioinfo-primary", sub="9100000008", org="ngs", dest="vsw"))
        self.assertEqual(session_of(html)["d"], "/ngs/vswarehouse")

    def test_no_hub_login_page_sends_people_to_the_tracker(self):
        os.environ["TRACKER_URL"] = "https://tracker.example/"
        self.assertEqual(sso.tracker_login().headers["location"], "https://tracker.example/germline-qc/")
        self.assertEqual(sso.tracker_home().headers["location"], "https://tracker.example/")
        self.assertEqual(sso.tracker_login("cmc", "hub").headers["location"], "https://tracker.example/germline-qc-cmc/")
        self.assertEqual(sso.tracker_login("cmc", "vsw").headers["location"], "https://tracker.example/vsw-cmc/")
        self.assertEqual(sso.tracker_login("ngs", "vsw").headers["location"], "https://tracker.example/vsw-ngs/")
        os.environ["TRACKER_URL"] = ""
        with self.assertRaises(HTTPException):
            sso.tracker_login()

    def test_password_login_is_disabled(self):
        from app.routers import auth
        from app import schemas
        body = schemas.LoginRequest(username="admin", password="admin@123")
        for fn in (auth.login, auth.portal_login):
            with self.assertRaises(HTTPException) as e:
                fn(body)
            self.assertEqual(e.exception.status_code, 410)


if __name__ == "__main__":
    unittest.main()
