"""Keep the SQLite database safe on hosts with a throwaway disk.

On start, if there's no local database yet, the last copy is pulled from the bucket.
While running, a consistent snapshot is pushed every few minutes and once more at shutdown.
Off unless a bucket and keys are configured.
"""

import asyncio
import logging
import sqlite3
import tempfile
from pathlib import Path

from . import config, db

log = logging.getLogger("carcass.backup")


def enabled() -> bool:
    return bool(config.BACKUP_BUCKET and config.BACKUP_ENDPOINT
                and config.BACKUP_ACCESS_KEY and config.BACKUP_SECRET_KEY)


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
            client().upload_file(str(path), config.BACKUP_BUCKET, config.BACKUP_KEY)
        except Exception:
            log.exception("Backup upload failed")
            return False
    return True


async def loop() -> None:
    while True:
        await asyncio.sleep(config.BACKUP_EVERY_SECONDS)
        await asyncio.to_thread(snapshot)
