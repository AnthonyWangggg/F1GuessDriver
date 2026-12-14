import datetime as dt
from pathlib import Path
import tempfile
import unittest

from final_2026_stg import CONTENT, PIN, ROLE, claim, validate_grant


class FinalSeasonGrant(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026, 12, 12, 10, tzinfo=dt.timezone.utc)
        self.grant = dict(
            environment="stg", database="f1dg3_stg", port=5432, role=ROLE,
            executor="f1release-stg", approver="reviewer", operation="a"*32,
            notBefore="2026-12-12T09:30:00+00:00", expiresAt="2026-12-12T10:30:00+00:00",
            release="a"*40+"-"+"b"*64, generation="generation-"+"c"*32,
            oldPin=PIN, journal=[["d"*64,i] for i in range(15)],
            configSha256="e"*64, artifactManifestSha256="5"*64, cluster="isolated",
            databaseOid=1234, contentHash=CONTENT,
            backupProofSha256="f"*64, baselineSha256="1"*64, toolManifestSha256="2"*64,
            nodeSha256="3"*64, publicationProofSha256="4"*64,
        )

    def test_explicit_grant(self):
        validate_grant(self.grant,self.now)

    def test_reject_target_identity_and_provenance_changes(self):
        for name,value in [
            ("environment","prod"),("database","f1dg3_prod"),("port",5433),("role","postgres"),
            ("oldPin","other"),("journal",[]),("nodeSha256","mutable"),("contentHash","0"*64),
            ("approver","f1release-stg"),("expiresAt","2026-12-12T10:00:00+00:00"),
            ("notBefore","2026-12-12T10:01:00+00:00"),("sql","arbitrary"),
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                validate_grant({**self.grant,name:value}, self.now)

    def test_missing_approval_is_rejected(self):
        with self.assertRaises(ValueError):
            validate_grant({},self.now)

    def test_existing_intent_rejects_replay(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)
            (path / (self.grant["operation"] + ".intent")).write_text("prior")
            with self.assertRaises(FileExistsError):
                claim(path,self.grant["operation"],"b"*64)

    @unittest.skipUnless(hasattr(__import__("os"),"O_DIRECTORY"),"Linux durable directory claim")
    def test_operation_is_consumed_once(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)
            claim(path,self.grant["operation"],"a"*64)
            with self.assertRaises(FileExistsError):
                claim(path,self.grant["operation"],"b"*64)


if __name__ == "__main__":
    unittest.main()
