"""
Real-Time Tenant-Scoped Event Hub (WebSocket & Server-Sent Events).
Provides low-latency cross-workstation synchronization for:
- Patient admissions & triage intake
- Live appointment & priority queue updates
- Doctor calling announcements
- Prescription completion & printing
- AI radiology study readiness
All broadcasts are strictly scoped by hospital tenant.
"""

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Dict, Set, Optional, Any
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db, async_session
from app.models.doctor import Doctor
from app.utils.auth import decode_access_token

logger = logging.getLogger("medicalai.events")

router = APIRouter(prefix="/events", tags=["Real-Time Synchronization"])


class EventHub:
    """
    In-memory asynchronous multi-tenant event broker.
    Maintains subscriber channels partitioned by hospital_id.
    """

    def __init__(self):
        # hospital_id -> Set of active WebSockets
        self._ws_subscribers: Dict[str, Set[WebSocket]] = {}
        # hospital_id -> Set of SSE asyncio Queues
        self._sse_subscribers: Dict[str, Set[asyncio.Queue]] = {}
        # Global subscribers (superadmins)
        self._global_ws: Set[WebSocket] = set()
        self._global_sse: Set[asyncio.Queue] = set()
        self._lock = asyncio.Lock()

    async def register_ws(self, ws: WebSocket, hospital_id: Optional[str], is_superadmin: bool = False):
        async with self._lock:
            if is_superadmin:
                self._global_ws.add(ws)
            if hospital_id:
                if hospital_id not in self._ws_subscribers:
                    self._ws_subscribers[hospital_id] = set()
                self._ws_subscribers[hospital_id].add(ws)

    async def unregister_ws(self, ws: WebSocket, hospital_id: Optional[str], is_superadmin: bool = False):
        async with self._lock:
            if is_superadmin and ws in self._global_ws:
                self._global_ws.discard(ws)
            if hospital_id and hospital_id in self._ws_subscribers:
                self._ws_subscribers[hospital_id].discard(ws)
                if not self._ws_subscribers[hospital_id]:
                    del self._ws_subscribers[hospital_id]

    async def subscribe_sse(self, hospital_id: Optional[str], is_superadmin: bool = False) -> asyncio.Queue:
        queue = asyncio.Queue(maxsize=100)
        async with self._lock:
            if is_superadmin:
                self._global_sse.add(queue)
            if hospital_id:
                if hospital_id not in self._sse_subscribers:
                    self._sse_subscribers[hospital_id] = set()
                self._sse_subscribers[hospital_id].add(queue)
        return queue

    async def unsubscribe_sse(self, queue: asyncio.Queue, hospital_id: Optional[str], is_superadmin: bool = False):
        async with self._lock:
            if is_superadmin and queue in self._global_sse:
                self._global_sse.discard(queue)
            if hospital_id and hospital_id in self._sse_subscribers:
                self._sse_subscribers[hospital_id].discard(queue)
                if not self._sse_subscribers[hospital_id]:
                    del self._sse_subscribers[hospital_id]

    async def broadcast(self, hospital_id: Optional[str], event_type: str, data: Dict[str, Any]):
        """
        Broadcast a tenant-scoped event to all WebSockets and SSE streams for that hospital,
        as well as any listening superadmin global listeners.
        """
        message = {
            "event": event_type,
            "hospital_id": hospital_id,
            "data": data,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        msg_str = json.dumps(message)

        # 1. Target hospital WebSockets
        target_ws = set()
        target_sse = set()
        async with self._lock:
            if hospital_id and hospital_id in self._ws_subscribers:
                target_ws.update(self._ws_subscribers[hospital_id])
            target_ws.update(self._global_ws)

            if hospital_id and hospital_id in self._sse_subscribers:
                target_sse.update(self._sse_subscribers[hospital_id])
            target_sse.update(self._global_sse)

        # Dispatch to WebSockets
        dead_ws = set()
        for ws in target_ws:
            try:
                await ws.send_text(msg_str)
            except Exception:
                dead_ws.add(ws)

        # Clean up dead WebSockets
        if dead_ws:
            async with self._lock:
                for ws in dead_ws:
                    self._global_ws.discard(ws)
                    if hospital_id and hospital_id in self._ws_subscribers:
                        self._ws_subscribers[hospital_id].discard(ws)

        # Dispatch to SSE queues
        for q in target_sse:
            try:
                q.put_nowait(message)
            except asyncio.QueueFull:
                # Discard oldest to keep queue fresh
                try:
                    q.get_nowait()
                    q.put_nowait(message)
                except Exception:
                    pass

    async def broadcast_all(self, event_type: str, data: Dict[str, Any]):
        """Broadcast system-wide message across all hospital channels."""
        async with self._lock:
            all_hospitals = list(self._ws_subscribers.keys()) | list(self._sse_subscribers.keys())
        for hid in all_hospitals:
            await self.broadcast(hid, event_type, data)


# Global event hub instance
event_hub = EventHub()


async def _resolve_doctor_from_token(token: Optional[str]) -> Optional[Doctor]:
    """Helper to validate token and return Doctor ORM instance."""
    if not token:
        return None
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        return None
    async with async_session() as db:
        res = await db.execute(select(Doctor).where(Doctor.id == payload["sub"]))
        doc = res.scalar_one_or_none()
        return doc


@router.websocket("/ws")
async def websocket_event_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(None),
):
    """
    Authenticated WebSocket connection for real-time bidirectional hospital sync.
    Accepts JWT via `?token=<jwt>` query param or `medai_session` HttpOnly cookie.
    """
    await websocket.accept()

    effective_token = token or websocket.cookies.get("medai_session")
    doc = await _resolve_doctor_from_token(effective_token)
    if not doc or not doc.is_active:
        await websocket.send_text(
            json.dumps({"event": "ERROR", "detail": "Unauthorized: Invalid or expired token."})
        )
        await websocket.close(code=1008)
        return

    hospital_id = doc.hospital_id
    is_super = doc.role == "superadmin"

    await event_hub.register_ws(websocket, hospital_id, is_superadmin=is_super)

    # Handshake welcome packet
    await websocket.send_text(
        json.dumps({
            "event": "CONNECTED",
            "hospital_id": hospital_id,
            "doctor_id": doc.id,
            "doctor_name": doc.full_name,
            "role": doc.role,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
    )

    try:
        while True:
            # Keepalive listener & client command handling
            data = await websocket.receive_text()
            try:
                cmd = json.loads(data)
                cmd_type = cmd.get("type", "").upper()
                if cmd_type == "PING":
                    await websocket.send_text(json.dumps({"event": "PONG", "timestamp": datetime.now(timezone.utc).isoformat()}))
                elif cmd_type == "CALL_PATIENT" and hospital_id:
                    # Echo doctor call broadcast
                    await event_hub.broadcast(
                        hospital_id,
                        "PATIENT_CALLED",
                        {
                            "patient_id": cmd.get("patient_id"),
                            "patient_name": cmd.get("patient_name"),
                            "doctor_name": doc.full_name,
                            "room": cmd.get("room") or getattr(doc, "room", "Consultation Room"),
                        },
                    )
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning(f"WebSocket client error: {e}")
    finally:
        await event_hub.unregister_ws(websocket, hospital_id, is_superadmin=is_super)


@router.get("/stream")
async def sse_event_stream(
    request: Request,
    token: Optional[str] = Query(None),
):
    """
    Server-Sent Events (SSE) fallback stream for waiting room monitors,
    low-power dashboard displays, and passive clients.
    """
    effective_token = token or request.cookies.get("medai_session")
    doc = await _resolve_doctor_from_token(effective_token)
    if not doc or not doc.is_active:
        async def unauthorized_generator():
            yield f"event: error\ndata: {json.dumps({'detail': 'Unauthorized'})}\n\n"
        return StreamingResponse(unauthorized_generator(), media_type="text/event-stream")

    hospital_id = doc.hospital_id
    is_super = doc.role == "superadmin"
    queue = await event_hub.subscribe_sse(hospital_id, is_superadmin=is_super)

    async def event_generator():
        try:
            # Initial connection event
            init_msg = {
                "event": "CONNECTED",
                "hospital_id": hospital_id,
                "role": doc.role,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
            yield f"event: message\ndata: {json.dumps(init_msg)}\n\n"

            while True:
                # Check for client disconnect
                if await request.is_disconnected():
                    break

                try:
                    # Wait for message with 15-second timeout for keepalive ping
                    message = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield f"event: {message.get('event', 'message')}\ndata: {json.dumps(message)}\n\n"
                except asyncio.TimeoutError:
                    # Periodic keepalive comment prevents socket drops
                    yield ": ping\n\n"
        finally:
            await event_hub.unsubscribe_sse(queue, hospital_id, is_superadmin=is_super)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
