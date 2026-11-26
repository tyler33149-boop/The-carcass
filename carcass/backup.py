"""Keep the SQLite database safe on hosts with a throwaway disk.

On start, if there's no local database yet, the last copy is pulled from the bucket.
While running, a consistent snapshot is pushed every few minutes and once more at shutdown.
Off unless a bucket and keys are configured, or (on Cloudflare) the Worker's backup address.
"""

import asyncio
import logging
import sqlite3
import tempfile
from pathlib import Path

from . import config, db

log = logging.getLogger("carcass.backup")


def _s3() -> bool:
    return bool(config.BACKUP_BUCKET and config.BACKUP_ENDPOINT
                and config.BACKUP_ACCESS_KEY and config.BACKUP_SECRET_KEY)


def _bridge() -> bool:
    return bool(config.BACKUP_URL and config.BACKUP_TOKEN)


def enabled() -> bool:
    return _bridge() or _s3()


def _bridge_get(dest: Path) -> bool:
    """Fetch the last backup through the Worker. True if one was saved, False if there is none yet.
    Any other failure raises: starting empty would let the next backup overwrite the real one."""
    import time

    import httpx

    last = None
    for attempt in range(5):
        try:
            r = httpx.get(config.BACKUP_URL, headers={"X-Carcass-Backup": config.BACKUP_TOKEN}, timeout=60)
            if r.status_code == 404:
                return False
            r.raise_for_status()
            dest.write_bytes(r.content)
            return True
        except Exception as e:
            last = e
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Couldn't reach the backup, so the app won't start empty: {last}")


def _bridge_put(path: Path) -> None:
    import httpx

    r = httpx.put(config.BACKUP_URL, content=path.read_bytes(), timeout=120,
                  headers={"X-Carcass-Backup": config.BACKUP_TOKEN, "Content-Type": "application/octet-stream"})
    r.raise_for_status()


def client():
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=config.BACKUP_ENDPOINT,
        aws_access_key_id=config.BACKUP_ACCESS_KEY,
        aws_secret_access_key=config.BACKUP_SECRET_KEY,
        region_name="auto",
    )


def restore() -> bool:
    """Download the last backup if this machine has no database. Returns True if restored."""
    if not enabled() or config.DB_PATH.exists():
        return False
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = config.DB_PATH.with_suffix(".download")
    if _bridge():
        if not _bridge_get(tmp):
            log.info("No backup yet: first start")
            return False
        tmp.replace(config.DB_PATH)
        log.info("Restored database from backup")
        return True
    try:
        client().download_file(config.BACKUP_BUCKET, config.BACKUP_KEY, str(tmp))
    except Exception as e:  # first ever start: nothing to restore yet
        log.info("No backup restored (%s)", e)
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(config.DB_PATH)
    log.info("Restored database from backup")
    return True


def snapshot() -> bool:
    """Upload a consistent copy of the live database. Returns True on success."""
    if not enabled() or db._conn is None:
        return False
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "snapshot.db"
        dst = sqlite3.connect(path)
        try:
            with db._lock:
                db._conn.backup(dst)
        finally:
            dst.close()
        try:
            if _bridge():
                _bridge_put(path)
            else:
                client().upload_file(str(path), config.BACKUP_BUCKET, config.BACKUP_KEY)
        except Exception:
            log.exception("Backup upload failed")
            return False
    return True


async def loop() -> None:
    while True:
        await asyncio.sleep(config.BACKUP_EVERY_SECONDS)
        await asyncio.to_thread(snapshot)
