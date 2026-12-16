from math import fsum, isclose

from .risk import SCORE


def segment_level(a: str, b: str) -> str:
    if "no-travel" in (a, b):
        return "no-travel"
    if "unknown" in (a, b):
        return "unknown"
    return max(a, b, key=SCORE.get)


def summarize(route: dict) -> dict:
    points = route["checkpoints"]
    buckets = {key: [] for key in (*SCORE, "unknown")}
    for s in route["segments"]:
        level = segment_level(points[s["start_index"]]["risk"], points[s["end_index"]]["risk"])
        s["risk"] = level
        buckets[level].append(s["miles"])
    miles = {k: fsum(v) for k, v in buckets.items()}
    total = route["distance_miles"]
    if not isclose(fsum(miles.values()), total, rel_tol=1e-12):
        raise ValueError("Segment mileage mismatch")
    unknown = miles.pop("unknown")
    reasons = []
    if miles["no-travel"]:
        reasons.append("No Travel conditions.")
    average = None
    if unknown or any(p["weather"] is None for p in points):
        reasons.append("Incomplete forecast coverage.")
    else:
        # A uniform route has an exact score even when its mileage is fractional.
        levels = [k for k, v in miles.items() if v]
        average = (
            SCORE[levels[0]]
            if len(levels) == 1
            else fsum(miles[k] * SCORE[k] for k in levels) / total
        )
    return dict(
        miles_by_level=miles,
        unknown_miles=unknown,
        average_risk=average,
        eligible=not reasons,
        exclusion_reasons=reasons,
    )


def priority(route: dict) -> tuple:
    summary = route["summary"]
    miles = summary["miles_by_level"]
    return miles["severe"], miles["high"], summary["average_risk"], route["duration_seconds"]


def recommend(routes: list[dict]) -> dict:
    ranked = sorted((r for r in routes if r["summary"]["eligible"]), key=priority)
    if not ranked:
        reasons = dict.fromkeys(
            reason for r in routes for reason in r["summary"]["exclusion_reasons"]
        )
        message = (
            "No eligible route. " + " ".join(reasons)
            if routes
            else "No truck route found. Try different endpoints."
        )
        return dict(recommended_route_id=None, explanation=message)
    winner = ranked[0]
    name = winner["name"]
    if len(ranked) == 1:
        return dict(
            recommended_route_id=winner["id"],
            explanation=f"{name} is the only route with complete forecasts and no No Travel exposure.",
        )
    other = ranked[1]
    rival = other["name"]
    messages = (
        "has {:.6g} fewer Severe miles than",
        "has {:.6g} fewer High-risk miles than",
        "has an average risk {:.6g} lower than",
        "is {:.6g} seconds faster than",
    )
    message = f"{name} and {rival} tie on weather and time. Provider order breaks the tie."
    for a, b, template in zip(priority(winner), priority(other), messages, strict=True):
        if a != b:
            message = f"{name} {template.format(b - a)} {rival}."
            break
    return dict(
        recommended_route_id=winner["id"], runner_up_route_id=other["id"], explanation=message
    )
