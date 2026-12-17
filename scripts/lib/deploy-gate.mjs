// Decisions the deploy job takes before it touches the production schema. Both
// fail closed: anything unrecognised stops the deploy.

export function backupIsFresh(runs, { now = Date.now(), maxAgeHours = 24 } = {}) {
  const latest = (runs ?? []).find((run) => run.conclusion === "success");
  if (!latest) return { ok: false, reason: "no successful backup run was found" };
  const ageHours = (now - Date.parse(latest.updated_at)) / 3_600_000;
  if (!(ageHours <= maxAgeHours)) {
    return {
      ok: false,
      reason: `the last successful backup is older than ${maxAgeHours} hours (${latest.html_url})`,
    };
  }
  return { ok: true, reason: `backup ${latest.html_url} is ${ageHours.toFixed(1)} hours old` };
}

// `prisma migrate status` exits 1 for pending migrations as well as for drift,
// so the output decides which of the two it was.
export function migrationStatusAllowsDeploy(exitCode, output) {
  if (/have failed|are different|not found locally/i.test(output)) {
    return { ok: false, reason: "the database has failed or drifted migrations" };
  }
  if (exitCode === 0) return { ok: true, reason: "schema is up to date" };
  if (/have not yet been applied/i.test(output)) {
    return { ok: true, reason: "only pending migrations" };
  }
  return { ok: false, reason: "migration status could not be read (check connectivity)" };
}
