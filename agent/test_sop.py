"""Local SOP search. No database and no Langfuse."""
import asyncio
import inspect

import agent
from livekit.agents.llm.utils import build_legacy_openai_schema


def test_action_limit_excursion_returns_em_022():
    result = asyncio.run(agent.lookup_sop("what do I do after an action-limit excursion"))
    sections = result["sections"]
    assert sections
    assert sections[0]["sop_id"] == "SOP-EM-022"
    assert "Action limit" in sections[0]["title"]
    blob = "".join(s["sop_id"] + s["title"] + s["text"] for s in sections)
    assert len(blob) <= 1500
    assert len(sections) <= 2


def test_unknown_procedure_is_not_in_the_sops():
    result = asyncio.run(agent.lookup_sop("how do I bake a cake"))
    assert result["sections"] == []


def test_tool_schemas_use_plain_str_and_int():
    for tool in (
        agent.lookup_sop,
        agent.log_reading,
        agent.open_deviation,
        agent.add_operator_statement,
        agent.log_intervention,
    ):
        for name, param in inspect.signature(tool).parameters.items():
            assert param.annotation in {str, int}, (tool.__name__, name, param.annotation)
        schema = build_legacy_openai_schema(tool)
        params = schema["function"]["parameters"]["properties"]
        for name, spec in params.items():
            assert spec.get("type") in {"string", "integer"}, (tool.__name__, name, spec)
            assert "anyOf" not in spec
            assert "enum" not in spec
