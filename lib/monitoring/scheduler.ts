import { logger } from "@/lib/logger";
import { MonitoringService } from "@/services/monitoring.service";

const INTERVAL_MS = 60_000;
const store = globalThis as { __dataforgeMonitorTimer?: NodeJS.Timeout };

/** Looks every minute for monitored pages whose check is due. Runs only while the app runs. */
export function startMonitorScheduler() {
  if (store.__dataforgeMonitorTimer) return;
  let busy = false;
  store.__dataforgeMonitorTimer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await MonitoringService.checkDueSites();
    } catch (error) {
      logger.error("monitor.schedule_failed", { error });
    } finally {
      busy = false;
    }
  }, INTERVAL_MS);
  store.__dataforgeMonitorTimer.unref();
}
