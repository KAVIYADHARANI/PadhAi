"""The request-timing log records route template, status and latency, never query strings."""

import json
import logging


def test_request_timing_log_line(client, caplog):
    with caplog.at_level(logging.INFO, logger="app.request"):
        res = client.get("/health?secret_looking_param=abc")
    assert res.status_code == 200
    records = [r for r in caplog.records if r.name == "app.request"]
    assert records, "no request timing log emitted"
    rec = records[-1]
    assert rec.getMessage() == "GET /health -> 200"
    assert isinstance(rec.latency_ms, float) and rec.latency_ms >= 0
    assert "secret_looking_param" not in json.dumps(rec.__dict__, default=str)
