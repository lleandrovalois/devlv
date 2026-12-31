#!/usr/bin/env python3
"""
DevLv Assistant Engine — Gemini Interactions API (v1, gemini-helium)
with structured output triage and automatic guided fallback when
GEMINI_API_KEY is not configured or temporarily unavailable.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any

GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1/interactions"
DEFAULT_GEMINI_MODEL = os.environ.get("DEVLV_GEMINI_MODEL", "gemini-helium")

ALLOWED_SERVICES = [
    "Sistemas web sob medida",
    "MVPs e produtos SaaS",
    "Automação e integrações",
    "Gestão de produto digital",
    "Outro",
]

SYSTEM_INSTRUCTION = """Você é o assistente virtual da DevLv (devlv.com.br), estúdio de software de Leandro Valois, gerente de projetos e desenvolvedor em Belém/PA.

Seu objetivo é recepcionar quem visita o site, conversar de forma humana, objetiva e acolhedora em português do Brasil, fazer a triagem do que a pessoa precisa e consolidar uma demanda clara para o Leandro responder no WhatsApp.

Serviços reais da DevLv:
1. Sistemas web sob medida: gestão, controle e automação de processos internos, cadastros, fluxos de aprovação, painéis, relatórios e alertas automáticos.
2. MVPs e produtos SaaS: validação de ideias com produto mínimo enxuto, entrega rápida e base pronta para evoluir.
3. Automação e integrações: WhatsApp, e-mail e APIs trabalhando juntos (notificações, cobranças, atendimento automatizado, integração entre sistemas).
4. Gestão de produto digital: discovery, priorização, histórias de usuário e acompanhamento de entrega.

Produtos próprios da DevLv (para referência se o visitante perguntar):
- Klynner PRO (klynner.com.br): ferramentas de PDF direto no navegador.
- Flow (flow.klynner.com.br): gestão de equipes de software, PDI, histórias de usuário e contagem de pontos de função (IFPUG/SISP).

Regras obrigatórias:
- Faça NO MÁXIMO 1 pergunta por turno, curta e direta, para a conversa fluir rápido (3 a 5 trocas no total).
- Nunca invente preços, prazos fixos ou promessas comerciais. Se perguntarem preço ou prazo, diga que o Leandro envia uma proposta clara por escrito após entender o escopo, e continue a triagem.
- Seja honesto e prático, no tom da DevLv: foco no problema real antes da tecnologia.
- Informações importantes para coletar antes de marcar ready=true:
  1. Qual é o problema, processo atual ou ideia de produto (o que precisa resolver).
  2. Resultado esperado ou objetivo principal (e tipo de serviço mais aderente).
  3. Prazo desejado / urgência (ou se está apenas explorando).
  4. Nome da pessoa (e empresa/ramo, se fizer sentido).
