"""Assignment severity order. Unknown has no numeric score."""

from bisect import bisect_right
from dataclasses import dataclass
from math import isfinite

from .forecast import Observation, Sample

KNOWN_RISKS = ("low", "moderate", "high", "severe", "no-travel")
SCORE = {name: i for i, name in enumerate(KNOWN_RISKS, 1)}


@dataclass(frozen=True, slots=True)
class Assessment:
    level: str
    score: int | None
    reasons: list[str]
    factors: dict[str, str]
    load_floor: str | None
    missing: list[str]


def valid(value):
    return type(value) in (float, int) and isfinite(value) and value >= 0


def classify(obs: Observation | Sample | None, load: float) -> Assessment:
    if not valid(load):
        raise ValueError("Invalid cargo weight")
    obs = obs or Sample(None, None, None)
    factors = {}
    missing = []
    reasons = []
    for name, value, unit, edges, limit in (
        ("Wind", obs.wind, "mph", (25, 35, 45, 55), None),
        ("Rain", obs.rain, "in/hr", (0.1, 0.25, 0.5), 1),
        ("Snow", obs.snow, "in/hr", (0.5, 1, 2), 3),
    ):
        if not valid(value):
            missing.append(name)
            if name != "Rain" or not valid(obs.rain_minimum) or obs.rain_minimum <= limit:
                continue
            value = obs.rain_minimum
        level = "no-travel" if limit and value > limit else KNOWN_RISKS[bisect_right(edges, value)]
        factors[name] = level
        if level != "low":
            reasons.append(
                f"{name} of {'at least ' if name in missing else ''}{value:.12g} {unit} indicates {level.replace('-', ' ').title()} risk."
            )
    floor = None
    if factors.get("Wind") == "severe" and load > 30000:
        floor = "no-travel"
    elif factors.get("Wind") == "high" and load > 40000:
        floor = "severe"
    if floor:
        reasons.append(
            f"Wind of {obs.wind:.12g} mph with {load:,.12g} lb of cargo requires at least {floor.replace('-', ' ').title()}."
        )
    level = max([*factors.values(), floor or "low"], key=SCORE.get)
    if missing:
        reasons.append("Missing forecast for " + ", ".join(missing) + ".")
        if level != "no-travel":
            level = "unknown"
    if not reasons:
        reasons.append("Wind, rain and snow are below Moderate thresholds.")
    return Assessment(level, SCORE.get(level), reasons, factors, floor, missing)
