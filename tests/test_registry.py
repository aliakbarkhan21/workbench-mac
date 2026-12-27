import pytest
from fastapi import HTTPException
from jsonschema import Draft202012Validator

from backend.core.registry import schema, validate_options


def test_secret():
    field = schema.schema["properties"]["options"]["properties"]["properties"][
        "additionalProperties"
    ]
    v = Draft202012Validator(field)
    secret = {"type": "string", "secret": True, "title": "Password", "minLength": 20}
    assert v.is_valid(secret)
    assert not v.is_valid(dict(secret, default="unsafe"))
    with pytest.raises(HTTPException) as e:
        validate_options(
            {"options": {"properties": {"password": secret}}}, {"password": "private"}
        )
    assert "private" not in str(e.value)
