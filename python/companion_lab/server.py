"""JSON-RPC 2.0 Sidecar HTTP Server (stdlib ThreadingHTTPServer, 127.0.0.1)."""

from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import sys
import time
from typing import Any

from .registry import AlgorithmRegistry


METHOD_TO_SLOT = {
    "scp.evaluate": "scp",
    "temporal.evaluate": "temporal",
    "recursive_obs.evaluate": "recursive_obs",
    "memory.retrieve": "retrieval",
    "memory.consolidate": "consolidation",
    "prompt.steer": "steering",
    "prompt.evolve": "evolution",
    "sna.analyze": "sna",
    "governance.audit": "governance",
    "decision.score": "decision",
    "rsi.step": "rsi",
    "distill.extract": "distillation",
    "skill.verify": "skill_verify",
    "skill.execute": "skill_execute",
}


class SidecarApp:
    def __init__(self, *, auth_token: str = "") -> None:
        self.auth_token = auth_token
        self.registry = AlgorithmRegistry()
        self.registry.load_external_dir()

    def dispatch(self, body: dict[str, Any]) -> dict[str, Any]:
        req_id = body.get("id")
        method = str(body.get("method", ""))
        params = body.get("params") or {}
        meta = params.get("meta") or {}
        payload = params.get("payload") or {}
        t0 = time.perf_counter()

        try:
            requested = ""
            if method == "health.capabilities":
                data = self.registry.capabilities()
                algo_id = "system"
                algo_ver = "0.1.0"
            elif method in METHOD_TO_SLOT:
                slot = METHOD_TO_SLOT[method]
                requested = str(meta.get("algorithmId", ""))
                algo_id = self.registry.resolved_id(slot, requested)
                algo_ver, fn = self.registry.resolve(slot, algo_id)
                data = fn(payload, meta)
            else:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Method not found: {method}"},
                }

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 3)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "data": data,
                    "provenance": {
                        "algorithmId": algo_id,
                        "algorithmVersion": algo_ver,
                        "computeMs": elapsed_ms,
                        "fallbackUsed": bool(requested and requested != algo_id),
                        "diagnostics": {"method": method, "requestedId": requested},
                    },
                },
            }
        except Exception as exc:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32000, "message": str(exc)},
            }


def create_server(host: str = "127.0.0.1", port: int = 0, auth_token: str = "") -> tuple[ThreadingHTTPServer, SidecarApp]:
    app = SidecarApp(auth_token=auth_token)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, _format: str, *_args: Any) -> None:
            return

        def _send_json(self, status: int, obj: dict[str, Any]) -> None:
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            if self.path == "/health":
                self._send_json(200, {"status": "ok", "capabilities": app.registry.capabilities()})
                return
            self._send_json(404, {"error": "not found"})

        def do_POST(self) -> None:
            if app.auth_token:
                token = self.headers.get("X-Sidecar-Token", "")
                if token != app.auth_token:
                    self._send_json(401, {"error": "unauthorized"})
                    return
            if self.path != "/rpc":
                self._send_json(404, {"error": "not found"})
                return
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            body = json.loads(raw.decode("utf-8"))
            resp = app.dispatch(body)
            self._send_json(200, resp)

    server = ThreadingHTTPServer((host, port), Handler)
    return server, app


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    token = os.environ.get("COMPANION_SIDECAR_TOKEN", "")
    server, _ = create_server(args.host, args.port, token)
    bound_host, bound_port = server.server_address[:2]
    sys.stdout.write(f"READY {json.dumps({'host': bound_host, 'port': bound_port})}\n")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
