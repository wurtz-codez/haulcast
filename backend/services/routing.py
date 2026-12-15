"""Provider-independent routing data."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

MILE = 1609.344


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
        return self.departure.astimezone(UTC) + timedelta(seconds=self.seconds)

    @property
    def needs_interpolation(self):
        return len({p.index for p in self.progress if p.seconds is not None}) < len(
            self.coordinates
        )


def instant(value):
    return value.isoformat().replace("+00:00", "Z")
