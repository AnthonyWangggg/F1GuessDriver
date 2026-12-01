"""Daily release operations and their durable, environment-bound receipts."""

import contextlib
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess

import release as ops

ID = re.compile(r"[a-f0-9]{32}")
DATASET = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}")
BACKUP = re.compile(r"[0-9]{8}T[0-9]{6}Z-[a-f0-9]{8}")
ACTIONS = ("promote", "rollback", "recover", "pin", "backup", "smoke-write")


def utc():
    return dt.datetime.now(dt.timezone.utc)


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def secure(path, directory=False, private=False):
    info = path.lstat()
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    ops.require(expected(info.st_mode) and info.st_uid == 0 and info.st_gid == 0 and
                not info.st_mode & (0o077 if private else 0o022),
                "Unexpected trusted path owner, type or permissions")
    return path


def trusted(path):
    for parent in reversed(path.parents):
        secure(parent, directory=True)
    return secure(path, private=True)


def trusted_record(path):
    ops.require(path.is_file(), "Required independent approval or evidence is missing")
    return ops.load(trusted(path))


def context(cfg, env):
    if env == "prod":
        base = ops.state_dir(env)
        phase_path = base / "first-prod.json"
        ops.require(phase_path.is_file(), "Production lifecycle record is missing")
        phase = trusted_record(phase_path)
        ops.require(phase.get("phase") == "PUBLIC_VERIFIED" and
                    not (base / "edge-pending.json").exists() and
                    not (base / "plan-rebind-pending.json").exists(),
                    "Production lifecycle is not publicly verified")
    ops.check_target(cfg, env)
    props = ops.run("/usr/bin/systemctl", "show", "--no-pager",
                    "-p", "Id,User,Group,WorkingDirectory,EnvironmentFiles,PassEnvironment,UnsetEnvironment,ExecStart,ExecStartPre,ExecStartPost",
                    f"f1-dual@{env}.service", capture_output=True, text=True, timeout=10).stdout
    values = dict(line.split("=", 1) for line in props.splitlines() if "=" in line)
    ops.require(values.get("Id") == f"f1-dual@{env}.service" and
                values.get("User") == values.get("Group") == ops.db(env) and
                values.get("WorkingDirectory") == str(ops.state_dir(env) / "active/current") and
                values.get("EnvironmentFiles") == f"{ops.ETC / (env + '.env')} (ignore_errors=no)" and
                not any(values.get(name) for name in ("PassEnvironment", "UnsetEnvironment", "ExecStartPre", "ExecStartPost")) and
                f"argv[]={ops.BIN}/node apps/server/dist/index.js ;" in values.get("ExecStart", ""),
                "Effective systemd target differs from the approved environment")


def current(env, pending=False):
    base = ops.state_dir(env)
    for folder in (ops.ROOT, base.parent, base):
        secure(folder, directory=True)
    pointer = base / "active"
    target = ops.pointer_target(pointer)
    if target is None:
        ops.require(not pointer.exists(), "Invalid active pointer")
        return None, {}
    folder = Path(target)
    ops.require(folder.parent == base and re.fullmatch(r"generation-[a-f0-9]{32}", folder.name),
                "Active generation does not belong to this environment")
    secure(folder, directory=True)
    receipt = ops.load(secure(folder / "receipt.json"))
    ops.require(receipt.get("environment") == env and
                receipt.get("result") in (("PASS", "PENDING") if pending else ("PASS",)) and
                ops.pointer_target(folder / "current") == str(ops.version(receipt.get("version")) / "runtime"),
                "Active receipt and runtime do not match the environment")
    return folder.name, receipt


def pin(cfg, env, version=None):
    path = ops.ETC / (env + ".env")
    trusted(path)
    lines = path.read_bytes().decode("utf-8").splitlines(keepends=True)
    pins = [line.rstrip("\r\n").partition("=")[2] for line in lines
            if line.startswith("GAME_DATASET_VERSION=")]
    ops.require(len(pins) == 1 and DATASET.fullmatch(pins[0]), "Missing or invalid explicit dataset pin")
    if version is not None:
        ops.require(DATASET.fullmatch(version), "Invalid dataset pin")
    target = version or pins[0]
    # The validated alphabet contains no SQL quoting characters.
    ops.require(ops.sql(cfg["pgPort"], ops.db(env), f"""
        SELECT current_database() = '{ops.db(env)}' AND EXISTS (
          SELECT 1 FROM public.dataset_versions d
          WHERE d.version = '{target}' AND d.validation_status = 'valid' AND d.rules_version = 'v3'
          AND EXISTS (SELECT 1 FROM public.driver_stats s WHERE s.dataset_version = d.version AND s.eligible));
        """) == "t", "Dataset snapshot is absent or ineligible for this environment")
    return pins[0], lines


