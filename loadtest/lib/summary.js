/**
 * Shared k6 handleSummary implementation: writes machine-readable metrics,
 * selected thresholds and a pass/fail flag so CI artifacts identify regressions
 * without parsing k6's line-oriented output.
 */
export function summaryHandler(label, defaultPath) {
  return function handleSummary(data) {
    const metrics = data.metrics ?? {};
    const failedThresholds = [];
    const selected = {};
    for (const [name, metric] of Object.entries(metrics)) {
      const thresholds = metric.thresholds ?? {};
      for (const [expression, result] of Object.entries(thresholds)) {
        if (result && result.ok === false) {
          failedThresholds.push({ metric: name, threshold: expression });
        }
      }
      const keep =
        metric.thresholds ||
        [
          "http_reqs",
          "http_req_failed",
          "http_req_duration",
          "iterations",
          "checks",
          "vus_max",
        ].includes(name) ||
        name.startsWith("rate_limit_") ||
        name.startsWith("webhook_");
      if (keep) {
        selected[name] = {
          type: metric.type,
          values: metric.values,
          thresholds: metric.thresholds,
        };
      }
    }
    const summary = {
      tool: "k6",
      label,
      generatedAt: new Date().toISOString(),
      durationMs: data.state?.testRunDurationMs ?? null,
      thresholdsPassed: failedThresholds.length === 0,
      failedThresholds,
      metrics: selected,
    };
    const text = `${JSON.stringify(summary, null, 2)}\n`;
    const output = __ENV.SUMMARY_OUT || defaultPath;
    const result = { stdout: text };
    if (output) result[output] = text;
    return result;
  };
}
