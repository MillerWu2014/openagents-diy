"""Drop one conversation's stored files. The project folder on disk is not touched."""
import json
import logging
import os
import re
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import EventRecord, FileRecord
from app.storage import get_file_store

logger = logging.getLogger(__name__)
_SAFE = re.compile(r"[^A-Za-z0-9._-]")


def teams_root() -> Path:
    override = os.environ.get("OPENAGENTS_TEAMS_ROOT")
    return Path(override) if override else Path.home() / ".teams"


def purge_channel_storage(db: Session, workspace_id: str, channel_name: str) -> None:
    """Delete this conversation's blobs, transcript, and ~/.teams session files."""
    _purge_files(db, workspace_id, channel_name)
    db.execute(delete(EventRecord).where(
        EventRecord.network_id == str(workspace_id),
        EventRecord.target == f"channel/{channel_name}",
    ))
    _forget_session_files(teams_root(), channel_name)


def _purge_files(db: Session, workspace_id: str, channel_name: str) -> None:
    store = get_file_store()
    records = db.scalars(select(FileRecord).where(
        FileRecord.workspace_id == str(workspace_id),
        FileRecord.channel_name == channel_name,
    )).all()
    for record in records:
        try:
            store.delete(record.storage_key)
        except Exception:
            logger.warning("Could not delete stored file %s", record.storage_key, exc_info=True)
        _remove_empty_parents(store, record.storage_key)
        db.delete(record)


def _remove_empty_parents(store, storage_key: str) -> None:
    base = getattr(store, "base_dir", None)
    if base is None:
        return
    root = Path(base).resolve()
    parent = (root / storage_key).parent
    while parent != parent.parent:
        try:
            parent.resolve().relative_to(root)
        except ValueError:
            return
        if parent == root:
            return
        try:
            parent.rmdir()
        except OSError:
            return
        parent = parent.parent


def _forget_session_files(root: Path, channel_name: str) -> None:
    # ponytail: a running connector can write its in-memory map back over these
    # JSON files. The transcript files removed here stay gone, and a deleted
    # conversation receives no further messages.
    if not root.is_dir():
        return
    safe = _SAFE.sub("_", channel_name).lstrip(".") or "general"
    sessions = root / "sessions"
    session_ids: list[str] = []
    if sessions.is_dir():
        for path in sessions.rglob("*"):
            if not path.is_file() or not _inside(root, path):
                continue
            if path.parent.name == "aider" or path.parent.parent.name == "aider":
                if path.name.startswith(f"{safe}."):
                    path.unlink()
                    continue
            if path.suffix != ".json":
                continue
            session_ids.extend(_drop_channel_key(path, channel_name))
    pi = root / "pi-sessions"
    if pi.is_dir():
        for session_id in session_ids:
            if len(session_id) < 8 or not re.fullmatch(r"[A-Za-z0-9._-]+", session_id):
                continue
            for path in pi.rglob("*"):
                if path.is_file() and session_id in path.name and _inside(root, path):
                    path.unlink()


def _drop_channel_key(path: Path, channel_name: str) -> list[str]:
    try:
        data = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(data, dict) or channel_name not in data:
        return []
    entry = data.pop(channel_name)
    ids = []
    if isinstance(entry, str) and entry:
        ids.append(entry)
    elif isinstance(entry, dict):
        for key in ("sessionId", "session_id"):
            value = entry.get(key)
            if isinstance(value, str) and value:
                ids.append(value)
    if data:
        path.write_text(json.dumps(data))
    else:
        path.unlink()
    return ids


def _inside(root: Path, path: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
    except ValueError:
        return False
    return True
