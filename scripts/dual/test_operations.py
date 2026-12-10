"""Daily controller tests with temporary state and fake external services."""

import contextlib
import datetime as dt
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import operations as daily
import release as ops

OLD = "a" * 40 + "-" + "a" * 64
NEW = "b" * 40 + "-" + "b" * 64
ACTIVE = "generation-" + "a" * 32
OPERATION = "c" * 32
RECOVERY = "d" * 32
BACKUP = "20261201T090000Z-12345678"
JOURNAL = [["a" * 64, 1]]
NEXT = [*JOURNAL, ["b" * 64, 2]]


class DailyOperationsTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.addCleanup(patch.stopall)
        self.root = Path(work.name)
        patch.multiple(ops, ROOT=self.root, ETC=self.root / "etc").start()
        patch.object(daily, "secure", side_effect=lambda path, **_: path).start()
        self.cfg = {"pgPort": 5432}
        self.live = JOURNAL
        for env in ops.ENVIRONMENTS:
            path = ops.state_dir(env) / ACTIVE
            path.mkdir(parents=True)
            ops.save(path / "receipt.json", {"environment": env, "version": OLD, "result": "PASS"})
        ops.ETC.mkdir()
        (self.root / "accepted").mkdir()
        for env in ops.ENVIRONMENTS:
            (ops.ETC / (env + ".env")).write_text("GAME_DATASET_VERSION=old-pin\n")

        def pointer(path):
            return path.read_text() if path.is_file() else None

        def link(path, target):
            path.write_text(str(target))

        patch.multiple(ops, link=link, pointer_target=pointer).start()
        for env in ops.ENVIRONMENTS:
            folder = ops.state_dir(env) / ACTIVE
            ops.link(folder / "current", ops.version(OLD) / "runtime")
            ops.link(folder.parent / "active", folder)
        self.context = patch.object(daily, "context").start()
        self.service = patch.object(ops, "service").start()
        self.smoke = patch.object(ops, "smoke").start()
        self.compatible = patch.object(ops, "compatible").start()
        self.dump = patch.object(ops, "backup").start()
        patch.object(ops, "sql", return_value="t").start()
        patch.object(ops, "live_journal", side_effect=lambda *_: self.live).start()
        patch.object(ops, "journal", side_effect=lambda runtime: NEXT if NEW in str(runtime) else JOURNAL).start()
        patch.object(daily, "artifact", side_effect=lambda _, release, *args, **kwargs: (
            ops.version(release) / "runtime",
            {"release": release, "sha256": release.split("-")[1], "manifestSha256": "f" * 64}, None,
        )).start()
        patch.object(daily, "backup_proof", return_value={"id": BACKUP, "sha256": "f" * 64}).start()
        self.approval = patch.object(daily, "approval", side_effect=RuntimeError("missing approval")).start()

    def invoke(self, action="promote", env="stg", release=NEW, operation=OPERATION, execute=True, dataset=None):
        backup = BACKUP if env == "prod" and action != "backup" else None
        return daily.plan(self.cfg, env, action, release, dataset, operation, backup, "executor", execute)

    def grant(self, request, **overrides):
        self.approval.side_effect = None
        self.approval.return_value = {"request": request, "executor": "executor", "approver": "reviewer",
                                      "expiresAt": (daily.utc() + dt.timedelta(minutes=5)).isoformat(),
                                      **overrides}

    def test_implicit_illegal_and_conflicting_targets_rejected(self):
        for args in (["rollback"], ["rollback", "live"], ["build", "prod", OLD, OLD, OLD],
                     ["smoke-write", "prod", OLD, OPERATION, "-"], ["promote", "prod", "other", OPERATION, "-"]):
            with self.subTest(args=args), self.assertRaises(RuntimeError):
                daily.parse(args)
        self.service.assert_not_called()

    def test_explicit_stg_promotion_and_rollback_do_not_modify_prod(self):
        result = self.invoke()
        self.assertEqual(result["version"], NEW)
        self.assertEqual(daily.current("stg")[1]["version"], NEW)
        self.assertEqual(daily.current("prod")[1]["version"], OLD)
        self.assertTrue(all(call.args[0] == "stg" for call in self.service.call_args_list))
        self.assertFalse(self.smoke.call_args.kwargs["active_business"])
        self.invoke("rollback", release=OLD, operation=RECOVERY)
        self.assertEqual(daily.current("stg")[1]["version"], OLD)

    def test_prod_missing_expired_or_wrong_generation_authorization_never_mutates(self):
        request = self.invoke(env="prod", execute=False)
        with self.assertRaisesRegex(RuntimeError, "missing approval"):
            self.invoke(env="prod")
        for wrong, expiry in ((request, "2025-01-01T00:00:00+00:00"),
                              ({**request, "activeGeneration": "wrong"}, "2099-01-01T00:00:00+00:00"),
                              ({**request, "environment": "stg"}, "2099-01-01T00:00:00+00:00")):
            self.grant(wrong, expiresAt=expiry)
            with self.assertRaisesRegex(RuntimeError, "expired|exact"):
                self.invoke(env="prod")
        self.service.assert_not_called()
        self.assertFalse((ops.state_dir("prod") / "pending.json").exists())

    def test_replay_is_idempotent_but_cannot_be_retargeted(self):
        plan = self.invoke(env="prod", execute=False)
        self.grant(plan)
        self.assertEqual(self.invoke(env="prod"), self.invoke(env="prod"))
        self.assertEqual(self.service.call_count, 1)
        with self.assertRaisesRegex(RuntimeError, "different request"):
            self.invoke("rollback", "prod", OLD)

    def test_migration_intent_precedes_mutation_and_interruption_blocks_replay(self):
        path = ops.state_dir("stg") / "pending.json"

        def interrupt(*_, apply=False):
            if apply:
                self.assertEqual(ops.load(path)["operation"], OPERATION)
                raise KeyboardInterrupt()

        self.compatible.side_effect = interrupt
        with self.assertRaises(KeyboardInterrupt):
            self.invoke()
        with self.assertRaisesRegex(RuntimeError, "consumed"):
            self.invoke()
        self.service.assert_not_called()
        self.assertTrue(path.exists())

    def test_migrated_start_failure_refuses_incompatible_recovery(self):
        self.service.side_effect = RuntimeError("start failed")
        with self.assertRaisesRegex(RuntimeError, "Operation stopped"):
            self.invoke()
        self.live = NEXT
        self.compatible.side_effect = RuntimeError("Rollback blocked by schema mismatch")
        with self.assertRaisesRegex(RuntimeError, "schema mismatch"):
            self.invoke("recover", release=OLD, operation=RECOVERY)
        self.assertEqual(daily.current("stg", pending=True)[1]["version"], NEW)
        self.assertEqual(self.service.call_count, 1)

    def test_failed_health_check_leaves_intent_and_explicit_recovery_is_repeatable(self):
        self.smoke.side_effect = RuntimeError("unavailable")
        with self.assertRaises(RuntimeError):
            self.invoke()
        self.smoke.side_effect = [RuntimeError("unavailable"), None]
        result = self.invoke("recover", release=OLD, operation=RECOVERY)
        self.assertEqual(result, self.invoke("recover", release=OLD, operation=RECOVERY))
        self.assertEqual(daily.current("stg")[1]["version"], OLD)
        self.assertFalse((ops.state_dir("stg") / "pending.json").exists())

    def test_rollback_and_recovery_restart_interruptions_resume_same_intent(self):
        self.invoke()
        self.service.side_effect = KeyboardInterrupt()
        with self.assertRaises(KeyboardInterrupt):
            self.invoke("rollback", release=OLD, operation=RECOVERY)
        self.smoke.side_effect = RuntimeError("process not restarted")
        resumed = "e" * 32
        with self.assertRaises(KeyboardInterrupt):
            self.invoke("recover", release=NEW, operation=resumed)
        self.service.side_effect = None
        self.smoke.side_effect = [RuntimeError("process not restarted"), None]
        result = self.invoke("recover", release=NEW, operation=resumed)
        self.assertEqual(result["recoveredOperation"], RECOVERY)
        self.assertEqual(daily.current("stg")[1]["version"], NEW)

    def test_pin_recovery_restores_configuration_byte_for_byte(self):
        path = ops.ETC / "stg.env"
        path.write_bytes(b"# preserve format\r\nGAME_DATASET_VERSION=old-pin\r\n")
        original = path.read_bytes()
        self.smoke.side_effect = RuntimeError("bad readiness")
        with self.assertRaises(RuntimeError):
            self.invoke("pin", release=OLD, dataset="new-pin")
        self.assertIn(b"new-pin", path.read_bytes())
        self.smoke.side_effect = None
        self.invoke("recover", release=OLD, operation=RECOVERY)
        self.assertEqual(path.read_bytes(), original)

    def test_database_target_conflict_stops_before_query(self):
        path = ops.ETC / "stg.env"
        path.write_text("DATABASE_URL=postgresql://f1dg3_prod_app@127.0.0.1:5432/f1dg3_prod\n")
        with self.assertRaisesRegex(RuntimeError, "isolated database"):
            ops.check_target(self.cfg, "stg")
        ops.sql.assert_not_called()

    def test_missing_dataset_and_invalid_backup_reject_before_switch(self):
        with patch.object(ops, "sql", return_value="f"), self.assertRaisesRegex(RuntimeError, "absent"):
            self.invoke("pin", release=OLD, dataset="missing")
        with patch.object(daily, "backup_proof", side_effect=RuntimeError("invalid backup")), \
                self.assertRaisesRegex(RuntimeError, "backup"):
            self.invoke(env="prod")
        self.service.assert_not_called()

    def test_backup_verification_failure_creates_no_usable_receipt(self):
        self.grant(self.invoke("backup", "prod", OLD, execute=False))
        self.dump.side_effect = RuntimeError("restore failed")
        with self.assertRaises(RuntimeError):
            self.invoke("backup", "prod", OLD)
        record = ops.load(ops.state_dir("prod") / "operations" / (OPERATION + ".json"))
        self.assertEqual(record["failedPhase"], "backup-verification")
        self.assertNotIn("receipt", record)
        self.service.assert_not_called()

    def test_status_without_lock_and_plan_never_mutate(self):
        snapshot = sorted(self.root.rglob("*"))
        with patch.object(ops.os, "geteuid", create=True, return_value=0), patch.object(ops, "locked") as lock, \
                contextlib.redirect_stdout(io.StringIO()) as output:
            daily.main(["status", "stg"])
            lock.assert_not_called()
        self.assertEqual(json.loads(output.getvalue())["environment"], "stg")
        self.invoke(execute=False)
        self.assertEqual(snapshot, sorted(self.root.rglob("*")))

    def test_both_environments_fail_before_effect_on_lock_contention(self):
        with patch.object(ops.os, "geteuid", create=True, return_value=0), patch.object(ops, "config", return_value=self.cfg), \
                patch.object(ops, "locked", side_effect=RuntimeError("already running")):
            for env in ops.ENVIRONMENTS:
                with self.assertRaisesRegex(RuntimeError, "already running"):
                    daily.main(["promote", env, NEW, OPERATION, BACKUP if env == "prod" else "-"])
        self.context.assert_not_called()
        self.service.assert_not_called()

    def test_effective_target_and_production_lifecycle_are_required(self):
        with patch.object(ops, "check_target"), patch.object(ops, "run", return_value=subprocess.CompletedProcess(
                [], 0, stdout="User=f1dg3_stg\nId=f1-dual@stg.service\n")):
            with self.assertRaisesRegex(RuntimeError, "lifecycle record is missing"):
                self.real_context(self.cfg, "prod")
            ops.save(ops.state_dir("prod") / "first-prod.json", {"phase": "PUBLIC_VERIFIED"})
            with self.assertRaisesRegex(RuntimeError, "systemd target"):
                self.real_context(self.cfg, "prod")

    def test_runtime_extra_file_and_archive_tamper(self):
        runtime = self.root / "sealed"
        runtime.mkdir()
        payload = runtime / "file"
        payload.write_text("ok")
        (runtime / "extra").write_text("no")
        archive = self.root / "payload.tgz"
        with tarfile.open(archive, "w:gz") as tar:
            for name, kind, mode in ((".", tarfile.DIRTYPE, 0o555), ("file", tarfile.REGTYPE, 0o444)):
                entry = tarfile.TarInfo(name)
                entry.type, entry.mode = kind, mode
                if name == "file":
                    entry.size = 2
                tar.addfile(entry, io.BytesIO(b"ok") if entry.size else None)
        class Info:
            st_uid = st_gid = 0
            def __init__(self, path):
                self.st_mode = (0o555 if path.is_dir() else 0o444)
        with patch.object(Path, "lstat", lambda path: Info(path)), patch.object(ops, "run") as command:
            with self.assertRaisesRegex(RuntimeError, "extra paths"):
                ops.verify_runtime(archive, runtime)
            command.assert_not_called()

    real_context = staticmethod(daily.context)