def pin_content(lines, version):
    return "".join("GAME_DATASET_VERSION=" + version + line[len(line.rstrip("\r\n")):]
                   if line.startswith("GAME_DATASET_VERSION=") else line for line in lines)


def assign_pin(env, lines, version):
    path = ops.ETC / (env + ".env")
    ops.replace_durable(path, lambda stream: stream.write(pin_content(lines, version)), 0o600)


def artifact(cfg, release, production, require_stg, allow_adopted=False):
    runtime, manifest = ops.verify(release)
    folder = ops.version(release)
    manifest_sha = ops.digest(folder / "manifest.json")
    identity = {key: manifest.get(key) for key in
                ("commit", "sha256", "sourceSha256", "lockSha256", "node", "nodeSha256", "pnpm", "buildStrategy")}
    proof = None
    if production or require_stg or (allow_adopted and not all(identity.values())):
        proof = trusted_record(ops.ETC / "release-review" / "artifacts" / (release + ".json"))
    adopted = bool(proof and proof.get("mode") == "adopted")
    if adopted:
        ops.require(allow_adopted and not require_stg and
                    all(value is None or proof.get(key) == value for key, value in identity.items()),
                    "Legacy adoption is limited to exact existing or recovery releases")
        identity = {key: proof.get(key) for key in identity}
    ops.require(identity["commit"] == release.split("-")[0] and
                identity["sha256"] == release.split("-")[1] and
                all(ops.HEX.fullmatch(identity[key] or "") for key in
                    ("sourceSha256", "lockSha256", "nodeSha256", "buildStrategy")) and
                re.fullmatch(r"24\.\d+\.\d+", identity["node"] or "") and identity["pnpm"] == "11.25.0" and
                (adopted or (identity["node"], identity["nodeSha256"], identity["buildStrategy"]) ==
                 (cfg["nodeVersion"], cfg["nodeSha256"], ops.build_strategy())),
                "Artifact provenance or build policy differs")
    evidence = {"release": release, "manifestSha256": manifest_sha, **identity}
    stg_sha = None
    if proof:
        modes = {"mode": "adopted"} if adopted else {}
        publication = proof.get("publication")
        ops.require(publication in (("PASS",) if production or adopted else ("PASS", "NOT_REQUESTED")) and
                    proof == {**evidence, "sourceReview": "PASS", "publication": publication, **modes},
                    "Independent source and publication proof does not match the artifact")
    if production:
        ops.publication_ready(runtime, manifest)
        if require_stg:
            receipt_path = ops.ROOT / "accepted" / (release + ".json")
            receipt = trusted_record(receipt_path)
            ops.require(all(receipt.get(key) == val for key, val in {
                "environment": "stg", "result": "PASS", "version": release,
                "sha256": identity["sha256"], "manifestSha256": manifest_sha,
                "businessSmoke": "PASS"}.items()), "Exact artifact has not passed STG business smoke")
            stg_sha = ops.digest(receipt_path)
    return runtime, evidence, stg_sha


def backup_proof(env, identifier, rollback_version, dataset, journal):
    ops.require(isinstance(identifier, str) and BACKUP.fullmatch(identifier), "Verified backup ID required")
    folder = ops.ROOT / "backups" / env / identifier
    receipt_path = folder / "receipt.json"
    receipt = trusted_record(receipt_path)
    ops.require(receipt.get("id") == identifier and receipt.get("database") == ops.db(env) and
                receipt.get("before", {}).get("version") == rollback_version and
                receipt.get("dataset") == dataset and receipt.get("journalSha256") == fingerprint(journal) and
                receipt.get("validation") == "restore in independent socket-only cluster" and
                ops.digest(trusted(folder / "database.dump")) == receipt.get("sha256"),
                "Backup evidence does not bind the rollback point")
    return {"id": identifier, "sha256": ops.digest(receipt_path)}


def approval(env, operation):
    return trusted_record(ops.ETC / "release-review" / "operations" / env / (operation + ".json"))


