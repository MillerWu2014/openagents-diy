"""What another computer on the network may ask this project.

Loopback keeps the whole API. From anywhere else, an invite can be looked at
and accepted, and a member credential can use that project. The project token
and the local admin routes stay on this computer.
"""

import os
import json
from urllib.parse import parse_qs

from app.services.local_members import token_known

_LOOPBACK = {"127.0.0.1", "::1", "testclient"}


def _enabled() -> bool:
    return os.environ.get("LOCAL_LAN_GUARD") == "1"


def _host(scope) -> str:
    client = scope.get("client")
    return client[0] if client else ""


def _bearer(scope) -> str:
    for key, value in scope.get("headers") or []:
        if key == b"authorization":
            text = value.decode("latin1")
            if text.lower().startswith("bearer "):
                return text[7:].strip()
    if scope.get("path") == "/v1/events/stream":
        return parse_qs(scope.get("query_string", b"").decode()).get("access_token", [""])[0]
    return ""


def _paired_device_may_call(scope) -> bool:
    path = scope.get("path", "")
    if path.startswith("/v1/local"):
        return False
    token = next((v.decode("latin1") for k, v in scope.get("headers", []) if k == b"x-workspace-token"), "")
    if not token and path == "/v1/events/stream":
        token = parse_qs(scope.get("query_string", b"").decode()).get("token", [""])[0]
    if not token:
        return False
    from app.access import resolve_machine_token
    from app.database import SessionLocal
    with SessionLocal() as db:
        workspace, node = resolve_machine_token(db, token)
        # A project machine token is never a remote device credential.
        return workspace is not None and node is not None and not node.scope_channel


def _public_invite(method: str, path: str) -> bool:
    parts = [part for part in path.split("/") if part]
    if len(parts) == 3 and parts[0] == "v1" and parts[1] == "invites":
        return method == "GET"
    return (
        len(parts) == 4
        and parts[0] == "v1"
        and parts[1] == "invites"
        and parts[3] == "accept"
        and method == "POST"
    )


def _member_may_call(path: str, token: str) -> bool:
    if path.startswith("/v1/local") or path.startswith("/v1/nodes"):
        return False
    if not token:
        return False
    from app.database import SessionLocal
    db = SessionLocal()
    try:
        return token_known(db, token)
    finally:
        db.close()


async def _forbid(send) -> None:
    body = (
        b'{"code":403,"message":"This network can only join a project with an invite.",'
        b'"data":null}'
    )
    await send({
        "type": "http.response.start",
        "status": 403,
        "headers": [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode()),
        ],
    })
    await send({"type": "http.response.body", "body": body})


class LanGuard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or not _enabled():
            await self.app(scope, receive, send)
            return
        host = _host(scope)
        if host in _LOOPBACK or host.startswith("127."):
            await self.app(scope, receive, send)
            return
        method = scope.get("method") or "GET"
        path = scope.get("path") or ""
        # These endpoints validate their own single-use pairing code or
        # machine credential. Joining a conversation never reaches this flow.
        device_handshake = method == "POST" and path in ("/v1/nodes/redeem", "/v1/devices/redeem")
        if method == "OPTIONS" or _public_invite(method, path) or device_handshake:
            await self.app(scope, receive, send)
            return
        if method == "POST" and path in ("/v1/join", "/v1/token/resolve"):
            chunks, size = [], 0
            while True:
                chunk = await receive()
                if chunk.get("type") != "http.request":
                    await _forbid(send)
                    return
                chunks.append(chunk)
                size += len(chunk.get("body", b""))
                if size > 65536:
                    await _forbid(send)
                    return
                if not chunk.get("more_body"):
                    break
            try:
                token = json.loads(b"".join(c.get("body", b"") for c in chunks)).get("token", "")
                probe = {**scope, "headers": [(b"x-workspace-token", str(token).encode())]}
                allowed = _paired_device_may_call(probe)
            except (ValueError, AttributeError):
                allowed = False
            if not allowed:
                await _forbid(send)
                return
            async def replay():
                return chunks.pop(0) if chunks else await receive()
            await self.app(scope, replay, send)
            return
        if _member_may_call(path, _bearer(scope)) or _paired_device_may_call(scope):
            await self.app(scope, receive, send)
            return
        await _forbid(send)
