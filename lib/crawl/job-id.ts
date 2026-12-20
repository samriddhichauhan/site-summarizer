import { badRequest } from "@/lib/api/errors";

const JOB_ID_PATTERN = /^crawl_\d{1,16}_[a-z0-9]{1,16}$/;

export function crawlJobIdParam(raw: string | undefined): string {
  if (!raw || !JOB_ID_PATTERN.test(raw)) throw badRequest("A valid crawl job ID is required.");
  return raw;
}
