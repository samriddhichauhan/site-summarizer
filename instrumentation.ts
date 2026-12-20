/** Runs once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { recoverInterruptedJobs } = await import("@/lib/crawl/runner");
    // Not awaited: crawling must neither delay the server nor stop it from starting.
    void recoverInterruptedJobs().catch((error) =>
      console.error("Interrupted crawls could not be continued:", error)
    );
  }
}
