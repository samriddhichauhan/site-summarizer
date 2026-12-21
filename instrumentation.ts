/** Runs once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ recoverInterruptedJobs }, { WorkflowService }, { startMonitorScheduler }] = await Promise.all([
      import("@/lib/crawl/runner"),
      import("@/services/workflow.service"),
      import("@/lib/monitoring/scheduler"),
    ]);
    // Not awaited: background work must neither delay the server nor stop it from starting.
    void recoverInterruptedJobs().catch((error) => console.error("Interrupted crawls could not be continued:", error));
    void WorkflowService.closeInterruptedRuns().catch((error) => console.error("Interrupted workflow runs could not be closed:", error));
    startMonitorScheduler();
  }
}