def authorize(grant, request, actor):
    ops.require(grant.get("request") == request and grant.get("executor") == actor and
                isinstance(grant.get("approver"), str) and grant["approver"] != actor and grant["approver"],
                "Operation approval does not match the exact plan or executor")
    expires = dt.datetime.fromisoformat(grant["expiresAt"])
    ops.require(expires.tzinfo is not None and utc() < expires, "Operation approval expired")


def stage(path, record, phase, **detail):
    record.update(detail, phase=phase, updatedAt=utc().isoformat())
    record["history"].append({"phase": phase, "utc": record["updatedAt"]})
    ops.save(path, record)


def operation_path(env, operation):
    directory = ops.state_dir(env) / "operations"
    directory.mkdir(mode=0o700, exist_ok=True)
    secure(directory, directory=True, private=True)
    ops.sync_directory(directory.parent)
    return directory / (operation + ".json")


def transition(cfg, env, request, runtime, old, dataset_lines, record, entry, pending):
    action = request["action"]
    release = request["artifact"]["release"]
    base = ops.state_dir(env)
    if action == "promote":
        stage(entry, record, "migration")
        ops.compatible(cfg, env, release, runtime, old.get("version"), apply=True)
    stage(entry, record, "switch")
    folder = base / ("generation-" + record["operation"])
    folder.mkdir(mode=0o755)
    folder.chmod(0o755)
    ops.sync_directory(base)
    ops.link(folder / "current", runtime)
    marker = folder / "version.txt"
    ops.replace_durable(marker, lambda stream: stream.write(release + "\n"), 0o444)
    receipt = {"action": action, "environment": env, "version": release,
               "sha256": request["artifact"]["sha256"], "manifestSha256": request["artifact"]["manifestSha256"],
               "previous": old.get("version"), "backup": request["backup"], "result": "PENDING",
               "dataset": request["targetDataset"], "operation": record["operation"], "businessSmoke": "NOT_RUN"}
    ops.save(folder / "receipt.json", receipt)
    if action == "pin":
        assign_pin(env, dataset_lines, request["targetDataset"])
    ops.link(base / "active", folder)
    stage(entry, record, "start")
    ops.service(env, "restart")
    stage(entry, record, "readiness")
    ops.smoke(cfg, env, release, active_business=False, expected_dataset=request["targetDataset"])
    stage(entry, record, "commit")
    receipt.update(result="PASS", time=utc().isoformat())
    ops.save(folder / "receipt.json", receipt)
    stage(entry, record, "committed", receipt=receipt)
    ops.unlink_durable(pending)
    return receipt


def restore_pointer(cfg, env, request, old_pending, original, entry, record):
    base = ops.state_dir(env)
    payload = old_pending["request"]
    release = request["artifact"]["release"]
    target = base / payload["activeGeneration"]
    old_receipt = ops.load(secure(target / "receipt.json"))
    ops.require(old_receipt.get("environment") == env and old_receipt.get("version") == release and
                old_receipt.get("result") == "PASS" and
                ops.pointer_target(target / "current") == str(ops.version(release) / "runtime"),
                "Recovery target is not the original verified generation")
    stage(entry, record, "recovery-switch")
    live_pin, lines = pin(cfg, env, payload["dataset"])
    if live_pin != payload["dataset"]:
        ops.require(live_pin == payload["targetDataset"] and payload["action"] == "pin",
                    "Dataset pin changed outside the failed operation")
        assign_pin(env, lines, payload["dataset"])
    ops.require(ops.digest(ops.ETC / (env + ".env")) == payload["configSha256"],
                "Restored deployment configuration does not match the original evidence")
    if original != target.name:
        ops.link(base / "active", target)
    stage(entry, record, "recovery-readiness")
    try:
        ops.smoke(cfg, env, release, active_business=False, expected_dataset=payload["dataset"])
    except (RuntimeError, OSError, subprocess.SubprocessError):
        ops.service(env, "restart")
        ops.smoke(cfg, env, release, active_business=False, expected_dataset=payload["dataset"])
    result = {"result": "PASS", "environment": env, "version": release,
              "recoveredOperation": old_pending["operation"]}
    stage(entry, record, "committed", receipt=result)
    ops.unlink_durable(base / "pending.json")
    return result


