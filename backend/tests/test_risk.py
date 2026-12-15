import pytest

from services.forecast import Sample
from services.risk import classify


@pytest.mark.parametrize(
    "i,values",
    list(
        enumerate(
            [
                [24.999, 25, 34.999, 35, 44.999, 45, 54.999, 55],
                [0.099, 0.1, 0.249, 0.25, 0.499, 0.5, 1, 1.001],
                [0.499, 0.5, 0.999, 1, 1.999, 2, 3, 3.001],
            ]
        )
    ),
)
@pytest.mark.parametrize(
    "j,level", list(enumerate("low moderate moderate high high severe severe no-travel".split()))
)
def test_boundary(i, values, j, level):
    args = [0] * 3
    args[i] = values[j]
    assert classify(Sample(*args), 0).level == level


@pytest.mark.parametrize(
    "wind,load,level",
    [
        (48, 30000, "severe"),
        (48, 30001, "no-travel"),
        (38, 40000, "high"),
        (38, 40001, "severe"),
        (55, 0, "no-travel"),
    ],
)
def test_load(wind, load, level):
    risk = classify(Sample(wind, 0.15, 0), load)
    assert risk.level == level and str(wind) in risk.reasons[0]
    assert risk.factors["Rain"] == "moderate"


@pytest.mark.parametrize("bad", [None, -1, float("nan"), float("inf"), True])
def test_missing(bad):
    assert classify(Sample(bad, 0, 0), 0).score is None
    assert classify(Sample(bad, 0, 4), 0).score == 5
    assert classify(Sample(48, bad, 0), 30001).score == 5
    assert classify(Sample(38, 2, 0), 45000).score == 5
    assert classify(Sample(0, 0, 0), 0).score == 1
