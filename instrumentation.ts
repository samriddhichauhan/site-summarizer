import type { Instrumentation } from "next";

/** Runs once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ logger }, { checkEnvironment }, { recoverInterruptedJobs }, { WorkflowService }, { startMonitorScheduler }] = await Promise.all([
      import("@/lib/logger"),
      import("@/lib/config-check"),
      import("@/lib/crawl/runner"),
      import("@/services/workflow.service"),
      import("@/lib/monitoring/scheduler"),
    ]);
    // Configuration problems are logged by setting name; the app still starts, so they can be fixed from the dashboard host.
    const config = checkEnvironment();
    for (const problem of config.errors) logger.error("config.invalid", { ...problem });
    for (const problem of config.warnings) logger.warn("config.warning", { ...problem });

    // Logs crashes in the same JSON format as everything else, without changing how Node handles them.
    process.on("uncaughtExceptionMonitor", (error, origin) => logger.error("process.uncaught_exception", { origin, error }));

    // Not awaited: background work must neither delay the server nor stop it from starting.
    void recoverInterruptedJobs().catch((error) => logger.error("startup.crawl_recovery_failed", { error }));
    void WorkflowService.closeInterruptedRuns().catch((error) => logger.error("startup.workflow_recovery_failed", { error }));
    startMonitorScheduler();
    logger.info("server.started", { node: process.version, env: process.env.NODE_ENV, configErrors: config.errors.length, configWarnings: config.warnings.length });
  }
}

/** Errors Next.js catches outside the API wrapper, such as a page that fails to render. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logger } = await import("@/lib/logger");
  logger.error("next.request_error", {
    method: request.method,
    path: request.path.split("?")[0], // the query may hold search terms
    routePath: context.routePath,
    routeType: context.routeType,
    digest: typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined,
    error,
  });
};
