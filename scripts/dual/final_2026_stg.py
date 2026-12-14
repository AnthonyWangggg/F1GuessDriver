#!/usr/bin/python3
"""Fixed STG job entry point, installed only for one independently approved operation."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path("/srv/f1-final-2026-stg")
INPUT = ROOT / "inputs"
TOOL = ROOT / "tool"
ROLE = "f1_final_2026_stg"
NODE = Path("/opt/f1-dual-toolchain/bin/node")
CONTENT = "e39fab6ca7a6962696136547de88910415d555e20b985b3846abb81f35dece81"
PIN = "f1-2026-11-25-c0137d534efe1534"
FILES = {
    "f1db-json-splitted.zip": "05ed5fda08177dfd69eae523955acbf46c032f5cdf01315388463bcc7f9c681e",
    "review.json": "e8d3a1c951a314c86f56f49926ef122ef7be521291536bcaec87429f67d67d48",
    "adjudication.json": "460014bc514edaa3b5b792862554e3a899ac76eb0992988413264abcfbb77888",
    "certified-export.json": "c78fd074c33986f233df5555afa3585bb4268c1553963a7d6bba5e29675a56b0",
}
HEX = "[0-9a-f]{64}"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def hash_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def trusted(path, *, directory=False):
    info = path.lstat()
    require(not path.is_symlink() and info.st_uid == 0 and not info.st_mode & 0o022
            and (path.is_dir() if directory else path.is_file()), "Untrusted sealed path")
    return path


def validate_grant(grant, now):
    fields = {
        "environment", "database", "port", "role", "executor", "approver", "operation",
        "notBefore", "expiresAt", "release", "generation", "oldPin", "journal",
        "configSha256", "artifactManifestSha256", "cluster", "databaseOid", "contentHash", "backupProofSha256",
        "baselineSha256", "toolManifestSha256", "nodeSha256", "publicationProofSha256",
    }
    require(grant.keys() == fields, "Incomplete or unexpected approval")
    require((grant["environment"], grant["database"], grant["port"], grant["role"]) ==
            ("stg", "f1dg3_stg", 5432, ROLE), "Wrong job target")
    require(grant["oldPin"] == PIN and grant["contentHash"] == CONTENT, "Wrong frozen candidate")
    require(re.fullmatch(r"[0-9a-f]{32}", grant["operation"]), "Bad operation identifier")
    require(re.fullmatch(r"generation-[0-9a-f]{32}", grant["generation"]), "Bad generation")
    require(re.fullmatch(r"[0-9a-f]{40}-" + HEX, grant["release"]), "Bad release")
    require(all(re.fullmatch(HEX, grant[k]) for k in (
        "configSha256", "artifactManifestSha256", "backupProofSha256", "baselineSha256", "toolManifestSha256",
        "nodeSha256", "publicationProofSha256")), "Unbound digest")
    require(grant["executor"] == "f1release-stg" and
            re.fullmatch(r"[a-zA-Z0-9_.-]{1,64}", grant["approver"]) and
            grant["executor"] != grant["approver"], "Execution and approval must be separate")
    start, end = (dt.datetime.fromisoformat(grant[k]) for k in ("notBefore", "expiresAt"))
    require(start.tzinfo and end.tzinfo and start <= now < end
            and end-start <= dt.timedelta(hours=2), "Operation outside approved window")
    journal = grant["journal"]
    require(len(journal) == 15 and all(re.fullmatch(HEX, h) and type(t) is int
                                     for h, t in journal), "Invalid migration journal")
    require(type(grant["databaseOid"]) is int and grant["databaseOid"] > 0
            and re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", grant["cluster"]), "Unbound cluster")


def claim(directory, operation, grant_digest):
    with (directory / (operation + ".intent")).open("x", encoding="utf-8") as marker:
        marker.write(grant_digest + "\n")
        marker.flush()
        os.fsync(marker.fileno())
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def main():
    require(sys.platform == "linux" and os.geteuid() == 0 and len(sys.argv) == 1,
            "Invoke only via the approved Linux administrator job")
    for d in (ROOT.parent, ROOT, INPUT, TOOL, ROOT / "receipts"):
        trusted(d, directory=True)
    approval = trusted(ROOT / "approval.json")
    grant = json.loads(approval.read_bytes())
    validate_grant(grant, dt.datetime.now(dt.timezone.utc))
    for name, sha in FILES.items():
        require(hash_file(trusted(INPUT / name)) == sha, "Frozen input changed")
    for file, key in (("backup-proof.json", "backupProofSha256"),
                      ("publication-proof.json", "publicationProofSha256"),
                      ("tool-manifest.json", "toolManifestSha256")):
        require(hash_file(trusted(ROOT / file)) == grant[key], "Approval evidence changed")
    require(NODE.is_file() and hash_file(NODE) == grant["nodeSha256"], "Node binary changed")
    manifest = json.loads((ROOT / "tool-manifest.json").read_bytes())
    actual = {}
    for base, dirs, files in os.walk(TOOL):
        for name in dirs:
            trusted(Path(base, name), directory=True)
        for name in files:
            item = trusted(Path(base, name))
            actual[item.relative_to(TOOL).as_posix()] = hash_file(item)
    require(actual == manifest, "Frozen tool tree differs")
    require(".env" not in actual and "apps/server/.env" not in actual,
            "Unexpected runtime configuration in the sealed tool")

    sys.path.insert(0, "/usr/local/lib/f1-dual")
    import operations
    import release

    from pwd import getpwnam
    executor = getpwnam(grant["executor"])
    require(os.environ.get("SUDO_USER") == executor.pw_name
            and os.environ.get("SUDO_UID") == str(executor.pw_uid)
            and executor.pw_uid != 0, "Invoker does not match the approved executor")
    account = getpwnam(ROLE)
    require(account.pw_uid != 0 and account.pw_gid != 0, "Unexpected maintenance identity")
    with release.locked():
        cfg = release.config()
        operations.context(cfg, "stg")
        require(cfg["pgPort"] == 5432 and cfg["nodeSha256"] == grant["nodeSha256"]
                and not (release.state_dir("stg") / "pending.json").exists(),
                "Deployment baseline unavailable")
        generation, active = operations.current("stg")
        require(generation == grant["generation"] and active["version"] == grant["release"],
                "Active release changed")
        _, evidence, _ = operations.artifact(cfg, grant["release"], False, False, allow_adopted=True)
        require(evidence["manifestSha256"] == grant["artifactManifestSha256"], "Active manifest changed")
        require(release.digest(release.ETC / "stg.env") == grant["configSha256"]
                and operations.pin(cfg, "stg")[0] == PIN, "Old pin or active configuration changed")
        require(release.live_journal(5432, "stg") == grant["journal"], "Migration drift")
        proof = json.loads((ROOT / "backup-proof.json").read_bytes())
        require(re.fullmatch(HEX, proof.get("independentRestoreSha256", "")), "Missing independent restore proof")
        actual_backup = operations.backup_proof("stg", proof.get("id"), grant["release"], PIN, grant["journal"])
        require(actual_backup["sha256"] == proof.get("receiptSha256"), "Backup receipt changed")
        validate_grant(grant, dt.datetime.now(dt.timezone.utc))
        receipts = ROOT / "receipts"
        claim(receipts, grant["operation"], hash_file(approval))
        with (receipts / (grant["operation"] + ".log")).open("x", encoding="utf-8") as log:
            result = subprocess.run(
                [str(NODE), "--import", "tsx", "scripts/import-final-2026-stg.ts"],
                cwd=TOOL, env={"PATH": "/usr/bin:/bin", "TZ": "UTC", "LC_ALL": "C.UTF-8"},
                user=account.pw_uid, group=account.pw_gid, extra_groups=[],
                input=json.dumps(grant), text=True, stdout=log, stderr=subprocess.STDOUT,
                timeout=300, check=False,
            )
            log.flush()
            os.fsync(log.fileno())
        require(result.returncode == 0, "Job failed; preserve intent and inspect server state")


if __name__ == "__main__":
    main()