def plan(cfg, env, action, release, dataset, operation, backup_id, actor, execute=False):
    base = ops.state_dir(env)
    pending = base / "pending.json"
    context(cfg, env)
    pointer, old = current(env, pending=pending.exists())
    ops.require(env != "prod" or pointer, "Production active generation is absent")
    entry = base / "operations" / (operation + ".json")
    prior = trusted_record(entry) if execute and entry.exists() else None
    if prior:
        request = prior["request"]
        ops.require(prior["actor"] == actor and request["action"] == action and request["environment"] == env and
                    request["artifact"]["release"] == release and (dataset is None or request["targetDataset"] == dataset) and
                    (request["backup"] or {}).get("id") == backup_id,
                    "Operation ID is already used by a different request")
        if prior["phase"] == "committed":
            if pending.exists() and ops.load(pending)["operation"] in (operation, prior.get("originalOperation")):
                ops.unlink_durable(pending)
            return prior["receipt"]
        ops.require(action == "recover", "Operation already consumed; inspect the pending transaction")
    ops.require(action == "recover" or not pending.exists(), "Pending transaction requires explicit recovery")
    failed = trusted_record(pending) if pending.exists() else None
    ops.require(action != "recover" or failed and failed["request"]["environment"] == env and
                failed["request"]["rollbackRelease"] == release and failed["request"]["activeGeneration"] and
                pointer in (failed["request"]["activeGeneration"], "generation-" + failed["operation"]),
                "No matching recoverable transaction")
    if failed:
        ops.require(ID.fullmatch(failed["operation"]), "Invalid original operation identifier")
        failure_record = trusted_record(base / "operations" / (failed["operation"] + ".json"))
        ops.require(failure_record["request"] == failed["request"] and
                    failure_record["approvalSha256"] == failed["approvalSha256"] and
                    failure_record["phase"] != "committed", "Original operation is committed or disagrees with its intent")
    runtime, evidence, stg_sha = artifact(cfg, release, env == "prod", action == "promote",
                                         allow_adopted=action != "promote")
    journal = ops.live_journal(cfg["pgPort"], env)
    pinned, lines = pin(cfg, env, dataset)
    target_pin = dataset or (failed["request"]["dataset"] if failed else pinned)
    config_path = ops.ETC / (env + ".env")
    if action == "recover":
        failed_request = failed["request"]
        pin(cfg, env, failed_request["dataset"])
        ops.require(journal in (failed_request["journal"], failed_request["targetJournal"]) and
                    pinned in (failed_request["dataset"], failed_request["targetDataset"]) and
                    ops.digest(config_path) in (failed_request["configSha256"], failed_request["targetConfigSha256"]),
                    "Current journal, dataset or configuration is outside the pending operation")
        ops.compatible(cfg, env, release, runtime, failed_request["artifact"]["release"], rollback=True)
    elif action == "rollback":
        ops.require(old.get("previous") == release, "Rollback target is not the recorded previous release")
        ops.compatible(cfg, env, release, runtime, old["version"], rollback=True)
    elif action == "promote":
        ops.require(old.get("version") != release, "Release is already active")
        ops.compatible(cfg, env, release, runtime, old.get("version"))
    else:
        ops.require(old.get("version") == release and ops.journal(runtime) == journal,
                    "Operation release or journal does not match the running environment")
    if action == "pin":
        ops.require(target_pin != pinned, "Dataset is already pinned")
    rollback = failed["request"]["rollbackRelease"] if failed else old.get("version")
    proof = None
    if (env == "prod" and action != "backup") or backup_id is not None:
        initial = failed["request"] if failed else {"dataset": pinned, "journal": journal}
        proof = backup_proof(env, backup_id, rollback, initial["dataset"], initial["journal"])
    request = {"operation": operation, "action": action, "environment": env, "activeGeneration": pointer,
               "artifact": evidence, "stgReceiptSha256": stg_sha, "journal": journal,
               "targetJournal": ops.journal(runtime) if action == "promote" else journal,
               "dataset": pinned, "targetDataset": target_pin, "rollbackRelease": rollback, "backup": proof,
               "configSha256": ops.digest(config_path), "pendingSha256": ops.digest(pending) if failed else None}
    if action == "pin":
        request["targetConfigSha256"] = hashlib.sha256(pin_content(lines, target_pin).encode()).hexdigest()
    else:
        request["targetConfigSha256"] = request["configSha256"]
    if not execute:
        return request
    grant = approval(env, operation) if env == "prod" else None
    if prior:
        # Recovery may have already restored the pin or pointer. Reauthorize the original
        # recovery intent and permit only the states it could have reached.
        reviewed = prior["request"]
        for key in ("activeGeneration", "dataset", "configSha256", "targetConfigSha256"):
            request[key] = reviewed[key]
    if grant:
        authorize(grant, request, actor)
    entry = operation_path(env, operation)
    record = prior or {"operation": operation, "actor": actor, "request": request, "history": [],
                       "approvalSha256": fingerprint(grant) if grant else None,
                       "originalOperation": failed["operation"] if failed else None}
    ops.require(not prior or prior["approvalSha256"] == (fingerprint(grant) if grant else None),
                "Recovery authorization changed")
    if not prior:
        stage(entry, record, "intent")
    try:
        if action == "recover":
            return restore_pointer(cfg, env, request, failed, pointer, entry, record)
        if action in ("backup", "smoke-write"):
            stage(entry, record, "backup-verification" if action == "backup" else "business-smoke")
            if action == "backup":
                identifier = ops.backup(cfg, env, pinned, journal)
                result = {"id": identifier}
            else:
                ops.smoke(cfg, env, release, active_business=True, expected_dataset=pinned)
                result = {**old, "manifestSha256": evidence["manifestSha256"], "businessSmoke": "PASS", "dataset": pinned,
                          "smokeOperation": operation, "smokeTime": utc().isoformat()}
                ops.save(ops.ROOT / "accepted" / (release + ".json"), result)
            stage(entry, record, "committed", receipt=result)
            return result
        ops.save(pending, record)
        return transition(cfg, env, request, runtime, old, lines, record, entry, pending)
    except Exception as error:
        if record["phase"] != "committed":
            stage(entry, record, "stopped", failedPhase=record["phase"], failure=type(error).__name__)
        raise RuntimeError("Operation stopped; inspect its private receipt before explicit recovery") from None


