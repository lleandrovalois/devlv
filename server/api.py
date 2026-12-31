#!/usr/bin/env python3
"""
DevLv Portfolio API — Zero-dependency Python 3.12 HTTP backend.
Provides password-protected edit mode (scrypt + signed HttpOnly cookies)
and atomic server-side JSON persistence replicated to all visitors.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sys
import threading
import time
from datetime import datetime, timezone
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from assistant import (
    ALLOWED_SERVICES,
    DEFAULT_GEMINI_MODEL,
    build_whatsapp_message,
    call_gemini_triage,
    guided_fallback_triage,
    test_gemini_connection,
)

HOST = os.environ.get("DEVLV_HOST", "127.0.0.1")
PORT = int(os.environ.get("DEVLV_PORT", "3040"))
DATA_DIR = Path(os.environ.get("DEVLV_DATA_DIR", "/var/lib/devlv"))
PROJECTS_FILE = DATA_DIR / "projects.json"
AUTH_FILE = DATA_DIR / "auth.json"
LEADS_FILE = DATA_DIR / "leads.json"
AI_CONFIG_FILE = DATA_DIR / "ai_config.json"

COOKIE_NAME = "devlv_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600  # 7 dias
MAX_BODY_BYTES = 24 * 1024
RATE_LIMIT_WINDOW = 15 * 60          # 15 minutos
RATE_LIMIT_MAX_FAILURES = 8
CHAT_RATE_WINDOW = 15 * 60
CHAT_RATE_MAX_REQUESTS = 35
LEAD_RATE_WINDOW = 60 * 60
LEAD_RATE_MAX_REQUESTS = 12

ALLOWED_CATEGORIES = {"Web App", "SaaS", "E-commerce", "Ferramentas"}
ALLOWED_STATUSES = {"ONLINE", "BETA", "DEV"}
ALLOWED_LEAD_STATUSES = {"NEW", "CONTACTED", "ARCHIVED"}

DEFAULT_PROJECTS: list[dict[str, str]] = [
    {
        "id": "klynner-pro",
        "title": "Klynner PRO",
        "category": "Ferramentas",
        "status": "ONLINE",
        "description": "Junte, divida, comprima e organize PDFs direto no navegador, sem instalar nada. Feito para quem lida com documento todo dia e quer resolver em segundos.",
        "url": "https://klynner.com.br",
    },
    {
        "id": "flow",
        "title": "Flow",
        "category": "SaaS",
        "status": "ONLINE",
        "description": "Gestão de equipes de software sem planilha paralela: PDI, histórias de usuário e contagem de pontos de função (IFPUG/SISP) em um só lugar, com histórico auditável para contratos e auditorias.",
        "url": "https://flow.klynner.com.br/",
    },
]

_store_lock = threading.Lock()
_rate_lock = threading.Lock()
_failed_logins: dict[str, list[float]] = {}
_chat_hits: dict[str, list[float]] = {}
_lead_hits: dict[str, list[float]] = {}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _atomic_write_json(path: Path, data: Any, mode: int = 0o644) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + f".tmp.{os.getpid()}.{threading.get_ident()}")
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    fd = os.open(tmp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(payload)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, path)
        os.chmod(path, mode)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return salt.hex(), digest.hex()


def verify_password(password: str, auth_data: dict[str, Any]) -> bool:
    salt_hex = auth_data.get("salt")
    expected_hex = auth_data.get("hash")
    if not isinstance(salt_hex, str) or not isinstance(expected_hex, str):
        return False
    _, actual_hex = hash_password(password, salt_hex)
    return hmac.compare_digest(expected_hex, actual_hex)


def load_auth() -> dict[str, Any] | None:
    if not AUTH_FILE.exists():
        return None
    with AUTH_FILE.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        return None
    return data


def save_auth(password: str, previous_version: int = 0) -> dict[str, Any]:
    salt_hex, hash_hex = hash_password(password)
    auth_data = {
        "salt": salt_hex,
        "hash": hash_hex,
        "secret": secrets.token_hex(32),
        "version": previous_version + 1,
        "updatedAt": _now_iso(),
    }
    _atomic_write_json(AUTH_FILE, auth_data, mode=0o600)
    return auth_data


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def create_session_token(auth_data: dict[str, Any]) -> str:
    payload = {
        "v": int(auth_data.get("version", 1)),
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
    }
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        bytes.fromhex(auth_data["secret"]),
        body.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{body}.{_b64url_encode(sig)}"


def verify_session_token(token: str, auth_data: dict[str, Any] | None) -> bool:
    if not token or not auth_data or "." not in token:
        return False
    try:
        body, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            bytes.fromhex(auth_data["secret"]),
            body.encode("ascii"),
            hashlib.sha256,
        ).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return False
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if int(payload.get("v", -1)) != int(auth_data.get("version", 1)):
            return False
        if int(payload.get("exp", 0)) < int(time.time()):
            return False
        return True
    except Exception:
        return False


def ensure_projects_file() -> dict[str, Any]:
    with _store_lock:
        if not PROJECTS_FILE.exists():
            initial = {
                "projects": [dict(item) for item in DEFAULT_PROJECTS],
                "updatedAt": _now_iso(),
            }
            _atomic_write_json(PROJECTS_FILE, initial, mode=0o644)
            return initial
        with PROJECTS_FILE.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, list):
            return {"projects": data, "updatedAt": _now_iso()}
        if isinstance(data, dict) and isinstance(data.get("projects"), list):
            return data
        fallback = {
            "projects": [dict(item) for item in DEFAULT_PROJECTS],
            "updatedAt": _now_iso(),
        }
        _atomic_write_json(PROJECTS_FILE, fallback, mode=0o644)
        return fallback


def validate_project_payload(payload: Any) -> tuple[dict[str, str] | None, str | None]:
    if not isinstance(payload, dict):
        return None, "Corpo da requisição inválido."

    title = str(payload.get("title", "")).strip()
    category = str(payload.get("category", "")).strip()
    status = str(payload.get("status", "ONLINE")).strip().upper()
    description = str(payload.get("description", "")).strip()
    raw_url = str(payload.get("url", "")).strip()

    if not title or len(title) > 120:
        return None, "Informe um nome válido (até 120 caracteres)."
    if category not in ALLOWED_CATEGORIES:
        return None, "Categoria inválida."
    if status not in ALLOWED_STATUSES:
        return None, "Status inválido."
    if not description or len(description) > 600:
        return None, "Informe uma descrição válida (até 600 caracteres)."
    if not raw_url or len(raw_url) > 500:
        return None, "Informe uma URL válida."

    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None, "A URL deve começar com https:// ou http://."

    return {
        "title": title,
        "category": category,
        "status": status,
        "description": description,
        "url": raw_url,
    }, None


def _check_rate_limit(client_ip: str) -> tuple[bool, int]:
    now = time.time()
    with _rate_lock:
        attempts = [ts for ts in _failed_logins.get(client_ip, []) if now - ts < RATE_LIMIT_WINDOW]
        if len(attempts) >= RATE_LIMIT_MAX_FAILURES:
            retry_after = int(RATE_LIMIT_WINDOW - (now - attempts[0])) + 1
            _failed_logins[client_ip] = attempts
            return False, max(retry_after, 1)
        _failed_logins[client_ip] = attempts
        return True, 0


def _record_login_failure(client_ip: str) -> None:
    now = time.time()
    with _rate_lock:
        attempts = [ts for ts in _failed_logins.get(client_ip, []) if now - ts < RATE_LIMIT_WINDOW]
        attempts.append(now)
        _failed_logins[client_ip] = attempts


def _clear_login_failures(client_ip: str) -> None:
    with _rate_lock:
        _failed_logins.pop(client_ip, None)


def _hit_rate_bucket(bucket: dict[str, list[float]], key: str, window: int, limit: int) -> tuple[bool, int]:
    now = time.time()
    with _rate_lock:
        hits = [ts for ts in bucket.get(key, []) if now - ts < window]
        if len(hits) >= limit:
            retry_after = int(window - (now - hits[0])) + 1
            bucket[key] = hits
            return False, max(retry_after, 1)
        hits.append(now)
        bucket[key] = hits
        return True, 0


def load_ai_config() -> dict[str, Any]:
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    env_model = os.environ.get("DEVLV_GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
    file_cfg: dict[str, Any] = {}
    if AI_CONFIG_FILE.exists():
        try:
            with AI_CONFIG_FILE.open("r", encoding="utf-8") as fh:
                loaded = json.load(fh)
            if isinstance(loaded, dict):
                file_cfg = loaded
        except Exception:
            file_cfg = {}
    api_key = str(file_cfg.get("apiKey", "")).strip() or env_key
    model = str(file_cfg.get("model", "")).strip() or env_model
    source = "admin" if str(file_cfg.get("apiKey", "")).strip() else ("env" if env_key else "none")
    return {"apiKey": api_key, "model": model, "source": source}


def mask_api_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 10:
        return "****"
    return f"{key[:6]}...{key[-4:]}"


def ensure_leads_file_unlocked() -> dict[str, Any]:
    if not LEADS_FILE.exists():
        initial = {"leads": [], "updatedAt": _now_iso()}
        _atomic_write_json(LEADS_FILE, initial, mode=0o600)
        return initial
    with LEADS_FILE.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if isinstance(data, dict) and isinstance(data.get("leads"), list):
        return data
    return {"leads": [], "updatedAt": _now_iso()}


def ensure_leads_file() -> dict[str, Any]:
    with _store_lock:
        return ensure_leads_file_unlocked()


def validate_lead_payload(payload: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(payload, dict):
        return None, "Dados da demanda inválidos."

    brief = payload.get("brief") if isinstance(payload.get("brief"), dict) else payload
    client_name = str(brief.get("client_name", "")).strip()[:120]
    client_contact = str(brief.get("client_contact", "")).strip()[:160]
    service_type = str(brief.get("service_type", "")).strip()
    if service_type not in ALLOWED_SERVICES:
        service_type = "Outro"
    summary = str(brief.get("summary", "")).strip()[:600]
    expected_outcome = str(brief.get("expected_outcome", "")).strip()[:400]
    urgency = str(brief.get("urgency", "")).strip()[:120]
    pain_points = [
        str(item).strip()[:180]
        for item in (brief.get("pain_points") or [])
        if str(item).strip()
    ][:5]
    session_id = str(payload.get("sessionId", "")).strip()[:80]
    mode = "gemini" if str(payload.get("mode", "")).strip() == "gemini" else "guided"

    if not summary:
        return None, "Resumo da demanda obrigatório."

    normalized = {
        "client_name": client_name or "Visitante",
        "client_contact": client_contact,
        "service_type": service_type,
        "summary": summary,
        "pain_points": pain_points,
        "expected_outcome": expected_outcome,
        "urgency": urgency or "A combinar",
    }
    wa_msg = str(brief.get("whatsapp_message", "")).strip()
    normalized["whatsapp_message"] = wa_msg[:1200] if wa_msg else build_whatsapp_message(normalized)

    return {
        "sessionId": session_id,
        "mode": mode,
        "brief": normalized,
    }, None


class PortfolioAPIHandler(BaseHTTPRequestHandler):
    server_version = "DevLvAPI/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        sys.stdout.write(f"[{_now_iso()}] {self._client_ip()} - {format % args}\n")
        sys.stdout.flush()

    def _client_ip(self) -> str:
        real_ip = self.headers.get("X-Real-IP")
        if real_ip:
            return real_ip.strip()
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0]

    def _is_https(self) -> bool:
        return self.headers.get("X-Forwarded-Proto", "").lower() == "https"

    def _send_json(
        self,
        status_code: int,
        payload: dict[str, Any],
        extra_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for key, value in extra_headers:
                self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> tuple[dict[str, Any] | None, str | None]:
        content_type = self.headers.get("Content-Type", "").lower()
        if "application/json" not in content_type:
            return None, "Content-Type deve ser application/json."

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None, "Content-Length inválido."

        if length < 0 or length > MAX_BODY_BYTES:
            return None, "Payload muito grande."

        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            return None, "JSON inválido."

        if not isinstance(parsed, dict):
            return None, "O corpo JSON deve ser um objeto."
        return parsed, None

    def _check_origin(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        host = self.headers.get("Host", "").lower()
        parsed = urlparse(origin)
        if not parsed.netloc:
            return False
        origin_host = parsed.netloc.lower()
        allowed_hosts = {host, "devlv.com.br", "www.devlv.com.br", "127.0.0.1:3040", "localhost:3040"}
        return origin_host in allowed_hosts

    def _is_authenticated(self) -> bool:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return False
        jar = cookies.SimpleCookie()
        try:
            jar.load(raw_cookie)
        except cookies.CookieError:
            return False
        morsel = jar.get(COOKIE_NAME)
        if not morsel:
            return False
        auth_data = load_auth()
        return verify_session_token(morsel.value, auth_data)

    def _build_session_cookie(self, token: str, max_age: int = SESSION_TTL_SECONDS) -> str:
        parts = [
            f"{COOKIE_NAME}={token}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={max_age}",
        ]
        if self._is_https():
            parts.append("Secure")
        return "; ".join(parts)

    def _require_auth_and_origin(self) -> bool:
        if not self._check_origin():
            self._send_json(403, {"error": "Origem não autorizada."})
            return False
        if not self._is_authenticated():
            self._send_json(401, {"error": "Autenticação obrigatória para alterar o portfólio."})
            return False
        return True

    def do_GET(self) -> None:
        path = urlparse(self.path).path.rstrip("/") or "/"

        if path == "/api/health":
            self._send_json(200, {"ok": True})
            return

        if path == "/api/projects":
            data = ensure_projects_file()
            self._send_json(200, data)
            return

        if path == "/api/auth/status":
            self._send_json(200, {"authenticated": self._is_authenticated()})
            return

        if path == "/api/assistant/status":
            cfg = load_ai_config()
            self._send_json(200, {"aiEnabled": bool(cfg["apiKey"]), "model": cfg["model"] if cfg["apiKey"] else None})
            return

        if path == "/api/leads":
            if not self._require_auth_and_origin():
                return
            data = ensure_leads_file()
            self._send_json(200, data)
            return

        if path == "/api/admin/ai-config":
            if not self._require_auth_and_origin():
                return
            cfg = load_ai_config()
            self._send_json(
                200,
                {
                    "configured": bool(cfg["apiKey"]),
                    "maskedKey": mask_api_key(cfg["apiKey"]),
                    "model": cfg["model"],
                    "source": cfg["source"],
                },
            )
            return

        self._send_json(404, {"error": "Rota não encontrada."})

    def do_POST(self) -> None:
        path = urlparse(self.path).path.rstrip("/") or "/"

        if path == "/api/auth/login":
            if not self._check_origin():
                self._send_json(403, {"error": "Origem não autorizada."})
                return

            client_ip = self._client_ip()
            allowed, retry_after = _check_rate_limit(client_ip)
            if not allowed:
                self._send_json(
                    429,
                    {"error": f"Muitas tentativas incorretas. Tente novamente em {retry_after}s."},
                    extra_headers=[("Retry-After", str(retry_after))],
                )
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            password = str(payload.get("password", ""))
            auth_data = load_auth()
            if not auth_data:
                self._send_json(503, {"error": "Senha administrativa ainda não configurada no servidor."})
                return

            if not password or not verify_password(password, auth_data):
                _record_login_failure(client_ip)
                self._send_json(401, {"error": "Senha incorreta."})
                return

            _clear_login_failures(client_ip)
            token = create_session_token(auth_data)
            self._send_json(
                200,
                {"authenticated": True},
                extra_headers=[("Set-Cookie", self._build_session_cookie(token))],
            )
            return

        if path == "/api/auth/logout":
            if not self._check_origin():
                self._send_json(403, {"error": "Origem não autorizada."})
                return
            self._send_json(
                200,
                {"authenticated": False},
                extra_headers=[("Set-Cookie", self._build_session_cookie("", max_age=0))],
            )
            return

        if path == "/api/auth/password":
            if not self._require_auth_and_origin():
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            current_pw = str(payload.get("currentPassword", ""))
            new_pw = str(payload.get("newPassword", ""))

            if len(new_pw) < 6 or len(new_pw) > 128:
                self._send_json(400, {"error": "A nova senha deve ter entre 6 e 128 caracteres."})
                return

            with _store_lock:
                auth_data = load_auth()
                if not auth_data or not verify_password(current_pw, auth_data):
                    self._send_json(401, {"error": "Senha atual incorreta."})
                    return
                new_auth = save_auth(new_pw, previous_version=int(auth_data.get("version", 1)))
                token = create_session_token(new_auth)

            self._send_json(
                200,
                {"ok": True},
                extra_headers=[("Set-Cookie", self._build_session_cookie(token))],
            )
            return

        if path == "/api/projects":
            if not self._require_auth_and_origin():
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            validated, val_err = validate_project_payload(payload)
            if val_err or validated is None:
                self._send_json(400, {"error": val_err or "Dados inválidos."})
                return

            new_project = {
                "id": f"app-{int(time.time() * 1000)}-{secrets.token_hex(3)}",
                **validated,
            }

            with _store_lock:
                current = ensure_projects_file_unlocked()
                current["projects"].append(new_project)
                current["updatedAt"] = _now_iso()
                _atomic_write_json(PROJECTS_FILE, current, mode=0o644)

            self._send_json(201, {"project": new_project, **current})
            return

        if path == "/api/projects/reset":
            if not self._require_auth_and_origin():
                return

            with _store_lock:
                restored = {
                    "projects": [dict(item) for item in DEFAULT_PROJECTS],
                    "updatedAt": _now_iso(),
                }
                _atomic_write_json(PROJECTS_FILE, restored, mode=0o644)

            self._send_json(200, restored)
            return

        if path == "/api/assistant/chat":
            if not self._check_origin():
                self._send_json(403, {"error": "Origem não autorizada."})
                return

            allowed, retry_after = _hit_rate_bucket(
                _chat_hits, self._client_ip(), CHAT_RATE_WINDOW, CHAT_RATE_MAX_REQUESTS
            )
            if not allowed:
                self._send_json(
                    429,
                    {"error": f"Limite temporário de mensagens atingido. Aguarde {retry_after}s ou fale direto no WhatsApp."},
                    extra_headers=[("Retry-After", str(retry_after))],
                )
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            message = str(payload.get("message", "")).strip()
            if not message or len(message) > 800:
                self._send_json(400, {"error": "Envie uma mensagem com até 800 caracteres."})
                return

            prev_id = payload.get("previousInteractionId")
            prev_id = str(prev_id).strip()[:160] if isinstance(prev_id, str) and prev_id.strip() else None

            raw_history = payload.get("history")
            history: list[dict[str, str]] = []
            if isinstance(raw_history, list):
                for item in raw_history[-14:]:
                    if isinstance(item, dict) and item.get("role") in ("user", "assistant"):
                        txt = str(item.get("text", "")).strip()[:800]
                        if txt:
                            history.append({"role": item["role"], "text": txt})

            cfg = load_ai_config()
            if cfg["apiKey"]:
                try:
                    result = call_gemini_triage(
                        api_key=cfg["apiKey"],
                        message=message,
                        previous_interaction_id=prev_id,
                        history=history,
                        model=cfg["model"],
                    )
                    self._send_json(200, result)
                    return
                except Exception as exc:
                    sys.stderr.write(f"[{_now_iso()}] Gemini fallback triggered: {exc}\n")
                    sys.stderr.flush()

            fallback = guided_fallback_triage(message=message, history=history)
            self._send_json(200, fallback)
            return

        if path == "/api/leads":
            if not self._check_origin():
                self._send_json(403, {"error": "Origem não autorizada."})
                return

            allowed, retry_after = _hit_rate_bucket(
                _lead_hits, self._client_ip(), LEAD_RATE_WINDOW, LEAD_RATE_MAX_REQUESTS
            )
            if not allowed:
                self._send_json(
                    429,
                    {"error": f"Limite de registros atingido. Tente novamente em {retry_after}s."},
                    extra_headers=[("Retry-After", str(retry_after))],
                )
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            validated, val_err = validate_lead_payload(payload)
            if val_err or validated is None:
                self._send_json(400, {"error": val_err or "Demanda inválida."})
                return

            now_iso = _now_iso()
            with _store_lock:
                store = ensure_leads_file_unlocked()
                existing_idx = -1
                if validated["sessionId"]:
                    for idx, item in enumerate(store["leads"]):
                        if item.get("sessionId") == validated["sessionId"]:
                            existing_idx = idx
                            break

                if existing_idx != -1:
                    lead = {
                        **store["leads"][existing_idx],
                        "mode": validated["mode"],
                        "brief": validated["brief"],
                        "updatedAt": now_iso,
                    }
                    store["leads"][existing_idx] = lead
                else:
                    lead = {
                        "id": f"lead-{int(time.time() * 1000)}-{secrets.token_hex(3)}",
                        "sessionId": validated["sessionId"],
                        "status": "NEW",
                        "mode": validated["mode"],
                        "brief": validated["brief"],
                        "createdAt": now_iso,
                        "updatedAt": now_iso,
                    }
                    store["leads"].insert(0, lead)
                    store["leads"] = store["leads"][:200]

                store["updatedAt"] = now_iso
                _atomic_write_json(LEADS_FILE, store, mode=0o600)

            self._send_json(201, {"lead": {"id": lead["id"], "createdAt": lead["createdAt"]}})
            return

        if path == "/api/admin/ai-config":
            if not self._require_auth_and_origin():
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            api_key = str(payload.get("apiKey", "")).strip()
            model = str(payload.get("model", DEFAULT_GEMINI_MODEL)).strip() or DEFAULT_GEMINI_MODEL
            if len(api_key) > 256 or len(model) > 80:
                self._send_json(400, {"error": "Parâmetros inválidos."})
                return

            with _store_lock:
                _atomic_write_json(
                    AI_CONFIG_FILE,
                    {"apiKey": api_key, "model": model, "updatedAt": _now_iso()},
                    mode=0o600,
                )

            cfg = load_ai_config()
            self._send_json(
                200,
                {
                    "configured": bool(cfg["apiKey"]),
                    "maskedKey": mask_api_key(cfg["apiKey"]),
                    "model": cfg["model"],
                    "source": cfg["source"],
                },
            )
            return

        if path == "/api/admin/ai-config/test":
            if not self._require_auth_and_origin():
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            cfg = load_ai_config()
            test_key = str(payload.get("apiKey", "")).strip() or cfg["apiKey"]
            test_model = str(payload.get("model", "")).strip() or cfg["model"]
            if not test_key:
                self._send_json(400, {"error": "Informe uma GEMINI_API_KEY antes de testar."})
                return

            ok, detail = test_gemini_connection(test_key, test_model)
            self._send_json(200 if ok else 502, {"ok": ok, "message": detail})
            return

        self._send_json(404, {"error": "Rota não encontrada."})

    def do_PUT(self) -> None:
        path = urlparse(self.path).path.rstrip("/") or "/"

        if path.startswith("/api/projects/"):
            if not self._require_auth_and_origin():
                return

            project_id = path.removeprefix("/api/projects/").strip()
            if not project_id or "/" in project_id:
                self._send_json(400, {"error": "ID de projeto inválido."})
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            validated, val_err = validate_project_payload(payload)
            if val_err or validated is None:
                self._send_json(400, {"error": val_err or "Dados inválidos."})
                return

            with _store_lock:
                current = ensure_projects_file_unlocked()
                updated_project = None
                for idx, item in enumerate(current["projects"]):
                    if item.get("id") == project_id:
                        updated_project = {"id": project_id, **validated}
                        current["projects"][idx] = updated_project
                        break
                if updated_project is None:
                    self._send_json(404, {"error": "Aplicação não encontrada."})
                    return
                current["updatedAt"] = _now_iso()
                _atomic_write_json(PROJECTS_FILE, current, mode=0o644)

            self._send_json(200, {"project": updated_project, **current})
            return

        if path.startswith("/api/leads/"):
            if not self._require_auth_and_origin():
                return

            lead_id = path.removeprefix("/api/leads/").strip()
            if not lead_id or "/" in lead_id:
                self._send_json(400, {"error": "ID de demanda inválido."})
                return

            payload, err = self._read_json_body()
            if err or payload is None:
                self._send_json(400, {"error": err or "Requisição inválida."})
                return

            status = str(payload.get("status", "")).strip().upper()
            if status not in ALLOWED_LEAD_STATUSES:
                self._send_json(400, {"error": "Status de demanda inválido."})
                return

            with _store_lock:
                store = ensure_leads_file_unlocked()
                found = False
                for item in store["leads"]:
                    if item.get("id") == lead_id:
                        item["status"] = status
                        item["updatedAt"] = _now_iso()
                        found = True
                        break
                if not found:
                    self._send_json(404, {"error": "Demanda não encontrada."})
                    return
                store["updatedAt"] = _now_iso()
                _atomic_write_json(LEADS_FILE, store, mode=0o600)

            self._send_json(200, store)
            return

        self._send_json(404, {"error": "Rota não encontrada."})

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path.rstrip("/") or "/"

        if path.startswith("/api/projects/"):
            if not self._require_auth_and_origin():
                return

            project_id = path.removeprefix("/api/projects/").strip()
            if not project_id or "/" in project_id:
                self._send_json(400, {"error": "ID de projeto inválido."})
                return

            with _store_lock:
                current = ensure_projects_file_unlocked()
                before = len(current["projects"])
                current["projects"] = [item for item in current["projects"] if item.get("id") != project_id]
                if len(current["projects"]) == before:
                    self._send_json(404, {"error": "Aplicação não encontrada."})
                    return
                current["updatedAt"] = _now_iso()
                _atomic_write_json(PROJECTS_FILE, current, mode=0o644)

            self._send_json(200, current)
            return

        if path.startswith("/api/leads/"):
            if not self._require_auth_and_origin():
                return

            lead_id = path.removeprefix("/api/leads/").strip()
            if not lead_id or "/" in lead_id:
                self._send_json(400, {"error": "ID de demanda inválido."})
                return

            with _store_lock:
                store = ensure_leads_file_unlocked()
                before = len(store["leads"])
                store["leads"] = [item for item in store["leads"] if item.get("id") != lead_id]
                if len(store["leads"]) == before:
                    self._send_json(404, {"error": "Demanda não encontrada."})
                    return
                store["updatedAt"] = _now_iso()
                _atomic_write_json(LEADS_FILE, store, mode=0o600)

            self._send_json(200, store)
            return

        self._send_json(404, {"error": "Rota não encontrada."})


def ensure_projects_file_unlocked() -> dict[str, Any]:
    if not PROJECTS_FILE.exists():
        initial = {
            "projects": [dict(item) for item in DEFAULT_PROJECTS],
            "updatedAt": _now_iso(),
        }
        _atomic_write_json(PROJECTS_FILE, initial, mode=0o644)
        return initial
    with PROJECTS_FILE.open("r", encoding="utf-8") as fh:
        data = json.load(fh)
    if isinstance(data, dict) and isinstance(data.get("projects"), list):
        return data
    return {
        "projects": [dict(item) for item in DEFAULT_PROJECTS],
        "updatedAt": _now_iso(),
    }


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ensure_projects_file()
    server = ThreadingHTTPServer((HOST, PORT), PortfolioAPIHandler)
    print(f"DevLv API listening on http://{HOST}:{PORT} (data: {DATA_DIR})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
