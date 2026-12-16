"""The AI gateway's OpenAI-compatible endpoints (D2): /gateway/v1/chat/completions, /embeddings, /models.

Authenticated by a gateway key (console → AI gateway), not by a hospital sign-in. See services/gateway.py.
"""

from __future__ import annotations

import json

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.db import system_session
from app.services import gateway

router = APIRouter(prefix="/gateway/v1", tags=["ai-gateway"])


def _refused(e: gateway.GatewayRefused) -> JSONResponse:
    return JSONResponse({"error": {"message": e.message, "type": "gateway"}}, status_code=e.status)


async def _body(request: Request) -> dict:
    try:
        body = json.loads(await request.body() or b"{}")
    except ValueError as exc:
        raise gateway.GatewayRefused(400, "The request body is not JSON.") from exc
    if not isinstance(body, dict):
        raise gateway.GatewayRefused(400, "The request body must be a JSON object.")
    return body


@router.get("/models")
async def models(request: Request):
    db = system_session()
    try:
        gateway.authenticate(db, request.headers.get("authorization"))
        base, headers = gateway.upstream("chat")
    except gateway.GatewayRefused as e:
        return _refused(e)
    finally:
        db.close()
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(f"{base}/models", headers=headers)
    return JSONResponse(
        r.json() if r.headers.get("content-type", "").startswith("application/json") else {}, r.status_code
    )


@router.post("/embeddings")
async def embeddings(request: Request):
    db = system_session()
    try:
        key = gateway.authenticate(db, request.headers.get("authorization"))
        body = gateway.scrub_input(await _body(request))
        base, headers = gateway.upstream("embeddings")
        async with httpx.AsyncClient(timeout=120) as client:
            r = await client.post(f"{base}/embeddings", json=body, headers=headers)
        ok = r.status_code == 200
        payload = r.json() if ok else {"error": {"message": r.text[:500]}}
        prompt, _ = gateway.usage_of(payload) if ok else (0, 0)
        if ok and not prompt:  # the model server reported no usage: estimate, so limits and billing still count
            prompt = gateway.estimate_tokens(gateway.request_text(body))
        gateway.record(db, key, "embeddings", prompt=prompt, error=not ok)
        return JSONResponse(payload, r.status_code)
    except gateway.GatewayRefused as e:
        return _refused(e)
    except httpx.HTTPError as exc:
        return JSONResponse({"error": {"message": f"The model server did not answer ({exc.__class__.__name__})."}}, 502)
    finally:
        db.close()


@router.post("/chat/completions")
async def chat(request: Request):
    db = system_session()
    try:
        key = gateway.authenticate(db, request.headers.get("authorization"))
        body = gateway.scrub_messages(await _body(request))
        base, headers = gateway.upstream("chat")
    except gateway.GatewayRefused as e:
        db.close()
        return _refused(e)
    key_id = key.id
    if not body.get("stream"):
        try:
            async with httpx.AsyncClient(timeout=600) as client:
                r = await client.post(f"{base}/chat/completions", json=body, headers=headers)
            ok = r.status_code == 200
            payload = r.json() if ok else {"error": {"message": r.text[:500]}}
            p, c = gateway.usage_of(payload) if ok else (0, 0)
            if ok and not (p or c):
                p, c = (
                    gateway.estimate_tokens(gateway.request_text(body)),
                    gateway.estimate_tokens(gateway.answer_text(payload)),
                )
            gateway.record(db, key, "chat", prompt=p, completion=c, error=not ok)
            return JSONResponse(payload, r.status_code)
        except httpx.HTTPError as exc:
            gateway.record(db, key, "chat", error=True)
            return JSONResponse(
                {"error": {"message": f"The model server did not answer ({exc.__class__.__name__})."}}, 502
            )
        finally:
            db.close()
    db.close()
    body["stream_options"] = {**(body.get("stream_options") or {}), "include_usage": True}

    async def relay():
        used = (0, 0)
        failed = False
        streamed: list[str] = []
        try:
            async with (
                httpx.AsyncClient(timeout=600) as client,
                client.stream("POST", f"{base}/chat/completions", json=body, headers=headers) as r,
            ):
                if r.status_code != 200:
                    failed = True
                    text = (await r.aread()).decode(errors="replace")[:500]
                    yield f"data: {json.dumps({'error': {'message': text}})}\n\n".encode()
                    return
                async for line in r.aiter_lines():
                    u = gateway.usage_from_sse(line)
                    if u:
                        used = u
                    elif line.startswith("data:") and line[5:].strip() not in ("", "[DONE]"):
                        try:
                            streamed.append(gateway.answer_text(json.loads(line[5:])))
                        except ValueError:
                            pass
                    yield (line + "\n").encode()
        except httpx.HTTPError:
            failed = True
            yield b'data: {"error": {"message": "The model server did not answer."}}\n\n'
        finally:
            rdb = system_session()
            try:
                row = rdb.get(gateway.GatewayKey, key_id)
                if row is not None:
                    if not failed and not any(used):
                        used = (
                            gateway.estimate_tokens(gateway.request_text(body)),
                            gateway.estimate_tokens("".join(streamed)),
                        )
                    gateway.record(rdb, row, "chat", prompt=used[0], completion=used[1], error=failed)
            finally:
                rdb.close()

    return StreamingResponse(relay(), media_type="text/event-stream")