def parse(args):
    ops.require(len(args) >= 2 and args[1] in ops.ENVIRONMENTS, "Specify stg or prod explicitly")
    action, env, *args = args
    if action == "status":
        ops.require(not args, "Usage: status ENV")
        return action, env, args
    if action == "build":
        ops.require(env == "stg" and len(args) == 3, "Usage: build stg COMMIT LOCK_SHA SOURCE_SHA")
        ops.require(re.fullmatch(r"[a-f0-9]{40}", args[0]) and ops.HEX.fullmatch(args[1]) and
                    ops.HEX.fullmatch(args[2]), "Invalid build source identifiers")
        return action, env, args
    command = args.pop(0) if action == "plan" and args else action
    ops.require(command in ACTIONS and (command != "smoke-write" or env == "stg"), "Invalid daily operation")
    ops.require(len(args) == (4 if command == "pin" else 3), "Specify RELEASE [DATASET] OPERATION BACKUP_ID_OR_DASH")
    release, *args = args
    ops.version(release)
    dataset = args.pop(0) if command == "pin" else None
    operation, backup_id = args
    ops.require(ID.fullmatch(operation) and (backup_id == "-" or BACKUP.fullmatch(backup_id)) and
                (dataset is None or DATASET.fullmatch(dataset)), "Invalid operation identifier, backup or dataset")
    ops.require(command != "backup" or backup_id == "-", "Backup creation takes '-' for the prior backup")
    ops.require(env != "prod" or command == "backup" or backup_id != "-", "Production requires a verified backup ID")
    return action, env, (command, release, dataset, operation, None if backup_id == "-" else backup_id)


def main(args):
    action, env, values = parse(args)
    ops.require(os.geteuid() == 0, "Use the installed privileged controller")
    if action == "status":
        generation, receipt = current(env, pending=True)
        pending = ops.state_dir(env) / "pending.json"
        txn = trusted_record(pending) if pending.exists() else None
        if txn:
            entry = ops.state_dir(env) / "operations" / (txn["operation"] + ".json")
            progress = trusted_record(entry).get("phase") if entry.exists() else txn.get("phase")
        else:
            progress = None
        print(json.dumps({"environment": env, "generation": generation, "release": receipt.get("version"),
                          "operation": txn.get("operation") if txn else None, "phase": progress}))
        return
    actor = os.environ.get("SUDO_USER") or "root"
    ops.require(re.fullmatch(r"[a-zA-Z0-9_.-]{1,64}", actor), "Invalid executor identity")
    with (contextlib.nullcontext() if action == "plan" else ops.locked()):
        cfg = ops.config()
        if action == "build":
            print(ops.build(cfg, *values))
        else:
            print(json.dumps(plan(cfg, env, *values, actor, execute=action != "plan"), sort_keys=True))
