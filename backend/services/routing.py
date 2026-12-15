"""Provider-independent routing data and the temporary routing-only response."""

from dataclasses import dataclass
from datetime import datetime, timedelta

from common.serializers import KNOWN_RISKS

MILE = 1609.344
PENDING = "Weather assessment is pending."


@dataclass(frozen=True)
class Leg:
    start: int
    end: int
    meters: int
    seconds: int


@dataclass(frozen=True)
class Progress:
    index: int
    meters: int | None
    seconds: int | None


@dataclass(frozen=True)
class Route:
    id: str
    name: str
    coordinates: tuple[tuple[float, float], ...]
    meters: int
    seconds: int
    departure: datetime
    legs: tuple[Leg, ...]
    progress: tuple[Progress, ...]
    roads: tuple[str, ...]
    warnings: tuple[str, ...]

    @property
    def miles(self):
        return self.meters / MILE

    @property
    def arrival(self):
        return self.departure + timedelta(seconds=self.seconds)

    @property
    def needs_interpolation(self):
        return len({p.index for p in self.progress if p.seconds is not None}) < len(
            self.coordinates
        )


def instant(value):
    return value.isoformat().replace("+00:00", "Z")


def as_unassessed(route: Route):
    geometry = {"type": "LineString", "coordinates": route.coordinates}
    checkpoints = [
        dict(
            lng=x,
            lat=y,
            distance_miles=miles,
            eta_utc=instant(eta),
            weather=None,
            risk="unknown",
            reasons=[PENDING],
        )
        for (x, y), miles, eta in [
            (route.coordinates[0], 0, route.departure),
            (route.coordinates[-1], route.miles, route.arrival),
        ]
    ]
    return dict(
        id=route.id,
        name=route.name,
        geometry=geometry,
        distance_miles=route.miles,
        duration_seconds=route.seconds,
        arrival_utc=instant(route.arrival),
        checkpoints=checkpoints,
        segments=[
            dict(start_index=0, end_index=1, geometry=geometry, miles=route.miles, risk="unknown")
        ],
        summary=dict(
            miles_by_level=dict.fromkeys(KNOWN_RISKS, 0),
            unknown_miles=route.miles,
            average_risk=None,
            eligible=False,
            exclusion_reasons=[PENDING],
        ),
    )
