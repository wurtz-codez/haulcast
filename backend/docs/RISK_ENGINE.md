# Checkpoints, weather and route selection

## Sampling and UTC time

`services/checkpoints.py` measures WGS84 edges once. Between cumulative provider distances it assigns each edge a share of the distance delta proportional to geodesic length. Leg boundaries supply missing anchors. The normalized summary fixes the endpoints. The consistency guard rejects decreasing progress, unsupported positive jumps on duplicate coordinates and geometry discrepancies exceeding the larger of 30 m and 25% of the reference distance, both overall and within an anchor span. This tolerance is an engineering assumption for sparse roads. Invalid alternatives produce a warning.

Offsets are integer multiples of 10, 25 or 50 statute miles (1,609.344 m) below the total, plus the destination. Binary searches find the edge and timing interval. Interpolate along the WGS84 edge and retain original vertices between cuts. For V vertices, A anchors and C checkpoints, work is O(V + A log A + C log V). Zero-distance plateaus use the first matching arrival and the last elapsed time for onward travel.

Apply the distance fraction between bracketing timing anchors to their elapsed seconds. Missing progress falls back to cumulative leg times, then the total duration times the distance fraction. Approximate timing produces a warning. All elapsed time is added in UTC, including across DST. The last ETA uses the route total.

## Observations and severity

Batch exact checkpoint locations across alternatives. Match each ETA separately. Wind at 10 m interpolates between adjacent hourly measurements. Rain plus showers and new snow depth use the hour ending at or immediately after arrival. The weather timestamp identifies that hour end. Score before display rounding.

| Score and level | Wind mph | Rain in/hr  | Snow in/hr |
| --------------- | -------- | ----------- | ---------- |
| 1 Low           | <25      | <0.10       | <0.5       |
| 2 Moderate      | [25,35)  | [0.10,0.25) | [0.5,1)    |
| 3 High          | [35,45)  | [0.25,0.50) | [1,2)      |
| 4 Severe        | [45,55)  | [0.50,1]    | [2,3]      |
| 5 No Travel     | ≥55      | >1          | >3         |

Shared precipitation boundaries resolve upward except the explicit strict No Travel cutoffs. Take the maximum. Wind in [45,55) and cargo above 30,000 lb forces No Travel. Wind in [35,45) and cargo above 40,000 lb sets a Severe minimum. For example, 38 mph, 0.15 rain and zero snow yield High at 40,000 lb and Severe at 40,001 lb.

Missing, negative or nonfinite measurements leave weather null and severity Unknown without a score. A conclusive No Travel factor survives missing fields, including a known liquid component above 1. Zero is valid. The same classifier runs for each grid hour using the submitted load.

## Mileage and recommendation

Each segment gets the worse endpoint. No Travel overrides Unknown, which overrides all other levels. One dangerous point can affect both neighboring segments. Count each segment once and check the sum to relative tolerance 1e-12. With complete observations, divide the sum of miles times severity by total miles. Scores 1, 2, 3, 1 at mileposts 0, 25, 50, 63 yield 25 Moderate and 38 High miles, averaging 164/63. Incomplete observations preserve known miles and yield a null average.

Exclude incomplete and No Travel routes. Severe remains eligible. Rank ascending by Severe miles, High miles, weighted average, then travel seconds, preserving provider order on ties. The explanation compares the first differing value with the actual runner-up. No eligible route means no recommendation.

## Forecast lifetime

The default live heatmap is empty pending provider approval. When authorized, use shared Redis and enable LIVE_HEATMAP_ENABLED. A fresh UUID associates roads, UTC departure and load for up to 1,800 seconds. The first grid request acquires a 12-second cache lease and builds all 49 frames within an eight-second budget. The classified grid uses only the remaining lifetime. Roads are dropped after initialization. Seven inclusive batches slice this same dataset, even after independent raw weather entries expire at 900 seconds. Replan after expiry. Configure Redis without persistent backups of restricted data.

The existing three-second weather budget, batches of 50 and three workers apply. Shared limits are 540/minute, 4,500/hour and 9,000/day. Grid admission uses 40% ceilings and coarsens up to the configured 200-cell cap. Checkpoint spacing never changes. Quota failures leave gaps and warnings. A slider change never reranks routes.
