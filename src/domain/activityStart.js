/**
 * Consistent activity-onset detection (existing calculator helper).
 * Used for reference only — it does not change the circular CDI value.
 */

export function findConsistentActivityStart(data, threshold = 0.1) {
  if (!data || data.length === 0) return 0;

  const totalActivity = data.reduce((sum, val) => sum + val, 0);
  const activityThreshold = totalActivity * threshold;

  let bestTransitionPoint = 0;
  let maxTransitionScore = 0;

  for (let i = 0; i < data.length; i += 1) {
    const currentActivity = data[i];
    const nextActivity = data[(i + 1) % data.length];

    if (currentActivity < totalActivity * 0.05 && nextActivity > totalActivity * 0.1) {
      const transitionScore = nextActivity - currentActivity;
      if (transitionScore > maxTransitionScore) {
        maxTransitionScore = transitionScore;
        bestTransitionPoint = (i + 1) % data.length;
      }
    }
  }

  if (maxTransitionScore > totalActivity * 0.05) {
    return bestTransitionPoint;
  }

  let cumulativeActivity = 0;
  for (let i = 0; i < data.length; i += 1) {
    cumulativeActivity += data[i];
    if (cumulativeActivity >= activityThreshold) {
      return i;
    }
  }

  return 0;
}
