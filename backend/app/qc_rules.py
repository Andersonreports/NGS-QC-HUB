"""User-configured Pass/Fail rules for Stage 4 (BAM QC - HS metrics) and Stage 5 (VCF QC).

Unlike the Fastp thresholds (thresholds.py, untouched), nothing is hardcoded here: each stage starts
with NO configuration and the user enters the rules in the website. The two stages are stored and
evaluated completely independently, one JSON file per organization (qc_rules.json).

A rule says when a metric PASSES:  {id, metric, op, value, value2, enabled}
  op: gt, gte, lt, lte, eq, neq, between (value..value2 inclusive), outside (not between).
A sample is "pass" when its enabled rules all pass ("all") or at least one passes ("any"),
"fail" otherwise, and "incomplete" when a needed value is missing and no rule already fails.
"""
import json
import math
import threading
from datetime import datetime

from . import consolidated as C
from .config import org_data_dir
from .tenancy import current_org

_lock = threading.Lock()

STAGES = ("hs_metrics", "vcf_qc")
OPTIONAL_STAGES = ("vcf_qc",)  # may be saved with no rules at all: the stage then has no criteria and no status
OPS = {
    "gt": "greater than (>)", "gte": "greater than or equal (≥)", "lt": "less than (<)", "lte": "less than or equal (≤)",
    "eq": "equal to (=)", "neq": "not equal to (≠)", "between": "between (inclusive)", "outside": "outside the range",
}
TWO_VALUE = {"between", "outside"}


def metrics(stage: str) -> list[dict]:
    """The metrics a rule may refer to — the columns the stage actually collects (not thresholds)."""
    if stage == "hs_metrics":
        return [{"key": l, "label": l} for l in C.hs_metric_labels() if l != C.HS_FORMULA_METRIC]
    if stage == "vcf_qc":
        return [{"key": f[1], "label": f[2]} for f in C.VCF_FIELDS]
    return []


def _num(x):
    if x is None or (isinstance(x, str) and not x.strip()):
        return None
    if isinstance(x, bool):
        raise ValueError
    v = float(str(x).replace(",", "")) if isinstance(x, str) else float(x)
    if not math.isfinite(v):
        raise ValueError
    return v


def _passes(v: float, r: dict) -> bool:
    op, a, b = r["op"], r.get("value"), r.get("value2")
    if op == "gt":
        return v > a
    if op == "gte":
        return v >= a
    if op == "lt":
        return v < a
    if op == "lte":
        return v <= a
    if op == "eq":
        return math.isclose(v, a, rel_tol=0, abs_tol=1e-9)
    if op == "neq":
        return not math.isclose(v, a, rel_tol=0, abs_tol=1e-9)
    inside = a <= v <= b
    return inside if op == "between" else not inside


def validate_and_build(stage: str, submitted: dict) -> tuple[dict | None, list[str]]:
    if stage not in STAGES:
        return None, [f"'{stage}' has no QC rule configuration"]
    errors: list[str] = []
    keys = {m["key"]: m["label"] for m in metrics(stage)}
    combine = (submitted or {}).get("combine", "all")
    if combine not in ("all", "any"):
        errors.append("Combine rule must be 'all rules must pass' or 'any rule may pass'")
    rules, seen = [], set()
    for i, r in enumerate((submitted or {}).get("rules") or [], 1):
        if not isinstance(r, dict):
            continue
        name = f"Rule {i}"
        metric, op = r.get("metric"), r.get("op")
        if stage in OPTIONAL_STAGES and not metric and r.get("value") in (None, "") and r.get("value2") in (None, ""):
            continue  # an untouched blank row
        if metric not in keys:
            errors.append(f"{name}: choose a metric")
            continue
        name = f"Rule {i} ({keys[metric]})"
        if op not in OPS:
            errors.append(f"{name}: choose a condition")
            continue
        try:
            a, b = _num(r.get("value")), _num(r.get("value2"))
        except (ValueError, TypeError):
            errors.append(f"{name}: values must be numbers")
            continue
        if a is None:
            errors.append(f"{name}: enter a value")
            continue
        if op in TWO_VALUE:
            if b is None:
                errors.append(f"{name}: enter both ends of the range")
                continue
            if a > b:
                errors.append(f"{name}: the first value must not exceed the second")
                continue
        else:
            b = None
        sig = (metric, op, a, b)
        if sig in seen:
            errors.append(f"{name}: duplicate of another rule")
        seen.add(sig)
        rules.append({"id": str(r.get("id") or f"r{i}"), "metric": metric, "op": op, "value": a, "value2": b,
                      "enabled": bool(r.get("enabled", True))})
    if stage not in OPTIONAL_STAGES:
        if not rules:
            errors.append("Add at least one rule")
        elif not any(r["enabled"] for r in rules):
            errors.append("Enable at least one rule")
    return (None if errors else {"combine": combine, "rules": rules}), errors


# ----------------------------------------------------------------------- evaluation

def evaluate(config: dict | None, values: dict | None) -> dict | None:
    """-> {key: pass|fail|incomplete, label, color, details: {rule id: pass|fail|missing}};
    None when the stage has no configuration (nothing is validated) or the sample has no data at all."""
    if not config or not values:
        return None
    rules = [r for r in config["rules"] if r.get("enabled", True)]
    if not rules:
        return None
    details = {}
    for r in rules:
        try:
            v = _num(values.get(r["metric"]))
        except (ValueError, TypeError):
            v = None
        details[r["id"]] = "missing" if v is None else ("pass" if _passes(v, r) else "fail")
    got = list(details.values())
    if config.get("combine") == "any":
        key = "pass" if "pass" in got else ("incomplete" if "missing" in got else "fail")
    else:
        key = "fail" if "fail" in got else ("incomplete" if "missing" in got else "pass")
    label, color = {"pass": ("Pass", "green"), "fail": ("Fail", "red"), "incomplete": ("Incomplete – value missing", "grey")}[key]
    return {"key": key, "label": label, "color": color, "details": details}


# ----------------------------------------------------------------------- storage

def _path():
    return org_data_dir(current_org.get()) / "qc_rules.json"


def _read() -> dict:
    try:
        return json.loads(_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def load(stage: str) -> dict | None:
    """The saved configuration of this stage, or None when nobody has configured it yet."""
    saved = _read().get(stage)
    if saved:
        cfg, errs = validate_and_build(stage, saved.get("config", {}))
        if cfg and not errs and any(r["enabled"] for r in cfg["rules"]):
            return cfg
    return None


def meta(stage: str) -> dict:
    s = _read().get(stage) or {}
    return {"updated_by": s.get("updated_by"), "updated_at": s.get("updated_at")}


def save(stage: str, config: dict, user_name: str):
    with _lock:
        all_ = _read()
        all_[stage] = {"config": config, "updated_by": user_name, "updated_at": datetime.utcnow().isoformat()}
        _path().write_text(json.dumps(all_, indent=2), encoding="utf-8")


def payload(stage: str) -> dict:
    return {"stage": stage, "config": load(stage), "metrics": metrics(stage), "ops": OPS, **meta(stage)}