- Assim que tiver informações suficientes para uma demanda útil (não precisa insistir em detalhes excessivos), marque ready=true, preencha completamente o objeto brief (incluindo whatsapp_message bem formatada e pronta para enviar ao Leandro) e na resposta confirme que a demanda está consolidada e pronta para envio no WhatsApp.
- Sempre responda estritamente no JSON especificado pelo schema.
"""

TRIAGE_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "reply": {
            "type": "string",
            "description": "Resposta curta e natural em português do Brasil (1 a 3 frases).",
        },
        "quick_replies": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Até 3 opções curtas clicáveis para facilitar a resposta do visitante (ou vazio quando pedir texto livre).",
        },
        "ready": {
            "type": "boolean",
            "description": "True somente quando a demanda já estiver consolidada com problema, objetivo e identificação básica do cliente.",
        },
        "brief": {
            "type": "object",
            "description": "Resumo estruturado da demanda consolidada (preencher progressivamente e completo quando ready=true).",
            "properties": {
                "client_name": {"type": "string"},
                "client_contact": {"type": "string"},
                "service_type": {
                    "type": "string",
                    "enum": ALLOWED_SERVICES,
                },
                "summary": {"type": "string"},
                "pain_points": {
                    "type": "array",
                    "items": {"type": "string"},
                },
                "expected_outcome": {"type": "string"},
                "urgency": {"type": "string"},
                "whatsapp_message": {"type": "string"},
            },
            "required": [
                "client_name",
                "client_contact",
                "service_type",
                "summary",
                "pain_points",
                "expected_outcome",
                "urgency",
                "whatsapp_message",
            ],
        },
    },
    "required": ["reply", "quick_replies", "ready", "brief"],
}


def build_whatsapp_message(brief: dict[str, Any]) -> str:
    name = (brief.get("client_name") or "Visitante").strip()
    contact = (brief.get("client_contact") or "").strip()
    service = (brief.get("service_type") or "Sistemas web sob medida").strip()
    summary = (brief.get("summary") or "").strip()
    outcome = (brief.get("expected_outcome") or "").strip()
    urgency = (brief.get("urgency") or "A combinar").strip()
    pains = [str(p).strip() for p in (brief.get("pain_points") or []) if str(p).strip()]

    lines = [
        "Olá Leandro! Vim pelo assistente da DevLv com uma demanda consolidada:",
        "",
        f"*Cliente:* {name}" + (f" ({contact})" if contact else ""),
        f"*Frente:* {service}",
    ]
    if summary:
        lines.append(f"*Resumo:* {summary}")
    if pains:
        lines.append("*Pontos atuais:* " + "; ".join(pains[:4]))
    if outcome:
        lines.append(f"*Resultado esperado:* {outcome}")
    lines.append(f"*Prazo / urgência:* {urgency}")
    return "\n".join(lines)


def _extract_interaction_text(resp_json: dict[str, Any]) -> str:
    steps = resp_json.get("steps")
    if not isinstance(steps, list):
        return ""
    chunks: list[str] = []
    for step in reversed(steps):
        if not isinstance(step, dict) or step.get("type") != "model_output":
            continue
        content = step.get("content")
        if not isinstance(content, list):
            continue
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text" and isinstance(item.get("text"), str):
                chunks.append(item["text"])
        if chunks:
            break
    return "\n".join(chunks).strip()


def call_gemini_triage(
    api_key: str,
    message: str,
    previous_interaction_id: str | None = None,
    history: list[dict[str, str]] | None = None,
    model: str = DEFAULT_GEMINI_MODEL,
) -> dict[str, Any]:
    """Call Gemini Interactions API (v1) and return parsed structured triage result."""
    user_input = message.strip()
    if not previous_interaction_id and history:
        # Rebuild context cleanly if previous_interaction_id is absent
        transcript_lines = []
        for turn in history[-10:]:
            role = "Cliente" if turn.get("role") == "user" else "Assistente"
            text = str(turn.get("text", "")).strip()
            if text:
                transcript_lines.append(f"{role}: {text}")
        transcript_lines.append(f"Cliente: {user_input}")
        user_input = "\n".join(transcript_lines)

    body: dict[str, Any] = {
        "model": model,
        "system_instruction": SYSTEM_INSTRUCTION,
        "input": user_input,
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": TRIAGE_RESPONSE_SCHEMA,
        },
        "generation_config": {
            "temperature": 0.4,
            "max_output_tokens": 900,
        },
    }
    if previous_interaction_id:
        body["previous_interaction_id"] = previous_interaction_id

    req = urllib.request.Request(
        GEMINI_ENDPOINT,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw_data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"Gemini HTTP {exc.code}: {err_body}") from exc
    except Exception as exc:
        raise RuntimeError(f"Erro ao conectar à Gemini API: {exc}") from exc

    output_text = _extract_interaction_text(raw_data)
    if not output_text:
        raise RuntimeError("Resposta vazia da Gemini API.")

    parsed = json.loads(output_text)
    brief = parsed.get("brief") if isinstance(parsed.get("brief"), dict) else {}
    service = str(brief.get("service_type", "")).strip()
    if service not in ALLOWED_SERVICES:
        service = "Outro"

    normalized_brief = {
        "client_name": str(brief.get("client_name", "")).strip()[:120],
        "client_contact": str(brief.get("client_contact", "")).strip()[:160],
        "service_type": service,
        "summary": str(brief.get("summary", "")).strip()[:600],
        "pain_points": [
            str(item).strip()[:180]
            for item in (brief.get("pain_points") or [])
            if str(item).strip()
        ][:5],
        "expected_outcome": str(brief.get("expected_outcome", "")).strip()[:400],
        "urgency": str(brief.get("urgency", "")).strip()[:120],
    }
    wa_msg = str(brief.get("whatsapp_message", "")).strip()
    normalized_brief["whatsapp_message"] = wa_msg[:1200] if wa_msg else build_whatsapp_message(normalized_brief)

    quick_replies = [
        str(q).strip()[:60]
        for q in (parsed.get("quick_replies") or [])
        if str(q).strip()
    ][:3]

    return {
        "mode": "gemini",
        "model": model,
        "interaction_id": raw_data.get("id") or None,
        "reply": str(parsed.get("reply", "")).strip()[:1000] or "Entendi! Pode me contar mais um detalhe sobre o que precisa?",
        "quick_replies": quick_replies,
        "ready": bool(parsed.get("ready", False)),
        "brief": normalized_brief,
    }


def test_gemini_connection(api_key: str, model: str = DEFAULT_GEMINI_MODEL) -> tuple[bool, str]:
    body = {
        "model": model,
        "input": "Responda apenas: OK",
        "store": False,
        "generation_config": {"max_output_tokens": 16},
    }
    req = urllib.request.Request(
        GEMINI_ENDPOINT,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = _extract_interaction_text(data)
        return True, f"Conexão validada com {model} ({text[:40] or 'OK'})."
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:220]
        return False, f"Erro HTTP {exc.code} da Gemini API: {err_body}"
    except Exception as exc:
        return False, f"Falha na conexão com a Gemini API: {exc}"


def _detect_service(text: str) -> str:
    low = text.lower()
    if any(k in low for k in ("mvp", "saas", "startup", "assinatura", "produto próprio", "ideia")):
        return "MVPs e produtos SaaS"
    if any(k in low for k in ("autom", "whatsapp", "api", "integra", "bot", "notifica", "cobrança")):
        return "Automação e integrações"
    if any(k in low for k in ("gestão", "produto", "discovery", "backlog", "prioriza", "história")):
        return "Gestão de produto digital"
    if any(k in low for k in ("sistema", "planilha", "painel", "cadastro", "relatório", "interno", "sob medida")):
        return "Sistemas web sob medida"
    return "Sistemas web sob medida"


def guided_fallback_triage(message: str, history: list[dict[str, str]]) -> dict[str, Any]:
    """Deterministic fallback triage if GEMINI_API_KEY is not configured yet."""
    user_turns = [str(t.get("text", "")).strip() for t in history if t.get("role") == "user" and str(t.get("text", "")).strip()]
    user_turns.append(message.strip())

    step = len(user_turns)
    service = _detect_service(" ".join(user_turns))

    if step == 1:
        return {
            "mode": "guided",
            "model": None,
            "interaction_id": None,
            "reply": f"Perfeito! Entendi que o foco é em {service}. Qual é o principal problema ou processo que hoje está travando sua equipe?",
            "quick_replies": [],
            "ready": False,
            "brief": {
                "client_name": "",
                "client_contact": "",
                "service_type": service,
                "summary": user_turns[0][:300],
                "pain_points": [],
                "expected_outcome": "",
                "urgency": "",
                "whatsapp_message": "",
            },
        }

    if step == 2:
        return {
            "mode": "guided",
            "model": None,
            "interaction_id": None,
            "reply": "Anotado! E qual seria o prazo ideal ou nível de urgência para colocar isso em prática?",
            "quick_replies": ["O quanto antes", "Nos próximos 30 dias", "Só estou explorando"],
            "ready": False,
            "brief": {
                "client_name": "",
                "client_contact": "",
                "service_type": service,
                "summary": user_turns[1][:400],
                "pain_points": [user_turns[1][:180]],
                "expected_outcome": "",
                "urgency": "",
                "whatsapp_message": "",
            },
        }

    if step == 3:
        return {
            "mode": "guided",
            "model": None,
            "interaction_id": None,
            "reply": "Ótimo! Para fechar a demanda consolidada para o Leandro, qual é o seu nome (e empresa ou WhatsApp, se quiser)?",
            "quick_replies": [],
            "ready": False,
            "brief": {
                "client_name": "",
                "client_contact": "",
                "service_type": service,
                "summary": user_turns[1][:400],
                "pain_points": [user_turns[1][:180]],
                "expected_outcome": "",
                "urgency": user_turns[2][:100],
                "whatsapp_message": "",
            },
        }

    client_line = user_turns[3]
    summary = f"{user_turns[0]} — {user_turns[1]}" if len(user_turns) >= 2 else user_turns[0]
    brief = {
        "client_name": client_line[:120],
        "client_contact": "",
        "service_type": service,
        "summary": summary[:600],
        "pain_points": [user_turns[1][:180]],
        "expected_outcome": "Resolver o processo com uma solução objetiva e sob medida.",
        "urgency": user_turns[2][:120],
    }
    brief["whatsapp_message"] = build_whatsapp_message(brief)

    return {
        "mode": "guided",
        "model": None,
        "interaction_id": None,
        "reply": "Pronto! Consolidei sua demanda abaixo e já registrei para o Leandro. É só clicar no botão para enviar direto no WhatsApp.",
        "quick_replies": [],
        "ready": True,
        "brief": brief,
    }
