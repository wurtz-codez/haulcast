"""UTC samples and lookup independent of the weather provider."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

HOUR = timedelta(hours=1)


def utc(t: datetime):
    if t.utcoffset() is None:
        raise ValueError("Weather timestamps require an offset.")
    return t.astimezone(UTC)


def floor_hour(t):
    return utc(t).replace(minute=0, second=0, microsecond=0)


def ceil_hour(t):
    low = floor_hour(t)
    return low if low == t.astimezone(UTC) else low + HOUR


@dataclass(frozen=True, slots=True)
class Coordinate:
    lat: float
    lng: float

    def __post_init__(self):
        for value, limit in ((self.lat, 90), (self.lng, 180)):
            if type(value) not in (int, float) or not -limit <= value <= limit:
                raise ValueError("Invalid coordinate")


@dataclass(frozen=True, slots=True)
class Sample:
    wind: float | None
    rain: float | None
    snow: float | None
    rain_minimum: float | None = None


@dataclass(frozen=True, slots=True)
class Observation:
    target: datetime
    source: datetime
    retrieved: datetime
    wind: float | None
    rain: float | None
    snow: float | None
    rain_minimum: float | None = None

    def payload(self):
        if None in (self.wind, self.rain, self.snow):
            return None
        return dict(
            forecast_time=self.source.isoformat().replace("+00:00", "Z"),
            wind_mph=self.wind,
            rain_in_hr=self.rain,
            snow_in_hr=self.snow,
        )


@dataclass(frozen=True, slots=True)
class Series:
    requested: Coordinate
    grid: Coordinate
    retrieved: datetime
    samples: dict[datetime, Sample]

    def covers(self, start, end):
        return min(self.samples) <= start and max(self.samples) >= end

    def lookup(self, target: datetime, *, partial=False) -> Observation | None:
        t = utc(target)
        low, high = floor_hour(t), ceil_hour(t)
        a, b = self.samples.get(low), self.samples.get(high)
        if not b:
            return None
        wind = None
        if a and a.wind is not None and b.wind is not None:
            wind = a.wind + (b.wind - a.wind) * ((t - low) / HOUR)
        if not partial and None in (wind, b.rain, b.snow):
            return None
        return Observation(t, high, self.retrieved, wind, b.rain, b.snow, b.rain_minimum)
